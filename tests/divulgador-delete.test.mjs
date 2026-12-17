import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const edge=readFileSync(new URL('../supabase/functions/divulgador-produtos-automatico/index.ts',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/components/marketplace/AutomaticProductPromotion.tsx',import.meta.url),'utf8');
test('delete requires ownership, completion, confirmation and remote success; keeps dedup and batch history',()=>{
 const action=edge.slice(edge.indexOf('if(body.action==="delete_video")'),edge.indexOf('if(body.action==="download"){'));
 assert.match(edge,/eq\("id",body.jobId\)\.eq\("user_id",user.id\)/);
 assert.match(action,/body.confirm!==true/);
 assert.match(action,/job.phase!=="completed"\|\|job.outputId!==job.id/);
 assert.match(action,/result.status!=="deleted"\|\|result.outputId!==job.id/);
 assert.match(action,/videoDeletedAt:new Date\(\).toISOString\(\)/);
 assert.doesNotMatch(action,/\.delete\(/);
 assert.match(edge,/is\("state->>videoDeletedAt",null\)/);
});
test('UI asks and removes a card only after server confirms deletion',()=>{
 assert.match(ui,/window.confirm\("Excluir definitivamente/);
 assert.match(ui,/result.deleted!==true/);
 assert.match(ui,/setJobs\(prev=>prev.filter\(item=>item.id!==job.id\)\)/);
 assert.match(ui,/Excluir vídeo/);
});
