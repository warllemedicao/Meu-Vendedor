import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replaceStoryCharacterGlobally } from "../src/lib/stories/workflow.ts";

const studio = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const original = {name:"Mica",role:"Operadora",visual:"Morango vermelho",voice:"Voz 1",referenceImagePath:"old/mica.jpg"};
const other = {name:"Micaela",role:"Médica",visual:"Pessoa com jaleco",voice:"Voz 2"};
const replacement = {name:"Tião",role:"Operadora",visual:"Tatu marrom de macacão azul",voice:"Voz 3",referenceImagePath:"library/tiao.png",referenceImagePrompt:"Tatu marrom, roupa azul"};
const scenes = Array.from({length:12},(_,i)=>({
  number:i+1,durationSeconds:10,title:"Cena "+(i+1)+" — Mica",
  setting:"Mica e Micaela na oficina",
  action:"Mica ajuda Micaela. Mica fala com a equipe.",
  characters:["Mica","Micaela"],
  dialogue:[{speaker:"Mica",text:"Mica trouxe o equipamento para Micaela."},{speaker:"Micaela",text:"Obrigada Mica!"}],
  transition:"Mica sai da sala",
}));

test("global change updates cast, all twelve scene references and dialogue without changing similar names",()=>{
  const result=replaceStoryCharacterGlobally([original,other],scenes,original.name,replacement);
  assert.equal(result.characters.length,2);
  assert.deepEqual(result.characters[0],replacement);
  assert.deepEqual(result.characters[1],other);
  assert.equal(result.scenes.length,12);
  assert.equal(scenes[0].characters[0],"Mica","the original input stays unchanged");
  for(const scene of result.scenes){
    assert.deepEqual(scene.characters,["Tião","Micaela"]);
    assert.match(scene.title,/Tião/);
    assert.match(scene.setting,/Tião e Micaela/);
    assert.match(scene.action,/Tião ajuda Micaela/);
    assert.match(scene.transition,/Tião sai/);
    assert.equal(scene.dialogue[0].speaker,"Tião");
    assert.equal(scene.dialogue[1].speaker,"Micaela");
    assert.equal(scene.dialogue[0].text,"Tião trouxe o equipamento para Micaela.");
    assert.equal(scene.dialogue[1].text,"Obrigada Tião!");
  }
});

test("global change rejects a target already in the story",()=>{
  assert.throws(()=>replaceStoryCharacterGlobally([original,other],scenes,"Mica",
    {...other}),/já participa do roteiro/);
});

test("UI swaps only the selected scene using two cast filters",()=>{
  assert.match(studio,/aria-label="Alterar personagem"/);
  assert.match(studio,/Personagem que vai entrar/);
  assert.match(studio,/Personagem que vai sair/);
  assert.match(studio,/Trocar nesta cena/);
  assert.match(studio,/async function changeCharacterInScene/);
  assert.match(studio,/project\.scenes\.map\(item => item\.number === expandedScene \? revised : item\)/);
  assert.match(studio,/\.eq\("scene_number", expandedScene\)/);
  assert.doesNotMatch(studio,/Aplicar troca nas 12 cenas/);
  assert.doesNotMatch(studio,/changeCharacterEverywhere/);
  const changeScene = studio.split("async function changeCharacterInScene")[1]?.split("async function ")[0] || "";
  assert.doesNotMatch(changeScene,/\.from\("mv_story_clips"\)/);
  assert.doesNotMatch(studio,/uploadClip|Importar MP4/);
});
