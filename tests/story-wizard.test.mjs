import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const studio = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../src/lib/stories/workflow.ts", import.meta.url), "utf8");

test("wizard navigation focuses on themes, script, tool and prompts", () => {
  for (const stage of ["temas", "roteiro", "gerador", "prompts"]) {
    assert.match(workflow, new RegExp('key: "' + stage + '"'));
  }
  for (const stage of ["cenas", "montagem", "publicacao"]) {
    assert.doesNotMatch(workflow, new RegExp('key: "' + stage + '"'));
  }
  assert.match(studio, /aria-label="Etapas do gerador de histórias"/);
  assert.match(studio, /setStage\(item\.key\)/);
  assert.match(studio, /Etapa anterior/);
  assert.match(studio, /Próxima etapa/);
});

test("manual storyline enables editorial review without impersonating Gemini", () => {
  assert.match(studio, /async function createManualScript/);
  assert.match(studio, /makeEmptyStoryScenes\(sceneCount\)/);
  assert.match(studio, /Roteiro manual/);
  assert.doesNotMatch(studio, /Quer testar a interface|Crie um roteiro manual real/);
  assert.match(workflow, /Array\.from\(\{ length: count \}/);
});

test("generator selection displays per-provider prompt agents", () => {
  assert.match(studio, /aria-pressed=\{platform === option.value\}/);
  assert.match(studio, /PLATFORM_GUIDES\[platform\]/);
  assert.match(workflow, /youtube-create/);
  assert.match(workflow, /google-flow/);
  assert.match(workflow, /dreamina/);
  assert.match(workflow, /absoluteChars: 900/);
  assert.match(studio, /Gerar e salvar \{project\?\.scenes\.length \|\| sceneCount\} prompts sem IA/);
  assert.match(studio, /ignoreDuplicates: true/);
});

test("stories UI focuses on prompts and has no video-upload affordances", () => {
  assert.match(studio, /Gerar e salvar \{project\?\.scenes\.length \|\| sceneCount\} prompts sem IA/);
  assert.match(studio, /Copiar prompt/);
  assert.doesNotMatch(studio, /Importar MP4|Selecionar MP4|uploadClip/);
  assert.doesNotMatch(studio, /Montagem — linha do tempo|Preparação para YouTube, TikTok e Kwai/);
});

test("no imported Google Flow executor or video rendering calls", () => {
  assert.doesNotMatch(studio, /executors\/google-flow|modal_app|flow_diagnostics/);
  assert.doesNotMatch(workflow, /fetch\(|Deno\.serve|FFmpeg|MediaRecorder/);
});
