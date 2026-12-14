import type { Cursor, Feed } from "../../product-gallery/feed-sync.ts";
import type { FeedRow } from "../../product-gallery/feed-content.ts";
import { gzipJson, r2, sha256 } from "./r2.ts";
import { schema } from "./schema.ts";
import { turso, type Statement } from "./turso.ts";

const GB = 1_000_000_000;
const encoder = new TextEncoder();
const rowBudget = 8_000_000;
const classABudget = 800_000;
const classBBudget = 8_000_000;
export const supabaseLimit = 300_000_000;

type Page = { raw: unknown[]; rows: FeedRow[]; digest: string; next: number; done: boolean; rejected: number };
type Archive = { key: string; bytes: number; digest: string; accepted: number; rejected: number; page_offset: number };

export function compactCatalogContent(content: FeedRow["content"]) {
  const compact = { ...content };
  delete compact.description;
  delete compact.originalDescription;
  delete compact.attributes;
  delete compact.models;
  return {
    ...compact,
    _description: Boolean(content.description || content.originalDescription),
    _technical: Boolean(content.attributes?.length),
  };
}

export function pageChanges(connection: string, cursor: Cursor, generation: string, rows: FeedRow[]): Statement[] {
  const keys = new Set(rows.map(row => `${row.shop_id}:${row.item_id}`));
  const chunks = keys.size === rows.length ? [rows] : rows.map(row => [row]);
  const prefix = [connection, cursor.reference_id, generation, cursor.feed_day] as const;
  return chunks.flatMap(chunk => {
    const deletes = chunk.filter(row => row.operation === "DELETE");
    const writes = chunk.filter(row => row.operation !== "DELETE").map(row => {
      return {
        ...row,
        content: row.operation === "FULL" ? compactCatalogContent(row.content) : {
          ...row.content,
          ...((row.content.description || row.content.originalDescription) ? { _description: true } : {}),
          ...(row.content.attributes?.length ? { _technical: true } : {}),
        },
      };
    });
    const statements: Statement[] = [];
    if (deletes.length) statements.push({
      sql: `DELETE FROM catalog_memberships WHERE connection_id=? AND reference_id=? AND generation=? AND feed_day<=?
        AND (shop_id,item_id) IN (SELECT json_extract(value,'$.shop_id'),json_extract(value,'$.item_id') FROM json_each(?))`,
      args: [...prefix, JSON.stringify(deletes)],
    });
    if (writes.length) statements.push({
      sql: `INSERT INTO catalog_memberships(connection_id,reference_id,generation,shop_id,item_id,feed_day,content)
        SELECT ?1,?2,?3,json_extract(incoming.value,'$.shop_id'),json_extract(incoming.value,'$.item_id'),?4,
        CASE WHEN json_extract(incoming.value,'$.operation')='UPDATE' AND previous.id IS NOT NULL
          THEN json_patch(previous.content,json_extract(incoming.value,'$.content'))
          ELSE json_extract(incoming.value,'$.content') END
        FROM json_each(?5) incoming LEFT JOIN catalog_memberships previous ON previous.connection_id=?1
          AND previous.reference_id=?2 AND previous.generation=?3
          AND previous.shop_id=json_extract(incoming.value,'$.shop_id')
          AND previous.item_id=json_extract(incoming.value,'$.item_id')
        WHERE true ON CONFLICT(connection_id,reference_id,generation,shop_id,item_id)
        DO UPDATE SET content=excluded.content,feed_day=excluded.feed_day
        WHERE catalog_memberships.feed_day<=excluded.feed_day`,
      args: [...prefix, JSON.stringify(writes)],
    });
    return statements;
  });
}

export function catalogWriter(connection: string) {
  const db = turso(7500);
  const archive = r2();
  const month = () => new Date().toISOString().slice(0, 7);

  async function capacity(projectedSql: number, projectedR2: number, writes: number, objects: number, reads = objects) {
    const { rows: [usage] } = await db.query<{ sql_bytes: number; r2_bytes: number; writes: number; class_a: number; class_b: number }>(`
      SELECT (SELECT page_count*page_size FROM pragma_page_count(),pragma_page_size()) AS sql_bytes,
        (SELECT coalesce(sum(bytes),0) FROM catalog_objects) +
        (SELECT coalesce(sum(bytes),0) FROM catalog_detail_blocks) AS r2_bytes,
        coalesce(rows_written,0) AS writes, coalesce(r2_class_a,0) AS class_a, coalesce(r2_class_b,0) AS class_b
      FROM (SELECT 1) LEFT JOIN catalog_usage ON month=?`, [month()]);
    if (usage.sql_bytes > 3 * GB || usage.r2_bytes > 7 * GB) {
      console.warn(JSON.stringify({ event: "shopee_catalog_capacity_alert", bytesTurso: usage.sql_bytes, bytesR2: usage.r2_bytes }));
    }
    if (usage.sql_bytes + projectedSql > 4 * GB || usage.r2_bytes + projectedR2 > 8 * GB ||
        usage.writes + writes > rowBudget || usage.class_a + objects > classABudget || usage.class_b + reads > classBBudget) {
      throw new Error("catalog_capacity_limit");
    }
    // Budget attempted operations before I/O so retries cannot bypass the ceiling.
    await db.write([{
      sql: `INSERT INTO catalog_usage(month,rows_written,r2_class_a,r2_class_b) VALUES(?,?,?,?)
        ON CONFLICT(month) DO UPDATE SET
          rows_written=CASE WHEN rows_written+excluded.rows_written<=? THEN rows_written+excluded.rows_written END,
          r2_class_a=CASE WHEN r2_class_a+excluded.r2_class_a<=? THEN r2_class_a+excluded.r2_class_a END,
          r2_class_b=CASE WHEN r2_class_b+excluded.r2_class_b<=? THEN r2_class_b+excluded.r2_class_b END`,
      args: [month(), writes, objects, reads, rowBudget, classABudget, classBBudget],
    }]);
  }

  return {
    reserveCapacity: capacity,
    async initialize() {
      const { rows } = await db.query<{ name: string }>("SELECT name FROM sqlite_schema WHERE name='catalog_usage'");
      if (!rows.length) await db.write(schema.map(sql => ({ sql })));
      else {
        await db.write(schema.map(sql => ({ sql })).filter(statement =>
          statement.sql.startsWith("CREATE TABLE IF NOT EXISTS catalog_detail_objects") ||
          statement.sql.startsWith("CREATE INDEX IF NOT EXISTS catalog_detail_lookup")));
        const {rows: ledger}=await db.query<{name:string}>("SELECT name FROM sqlite_schema WHERE name='catalog_detail_blocks'");
        if (!ledger.length) {
          await db.write([
            ...schema.filter(sql => sql.includes("CREATE TABLE IF NOT EXISTS catalog_detail_blocks") ||
              sql.includes("CREATE INDEX IF NOT EXISTS catalog_detail_key")).map(sql => ({ sql })),
            {sql:`INSERT OR IGNORE INTO catalog_detail_blocks(key,connection_id,bytes)
              SELECT key,connection_id,max(bytes) FROM catalog_detail_objects GROUP BY key,connection_id`},
          ]);
        }
        const { rows: columns } = await db.query<{ name: string }>("PRAGMA table_info(catalog_detail_objects)");
        if (!columns.some(column => column.name === "block_offset")) {
          await db.write([{ sql: "ALTER TABLE catalog_detail_objects ADD COLUMN block_offset INTEGER NOT NULL DEFAULT 0" }]);
        }
      }
    },
    async discover(feeds: Feed[]) {
      if (!feeds.length) return;
      await db.write([{
        sql: `INSERT OR IGNORE INTO catalog_feeds(connection_id,datafeed_id,reference_id,mode,feed_day)
          SELECT ?,json_extract(value,'$.datafeed_id'),json_extract(value,'$.reference_id'),
            json_extract(value,'$.mode'),json_extract(value,'$.feed_day') FROM json_each(?)`,
        args: [connection, JSON.stringify(feeds)],
      }]);
    },
    async cursors() {
      const recent = new Date(Date.now() - 8 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      return (await db.query<Cursor>(`SELECT * FROM catalog_feeds WHERE connection_id=?
        AND (feed_day>=? OR datafeed_id IN (SELECT generation FROM catalog_generations WHERE connection_id=?))`,
      [connection, recent, connection])).rows;
    },
    async apply(cursor: Cursor, page: Page) {
      const ids = [connection, cursor.datafeed_id];
      const { rows: [existing] } = await db.query<{ page_offset: number }>(`SELECT page_offset FROM catalog_objects
        WHERE connection_id=? AND datafeed_id=? AND digest=? LIMIT 1`, [...ids, page.digest]);
      if (existing) throw new Error("repeated_feed_page");
      let generation = cursor.datafeed_id;
      if (cursor.mode === "DELTA") {
        const { rows: [active] } = await db.query<{ generation: string }>(`SELECT generation FROM catalog_generations
          WHERE connection_id=? AND reference_id=? AND feed_day<=?`, [connection, cursor.reference_id, cursor.feed_day]);
        if (!active) throw new Error("catalog_missing_baseline");
        generation = active.generation;
      }
      const base = `shopee/${connection}/${cursor.mode === "FULL" ? "full" : "delta"}/${cursor.datafeed_id}`;
      const raw = await gzipJson(page.raw);
      const key = `${base}/${cursor.reference_id}/${cursor.next_offset}-${page.digest}.json.gz`;
      const entry: Archive = { key, bytes: raw.length, digest: page.digest, accepted: page.rows.length, rejected: page.rejected, page_offset: cursor.next_offset };
      let manifest;
      if (page.done) {
        const previous = await db.query<Archive>(`SELECT key,bytes,digest,accepted,rejected,page_offset FROM catalog_objects
          WHERE connection_id=? AND datafeed_id=? ORDER BY page_offset`, ids);
        const pages = [...previous.rows, entry];
        if (cursor.mode === "FULL" && !pages.some(record => record.accepted > 0)) throw new Error("catalog_empty_full");
        const bytes = encoder.encode(JSON.stringify({
          schemaVersion: 1, feed: cursor.datafeed_id, reference: cursor.reference_id, nextOffset: page.next,
          pages, accepted: pages.reduce((total, item) => total + item.accepted, 0),
          rejected: pages.reduce((total, item) => total + item.rejected, 0),
        }));
        manifest = { key: `shopee/${connection}/manifests/${cursor.datafeed_id}.json`, bytes, digest: await sha256(bytes) };
      }
      const normalizedBytes = encoder.encode(JSON.stringify(page.rows)).length;
      if (normalizedBytes > 4_000_000 || raw.length > 6_000_000) throw new Error("catalog_page_too_large");
      const detailItems: {offset:number;row:FeedRow;detail:Record<string,unknown>}[] = [];
      for (const row of page.rows) {
        if (row.operation !== "FULL") continue;
        const detail = {
          description: row.content.description,
          originalDescription: row.content.originalDescription,
          attributes: row.content.attributes,
          models: row.content.models,
        };
        if (!detail.description && !detail.originalDescription && !detail.attributes?.length && !detail.models?.length) continue;
        detailItems.push({ offset: detailItems.length, row, detail });
      }
      const detailPayload = detailItems.length ? await gzipJson({ schemaVersion: 1, items: detailItems.map(item => ({
        offset: item.offset, shop_id: item.row.shop_id, item_id: item.row.item_id, detail: item.detail,
      })) }) : null;
      const detailDigest = detailPayload ? await sha256(detailPayload) : "";
      const detailKey = `shopee/${connection}/details/${generation}/${cursor.reference_id}/${cursor.next_offset}-${detailDigest}.json.gz`;
      const detailBytes = detailPayload?.length ?? 0;
      await capacity(normalizedBytes * 4 + page.rows.length * 2048, raw.length + detailBytes + (manifest?.bytes.length ?? 0),
        page.rows.length * 14 + detailItems.length * 2 + 8, 1 + Number(Boolean(manifest)) + Number(Boolean(detailPayload)));
      if (detailPayload) {
        await db.write([{sql:"INSERT OR IGNORE INTO catalog_detail_blocks(key,connection_id,bytes) VALUES(?,?,?)",
          args:[detailKey,connection,detailBytes]}]);
        await archive.store(detailKey, detailPayload);
      }
      await archive.store(key, raw);
      if (manifest) await archive.store(manifest.key, manifest.bytes);

      const statements: Statement[] = [{
        // A conflicting cursor or retry after a committed request aborts the complete transaction.
        sql: `INSERT INTO catalog_objects(key,connection_id,datafeed_id,page_offset,bytes,digest,accepted,rejected)
          VALUES((SELECT ? FROM catalog_feeds WHERE connection_id=? AND datafeed_id=? AND next_offset=? AND completed_at IS NULL),
            ?,?,?,?,?,?,?)`,
        args: [key, ...ids, cursor.next_offset, ...ids, entry.page_offset, entry.bytes, entry.digest, entry.accepted, entry.rejected],
      }, ...pageChanges(connection, cursor, generation, page.rows)];
      if (cursor.mode === "DELTA") {
        const replacements = page.rows.filter(row => row.operation === "NEW" || row.operation === "DELETE");
        if (replacements.length) statements.splice(1, 0, {
          sql: `DELETE FROM catalog_detail_objects AS d WHERE connection_id=? AND reference_id=? AND generation=?
            AND (shop_id,item_id) IN (SELECT json_extract(value,'$.shop_id'),json_extract(value,'$.item_id') FROM json_each(?))
            AND EXISTS (SELECT 1 FROM catalog_memberships m WHERE m.connection_id=d.connection_id AND m.reference_id=d.reference_id
              AND m.generation=d.generation AND m.shop_id=d.shop_id AND m.item_id=d.item_id AND m.feed_day<=?)`,
          args: [connection,cursor.reference_id,generation,JSON.stringify(replacements),cursor.feed_day],
        });
      }
      for (const detail of detailItems) statements.push({
        sql: `INSERT INTO catalog_detail_objects(connection_id,shop_id,item_id,generation,reference_id,key,bytes,digest,block_offset)
          VALUES(?,?,?,?,?,?,?,?,?)
          ON CONFLICT(connection_id,shop_id,item_id,generation,reference_id) DO UPDATE SET
            key=excluded.key,bytes=excluded.bytes,digest=excluded.digest,block_offset=excluded.block_offset
          WHERE excluded.digest<>catalog_detail_objects.digest`,
        args: [connection, detail.row.shop_id, detail.row.item_id, generation, cursor.reference_id,
          detailKey, detailBytes, detailDigest, detail.offset],
      });
      if (manifest) statements.push({
        sql: `INSERT INTO catalog_objects(key,connection_id,datafeed_id,page_offset,bytes,digest,accepted,rejected) VALUES(?,?,?,-1,?,?,0,0)`,
        args: [manifest.key, ...ids, manifest.bytes.length, manifest.digest],
      });
      if (cursor.mode === "FULL" && page.done) statements.push({
        sql: `INSERT INTO catalog_generations(connection_id,reference_id,generation,feed_day) VALUES(?,?,?,?)
          ON CONFLICT(connection_id,reference_id) DO UPDATE SET generation=excluded.generation,feed_day=excluded.feed_day
          WHERE excluded.feed_day>=catalog_generations.feed_day`,
        args: [connection, cursor.reference_id, cursor.datafeed_id, cursor.feed_day],
      });
      statements.push({
        sql: `UPDATE catalog_feeds SET next_offset=?,last_page_hash=?,completed_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE NULL END
          WHERE connection_id=? AND datafeed_id=?`,
        args: [page.next, page.digest, Number(page.done), ...ids],
      });
      await db.write(statements);
    },
    async retire() {
      // Keep the active snapshot, its deltas, and thirty days of replaced archives. External backups are independent.
      const { rows: expired } = await db.query<{ key: string }>(`
        SELECT o.key FROM catalog_objects o JOIN catalog_feeds f USING(connection_id,datafeed_id)
        JOIN catalog_generations g USING(connection_id,reference_id)
        WHERE o.connection_id=? AND o.created_at<datetime('now','-30 days') AND f.feed_day<g.feed_day LIMIT 20`, [connection]);
      for (const row of expired) {
        await archive.remove(row.key);
        await db.write([{ sql: "DELETE FROM catalog_objects WHERE key=?", args: [row.key] }]);
      }
      await db.write([{sql:`DELETE FROM catalog_detail_objects AS d WHERE (connection_id,shop_id,item_id,generation,reference_id) IN (
        SELECT d.connection_id,d.shop_id,d.item_id,d.generation,d.reference_id FROM catalog_detail_objects d
        WHERE d.connection_id=? AND NOT EXISTS (
          SELECT 1 FROM catalog_memberships m WHERE m.connection_id=d.connection_id AND m.shop_id=d.shop_id
            AND m.item_id=d.item_id AND m.generation=d.generation AND m.reference_id=d.reference_id) LIMIT 200)`,args:[connection]}]);
      const {rows: expiredBlocks}=await db.query<{key:string}>(`SELECT b.key FROM catalog_detail_blocks b
        WHERE b.connection_id=? AND b.created_at<datetime('now','-30 days')
          AND NOT EXISTS (SELECT 1 FROM catalog_detail_objects d WHERE d.key=b.key) LIMIT 20`,[connection]);
      for(const block of expiredBlocks){
        await archive.remove(block.key);
        await db.write([{sql:"DELETE FROM catalog_detail_blocks WHERE key=?",args:[block.key]}]);
      }
      // Rows for a generation are retired only after another validated snapshot is active.
      await db.write([{
        sql: `DELETE FROM catalog_memberships WHERE id IN (
          SELECT m.id FROM catalog_memberships m JOIN catalog_generations g USING(connection_id,reference_id)
          JOIN catalog_feeds f ON f.connection_id=m.connection_id AND f.datafeed_id=m.generation
          WHERE m.connection_id=? AND m.generation<>g.generation AND f.feed_day<g.feed_day LIMIT 200)`, args: [connection],
      }]);
    },
  };
}
