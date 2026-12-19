import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canHideFailedProcess} from '../supabase/functions/divulgador-produtos-automatico/_shared/orchestrator.ts';
const edge=readFileSync(new URL('../supabase/functions/divulgador-produtos-automatico/index.ts',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/components/marketplace/AutomaticProductPromotion.tsx',import.meta.url),'utf8');
test('delete requires owner, terminal phase, confirmation and remote success; keeps dedup and batch history',()=>{
 const action=edge.slice(edge.indexOf('if(body.action==="delete_video")'),edge.indexOf('if(body.action==="download"){'));
 assert.match(edge,/eq\("id",body.jobId\)\.eq\("user_id",user.id\)/);
 assert.match(action,/body.confirm!==true/);
 assert.match(action,/!\["completed","failed"\].includes\(job.phase\)/);
 assert.match(action,/job.phase==="completed"&&job.outputId!==job.id/);
 assert.match(action,/row.lease_id&&row.lease_until/);
 assert.match(action,/result.status!=="deleted"\|\|result.outputId!==job.id/);
 assert.match(action,/videoDeletedAt:new Date\(\).toISOString\(\)/);
 assert.match(action,/eq\("phase",job.phase\)\.eq\("version",row.version\)/);
 assert.doesNotMatch(action,/\.delete\(/);
 assert.match(edge,/is\("state->>videoDeletedAt",null\)/);
});
test('UI confirms, resolves review first, and hides only after server confirms deletion',()=>{
 const action=ui.slice(ui.indexOf('async function deleteVideo'),ui.indexOf('async function resolve'));
 assert.match(action,/window.confirm\(prompt\)/);
 assert.ok(action.indexOf('action:"resolve"')<action.indexOf('processOnly?"delete_process":"delete_video"'));
 assert.match(action,/closed.closed!==true/);
 assert.match(action,/result.deleted!==true/);
 assert.ok(action.indexOf('result.deleted!==true')<action.indexOf('setJobs(prev=>prev.filter(item=>item.id!==job.id))'));
 assert.match(ui,/job.videoReady\|\|job.phase==="failed"\|\|job.phase==="needs_review"/);
 assert.match(ui,/Excluir vídeo/);
 assert.match(ui,/Encerrar e excluir/);
});
test('history pages terminal results separately and always returns active and review tasks',()=>{
 assert.match(edge,/\.not\("phase","in","\(completed,failed\)"\)/);
 assert.match(edge,/\.eq\("phase",body.history==="ready"\?"completed":"failed"\)\.range\(offset,offset\+6\)/);
 assert.match(edge,/history.slice\(0,6\)/);
 assert.match(edge,/hasMore=history.length>6/);
 assert.match(edge,/order\("created_at",\{ascending:false\}\)\.order\("id",\{ascending:false\}\)/);
 assert.match(ui,/useState<HistoryFilter>\("active"\)/);
 assert.match(ui,/action:"status",history:filter,page/);
 assert.match(ui,/loadedKey!==historyKey/);
 assert.match(ui,/label:"Prontos"/);
 assert.match(ui,/label:"Não concluídos"/);
});
test('weekly scheduler retains per-day settings, consent and collapsed compact layout',()=>{
 assert.match(ui,/<details className="group/);
 assert.match(ui,/grid-cols-7/);
 assert.match(ui,/if\(!rule\)return null/);
 assert.match(ui,/aria-pressed=\{rules.some/);
 assert.match(ui,/type="time"/);
 assert.match(ui,/type="number"/);
 assert.match(ui,/enabled&&\(!valid\|\|!consent\)/);
});

test('only a terminal failed process without video, recovery or active lease may be hidden',()=>{
 const failed={phase:'failed'};
 assert.equal(canHideFailedProcess(failed,false),true);
 for(const phase of ['selecting','linking','analyzing','starting','ready_to_send','sending','monitoring','downloading','finalizing','completed','needs_review'])assert.equal(canHideFailedProcess({phase},false),false);
 assert.equal(canHideFailedProcess({...failed,outputId:'confirmed-id'},false),false);
 assert.equal(canHideFailedProcess({...failed,recoveryPending:true},false),false);
 assert.equal(canHideFailedProcess(failed,true),false);
 const action=edge.slice(edge.indexOf('if(body.action==="delete_process")'),edge.indexOf('if(body.action==="delete_video")'));
 assert.match(action,/body.confirm!==true/);
 assert.match(action,/canHideFailedProcess\(job,activeLease\(row\)\)/);
 assert.match(action,/eq\("id",row.id\)\.eq\("user_id",user.id\)\.eq\("phase","failed"\)\.eq\("version",row.version\)/);
 assert.match(action,/videoDeletedAt:new Date\(\).toISOString\(\)/);
 assert.doesNotMatch(action,/await flow\(|\.delete\(|cleanupReferences/);
 assert.match(ui,/Excluir processo/);
 assert.match(ui,/busy\|\|\(!job.canDeleteProcess&&\(jobs.some\(active\)/);
 assert.match(ui,/processOnly\?"delete_process":"delete_video"/);
});
