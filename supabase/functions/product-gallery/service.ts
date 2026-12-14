import { mergeFeedContent } from "./feed-content.ts";
import { approvedPhoto, discoverPhotos, GalleryError, readPhoto, type GalleryProduct } from "./gallery.ts";

export interface GalleryDependencies {
  authenticate(token: string): Promise<string | null>;
  findProduct(userId: string, productId: string): Promise<GalleryProduct | null>;
  store(path: string, bytes: Uint8Array, mime: string, tryUploadFirst?: boolean): Promise<void>;
  fetcher?: typeof fetch;
  affiliateContent?(userId: string, productId: string, product: GalleryProduct): Promise<ReturnType<typeof mergeFeedContent> & { catalogStatus?: "available" | "syncing" | "absent" | "unavailable" }>;
}
const verifiedTtl = 10 * 60_000;
const maxVerified = 512;
type StoredPhoto = { hash: string; size: number; path: string; expires: number };

const allowedOrigins = new Set(["https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev", "http://localhost:3000", "http://localhost:4173"]);
export function createGalleryHandler(deps: GalleryDependencies) {
  const pending = new Map<string, Promise<unknown>>(); const recent = new Map<string, number[]>();
  const verified = new Map<string, StoredPhoto>();
  return async (req: Request) => {
    const origin = req.headers.get("origin");
    const headers = { "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev", "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", Vary: "Origin" };
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
    if (origin && !allowedOrigins.has(origin)) return json({ error: "origin_not_allowed", message: "Origem não autorizada." }, 403);
    if (req.method === "OPTIONS") return new Response(null, { headers });
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    try {
      const token = req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
      const user = await deps.authenticate(token); if (!user) return json({ error: "unauthorized", message: "Entre na sua conta para buscar fotos do anúncio." }, 401);
      const text = await req.text(); if (text.length > 1024) return json({ error: "request_too_large" }, 413);
      let body; try { body = JSON.parse(text); } catch { return json({ error: "invalid_request" }, 400); }
      const id = body?.productId;
      if (typeof id !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) return json({ error: "invalid_product", message: "Selecione um produto do seu catálogo." }, 400);
      const product = await deps.findProduct(user, id); if (!product) return json({ error: "product_not_found", message: "O produto não foi encontrado nesta conta." }, 404);
      const campaign = body?.purpose === "campaign";
      const listingOnly = body?.purpose === "listing" && product.platform === "shopee";
      const mode = body?.purpose === "details" ? "details" : listingOnly ? "listing" : campaign ? "campaign" : "gallery";
      const key = `${user}:${id}:${mode}`;
      if (pending.has(key)) return json(await pending.get(key));
      const now = Date.now();
      for (const [owner, times] of recent) if (now - times[times.length - 1] >= 20000) recent.delete(owner);
      const bucket = `${user}:${mode}`;
      const requests = (recent.get(bucket) ?? []).filter(time => now - time < 20000);
      if (requests.length >= (mode === "gallery" ? 1 : 7)) return json({ error: "rate_limited", message: "Aguarde alguns segundos antes de buscar novas fotos." }, 429);
      recent.set(bucket, [...requests, now]);
      const task = (async () => {
        const cover = approvedPhoto(product.imageUrl);
        const affiliate: Awaited<ReturnType<NonNullable<GalleryDependencies["affiliateContent"]>>> = product.platform === "shopee" && deps.affiliateContent
          ? await deps.affiliateContent(user, id, product)
          : mergeFeedContent([]);
        if (listingOnly) {
          const photos = new Map<string, string>();
          if (cover) photos.set(cover, "catalog");
          for (const photo of affiliate.photos) {
            const url = approvedPhoto(photo.url);
            if (url && !photos.has(url) && photos.size < 30) photos.set(url, photo.source);
          }
          return { photos: [...photos].map(([url, source]) => ({ url, source })),
            details: affiliate.details, catalogStatus: affiliate.catalogStatus };
        }
        if (body?.purpose === "details" && product.platform === "shopee") {
          return { photos: [], details: affiliate.details, source: "affiliate-feed", catalogStatus: affiliate.catalogStatus };
        }
        const listing = product.platform === "shopee"
          ? { urls: cover ? [cover] : [], source: "cover" as const, details: affiliate.details, candidates: 0, warning: undefined }
          : await discoverPhotos(product, deps.fetcher, campaign);
        const urls = [...new Set([...listing.urls, ...affiliate.photos.map(photo => photo.url)])];
        const origins = new Map(affiliate.photos.map(photo => [photo.url, photo.source]));
        const photos: { path: string; primary?: boolean; bytes?: number; source?: string }[] = [];
        const hashes = new Set<string>();
        let bytesTotal = 0, failed = 0, approved = 0;
        const deadline = Date.now() + 30_000;
        const sources = new Set<string>();
        let cacheHits = 0;
        if (product.platform === "shopee" && campaign) {
          // Keep the official URL ordering, but parallelize each bounded batch.
          let cursor = 0;
          for (; cursor < urls.length && Date.now() < deadline; cursor += 6) {
            const batch = urls.slice(cursor, cursor + 6);
            const results = await Promise.allSettled(batch.map(async url => {
              const key = JSON.stringify([user, id, url]);
              const cached = body.refresh === true ? undefined : verified.get(key);
              if (cached && cached.expires > Date.now()) { cacheHits++; return cached; }
              const image = await readPhoto(url, deps.fetcher, 5000);
              const path = `${user}/inputs/gallery-${id}-${image.hash}.${image.ext}`;
              return { hash: image.hash, size: image.bytes.length, path, key, image, expires: 0 };
            }));
            const writes: { path: string; primary: boolean; bytes: number; source: string;
              hash: string; commit: Promise<void> }[] = [];
            const batchHashes = new Set<string>();
            let batchBytes = 0;
            for (const [index, result] of results.entries()) {
              if (result.status === "rejected") { failed++; continue; }
              approved++;
              const item = result.value;
              if (hashes.has(item.hash) || batchHashes.has(item.hash)) continue;
              if (bytesTotal + batchBytes + item.size > 30 * 1024 * 1024) { failed++; continue; }
              batchHashes.add(item.hash);
              batchBytes += item.size;
              const url = batch[index];
              const source = url === cover ? "catalog" : origins.get(url) ?? "affiliate-feed";
              const commit = "image" in item && item.image ? deps.store(item.path, item.image.bytes, item.image.mime, true)
                .then(() => {
                  if (!verified.has(item.key) && verified.size >= maxVerified) {
                    const first = verified.keys().next().value;
                    if (first) verified.delete(first);
                  }
                  verified.set(item.key, { hash: item.hash, size: item.size, path: item.path, expires: Date.now() + verifiedTtl });
                }) : Promise.resolve();
              writes.push({ hash: item.hash, path: item.path, primary: url === cover, bytes: item.size, source, commit });
            }
            const saved = await Promise.allSettled(writes.map(item => item.commit));
            for (const [index, result] of saved.entries()) {
              if (result.status === "rejected") { failed++; continue; }
              const { hash, path, primary, bytes, source } = writes[index];
              photos.push({ path, primary: primary || photos.length === 0, bytes, source });
              bytesTotal += bytes;
              hashes.add(hash);
              sources.add(source);
            }
          }
          failed += Math.max(0, urls.length - cursor);
        } else {
          for (let cursor = 0; cursor < urls.length && Date.now() < deadline; cursor += 3) {
            const batch = urls.slice(cursor, cursor + 3);
            const images = await Promise.allSettled(batch.map(url => readPhoto(url, deps.fetcher)));
            for (const [index, result] of images.entries()) {
              if (result.status === "rejected") { failed++; continue; }
              approved++;
              const image = result.value;
              if (hashes.has(image.hash)) continue;
              if (bytesTotal + image.bytes.length > 30 * 1024 * 1024) { failed++; continue; }
              const url = batch[index];
              const primary = url === cover || photos.length === 0;
              const source = url === cover ? "catalog" : origins.get(url) ?? "listing";
              const path = `${user}/inputs/gallery-${id}-${image.hash}.${image.ext}`;
              try {
                await deps.store(path, image.bytes, image.mime);
                hashes.add(image.hash); bytesTotal += image.bytes.length; sources.add(source);
                photos.push(campaign ? { path, primary, bytes: image.bytes.length, source } : { path });
              } catch { failed++; }
            }
          }
        }
        if (!photos.length && product.platform !== "shopee") throw new GalleryError(422, "gallery_unavailable", "Não foi possível carregar fotos deste anúncio. Selecione as fotos salvas no seu dispositivo para analisar.");
        const source = sources.has("listing") ? "listing" : sources.has("affiliate-feed") || sources.has("description") ? "affiliate-feed" : "cover";
        const counts = { listingCandidates: listing.candidates ?? 0, listingUrls: listing.source === "listing" ? listing.urls.length : 0,
          feedUrls: affiliate.photos.length, validatedFiles: approved, stored: photos.length };
        if (campaign) console.info(JSON.stringify({ event: "shopee_listing_gallery", shopId: product.shopId, itemId: product.itemId, source, ...counts, cacheHits, failed, elapsedMs: Date.now() - now }));
        return { photos, source, catalogStatus: affiliate.catalogStatus, details: listing.details, counts, checkedAt: new Date().toISOString(), listingUrl: `https://shopee.com.br/product/${product.shopId}/${product.itemId}`, productTitle: product.title, warning: photos.length <= 1 ? listing.warning : undefined, failed };
      })();
      pending.set(key, task);
      try { return json(await task); } finally { pending.delete(key); }
    } catch (error) {
      if (error instanceof GalleryError) return json({ error: error.code, message: error.message }, error.status);
      return json({ error: "gallery_unavailable", message: "Não foi possível buscar as fotos agora. Tente novamente ou selecione fotos do seu dispositivo." }, 503);
    }
  };
}
