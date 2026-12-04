import { test } from "node:test";
import assert from "node:assert/strict";
import { remoteGrant } from "../src/components/marketplace/mercado-livre/grant.ts";
import { catalogProducts, mergeCatalogProducts } from "../src/components/marketplace/mercado-livre/catalog.ts";

test("grants are short-lived HTTPS Modal URLs with an exact token parameter", () => {
  const valid = "https://sandbox.w.modal.host/?_modal_connect_token=fixture";
  assert.equal(remoteGrant(valid, 110, 100).socket, "wss://sandbox.w.modal.host/ws?_modal_connect_token=fixture");
  for (const value of [
    valid.replace("https:", "http:"),
    valid.replace(".modal.host", ".modal.host.example"),
    valid.replace("sandbox.", "user@sandbox."),
    valid.replace("/?", "/other?"),
    valid + "&_modal_connect_token=another",
    valid + "#fragment",
  ]) assert.throws(() => remoteGrant(value, 110, 100));
  assert.throws(() => remoteGrant(valid, 100, 100));
  assert.throws(() => remoteGrant(valid, 1002, 100));
});

test("catalog deduplicates rows and keeps absent commercial data absent", () => {
  const item = { marketplace: "mercado_livre", source_id: "fixture", title: "Produto de teste", image_url: "https://mlstatic.com.example/photo", affiliate_url: "https://meli.la/fixture" };
  assert.deepEqual(catalogProducts({ products: [] }), []);
  assert.deepEqual(catalogProducts({ products: [null, item, item, { ...item, marketplace: "shopee" }] }),
    [{ id: "fixture", title: "Produto de teste", imageUrl: null, fallbackImageUrl: null, productUrl: null, price: null, sold: "", shipping: "", payment: "", category: "", originalPrice: null, discount: "", commission: "", rating: "" }]);
  assert.deepEqual(catalogProducts({ products: [{ ...item, currency: "BRL", price: 51.25, sold_label: "+100 vendidos" }] })[0]?.price, 51.25);
});

test("sharing accepts only genuine short links from the private result", async () => {
  const { privateAffiliateLinks } = await import("../src/components/marketplace/mercado-livre/catalog.ts");
  const links = privateAffiliateLinks([
    { source_id: "real", affiliate_url: "https://meli.la/A1-b" },
    { source_id: "spoof", affiliate_url: "https://meli.la.example.com/A1-b" },
    { source_id: "credentials", affiliate_url: "https://other@meli.la/A1-b" },
    { source_id: "listing", affiliate_url: "https://www.mercadolivre.com.br/p/MLB123" },
  ]);
  assert.deepEqual([...links], [["real", "https://meli.la/A1-b"]]);
});

test("saved catalog keeps new prices, distinct historical offers and the latest available image", () => {
  const image = "https://http2.mlstatic.com/catalog.webp";
  const listing = {marketplace: "mercado_livre", source_id: "MLB12345678", title: "Caderno", currency: "BRL"};
  const current = catalogProducts({products: [{...listing, price: 90}]});
  const history = catalogProducts({products: [
    {...listing, price: 100, image_url: image},
    {...listing, source_id: "MLB87654321", title: "Mochila", price: 110},
  ]});
  const merged = mergeCatalogProducts(current, history);
  assert.deepEqual(merged.map(({title}) => title), ["Caderno", "Mochila"]);
  assert.equal(merged[0].price, 90);
  assert.equal(merged[0].imageUrl, image);
});

test("verified fallback photos are served only for the corresponding product identifier", async () => {
  const { existsSync } = await import("node:fs");
  const description = {marketplace: "mercado_livre", title: "Creatina Soldiers 500g", image_url: "https://http2.mlstatic.com/collected.webp"};
  const [known, unknown] = catalogProducts({products: [
    {...description, source_id: "MLB2794699684", product_id: "MLB18725308"},
    {...description, source_id: "MLB1234567890", product_id: "MLB99999999"},
  ]});
  assert.equal(known.imageUrl, description.image_url);
  assert.equal(known.fallbackImageUrl, "/mercado-livre/fotos/MLB18725308.webp");
  assert.ok(existsSync(new URL("../public" + known.fallbackImageUrl, import.meta.url)));
  assert.equal(unknown.fallbackImageUrl, null);
});


test("workspace contains only catalog and keeps private catalog sharing", async () => {
  const { readFileSync } = await import("node:fs");
  const workspace = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreWorkspace.tsx", import.meta.url), "utf8");
  const connection = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreConnection.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /MercadoLivreConnection|Abrir Central/);
  assert.match(workspace, /privateAffiliateLinks/);
  assert.match(workspace, /vitrine_private_catalog_receipts/);
  assert.match(workspace, /receipts\.ilike\("product->>title"/);
  assert.match(workspace, /vitrine_private_catalog_refreshes/);
  assert.match(workspace, /\.limit\(3\)/);
  assert.match(workspace, /action: "refresh_catalog"/);
  assert.match(workspace, /const refreshIntervalMs = 60_000/);
  assert.match(workspace, /setInterval\(refresh, refreshIntervalMs\)/);
  assert.match(workspace, /clearInterval\(refreshTimer\)/);
  assert.doesNotMatch(workspace, /Atualizar catálogo/);
  const products = readFileSync(new URL("../src/components/marketplace/ProductsWorkspace.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(products, /Atualizar catálogo/);
  assert.match(products, /if \(showMercadoLivre\) setMercadoLivreRefresh[\s\S]*Mercado Livre<\/button>/);
  assert.doesNotMatch(workspace, /Buscar na Central/);
  assert.match(workspace, /if \(saved.length \|\|[\s\S]*?action: "search_catalog", query: savedQuery.term/);
  assert.match(workspace, /grid-cols-2/);
  assert.match(workspace, /pageshow/);
  assert.match(workspace, /<MercadoLivreProductCard/);
  assert.match(workspace, /vitrine-private-catalog/);
  assert.match(workspace, /action: "generate_link"/);
  assert.match(workspace, /Authorization:/);
  assert.match(connection, /state\.browser_enabled/);
  assert.match(connection, /remoteGrant\(access\.browser_url, access\.expires_at, access\.grant_server_now, access\.grant_elapsed_ms\)/);
  assert.match(connection, /Abrir Central/);
  assert.match(connection, /Fechar navegador/);
});


test("opening Central and login use distinct modes on the existing private API", async () => {
  const { readFileSync } = await import("node:fs");
  const api = readFileSync(new URL("../src/components/marketplace/mercado-livre/api.ts", import.meta.url), "utf8");
  const connection = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreConnection.tsx", import.meta.url), "utf8");
  assert.ok(api.includes('action === "open" ? { action, mode } : { action }'));
  assert.ok(connection.includes('central ? "central" : "login"'));
});

test("grant deadline is based on server time and monotonic elapsed time, not device clock", () => {
  const valid = "https://sandbox.w.modal.host/?_modal_connect_token=fixture";
  assert.equal(remoteGrant(valid, 110, 100, 250, 5000).deadlineMs, 14750);
  assert.throws(() => remoteGrant(valid, 110, undefined));
  assert.throws(() => remoteGrant(valid, 110, 100, 10000, 5000));
  assert.throws(() => remoteGrant(valid, 110, 100, -1, 5000));
});
