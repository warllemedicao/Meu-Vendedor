import test from "node:test";import assert from "node:assert/strict";
import {planYoutubeSlots,auditYoutubeSlots,matchesYoutubeSlot,youtubeSpeechBudget,validYoutubeCount} from "../supabase/functions/story-studio/youtube_create/yt_dinamico.ts";
import {directDynamicYoutube} from "../supabase/functions/story-studio/youtube_create/yt_direcao_dinamica.ts";
const cast=[{name:"Galeto",voice:"pt-BR",role:"pai",visual:"ref"},{name:"Jubileu",voice:"pt-BR",role:"namorado",visual:"ref",profile:{voice:{rhythm:"Lento"}}}];
test("dynamic planning preserves repeated dialogue and prose in order beyond 12 scenes",()=>{
 const source=Array.from({length:14},(_,i)=>"Galeto abre a porta "+i+".\nGaleto: Entre.\nJubileu: Obrigado.").join("\n");
 const slots=planYoutubeSlots(source,cast);assert.equal(slots.length,28);assert.equal(slots.flatMap(s=>s.dialogue).length,28);assert.equal(slots.filter(s=>s.kind==="action").length,14);assert.equal(slots[26].source,"Galeto abre a porta 13.");
 assert.equal(validYoutubeCount(60),true);assert.equal(validYoutubeCount(61),false);
 assert.throws(()=>planYoutubeSlots("Galeto anda.\n".repeat(61),cast),/youtube_scene_budget_exceeded/);
});
test("slow speech is split without deleting words",()=>{
 const text=Array.from({length:35},(_,i)=>"palavra"+i).join(" ");
 const slots=planYoutubeSlots("Jubileu: "+text,cast);
 assert.equal(slots.flatMap(s=>s.dialogue).map(d=>d.text).join(" "),text);
 assert.ok(slots.every(s=>s.dialogue.reduce((n,d)=>n+d.text.split(/\s+/).length,0)<=16));
 assert.equal(youtubeSpeechBudget(cast,["Jubileu"]),16);
});
test("director processes four at a time and never approves absent dialogue or unconfirmed action",async()=>{
 const source=Array.from({length:7},(_,i)=>"Galeto abre a porta "+i+".\nGaleto: Entre.").join("\n");
 const slots=planYoutubeSlots(source,cast);
 const context={title:"Teste",source,totalScenes:slots.length,origin:"test",characters:cast,record:x=>x!==null&&typeof x==="object"&&!Array.isArray(x),json:x=>x,body:{}};
 let saved=[],calls=0;
 while(calls<4){
 const result=await directDynamicYoutube({...context,body:{savedScenes:saved},storyText:async(_role,_instruction,payload)=>{calls++;assert.ok(payload.pending.length<=4);return {scenes:payload.pending.map(s=>({number:s.number,title:"Cena",setting:"Casa",action:s.kind==="action"?s.source:"Galeto fala.",characters:["Galeto"],transition:"Continua.",sourceRepresented:true}))}}});
 if(saved.length)for(let i=0;i<saved.length;i++)if(saved[i])assert.deepEqual(result.scenes[i],saved[i]);
 saved=result.scenes;
 if(result.validated){assert.equal(result.coverage.dialogueCovered,7);assert.equal(result.coverage.actionAssigned,7);break;}
 }
 assert.equal(saved.filter(Boolean).length,14);
 const corrupted=saved.slice();corrupted[1]={...corrupted[1],dialogue:[]};assert.equal(auditYoutubeSlots(slots,corrupted,cast).complete,false);
 assert.equal(matchesYoutubeSlot(corrupted[1],slots[1],cast),false);
});
