import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("connected Shopee catalog is placed inside the marketplace-filtered exploration", () => {
  const page = read("src/components/marketplace/ProductsWorkspace.tsx");
  assert.ok(page.includes("connectedShopeeCatalog={connected ? <ProductCatalog /> : undefined}"));
  assert.ok(!page.includes('<section aria-label="Produtos da conta Shopee">'));
});

test("marketplace filters are collapsed by default and do not cover results while scrolling", () => {
  const catalog = read("src/components/marketplace/PublicProductCatalog.tsx");
  assert.ok(catalog.includes('<details className="rounded-xl border border-border bg-surface p-3" aria-label="Controles de exploração de produtos">'));
  assert.ok(catalog.includes('<summary className="cursor-pointer select-none text-sm font-semibold">Filtros de produtos</summary>'));
  assert.ok(!catalog.includes('sticky top-0 z-20'));
  assert.ok(!catalog.includes('<details open'));
  assert.ok(catalog.indexOf('aria-label="Controles de exploração de produtos"') < catalog.indexOf('aria-label="Filtrar por loja"'));
});

test("Amazon and TikTok selection hides connected Shopee products", () => {
  const catalog = read("src/components/marketplace/PublicProductCatalog.tsx");
  assert.ok(catalog.includes('connectedShopeeCatalog && (selectedPlatform === "shopee" || selectedPlatform === "all")'));
});
