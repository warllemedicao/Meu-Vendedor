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
    assert.match(result.text, /Visual style:|Estilo visual:|Tipo visual da história/);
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
    assert.match(result.text, /Visual style:|Estilo visual:|Tipo visual da história/);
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

test("YouTube Create never includes manual image-attachment instructions or quick cuts", () => {
  const mica = {name:"Mica", role:"Personagem", visual:"Morango vermelho antropomórfico de macacão jeans e luvas amarelas",
    voice:"pt-BR", referenceImagePath:"private/mica.png", referenceImagePrompt:"Morango vermelho com sementes amarelas, folhas verdes, macacão jeans e luvas amarelas"};
  const tiao = {name:"Tião", role:"Personagem", visual:"Tatu antropomórfico de armadura marrom, macacão azul e capacete amarelo",
    voice:"pt-BR", referenceImagePath:"private/tiao.png", referenceImagePrompt:"Tatu marrom, armadura, macacão azul escuro refletivo e capacete amarelo"};
  const corridor = {number:3, durationSeconds:10, title:"Corredor da fábrica",
    setting:"Corredor industrial escuro com tubos e vapor", action:"Mica e Tião seguem pegadas de óleo com lanternas, enquanto o vapor sobe. Depois entram no depósito.",
    characters:["Mica","Tião"], dialogue:[{speaker:"Mica",text:"As pegadas somem bem ali na porta do depósito de caixas."},
      {speaker:"Tião",text:"Quem mexeu no redutor sem autorização?"}], transition:"Corte para o depósito"};
  const [spoken] = makeLocalPromptDrafts("youtube-create",[mica,tiao],[corridor],"nao_definido");
  assert.ok(spoken.text.length <= 900);
  assert.match(spoken.text,/Mica/);
  assert.match(spoken.text,/Tião/);
  assert.match(spoken.text,/Single action:/);
  assert.match(spoken.text,/As pegadas somem/);
  assert.doesNotMatch(spoken.text,/reference image attached manually|quick cut|Corte para o depósito/i);
  assert.match(spoken.text,/appearance overrides generic style/);
  assert.doesNotMatch(spoken.text,/Depois entram no depósito/);
  const [voiceover] = makeLocalPromptDrafts("youtube-create",[mica,tiao],[corridor],"nao_definido",{youtubeAudio:"voiceover"});
  assert.ok(voiceover.text.length <= 900);
  assert.doesNotMatch(voiceover.text,/As pegadas somem|Quem mexeu no redutor/);
  assert.match(voiceover.text,/voiceover in the editor/);
  assert.match(voiceover.notice || "",/locução em português brasileiro/);
});
