import test from "node:test";
import assert from "node:assert/strict";
import {compileTechnicalPrompt} from "../supabase/functions/story-studio/technical/prompt.ts";
const compileFlowPrompt=(scene,cast)=>compileTechnicalPrompt("google-flow",scene,cast);
import { flowMapping,orderedFlowCast,auditFlowMaterial,flowSourceLines,flowDialogueIssues } from "../supabase/functions/story-studio/google_flow/flow_auditor.ts";
import { flowSpeechBudget } from "../supabase/functions/story-studio/google_flow/flow_regras.ts";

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
test("Flow speech budget reflects clip duration and pauses",()=>{assert.ok(flowSpeechBudget(8,1)>flowSpeechBudget(4,1));assert.ok(flowSpeechBudget(8,2)<flowSpeechBudget(8,1));assert.equal(flowSpeechBudget(undefined,1),flowSpeechBudget(8,1));});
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
 assert.doesNotMatch(prompt,/full-body tracking shot/);
 assert.ok(prompt.includes(scene.action));
 assert.doesNotMatch(prompt,/human skin pores|Orbit/);
 const material=auditFlowMaterial(prompt,scene.characters,cast,[]);
 assert.ok(material.length<=1600);
 assert.equal((material.match(/One cohesive body/g)||[]).length,1);
});
