import test from "node:test";
import assert from "node:assert/strict";
import { compareRank, fetchRankedShopeePage, rankedOptions } from "../supabase/functions/marketplace/_shared/ranked-browse.ts";

const credentials = { appId: "example", secret: "example" };
const offer = (itemId, sales, productCatIds = []) => ({
  shopId: 1, itemId, sales, productCatIds, productName: `Produto ${itemId}`, productLink: `https://shopee.com.br/product/1/${itemId}`,
});
const reply = (nodes, hasNextPage = false) => Response.json({ data: { productOfferV2: { nodes, pageInfo: { hasNextPage } } } });
const query = { page: 1, keyword: "organizador", sort: "sales" };
const error = () => Response.json({ errors: [{ extensions: { code: 10000 } }] });

test("envia a categoria oficial, o nome e a ordenação para a Shopee", async () => {
  const page = await fetchRankedShopeePage(credentials, query, rankedOptions({ category: "construcao" }), async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.query, /productCatId:101197,keyword:\$keyword/);
    assert.deepEqual(request.variables, { keyword: "organizador", page: 1, limit: 20, sortType: 2 });
    return reply([offer(10, 400)]);
  });
  assert.equal(page.products[0].sales, "400");
  assert.throws(() => rankedOptions({ category: "100630" }), /categoria válida/);
});

test("agrupa categorias pelo caminho oficial e ordena juntas as páginas do provedor", async () => {
  const calls = [];
  const page = await fetchRankedShopeePage(credentials, query, rankedOptions({ category: "casa" }), async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.query, /nodes\{productCatIds /);
    const page = request.variables.page;
    calls.push(page);
    if (page === 1) return reply([offer(1, 1200, [100635]), offer(2, 800, [100636])], true);
    if (page === 2) return reply([offer(3, 1100, [100010])], true);
    return reply([offer(4, 530, ["100636", "100715"])]);
  });
  assert.deepEqual(calls, [1, 2, 3, 4]);
  assert.deepEqual(page.products.sort((a, b) => compareRank(a, b, "sales")).map(row => row.sales), ["1100", "800", "530"]);
});

test("uma categoria rejeitada pela API continua filtrada pelos IDs oficiais do produto", async () => {
  let calls = 0;
  const page = await fetchRankedShopeePage(credentials, query, rankedOptions({ category: "ferramentas" }), async (_url, options) => {
    const request = JSON.parse(options.body);
    calls++;
    if (calls === 1) { assert.match(request.query, /productCatId:101191/); return error(); }
    assert.match(request.query, /nodes\{productCatIds /);
    return reply([offer(1, 900, [100630]), offer(2, 100, [100636, 100715, 101191])]);
  });
  assert.deepEqual(page.products.map(row => row.item_id), ["2"]);
});

test("Todos usa a busca geral e retoma do início após rejeição da busca por nome", async () => {
  let calls = 0;
  const page = await fetchRankedShopeePage(credentials, query, rankedOptions({ category: "todos" }), async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.doesNotMatch(request.query, /productCatId/);
    assert.equal(request.variables.page, 1);
    if (calls++ === 0) return error();
    assert.equal(request.variables.keyword, "");
    return reply([offer(1, 100)]);
  });
  assert.equal(page.searchFallback, true);
  assert.equal(page.products.length, 1);
});
