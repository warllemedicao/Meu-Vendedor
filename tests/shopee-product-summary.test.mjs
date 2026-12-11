import test from "node:test";
import assert from "node:assert/strict";
import { shopeeProductSummary } from "../src/lib/shopee-product-summary.ts";

const values = { price_min: 84.9, price_max: 108.9, commission_rate: .105, commission_estimate: 8.91, sales: 0 };

test("Shopee summary keeps price ranges and estimates together, and distinguishes zero sales from missing data", () => {
  const summary = shopeeProductSummary(values);
  assert.equal(summary.price.replaceAll("\u00a0", " "), "R$ 84,90 – R$ 108,90");
  assert.equal(summary.commission.replaceAll("\u00a0", " "), "10,5% · R$ 8,91");
  assert.equal(summary.sales, "0");
  assert.equal(summary.shipping, "Indisponível");
  assert.deepEqual(shopeeProductSummary({}), {
    price: "Indisponível", commission: "Indisponível", sales: "Indisponível", shipping: "Indisponível",
  });
  assert.match(shopeeProductSummary({ ...values, price_min: null }).price, /108,90$/);
});
