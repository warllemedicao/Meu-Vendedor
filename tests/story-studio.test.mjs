import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const edge = read("supabase/functions/story-studio/index.ts");
const studio = read("src/components/stories/StoriesStudio.tsx");
const workflow = read("src/lib/stories/workflow.ts");
const schema = read("supabase/migrations/20261119061633_stories_studio.sql");

test("Themes and story writer credentials remain server-only",()=>{assert.match(edge,/HIST_TEMA_GEMINI_API_KEY/);assert.match(read("supabase/functions/story-studio/youtube_create/providers.ts"),/HIST_ROTEIRO_GROQ_API_KEY/);assert.doesNotMatch(studio,/HIST_ROTEIRO_GROQ_API_KEY|HIST_ROTEIRO__OPENROUTER/);assert.match(read("supabase/functions/story-studio/creative/escritor.ts"),/qwen/);});

test("authenticated story requests never expose script keys to browser", () => {
  assert.match(edge, /authenticated\(request\)/);
  assert.match(edge, /SUPABASE_URL/);
  assert.match(studio, /fetch\(url \+ "\/functions\/v1\/story-studio"/);
  assert.doesNotMatch(studio, /generativelanguage[.]googleapis[.]com|Deno[.]env[.]get\(/);
});

test("Legacy narrative endpoints are absent",()=>{for(const action of ["script_block","director_plan","director_review"]){assert.ok(!edge.includes('body.action === "'+action+'"'));assert.ok(!studio.includes('invokeStory("'+action+'"'));}assert.match(edge,/await adaptEpisode\(/);});

test("Adapter retains speaker, cast, setting and action",()=>{const adapter=read("supabase/functions/story-studio/technical/adaptar.ts");for(const token of ["speaker","characters","setting","action","dialogue","source"])assert.ok(adapter.includes(token));assert.match(adapter,/story_source_coverage_incomplete/);});

test("Original story is persisted by owner before adaptation",()=>{const fn=studio.split("async function generateLiteraryScenes")[1].split("async function approveLiteraryScript")[0];assert.ok(fn.indexOf("update({narrative_plan:plan")<fn.indexOf('invokeStory("adapt_story"'));assert.match(fn,/\.eq\("user_id",\s*user.id\)/);assert.match(fn,/stopSceneQueue.current/);});

test("existing project lookup is checked before any new generation", () => {
  assert.match(studio, /\.eq\("user_id", user[.]id\)[.]eq\("topic_id", topic[.]id\)/);
  assert.match(studio, /if \(existing\) \{/);
  assert.match(studio, /await openProject\(existing as Project\)/);
  assert.match(studio, /startingScriptRef[.]current/);
});

test("Technical compiler checks cast and speakers",()=>{const compiler=read("supabase/functions/story-studio/technical/prompt.ts");assert.match(compiler,/cast.some\(c=>!c\)/);assert.match(compiler,/scene.characters.includes\(d.speaker\)/);assert.match(compiler,/voiceDirections/);});

test("topics stay on separate key and are capped at twenty", () => {
  assert.match(edge, /TOPICS_MAX_TOKENS\(count\), "topics"/);
  assert.match(edge, /count < 1 \|\| count > 20/);
  assert.match(studio, /\[5, 10, 15, 20\]/);
});

test("Prompts preserve platform limits and local compilation",()=>{assert.match(workflow,/absoluteChars: 900/);assert.match(studio,/compileTechnicalPrompt\(provider,scene,project.characters/);assert.match(studio,/countStoryPromptCharacters\(draft\) > limit/);assert.match(studio,/copyScenePrompt/);assert.doesNotMatch(studio,/>Salvar prompt<\/button>/);});

test("error logging keeps secrets, user prompts and raw provider failures private", () => {
  assert.match(edge, /story_studio_gemini_usage/);
  assert.match(edge, /usage[.]thoughtsTokenCount/);
  assert.match(edge, /function safeGeminiError/);
  assert.match(edge, /gemini_output_truncated/);
  assert.match(edge, /gemini_quota_exceeded/);
  assert.doesNotMatch(edge, /generateContent\?key=/);
  assert.doesNotMatch(edge, /console[.]error\([^\n]*responseBody/);
});

test("CORS and story storage remain restricted", () => {
  assert.match(edge, /Access-Control-Allow-Origin/);
  assert.match(edge, /request[.]method === "OPTIONS"\) return new Response\(null, \{ status: 204/);
  assert.match(schema, /mv_story_projects enable row level security/);
  assert.match(schema, /mv-story-images/);
  assert.match(schema, /mv-story-clips/);
});

test("image generation uses its dedicated key only", () => {
  const imageBlock = edge.split("async function generateCharacterImage(prompt: string)")[1]
    ?.split("function normalizeScene(")[0] || "";
  assert.match(imageBlock, /HIST_IMAGEM_GEMINI_API_KEY/);
  assert.match(imageBlock, /HIST_IMAGEM_API_PAGA_AUTORIZADA/);
  assert.match(edge, /image_paid_api_not_authorized/);
  assert.match(edge, /paidAuthorizationRequired/);
  assert.doesNotMatch(imageBlock, /HIST_TEMA_GEMINI_API_KEY|HIST_ROTEIRO_GEMINI_API_KEY/);
});

test("Saved cast is passed to writer and adapter",()=>{assert.match(studio,/const selectedCharacters = await resolveSelectedCast/);assert.match(studio,/characters: selectedCharacters/);assert.match(studio,/characters:working.characters/);assert.match(studio,/referenceImagePath: entry.storage_path/);assert.match(studio,/from\("mv_story_characters"\)/);});
test("saved character picker and registration appear before scripts", () => {
  assert.match(studio, /Personagens da história/);
  assert.match(studio, /Escolher personagens salvos para o roteiro/);
  assert.match(studio, /Adicionar novos personagens/);
  assert.match(studio, /id="story-character-upload" type="file" multiple/);
  assert.match(studio, /"Enviar e salvar imagens"/);
  assert.match(studio, /"Enviar e salvar " \+ castUploadQueue[.]length/);
  assert.match(studio, /castUploadQueue[.]length === 0/);
  assert.match(studio, /imagem\(ns\) selecionada\(s\)/);
  assert.match(studio, /onClick=\{\(\) => void savePreScriptCharacters\(\)\}/);
  assert.match(studio, /const uploadStyle = characterStyle \|\| "nao_definido"/);
  assert.match(studio, /async function savePreScriptCharacters/);
  assert.match(studio, /multiple accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(studio, /Nome do personagem de/);
  assert.match(studio, /h-16 w-16 rounded-md object-cover/);
  assert.match(studio, /name[.]replace\(\/ \[0-9a-f\]\{6,8\}\$\/i/);
  assert.match(studio, /async function deleteLibraryCharacter/);
  assert.match(studio, /Imagem usada por um roteiro salvo/);
  assert.match(studio, /onClick=\{\(\)=>setEditingLibraryId\(entry\.id\)\}/);
  assert.match(studio, /onSave=\{\(name,profile\)=>saveLibraryProfile\(entry,name,profile\)\}/);
  assert.match(studio, /onDelete=\{\(\)=>deleteLibraryCharacter\(entry\)\}/);
  assert.doesNotMatch(studio, /selectedCastIds[.]length >= 4/);
  assert.match(studio, /Selecione personagens salvos/);
});

test("New uploads get image recognition and preserve saved identity",()=>{assert.match(studio,/async function imagePreviewForAnalysis/);assert.match(studio,/invokeStory\("analyze_character"/);assert.match(studio,/await recognizeUploadedCharacter\(item.file, item.name\)/);assert.match(edge,/body.action === "analyze_character"/);assert.match(edge,/inlineData: \{ mimeType, data: imageData \}/);assert.match(read("supabase/functions/story-studio/technical/prompt.ts"),/normalizeCharacterProfile\(c.profile\).visualIdentity/);});

test("New stories use duration and dynamic adaptation",()=>{assert.match(studio,/storyDuration/);assert.match(studio,/\[20,40,60,80\]/);assert.doesNotMatch(studio,/setSceneCount/);assert.match(studio,/creativeVersion:1,source:plan.literaryStory/);assert.match(edge,/await adaptEpisode\(/);});

test("Writer does not depend on legacy planning",()=>{assert.match(edge,/await writeEpisode\(/);assert.doesNotMatch(edge,/body.action === "director_plan"/);});

test("Approval uses technical compilation, not narrative rewriting",()=>{const fn=studio.split("async function approveLiteraryScript")[1].split("async function generateFullScript")[0];assert.match(fn,/compileTechnicalPrompt/);assert.match(fn,/director_verified_snapshot:snapshot/);assert.doesNotMatch(studio,/invokeStory\("director_review"/);});

test("Saved scenes remain owner scoped",()=>{assert.match(studio,/working.scenes.length/);assert.match(studio,/\.eq\("id",\s*working.id\)\.eq\("user_id",\s*user.id\)/);assert.match(studio,/director_verified_snapshot:\s*null/);});
