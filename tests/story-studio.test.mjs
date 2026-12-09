import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const edge = read("supabase/functions/story-studio/index.ts");
const studio = read("src/components/stories/StoriesStudio.tsx");
const workflow = read("src/lib/stories/workflow.ts");
const schema = read("supabase/migrations/20261119061633_stories_studio.sql");

test("Histórias keeps Gemini isolated for themes and enables configured text providers", () => {
  assert.match(edge, /const TOPICS_MODEL = "gemini-3[.]5-flash-lite"/);
  assert.match(edge, /const SCRIPT_MODEL = "gemini-3[.]5-flash-lite"/);
  assert.match(edge, /HIST_TEMA_GEMINI_API_KEY/);
  assert.match(edge, /HIST_ROTEIRO_GEMINI_API_KEY/);
  assert.match(edge, /purpose === "script" \? "HIST_ROTEIRO_GEMINI_API_KEY" : "HIST_TEMA_GEMINI_API_KEY"/);
  const providers = read("supabase/functions/story-studio/shared/providers.ts");
  assert.match(providers, /HIST_ROTEIRO__OPENROUTER/);
  assert.match(providers, /HIST_ROTEIRO_GROQ_API_KEY/);
  assert.match(providers, /openrouter\/free/);
  assert.doesNotMatch(studio, /HIST_ROTEIRO__OPENROUTER|HIST_ROTEIRO_GROQ_API_KEY/);
  assert.doesNotMatch(edge, /Deno[.]env[.]get\("GEMINI_API_KEY"\)|Deno[.]env[.]get\("GOOGLE_API_KEY"\)/);
});

test("authenticated story requests never expose script keys to browser", () => {
  assert.match(edge, /authenticated\(request\)/);
  assert.match(edge, /SUPABASE_URL/);
  assert.match(studio, /fetch\(url \+ "\/functions\/v1\/story-studio"/);
  assert.doesNotMatch(studio, /generativelanguage[.]googleapis[.]com|Deno[.]env[.]get\(/);
});

test("story block supports variable-size blocks for six/eight/twelve scene scripts", () => {
  assert.match(edge, /body[.]action === "script_block"/);
  assert.match(edge, /\[1,5,9\][.]includes\(startScene\)/);
  assert.match(edge, /result[.]scenes[.]length !== blockSize/);
  assert.match(edge, /minItems: blockSize, maxItems: blockSize/);
  assert.match(edge, /durationSeconds: 10/);
  assert.match(studio, /invokeStory\("script_block"/);
  assert.match(studio, /nextIndex % 4 !== 0/);
  assert.doesNotMatch(studio, /invokeStory\("script",/);
});

test("Gemini structured schema retains speaker, cast, setting and action", () => {
  for (const token of ["dialogueSchema", "sceneSchema",
    "title", "setting", "action", "characters", "dialogue", "transition"]) assert.ok(edge.includes(token));
  assert.match(edge, /responseMimeType: "application\/json"/);
  assert.match(edge, /thinkingLevel: "LOW"/);
  assert.match(edge, /maxOutputTokens: maxTokens/);
  assert.match(edge, /const SCRIPT_MAX_TOKENS = 4000/);
  assert.doesNotMatch(edge, /additionalProperties/);
});

test("each successful block is saved by owner before generating another", () => {
  assert.match(studio, /async function generateOneBlock/);
  assert.match(studio, /\.update\(\{ characters, scenes, director_verified_snapshot: null, updated_at:/);
  assert.match(studio, /\.eq\("id", working[.]id\)[.]eq\("user_id", user[.]id\)/);
  assert.match(studio, /await generateOneBlock\(current/);
  assert.match(studio, /new Promise\(resolve => setTimeout\(resolve, 16_000\)\)/);
  assert.match(studio, /async function generateRemainingBlocks/);
  assert.match(studio, /stopSceneQueue[.]current/);
});

test("existing project lookup is checked before any new generation", () => {
  assert.match(studio, /\.eq\("user_id", user[.]id\)[.]eq\("topic_id", topic[.]id\)/);
  assert.match(studio, /if \(existing\) \{/);
  assert.match(studio, /await openProject\(existing as Project\)/);
  assert.match(studio, /startingScriptRef[.]current/);
});

test("scripts validate cast and voices against scene references", () => {
  assert.match(edge, /scene[.]characters[.]some\(name => !names[.]has/);
  assert.match(edge, /scene[.]dialogue[.]some\(line =>/);
  assert.match(edge, /const roster = characters/);
  assert.match(edge, /scene_dialogue_too_long/);
});

test("topics stay on separate key and are capped at twenty", () => {
  assert.match(edge, /TOPICS_MAX_TOKENS\(count\), "topics"/);
  assert.match(edge, /count < 1 \|\| count > 20/);
  assert.match(studio, /\[5, 10, 15, 20\]/);
});

test("prompts preserve YouTube Create limit and the local no-API option", () => {
  assert.match(workflow, /absoluteChars: 900/);
  assert.match(workflow, /export function makeLocalPromptDrafts/);
  assert.match(studio, /prepareScenePrompt\(s[.]number,false\)/);
  assert.match(studio, /countStoryPromptCharacters\(draft\) > limit/);
  assert.match(studio, /onClick=\{\(\) => void copyScenePrompt\(s[.]number, chosenPlatform, scenePromptText\)\}/);
  assert.doesNotMatch(studio, />Salvar prompt<\/button>/);
  assert.doesNotMatch(studio, /Baixar prompt [.]txt/);
});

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

test("selected saved cast is passed intact through every Gemini block", () => {
  assert.match(studio, /const selectedCharacters = await resolveSelectedCast\(topic[.]character_style/);
  assert.match(studio, /async function resolveSelectedCast\(style: StoryCharacterStyle\)/);
  assert.match(studio, /from\("mv_story_characters"\)/);
  assert.match(studio, /await recognizeUploadedCharacter\(file, cast\[index\][.]name\)/);
  assert.match(studio, /characters: selectedCharacters, scenes: makeEmptyStoryScenes\(sceneCount\)/);
  assert.match(studio, /characters: working[.]characters,/);
  assert.match(studio, /referenceImagePath: entry[.]storage_path/);
  assert.match(studio, /name: castDisplayName\(entry[.]name\)/);
  assert.match(studio, /characterLibrary[.]map\(entry =>/);
  assert.doesNotMatch(studio, /characterLibrary[.]filter\(entry => !characterStyle/);
  assert.match(studio, /referenceImagePrompt:/);
  assert.match(edge, /Os personagens foram ESCOLHIDOS PELO USUÁRIO/);
  assert.match(edge, /const roster = characters/);
});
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

test("new uploads get image recognition and the accepted roster remains the source of truth", () => {
  assert.match(studio, /async function imagePreviewForAnalysis\(file: File\)/);
  assert.match(studio, /invokeStory\("analyze_character"/);
  assert.match(studio, /await recognizeUploadedCharacter\(item[.]file, item[.]name\)/);
  assert.match(studio, /image_prompt: \(recognition\?[.]imagePrompt/);
  assert.match(studio, /description: \(recognition\?[.]visual/);
  assert.match(edge, /body[.]action === "analyze_character"/);
  assert.match(edge, /inlineData: \{ mimeType, data: imageData \}/);
  assert.match(edge, /const roster = characters/);
  assert.match(workflow, /ch[.]referenceImagePrompt \|\| ch[.]visual/);
});

test("new stories use duration and dynamic adaptation without truncating old projects", () => {
  assert.match(studio, /storyDuration/);
  assert.match(studio, /\[20,40,60,80\]/);
  assert.doesNotMatch(studio, /setSceneCount/);
  assert.match(studio, /creativeVersion:1,source:plan\.literaryStory/);
  assert.match(studio, /makeEmptyStoryScenes\(sceneCount\)/);
  assert.match(studio, /totalScenes: working\.scenes\.length/);
  assert.match(studio, /project\.scenes\.length/);
  assert.match(studio, /s\.number < project\.scenes\.length/);
  assert.match(edge, /\[6,8,12\]\.includes\(totalScenes\)/);
  assert.match(edge, /Math\.min\(4, totalScenes - startScene \+ 1\)/);
  assert.match(edge, /result\.scenes\.length !== blockSize/);
  assert.match(edge, /platformPrompts\(/);
  for(const [folder,prefix] of [["youtube_create","yt"],["dreamina","dream"]]) assert.match(read("supabase/functions/story-studio/"+folder+"/"+prefix+"_prompt.ts"), /normalizePrompts\(result, platform, script\.scenes\.length\)/);
});

test("Director plans the full narrative before any generation block", () => {
  assert.match(edge, /body\.action === "director_plan"/);
  assert.match(edge, /planSchema/);
  assert.match(edge, /cause: \{ type: "string" \}/);
  assert.match(edge, /NUNCA introduza uma fala que contradiga o fenômeno visível/);
  assert.match(edge, /narrativePlan: record\(body\.narrativePlan\)/);
  assert.match(studio, /invokeStory\("director_plan"/);
  assert.match(studio, /narrative_plan: planResult\.plan/);
  assert.match(studio, /narrativePlan: working\.narrative_plan/);
});

test("Legacy director audits continuity only outside the new motor", () => {
  assert.match(edge, /body\.action === "director_review"/);
  assert.match(edge, /Auditor de Continuidade independente/);
  assert.match(edge, /Fiscal Final do roteiro/);
  assert.match(edge, /director_review_failed/);
  assert.match(studio, /invokeStory\("director_review"/);
  assert.match(studio, /director_verified_snapshot/);
  assert.match(studio, /if \(approve && working\.narrative_plan\?\.creativeVersion!==1\) \{/);
  assert.match(studio, /if \(checked\.revised\) \{/);
  assert.match(studio, /Conferia as cenas|Confira as cenas antes de aprovar/);
});

test("Director respects saved characters and six/eight/legacy twelve scene scripts", () => {
  assert.match(edge, /normalizeScript\(body\.script\)/);
  assert.match(edge, /script\.characters\.map\(c=>c\.name\.toLowerCase\(\)\)/);
  assert.match(studio, /setProject\(reviewed\)/);
  assert.match(studio, /director_verified_snapshot: null/);
  assert.match(studio, /working\.scenes\.length/);
});
