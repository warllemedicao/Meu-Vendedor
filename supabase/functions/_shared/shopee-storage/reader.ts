import { mergeFeedContent, type FeedContent } from "../../product-gallery/feed-content.ts";
import { turso } from "./turso.ts";
import { r2 } from "./r2.ts";

type Entry = { shop_id: string; item_id: string; content: string };
type Identity = Pick<Entry, "shop_id" | "item_id">;
const connectionPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function requireConnection(connection: string) {
  if (!connectionPattern.test(connection)) throw new Error("invalid_catalog_connection");
}

const monthlyReadLimit = 400_000_000;
const monthKey = () => new Date().toISOString().slice(0, 7);
let nextUsageCheck = 0;
let measuredMonth = "";
let readsThisMonth = 0;

async function catalogQuery<T>(sql: string, args: (number | string)[], fallbackReadCost: number) {
  const db = turso();
  const month = monthKey();
  if (Date.now() >= nextUsageCheck || measuredMonth !== month) {
    const { rows: [usage] } = await db.query<{ rows_read: number }>("SELECT rows_read FROM catalog_usage WHERE month=?", [month]);
    readsThisMonth = usage?.rows_read ?? 0;
    measuredMonth = month;
    nextUsageCheck = Date.now() + 30_000;
  }
  if (readsThisMonth + fallbackReadCost > monthlyReadLimit) throw new Error("catalog_read_budget");
  const result = await db.query<T>(sql, args);
  const reads = result.read ?? fallbackReadCost;
  readsThisMonth += reads;
  await db.write([{
    sql: `INSERT INTO catalog_usage(month,rows_read) VALUES(?,?)
      ON CONFLICT(month) DO UPDATE SET rows_read=rows_read+excluded.rows_read`,
    args: [month, reads],
  }]);
  return result.rows;
}

// Freeze the small ID list as the outer loop. Without this, SQLite can scan all
// memberships of the connection and evaluate json_each for every row.
const lookupById = `FROM json_each(?) ids
  CROSS JOIN catalog_memberships a INDEXED BY catalog_identity
  CROSS JOIN catalog_generations g
  WHERE a.connection_id=? AND a.shop_id=substr(ids.value,1,instr(ids.value,':')-1)
    AND a.item_id=substr(ids.value,instr(ids.value,':')+1)
    AND g.connection_id=a.connection_id AND g.reference_id=a.reference_id AND g.generation=a.generation
  ORDER BY a.feed_day DESC,a.reference_id`;

export async function contents(connection: string, ids: string[]) {
  requireConnection(connection);
  if (!ids.length) return new Map<string, FeedContent[]>();
  const rows = await catalogQuery<Entry>(`SELECT a.shop_id,a.item_id,a.content ${lookupById}`,
    [JSON.stringify(ids), connection], ids.length * 8);
  const byId = new Map<string, FeedContent[]>();
  for (const row of rows) {
    const id = `${row.shop_id}:${row.item_id}`;
    const entries = byId.get(id) ?? [];
    entries.push(JSON.parse(row.content) as FeedContent);
    byId.set(id, entries);
  }
  return byId;
}

export async function cardContents(connection: string, ids: string[]) {
  requireConnection(connection);
  if (!ids.length) return [];
  // Pull only the card fields, leaving full descriptions and attributes for the popup.
  const rows = await catalogQuery<Entry>(`SELECT a.shop_id,a.item_id,
    json_object('photos',json_extract(a.content,'$.photos'),'description',json_extract(a.content,'$._description'),
    'attributes',json_extract(a.content,'$._technical'),'originalPrice',json_extract(a.content,'$.originalPrice'),
      'promotionalPrice',json_extract(a.content,'$.promotionalPrice')) AS content
    ${lookupById}`, [JSON.stringify(ids), connection], ids.length * 8);
  const byId = new Map<string, { photos: Set<string>; description: boolean; technical: boolean; original_price: number | null; promotional_price: number | null }>();
  for (const row of rows) {
    const id = `${row.shop_id}:${row.item_id}`;
    const data = JSON.parse(row.content) as FeedContent;
    const card = byId.get(id) ?? { photos: new Set<string>(), description: false, technical: false, original_price: null, promotional_price: null };
    for (const photo of data.photos ?? []) card.photos.add(photo.url);
    card.description ||= Boolean(data.description);
    card.technical ||= Boolean(data.attributes);
    card.original_price ??= data.originalPrice ?? null;
    card.promotional_price ??= data.promotionalPrice ?? null;
    byId.set(id, card);
  }
  return [...byId].map(([external_id, { photos, ...card }]) => ({ external_id, ...card, images: photos.size, additional: photos.size >= 2 }));
}

export async function details(connection: string, shop: string, item: string) {
  const legacy = (await contents(connection, [`${shop}:${item}`])).get(`${shop}:${item}`) ?? [];
  const { rows: objects } = await turso().query<{ key: string; block_offset: number }>(`SELECT d.key,d.block_offset FROM catalog_detail_objects d
    JOIN catalog_generations g ON g.connection_id=d.connection_id AND g.reference_id=d.reference_id AND g.generation=d.generation
    WHERE d.connection_id=? AND d.shop_id=? AND d.item_id=? ORDER BY d.generation DESC LIMIT 1`,
    [connection, shop, item]);
  if (objects.length) {
    try {
      const archive = r2();
      const block = await archive.load(objects[0].key) as { items?: Array<{ offset: number; shop_id: string; item_id: string; detail: unknown }> } | null;
      const detail = block && "items" in block
        ? block.items?.find(entry => entry.offset === objects[0].block_offset &&
          entry.shop_id === shop && entry.item_id === item)?.detail
        : block as FeedContent | null;
      if (detail && typeof detail === "object") {
        const compactLegacy = legacy.map(row => ({
          ...row,
          description: typeof (detail as FeedContent).description === "string" ? (detail as FeedContent).description : row.description,
          originalDescription: typeof (detail as FeedContent).originalDescription === "string" ? (detail as FeedContent).originalDescription : row.originalDescription,
          attributes: (detail as FeedContent).attributes ?? row.attributes,
          models: (detail as FeedContent).models ?? row.models,
        }));
        return { ...mergeFeedContent(compactLegacy), catalogStatus: "available" as const };
      }
    } catch {
      // A detail object failure falls back to the compact legacy record only.
    }
  }
  if (legacy.length) return { ...mergeFeedContent(legacy), catalogStatus: "available" as const };
  const { rows: pending } = await turso().query<{ pending: number }>(
    "SELECT 1 AS pending FROM catalog_feeds WHERE connection_id=? AND completed_at IS NULL AND feed_day>=date('now','-2 days') LIMIT 1",
    [connection],
  );
  return { ...mergeFeedContent(legacy), catalogStatus: pending.length ? "syncing" as const : "absent" as const };
}

export async function discoverCatalog(connection: string, options: {
  term: string; categories: readonly number[]; photoMode: "single" | "multiple" | null;
  description: boolean; technical: boolean; after?: string | null; offset: number; limit: number;
}) {
  requireConnection(connection);
  const terms = options.term.match(/[\p{L}\p{N}]+/gu)?.slice(0, 12) ?? [];
  const match = `scope : "${connection.replaceAll("-", "")}" AND terms : (${terms.map(term => `"${term}"*`).join(" AND ")})`;
  const [shop, item] = options.after?.split(":") ?? ["", ""];
  const rows = await catalogQuery<Identity>(`SELECT DISTINCT m.shop_id,m.item_id
    FROM ${options.categories.length
      ? "json_each(?) category JOIN catalog_categories c ON c.connection_id=? AND c.category_id=category.value AND c.photos=? JOIN catalog_active m ON m.id=c.membership_id"
      : terms.length ? "catalog_search JOIN catalog_active m ON m.id=catalog_search.rowid" : "catalog_active m"}
    WHERE m.connection_id=? AND (m.shop_id,m.item_id)>(?,?)
      ${terms.length ? options.categories.length
        ? "AND m.id IN (SELECT rowid FROM catalog_search WHERE catalog_search MATCH ?)"
        : "AND catalog_search MATCH ?" : ""}
      ${options.photoMode === "single" ? "AND m.photos=1" : options.photoMode === "multiple" ? "AND m.photos>=2" : ""}
      ${options.description ? "AND m.has_description=1" : ""}
      ${options.technical ? "AND m.has_technical=1" : ""}
    ORDER BY m.shop_id,m.item_id LIMIT ?`, [
    ...(options.categories.length ? [JSON.stringify(options.categories.map(String)), connection, options.photoMode === "single" ? 1 : 2] : []),
    connection, shop, item, ...(terms.length ? [match] : []), options.limit,
  ], options.categories.length || terms.length ? 20_000 : 2_000);
  return rows;
}
