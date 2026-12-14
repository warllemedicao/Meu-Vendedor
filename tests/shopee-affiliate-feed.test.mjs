import test from "node:test";
import assert from "node:assert/strict";
import { parseFeedRow, mergeFeedContent } from "../supabase/functions/product-gallery/feed-content.ts";
import { discoverFeedPlans, nextFeedCursors, readOfficialFeedPage, listOfficialFeeds, feedRetryMinutes, smallerFeedPage } from "../supabase/functions/product-gallery/feed-sync.ts";
import { createGalleryHandler } from "../supabase/functions/product-gallery/service.ts";
import { createVideoDatabase } from "./helpers/video-db.mjs";

const cdn = id => `https://cf.shopee.com.br/file/${id}`;
const cover = cdn("br-11134207-820l4-mmj0xmm93pc70b");
const secondary = cdn("br-11134207-7r98o-m9zxhkm6osn6d7");
const detailImages = [
  "lp9l5fciazr9d7", "lp9l5fcicebp53", "lp9l5fcidsw59f", "lp9l5fcif7gld1", "lp9l5fci2k6qd5", "lp9l5fci3yr678",
].map(id => cdn("br-11134208-7r98o-" + id));
const fixture = {
  product_link: "https://shopee.com.br/product/1856312126/58273937065",
  itemid: "58273937065",
  image_link: cover, image_link_3: secondary,
  description: JSON.stringify({ extended_description: { field_list: [
    { field_type: "text", text: "Modelo GVCW-M15A. Tomada padrão brasileiro 10V. Potência de 650 W." },
    ...detailImages.map(image_url => ({ field_type: "image", image_info: { image_url } })),
  ] } }),
  model_ids: "129843632118|129843632119", model_names: "127V|220V",
  global_item_attributes: '[{"attr_id":123,"formatted_value":"650 W"}]',
  global_category1: "Eletrodomésticos", global_catid1: "15", price: "319", sale_price: "158", item_rating: "5",
};
const row = (data = fixture, updateType = null) => ({ columns: JSON.stringify(data), updateType });
const credentials = { appId: "test", secret: "test-key" };

test("Gaabor official fixture yields two dedicated and six informational images and retains commercial data", () => {
  const parsed = parseFeedRow(row(), "FULL");
  assert.equal(parsed.shop_id, "1856312126");
  assert.equal(parsed.item_id, "58273937065");
  assert.equal(parsed.content.originalDescription, fixture.description);
  const { photos, details } = mergeFeedContent([parsed.content]);
  assert.deepEqual(photos.map(photo => photo.url), [cover, secondary, ...detailImages]);
  assert.deepEqual(photos.map(photo => photo.source), ["affiliate-feed", "affiliate-feed", ...Array(6).fill("description")]);
  assert.equal(details.originalPrice, 319);
  assert.equal(details.promotionalPrice, 158);
  assert.equal(details.rating, 5);
  assert.deepEqual(details.variations, ["127V", "220V"]);
  assert.deepEqual(details.specifications, ["650 W"]);
  assert.equal(details.categories[0].name, "Eletrodomésticos");
  assert.equal(details.conflictingVoltage, true);
  assert.match(details.description, /10V/);
  assert.doesNotMatch(details.advertisingDescription, /10V/);
  assert.match(details.advertisingDescription, /650 W/);
});

test("validates identity and ignores malformed descriptions, duplicate images and ambiguous models", () => {
  const parse = fields => parseFeedRow(row({ ...fixture, description: "{bad", image_link_3: cover, ...fields }), "FULL");
  assert.equal(parse({}).content.photos.length, 1);
  assert.equal(parse({}).content.description, undefined);
  assert.equal(parse({ description: "Só texto " + secondary }).content.photos.length, 1);
  assert.equal(parse({ description: "  A\u0000 B\ud800 👍  " }).content.originalDescription, "  A� B� 👍  ");
  assert.equal(parse({ description: "  A\u0000 B\ud800 👍  " }).content.description, "  A� B� 👍  ");
  assert.equal(parse({ description: "Só texto" }).content.description, "Só texto");
  assert.equal(parse({ model_names: "Azul, marinho" }).content.models, undefined);
  assert.equal(parse({ itemid: "99" }), undefined);
  assert.equal(parse({ product_link: "https://shopee.com.br.evil.test/product/1856312126/58273937065" }), undefined);
  assert.notEqual(parse({ product_link: fixture.product_link.replace("1856312126", "42") }).shop_id, "1856312126");
  const virtual = { ...fixture, itemid: "100", product_link: "https://shopee.com.br/opaanlp/1856312126/100", image_link_3: secondary, description: "" };
  assert.equal(parseFeedRow(row(virtual), "FULL").item_id, "100");
  assert.equal(parseFeedRow(row(virtual), "FULL").content.photos.length, 2);
  assert.equal(parseFeedRow({ columns: "{bad" }, "FULL"), undefined);
  assert.deepEqual(parseFeedRow(row(virtual, "DELETE"), "DELTA").content, {});
});

test("real feed IDs remain opaque and preserve reference Int64 during signed discovery", async () => {
  const result = await listOfficialFeeds(credentials, async (_, options) => {
    assert.match(options.headers.Authorization, /^SHA256 Credential=/);
    return new Response('{"data":{"listItemFeeds":{"feeds":[{"datafeedId":"428535457031659520_FULL_2026-12-11","referenceId":428535457031659521,"date":"2026-12-11","feedMode":"FULL"},{"datafeedId":"428536169534861312_DELTA_20261211","referenceId":"428536169534861312","date":"20261211","feedMode":"DELTA"}]}}}');
  });
  assert.deepEqual(result, [
    { datafeed_id: "428535457031659520_FULL_2026-12-11", reference_id: "428535457031659521", mode: "FULL", feed_day: "2026-12-11" },
    { datafeed_id: "428536169534861312_DELTA_20261211", reference_id: "428536169534861312", mode: "DELTA", feed_day: "2026-12-11" },
  ]);
  assert.equal(discoverFeedPlans([{ datafeedId: "1_FULL_2026-02-31" }]).length, 0);
});

test("cursor resumes at committed offset, rejects repeated pages, and waits for FULL before DELTA", async () => {
  const [full, delta] = discoverFeedPlans([{ datafeedId: "1_FULL_2026-12-11" }, { datafeedId: "1_DELTA_2026-12-11" }])
    .map(x => ({ ...x, completed_at: null, next_offset: 20, last_page_hash: null }));
  assert.deepEqual(nextFeedCursors([delta, full]), [full]);
  full.completed_at = "2026-12-12";
  assert.deepEqual(nextFeedCursors([delta, full]), [delta]);
  const fetcher = async (_, options) => {
    assert.equal(JSON.parse(options.body).variables.offset, 20);
    return Response.json({ data: { getItemFeedData: { rows: [row(fixture, "UPDATE")], pageInfo: { offset: 20, hasMore: true, limit: 1 } } } });
  };
  const page = await readOfficialFeedPage(credentials, delta, fetcher);
  assert.equal(page.next, 21);
  assert.equal(page.rows[0].operation, "UPDATE");
  await assert.rejects(readOfficialFeedPage(credentials, { ...delta, last_page_hash: page.digest }, fetcher), /repeated_feed_page/);
  await assert.rejects(readOfficialFeedPage(credentials, delta, async () => new Response("", { status: 429 })), error => error.code === "rate_limited");
  assert.ok(feedRetryMinutes(2, "rate_limited") > feedRetryMinutes(1, "rate_limited"));
});

test("gallery serves authenticated official details without requesting a retail page, and deduplicates bytes", async () => {
  const id = "00000000-0000-0000-0000-000000000001";
  const content = parseFeedRow(row(), "FULL").content;
  let lookups = 0, downloads = 0;
  const handler = createGalleryHandler({
    authenticate: async token => token === "test" ? "owner" : null,
    findProduct: async () => ({ platform: "shopee", shopId: "1856312126", itemId: "58273937065", title: "Gaabor", imageUrl: cover }),
    affiliateContent: async (...args) => { assert.deepEqual(args.slice(0, 2), ["owner", id]); lookups++; return mergeFeedContent([content]); },
    fetcher: async url => {
      downloads++;
      assert.match(url, /^https:\/\/cf\.shopee\.com\.br\/file\//);
      return new Response(Uint8Array.from([255, 216, 255, url === cover ? 1 : 2, ...new Array(20).fill(0)]));
    },
    store: async () => {},
  });
  const request = (token, purpose) => new Request("http://localhost/", { method: "POST", headers: { Authorization: token }, body: JSON.stringify({ purpose, productId: id }) });
  assert.equal((await handler(request("", "details"))).status, 401);
  assert.equal(lookups, 0);
  const details = await (await handler(request("Bearer test", "details"))).json();
  assert.equal(details.details.promotionalPrice, 158);
  assert.equal(downloads, 0);
  const response = await handler(request("Bearer test", "campaign"));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.photos.map(photo => photo.primary), [true, false]);
  assert.equal(result.counts.feedUrls, 8);
  assert.equal(result.counts.validatedFiles, 8);
});

test("Shopee gallery reuses stored CDN images and retries failed data", async () => {
  const productId = "00000000-0000-0000-0000-000000000001";
  let downloads = 0;
  let badPhoto = true;
  let writes = 0;
  const gallery = createGalleryHandler({
    authenticate: async () => "owner",
    findProduct: async () => ({ platform: "shopee", shopId: "11", itemId: "22", title: "Teste", imageUrl: cover }),
    affiliateContent: async () => ({ ...mergeFeedContent([{ photos: [{ url: cover + "2", source: "affiliate-feed" }] }]), catalogStatus: "available" }),
    store: async (_path, _bytes, _mime, uploadFirst) => { assert.equal(uploadFirst, true); writes++; },
    fetcher: async url => {
      downloads++;
      if (url !== cover && badPhoto) return new Response("indisponível", { status: 503 });
      return new Response(Uint8Array.from([255,216,255,url === cover ? 1 : 2,...new Array(20).fill(0)]));
    },
  });
  const open = async () => (await gallery(new Request("http://localhost/", { method: "POST", body: JSON.stringify({
    purpose: "campaign", productId,
  }) }))).json();
  assert.equal((await open()).failed, 1);
  badPhoto = false;
  assert.equal((await open()).photos.length, 2);
  assert.equal((await open()).photos.length, 2);
  assert.equal(downloads, 3);
  assert.equal(writes, 2);
});

test("transactional FULL and DELTA cursors isolate membership, preserve partial fields and reject replays", async () => {
  const db = await createVideoDatabase({ before: "20261214160247_shopee_external_catalog.sql" });
  const owner = "11111111-1111-4111-8111-111111111111";
  const connection = "22222222-2222-4222-8222-222222222222";
  const lease = "33333333-3333-4333-8333-333333333333";
  try {
    await db.exec(`insert into auth.users values ('${owner}');
      insert into public.mv_connections(id, user_id, platform_id, status) values ('${connection}', '${owner}', 'shopee', 'connected');
      insert into public.mv_connection_secrets(connection_id, encrypted_value) values ('${connection}', 'fixture');`);
    const dispatch = await db.query("select public.mv_dispatch_shopee_feed_sync('https://example.invalid') as scheduled");
    assert.equal(dispatch.rows[0].scheduled, false);
    await db.exec(`      insert into public.mv_shopee_feed_sync(connection_id, lease, lease_until, started_at) values ('${connection}', '${lease}', now()+interval '1 hour', now());
      insert into public.mv_shopee_feed_cursors(connection_id,datafeed_id,reference_id,mode,feed_day)
      values ('${connection}','a','1','FULL','2026-12-10'), ('${connection}','b','2','FULL','2026-12-10'),
      ('${connection}','d','1','DELTA','2026-12-10'), ('${connection}','n','2','FULL','2026-12-11');`);
    const apply = async (id, offset, done, hash, input, token = lease) => (await db.query(
      "select public.mv_apply_shopee_feed_page($1,$2,$3,$3+1,$4,$5,$6) as applied",
      [token, id, offset, done, hash, JSON.stringify(input)],
    )).rows[0].applied;
    const item = (operation, content, item_id = "20") => ({ shop_id: "10", item_id, operation, content });
    assert.equal(await apply("a", 0, false, "page-a", [item("FULL", { description: "Original", likes: 4 })]), true);
    assert.equal(await apply("a", 1, false, "page-a", []), false);
    assert.equal(await apply("a", 1, false, "page-a2", [item("FULL", {}, "21")]), true);
    assert.equal(await apply("a", 2, true, "page-a", []), false);
    assert.equal(await apply("a", 2, true, "page-a3", []), true);
    assert.equal(await apply("b", 0, true, "page-b", [item("FULL", { description: "Other feed" })]), true);
    assert.equal(await apply("d", 0, false, "page-d", [item("UPDATE", { likes: 8 }), item("NEW", {}, "22")]), true);
    let rows = (await db.query("select reference_id, content from public.mv_shopee_feed_items where item_id='20' order by reference_id")).rows;
    assert.deepEqual(rows[0].content, { description: "Original", likes: 8 });
    assert.equal(await apply("d", 1, true, "page-d2", [item("DELETE", {})]), true);
    rows = (await db.query("select reference_id, content from public.mv_shopee_feed_items where item_id='20'")).rows;
    assert.deepEqual(rows, [{ reference_id: "2", content: { description: "Other feed" } }]);
    assert.equal(await apply("n", 0, false, "page-n", [item("FULL", {}, "23")]), true);
    assert.equal((await db.query("select count(*)::int as c from public.mv_shopee_feed_items where reference_id='2'")).rows[0].c, 2);
    assert.equal(await apply("n", 1, true, "page-n2", []), true);
    assert.equal((await db.query("select count(*)::int as c from public.mv_shopee_feed_items where reference_id='2'")).rows[0].c, 1);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select * from public.mv_shopee_feed_items"), /permission denied/);
    await assert.rejects(apply("a", 0, false, "x", []), /permission denied/);
  } finally { await db.close(); }
});

test("reduz o lote Shopee de forma limitada quando o banco cancela a escrita", () => {
  assert.equal(smallerFeedPage(250), 100);
  assert.equal(smallerFeedPage(100), 25);
  assert.equal(smallerFeedPage(25), null);
});
