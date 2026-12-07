import test from "node:test";
import assert from "node:assert/strict";
import { compileFlowPrompt, directFlowPrompts } from "../supabase/functions/story-studio/google_flow/flow_prompt.ts";
import { flowMapping,orderedFlowCast,auditFlowMaterial,flowSourceLines,flowDialogueIssues } from "../supabase/functions/story-studio/google_flow/flow_auditor.ts";
import { flowSpeechBudget } from "../supabase/functions/story-studio/google_flow/flow_regras.ts";
import { directStory,storyInstructions,storyClipSeconds } from "../supabase/functions/story-studio/shared/roteador.ts";

test("Flow locks attachment order even when the library order is reversed",()=>{
  const roster=[{name:"Galeto",referenceImagePath:"g",visual:"generic human"},{name:"Charlote",referenceImagePath:"c"}];
  const scene={characters:["Charlote","Galeto"],setting:"Fazenda",action:"Charlote olha para Galeto.",dialogue:[]};
  const refs=orderedFlowCast(scene.characters,roster,true);
  assert.deepEqual(refs.map(ch=>ch.referenceImagePath),["c","g"]);
  const prompt=compileFlowPrompt(scene,roster);
  const material=flowMapping(refs.map(ch=>ch.name))+"\n"+prompt;
  assert.match(material,/^Imagem 1 anexada = Charlote; Imagem 2 anexada = Galeto/);
  assert.doesNotMatch(prompt,/generic human|Imagem 1|@/);
  assert.ok(material.length<=1600);
  assert.throws(()=>orderedFlowCast(scene.characters,[roster[0],{...roster[1],referenceImagePath:"g"}],true));
  assert.throws(()=>orderedFlowCast(scene.characters,[roster[0],{name:"Charlote"}],true));
  assert.throws(()=>compileFlowPrompt({...scene,action:"a".repeat(1600)},roster));
});
test("Flow plans speech using clip time and pauses, keeping legacy routing",()=>{
  assert.ok(flowSpeechBudget(8,1)>flowSpeechBudget(4,1));
  assert.ok(flowSpeechBudget(8,2)<flowSpeechBudget(8,1));
  assert.equal(flowSpeechBudget(undefined,1),flowSpeechBudget(8,1));
  assert.equal(storyInstructions(undefined,6),storyInstructions("dreamina",6));
  assert.equal(storyInstructions("google-flow",6,10),storyInstructions("dreamina",6));
  assert.equal(storyInstructions("youtube-create",6),storyInstructions("dreamina",6));
  assert.notEqual(storyInstructions("google-flow",6,4),storyInstructions("google-flow",6,10));
  assert.match(storyInstructions("google-flow",6,4),/24 segundos/);
  assert.match(storyInstructions("google-flow",6),/48 segundos/);
  assert.match(storyInstructions("youtube-create",6),/60 segundos/);
  assert.equal(storyClipSeconds("google-flow",99),8);
  assert.equal(storyClipSeconds("dreamina",4),10);
});
test("one literary authority preserves narrative quality and dialogue format for all platforms",()=>{
  const instruction=storyInstructions("youtube-create",8);
  for(const rule of [/causa e consequência/,/nomes EXATOS/,/Nome: fala/,/até três personagens/,/desfecho/,/trocadilhos/,/Não escreva prompts/,/144 palavras/]) assert.match(instruction,rule);
  assert.equal(instruction,storyInstructions("google-flow",8,10));
  assert.equal(instruction,storyInstructions("dreamina",8));
});
test("Flow adapts a silent scene once with structured direction", async()=>{
  const scene={title:"A espera",setting:"Pátio",action:"Galeto espera.",characters:["Galeto"],dialogue:[],transition:"Anoitece.",flowDirection:{initial:"Em pé",camera:"Plano geral",light:"Sol baixo",audio:"Vento",final:"Imóvel"}};
  const context={body:{productionPlatform:"google-flow"},title:"A espera",source:"Galeto espera.",totalScenes:6,origin:"test",characters:[{name:"Galeto"}],names:new Set(["galeto"]),record:x=>x!==null&&typeof x==="object",json:x=>x,clean:x=>x||"",normalizeScene:(x,i)=>({...x,number:i+1,durationSeconds:10})};
  let calls=0;
  const result=await directStory({...context,storyText:async()=>{calls++;return {scenes:Array(6).fill(scene)}}});
  assert.equal(calls,1); assert.ok(result.validated); assert.deepEqual(result.scenes[0].flowDirection,scene.flowDirection);
  const savedScenes=result.scenes.slice(); savedScenes[3]=null;
  const resumed=await directStory({...context,body:{...context.body,savedScenes},storyText:async()=>({corrections:[{...scene,number:4}]})});
  assert.deepEqual(resumed.scenes,result.scenes);
});

 test("approved Flow direction compiles without another AI call; missing direction alone is requested",async()=>{
 const cast=[{name:"Galeto",referenceImagePath:"g"},{name:"Charlote",referenceImagePath:"c"}];
 const direction={initial:"Galeto à esquerda",camera:"Plano médio fixo",light:"Sol suave",audio:"Vento",final:"Galeto permanece à esquerda"};
 const scene={setting:"Fazenda",action:"Galeto olha para Charlote.",characters:["Galeto","Charlote"],dialogue:[{speaker:"Galeto",text:"Vamos conversar amanhã."}],flowDirection:direction};
 let calls=0;
 const writer=async(role,instruction,payload)=>{calls++;assert.equal(payload.scenes.length,1);return {directions:[{...direction,camera:"Plano geral"}]}};
 const [approved]=await directFlowPrompts([scene],cast,writer);
 assert.equal(calls,0);assert.equal(approved,compileFlowPrompt(scene,cast));
 const outputs=await directFlowPrompts([scene,{...scene,flowDirection:undefined}],cast,writer);
 assert.equal(calls,1);assert.equal(outputs[0],approved);assert.match(outputs[1],/Plano geral|Stable medium group shot/);assert.match(outputs[0],/Vamos conversar amanhã\./);
 });

test("Flow rejects missing speech, duplicate image mapping and incorrect reference paths before submission",()=>{
 const cast=[{name:"Galeto",referenceImagePath:"g"},{name:"Charlote",referenceImagePath:"c"}];
 const names=["Charlote","Galeto"], dialogue=[{speaker:"Charlote",text:"Vamos conversar."}];
 const scene={setting:"Pátio",action:"Charlote olha para Galeto.",characters:names,dialogue};
 const prompt=compileFlowPrompt(scene,cast);
 assert.equal(auditFlowMaterial(prompt,names,cast,dialogue),flowMapping(names)+"\n"+prompt);
 assert.throws(()=>auditFlowMaterial(prompt.replace("Vamos conversar.",""),names,cast,dialogue));
 assert.throws(()=>auditFlowMaterial(flowMapping(names)+"\n"+prompt,names,cast,dialogue));
 assert.throws(()=>auditFlowMaterial(prompt,names,[cast[0],{name:"Charlote"}],dialogue));
});

test("Flow audits explicit source dialogue without guessing prose",()=>{
 const source=flowSourceLines('Galeto: Vamos conversar amanhã.\nCharlote: Está bem.\nUma descrição.',["Galeto","Charlote"]);
 assert.equal(source.length,2);
 assert.deepEqual(flowDialogueIssues([{speaker:"Galeto",text:"Vamos conversar amanhã."}],source),[]);
 assert.equal(flowDialogueIssues([{speaker:"Charlote",text:"Vamos conversar amanhã."}],source).length,1);
 assert.deepEqual(flowDialogueIssues([{speaker:"Galeto",text:"Olá."}],[]),[]);
});

test("Flow preserves cohesive anatomy and temporal order without imposing photorealistic human skin",()=>{
 const cast=[{name:"Galeto",referenceImagePath:"g",visual:"human skin pores"},{name:"Charlote",referenceImagePath:"c"}];
 const scene={setting:"Fazenda",action:"Galeto caminha até Charlote.",characters:["Galeto","Charlote"],dialogue:[],flowDirection:{initial:"Galeto perto da cerca",camera:"Orbit",light:"Sol",audio:"Vento",final:"Galeto ao lado de Charlote"}};
 const prompt=compileFlowPrompt(scene,cast);
 assert.match(prompt,/cohesive body.*connected head, torso, limbs and joints/);
 assert.match(prompt,/full-body tracking shot/);
 assert.ok(prompt.indexOf("First:")<prompt.indexOf("Then")&&prompt.indexOf("Then")<prompt.indexOf("Finally:"));
 assert.doesNotMatch(prompt,/human skin pores|Orbit/);
 const material=auditFlowMaterial(prompt,scene.characters,cast,[]);
 assert.ok(material.length<=1600);
 assert.equal((material.match(/One cohesive body/g)||[]).length,1);
});
