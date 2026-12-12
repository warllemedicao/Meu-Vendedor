import { shopeeRequest, type ShopeeCredentials } from "../marketplace/_shared/shopee.ts";
import { approvedPhoto } from "./gallery.ts";

const listFeeds = "{listItemFeeds(feedMode:FULL){feeds{datafeedId referenceId date}}}";
const feedPage = "query Photos($id:String!,$offset:Int!,$limit:Int!){getItemFeedData(datafeedId:$id,offset:$offset,limit:$limit){rows{columns}pageInfo{hasMore limit}}}";
const pageSize = 500;
const maxIndexedProducts = 32_000;
const cacheForMs = 15 * 60_000;

export function indexFeedPhotos(rows: unknown, index: Map<string, string[]>) {
  if (!Array.isArray(rows)) return;
  for (const row of rows.slice(0, pageSize)) {
    if (typeof row?.columns !== "string" || row.columns.length > 30_000) continue;
    try {
      const values = JSON.parse(row.columns);
      if (typeof values?.product_link !== "string") continue;
      const link = new URL(values.product_link);
      if (link.protocol !== "https:" || !["shopee.com.br", "www.shopee.com.br"].includes(link.hostname) || link.username || link.password || link.port) continue;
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

type FeedCursor = { id: string; offset: number };
type FeedScan = {
  until: number;
  nextProbe: number;
  photos: Map<string, string[]>;
  feeds: FeedCursor[] | null;
  pending?: Promise<void>;
};

async function advanceFeedScan(scan: FeedScan, credentials: ShopeeCredentials, fetcher: typeof fetch) {
  const budget = AbortSignal.timeout(11_000);
  const request: typeof fetch = (input, init) => fetcher(input, {
    ...init, signal: init?.signal ? AbortSignal.any([init.signal, budget]) : budget,
  });
  if (!scan.feeds) {
    const data = await shopeeRequest(credentials, listFeeds, {}, request);
    const feeds = (data.listItemFeeds as { feeds?: Array<{ datafeedId: string; referenceId: string; date: string }> } | undefined)?.feeds;
    const newest = new Map<string, string>();
    for (const feed of [...(Array.isArray(feeds) ? feeds : [])]
      .filter(feed => typeof feed?.datafeedId === "string" && /^\d+_FULL_\d{8}$/.test(feed.datafeedId) &&
        ["string", "number"].includes(typeof feed.referenceId) && /^\d{8}$/.test(String(feed.date))).sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
      if (!newest.has(String(feed.referenceId))) newest.set(String(feed.referenceId), feed.datafeedId);
      
    }
    scan.feeds = [...newest.values()].map(id => ({ id, offset: 0 }));
  }
  const read = async (feed: FeedCursor) => {
    let data;
    try {
      data = await shopeeRequest(credentials, feedPage, { id: feed.id, offset: feed.offset, limit: pageSize }, request);
    } catch (error) {
      if ((error as { code?: string }).code !== "provider_rejected") throw error;
      data = await shopeeRequest(credentials, feedPage.replace("hasMore limit", "hasMore"), { id: feed.id, offset: feed.offset, limit: pageSize }, request);
    }
    const page = data.getItemFeedData as { rows?: unknown; pageInfo?: { hasMore?: boolean; limit?: number } } | undefined;
    if (!Array.isArray(page?.rows) || typeof page.pageInfo?.hasMore !== "boolean") throw new Error("invalid_feed_page");
    indexFeedPhotos(page.rows, scan.photos);
    console.info("shopee_feed_scan", JSON.stringify({ offset: feed.offset, rows: page.rows.length, hasMore: page.pageInfo.hasMore, indexed: scan.photos.size }));
    const reportedLimit = Number(page.pageInfo.limit);
    feed.offset += Number.isInteger(reportedLimit) && reportedLimit > 0 && reportedLimit <= pageSize ? reportedLimit : pageSize;
    return page.pageInfo.hasMore;
  };
  for (let pass = 0; pass < 8 && !budget.aborted && scan.photos.size < maxIndexedProducts && (scan.feeds?.length ?? 0); pass++) {
    const current: FeedCursor[] = scan.feeds ?? [];
    const results = await Promise.allSettled(current.map(read));
    scan.feeds = current.filter((_, index) => {
      const result = results[index];
      return result.status === "rejected" || result.value;
    });
    if (results.some(result => result.status === "rejected")) {
      console.warn("shopee_feed_scan_incomplete", JSON.stringify({ failed: results.filter(result => result.status === "rejected").length, remaining: scan.feeds.length }));
      break;
    }
  }
}

export function createAffiliatePhotoIndex(fetcher: typeof fetch = fetch) {
  const cache = new Map<string, FeedScan>();
  return async (connectionId: string, credentials: ShopeeCredentials, shopId: string, itemId: string) => {
    const now = Date.now();
    const key = `${shopId}:${itemId}`;
    for (const [id, entry] of cache) if (entry.until <= now && !entry.pending) cache.delete(id);
    let scan = cache.get(connectionId);
    if (!scan) {
      if (cache.size >= 4) cache.delete(cache.keys().next().value!);
      scan = { until: now + cacheForMs, nextProbe: 0, photos: new Map(), feeds: null };
      cache.set(connectionId, scan);
    }
    const known = scan.photos.get(key);
    if (known && known.length > 1) return known;
    if (!scan.pending && now >= scan.nextProbe && scan.photos.size < maxIndexedProducts && scan.feeds?.length !== 0) {
      const current = scan;
      scan.nextProbe = now + 5_000;
      scan.pending = advanceFeedScan(scan, credentials, fetcher).catch((error: unknown) => { console.warn("shopee_feed_scan_error", (error as { code?: string })?.code ?? "scan_failed"); }).finally(() => { current.pending = undefined; });
    }
    await scan.pending;
    return scan.photos.get(key) ?? [];
  };
}
