import test from "node:test";
import assert from "node:assert/strict";
import { buildGeneratorPrompts } from "../src/lib/campaign-generator-prompts.ts";
const brief={title:"Caneca",details:"",scene:"cozinha",speech:"Confira esta caneca no link!",durationSeconds:8,presentation:"voiceover",masterPrompt:"Fala antiga que não deve ser usada.",reviewedDirection:{full:"Close na alça, câmera acompanha a mão ao colocar a caneca na mesa.",compact:"Close na alça e mão coloca a caneca na mesa.",originalSpeech:"Conheça a caneca!"}};
test("reviewed prompts preserve commercial direction and only approved speech",()=>{
 for(const generator of ["youtube-create","google-flow","dreamina"]){
  const [prompt]=buildGeneratorPrompts(generator,brief);
  assert.ok(prompt.includes("Close na alça"));
  assert.equal(prompt.split(brief.speech).length,2);
  assert.ok(!prompt.includes(brief.reviewedDirection.originalSpeech));
  assert.ok(!prompt.includes(brief.masterPrompt));
  assert.match(prompt,/sem personagem falando/);
  assert.ok(prompt.length <= ({ "youtube-create":900,"google-flow":12000,dreamina:4000 })[generator]);
 }
});
test("reviewed presenter preserves selected identity and voice",()=>{
 const [prompt]=buildGeneratorPrompts("youtube-create",{...brief,presentation:"presenter",presenterName:"Ana",presenterIdentity:"blazer azul",presenterVoice:"natural"});
 assert.match(prompt,/Ana/);assert.match(prompt,/blazer azul/);assert.match(prompt,/natural/);
});
test("rejects direction containing old dialogue or exceeding limits",()=>{
 assert.throws(()=>buildGeneratorPrompts("google-flow",{...brief,reviewedDirection:{...brief.reviewedDirection,full:"Mostrar produto. Conheça a caneca!"}}),/direção visual/);
 assert.throws(()=>buildGeneratorPrompts("youtube-create",{...brief,reviewedDirection:{...brief.reviewedDirection,compact:"movimento ".repeat(100)}}),/limite/);
});
