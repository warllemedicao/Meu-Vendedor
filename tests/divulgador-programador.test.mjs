import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const sql=readFileSync(new URL("../supabase/migrations/20261216113724_divulgador_produtos_programador.sql",import.meta.url),"utf8");
const worker=readFileSync(new URL("../supabase/functions/divulgador-produtos-automatico/index.ts",import.meta.url),"utf8");
const robot=readFileSync(new URL("../produtos_robo_flow/app.py",import.meta.url),"utf8");
test("programação não inicia em duplicidade ou em paralelo",()=>{
 assert.match(sql,/unique\(user_id, local_date\)/);
 assert.match(sql,/for update/);
 assert.match(sql,/phase not in \('completed','failed'\)/);
 assert.match(sql,/done_count >= batch.target/);
 assert.match(sql,/on conflict do nothing returning id/);
 assert.match(sql,/planned >= cfg.updated_at/);
});
test("programação usa cron e consentimento, e pausa sem cancelar o vídeo ativo",()=>{
 assert.match(worker,/void launchWorker\(true\)/);
 assert.match(worker,/body.consent!==true/);
 assert.match(sql,/status='cancelled' where user_id=p_user_id and status='active'/);
 assert.match(sql,/revoke execute on function public.mv_auto_product_schedule_tick/);
});
test("10 segundos são confirmados antes de sair das configurações",()=>{
 const from=robot.indexOf("# Select the ten-second control");
 const to=robot.indexOf("# 4. Back to Agent settings",from);
 assert.ok(from>=0&&to>from);
 assert.match(robot.slice(from,to),/flow_settings_duration_unverified/);
 assert.match(robot.slice(from,to),/settings_video_duration_10s_verified/);
});
