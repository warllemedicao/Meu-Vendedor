import test from "node:test";
import assert from "node:assert/strict";
import { fetchRankedShopeePage, rankedOptions } from "../supabase/functions/marketplace/_shared/ranked-browse.ts";

const credentials = { appId: "example", secret: "example" };
const offer = (itemId, sales) => ({
  shopId: 1, itemId, sales, productName: `Produto ${itemId}`, productLink: `https://shopee.com.br/product/1/${itemId}`,
});
const result = (nodes, hasNextPage = false) => ({ nodes, pageInfo: { hasNextPage } });
const query = { page: 1, keyword: "organizador", sort: "sales" };

test("envia a categoria oficial e o nome na fonte antes da paginação por vendas", async () => {
  const ranking = rankedOptions({ category: "construcao" }, 1);
  const page = await fetchRankedShopeePage(credentials, query, ranking, async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.query, /productCatId:101197,keyword:\$keyword,sortType:2,page:1,limit:60/);
    assert.equal(request.variables.keyword, "organizador");
    return Response.json({ data: { r0: result([offer(10, 400)], true) } });
  });
  assert.deepEqual(page.nextCursor, [[2, 0]]);
  assert.equal(page.products[0].sales, "400");
  assert.throws(() => rankedOptions({ category: "100630" }, 1), /categoria válida/);
  assert.throws(() => rankedOptions({ category: "construcao", cursor: [[2, 60]] }, 2), /paginação/);
});

test("mescla categorias antes de paginar e consulta a próxima página antes de ofertas menos vendidas", async () => {
  const first = await fetchRankedShopeePage(credentials, query, rankedOptions({ category: "casa" }, 1), async () =>
    Response.json({ data: {
      r0: result([offer(1, 1000), offer(2, 800)], true),
      r1: result([offer(3, 900), offer(4, 200)]),
    } }));
  assert.deepEqual(first.products.map(row => row.sales), ["1000", "900", "800"]);
  assert.deepEqual(first.nextCursor, [[2, 0], [1, 1]]);
  const second = await fetchRankedShopeePage(credentials, { ...query, page: 2 }, rankedOptions({
    category: "casa", cursor: first.nextCursor,
  }, 2), async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.match(request.query, /productCatId:100636,keyword:\$keyword,sortType:2,page:2/);
    return Response.json({ data: {
      r0: result([offer(5, 700), offer(6, 100)]),
      r1: result([offer(3, 900), offer(4, 200)]),
    } });
  });
  assert.deepEqual(second.products.map(row => row.sales), ["700", "200", "100"]);
  assert.equal(second.nextCursor, null);
});

test("Todos usa o ranking geral e uma falha de busca reinicia sem misturar posições", async () => {
  const ranking = rankedOptions({ category: "todos", cursor: [[2, 0]] }, 2);
  const page = await fetchRankedShopeePage(credentials, { ...query, page: 2 }, ranking, async (_url, options) => {
    assert.doesNotMatch(JSON.parse(options.body).query, /productCatId/);
    return Response.json({ errors: [{ extensions: { code: 10000 } }] });
  });
  assert.equal(page.searchFallback, true);
  assert.deepEqual(page.products, []);
});
