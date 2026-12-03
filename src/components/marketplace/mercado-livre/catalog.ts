const label = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 300) : "";

export function catalogProducts(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("products" in payload) || !Array.isArray(payload.products)) {
    throw new Error("Catálogo indisponível.");
  }
  const seen = new Set<string>();
  return payload.products.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const product = entry as Record<string, unknown>;
    if (product.marketplace !== "mercado_livre" || typeof product.source_id !== "string" || !product.source_id ||
        seen.has(product.source_id) || typeof product.title !== "string" || !product.title.trim()) return [];
    seen.add(product.source_id);
    const image = typeof product.image_url === "string" ? URL.parse(product.image_url) : null;
    const marketplaceImage = image && image.protocol === "https:" && !image.username && !image.password && !image.port &&
      (image.hostname === "mlstatic.com" || image.hostname.endsWith(".mlstatic.com")) ? image.href : null;
    const imageUrl = marketplaceImage ?? (product.product_id === "MLB50196683" ? "/mercado-livre/playstation-300.jpg" : null);
    const originalUrl = typeof product.product_url === "string" ? URL.parse(product.product_url) : null;
    const productUrl = originalUrl && originalUrl.protocol === "https:" && !originalUrl.username && !originalUrl.password && !originalUrl.port &&
      (originalUrl.hostname === "mercadolivre.com.br" || originalUrl.hostname.endsWith(".mercadolivre.com.br")) ? originalUrl.href : null;
    const price = typeof product.price === "number" ? product.price : null;
    const original = typeof product.original_price === "number" ? product.original_price : null;
    return [{
      id: product.source_id,
      title: product.title,
      imageUrl,
      productUrl,
      price: price !== null && Number.isFinite(price) && price > 0 && product.currency === "BRL" ? price : null,
      sold: label(product.sold_label),
      originalPrice: original !== null && Number.isFinite(original) && price !== null && Number.isFinite(price) && price > 0 && original > price && product.currency === "BRL" ? original : null,
      discount: label(product.discount_label),
      commission: label(product.commission_label),
      rating: label(product.rating_label),
    }];
  });
}

type CatalogProduct = ReturnType<typeof catalogProducts>[number];

export function mergeCatalogProducts(current: CatalogProduct[], saved: CatalogProduct[]) {
  const products = new Map(current.map((product) => [product.id, product]));
  for (const product of saved) {
    const latest = products.get(product.id);
    if (!latest) products.set(product.id, product);
    else if (!latest.imageUrl && product.imageUrl) products.set(product.id, { ...latest, imageUrl: product.imageUrl });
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
