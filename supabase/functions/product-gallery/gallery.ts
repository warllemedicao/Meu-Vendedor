export interface GalleryProduct { platform: string; shopId: string; itemId: string; title: string; imageUrl: string | null; productUrl?: string | null }
export class GalleryError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
export function approvedPhoto(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  // Shopee's gallery sometimes contains image IDs rather than full URLs.
  if (/^(?:[a-z]{2}-)?[a-z0-9][a-z0-9-]{15,150}$/i.test(value)) value = `https://cf.shopee.com.br/file/${value}`;
  try {
    const url = new URL(value as string);
    if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") return null;
    if (!(url.hostname === "cf.shopee.com.br" || url.hostname === "cf.shopee.com" || /^[a-z0-9-]+\.img\.susercontent\.com$/.test(url.hostname))) return null;
    const rootCdn = /^(?:down|up)(?:-[a-z0-9]+)*\.img\.susercontent\.com$/.test(url.hostname);
    const path = url.pathname.match(/^\/(file\/)?([a-z0-9][a-z0-9_-]{0,150}?)(?:_tn)?(?:\.(?:jpe?g|png|webp))?(?:@resize_w[0-9]{1,5}_nl(?:\.webp)?)?$/i);
    if (!path || (!path[1] && !rootCdn)) return null;
    url.hash = ""; url.search = "";
    url.pathname = url.pathname.replace(/@resize_w[0-9]{1,5}_nl(?:\.webp)?$/i, "").replace(/_tn(?=\.|$)/, "");
    return url.href;
  } catch { return null; }
}
function parseJson(text: string): unknown {
  return JSON.parse(text.replace(/"(itemid|itemId|item_id|shopid|shopId|shop_id)"\s*:\s*(\d+)/g, '"$1":"$2"'));
}
function normalizeTitle(s: string) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

/** Parse only the requested product's structured gallery, never unrelated <img> or recommendation cards. */
export type ListingDetails = { name?: string; description?: string; specifications?: string[]; variations?: string[] };
function text(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}
function parseListing(html: string, product: GalleryProduct, strict: boolean) {
  const details: ListingDetails = {};
  let candidates = 0;
  const found = new Set<string>(); let visited = 0;
  const add = (v: unknown) => {
    if (Array.isArray(v)) { v.slice(0, 20).forEach(add); return; }
    if (v && typeof v === "object") { add((v as Record<string, unknown>).url ?? (v as Record<string, unknown>).contentUrl); return; }
    if (typeof v === "string") candidates++;
    const url = approvedPhoto(v);
    if (url && found.size < 12 && ![...found].some(existing => imageIdentity(existing) === imageIdentity(url))) found.add(url);
  };
  function walk(value: unknown, depth = 0) {
    if (depth > 14 || ++visited > 10000 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.slice(0, 100).forEach(v => walk(v, depth + 1)); return; }
    const obj = value as Record<string, unknown>;
    const exactItem = String(obj.itemid ?? obj.itemId ?? obj.item_id ?? "") === product.itemId && String(obj.shopid ?? obj.shopId ?? obj.shop_id ?? "") === product.shopId;
    const types = Array.isArray(obj["@type"]) ? obj["@type"] : [obj["@type"]];
    // A matching title or explicit canonical identity is required for JSON-LD Product nodes.
    const canonical = typeof obj.url === "string" ? obj.url : typeof obj["@id"] === "string" ? obj["@id"] : "";
    let exactUrl = false;
    try { const url = new URL(canonical); exactUrl = sameShopeeListing(url, product); } catch { /* Missing canonical URL. */ }
    const exactTitle = typeof obj.name === "string" && normalizeTitle(obj.name) === normalizeTitle(product.title);
    const declaredIdentity = obj.itemid !== undefined || obj.itemId !== undefined || obj.shopid !== undefined || obj.shopId !== undefined || obj.item_id !== undefined || obj.shop_id !== undefined;
    if (exactItem || (types.includes("Product") && !declaredIdentity && (exactUrl || !strict && !canonical && exactTitle))) {
      add(obj.images); add(obj.image); add(obj.image_urls); add(obj.imageUrls);
      if (exactItem || exactUrl) {
        details.name ||= text(obj.name ?? obj.title, 260);
        details.description ||= text(obj.description, 2500);
        const properties = obj.additionalProperty ?? obj.attributes;
        if (!details.specifications?.length && Array.isArray(properties)) {
          details.specifications = properties.slice(0, 20).flatMap(prop => {
            const name = text(prop?.name, 70);
            const value = text(prop?.value, 140);
            return name && value ? [`${name}: ${value}`] : [];
          });
        }
        const variations = obj.tier_variations ?? obj.tierVariations;
        if (!details.variations?.length && Array.isArray(variations)) {
          details.variations = variations.slice(0, 6).flatMap(row => {
            const name = text(row?.name, 70);
            const options = Array.isArray(row?.options) ? row.options.slice(0, 12).map((option: unknown) => text(option, 70)).filter(Boolean) : [];
            return name && options.length ? [`${name}: ${options.join(", ")}`] : [];
          });
        }
      }
    }
    for (const [key, child] of Object.entries(obj)) {
      if (/recommend|related|suggest|similar|carousel|description|review|variation|model/i.test(key)) continue;
      walk(child, depth + 1);
    }
  }
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attributes = script[1]; const content = script[2].trim();
    if (/application\/ld\+json|application\/json|__NEXT_DATA__|__INITIAL_STATE__/i.test(attributes)) {
      try { walk(parseJson(content)); } catch { /* Unparseable scripts are not evaluated. */ }
    } else {
      const match = content.match(/^(?:window\.)?__(?:INITIAL_STATE|PRELOADED_STATE)__\s*=\s*([\s\S]*?);?\s*$/);
      if (match) try { walk(parseJson(match[1].replace(/;$/, ""))); } catch { /* Never eval page JavaScript. */ }
    }
  }
  return { urls: [...found], details, candidates };
}
export function listingPhotos(html: string, product: GalleryProduct, strict = false) {
  return parseListing(html, product, strict).urls;
}
function imageIdentity(url: string) {
  return new URL(url).pathname.replace(/^\/file\//, "/").replace(/\.(?:jpe?g|png|webp)$/i, "");
}
async function bounded(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error("source_unavailable"); }
  if (Number(response.headers.get("content-length")) > limit) { await response.body.cancel(); throw new Error("source_too_large"); }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; total += value.length; if (total > limit) throw new Error("source_too_large"); chunks.push(value); } }
  finally { await reader.cancel(); }
  const bytes = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; } return bytes;
}
function sameShopeeListing(url: URL, product: GalleryProduct) {
  if (url.protocol !== "https:" || !["shopee.com.br", "www.shopee.com.br"].includes(url.hostname) || url.port || url.username || url.password) return false;
  const path = url.pathname.replace(/\/$/, "");
  return path === `/product/${product.shopId}/${product.itemId}` ||
    path.endsWith(`-i.${product.shopId}.${product.itemId}`);
}

async function listingResponse(product: GalleryProduct, fetcher: typeof fetch, followSameItem: boolean) {
  let url = new URL(`https://shopee.com.br/product/${product.shopId}/${product.itemId}`);
  try {
    const original = new URL(product.productUrl ?? "");
    if (sameShopeeListing(original, product)) { original.search = ""; original.hash = ""; url = original; }
  } catch { /* Use the canonical address from the confirmed pair. */ }
  const signal = AbortSignal.timeout(10_000);
  for (let hop = 0; hop < 3; hop++) {
    const result = await fetcher(url.href, { headers: { Accept: "text/html", "User-Agent": "MeuVendedor/1.0 product-gallery" }, redirect: "manual", signal });
    const target = result.headers.get("Location");
    if (!followSameItem || ![301, 302, 303, 307, 308].includes(result.status) || !target) return result;
    await result.body?.cancel();
    const next = new URL(target, url);
    if (!sameShopeeListing(next, product)) throw new Error("unverified_listing_redirect");
    next.search = ""; next.hash = "";
    url = next;
  }
  throw new Error("too_many_listing_redirects");
}

export async function discoverPhotos(product: GalleryProduct, fetcher: typeof fetch = fetch, strict = false): Promise<{ urls: string[]; source: "listing" | "cover"; warning?: string; details?: ListingDetails; candidates?: number }> {
  if (product.platform !== "shopee" || !/^\d{1,20}$/.test(product.shopId) || !/^\d{1,20}$/.test(product.itemId)) throw new GalleryError(422, "unsupported_source", "A busca de fotos está disponível para anúncios Shopee do seu catálogo.");
  const cover = approvedPhoto(product.imageUrl);
  const fallback = { urls: cover ? [cover] : [], source: "cover" as const, warning: "Neste acesso ao anúncio, só conseguimos importar a foto principal. O anúncio pode ter outras fotos: abra-o na Shopee, salve as imagens desejadas e use Analisar fotos do dispositivo." };
  try {
    const response = await listingResponse(product, fetcher, strict);
    const html = new TextDecoder().decode(await bounded(response, 3 * 1024 * 1024));
    const listing = parseListing(html, product, strict);
    return listing.urls.length ? { ...listing, source: "listing" } : { ...fallback, details: listing.details, candidates: listing.candidates };
  } catch { return fallback; }
}
export async function readPhoto(url: string, fetcher: typeof fetch = fetch, timeout = 12000) {
  let current = approvedPhoto(url); if (!current) throw new Error("invalid_photo_source");
  const signal = AbortSignal.timeout(timeout);
  for (let hop = 0; hop < 3; hop++) {
    const response: Response = await fetcher(current, { redirect: "manual", signal, headers: { Accept: "image/jpeg,image/png,image/webp" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location: string | null = response.headers.get("Location"); await response.body?.cancel();
      current = location ? approvedPhoto(new URL(location, current).href) : null;
      if (!current) throw new Error("invalid_photo_redirect"); continue;
    }
    const bytes = await bounded(response, 5 * 1024 * 1024); const ascii = new TextDecoder("ascii");
    const type = bytes.length >= 16 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? { mime: "image/jpeg", ext: "jpg" }
      : bytes.length >= 16 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v) ? { mime: "image/png", ext: "png" }
      : bytes.length >= 16 && ascii.decode(bytes.slice(0,4)) === "RIFF" && ascii.decode(bytes.slice(8,12)) === "WEBP" ? { mime: "image/webp", ext: "webp" } : null;
    if (!type) throw new Error("invalid_photo_content");
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))), v => v.toString(16).padStart(2, "0")).join("");
    return { bytes, ...type, hash };
  }
  throw new Error("too_many_redirects");
}
