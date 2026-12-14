import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createVideoDatabase } from "./helpers/video-db.mjs";
import { schema } from "../supabase/functions/_shared/shopee-storage/schema.ts";
import { pageChanges } from "../supabase/functions/_shared/shopee-storage/writer.ts";
import { compactMigrationContent } from "../supabase/functions/_shared/shopee-storage/migration.ts";

test("external FULL generations stay hidden until switched and DELTA mutates only the matching reference", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const sql of schema) db.exec(sql);
    const connection = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const apply = (id, reference, generation, day, rows) => {
      for (const statement of pageChanges(id, { reference_id: reference, feed_day: day }, generation, rows)) {
        // node:sqlite binds indexed placeholders by name. The wire adapter sends the equivalent positional array.
        const prepared = db.prepare(statement.sql);
        if (statement.sql.includes("?5")) {
          prepared.run(Object.fromEntries(statement.args.map((value, index) => [`?${index + 1}`, value])));
        } else prepared.run(...statement.args);
      }
    };
    const full = (item_id, title) => ({
      shop_id: "21", item_id, operation: "FULL", content: {
        title, photos: [{ url: "a" }, { url: "b" }], categories: [{ id: "100636" }],
        description: "Descrição preservada",
        attributes: [{ id: "1", value: "a" }], originalPrice: 29.99, promotionalPrice: 19.99,
      },
    });
    const activate = (id, ref, gen, day) => db.prepare(
      "INSERT OR REPLACE INTO catalog_generations VALUES(?,?,?,?)",
    ).run(id, ref, gen, day);
    const items = () => db.prepare(
      "SELECT item_id,reference_id,content FROM catalog_active WHERE connection_id=? ORDER BY item_id,reference_id",
    ).all(connection).map(row => [row.item_id, row.reference_id, JSON.parse(row.content)]);
    const day = "2026-12-13";
    const next = "2026-12-14";
    apply(connection, "1", "full1", day, [full("9007199254740993", "Ação")]);
    apply(connection, "2", "full2", day, [full("9007199254740993", "Outra")]);
    apply(other, "1", "full1", day, [full("9007199254740993", "Outro titular")]);
    assert.deepEqual(items(), []);
    activate(connection, "1", "full1", day);
    activate(connection, "2", "full2", day);
    activate(other, "1", "full1", day);
    assert.equal(items().length, 2);
    const [item] = items()[0];
    const update = { shop_id: "21", item_id: item, operation: "UPDATE", content: { title: "Câmera atual" } };
    apply(connection, "1", "full1", next, [update]);
    const content = items()[0][2];
    assert.equal(content.title, "Câmera atual");
    assert.equal(content.photos.length, 2);
    assert.equal(content.promotionalPrice, 19.99);
    assert.equal(Boolean(content._description), true);
    assert.equal(Boolean(content._technical), true);
    const { count } = db.prepare(`SELECT count(*) AS count FROM catalog_search
      JOIN catalog_active a ON a.id=catalog_search.rowid WHERE catalog_search MATCH ? AND a.connection_id=?`)
      .get("terms:camera", connection);
    assert.equal(count, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM catalog_categories WHERE connection_id=? AND photos=2").get(connection).n, 2);
    const remove = { ...update, operation: "DELETE", content: {} };
    apply(connection, "1", "full1", day, [remove]);
    assert.equal(items().length, 2);
    apply(connection, "1", "full1", next, [remove, remove]);
    assert.deepEqual(items().map(row => row[1]), ["2"]);
    apply(connection, "2", "full3", next, [full("4", "Nova geração")]);
    assert.equal(items()[0][0], item);
    activate(connection, "2", "full3", next);
    assert.equal(items()[0][0], "4");
    assert.equal(db.prepare("SELECT count(*) AS n FROM catalog_active WHERE connection_id=?").get(other).n, 1);
  } finally {
    db.close();
  }
});

test("catalog migration compacts descriptions and technical fields independently of Turso card data", () => {
  const compact = compactMigrationContent({
    title: "Produto",
    description: "Descrição completa",
    originalDescription: "JSON bruto",
    attributes: [{ id: "1", value: "A" }],
    models: [{ id: "9", name: "Variação" }],
    photos: [{ url: "https://example.com/a.jpg" }],
    categories: [{ id: "100" }],
  });
  assert.equal(compact.description, undefined);
  assert.equal(compact.attributes, undefined);
  assert.equal(compact.models, undefined);
  assert.equal(compact._description, true);
  assert.equal(compact._technical, true);
  assert.equal(compact.title, "Produto");
  assert.equal(compact.photos.length, 1);
  const legacyBytes = Buffer.byteLength(JSON.stringify({
    title: "Produto",
    description: "Descrição completa",
    originalDescription: "JSON bruto",
    attributes: [{ id: "1", value: "A" }],
    models: [{ id: "9", name: "Variação" }],
    photos: [{ url: "https://example.com/a.jpg" }],
    categories: [{ id: "100" }],
  }));
  const cardBytes = Buffer.byteLength(JSON.stringify(compact));
  assert.ok(cardBytes < legacyBytes);
});

test("catalog UI exposes 40-item cursor pagination and browsing does not write mv_products", () => {
  const ui = readFileSync(new URL("../src/components/marketplace/ProductCatalog.tsx", import.meta.url), "utf8");
  const backend = readFileSync(new URL("../supabase/functions/marketplace/index.ts", import.meta.url), "utf8");
  assert.match(ui, /shopeePageSize\s*=\s*40/);
  assert.match(ui, />Anterior</);
  assert.match(ui, />Próxima</);
  const browse = backend.slice(backend.indexOf("async function browse("), backend.indexOf("async function perform("));
  assert.doesNotMatch(browse, /from\("mv_products"\).*upsert/s);
  assert.match(backend, /candidatesPerPage\s*=\s*12/);
});

test("legacy synchronized rows are blocked even for a privileged writer", async () => {
  const db = await createVideoDatabase();
  try {
    await assert.rejects(db.query(`insert into public.mv_shopee_feed_items
      (connection_id,reference_id,shop_id,item_id,datafeed_id,feed_day,content)
      values('11111111-0000-4000-8000-111111111111','1','2','3','4','2026-12-14','{}')`),
    /mv_shopee_complementary_catalog_is_external/);
    const { rows: [row] } = await db.query(`select has_function_privilege('service_role',
      'public.mv_apply_shopee_feed_page(uuid,text,integer,integer,boolean,text,jsonb)','execute') AS legacy,
      has_function_privilege('service_role','public.mv_shopee_database_bytes()','execute') AS usage`);
    assert.deepEqual(row, { legacy: false, usage: true });
  } finally {
    await db.close();
  }
});
