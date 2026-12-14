import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogOptions, matchesKnownPhotos, verifyCatalogOffers } from '../supabase/functions/marketplace/_shared/catalog-search.ts';
import { createVideoDatabase } from './helpers/video-db.mjs';
import { shopeeOfferPresentation } from '../src/lib/shopee-product-summary.ts';

test('shows V2 range separately and strikes only a corroborated catalog price', () => {
  const p = {price_min:29.99,price_max:55.9,commission_rate:.16,commission_estimate:4.8};
  const range=shopeeOfferPresentation(p,55.9,29.99);
  assert.match(range.current,/29,99/);
  assert.match(range.upper,/55,90/);
  assert.equal(range.previous,undefined);
  assert.equal(range.commissionRate,'16%');
  assert.match(range.commissionEstimate,/4,80/);
  assert.match(shopeeOfferPresentation({...p,price_max:29.99},55.9,29.99).previous,/55,90/);
  assert.equal(shopeeOfferPresentation({...p,price_max:29.99},55.9,27).previous,undefined);
});

test('validates grouped identities with one official GraphQL request and ignores other shops', async () => {
  const base={productName:'Produto teste',productLink:'https://shopee.com.br/product/11/22',sales:4};
  const ids=[{shop_id:'11',item_id:'22'},{shop_id:'11',item_id:'23'}];
  let requests=0;
  const found=await verifyCatalogOffers({appId:'test',secret:'secret'},ids,async (url,init)=>{
    requests++;
    assert.equal(url,'https://open-api.affiliate.shopee.com.br/graphql');
    const {query}=JSON.parse(init.body);
    assert.match(query,/offer0:productOfferV2\(itemId:22,shopId:11/);
    assert.match(query,/offer1:productOfferV2\(itemId:23,shopId:11/);
    return Response.json({data:{offer0:{nodes:[{...base,shopId:'11',itemId:'22'}]},offer1:{nodes:[{...base,shopId:'99',itemId:'23'}]}}});
  });
  assert.equal(requests,1);
  assert.deepEqual(found.map(row=>row.external_id),['11:22']);
  assert.equal(catalogOptions({catalog:true,photos:true,description:true}).filtered,true);
  assert.equal(catalogOptions({photos:true}).filtered,false);
  const priority=catalogOptions({catalog:true,sort:'content'});
  assert.equal(priority.priority,true);
  assert.equal(priority.filtered,false);
});

test('switches between multiple photos by default and exactly one known photo', () => {
  const defaults = catalogOptions({ catalog: true, singlePhoto: false });
  const single = catalogOptions({ catalog: true, singlePhoto: true });
  assert.equal(defaults.filtered, true);
  assert.equal(single.filtered, true);
  assert.deepEqual([0, 1, 2, 9].map(count => matchesKnownPhotos(defaults.photoMode, count)), [false, false, true, true]);
  assert.deepEqual([0, 1, 2, 9].map(count => matchesKnownPhotos(single.photoMode, count)), [false, true, false, false]);
});

test('searches complementary feeds with AND filters, verifies RPC privileges, and respects ownership', async () => {
  const db=await createVideoDatabase({ before: "20261214151400_shopee_external_catalog.sql" });
  const owner='11111111-1111-4111-8111-111111111111';
  const stranger='11111111-1111-4111-8111-111111111112';
  const connection='22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(`insert into auth.users values ('${owner}'),('${stranger}');
    insert into public.mv_connections(id,user_id,platform_id,status) values ('${connection}','${owner}','shopee','connected');
    insert into public.mv_shopee_feed_sync(connection_id) values ('${connection}');
    insert into public.mv_shopee_feed_cursors(connection_id,datafeed_id,reference_id,mode,feed_day) values ('${connection}','feed','r','FULL','2026-12-12');
    insert into public.mv_shopee_feed_items(connection_id,reference_id,shop_id,item_id,datafeed_id,feed_day,content) values
      ('${connection}','r','11','22','feed','2026-12-12','{"categories":[{"id":"100636"},{"id":"100010"}],"title":"Aspirador Gaabor","description":"Aspirador vertical","photos":[{"url":"https://cf.shopee.com.br/file/a"},{"url":"https://cf.shopee.com.br/file/b"}],"attributes":[{"value":"650W"}]}'),
      ('${connection}','r','11','23','feed','2026-12-12','{"categories":[{"id":"100010"}],"description":"Aspirador Gaabor portátil","photos":[{"url":"https://cf.shopee.com.br/file/a"}]}');
    insert into public.mv_products(connection_id,user_id,platform_id,external_id,shop_id,item_id,title,image_url,product_url)
      values ('${connection}','${owner}','shopee','11:22','11','22','Aspirador','https://cf.shopee.com.br/file/a','https://shopee.com.br/product/11/22');`);
    const discover=async (user,photos,tech,offset=0)=>(await db.query("select * from public.mv_shopee_discover($1,$2,'aspirador gaabor',$3,true,$4,'content',$5,1)",[user,connection,photos,tech,offset])).rows;
    assert.deepEqual(await discover(owner,true,true),[{shop_id:'11',item_id:'22'}]);
    assert.deepEqual(await discover(owner,false,false,1),[{shop_id:'11',item_id:'23'}]);
    assert.deepEqual(await discover(stranger,false,false),[]);
    const meta=(await db.query("select * from public.mv_shopee_card_content($1,$2,array['11:22'])",[owner,connection])).rows[0];
    assert.equal(meta.images,2);
    assert.equal(meta.additional,true);
    const named = async (user,single,offset=0) => (await db.query(
      "select * from public.mv_shopee_discover_named_images($1,$2,'aspirador gaabor',$3,false,false,'content',$4,1)",
      [user,connection,single,offset])).rows;
    assert.deepEqual(await named(owner,false),[{shop_id:'11',item_id:'22'}]);
    assert.deepEqual(await named(owner,true),[{shop_id:'11',item_id:'23'}]);
    assert.deepEqual(await named(owner,true,1),[]);
    assert.deepEqual(await named(stranger,true),[]);
    const byCategory = async (user, categories, single = false, after = [null, null], term = "") => (await db.query(
      "select * from public.mv_shopee_discover_category($1,$2,$3,$4,$5,false,false,$6,$7,0,13)",
      [user, connection, term, categories, single, ...after])).rows;
    assert.deepEqual(await byCategory(owner, ["100010"], false, [null, null], "gaabor"), [{ shop_id:"11", item_id:"22" }]);
    assert.deepEqual(await byCategory(owner, ["100010"], true, ["11","22"]), [{ shop_id:"11", item_id:"23" }]);
    assert.deepEqual(await byCategory(owner, ["100636"], true), []);
    assert.deepEqual(await byCategory(owner, ["100631"]), []);
    assert.deepEqual(await byCategory(owner, []), [{ shop_id:"11", item_id:"22" }]);
    assert.deepEqual(await byCategory(owner, [], false, ["11","22"]), []);
    assert.deepEqual(await byCategory(stranger, ["100010"]), []);
    await db.exec("set role authenticated");
    await assert.rejects(byCategory(owner, ["100010"]), /permission denied/);
    await assert.rejects(named(owner,true),/permission denied/);
    await assert.rejects(discover(owner,false,false),/permission denied/);
  } finally { await db.close(); }
});
