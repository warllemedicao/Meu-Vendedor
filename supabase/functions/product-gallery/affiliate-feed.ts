import { shopeeRequest, type ShopeeCredentials } from "../marketplace/_shared/shopee.ts";
import { approvedPhoto } from "./gallery.ts";

const listFeeds = "{listItemFeeds(feedMode:FULL){feeds{datafeedId referenceId date}}}";
const feedPage = "query Photos($id:String!,$offset:Int!,$limit:Int!){getItemFeedData(datafeedId:$id,offset:$offset,limit:$limit){rows{columns}pageInfo{hasMore}}}";
const pageSize = 500;
const cacheForMs = 15 * 60_000;

export function indexFeedPhotos(rows: unknown, index: Map<string, string[]>) {
  if (!Array.isArray(rows)) return;
  for (const row of rows.slice(0, pageSize)) {
    if (typeof row?.columns !== "string" || row.columns.length > 30_000) continue;
    try {
      const values = JSON.parse(row.columns);
      if (typeof values?.product_link !== "string") continue;
      const link = new URL(values.product_link);
      if (link.protocol !== "https:" || link.hostname !== "shopee.com.br" || link.username || link.password || link.port) continue;
      const ids = link.pathname.match(/^\/(?:product|opaanlp)\/(\d{1,20})\/(\d{1,20})\/?$/) ??
        link.pathname.match(/-i\.(\d{1,20})\.(\d{1,20})\/?$/);
      if (!ids) continue;
      const photos = Object.keys(values)
        .filter(key => /^image_link(?:_[2-9]|_1[0-2])?$/.test(key))
        .sort((a, b) => Number(a.split("_")[2] ?? 1) - Number(b.split("_")[2] ?? 1))
        .map(key => approvedPhoto(values[key]))
        .filter((url): url is string => Boolean(url));
      if (!photos.length) continue;
      const id = `${ids[1]}:${ids[2]}`;
      index.set(id, [...new Set([...(index.get(id) ?? []), ...photos])].slice(0, 12));
    } catch { /* A malformed feed row can't contribute references. */ }
  }
}

export function createAffiliatePhotoIndex(fetcher: typeof fetch = fetch) {
  const cache = new Map<string, { until: number; index: Promise<Map<string, string[]>> }>();
  return async (connectionId: string, credentials: ShopeeCredentials, shopId: string, itemId: string) => {
    const now = Date.now();
    for (const [id, entry] of cache) if (entry.until <= now) cache.delete(id);
    const cached = cache.get(connectionId);
    if (cached) return (await cached.index.catch(() => new Map<string, string[]>())).get(`${shopId}:${itemId}`) ?? [];

    const index = (async () => {
      const budget = AbortSignal.timeout(8_000);
      const request: typeof fetch = (input, init) => fetcher(input, {
        ...init, signal: init?.signal ? AbortSignal.any([init.signal, budget]) : budget,
      });
      const data = await shopeeRequest(credentials, listFeeds, {}, request);
      const feeds = (data.listItemFeeds as { feeds?: Array<{ datafeedId: string; referenceId: string; date: string }> } | undefined)?.feeds;
      const newest = new Map<string, string>();
      for (const feed of [...(Array.isArray(feeds) ? feeds : [])]
        .filter(feed => typeof feed?.datafeedId === "string" && /^\d+_FULL_\d{8}$/.test(feed.datafeedId) &&
          typeof feed.referenceId === "string" && /^\d{8}$/.test(feed.date))
        .sort((a, b) => b.date.localeCompare(a.date))) {
        if (!newest.has(feed.referenceId)) newest.set(feed.referenceId, feed.datafeedId);
        if (newest.size === 4) break;
      }
      const read = async (id: string, offset: number) => {
        const result = await shopeeRequest(credentials, feedPage, { id, offset, limit: pageSize }, request);
        return result.getItemFeedData as { rows?: unknown; pageInfo?: { hasMore?: boolean } } | undefined;
      };
      const batches = await Promise.all([...newest.values()].map(async id => {
        const first = await read(id, 0).catch(() => undefined);
        const second = first?.pageInfo?.hasMore && !budget.aborted ? await read(id, pageSize).catch(() => undefined) : undefined;
        return [first?.rows, second?.rows];
      }));
      const photos = new Map<string, string[]>();
      for (const batch of batches) for (const rows of batch) indexFeedPhotos(rows, photos);
      return photos;
    })();
    if (cache.size >= 8) cache.delete(cache.keys().next().value!);
    const entry = { until: now + cacheForMs, index };
    cache.set(connectionId, entry);
    try {
      const photos = await index;
      if (!photos.size) entry.until = now + 60_000;
      return photos.get(`${shopId}:${itemId}`) ?? [];
    } catch {
      entry.until = now + 60_000;
      return [];
    }
  };
}
