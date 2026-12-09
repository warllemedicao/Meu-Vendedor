import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const ui=read("src/components/stories/StoriesStudio.tsx");
const handler=read("supabase/functions/story-studio/index.ts");
const director=read("supabase/functions/story-studio/dreamina/dream_diretor.ts");
const dreamScript=read("supabase/functions/story-studio/dreamina/dream_roteiro.ts");
const edge=handler + director + dreamScript;
test("three source modes and original narrative persisted before adaptation",()=>{
  for(const mode of ['"theme"','"description"','"import"']) assert.ok(ui.includes(mode));
  const fn=ui.split("async function generateLiteraryScenes")[1].split("async function approveLiteraryScript")[0];
  assert.match(fn,/plan.sourceMode === "import" \? plan.source/);
  assert.ok(fn.indexOf("narrative_plan:plan")<fn.indexOf('invokeStory("adapt_story"'));
  assert.match(fn,/approveLiteraryScript\(working\)/);
  assert.doesNotMatch(fn,/directorAudit\(/);
  assert.match(fn,/if\(result.validated===true\)return approveLiteraryScript\(working\)/);
});
test("automatic approval is gated by the audited snapshot",()=>{
  const fn=ui.split("async function approveLiteraryScript")[1].split("async function generateFullScript")[0];
  assert.match(fn,/countStoryWords\(s\)>22/);
  assert.match(fn,/director_verified_snapshot:snapshot/);
  assert.ok(fn.indexOf("Roteiro ainda não verificado")<fn.indexOf('status:"approved"'));
});
test("new cinematic adaptation preserves fixed cast, ten seconds and short dialogue",()=>{
  const fn=edge.split('if (body.action === "literary_story" || body.action === "adapt_story")')[1].split('if (body.action === "director_plan")')[0] + director + dreamScript;
  assert.match(fn,/\[6,8,12\]/);
  assert.match(fn,/scene=normalizeScene\(adjusted,index\)/);
  assert.match(fn,/scene.characters.length>3/);
  assert.match(fn,/>22/);
  assert.match(fn,/Math.min\(5500,totalScenes\*500\)/);
  assert.match(read("supabase/functions/story-studio/youtube_create/yt_regras.ts"),/maximum: 900/);
});

test("adaptation repairs only invalid scene numbers once, then revalidates",()=>{
  const fn=edge.split('if (body.action === "literary_story" || body.action === "adapt_story")')[1].split('if (body.action === "director_plan")')[0] + director + dreamScript;
  assert.match(fn,/const inspected=candidates.map/);
  assert.match(fn,/pending.has\(item.number\)/);
  assert.match(fn,/candidates\[item.number-1\]=item/);
  assert.match(fn,/Math.min\(5500,invalid.length\*500\+300\)/);
  assert.match(fn,/const checked=candidates.map\(inspect\)/);
  assert.match(fn,/checked.some\(x=>x.issues.length\|\|!x.scene\)/);
  assert.match(fn,/index===totalScenes-1/);
});

test("individual prompt repairs once under original platform constraints",()=>{
  const handlerBlock=handler.split('if (body.action === "prompt_scene")')[1].split('if (body.action === "prompts")')[0];
  assert.match(handlerBlock,/platformPromptScene\(/);
  for (const [folder,prefix] of [["youtube_create","yt"],["dreamina","dream"]]) {
    const fn=read("supabase/functions/story-studio/"+folder+"/"+prefix+"_prompt.ts").split("export async function "+prefix+"Prompts")[0];
    assert.match(fn,/if \(!valid\(result\)\)/);
    assert.match(fn,/rule.notes/);
    assert.match(fn,/string\(result.text, rule.maximum\)/);
    assert.match(fn,/verifyPromptDialogue\(result.text,scene.dialogue\)/);
    assert.equal((fn.match(/await storyText\("prompt"/g)||[]).length,2);
  }
});

test("literary cast is not capped at four, while scenes remain capped at three",()=>{
  assert.match(ui,/selectedCastIds.length\} selecionados · até 3 por cena/);
  assert.doesNotMatch(ui,/selectedCastIds.length >= 4/);
  assert.match(edge,/Distribua TODOS os personagens selecionados/);
  assert.doesNotMatch(edge,/words<10/);
  assert.doesNotMatch(edge,/14–22 palavras/);
});

test("partial adaptation keeps accepted scenes and resumes only gaps",()=>{
  assert.match(edge,/if\(!locked.size\)/);
  assert.match(edge,/lockedScenes:\[\.\.\.locked\]/);
  assert.match(edge,/validated:false/);
  assert.match(ui,/savedScenes:working.scenes/);
  assert.match(ui,/Cenas válidas salvas/);
  assert.match(ui,/Produzir a partir da cena/);
  assert.match(ui,/Próximo vídeo pendente/);
});

test("automatic continuation persists progress before retry and stops on stagnation",()=>{const fn=ui.split("async function generateLiteraryScenes")[1].split("async function approveLiteraryScript")[0];assert.match(fn,/pass<maxPasses/);assert.match(fn,/Math.ceil\(totalScenes\/YOUTUBE_BLOCK_SIZE\)\+2/);assert.match(fn,/ready\(working\)<=before/);assert.match(fn,/stopSceneQueue.current/);assert.ok(fn.indexOf("setProject(working)")<fn.indexOf("retomando automaticamente"));});
