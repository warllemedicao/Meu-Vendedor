import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
test("fila persistente impede duplicidade, exige lease e protege os dados",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;");
  await db.exec(await readFile(new URL("../supabase/migrations/20261216105825_divulgador_produtos_automatico.sql",import.meta.url),"utf8"));
  const owner="00000000-0000-0000-0000-000000000001",lease="00000000-0000-0000-0000-000000000002";
  const req="00000000-0000-0000-0000-000000000003",req2="00000000-0000-0000-0000-000000000004";
  await db.query("insert into auth.users values($1)",[owner]);
  await db.exec("set role service_role");
  await db.query("insert into mv_auto_product_jobs(user_id,request_id) values($1,$2)",[owner,req]);
  await assert.rejects(db.query("insert into mv_auto_product_jobs(user_id,request_id) values($1,$2)",[owner,req2]),/duplicate key/);
  const claimed=(await db.query("select * from mv_auto_product_claim($1)",[lease])).rows;
  assert.equal(claimed.length,1);assert.equal(claimed[0].lease_id,lease);
  assert.equal((await db.query("select * from mv_auto_product_claim($1)",[lease])).rows.length,0);
  await db.query("update mv_auto_product_jobs set phase='completed',external_id='1:2',lease_id=null,lease_until=null where id=$1",[claimed[0].id]);
  await db.query("insert into mv_auto_product_jobs(user_id,request_id) values($1,$2)",[owner,req2]);
  await assert.rejects(db.query("update mv_auto_product_jobs set external_id='1:2' where request_id=$1",[req2]),/duplicate key/);
  await db.exec("reset role; set role authenticated");
  await assert.rejects(db.query("select * from mv_auto_product_jobs"),/permission denied/);
  await assert.rejects(db.query("select * from mv_auto_product_claim($1)",[lease]),/permission denied/);
 }finally{await db.close();}
});
