import { test } from "node:test";
import assert from "node:assert/strict";
import { remoteGrant } from "../src/components/marketplace/mercado-livre/grant.ts";
import { catalogProducts } from "../src/components/marketplace/mercado-livre/catalog.ts";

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
    [{ id: "fixture", title: "Produto de teste", observedAt: null, imageUrl: null, price: null, sold: "", originalPrice: null, discount: "", rating: "", commission: "" }]);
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


test("workspace restores authenticated Central without removing private catalog sharing", async () => {
  const { readFileSync } = await import("node:fs");
  const workspace = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreWorkspace.tsx", import.meta.url), "utf8");
  const connection = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreConnection.tsx", import.meta.url), "utf8");
  assert.match(workspace, /<MercadoLivreConnection central \/>/);
  assert.match(workspace, /privateAffiliateLinks/);
  assert.match(connection, /state\.browser_enabled/);
  assert.match(connection, /remoteGrant\(access\.browser_url, access\.expires_at\)/);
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


test("native cards preserve commercial fields without inventing missing values", () => {
  const [p] = catalogProducts({products:[{marketplace:"mercado_livre",source_id:"fixture",title:"Produto",currency:"BRL",price:100,original_price:150,discount_label:"33%",rating_label:"4,9",commission_label:"5%"}]});
  assert.equal(p.originalPrice,150); assert.equal(p.discount,"33%"); assert.equal(p.rating,"4,9"); assert.equal(p.commission,"5%");
});


test("invalid current prices cannot display an original price or a fake comparison", () => {
  for (const price of [-1, 0, NaN, Infinity, null]) {
    const [p] = catalogProducts({products:[{marketplace:"mercado_livre",source_id:"fixture",title:"Produto",currency:"BRL",price,original_price:150}]});
    assert.equal(p.price,null); assert.equal(p.originalPrice,null);
  }
});


test("Central supports explicitly initiated clipboard transfer without automatic execution", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../src/components/marketplace/mercado-livre/MercadoLivreConnection.tsx", import.meta.url), "utf8");
  assert.ok(source.includes("clipboardPasteFrom(outgoing)"));
  assert.ok(source.includes("!connected || !outgoing"));
  assert.ok(source.includes('setOutgoing("")'));
  assert.ok(source.includes("O texto não é executado automaticamente."));
});


test("observed date and image are preserved; invalid price does not imply a discount",()=>{
 const item={marketplace:"mercado_livre",source_id:"MLB123",title:"Fixture",currency:"BRL",price:75.04,source_fetched_at:"2026-12-02T10:26:04Z",image_url:"https://http2.mlstatic.com/test.webp",discount_label:"10%"};
 const [p]=catalogProducts({products:[item]});assert.equal(p.observedAt,item.source_fetched_at);assert.equal(p.imageUrl,item.image_url);
 const [bad]=catalogProducts({products:[{...item,price:null,source_fetched_at:"invalid"}]});assert.equal(bad.observedAt,null);assert.equal(bad.discount,"");
});
test("clipboard and share are restricted to the current authenticated owner and exact private link",async()=>{
 const {canSharePrivateLink}=await import("../src/components/marketplace/mercado-livre/catalog.ts");const links=new Map([["MLB123","https://meli.la/fixture"]]);
 assert.equal(canSharePrivateLink("owner","owner",links,"MLB123","https://meli.la/fixture"),true);
 for(const [a,b,id,url] of [["owner","other","MLB123","https://meli.la/fixture"],[undefined,undefined,"MLB123","https://meli.la/fixture"],["owner","owner","MLB999","https://meli.la/fixture"],["owner","owner","MLB123","https://meli.la/wrong"]])assert.equal(canSharePrivateLink(a,b,links,id,url),false);
});
