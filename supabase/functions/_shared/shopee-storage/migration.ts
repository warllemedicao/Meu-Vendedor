import { gzipJson, r2, sha256 } from "./r2.ts";
import { turso, type Statement } from "./turso.ts";
import { catalogWriter, compactCatalogContent } from "./writer.ts";
import { schema } from "./schema.ts";

type Membership = {
  id: number;
  connection_id: string;
  reference_id: string;
  generation: string;
  shop_id: string;
  item_id: string;
  content: string;
  detail_key?: string | null;
  detail_digest?: string | null;
  block_offset?: number | null;
};

export function compactMigrationContent(content: Record<string, unknown>) {
  return compactCatalogContent(content as Parameters<typeof compactCatalogContent>[0]);
}

export async function ensureCatalogDetailSchema() {
  const db = turso(7500);
  await db.write(schema.map(sql => ({ sql })));
  const { rows: columns } = await db.query<{ name: string }>("PRAGMA table_info(catalog_detail_objects)");
  if (!columns.some(column => column.name === "block_offset")) {
    await db.write([{ sql: "ALTER TABLE catalog_detail_objects ADD COLUMN block_offset INTEGER NOT NULL DEFAULT 0" }]);
  }
  return { compatible: true };
}

export async function migrateCatalogDetails(limit = 200, connectionId?: string, incrementalOnly = false) {
  const db = turso(7500);
  const archive = r2();
  const { rows: columns } = await db.query<{ name: string }>("PRAGMA table_info(catalog_detail_objects)");
  if (!columns.some(column => column.name === "block_offset")) {
    await db.write([{ sql: "ALTER TABLE catalog_detail_objects ADD COLUMN block_offset INTEGER NOT NULL DEFAULT 0" }]);
  }
  const { rows } = await db.query<Membership>(
    `SELECT m.id,m.connection_id,m.reference_id,m.generation,m.shop_id,m.item_id,m.content,
      d.key AS detail_key,d.digest AS detail_digest,d.block_offset
      FROM catalog_memberships m LEFT JOIN catalog_detail_objects d
        ON d.connection_id=m.connection_id AND d.reference_id=m.reference_id AND d.generation=m.generation
        AND d.shop_id=m.shop_id AND d.item_id=m.item_id
      WHERE (? IS NULL OR m.connection_id=?) AND ((?=0 AND json_type(m.content,'$._description') IS NULL)
        OR json_type(m.content,'$.description') IS NOT NULL
        OR json_type(m.content,'$.originalDescription') IS NOT NULL
        OR json_type(m.content,'$.attributes') IS NOT NULL
        OR json_type(m.content,'$.models') IS NOT NULL)
      ORDER BY m.id
      LIMIT ?`,
    [connectionId ?? null, connectionId ?? null, Number(incrementalOnly), limit],
  );
  let migrated = 0;
  let archived = 0;
  const groups = new Map<string, Membership[]>();
  for (const row of rows) {
    const key = `${row.connection_id}|${row.generation}|${row.reference_id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  for (const [groupKey, group] of groups) {
    const [connection, generation, reference] = groupKey.split("|");
    const items: Array<{ offset: number; shop_id: string; item_id: string; detail: Record<string, unknown> }> = [];
    const mergedById = new Map<number, Record<string, unknown>>();
    type DetailBlock = { items?: Array<{ offset:number;shop_id:string;item_id:string;detail:Record<string,unknown> }> } | null;
    const blocks = new Map<string, DetailBlock>();
    for (const row of group) {
      const inline = JSON.parse(row.content) as Record<string, unknown>;
      let prior: Record<string, unknown> = {};
      if (row.detail_key) {
        if (!row.detail_digest) throw new Error("catalog_detail_missing");
        if (!blocks.has(row.detail_key)) {
          await catalogWriter(connection).reserveCapacity(0,0,1,0,1);
          blocks.set(row.detail_key, await archive.load(row.detail_key,row.detail_digest) as DetailBlock);
        }
        const item = blocks.get(row.detail_key)?.items?.find(entry =>
          entry.offset===row.block_offset && entry.shop_id===row.shop_id && entry.item_id===row.item_id);
        if (!item) throw new Error("catalog_detail_missing");
        prior = item.detail;
      }
      const content = { ...prior, ...inline };
      mergedById.set(row.id,content);
      const detail = {
        description: content.description,
        originalDescription: content.originalDescription,
        attributes: content.attributes,
        models: content.models,
      };
      if (detail.description || detail.originalDescription || (detail.attributes as unknown[] | undefined)?.length ||
          (detail.models as unknown[] | undefined)?.length) {
        items.push({ offset: items.length, shop_id: row.shop_id, item_id: row.item_id, detail });
      }
    }
    const statements: Statement[] = [];
    if (items.length) {
      const bytes = await gzipJson({ schemaVersion: 1, items });
      const digest = await sha256(bytes);
      const key = `shopee/${connection}/details/${generation}/${reference}/migration-${digest}.json.gz`;
      await catalogWriter(connection).reserveCapacity(0,bytes.length,group.length*14,1);
      await db.write([{sql:"INSERT OR IGNORE INTO catalog_detail_blocks(key,connection_id,bytes) VALUES(?,?,?)",
        args:[key,connection,bytes.length]}]);
      // store verifies the complete compressed object before the SQL switch.
      await archive.store(key, bytes);
      const sourceById = new Map(group.map(row=>[`${row.shop_id}:${row.item_id}`,row]));
      for (const item of items) {
        const source=sourceById.get(`${item.shop_id}:${item.item_id}`)!;
        statements.push({
          sql:`INSERT INTO catalog_detail_objects(connection_id,shop_id,item_id,generation,reference_id,key,bytes,digest,block_offset)
            SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM catalog_memberships WHERE id=? AND content=?)
            ON CONFLICT(connection_id,shop_id,item_id,generation,reference_id) DO UPDATE SET
            key=excluded.key,bytes=excluded.bytes,digest=excluded.digest,block_offset=excluded.block_offset`,
          args:[connection,item.shop_id,item.item_id,generation,reference,key,bytes.length,digest,item.offset,source.id,source.content],
        });
      }
    }
    for (const row of group) statements.push({
      sql:"UPDATE catalog_memberships SET content=? WHERE id=? AND content=?",
      args:[JSON.stringify(compactMigrationContent(mergedById.get(row.id)!)),row.id,row.content],
    });
    const result = await db.write(statements);
    const changes = result.slice(-group.length).reduce((total,entry)=>total+(entry?.affected_row_count??0),0);
    migrated += changes;
    if (items.length) archived += result.slice(0,items.length).reduce((total,entry)=>total+(entry?.affected_row_count??0),0);
  }
  return { migrated, archived, remaining: Math.max(0, rows.length === limit ? 1 : 0) };
}

export async function rollbackCatalogDetails(limit = 200) {
  const db = turso(7500);
  const archive = r2();
  const { rows } = await db.query<Membership & { key: string; digest: string; block_offset: number }>(
    `SELECT m.*,d.key,d.digest,d.block_offset FROM catalog_memberships m JOIN catalog_detail_objects d
      ON d.connection_id=m.connection_id AND d.shop_id=m.shop_id AND d.item_id=m.item_id
      AND d.generation=m.generation AND d.reference_id=m.reference_id
      WHERE json_type(m.content,'$._description') IS NOT NULL ORDER BY m.id LIMIT ?`,
    [limit],
  );
  let restored = 0;
  type Block = { items?: Array<{ offset:number;shop_id:string;item_id:string;detail:Record<string,unknown> }> } | null;
  const blocks=new Map<string,Block>();
  for (const row of rows) {
    const writer=catalogWriter(row.connection_id);
    if(!blocks.has(row.key)){
      await writer.reserveCapacity(0,0,1,0,1);
      blocks.set(row.key,await archive.load(row.key,row.digest) as Block);
    }
    const block=blocks.get(row.key);
    const detail = block?.items?.find(item => item.offset === row.block_offset && item.shop_id === row.shop_id && item.item_id === row.item_id)?.detail;
    if (!detail) continue;
    const compact = JSON.parse(row.content) as Record<string, unknown>;
    const restoredContent = { ...detail, ...compact };
    delete restoredContent._description;
    delete restoredContent._technical;
    const payload=JSON.stringify(restoredContent);
    await writer.reserveCapacity(new TextEncoder().encode(payload).length*3,0,14,0);
    const result=await db.write([{ sql:"UPDATE catalog_memberships SET content=? WHERE id=? AND content=?",
      args:[payload,row.id,row.content] }]);
    restored += result[0]?.affected_row_count??0;
  }
  return { restored };
}
