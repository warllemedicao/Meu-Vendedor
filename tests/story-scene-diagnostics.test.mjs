import test from "node:test";
import assert from "node:assert/strict";
import { estimateStoryDuration, missingExplicitSpeakers } from "../src/lib/stories/scene-diagnostics.ts";

test("detects an explicitly attributed missing speaker without rejecting case variants",()=>{
 const source="Graxeiro levantou sua engraxadeira.\nGraxeiro anunciou:\n— Eu sabia!\nCanela de Grilo respondeu:\n— Não.";
 assert.deepEqual(missingExplicitSpeakers(source,[{name:"Canela de grilo"}]),["Graxeiro"]);
});
test("detects Markdown speaker labels and inline attribution",()=>{
 assert.deepEqual(missingExplicitSpeakers("**Graxeiro:** — Eu sabia!\n— Vixe! — gritou Léo, desesperado.",[{name:"Léo"}]),["Graxeiro"]);
});
test("duration estimate uses numbered clips and spoken words, not all prose",()=>{
 const source=Array.from({length:6},(_,i)=>"### **Cena "+(i+1)+" — Teste**").join("\n");
 assert.equal(estimateStoryDuration(source,10),60);
 assert.equal(estimateStoryDuration("Uma descrição sem diálogo."),null);
 assert.equal(estimateStoryDuration("— "+Array(101).fill("palavra").join(" "),10),50);
});
