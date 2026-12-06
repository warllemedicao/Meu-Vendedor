import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {extractSourceLines,distributeSourceLines,compileYoutubeScene,recoverYoutubeScene,isSavedYoutubeScene,youtubePromptLength,words} from "../supabase/functions/story-studio/youtube_create/yt_roteiro.ts";
import {makeLocalYouTubeClipDrafts} from "../src/lib/stories/workflow.ts";
const cast=["Galeto","Charlote","Rafael"];
const source="A família está na cozinha.\n**Galeto:** Charlote, me conta logo. Quem é esse namorado novo?\nCharlote: É o Rafael, pai. Ele trabalha na mina da cidade.\nRafael: Bom dia, seu Galeto! Vim conversar com o senhor.\nGaleto: Entre, rapaz. A conversa vai ser boa.\n";
const raw={number:1,title:"A pergunta",setting:"Cozinha da família",action:"Galeto pergunta e Charlote sorri.",characters:["Galeto","Charlote"],lineIds:[1],dialogue:[],transition:"Charlote começa a responder.",silentReason:""};
test("compiler recognizes cast-labelled dialogue, combines short sentences, preserves original words and chronology",()=>{
  const lines=extractSourceLines(source,cast);
  assert.equal(lines.length,4);
  assert.equal(lines[0].text,"Charlote, me conta logo. Quem é esse namorado novo?");
  assert.equal(lines[1].speaker,"Charlote");
  const groups=distributeSourceLines(lines,8);
  assert.deepEqual(groups.flat().map(l=>l.id),[1,2,3,4]);
  assert.equal(extractSourceLines("Cenário: cozinha\nDesfecho: todos riem",cast).length,0);
  const long=extractSourceLines("Galeto: "+Array.from({length:45},(_,i)=>"palavra"+i).join(" "),cast);
  assert.equal(long.map(l=>l.text).join(" "),Array.from({length:45},(_,i)=>"palavra"+i).join(" "));
  assert.equal(long.length,1);
  assert.equal(words(long[0].text),45);
});
test("model only chooses literal dialogue IDs; rejects foreign IDs, wrong speaker, duplicate and overlong text",()=>{
  const lines=extractSourceLines(source,cast);
  const scene=compileYoutubeScene({...raw,dialogue:[{speaker:"Galeto",text:"Fala inventada"}]},1,8,cast,lines.slice(0,2),true);
  assert.ok(scene);
  assert.deepEqual(scene.dialogue,[{speaker:"Galeto",text:lines[0].text}]);
  assert.equal(compileYoutubeScene({...raw,lineIds:[3]},1,8,cast,lines.slice(0,2),true),null);
  assert.equal(compileYoutubeScene({...raw,lineIds:[1,1]},1,8,cast,lines,true),null);
  assert.equal(compileYoutubeScene({...raw,characters:["Charlote"]},1,8,cast,lines,true),null);
  assert.equal(compileYoutubeScene({...raw,lineIds:[],silentReason:""},1,8,cast,lines,true),null);
  assert.equal(compileYoutubeScene({...raw,action:"a".repeat(281)},1,8,cast,lines,true),null);
  assert.ok(isSavedYoutubeScene(scene,1,cast));
  assert.ok(!isSavedYoutubeScene({...scene,action:""},1,cast));
});
test("unstructured prose allows directed dialogue, with cast and duration checked",()=>{
  const scene=compileYoutubeScene({...raw,lineIds:[],dialogue:[{speaker:"Charlote",text:"Pai, preciso conversar."}]},1,8,cast,[],false);
  assert.ok(scene);
  assert.equal(scene.durationSeconds,10);
  assert.equal(compileYoutubeScene({...raw,dialogue:[{speaker:"Inexistente",text:"Olá"}]},1,8,cast,[],false),null);
});
test("actual local YouTube Create prompt equals compiler length and includes every approved dialogue",()=>{
  const scene=compileYoutubeScene(raw,1,8,cast,extractSourceLines(source,cast),true);
  assert.ok(scene);
  const characters=cast.map(name=>({name,visual:"referência",role:"personagem",voice:"pt-BR"}));
  const [prompt]=makeLocalYouTubeClipDrafts(characters,scene);
  assert.equal(prompt.text.length,youtubePromptLength(scene));
  assert.ok(prompt.text.length<=900);
  assert.ok(prompt.text.includes(scene.dialogue[0].text));
});
test("new adaptation is explicitly platform gated; existing agents untouched",()=>{
  const edge=readFileSync(new URL("../supabase/functions/story-studio/shared/roteador.ts",import.meta.url),"utf8");
  const ui=readFileSync(new URL("../src/components/stories/StoriesStudio.tsx",import.meta.url),"utf8");
  assert.match(edge,/if\(body.productionPlatform==="youtube-create"\)/);
  assert.match(readFileSync(new URL("../supabase/functions/story-studio/google_flow/flow_diretor.ts",import.meta.url),"utf8"),/const sceneSchema =/);
  assert.match(ui,/productionPlatform:plan.productionPlatform/);
  assert.match(ui,/productionPlatform,sourceMode:mode/);
  assert.match(ui,/Continuar no formato YouTube Create/);
});

test("YouTube recovers rejected or missing direction with source-based dialogue and nonblocking warnings",()=>{
  const lines=extractSourceLines(source,cast);
  const valid=compileYoutubeScene(raw,1,8,cast,lines,true);
  const recovered=recoverYoutubeScene(null,2,8,cast,lines.slice(1,2),source,[valid,null,null,null,null,null,null,null]);
  assert.ok(recovered.scene);
  assert.deepEqual(recovered.scene.dialogue,[{speaker:"Charlote",text:lines[1].text}]);
  assert.ok(recovered.warnings.length);
  assert.ok(isSavedYoutubeScene(recovered.scene,2,cast));
  assert.ok(youtubePromptLength(recovered.scene)<=900);
  const partial=recoverYoutubeScene({...raw,number:2,characters:["Inexistente"],lineIds:[2]},2,8,cast,lines.slice(1,2),source,[valid]);
  assert.ok(partial.scene);
  assert.ok(partial.scene.characters.includes("Charlote"));
  assert.ok(!partial.scene.characters.includes("Inexistente"));
});
test("editorial warning survives local prompt generation without confirmation",()=>{
  const recovered=recoverYoutubeScene(null,2,8,cast,extractSourceLines(source,cast).slice(1,2),source,[]);
  assert.ok(recovered.scene);
  const [prompt]=makeLocalYouTubeClipDrafts(cast.map(name=>({name,visual:"ref",role:"personagem",voice:"pt-BR"})),recovered.scene);
  assert.ok(prompt.text.length<=900);
  const ui=readFileSync(new URL("../src/components/stories/StoriesStudio.tsx",import.meta.url),"utf8");
  assert.match(ui,/sceneWarnings:result.sceneWarnings/);
  assert.match(ui,/border-amber-500 bg-amber-100/);
  assert.match(ui,/warnings.length>0/);
});


test("long source dialogue is never sliced and director condenses in the same pass",()=>{
  const original="Eita, Galeto, olha o sol que tá batendo na horta, parece que a vizinha da esquerda já tá colhendo melancia sem a gente!";
  const lines=extractSourceLines("Charlote: "+original,cast);
  assert.equal(lines.length,1);assert.equal(lines[0].text,original);
  const proposal={...raw,lineIds:[1],dialogue:[{speaker:"Charlote",text:"Eita, Galeto! A vizinha já tá colhendo melancia sem a gente!"}]};
  const scene=compileYoutubeScene(proposal,1,8,cast,lines,true);
  assert.ok(scene);assert.ok(scene.dialogue[0].text.includes("melancia"));
  assert.equal(compileYoutubeScene({...proposal,dialogue:[]},1,8,cast,lines,true),null);
  assert.equal(compileYoutubeScene({...proposal,dialogue:[{speaker:"Galeto",text:"A vizinha colhe melancia."}]},1,8,cast,lines,true),null);
  const fallback=recoverYoutubeScene(null,1,8,cast,lines,original,[]);
  assert.ok(fallback.warnings.some(w=>w.includes("não foi cortado")));
  assert.ok(!fallback.scene?.dialogue.length);
});
