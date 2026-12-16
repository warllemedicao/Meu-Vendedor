import test from "node:test";
import assert from "node:assert/strict";
import { fetchShopeeSyncBatch, fetchShopeePage } from "../supabase/functions/marketplace/_shared/shopee.ts";
import { fetchOffers, fetchPerformance, reportPeriod, summarizeConversions } from "../supabase/functions/marketplace/_shared/shopee-insights.ts";
import { discoverPhotos } from "../supabase/functions/product-gallery/gallery.ts";

const credentials = { appId: "fixture", secret: "fixture" };
const ts = date => Math.floor(Date.parse(date) / 1000);
const product = itemId => ({ shopId: "3000000000000001", itemId, productName: "Produto", productLink: `https://shopee.com.br/product/3000000000000001/${itemId}` });
const catalog = (rows, hasNextPage, limit = 50) => Response.json({ data: { productOfferV2: { nodes: rows, pageInfo: { hasNextPage, limit } } } });

test("catalog resumes on the same page after 429 and keeps prior distinct products", async () => {
  const calls = [];
  const large = "9007199254740993";
  const first = await fetchShopeeSyncBatch(credentials, undefined, async (_, init) => {
    const { page, limit } = JSON.parse(init.body).variables;
    calls.push([page, limit]);
    return page === 1 ? catalog([product(large)], true) : new Response("", { status: 429 });
  });
  assert.deepEqual(calls, [[1, 50], [2, 50]]);
  assert.equal(first.cursor.page, 2);
  assert.equal(first.products[0].external_id, `3000000000000001:${large}`);
  const more = await fetchShopeeSyncBatch(credentials, first.cursor, async (_, init) => {
    const { page, limit } = JSON.parse(init.body).variables;
    assert.equal(page, 2); assert.equal(limit, 50);
    return catalog([product("9007199254740994")], false);
  });
  assert.equal(more.cursor, null);
  assert.equal(more.products.length, 1);
});

test("negotiation happens only on the first page and identical provider pages terminate", async () => {
  const calls = [];
  const result = await fetchShopeeSyncBatch(credentials, undefined, async (_, init) => {
    const { page, limit } = JSON.parse(init.body).variables;
    calls.push([page, limit]);
    return limit === 50 ? Response.json({ errors: [{ message: "unsupported" }] }) : catalog([product("1")], true, 20);
  });
  assert.deepEqual(calls, [[1, 50], [1, 20], [2, 20]]);
  assert.equal(result.cursor, null);
  assert.equal(result.repeated, true);
  assert.equal(result.products.length, 1);
});

test("fallback pages retain the keyword and the provider page offset", async () => {
  const calls = [];
  const result = await fetchShopeePage(credentials, { keyword: "short jeans", page: 4, sort: "sales", fallback: true }, async (_, request) => {
    const params = JSON.parse(request.body).variables;
    calls.push(params);
    assert.equal(params.keyword, "short jeans");
    assert.equal(params.page, 4);
    return calls.length === 1 ? Response.json({errors:[{extensions:{code:10000}}]}) : catalog([product("1")], true, 20);
  });
  assert.equal(calls[0].sortType, 2);
  assert.equal(calls[1].sortType, undefined);
  assert.equal(result.searchFallback, false);
  assert.equal(result.hasNextPage, true);
});

test("official offers exclude expired rows and reuse authorized affiliate links", async () => {
  const link = "https://s.shopee.com.br/offer";
  const result = await fetchOffers(credentials, { page: 1 }, async (_, init) => {
    assert.match(JSON.parse(init.body).query, /shopeeOfferV2/);
    return Response.json({ data: { shopeeOfferV2: { nodes: [
      { offerName: "Válida", commissionRate: ".4", offerLink: link, periodEndTime: 2000 },
      { offerName: "Expirada", offerLink: link, periodEndTime: 100 },
      { offerName: "Externa", offerLink: "https://example.org" },
    ], pageInfo: { hasNextPage: false } } } });
  }, 1_000_000);
  assert.deepEqual(result.offers.map(offer => offer.name), ["Válida"]);
  assert.equal(result.offers[0].link, link);
});

test("performance uses unique orders and separates financial concepts and BR day boundaries", () => {
  const period = reportPeriod({ from: "2026-12-01", to: "2026-12-01" }, Date.parse("2026-12-04"));
  assert.equal(period.start, ts("2026-12-01T03:00:00Z"));
  const item = { shopId: "10", itemId: "12", modelId: "1", actualAmount: "21.37", itemTotalCommission: "1.45" };
  const completed = { orderId: "ABC", orderStatus: "COMPLETED", items: [item, item] };
  const row = { conversionId: "6", purchaseTime: period.start, orders: [completed, { orderId: "XYZ", orderStatus: "CANCELLED", items: [item] }] };
  const result = summarizeConversions([row, row], period.start, period.end);
  assert.deepEqual({ orders: result.orders, confirmed: result.confirmed, cancelled: result.cancelled, sales: result.sales, estimated: result.estimated, validated: result.validated }, {
    orders: 2, confirmed: 1, cancelled: 1, sales: 2137, estimated: 145, validated: null,
  });
  assert.equal(result.daily[0].day, "2026-12-01");
  assert.throws(() => reportPeriod({ from: "2026-02-30", to: "2026-03-01" }, Date.parse("2026-12-04")), /até 31 dias/);
});

test("validated report uses the exact provided Int64 and distinct validated net amounts", async () => {
  const validationId = "9007199254740993";
  const report = await fetchPerformance(credentials, { from: "2026-11-01", to: "2026-11-01", validationId }, async (_, init) => {
    const { query } = JSON.parse(init.body);
    assert.match(query, /validatedReport\(validationId:9007199254740993/);
    return new Response('{"data":{"validatedReport":{"nodes":[{"conversionId":9007199254740995,"purchaseTime":1793559600,"netCommission":"3.40","orders":[{"orderId":"A","orderStatus":"COMPLETED","items":[{}]}]}],"pageInfo":{"hasNextPage":false}}}}');
  });
  assert.equal(report.partial, false);
  assert.equal(report.validated, 340);
});

test("public listing redirects only within the exact Shopee shop and item", async () => {
  const listing = { platform: "shopee", shopId: "12", itemId: "34", title: "Produto", imageUrl: "https://cf.shopee.com.br/file/cover" };
  const visits = [];
  const response = await discoverPhotos(listing, async url => {
    visits.push(url);
    return visits.length === 1 ? new Response(null, { status: 302, headers: { Location: "https://www.shopee.com.br/Produto-i.12.34?tracking=1" } })
      : new Response('<script type="application/json">{"itemId":34,"shopId":12,"images":["https://cf.shopee.com.br/file/second"]}</script>');
  }, true);
  assert.deepEqual(visits, ["https://shopee.com.br/product/12/34", "https://www.shopee.com.br/Produto-i.12.34"]);
  assert.deepEqual(response.urls, ["https://cf.shopee.com.br/file/second"]);
  const wrong = await discoverPhotos(listing, async () => new Response(null, { status: 302, headers: { Location: "https://shopee.com.br/product/13/34" } }), true);
  assert.equal(wrong.source, "cover");
});
