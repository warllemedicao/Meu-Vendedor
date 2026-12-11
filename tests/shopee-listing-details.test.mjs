import test from "node:test";
import assert from "node:assert/strict";
import { approvedPhoto, discoverPhotos } from "../supabase/functions/product-gallery/gallery.ts";
import { observedListingPhotos } from "../supabase/functions/product-gallery/observed-listings.ts";
import { fetchShopeePage } from "../supabase/functions/marketplace/_shared/shopee.ts";

test("Shopee CDN accepts original bare WebP paths and normalizes listed resize suffixes", () => {
  const bare = "https://down-zl-br.img.susercontent.com/9d28023bc9470edd71168f3c19b5d0f3.webp";
  assert.equal(approvedPhoto(bare), bare);
  assert.equal(approvedPhoto(bare + "@resize_w164_nl.webp"), bare);
  assert.equal(approvedPhoto("https://down-br.img.susercontent.com/file/br-11134207-820md-test@resize_w82_nl.webp"),
    "https://down-br.img.susercontent.com/file/br-11134207-820md-test");
  assert.equal(approvedPhoto("https://down-zl-br.img.susercontent.com.evil.test/a.webp"), null);
  assert.equal(approvedPhoto("https://down-zl-br.img.susercontent.com/extra/nested.webp"), null);
});

test("listing deduplicates the same asset and attaches verified details only to the exact listing", async () => {
  const product = { platform: "shopee", shopId: "1386775107", itemId: "22793504264", title: "Óculos", imageUrl: null };
  const url = "https://down-br.img.susercontent.com/file/br-11134207-820md-item";
  const state = { item: { item_id: product.itemId, shop_id: product.shopId, name: "Óculos London",
    description: "<p>Armação London</p>", images: [url, url + "@resize_w82_nl.webp"],
    tier_variations: [{ name: "Cor", options: ["Preto", "Marrom"] }],
  }, review: { images: [url + "-review"] } };
  const found = await discoverPhotos(product, async () => new Response(`<script type="application/json">${JSON.stringify(state)}</script>`), true);
  assert.deepEqual(found.urls, [url]);
  assert.equal(found.candidates, 2);
  assert.equal(found.details.description, "Armação London");
  assert.deepEqual(found.details.variations, ["Cor: Preto, Marrom"]);
  assert.equal(observedListingPhotos(product.shopId, product.itemId).urls.length, 4);
  assert.equal(observedListingPhotos("12", product.itemId), undefined);
});
test("searching by the listing URL sends both Int64 ids without keyword and discards mismatches", async () => {
  const item = { shopId: "1386775107", itemId: "22793504264", productName: "Óculos London",
    productLink: "https://shopee.com.br/product/1386775107/22793504264", imageUrl: "https://down-br.img.susercontent.com/file/cover", price: "22" };
  const data = await fetchShopeePage({ appId: "a", secret: "b" }, { page: 1, sort: "sales", keyword: item.productLink }, async (_, init) => {
    const { query } = JSON.parse(init.body);
    assert.match(query, /shopId:1386775107,itemId:22793504264/);
    assert.doesNotMatch(query, /\$keyword/);
    return Response.json({ data: { productOfferV2: { nodes: [{ ...item, shopId: "3" }, item] } } });
  });
  assert.deepEqual(data.products.map(p => p.external_id), ["1386775107:22793504264"]);
  assert.equal(data.hasNextPage, false);
});
