import test from "node:test";
import assert from "node:assert/strict";
import {normalizeCharacterProfile,profileVoice,literaryProfile,voiceDirections,addVoiceDirections} from "../supabase/functions/story-studio/shared/character-profile.ts";
import {literaryTechnique} from "../supabase/functions/story-studio/shared/literary-techniques.ts";
import {makeLocalPromptDrafts} from "../src/lib/stories/workflow.ts";
const marinete={personality:["Carinhoso","Protetor"],expression:"Gentil",narrative:"Mediador",voice:{type:"Feminina adulta",pitch:"Médio-grave",timbre:"Encorpado",accent:"Mineiro rural",rhythm:"Cadenciado",tone:"Maternal"}};
const charlote={personality:["Sensível"],voice:{type:"Feminina jovem",pitch:"Médio-agudo",timbre:"Cristalino",rhythm:"Ágil",tone:"Jovial"}};
test("profile is optional, validated and independent of permanent story role",()=>{
 assert.deepEqual(normalizeCharacterProfile(null).personality,[]);
 assert.deepEqual(normalizeCharacterProfile({personality:["Carinhoso","Carinhoso","invalid"]}).personality,["Carinhoso"]);
 assert.equal(literaryProfile(marinete).preferredFunction,"Mediador");
 assert.match(profileVoice(marinete,true),/adult female, mid-low, full/);
 assert.match(literaryTechnique("Comédia"),/Humor/);
 assert.match(literaryTechnique("Drama"),/escolhas/i);
});
test("saved profiles distinguish speakers in all three local prompts and preserve literal dialogue",()=>{
 const cast=[{name:"Marinete",role:"Mãe",visual:"ref",voice:"pt-BR",referenceImagePath:"a.png",profile:marinete},{name:"Charlote",role:"Filha",visual:"ref",voice:"pt-BR",referenceImagePath:"b.png",profile:charlote}];
 const scene={number:1,durationSeconds:10,title:"Café",setting:"Cozinha",action:"Marinete serve café e Charlote sorri.",characters:["Marinete","Charlote"],dialogue:[{speaker:"Marinete",text:"Quer café?"},{speaker:"Charlote",text:"Quero, mãe."}],transition:""};
 for(const platform of ["youtube-create","google-flow","dreamina"]){
 const [p]=makeLocalPromptDrafts(platform,cast,[scene]);assert.ok(p.text.length<=({ "youtube-create":900,"google-flow":1600,dreamina:1200}[platform]));
 assert.match(p.text,/Marinete \(/);assert.match(p.text,/Charlote \(/);assert.match(p.text,/adult female|Feminina adulta/);assert.match(p.text,/young female|Feminina jovem/);assert.ok(p.text.includes('"Quer café?"'));assert.ok(p.text.includes('"Quero, mãe."'));
 }
 assert.equal(voiceDirections([],cast),"");
 assert.throws(()=>addVoiceDirections("A".repeat(900),"Voices: x",900),/excede 900/);
});
