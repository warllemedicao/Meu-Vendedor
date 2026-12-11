import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { createAffiliatePhotoIndex } from "./affiliate-feed.ts";
import { decryptCredentials, encryptionKey } from "../marketplace/_shared/credentials.ts";
import { validateCredentials } from "../marketplace/_shared/shopee.ts";
import { createGalleryHandler } from "./service.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const storage = admin.storage.from("mv-video-assets");
const affiliatePhotoIndex = createAffiliatePhotoIndex();
Deno.serve(createGalleryHandler({
  affiliatePhotos: async (owner, productId, product) => {
    const { data: row, error } = await admin.from("mv_products").select("connection_id")
      .eq("user_id", owner).eq("id", productId).eq("platform_id", "shopee").maybeSingle();
    if (error || !row) return [];
    const { data: secret, error: secretError } = await admin.from("mv_connection_secrets").select("encrypted_value")
      .eq("connection_id", row.connection_id).maybeSingle();
    if (secretError || !secret) return [];
    const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
    const credentials = validateCredentials(await decryptCredentials(secret.encrypted_value, key, owner));
    return affiliatePhotoIndex(row.connection_id, credentials, product.shopId, product.itemId);
  },
  authenticate: async token => { if (!token) return null; const { data, error } = await auth.auth.getUser(token); return error ? null : data.user?.id ?? null; },
  findProduct: async (owner, id) => {
    const { data, error } = await admin.from("mv_products").select("platform_id,shop_id,item_id,title,image_url,product_url").eq("user_id", owner).eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? { platform: data.platform_id, shopId: data.shop_id, itemId: data.item_id, title: data.title, imageUrl: data.image_url, productUrl: data.product_url } : null;
  },
  store: async (path, bytes, mime) => {
    const { data: existing } = await storage.download(path);
    const hash = async (input: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(input))), v => v.toString(16).padStart(2, "0")).join("");
    const expected = path.match(/-([a-f0-9]{64})\./)![1];
    if (existing && existing.size <= 5 * 1024 * 1024 && await hash(new Uint8Array(await existing.arrayBuffer())) === expected) return;
    if (existing) throw new Error("cached_photo_mismatch");
    const { error } = await storage.upload(path, bytes, { contentType: mime, upsert: false, cacheControl: "3600" });
    if (error) {
      const { data: concurrent } = await storage.download(path);
      if (!concurrent || concurrent.size > 5 * 1024 * 1024 || await hash(new Uint8Array(await concurrent.arrayBuffer())) !== expected) throw error;
    }
  },
}));
