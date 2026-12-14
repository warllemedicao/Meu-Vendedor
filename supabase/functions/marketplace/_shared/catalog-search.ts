import { BROWSE_QUERY, IntegrationError, normalizeProduct, shopeeRequest, type ShopeeCredentials } from "./shopee.ts";

export type CatalogIdentity = { shop_id: string; item_id: string };
export function catalogOptions(body: Record<string, unknown>) {
  const active = body.catalog === true;
  const photoMode: "single" | "multiple" | null = active && typeof body.singlePhoto === "boolean"
    ? body.singlePhoto ? "single" : "multiple"
    : null;
  const photos = active && (photoMode === "multiple" || body.photos === true);
  const description = active && body.description === true;
  const technical = active && body.technical === true;
  const priority = active && body.sort === "content";
  return { active, photoMode, photos, description, technical, priority, filtered: photoMode !== null || photos || description || technical };
}

export function matchesKnownPhotos(mode: ReturnType<typeof catalogOptions>["photoMode"], count: number) {
  if (mode === "single") return count === 1;
  if (mode === "multiple") return count >= 2;
  return true;
}

export async function verifyCatalogOffers(credentials: ShopeeCredentials, candidates: CatalogIdentity[], fetcher: typeof fetch = fetch) {
  const ids = candidates.slice(0, 12).filter(id => /^\d{1,20}$/.test(id.shop_id) && /^\d{1,20}$/.test(id.item_id));
  if (!ids.length) return [];
  const fields = BROWSE_QUERY.match(/nodes\{([^{}]+)\}/)?.[1];
  const query = `query CatalogCandidates{${ids.map((id, i) =>
    `offer${i}:productOfferV2(itemId:${id.item_id},shopId:${id.shop_id},page:1,limit:20,sortType:2){nodes{${fields}}}`).join(" ")}}`;
  const data = await shopeeRequest(credentials, query, {}, fetcher);
  return ids.flatMap((id, index) => {
    const nodes = (data[`offer${index}`] as { nodes?: unknown[] } | undefined)?.nodes;
    if (!Array.isArray(nodes)) throw new IntegrationError("invalid_response", "A Shopee devolveu uma confirmação incompleta das ofertas.");
    for (const value of nodes) {
      const offer = normalizeProduct(value);
      if (offer.shop_id === id.shop_id && offer.item_id === id.item_id &&
          (!offer.offer_ends_at || Date.parse(offer.offer_ends_at) > Date.now())) return [offer];
    }
    return [];
  });
}
