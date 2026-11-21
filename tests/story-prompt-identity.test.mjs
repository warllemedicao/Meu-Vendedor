import test from "node:test";
import assert from "node:assert/strict";
import { makeLocalPromptDrafts, STORY_CHARACTER_STYLE_INSTRUCTIONS } from "../src/lib/stories/workflow.ts";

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

test("scene 3 keeps original script and character type for every no-AI platform", () => {
  for (const platform of ["youtube-create", "google-flow", "dreamina"]) {
    const [result] = makeLocalPromptDrafts(platform, characters, [scene3], "frutinhas");
    assert.equal(result.scene, 3);
    assert.match(result.text, /Tipo visual da história/);
    assert.ok(result.text.includes(STORY_CHARACTER_STYLE_INSTRUCTIONS.frutinhas));
    assert.match(result.text, /Lima/);
    assert.match(result.text, /Maçã/);
    assert.match(result.text, /óculos pretos redondos/);
    assert.match(result.text, /macacão azul escuro/);
    assert.match(result.text, /Oficina da fábrica à noite/);
    assert.match(result.text, /Não ligue essa máquina antes da revisão/);
  }
});

test("long descriptions never replace the character identity with generic role-only text", () => {
  const enriched = characters.map(ch => ({...ch, referenceImagePrompt: ch.referenceImagePrompt + ". " + "Detalhes fiéis da referência visual. ".repeat(25)}));
  for (const platform of ["youtube-create", "google-flow", "dreamina"]) {
    const [result] = makeLocalPromptDrafts(platform, enriched, [scene3], "frutinhas");
    assert.match(result.text, /Tipo visual da história/);
    assert.match(result.text, /Lima/);
    assert.match(result.text, /Maçã/);
    assert.match(result.text, /óculos pretos redondos/);
    assert.match(result.text, /macacão azul escuro/);
    assert.match(result.text, /Não ligue essa máquina antes da revisão/);
  }
});

test("does not silently insert a previous character when scene 3 cast is invalid", () => {
  assert.throws(() => makeLocalPromptDrafts("youtube-create", characters,
    [{...scene3, characters: ["Personagem 1"]}], "frutinhas"), /não correspondem à ficha salva/);
});
