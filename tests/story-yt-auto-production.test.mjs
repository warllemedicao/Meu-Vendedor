import test from "node:test";
import assert from "node:assert/strict";
import {runYoutubeAuto,retryableRobotError,assertAutoSequence} from "../src/lib/stories/youtube-auto-production.ts";

test("automatic sequence rejects gaps and unsafe retries",()=>{
  assert.throws(()=>assertAutoSequence([1,3]));
  assert.equal(retryableRobotError("NETWORK_TIMEOUT"),true);
  assert.equal(retryableRobotError("POLICY_BLOCK_TIMEOUT"),false);
  assert.equal(retryableRobotError("QUOTA"),false);
});

test("resuming adopts completed task, skips existing scenes, starts one exact final render",async()=>{
  const saved=[], calls=[], inserted=[];
  const rows={mv_story_clips:[{scene_number:1,id:"first",storage_path:"u/first.mp4"}],mv_story_prompts:[{scene_number:2,prompt:"prompt"}],mv_ytc_imports:[{id:"job-2",status:"completed",video_path:"u/second.mp4"}]};
  const client={from(table){
    let criteria={};
    const q={select(){return q},eq(k,v){criteria[k]=v;return q},
      async maybeSingle(){return {data:(rows[table]||[]).find(r=>Object.entries(criteria).every(([k,v])=>!(k in r)||r[k]===v))||null}},
      async insert(row){inserted.push([table,row]);rows[table].push(row);return {error:null}}};
    return q;
  },functions:{invoke(){throw Error("must reuse completed job")}}};
  const result=await runYoutubeAuto({client,owner:"u",projectId:"p",scenes:[{number:1,prompt:"p",imagePaths:[]},{number:2,prompt:"prompt",imagePaths:[]}],
    checkpoint:{scene:2,jobId:"job-2"},save:async cp=>saved.push(cp),report:()=>{},cancelled:()=>false,
    editor:async (action,project,input)=>{calls.push([action,input.jobId]);return action==="editor_job"?{job:null}:{job:{id:input.jobId,status:"done",drive_id:"final",progress:1}}}});
  assert.equal(inserted.filter(x=>x[0]==="mv_story_clips").length,1);
  assert.equal(inserted[0][1].scene_number,2);
  assert.equal(calls.length,2);
  assert.equal(calls[0][1],calls[1][1]);
  assert.equal(saved[0].renderId,calls[1][1]);
  assert.equal(result.done,true);
  assert.equal(result.driveId,"final");
});
