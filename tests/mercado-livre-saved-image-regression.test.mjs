import test from "node:test";
import assert from "node:assert/strict";
import { catalogProducts, mergeCatalogProducts } from "../src/components/marketplace/mercado-livre/catalog.ts";

const item = (id, fields = {}) => ({
  marketplace: "mercado_livre", source_id: id, title: "Produto de teste",
  currency: "BRL", price: 99, ...fields,
});
const photo = "https://http2.mlstatic.com/example.webp";
const read = (...products) => catalogProducts({products});

test("recovers a saved image only for the same announcement without replacing the current price", () => {
  const result = read(item("MLB12345678", {image_url: null}),
    item("MLB12345678", {price: 120, image_url: photo}),
    item("MLB87654321", {image_url: null}));
  assert.equal(result.length, 2);
  assert.equal(result[0].price, 99);
  assert.equal(result[0].imageUrl, photo);
  assert.equal(result[1].imageUrl, null);
});

test("preserves a valid current image rather than replacing it with a historical image", () => {
  const current = read(item("MLB12345678", {image_url: photo}));
  const older = read(item("MLB12345678", {image_url: "https://http2.mlstatic.com/old.webp"}));
  assert.equal(mergeCatalogProducts(current, older)[0].imageUrl, photo);
});

test("does not recover an untrusted image URL from an older record", () => {
  const result = read(item("MLB12345678"), item("MLB12345678", {image_url: "https://mlstatic.com.example.org/photo.webp"}));
  assert.equal(result[0].imageUrl, null);
});
