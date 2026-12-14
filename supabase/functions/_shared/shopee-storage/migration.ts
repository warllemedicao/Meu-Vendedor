import { gzipJson, r2, sha256 } from "./r2.ts";
import { turso } from "./turso.ts";
import { compactCatalogContent } from "./writer.ts";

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

export async function migrateCatalogDetails(limit = 200) {
  const db = turso(7500);
  const archive = r2();
  const { rows } = await db.query<Membership>(
    `SELECT id,connection_id,reference_id,generation,shop_id,item_id,content
      FROM catalog_memberships
      WHERE json_extract(content,'$._description') IS NULL
      LIMIT ?`,
    [limit],
  );
  let migrated = 0;
  let archived = 0;
  for (const row of rows) {
    const content = JSON.parse(row.content) as Record<string, unknown>;
    const compact = compactMigrationContent(content);
    const detail = {
      description: content.description,
      originalDescription: content.originalDescription,
      attributes: content.attributes,
      models: content.models,
    };
    if (detail.description || detail.originalDescription || (detail.attributes as unknown[] | undefined)?.length ||
        (detail.models as unknown[] | undefined)?.length) {
      const bytes = await gzipJson(detail);
      const key = `shopee/${row.connection_id}/details/${row.generation}/${row.shop_id}/${row.item_id}.json.gz`;
      await archive.store(key, bytes);
      const digest = await sha256(bytes);
      await db.write([{
        sql: `INSERT INTO catalog_detail_objects(connection_id,shop_id,item_id,generation,reference_id,key,bytes,digest)
          VALUES(?,?,?,?,?,?,?,?)
          ON CONFLICT(connection_id,shop_id,item_id,generation,reference_id) DO UPDATE SET
            key=excluded.key,bytes=excluded.bytes,digest=excluded.digest
          WHERE excluded.digest<>catalog_detail_objects.digest`,
        args: [row.connection_id, row.shop_id, row.item_id, row.generation, row.reference_id,
          key, bytes.length, digest],
      }]);
      archived++;
    }
    await db.write([{ sql: "UPDATE catalog_memberships SET content=? WHERE id=?", args: [JSON.stringify(compact), row.id] }]);
    migrated++;
  }
  return { migrated, archived, remaining: Math.max(0, rows.length === limit ? 1 : 0) };
}

export async function rollbackCatalogDetails(limit = 200) {
  const db = turso(7500);
  const archive = r2();
  const { rows } = await db.query<Membership & { key: string }>(
    `SELECT m.*,d.key FROM catalog_memberships m JOIN catalog_detail_objects d
      ON d.connection_id=m.connection_id AND d.shop_id=m.shop_id AND d.item_id=m.item_id
      AND d.generation=m.generation AND d.reference_id=m.reference_id
      LIMIT ?`,
    [limit],
  );
  let restored = 0;
  for (const row of rows) {
    const detail = await archive.load(row.key);
    if (!detail || typeof detail !== "object") continue;
    const compact = JSON.parse(row.content) as Record<string, unknown>;
    const restoredContent = { ...compact, ...detail };
    await db.write([{ sql: "UPDATE catalog_memberships SET content=? WHERE id=?", args: [JSON.stringify(restoredContent), row.id] }]);
    restored++;
  }
  return { restored };
}
