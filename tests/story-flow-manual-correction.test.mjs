import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const ui=readFileSync(new URL("../src/components/stories/StoriesStudio.tsx",import.meta.url),"utf8");
test("approved Flow scenes allow manual correction without resetting approval or deleting video",()=>{
 const fn=ui.split("async function saveFlowSceneCorrection")[1].split("function updateScene")[0];
 assert.match(fn,/flowSpeechBudget/);assert.match(fn,/flowDirection: undefined/);assert.match(fn,/eq\("updated_at",row.updated_at\)/);assert.match(fn,/eq\("platform","google-flow"\)/);assert.doesNotMatch(fn,/status:\s*"draft"|mv-story-clips|setYoutubeReadyScene/);
 assert.match(ui,/saveFlowSceneCorrection\(s.number\)/);
 const update=ui.split("function updateScene")[1].split("async function changeCharacterInScene")[0];assert.match(update,/productionPlatform === "google-flow"/);
 const form=ui.split('aria-controls={"story-fields-"')[1].split('Salvar roteiro desta cena')[0];assert.match(form,/productionPlatform !== "youtube-create" && project.narrative_plan\?\.productionPlatform !== "google-flow"/);
});
