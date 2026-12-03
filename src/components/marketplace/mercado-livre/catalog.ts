const label = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 300) : "";

const verifiedPhotos = new Map([
  ["MLB18725308", "/mercado-livre/fotos/MLB18725308.webp"],
  ["MLB19506691", "/mercado-livre/fotos/MLB19506691.webp"],
  ["MLB19605864", "/mercado-livre/fotos/MLB19605864.webp"],
  ["MLB24741981", "/mercado-livre/fotos/MLB24741981.webp"],
  ["MLB25371983", "/mercado-livre/fotos/MLB25371983.webp"],
  ["MLB40183187", "/mercado-livre/fotos/MLB40183187.webp"],
  ["MLB40367994", "/mercado-livre/fotos/MLB40367994.webp"],
  ["MLB44748387", "/mercado-livre/fotos/MLB44748387.webp"],
  ["MLB50196683", "/mercado-livre/playstation-300.jpg"],
  ["MLB5249237701", "/mercado-livre/fotos/MLB5249237701.webp"],
  ["MLB54961455", "/mercado-livre/fotos/MLB54961455.webp"],
  ["MLB58885190", "/mercado-livre/fotos/MLB58885190.webp"],
  ["MLB64883205", "/mercado-livre/fotos/MLB64883205.webp"],
  ["MLB79391617", "/mercado-livre/fotos/MLB79391617.webp"],
  ["MLB84366653", "/mercado-livre/fotos/MLB84366653.webp"],
]);

function parseUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try { return new URL(value); } catch { return null; }
}

export function catalogProducts(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("products" in payload) || !Array.isArray(payload.products)) {
    throw new Error("Catálogo indisponível.");
  }
  const parsed = payload.products.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const product = entry as Record<string, unknown>;
    if (product.marketplace !== "mercado_livre" || typeof product.source_id !== "string" || !product.source_id ||
        typeof product.title !== "string" || !product.title.trim()) return [];
    const image = parseUrl(product.image_url);
    const imageUrl = image && image.protocol === "https:" && !image.username && !image.password && !image.port &&
      (image.hostname === "mlstatic.com" || image.hostname.endsWith(".mlstatic.com")) ? image.href : null;
    const fallbackImageUrl = (typeof product.product_id === "string" ? verifiedPhotos.get(product.product_id) : undefined)
      ?? verifiedPhotos.get(product.source_id) ?? null;
    const originalUrl = parseUrl(product.product_url);
    const productUrl = originalUrl && originalUrl.protocol === "https:" && !originalUrl.username && !originalUrl.password && !originalUrl.port &&
      (originalUrl.hostname === "mercadolivre.com.br" || originalUrl.hostname.endsWith(".mercadolivre.com.br")) ? originalUrl.href : null;
    const price = typeof product.price === "number" ? product.price : null;
    const original = typeof product.original_price === "number" ? product.original_price : null;
    return [{
      id: product.source_id,
      title: product.title,
      imageUrl,
      fallbackImageUrl,
      productUrl,
      price: price !== null && Number.isFinite(price) && price > 0 && product.currency === "BRL" ? price : null,
      sold: label(product.sold_label),
      originalPrice: original !== null && Number.isFinite(original) && price !== null && Number.isFinite(price) && price > 0 && original > price && product.currency === "BRL" ? original : null,
      discount: label(product.discount_label),
      commission: typeof product.commission_label === "string" && /\d+(?:[.,]\d+)?\s*%/.test(product.commission_label) && !/[{}]/.test(product.commission_label)
        ? label(product.commission_label) : "",
      rating: label(product.rating_label),
    }];
  });
  // Snapshots can repeat an announcement. Keep the first record's fields,
  // but recover a known image from a later snapshot of the same announcement.
  const unique = new Map<string, (typeof parsed)[number]>();
  for (const product of parsed) {
    const first = unique.get(product.id);
    if (!first) unique.set(product.id, product);
    else unique.set(product.id, {
      ...first,
      imageUrl: first.imageUrl ?? product.imageUrl,
      fallbackImageUrl: first.fallbackImageUrl ?? product.fallbackImageUrl,
    });
  }
  return [...unique.values()];
}

type CatalogProduct = ReturnType<typeof catalogProducts>[number];

export function mergeCatalogProducts(current: CatalogProduct[], saved: CatalogProduct[]) {
  const products = new Map(current.map((product) => [product.id, product]));
  for (const product of saved) {
    const latest = products.get(product.id);
    if (!latest) products.set(product.id, product);
    else products.set(product.id, {
      ...latest,
      imageUrl: latest.imageUrl ?? product.imageUrl,
      fallbackImageUrl: latest.fallbackImageUrl ?? product.fallbackImageUrl,
    });
  }
  return [...products.values()];
}

export function privateAffiliateLinks(rows: { source_id: string; affiliate_url: string }[]) {
  const links = new Map<string, string>();
  for (const row of rows) {
    const url = URL.parse(row.affiliate_url);
    if (url?.origin === "https://meli.la" && !url.username && !url.password &&
        /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) && !url.search && !url.hash) {
      links.set(row.source_id, url.href);
    }
  }
  return links;
}
