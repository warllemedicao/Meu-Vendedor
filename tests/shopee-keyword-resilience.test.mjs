import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { schema } from "../supabase/functions/_shared/shopee-storage/schema.ts";
import { discoverCatalog } from "../supabase/functions/_shared/shopee-storage/reader.ts";
import { catalogOptions, verifyCatalogOffers } from "../supabase/functions/marketplace/_shared/catalog-search.ts";
import { fetchDiscoveryPage, discoveryOptions } from "../supabase/functions/marketplace/_shared/ranked-browse.ts";

const credentials = { appId: "test", secret: "test" };
const offer = (id, title = "Kit 1/2/4 Espanta Mosca Mini Ventilador Repelente Mosquito Mesa") => ({
  itemId: id, shopId: "21", productName: title, productLink: "https://shopee.com.br/product/21/" + id,
});
const systemError = () => Response.json({ errors: [{ extensions: { code: 10000 } }] });

test("short keywords use the FTS index first, with ownership, category and cursor preserved", async () => {
  const db = new DatabaseSync(":memory:");
  const originalFetch = globalThis.fetch;
  const originalDeno = globalThis.Deno;
  const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const plans = [];
  try {
    for (const sql of schema) db.exec(sql);
    const generation = db.prepare("INSERT INTO catalog_generations VALUES(?,?,?,?)");
    generation.run(owner, "1", "g", "2026-12-16");
    generation.run(owner, "2", "g", "2026-12-16");
    generation.run(other, "1", "g", "2026-12-16");
    const insert = db.prepare("INSERT INTO catalog_memberships(connection_id,reference_id,generation,shop_id,item_id,feed_day,content) VALUES(?,?,?,?,?,?,?)");
    const add = (connection, id, title, category = "100636", reference = "1", photos = 2) => insert.run(connection, reference, "g", "21", id, "2026-12-16", JSON.stringify({ title, photos: Array(photos).fill({ url: "https://example.com/photo" }), categories: [{id:category}] }));
    for (let i=1000; i<3000; i++) add(owner, String(i), "Produto não relacionado");
    add(owner,"9000",offer("9000").productName);
    add(owner,"9000",offer("9000").productName,"100636","2");
    add(owner,"9001","Ventilador para espantar moscas na mesa");
    add(owner,"9002","Espanta mosca elétrico","100010");
    add(owner,"9003","Espanta mosca portátil","100636","1",1);
    add(other,"9004","Espanta Mosca");
    globalThis.Deno = { env: { get: key => key.endsWith("URL") ? "libsql://example.com" : "fixture" } };
    globalThis.fetch = async (_url, init) => {
      const request = JSON.parse(init.body).requests[0];
      if (request.type === "batch") return Response.json({ results: [{type:"ok",response:{ result: {
        step_results: request.batch.steps.map((_,i)=>i===request.batch.steps.length-1?null:{}),
        step_errors: request.batch.steps.map(()=>null),
      }}}] });
      const {sql,args=[]} = request.stmt;
      const values = args.map(arg => arg.type==="integer" ? Number(arg.value) : arg.value);
      if (sql.includes("catalog_search MATCH")) plans.push(db.prepare("EXPLAIN QUERY PLAN "+sql).all(...values).map(row=>row.detail));
      const rows = db.prepare(sql).all(...values);
      const cols = rows.length ? Object.keys(rows[0]).map(name=>({name})) : [];
      return Response.json({results:[{type:"ok",response:{result:{cols,rows:rows.map(row=>Object.values(row).map(value=>({type:typeof value==="number"?"integer":"text",value:String(value)}))),rows_read: rows.length}}}]});
    };
    const opts = {term:"espanta mosca",categories:[],photoMode:"multiple",description:false,technical:false,offset:0,limit:10};
    assert.deepEqual((await discoverCatalog(owner,opts)).map(row=>row.item_id),["9000","9001","9002"]);
    assert.deepEqual((await discoverCatalog(owner,{...opts,categories:[100636],after:"21:9000"})).map(row=>row.item_id),["9001"]);
    assert.deepEqual((await discoverCatalog(owner,{...opts,photoMode:"single"})).map(row=>row.item_id),["9003"]);
    assert.deepEqual((await discoverCatalog(owner,{...opts,term:"ventilador repelente"})).map(row=>row.item_id),["9000"]);
    for (const plan of plans) {
      assert.match(plan[0], /SCAN catalog_search VIRTUAL TABLE.*M2/);
      assert.ok(plan.some(step=>/SEARCH m USING INTEGER PRIMARY KEY/.test(step)), plan.join("\n"));
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDeno === undefined) delete globalThis.Deno; else globalThis.Deno = originalDeno;
    db.close();
  }
});

test("a failed grouped confirmation keeps valid individual offers and flags incomplete ones", async () => {
  const ids = ["22","23","24"].map(item_id=>({shop_id:"21",item_id}));
  let partial = 0;
  const calls = [];
  const result = await verifyCatalogOffers(credentials, ids, async (_url, init)=>{
    const {query}=JSON.parse(init.body);
    calls.push(query);
    if (query.includes("CatalogCandidates")) return systemError();
    const id=query.match(/itemId:(\d+)/)[1];
    return id === "23" ? systemError() : Response.json({data:{productOfferV2:{nodes:[offer(id)]}}});
  },()=>partial++);
  assert.deepEqual(result.map(row=>row.item_id),["22","24"]);
  assert.equal(calls.length,4);
  assert.equal(partial,1);
});

test("a missing alias never discards a successful grouped confirmation", async () => {
  const ids = ["22","23"].map(item_id=>({shop_id:"21",item_id}));
  const result = await verifyCatalogOffers(credentials,ids,async (_url,init)=>{
    const {query}=JSON.parse(init.body);
    if (query.includes("CatalogCandidates")) return Response.json({data:{offer0:{nodes:[offer("22")]}}});
    assert.match(query,/itemId:23/);
    return systemError();
  });
  assert.deepEqual(result.map(row=>row.item_id),["22"]);
});

test("relevance search retries the same partial keyword with a supported sort", async () => {
  const calls=[];
  const results=await fetchDiscoveryPage(credentials,{page:1,keyword:"espanta mosca",sort:"sales"},discoveryOptions({category:"todos",sort:"recommended"},1),async (_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    return calls.length===1 ? systemError() : Response.json({data:{productOfferV2:{nodes:[offer("22")],pageInfo:{hasNextPage:false}}}});
  });
  assert.equal(calls[0].variables.sortType,undefined);
  assert.equal(calls[1].variables.sortType,2);
  assert.ok(calls.every(call=>call.variables.keyword==="espanta mosca"));
  assert.equal(results.products[0].item_id,"22");
});

test("named searches use a stable ten-offer provider page without restricting the Shopee list", async () => {
  const seen=[];
  for (const page of [1,2,3]) {
    const result=await fetchDiscoveryPage(credentials,{page,keyword:"espanta mosca",sort:"sales"},discoveryOptions({category:"todos",sort:"recommended"},page),async (_url,init)=>{
      const {query,variables}=JSON.parse(init.body);
      seen.push([query,variables]);
      assert.doesNotMatch(query,/listType|matchId/);
      return query.includes("limit:20") ? systemError() : Response.json({data:{productOfferV2:{nodes:[offer(String(page))],pageInfo:{hasNextPage:page<3}}}});
    });
    assert.equal(result.products.length,1);
    assert.equal(result.hasNextPage,page<3);
    assert.equal(result.searchFallback,false);
  }
  for (const [i,[query,variables]] of seen.entries()) {
    assert.match(query,new RegExp(`keyword:\\$keyword,page:${i+1},limit:10`));
    assert.deepEqual(variables,{keyword:"espanta mosca"});
  }
});

test("cleared photo filters do not hide official search hits without complementary photos", () => {
  assert.equal(catalogOptions({catalog:true,keyword:"espanta mosca",singlePhoto:false}).photoMode,null);
  assert.equal(catalogOptions({catalog:true,keyword:"espanta mosca",singlePhoto:true}).photoMode,"single");
  assert.equal(catalogOptions({catalog:true,keyword:"espanta mosca",singlePhoto:false,photos:true}).photoMode,"multiple");
  assert.equal(catalogOptions({catalog:true,keyword:"",singlePhoto:false}).photoMode,"multiple");
});

test("failed second logical page uses aligned five-item provider pages with the same keyword", async () => {
  const pages=[];
  const result=await fetchDiscoveryPage(credentials,{page:2,keyword:"espanta mosca",sort:"sales"},discoveryOptions({category:"todos",sort:"recommended"},2),async (_url,init)=>{
    const {query,variables}=JSON.parse(init.body);
    assert.equal(variables.keyword,"espanta mosca");
    const page=Number(query.match(/page:(\d+)/)[1]);
    const limit=Number(query.match(/limit:(\d+)/)[1]);
    pages.push([page,limit]);
    return limit===10 ? systemError() : Response.json({data:{productOfferV2:{nodes:[offer(String(page))],pageInfo:{hasNextPage:true}}}});
  });
  assert.deepEqual(pages,[[2,10],[2,10],[3,5],[4,5]]);
  assert.deepEqual(result.products.map(p=>p.item_id),["3","4"]);
  assert.equal(result.hasNextPage,true);
});
test("half-page failure preserves the confirmed products rather than rejecting the entire page", async () => {
  const result=await fetchDiscoveryPage(credentials,{page:2,keyword:"espanta mosca",sort:"sales"},discoveryOptions({category:"todos",sort:"recommended"},2),async (_url,init)=>{
    const {query}=JSON.parse(init.body);
    return query.includes("page:3,limit:5") ? Response.json({data:{productOfferV2:{nodes:[offer("3")],pageInfo:{hasNextPage:true}}}}) : systemError();
  });
  assert.equal(result.products[0].item_id,"3");
  assert.equal(result.searchFallback,true);
});
