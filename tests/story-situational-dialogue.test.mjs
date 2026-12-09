import test from "node:test";
import assert from "node:assert/strict";
import { audiovisualCraft, dialogueExample, sceneDialogueCraft, literaryTechnique } from "../supabase/functions/story-studio/shared/literary-techniques.ts";
import { planYoutubeSlots } from "../supabase/functions/story-studio/youtube_create/yt_dinamico.ts";
import { auditLiteraryStructure } from "../supabase/functions/story-studio/shared/historia-original.ts";
test("situational comedy does not require disaster or moral",()=>{
 assert.match(literaryTechnique("comedia"),/Não obrigue acidente/);
 assert.match(audiovisualCraft,/3 a 12 palavras/);
 assert.match(audiovisualCraft,/alvo em limite rígido/);
 assert.match(dialogueExample,/não de conteúdo a copiar/);
 assert.match(sceneDialogueCraft,/nunca alongue/);
 assert.match(literaryTechnique("suspense"),/pistas/);
});
test("short connected turns survive dynamic YouTube slot planning",()=>{
 const names=["Pai","Visita","Tio"];
 const story="O pai coloca os pratos na mesa.\nPai: Vai ajudar no almoço?\nVisita: Ajudo sim, senhor!\nO tio aponta para a pia.\nTio: Aproveita antes que ele mude de ideia!\nOs três entram na cozinha.";
 const slots=planYoutubeSlots(story,names.map(name=>({name})));
 assert.deepEqual(slots.flatMap(s=>s.dialogue),[{speaker:"Pai",text:"Vai ajudar no almoço?"},{speaker:"Visita",text:"Ajudo sim, senhor!"},{speaker:"Tio",text:"Aproveita antes que ele mude de ideia!"}]);
 assert.deepEqual(auditLiteraryStructure(story,names),[]);
});
