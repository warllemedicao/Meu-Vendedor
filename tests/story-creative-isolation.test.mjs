import test from "node:test";
import assert from "node:assert/strict";
import {buildWriterRequest,writeEpisode} from "../supabase/functions/story-studio/creative/escritor.ts";
import {loadBranchMemory,projectReader} from "../supabase/functions/story-studio/creative/continuacao.ts";
import {extractEpisodeFacts} from "../supabase/functions/story-studio/creative/fatos.ts";
const ids=Array.from({length:6},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const rows=ids.map((id,i)=>({id,status:"approved",narrative_plan:{literaryStory:"Episódio "+i,parentEpisodeId:i?ids[i-1]:null,episodeFacts:["Jubileu acontecimento "+i]}}));
const read=async id=>rows.find(r=>r.id===id)??null;
test("memory includes latest three episodes and only relevant older facts",async()=>{
 const memory=await loadBranchMemory(ids[4],read,"Jubileu retorna",[{name:"Jubileu"}]);
 assert.deepEqual(memory.recent.map(e=>e.id),ids.slice(2,5));
 assert.deepEqual(new Set(memory.facts.map(f=>f.episodeId)),new Set(ids.slice(0,2)));
});
test("alternative branch excludes siblings and future episodes",async()=>{
 const memory=await loadBranchMemory(ids[1],read,"Jubileu",[{name:"Jubileu"}]);
 assert.deepEqual(memory.recent.map(e=>e.id),ids.slice(0,2));
});
test("memory rejects missing or unapproved parents and circular chains",async()=>{
 await assert.rejects(loadBranchMemory(ids[0],async()=>null,"",[]),/missing_or_unapproved/);
 await assert.rejects(loadBranchMemory(ids[0],async()=>({...rows[0],status:"draft"}),"",[]),/missing_or_unapproved/);
 await assert.rejects(loadBranchMemory(ids[0],async()=>({...rows[0],narrative_plan:{...rows[0].narrative_plan,parentEpisodeId:ids[0]}}),"",[]),/invalid_chain/);
});
const input={title:"Bilhete",context:"Charlote encontra o bilhete",durationSeconds:40,characters:[{name:"Charlote",role:"Namorada de Jubileu",notes:"Filha de Galeto"}]};
test("writer builds a fresh text-only request without platform data",()=>{
 const body=buildWriterRequest({...input,productionPlatform:"youtube-create",camera:"cinematic",maxCharacters:900});
 assert.equal(body.model,"qwen/qwen3.8-27b");
 assert.equal(body.reasoning_effort,"none");
 assert.equal(body.messages.length,2);
 assert.match(body.messages[0].content,/40 segundos/);
 const payload=JSON.parse(body.messages[1].content);
 assert.deepEqual(Object.keys(payload).sort(),["contexto","personagens","titulo"]);
 assert.equal(payload.personagens[0].observacoes,"Filha de Galeto");
 assert.equal(body.response_format,undefined);
});
test("writer continuation receives memory without platform constraints",()=>{
 const body=buildWriterRequest({...input,memory:{recent:rows.map(r=>({id:r.id,story:r.narrative_plan.literaryStory})),facts:[{episodeId:ids[0],text:"O casal se separou."}]}});
 const payload=JSON.parse(body.messages[1].content);
 assert.deepEqual(payload.memoria.episodios,["Episódio 3","Episódio 4","Episódio 5"]);
 assert.deepEqual(payload.memoria.fatos,["O casal se separou."]);
});
test("writer rejects empty and truncated output and reports quota",async()=>{
 const mock=(body,status=200)=>async()=>Response.json(body,{status});
 await assert.rejects(writeEpisode(input,"test",mock({},429)),/rate_limit/);
 await assert.rejects(writeEpisode(input,"test",mock({choices:[{finish_reason:"length",message:{content:"Texto"}}]})),/invalid_response/);
 assert.equal(await writeEpisode(input,"test",mock({choices:[{finish_reason:"stop",message:{content:"História completa."}}]})),"História completa.");
});
test("fact extraction is separate, validates response and preserves only facts",async()=>{
 let req;
 const mock=async(url,options)=>{req=JSON.parse(options.body);return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({facts:["Charlote terminou o namoro."]})}}]})};
 assert.deepEqual(await extractEpisodeFacts("Charlote terminou o namoro.","test",mock),["Charlote terminou o namoro."]);
 assert.equal(req.model,"openai/gpt-oss-120b");
 assert.equal(req.messages.length,2);
 await assert.rejects(extractEpisodeFacts("Texto","test",async()=>Response.json({choices:[{finish_reason:"stop",message:{content:'{"facts":[1]}'}}]})),/invalid_response/);
});
test("project reader uses caller authorization rather than service role",async()=>{
 let seen;
 const reader=projectReader("https://example.supabase.co","anon","Bearer caller",async(url,init)=>{seen={url:String(url),headers:init.headers};return Response.json([rows[0]])});
 assert.equal((await reader(ids[0])).id,ids[0]);
 assert.equal(seen.headers.Authorization,"Bearer caller");
 assert.equal(seen.headers.apikey,"anon");
 assert.match(seen.url,/mv_story_projects/);
});
