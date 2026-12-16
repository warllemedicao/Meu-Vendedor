import { BROWSE_QUERY, IntegrationError, normalizeProduct, shopeeRequest, type ShopeeCredentials } from "./shopee.ts";

export type CatalogIdentity = { shop_id: string; item_id: string };
export function catalogOptions(body: Record<string, unknown>) {
  const active = body.catalog === true;
  const namedSearch = typeof body.keyword === "string" && Boolean(body.keyword.trim());
  // Clearing filters during a name search must not silently exclude listings
  // that have only the official cover. Keep the initial multi-photo feed.
  const photoMode: "single" | "multiple" | null = active && typeof body.singlePhoto === "boolean"
    ? body.singlePhoto ? "single" : namedSearch && body.photos !== true ? null : "multiple"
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

export async function verifyCatalogOffers(credentials: ShopeeCredentials, candidates: CatalogIdentity[], fetcher: typeof fetch = fetch, onPartial: () => void = () => {}) {
  const ids = candidates.slice(0, 12).filter(id => /^\d{1,20}$/.test(id.shop_id) && /^\d{1,20}$/.test(id.item_id));
  if (!ids.length) return [];
  const fields = BROWSE_QUERY.match(/nodes\{([^{}]+)\}/)?.[1];
  type Offer = ReturnType<typeof normalizeProduct>;
  function read(id: CatalogIdentity, value: unknown): Offer[] {
    const nodes = (value as { nodes?: unknown[] } | undefined)?.nodes;
    if (!Array.isArray(nodes)) throw new IntegrationError("invalid_response", "A Shopee devolveu uma confirmação incompleta das ofertas.");
    for (const value of nodes) {
      let offer: Offer;
      try { offer = normalizeProduct(value); } catch (error) {
        if (!(error instanceof IntegrationError) || error.code !== "invalid_response") throw error;
        continue;
      }
      if (offer.shop_id === id.shop_id && offer.item_id === id.item_id &&
          (!offer.offer_ends_at || Date.parse(offer.offer_ends_at) > Date.now())) return [offer];
    }
    return [];
  }
  const argument = (id: CatalogIdentity) => `productOfferV2(itemId:${id.item_id},shopId:${id.shop_id},page:1,limit:20,sortType:2){nodes{${fields}}}`;
  const query = `query CatalogCandidates{${ids.map((id, i) => `offer${i}:${argument(id)}`).join(" ")}}`;
  const results = new Map<number, Offer[]>();
  let pending: number[] = [];
  try {
    const data = await shopeeRequest(credentials, query, {}, fetcher);
    for (const [i, id] of ids.entries()) {
      try { results.set(i, read(id, data[`offer${i}`])); }
      catch { pending.push(i); }
    }
  } catch (error) {
    if (!(error instanceof IntegrationError) || !["provider_system_error", "provider_rejected", "invalid_response"].includes(error.code)) throw error;
    pending = ids.map((_, i) => i);
  }
  let lastError: unknown;
  // Retry only unconfirmed identities, with bounded concurrency. Never return
  // unverified catalog entries, and never discard successful confirmations.
  for (let start = 0; start < pending.length; start += 3) {
    const group = pending.slice(start, start + 3);
    const replies = await Promise.allSettled(group.map(async i => {
      const data = await shopeeRequest(credentials, `query CatalogCandidate{${argument(ids[i])}}`, {}, fetcher);
      return read(ids[i], data.productOfferV2);
    }));
    for (const [j, reply] of replies.entries()) {
      if (reply.status === "fulfilled") results.set(group[j], reply.value);
      else { lastError = reply.reason; onPartial(); }
    }
    if (replies.some(reply => reply.status === "rejected" && reply.reason instanceof IntegrationError &&
        ["rate_limited", "provider_unavailable"].includes(reply.reason.code))) {
      onPartial();
      break;
    }
  }
  if (!results.size && lastError) throw lastError;
  return ids.flatMap((_, i) => results.get(i) ?? []);
}
