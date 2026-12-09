import test from "node:test";
import assert from "node:assert/strict";
import { storyReferenceFileName, makeStoryFlowAgentInstructions, countStoryPromptCharacters, parseStoryDialogueDraft, PLATFORM_GUIDES } from "../src/lib/stories/workflow.ts";
import {compileTechnicalPrompt} from "../supabase/functions/story-studio/technical/prompt.ts";

const scene = {
  number: 2, durationSeconds: 10, title: "Máquina estranha",
  setting: "Oficina industrial escura, com luzes piscando e motor elétrico antigo.",
  action: "O limão observa um ruído metálico, enquanto a maçã segura o painel. Ambos se assustam quando o equipamento vibra e a luz apaga.",
  characters: ["Limonada", "Morcegão"],
  dialogue: [{ speaker: "Limonada", text: "Não mexe nesse painel, a máquina ainda está ligada!" },
    { speaker: "Morcegão", text: "Pode deixar, vou verificar antes." }],
  transition: "A luz volta na próxima cena",
};
const characters = [
  { name: "Limonada", role: "eletricista industrial especialista", visual: "Limão antropomórfico verde vivo, capacete branco, óculos redondos pretos, roupa verde, botas de segurança e luvas cinzas, animação 3D de personagem original.", voice: "Tom suave e claro, sotaque brasileiro e fala um pouco rápida.", referenceImagePath: "private-image-1" },
  { name: "Morcegão", role: "mecânico industrial experiente", visual: "Personagem original escuro, macacão azul escuro, capacete cinza e botas pretas, cabelo espetado e rosto expressivo, animação 3D consistente.", voice: "Tom grave e áspero, voz brasileira e fala desconfiada.", referenceImagePath: "private-image-2" },
];

test("dialogue parser preserves speakers and full sentence while allowing temporary input gaps", () => {
  const finished = parseStoryDialogueDraft('Maçã: Vamos começar o turno minha amiga, tu vai deixar eu trabalhar hoje né?\nLimão: Pode deixar.');
  assert.deepEqual(finished.invalidLines, []);
  assert.equal(finished.dialogue[0].speaker, "Maçã");
  assert.equal(finished.dialogue[0].text, "Vamos começar o turno minha amiga, tu vai deixar eu trabalhar hoje né?");
  assert.equal(finished.dialogue[1].text, "Pode deixar.");
  assert.deepEqual(parseStoryDialogueDraft("Maçã: \nLimão: ok\nOutra linha").invalidLines, [1, 3]);
  assert.deepEqual(parseStoryDialogueDraft("   \nLimão:  ok  \n").dialogue,
    [{ speaker: "Limão", text: "ok" }]);
});

test("technical prompts preserve all approved dialogue and complete action on every platform",()=>{for(const platform of ["youtube-create","google-flow","dreamina"]){const p=compileTechnicalPrompt(platform,scene,characters);assert.ok(p.length<=PLATFORM_GUIDES[platform].absoluteChars);assert.ok(p.includes(scene.action));assert.ok(p.includes(scene.setting));assert.ok(!p.includes(scene.transition));assert.ok(!p.includes("private-image"));for(const d of scene.dialogue)assert.ok(p.includes(d.text));assert.ok(p.indexOf(scene.dialogue[0].text)<p.indexOf(scene.dialogue[1].text));}});
test("YouTube counts UTF-16 units and refuses oversized essential content",()=>{assert.equal(countStoryPromptCharacters("A  B\n🍋"),7);assert.throws(()=>compileTechnicalPrompt("youtube-create",{...scene,action:"🍋".repeat(450)},characters),/prompt_limit_or_sequence_invalid/);});
test("reference filenames and Flow project identity remain available",()=>{assert.equal(storyReferenceFileName("Tião","private/123.png"),"Tiao.png");assert.notEqual(makeStoryFlowAgentInstructions(characters,"frutinhas"),makeStoryFlowAgentInstructions(characters,"pessoas_cabeca_fruta"));});
test("technical prompts do not invent camera direction or rewrite ambiguous action",()=>{const action="A personagem atravessa a corda esticada.";const p=compileTechnicalPrompt("google-flow",{...scene,action},characters);assert.ok(p.includes(action));assert.doesNotMatch(p,/tracking shot|35mm|por baixo|por cima/);});
