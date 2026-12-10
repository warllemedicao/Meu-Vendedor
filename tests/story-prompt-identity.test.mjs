import test from "node:test";
import assert from "node:assert/strict";
import {compileTechnicalPrompt} from "../supabase/functions/story-studio/technical/prompt.ts";

const characters = [
  { name: "Lima", role: "Eletricista", visual: "Limão verde com óculos redondos, capacete branco e camisa verde-clara",
    voice: "português brasileiro", referenceImagePrompt: "Limão verde-claro, óculos pretos redondos, capacete branco, camisa verde-clara" },
  { name: "Maçã", role: "Mecânico", visual: "Maçã vermelha com macacão azul e botas de segurança",
    voice: "português brasileiro", referenceImagePrompt: "Maçã vermelha, sobrancelhas grossas, macacão azul escuro e botas pretas" },
];
const scene3 = {
  number: 3, durationSeconds: 10, title: "O painel da fábrica",
  setting: "Oficina da fábrica à noite", action: "Lima aponta para o painel elétrico enquanto Maçã observa os cabos soltos.",
  characters: ["Lima", "Maçã"],
  dialogue: [{speaker: "Lima", text: "Não ligue essa máquina antes da revisão."}],
  transition: "Câmera se aproxima do painel",
};

test("scene three preserves approved setting, action and cast on all platforms",()=>{for(const platform of ["youtube-create","google-flow","dreamina"]){const p=compileTechnicalPrompt(platform,scene3,characters);assert.ok(p.includes("Lima"));assert.ok(p.includes("Maçã"));assert.ok(p.includes(scene3.setting));assert.ok(p.includes(scene3.action));assert.ok(p.includes(scene3.dialogue[0].text));assert.ok(!p.includes(scene3.transition));}});
test("invalid, duplicate and foreign cast is rejected",()=>{for(const names of [["Personagem 1"],["Lima","Lima"],["Maçã"]])assert.throws(()=>compileTechnicalPrompt("youtube-create",{...scene3,characters:names},characters),/scene_incomplete/);});
test("YouTube reference order and voiceover are preserved without invented camera",()=>{const p=compileTechnicalPrompt("youtube-create",scene3,characters);assert.match(p,/Image 1 = Lima; Image 2 = Maçã/);assert.doesNotMatch(p,/Quick cut|Camera:|Visual style:/);const v=compileTechnicalPrompt("youtube-create",scene3,characters,true);assert.ok(!v.includes(scene3.dialogue[0].text));assert.ok(v.includes(scene3.action));assert.ok(v.length<=900);});

test("approved scenes direct all visible characters to react at different moments", () => {
  for (const platform of ["youtube-create", "google-flow", "dreamina"]) {
    const prompt = compileTechnicalPrompt(platform, scene3, characters);
    assert.match(prompt, /each character reacts silently/);
    assert.match(prompt, /Stagger reactions and keep the speaker in focus/);
    assert.match(prompt, /Only the current speaker moves their lips/);
    assert.ok(prompt.includes(scene3.dialogue[0].text));
    const silent = compileTechnicalPrompt(platform, scene3, characters, true);
    assert.match(silent, /at different moments/);
    assert.doesNotMatch(silent, /Dialogue \(Brazilian Portuguese\)/);
  }
});

test("long YouTube prompts use compact reactions without cutting approved dialogue or action", () => {
  const compact = { ...scene3, action: "a".repeat(570) };
  const prompt = compileTechnicalPrompt("youtube-create", compact, characters);
  assert.ok(prompt.length <= 900);
  assert.match(prompt, /Listeners react silently in turn/);
  assert.ok(prompt.includes(compact.action));
  assert.ok(prompt.includes(compact.dialogue[0].text));
});
