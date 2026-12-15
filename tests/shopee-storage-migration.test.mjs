import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateCatalogDetails, rollbackCatalogDetails } from "../supabase/functions/_shared/shopee-storage/migration.ts";
import { cardContents, details } from "../supabase/functions/_shared/shopee-storage/reader.ts";
import { schema } from "../supabase/functions/_shared/shopee-storage/schema.ts";

test("isolated legacy SQLite and R2 migration verifies bytes, resumes, merges origins and restores details", async () => {
  const directory=mkdtempSync(join(tmpdir(),"shopee-migration-"));
  const db=new DatabaseSync(join(directory,"catalog.sqlite"));
  const priorFetch=globalThis.fetch;
  const priorDeno=globalThis.Deno;
  const objects=new Map();
  let corrupt=true;
  const connection="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const size=()=>db.prepare("SELECT page_count*page_size AS bytes FROM pragma_page_count(),pragma_page_size()").get().bytes;
  const configuration={
    SHOPEE_TURSO_DATABASE_URL:"libsql://catalog.example.test",SHOPEE_TURSO_AUTH_TOKEN:"fixture",
    SHOPEE_R2_ACCOUNT_ID:"account",SHOPEE_R2_ENDPOINT:"https://account.r2.cloudflarestorage.com",
    SHOPEE_R2_BUCKET_NAME:"catalog",SHOPEE_R2_ACCESS_KEY_ID:"fixture",SHOPEE_R2_SECRET_ACCESS_KEY:"fixture",
  };
  const wire=value=>value===null?{type:"null"}:typeof value==="number"?{type:Number.isInteger(value)?"integer":"float",value:String(value)}:{type:"text",value};
  function statement({sql,args}) {
    const compiled=db.prepare(sql);
    const values=args.map(arg=>arg.type==="null"?null:["integer","float"].includes(arg.type)?Number(arg.value):arg.value);
    if (!compiled.columns().length) return { affected_row_count:Number(compiled.run(...values).changes),rows:[],cols:[] };
    const rows=compiled.all(...values);
    const cols=compiled.columns().map(({name})=>({name}));
    return {rows:rows.map(row=>cols.map(({name})=>wire(row[name]))),cols,affected_row_count:0};
  }
  globalThis.Deno={env:{get:key=>configuration[key]}};
  globalThis.fetch=async (url,init)=>{
    if(new URL(url).hostname.endsWith("r2.cloudflarestorage.com")){
      const key=new URL(url).pathname;
      if(init.method==="PUT"){objects.set(key,init.body);return new Response(null);}
      return new Response(corrupt?new Uint8Array([1]):objects.get(key));
    }
    const [request]=JSON.parse(init.body).requests;
    if(request.type==="execute"){
      return Response.json({results:[{type:"ok",response:{result:statement(request.stmt)}}]});
    }
    const step_results=[],step_errors=[];
    function allowed(condition){
      if(!condition)return true;
      if(condition.type==="ok")return Boolean(step_results[condition.step]);
      if(condition.type==="not")return !allowed(condition.cond);
      return condition.conds.every(allowed);
    }
    for(const step of request.batch.steps){
      try {step_results.push(allowed(step.condition)?statement(step.stmt):null);step_errors.push(null);}
      catch {step_results.push(null);step_errors.push({code:"SQL_ERROR"});}
    }
    return Response.json({results:[{type:"ok",response:{result:{step_results,step_errors}}}]});
  };
  try{
    for(const sql of schema)db.exec(sql);
    for(const ref of ["1","2"]){
      db.prepare("INSERT INTO catalog_generations VALUES(?,?,?,?)").run(connection,ref,"full"+ref,"2026-12-13");
      for(let id=1;id<=20;id++){
        const content=ref==="1"?{description:"Descrição ".repeat(3200),photos:[{url:"a"}]}:{attributes:[{id:"1",value:"Aço"}],models:[{id:"2",name:"Azul"}],photos:[{url:"b"}]};
        db.prepare("INSERT INTO catalog_memberships(connection_id,reference_id,generation,shop_id,item_id,feed_day,content) VALUES(?,?,?,?,?,?,?)")
          .run(connection,ref,"full"+ref,"21",String(id),"2026-12-13",JSON.stringify(content));
      }
    }
    const before=size();
    await assert.rejects(migrateCatalogDetails(12),/catalog_r2_integrity_failed/);
    assert.equal(db.prepare("SELECT count(*) AS n FROM catalog_detail_objects").get().n,0);
    corrupt=false;
    assert.equal((await migrateCatalogDetails(12)).migrated,12);
    assert.equal((await migrateCatalogDetails(200)).migrated,28);
    assert.equal((await migrateCatalogDetails(200)).migrated,0);
    const [card]=await cardContents(connection,["21:1"]);
    assert.equal(card.images,2);assert.equal(card.description,true);assert.equal(card.technical,true);
    const item=await details(connection,"21","1");
    assert.equal(item.details.description,"Descrição ".repeat(3200));
    assert.deepEqual(item.details.variations,["Azul"]);
    assert.deepEqual(item.details.specifications,["Aço"]);
    db.prepare("UPDATE catalog_memberships SET content=json_patch(content,?) WHERE reference_id='2' AND item_id='1'")
      .run(JSON.stringify({attributes:[{id:"1",value:"Alumínio"}]}));
    const month=new Date().toISOString().slice(0,7);
    db.prepare("UPDATE catalog_usage SET r2_class_b=8000000 WHERE month=?").run(month);
    const priorObjectReads=globalThis.fetch;
    let blockedReads=0;
    globalThis.fetch=async (url,init)=>{
      if(new URL(url).hostname.endsWith("r2.cloudflarestorage.com"))blockedReads++;
      return priorObjectReads(url,init);
    };
    try{
      await assert.rejects(details(connection,"21","1"),/catalog_turso_transaction_failed/);
      assert.equal(blockedReads,0);
    }finally{
      globalThis.fetch=priorObjectReads;
      db.prepare("UPDATE catalog_usage SET r2_class_b=0 WHERE month=?").run(month);
    }
    const updated=await details(connection,"21","1");
    assert.deepEqual(updated.details.specifications,["Alumínio"]);
    assert.deepEqual(updated.details.variations,["Azul"]);
    assert.equal(updated.details.description,item.details.description);
    assert.equal((await migrateCatalogDetails(200)).migrated,1);
    assert.equal((await migrateCatalogDetails(200)).migrated,0);
    const compacted=JSON.parse(db.prepare("SELECT content FROM catalog_memberships WHERE reference_id='2' AND item_id='1'").get().content);
    assert.equal(compacted.attributes,undefined);
    const afterDelta=await details(connection,"21","1");
    assert.deepEqual(afterDelta.details.specifications,["Alumínio"]);
    assert.deepEqual(afterDelta.details.variations,["Azul"]);
    assert.equal(afterDelta.details.description,item.details.description);
    db.exec("VACUUM");
    assert.ok(size()<before);
    assert.equal((await rollbackCatalogDetails(200)).restored,40);
    assert.equal((await rollbackCatalogDetails(200)).restored,0);
    assert.equal(JSON.parse(db.prepare("SELECT content FROM catalog_memberships WHERE reference_id='1' LIMIT 1").get().content).description,"Descrição ".repeat(3200));
  }finally{
    db.close();rmSync(directory,{recursive:true,force:true});
    globalThis.fetch=priorFetch;
    if(priorDeno===undefined)delete globalThis.Deno;else globalThis.Deno=priorDeno;
  }
});
