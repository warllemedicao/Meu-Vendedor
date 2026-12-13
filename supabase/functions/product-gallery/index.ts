import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { mergeFeedContent, type FeedContent } from "./feed-content.ts";
import { createFeedWorker } from "./feed-worker.ts";
import { isShopeeReviewer, type ReviewConnection } from "../_shared/shopee-review.ts";
import { createGalleryHandler } from "./service.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const storage = admin.storage.from("mv-video-assets");
const feedWorker = createFeedWorker(admin);
const gallery = createGalleryHandler({
  affiliateContent: async (owner, productId, product) => {
    const review = isShopeeReviewer(owner);
    const { data: row, error } = await admin.from("mv_products").select("connection_id,mv_connections!inner(status)")
      .eq("user_id", owner).eq("id", productId).eq("platform_id", "shopee")
      .eq("mv_connections.status", review ? "disconnected" : "connected").maybeSingle();
    if (error) throw error;
    if (!row) return mergeFeedContent([]);
    let feedConnection = row.connection_id;
    if (review) {
      const { data, error: contextError } = await admin.rpc("mv_shopee_review_context", { p_user_id: owner }).maybeSingle();
      if (contextError) throw contextError;
      const access = data as ReviewConnection | null;
      if (!access || access.review_connection_id !== row.connection_id) return mergeFeedContent([]);
      feedConnection = access.source_connection_id;
    }
    const { data: entries, error: readError } = await admin.from("mv_shopee_feed_items").select("content")
      .eq("connection_id", feedConnection).eq("shop_id", product.shopId).eq("item_id", product.itemId)
      .order("feed_day", { ascending: false }).order("updated_at", { ascending: false }).order("reference_id");
    if (readError) throw readError;
    const content = mergeFeedContent(entries.map(entry => entry.content as FeedContent));
    if (entries.length) return { ...content, catalogStatus: "available" as const };
    const { data: syncing, error: syncError } = await admin.from("mv_shopee_feed_cursors").select("datafeed_id")
      .eq("connection_id", feedConnection).is("completed_at", null)
      .gte("feed_day", new Date(Date.now() - 86400000).toISOString().slice(0, 10)).limit(1);
    if (syncError) throw syncError;
    return { ...content, catalogStatus: syncing.length ? "syncing" as const : "absent" as const };
  },
  authenticate: async token => { if (!token) return null; const { data, error } = await auth.auth.getUser(token); return error ? null : data.user?.id ?? null; },
  findProduct: async (owner, id) => {
    const { data, error } = await admin.from("mv_products").select("platform_id,shop_id,item_id,title,image_url,product_url").eq("user_id", owner).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? { platform: data.platform_id, shopId: data.shop_id, itemId: data.item_id, title: data.title, imageUrl: data.image_url, productUrl: data.product_url } : null;
  },
  store: async (path, bytes, mime, tryUploadFirst) => {
    const upload = () => storage.upload(path, bytes, { contentType: mime, upsert: false, cacheControl: "3600" });
    const first = tryUploadFirst ? await upload() : null;
    if (first && !first.error) return;
    const { data: existing } = await storage.download(path);
    const hash = async (input: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(input))), v => v.toString(16).padStart(2, "0")).join("");
    const expected = path.match(/-([a-f0-9]{64})\./)![1];
    if (existing && existing.size <= 5 * 1024 * 1024 && await hash(new Uint8Array(await existing.arrayBuffer())) === expected) return;
    if (existing) throw new Error("cached_photo_mismatch");
    const { error } = first ?? await upload();
    if (error) {
      if (first) throw error;
      const { data: concurrent } = await storage.download(path);
      if (!concurrent || concurrent.size > 5 * 1024 * 1024 || await hash(new Uint8Array(await concurrent.arrayBuffer())) !== expected) throw error;
    }
  },
});
Deno.serve(async request => {
  if (request.method === "POST" && !request.headers.has("origin") && !request.headers.has("authorization")) {
    const input = await request.text();
    if (input.length <= 128) {
      let lease: unknown;
      try { lease = JSON.parse(input)?.feedSyncLease; } catch { /* Handled by gallery authentication. */ }
      if (typeof lease === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(lease)) return feedWorker(lease);
    }
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return gallery(request);
});
