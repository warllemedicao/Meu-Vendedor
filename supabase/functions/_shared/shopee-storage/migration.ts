import { gzipJson, r2, sha256 } from "./r2.ts";
import { turso, type Statement } from "./turso.ts";
import { compactCatalogContent } from "./writer.ts";
import { schema } from "./schema.ts";

type Membership = {
  id: number;
  connection_id: string;
  reference_id: string;
  generation: string;
  shop_id: string;
  item_id: string;
  content: string;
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

export async function migrateCatalogDetails(limit = 200) {
  const db = turso(7500);
  const archive = r2();
  const { rows: columns } = await db.query<{ name: string }>("PRAGMA table_info(catalog_detail_objects)");
  if (!columns.some(column => column.name === "block_offset")) {
    await db.write([{ sql: "ALTER TABLE catalog_detail_objects ADD COLUMN block_offset INTEGER NOT NULL DEFAULT 0" }]);
  }
  const { rows } = await db.query<Membership>(
    `SELECT id,connection_id,reference_id,generation,shop_id,item_id,content
      FROM catalog_memberships
      WHERE json_type(content,'$._description') IS NULL ORDER BY id
      LIMIT ?`,
    [limit],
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
    for (const row of group) {
      const content = JSON.parse(row.content) as Record<string, unknown>;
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
      await db.write([{sql:`INSERT INTO catalog_usage(month,r2_class_a,r2_class_b) VALUES(?,1,1)
        ON CONFLICT(month) DO UPDATE SET
          r2_class_a=CASE WHEN r2_class_a<800000 THEN r2_class_a+1 END,
          r2_class_b=CASE WHEN r2_class_b<8000000 THEN r2_class_b+1 END`,args:[new Date().toISOString().slice(0,7)]}]);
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
      args:[JSON.stringify(compactMigrationContent(JSON.parse(row.content))),row.id,row.content],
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
  for (const row of rows) {
    const block = await archive.load(row.key,row.digest) as { items?: Array<{ offset:number;shop_id:string;item_id:string;detail:Record<string,unknown> }> } | null;
    const detail = block?.items?.find(item => item.offset === row.block_offset && item.shop_id === row.shop_id && item.item_id === row.item_id)?.detail;
    if (!detail) continue;
    const compact = JSON.parse(row.content) as Record<string, unknown>;
    const restoredContent = { ...detail, ...compact };
    delete restoredContent._description;
    delete restoredContent._technical;
    const result=await db.write([{ sql:"UPDATE catalog_memberships SET content=? WHERE id=? AND content=?",
      args:[JSON.stringify(restoredContent),row.id,row.content] }]);
    restored += result[0]?.affected_row_count??0;
  }
  return { restored };
}
