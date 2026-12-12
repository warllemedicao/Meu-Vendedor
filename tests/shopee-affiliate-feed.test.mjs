import test from "node:test";
import assert from "node:assert/strict";
import { createAffiliatePhotoIndex, indexFeedPhotos } from "../supabase/functions/product-gallery/affiliate-feed.ts";
import { createGalleryHandler } from "../supabase/functions/product-gallery/service.ts";

const first = "https://cf.shopee.com.br/file/first";
const second = "https://cf.shopee.com.br/file/second";
const row = (link, fields = {}) => ({ columns: JSON.stringify({ product_link: link, image_link: first, image_link_3: second, ...fields }) });

test("Feed photos require the exact shop and item from an official product link", () => {
  const index = new Map();
  indexFeedPhotos([
    row("https://shopee.com.br/product/10/9007199254740995"),
    row("https://shopee.com.br/Produto-i.20.9007199254740995", { image_link_3: first }),
    row("https://shopee.com.br.example.com/product/10/1"),
    row("https://shopee.com.br/product/10/2/3"),
    row("https://shopee.com.br/product/10/3", { image_link: "https://unrelated.org/file/a", image_link_3: "https://another.org/file/b" }),
  ], index);
  assert.deepEqual([...index], [["10:9007199254740995", [first, second]], ["20:9007199254740995", [first]]]);
});

test("Feed index shares paginated lookups by connection and keeps other connections separate", async () => {
  const calls = [];
  const read = createAffiliatePhotoIndex(async (_, options) => {
    const { query, variables } = JSON.parse(options.body);
    calls.push(variables);
    assert.match(options.headers.Authorization, /^SHA256 Credential=/);
    return query.includes("listItemFeeds")
      ? Response.json({ data: { listItemFeeds: { feeds: [
        { datafeedId: "1_FULL_20261211", referenceId: "1", date: "20261211" },
        { datafeedId: "1_FULL_20261210", referenceId: "1", date: "20261210" },
      ] } } })
      : Response.json({ data: { getItemFeedData: {
        rows: variables.offset === 500 ? [row("https://shopee.com.br/product/10/1")] : [],
        pageInfo: { hasMore: variables.offset === 0 },
      } } });
  });
  const credentials = { appId: "test", secret: "test-key" };
  assert.deepEqual(await Promise.all([read("connection-a", credentials, "10", "1"), read("connection-a", credentials, "20", "1")]), [[first, second], []]);
  assert.deepEqual(calls.map(call => call.offset), [undefined, 0, 500]);
  await read("connection-b", credentials, "10", "1");
  assert.equal(calls.length, 6);
});

test("Campaign gallery keeps the catalog cover first, accepts authorized feed photos and deduplicates bytes", async () => {
  const id = "00000000-0000-0000-0000-000000000001";
  const photos = [first, second, "https://cf.shopee.com.br/file/duplicate"];
  let lookups = 0;
  const handler = createGalleryHandler({
    authenticate: async token => token === "test" ? "owner" : null,
    findProduct: async () => ({ platform: "shopee", shopId: "10", itemId: "1", title: "Produto", imageUrl: first }),
    affiliatePhotos: async (...args) => { assert.deepEqual(args.slice(0, 2), ["owner", id]); lookups++; return photos; },
    fetcher: async url => new Response(Uint8Array.from([255, 216, 255, url === first ? 1 : 2, ...new Array(20).fill(0)])),
    store: async () => {},
  });
  const request = token => new Request("http://localhost/", { method: "POST", headers: { Authorization: token }, body: JSON.stringify({ purpose: "campaign", productId: id }) });
  assert.equal((await handler(request(""))).status, 401);
  assert.equal(lookups, 0);
  const response = await handler(request("Bearer test"));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.source, "affiliate-feed");
  assert.deepEqual(result.photos.map(photo => photo.primary), [true, false]);
});

test("Feed discovery includes more than four references and accepts numeric reference IDs", async () => {
  const seen = [];
  const read = createAffiliatePhotoIndex(async (_, options) => {
    const { query, variables } = JSON.parse(options.body);
    if (query.includes("listItemFeeds")) return Response.json({ data: { listItemFeeds: { feeds: Array.from({length:5}, (_, i) => ({ datafeedId: (i+1)+"_FULL_20261211", referenceId:i+1, date:"20261211" })) } } });
    seen.push(variables.id);
    return Response.json({ data:{ getItemFeedData:{ rows:variables.id.startsWith("5_")?[row("https://shopee.com.br/product/10/1")]:[],pageInfo:{hasMore:false} } } });
  });
  assert.deepEqual(await read("connection", {appId:"test",secret:"test-key"}, "10","1"), [first,second]);
  assert.equal(seen.length,5);
});

test("Feed query retries without optional limit field when provider rejects it", async () => {
  let retries=0;
  const read=createAffiliatePhotoIndex(async (_,options)=>{
    const {query}=JSON.parse(options.body);
    if(query.includes("listItemFeeds")) return Response.json({data:{listItemFeeds:{feeds:[{datafeedId:"1_FULL_20261211",referenceId:"1",date:"20261211"}]}}});
    if(query.includes("hasMore limit")) {retries++;return Response.json({errors:[{message:"Unknown field limit"}]});}
    return Response.json({data:{getItemFeedData:{rows:[row("https://shopee.com.br/product/10/1")],pageInfo:{hasMore:false}}}});
  });
  assert.deepEqual(await read("connection",{appId:"test",secret:"test-key"},"10","1"),[first,second]);
  assert.equal(retries,1);
});
