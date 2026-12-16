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

async function catalogQuery<T>(sql: string, args: (number | string)[], fallbackReadCost: number, timeout?: number) {
  const db = turso(timeout);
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
    json_object('photos',json_extract(a.content,'$.photos'),'description',(a.has_description=1 OR coalesce(json_extract(a.content,'$._description'),0)=1),
    'attributes',(a.has_technical=1 OR coalesce(json_extract(a.content,'$._technical'),0)=1),'originalPrice',json_extract(a.content,'$.originalPrice'),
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
  requireConnection(connection);
  const rows = await catalogQuery<Entry & { key: string | null; digest: string | null; block_offset: number }>(`
    SELECT a.shop_id,a.item_id,a.content,d.key,d.digest,d.block_offset
    FROM catalog_memberships a INDEXED BY catalog_identity
    JOIN catalog_generations g ON g.connection_id=a.connection_id AND g.reference_id=a.reference_id AND g.generation=a.generation
    LEFT JOIN catalog_detail_objects d ON d.connection_id=a.connection_id AND d.reference_id=a.reference_id
      AND d.generation=a.generation AND d.shop_id=a.shop_id AND d.item_id=a.item_id
    WHERE a.connection_id=? AND a.shop_id=? AND a.item_id=? ORDER BY a.feed_day DESC,a.reference_id`, [connection,shop,item], 8);
  const archive = rows.some(row=>row.key) ? r2() : undefined;
  const blocks = new Map<string, Promise<unknown>>();
  const legacy = await Promise.all(rows.map(async row => {
    const inline = JSON.parse(row.content) as FeedContent;
    if (!row.key || !row.digest || !archive) return inline;
    const month = new Date().toISOString().slice(0,7);
    if (!blocks.has(row.key)) {
      blocks.set(row.key, (async () => {
        const db=turso();
        await db.write([{sql:`INSERT INTO catalog_usage(month,r2_class_b) VALUES(?,1)
          ON CONFLICT(month) DO UPDATE SET r2_class_b=CASE WHEN r2_class_b<8000000 THEN r2_class_b+1 ELSE NULL END`, args:[month]}]);
        return archive.load(row.key!,row.digest!);
      })());
    }
    const block = await blocks.get(row.key) as { items?: Array<{ offset:number;shop_id:string;item_id:string;detail:FeedContent }> } | null;
    const itemDetail = block?.items?.find(entry=>entry.offset===row.block_offset&&entry.shop_id===shop&&entry.item_id===item)?.detail;
    if (!itemDetail) throw new Error("catalog_detail_missing");
    return { ...itemDetail, ...inline };
  }));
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
  // Force the FTS index to be the outer loop. A plain JOIN lets SQLite
  // walk every membership in shop/item order and run MATCH for each row.
  const categorySearch = options.categories.length > 0;
  const rows = await catalogQuery<Identity>(`SELECT DISTINCT m.shop_id,m.item_id
    FROM ${terms.length
      ? "catalog_search CROSS JOIN catalog_active m ON m.id=catalog_search.rowid"
      : categorySearch
      ? "json_each(?) category JOIN catalog_categories c ON c.connection_id=? AND c.category_id=category.value AND c.photos=? JOIN catalog_active m ON m.id=c.membership_id"
      : "catalog_active m"}
    WHERE m.connection_id=? AND (m.shop_id,m.item_id)>(?,?)
      ${terms.length ? "AND catalog_search MATCH ?" : ""}
      ${terms.length && categorySearch ? "AND EXISTS (SELECT 1 FROM catalog_categories c WHERE c.membership_id=m.id AND c.connection_id=m.connection_id AND c.category_id IN (SELECT value FROM json_each(?)))" : ""}
      ${options.photoMode === "single" ? "AND m.photos=1" : options.photoMode === "multiple" ? "AND m.photos>=2" : ""}
      ${options.description ? "AND (m.has_description=1 OR json_extract(m.content,'$._description')=1)" : ""}
      ${options.technical ? "AND (m.has_technical=1 OR json_extract(m.content,'$._technical')=1)" : ""}
    ORDER BY m.shop_id,m.item_id LIMIT ? OFFSET ?`, [
    ...(!terms.length && categorySearch ? [JSON.stringify(options.categories.map(String)), connection, options.photoMode === "single" ? 1 : 2] : []),
    connection, shop, item, ...(terms.length ? [match] : []),
    ...(terms.length && categorySearch ? [JSON.stringify(options.categories.map(String))] : []),
    options.limit, options.offset,
  ], categorySearch || terms.length ? 20_000 : 2_000, terms.length ? 5000 : undefined);
  return rows;
}
