function label(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 120) : "";
}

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
    const imageUrl = image && image.protocol === "https:" && !image.username && !image.password && !image.port &&
      (image.hostname === "mlstatic.com" || image.hostname.endsWith(".mlstatic.com")) ? image.href : null;
    const price = typeof product.price === "number" ? product.price : null;
    return [{
      id: product.source_id,
      title: product.title,
      observedAt: typeof product.source_fetched_at === "string" && Number.isFinite(Date.parse(product.source_fetched_at)) ? product.source_fetched_at : null,
      imageUrl,
      price: price !== null && Number.isFinite(price) && price > 0 && product.currency === "BRL" ? price : null,
      sold: label(product.sold_label),
      originalPrice: typeof product.original_price === "number" && Number.isFinite(product.original_price) && product.original_price > 0 && price !== null && Number.isFinite(price) && price > 0 && product.original_price > price && product.currency === "BRL" ? product.original_price : null,
      discount: price !== null && Number.isFinite(price) && price > 0 && product.currency === "BRL" ? label(product.discount_label) : "",
      rating: label(product.rating_label),
      commission: label(product.commission_label),
    }];
  });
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

// Explicit owner check also guards the sharing action after a session change.
export function canSharePrivateLink(ownerId: string | undefined, currentOwnerId: string | undefined, links: Map<string,string>, sourceId: string, url: string) {
  return Boolean(ownerId && ownerId === currentOwnerId && links.get(sourceId) === url);
}
