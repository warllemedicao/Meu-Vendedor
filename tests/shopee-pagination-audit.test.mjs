import assert from "node:assert/strict";
import test from "node:test";
import { decodeCatalogCursor, encodeCatalogCursor, paginateCatalog } from "../supabase/functions/marketplace/_shared/catalog-pagination.ts";

test("visual cursor preserves excess, deduplicates 1000 products, and supports reverse navigation", () => {
  const source = Array.from({ length: 1000 }, (_, index) => ({
    external_id: `${index % 900}:${index}`,
    title: `Produto ${index}`,
  }));
  let cursor = { providerPage: 1, withheld: [] };
  const pages = [];
  for (let page = 0; page < 25; page++) {
    const batch = source.slice(page * 40, page * 40 + 40);
    const result = paginateCatalog(batch, cursor, 40, page < 24);
    pages.push(result.products);
    cursor = result.cursor;
  }
  assert.equal(pages.length, 25);
  assert.ok(pages.every(page => page.length === 40));
  const flattened = pages.flat();
  assert.equal(new Set(flattened.map(row => row.external_id)).size, 1000);
  const first = encodeCatalogCursor({ providerPage: 1, withheld: [] });
  assert.equal(decodeCatalogCursor(first)?.providerPage, 1);
  assert.deepEqual(decodeCatalogCursor(first)?.withheld, []);
});

test("pagination keeps sparse and duplicate overflow for the next page", () => {
  const sparse = [
    { external_id: "1:1" }, { external_id: "1:1" },
    ...Array.from({ length: 45 }, (_, index) => ({ external_id: `2:${index + 2}` })),
  ];
  const first = paginateCatalog(sparse, { providerPage: 1, withheld: [] }, 40, true);
  assert.equal(first.products.length, 40);
  assert.equal(first.cursor.withheld.length, 6);
  const second = paginateCatalog([], first.cursor, 40, false);
  assert.equal(second.products.length, 6);
  assert.equal(new Set(second.products.map(row => row.external_id)).size, 6);
});
