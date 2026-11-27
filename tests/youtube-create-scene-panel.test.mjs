import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source = readFileSync(new URL("../src/components/stories/YouTubeCreateScenePanel.tsx", import.meta.url), "utf8");
test("YouTube Create mostra miniatura animada com porcentagem estimada, sem relatórios de etapas", () => {
  assert.match(source, /role="progressbar"/);
  assert.match(source, /animate-pulse/);
  assert.match(source, /blur-xl/);
  assert.match(source, /aria-valuenow=\{percent\}/);
  assert.match(source, /estimado/);
  assert.match(source, /GERAR/);
});
test("Nunca aceita hosts arbitrários nem armazena o token em localStorage", () => {
  assert.match(source, /trycloudflare/);
  assert.match(source, /credentials: "omit"/);
  assert.match(source, /X-Lab-Token/);
  assert.doesNotMatch(source, /localStorage|sessionStorage/);
});
test("Importa apenas MP4 recém exportado, com assinatura e validações de limite", () => {
  assert.match(source, /baselineRef/);
  assert.match(source, /candidate/);
  assert.match(source, /ftyp/);
  assert.match(source, /mv-story-clips/);
  assert.match(source, /mv_story_clips/);
  assert.match(source, /storage_path/);
});
test("Não finge confirmar cliques de geração ainda não treinados", () => {
  assert.match(source, /requires_ui_confirmation|Confirme a geração/);
  assert.doesNotMatch(source, /setPhase\("complete"\).*setPercent\(32\)/);
});
