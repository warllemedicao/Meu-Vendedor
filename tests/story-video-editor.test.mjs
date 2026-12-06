import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const studio = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const editor = readFileSync(new URL("../src/components/stories/StoryVideoEditor.tsx", import.meta.url), "utf8");
const helpers = readFileSync(new URL("../src/lib/stories/video-editor.ts", import.meta.url), "utf8");

test("YouTube Create and Flow advance only after a completed scene clip is persisted", () => {
  assert.match(studio, /clipSavedRef\.current = async \(projectId: string, sceneNumber: number\) =>/);
  assert.match(studio, /await refreshStoryClips\(projectId\)/);
  assert.match(studio, /flowCurrentProjectRef\.current !== projectId \|\| visibleSceneRef\.current !== sceneNumber/);
  assert.match(studio, /selectWorkbenchScene\(sceneNumber \+ 1\)/);
  assert.match(studio, /onSaved=\{\(\) => clipSavedRef\.current\(project\.id, s\.number\)\}/);
  assert.match(studio, /void clipSavedRef\.current\(data\.projectId, data\.sceneNumber\)/);
  assert.match(studio, /setVideoEditorOpen\(true\)/);
});

test("video completion unlocks Next scene without requiring copy prompt", () => {
  assert.match(studio, /!storyClips\[s\.number\] && copiedScenePrompt !== promptKey/);
  assert.match(studio, /Próxima cena — Cena \{s\.number \+ 1\}/);
  assert.match(studio, /!storyClips\[s\.number\] && copiedScenePrompt !== promptKey\(s\.number, chosenPlatform\)/);
});

test("montage editor orders original private clips and does not alter Storage", () => {
  assert.match(studio, /Editor de vídeo · Montar cenas/);
  assert.match(studio, /<StoryVideoEditor/);
  assert.match(editor, /const available = useMemo\(\(\) => orderedStoryClips\(clips, sceneCount\)/);
  assert.match(editor, /moveTimelineScene\(effectiveOrder, clip\.sceneNumber, -1\)/);
  assert.match(editor, /moveTimelineScene\(effectiveOrder, clip\.sceneNumber, 1\)/);
  assert.match(editor, /client\.storage\.from\("mv-story-clips"\)\.download\(clip\.storagePath\)/);
  assert.doesNotMatch(editor, /storage\.from\("mv-story-clips"\)\.remove\(/);
  assert.doesNotMatch(editor, /storage\.from\("mv-story-clips"\)\.upload\(/);
  assert.match(editor, /Unir cenas e exportar MP4/);
  assert.match(editor, /onEnded=\{\(\) => setPreviewIndex/);
});

test("editor records 720x1280 MP4 with original audio, not a renamed WebM", () => {
  assert.match(helpers, /video\/mp4;codecs=avc1\.42E01E,mp4a\.40\.2/);
  assert.match(helpers, /return options\.find\(isSupported\) \|\| null/);
  assert.doesNotMatch(helpers, /video\/webm/);
  assert.match(editor, /new AudioContext\(\{ sampleRate: 48000 \}\)/);
  assert.match(editor, /source\.connect\(destination\)/);
  assert.match(editor, /canvas\.captureStream\(30\)/);
  assert.match(editor, /new MediaRecorder\(stream/);
  assert.match(editor, /movie\.type\.startsWith\("video\/mp4"\)/);
  assert.match(editor, /download=\{"historia-" \+ projectId\.slice\(0,8\) \+ "\.mp4"\}/);
  assert.match(editor, /STORY_EDITOR_MAX_INPUT_BYTES/);
});


test("timeline exposes individual clip deletion through the existing scoped handler", () => {
  assert.ok(studio.includes('onDeleteClip={deleteStoryClip}'));
  assert.ok(studio.includes('deletingDisabled={busy}'));
  assert.ok(editor.includes('Excluir vídeo da cena '));
  assert.ok(editor.includes('await onDeleteClip(scene)'));
  assert.ok(editor.includes('disabled={busy || deletingDisabled || deletingScene !== null}'));
  assert.ok(editor.includes('setFinishedUrl(""); setStatus(""); setProgress(0)'));
  assert.ok(studio.includes('.eq("scene_number", sceneNumber).eq("storage_path", clip.storage_path)'));
});
