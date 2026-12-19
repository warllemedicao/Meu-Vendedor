import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

test("programador recupera uma falha, mantém sequência exclusiva e limita a recuperação", async()=>{
 const db=new PGlite();
 const owner="00000000-0000-0000-0000-000000000001";
 const tick=async()=> (await db.query("select mv_auto_product_schedule_tick($1) as id",[owner])).rows[0].id;
 const rows=async()=> (await db.query("select phase,schedule_sequence from mv_auto_product_jobs order by schedule_sequence")).rows;
 try{
   await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;");
   for(const name of ["20261216105825_divulgador_produtos_automatico.sql","20261216113724_divulgador_produtos_programador.sql","20261219010650_product_schedule_bounded_recovery.sql"]){
      await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
   }
   await db.query("insert into auth.users values($1)",[owner]);
   await db.exec("set role service_role");
   await db.query("insert into mv_auto_product_schedules(user_id,enabled,rules) values($1,true,'[]')",[owner]);
   await db.query("insert into mv_auto_product_batches(user_id,local_date,scheduled_at,target) values($1,current_date,now(),4)",[owner]);
   const first=await tick(); assert.ok(first);
   assert.equal(await tick(),null); // sequential
   await db.query("update mv_auto_product_jobs set phase='failed',external_id='10:20',state=jsonb_build_object('failure','generation_reconciliation_expired') where id=$1",[first]);
   const second=await tick(); assert.ok(second); assert.notEqual(second,first);
   assert.deepEqual((await rows()).map(x=>x.schedule_sequence),[1,2]);
   await db.query("update mv_auto_product_jobs set phase='completed',external_id='10:21' where id=$1",[second]);
   const third=await tick(); assert.ok(third);
   await db.query("update mv_auto_product_jobs set phase='failed',external_id='10:22',state=jsonb_build_object('failure','flow_generation_failed') where id=$1",[third]);
   const fourth=await tick(); assert.ok(fourth);
   await db.query("update mv_auto_product_jobs set phase='failed',external_id='10:23',state=jsonb_build_object('failure','flow_generation_failed') where id=$1",[fourth]);
   assert.equal(await tick(),null); // break the loop after two consecutive failures
   assert.equal((await db.query("select status from mv_auto_product_batches")).rows[0].status,"failed");
   assert.equal((await rows()).length,4);
 }finally{await db.close();}
});
