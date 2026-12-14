import test from "node:test";
import assert from "node:assert/strict";
import { discoveryOptions, fetchDiscoveryPage, matchesShopeeName } from "../supabase/functions/marketplace/_shared/ranked-browse.ts";

const credentials = { appId: "example", secret: "example" };
const offer = (itemId, productName = `Produto ${itemId}`) => ({
  shopId: 1, itemId, sales: 100, productName, productLink: `https://shopee.com.br/product/1/${itemId}`,
});
const reply = (nodes, hasNextPage = false) => Response.json({ data: { productOfferV2: { nodes, pageInfo: { hasNextPage } } } });
const error = () => Response.json({ errors: [{ extensions: { code: 10000 } }] });
const query = { page: 1, keyword: "", sort: "sales" };
const options = (category, sort = "recommended") => discoveryOptions({ category, sort }, 1);

test("TOP_PERFORMING mantém a seleção nativa e consulta apenas a página pedida, inclusive após a sexta", async () => {
  const calls = [];
  const result = await fetchDiscoveryPage(credentials, { ...query, page: 7 }, options("todos"), async (_url, request) => {
    calls.push(JSON.parse(request.body));
    return reply([offer(2), offer(1)], true);
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].query, /productOfferV2\(listType:2,/);
  assert.doesNotMatch(calls[0].query, /sortType|keyword|productCatId/);
  assert.deepEqual(calls[0].variables, { page: 7, limit: 20 });
  assert.deepEqual(result.products.map(row => row.item_id), ["2", "1"]);
  assert.equal(result.hasNextPage, true);
});

test("atalhos agrupados consultam cada matchId diretamente e pulam categorias esgotadas", async () => {
  const calls = [];
  const fetcher = async (_url, request) => {
    const { query, variables } = JSON.parse(request.body);
    assert.match(query, /productOfferV2\(listType:3,matchId:/);
    assert.doesNotMatch(query, /productCatId/);
    const matchId = Number(query.match(/matchId:(\d+)/)[1]);
    calls.push([variables.page, matchId]);
    return reply([offer(1), offer(matchId)], variables.page === 1 && matchId === 100010);
  };
  const first = await fetchDiscoveryPage(credentials, query, options("casa"), fetcher);
  assert.equal(first.products.length, 3);
  assert.deepEqual(first.nextMatchIds, [100010]);
  const next = discoveryOptions({ category: "casa", sort: "recommended", nextMatchIds: first.nextMatchIds }, 2);
  const second = await fetchDiscoveryPage(credentials, { ...query, page: 2 }, next, fetcher);
  assert.deepEqual(calls.sort(), [[1, 100010], [1, 100636], [2, 100010]]);
  assert.equal(second.hasNextPage, false);
  assert.throws(() => discoveryOptions({ category: "casa", nextMatchIds: [100630] }, 2), /inválida/);
});

test("pesquisa por nome envia keyword e sortType e tenta conservar keyword se a ordenação falhar", async () => {
  const calls = [];
  const result = await fetchDiscoveryPage(credentials, { ...query, keyword: "fone bluetooth" }, options("todos", "sales"), async (_url, request) => {
    const data = JSON.parse(request.body);
    calls.push(data);
    assert.doesNotMatch(data.query, /listType|matchId/);
    assert.equal(data.variables.keyword, "fone bluetooth");
    return calls.length === 1 ? error() : reply([offer(1, "Fone bluetooth")]);
  });
  assert.equal(calls[0].variables.sortType, 2);
  assert.equal(calls[1].variables.sortType, undefined);
  assert.equal(result.searchFallback, false);
  assert.equal(result.products.length, 1);
});

test("pesquisa rejeitada em categoria fica na categoria e filtra o termo localmente", async () => {
  const result = await fetchDiscoveryPage(credentials, { ...query, keyword: "ração cão" }, options("pets"), async (_url, request) => {
    const data = JSON.parse(request.body);
    assert.match(data.query, /listType:3,matchId:100631/);
    return data.variables.keyword ? error() : reply([offer(1, "Ração seca para Cão"), offer(2, "Cama para gato")], true);
  });
  assert.deepEqual(result.products.map(row => row.item_id), ["1"]);
  assert.deepEqual(result.nextMatchIds, [100631]);
  assert.equal(result.searchFallback, true);
});

test("categoria conserva somente produtos correspondentes quando a Shopee aceita o termo mas inclui outras ofertas", async () => {
  const result = await fetchDiscoveryPage(credentials, { ...query, keyword: "hidratante" }, options("beleza"), async (_url, request) => {
    assert.equal(JSON.parse(request.body).variables.keyword, "hidratante");
    return reply([offer(1, "Shampoo hidratante"), offer(2, "Creme redutor")], true);
  });
  assert.deepEqual(result.products.map(row => row.item_id), ["1"]);
  assert.equal(result.searchFallback, false);
  assert.equal(result.hasNextPage, true);
});

test("a Shopee name match requires every search word and ignores accents", () => {
  assert.equal(matchesShopeeName("Câmera digital compacta", "camera digital"), true);
  assert.equal(matchesShopeeName("Botão mágico para ajustar calça", "camisa"), false);
  assert.equal(matchesShopeeName("Camisa de ciclismo", "camisa infantil"), false);
});
