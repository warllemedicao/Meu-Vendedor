import { shopeeRequest, type ShopeeCredentials } from "../marketplace/_shared/shopee.ts";
import { parseFeedRow } from "./feed-content.ts";

export type Feed = { datafeed_id: string; reference_id: string; mode: "FULL" | "DELTA"; feed_day: string };
export type Cursor = Feed & { next_offset: number; last_page_hash: string | null; completed_at: string | null };

function dateOf(raw: unknown) {
  const value = typeof raw === "string" ? raw : Number.isSafeInteger(raw) ? String(raw) : "";
  const date = value.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const stamp = new Date(date);
  if (Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === date) return date;
}

export function discoverFeedPlans(value: unknown): Feed[] {
  if (!Array.isArray(value)) throw new Error("invalid_feed_list");
  const plans: Feed[] = [];
  for (const row of value) {
    if (!row || typeof row.datafeedId !== "string") continue;
    const match = row.datafeedId.match(/^(\d{1,32})_(FULL|DELTA)_(\d{4}-?\d{2}-?\d{2})$/);
    const day = dateOf(row.date) ?? dateOf(match?.[3]);
    const reference = row.referenceId == null ? match?.[1] : typeof row.referenceId === "string" || Number.isSafeInteger(row.referenceId) ? String(row.referenceId) : "";
    const mode = row.feedMode ?? match?.[2];
    if (!day || !reference || !/^\d{1,32}$/.test(reference) || (mode !== "FULL" && mode !== "DELTA") ||
        !/^[A-Za-z0-9_-]{1,150}$/.test(row.datafeedId)) continue;
    plans.push({ datafeed_id: row.datafeedId, reference_id: reference, mode, feed_day: day });
  }
  return plans;
}

export function nextFeedCursors(cursors: Cursor[]) {
  const newestFull = new Map<string, Cursor>();
  for (const cursor of cursors) {
    if (cursor.mode !== "FULL") continue;
    const previous = newestFull.get(cursor.reference_id);
    if (!previous || cursor.feed_day > previous.feed_day ||
        (cursor.feed_day === previous.feed_day && cursor.datafeed_id > previous.datafeed_id)) newestFull.set(cursor.reference_id, cursor);
  }
  return cursors.filter(cursor => {
    if (cursor.completed_at) return false;
    const full = newestFull.get(cursor.reference_id);
    if (cursor.mode === "FULL") return full?.datafeed_id === cursor.datafeed_id;
    return Boolean(full?.completed_at && cursor.feed_day >= full.feed_day);
  }).sort((a, b) => Number(b.mode === "FULL") - Number(a.mode === "FULL") ||
    a.feed_day.localeCompare(b.feed_day) || a.reference_id.localeCompare(b.reference_id) || a.datafeed_id.localeCompare(b.datafeed_id));
}

const selection = "feeds{datafeedId referenceId date feedMode}";
export async function listOfficialFeeds(credentials: ShopeeCredentials, fetcher: typeof fetch = fetch) {
  const response = await shopeeRequest(credentials, `{listItemFeeds{${selection}}}`, {}, fetcher);
  const listed = (response.listItemFeeds as { feeds?: unknown } | undefined)?.feeds;
  const feeds = discoverFeedPlans(listed);
  if (Array.isArray(listed) && listed.length && !feeds.length) throw new Error("invalid_feed_ids");
  return feeds;
}

const pageQuery = "query Catalog($id:String!,$offset:Int!,$limit:Int!){getItemFeedData(datafeedId:$id,offset:$offset,limit:$limit){rows{columns updateType}pageInfo{offset limit hasMore}}}";
export async function readOfficialFeedPage(credentials: ShopeeCredentials, cursor: Cursor, fetcher: typeof fetch = fetch, pageSize = 500) {
  let limit = pageSize;
  let data: Record<string, unknown>;
  const params = () => ({ id: cursor.datafeed_id, offset: cursor.next_offset, limit });
  try {
    data = await shopeeRequest(credentials, pageQuery, params(), fetcher);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== "invalid_response" || limit <= 100) throw error;
    limit = 100;
    data = await shopeeRequest(credentials, pageQuery, params(), fetcher);
  }
  const page = data.getItemFeedData as { rows?: unknown[]; pageInfo?: { offset?: number; limit?: number; hasMore?: boolean } } | undefined;
  if (!Array.isArray(page?.rows) || page.rows.length > 500 || typeof page.pageInfo?.hasMore !== "boolean" ||
      (page.pageInfo.offset != null && page.pageInfo.offset !== cursor.next_offset) ||
      (page.pageInfo.hasMore && !page.rows.length)) throw new Error("invalid_feed_page");
  const rows = page.rows.flatMap(value => {
    const row = parseFeedRow(value, cursor.mode);
    return row ? [row] : [];
  });
  if (page.rows.length && !rows.length) throw new Error("invalid_feed_rows");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(page.rows)));
  const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  if (digest === cursor.last_page_hash) throw new Error("repeated_feed_page");
  const stride = page.rows.length || 1;
  return { raw: page.rows, rows, digest, next: cursor.next_offset + stride, done: !page.pageInfo.hasMore, rejected: page.rows.length - rows.length };
}

export function smallerFeedPage(size: number) {
  if (size > 100) return 100;
  if (size > 25) return 25;
  return null;
}

export function feedRetryMinutes(failures: number, code: string) {
  return Math.min(360, (code === "rate_limited" ? 5 : 2) * 2 ** Math.min(8, failures));
}
