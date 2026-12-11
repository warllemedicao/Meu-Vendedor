import test from "node:test";
import assert from "node:assert/strict";
import { createVideoDatabase } from "./helpers/video-db.mjs";

test("Shopee commits a resumed batch atomically, retains prior products and confines progress to the service", async () => {
  const db = await createVideoDatabase();
  try {
    const owner = "00000000-0000-0000-0000-000000000018";
    const lock = "00000000-0000-0000-0000-000000000019";
    await db.query("insert into auth.users(id) values ($1)", [owner]);
    await db.exec("set role service_role");
    assert.equal((await db.query("select public.mv_acquire_connector_lock($1,$2) as ok", [owner, lock])).rows[0].ok, true);
    const product = id => ({ external_id: `1:${id}`, shop_id: "1", item_id: id, title: `Item ${id}`, product_url: `https://shopee.com.br/product/1/${id}` });
    const save = (items, secret, page) => db.query(
      "select public.mv_save_shopee_catalog_batch($1,$2,$3,$4,$5,$6,$7,now())",
      [owner, lock, JSON.stringify(items), secret, page, page ? 50 : null, page ? "c".repeat(64) : null],
    );
    await save([product("9007199254740993")], "encrypted-only-fixture", 2);
    assert.equal((await db.query("select next_page from public.mv_shopee_catalog_progress")).rows[0].next_page, 2);
    await save([product("9007199254740993"), product("9007199254740994")], null, 3);
    assert.equal((await db.query("select count(*)::int as total from public.mv_products")).rows[0].total, 2);
    await save([product("9007199254740995")], null, null);
    assert.equal((await db.query("select count(*)::int as total from public.mv_products")).rows[0].total, 3);
    assert.equal((await db.query("select count(*)::int as total from public.mv_shopee_catalog_progress")).rows[0].total, 0);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.query("select * from public.mv_shopee_catalog_progress"), /permission denied/);
    await assert.rejects(save([product("6")], null, null), /permission denied/);
  } finally { await db.close(); }
});
