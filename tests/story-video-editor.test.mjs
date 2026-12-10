import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { temporaryStoryVideoStorage } from "../src/lib/stories/video_editor/storage.ts";

const studio = readFileSync(new URL("../src/components/stories/StoriesStudio.tsx", import.meta.url), "utf8");
const editor = readFileSync(new URL("../src/components/stories/StoryTimelineEditor.tsx", import.meta.url), "utf8");
const library = readFileSync(new URL("../src/lib/stories/video_editor/drive-library.ts", import.meta.url), "utf8");

test("YouTube Create and Flow open the editor with the persisted scene", () => {
  const completion = studio.slice(studio.indexOf("clipSavedRef.current = async"), studio.indexOf("async function openFlowViewer"));
  assert.match(completion, /const clips = await refreshStoryClips\(projectId\)/);
  assert.match(completion, /clips\?\.find\(item => item\.scene_number === sceneNumber\)/);
  assert.match(completion, /if \(clip\) await transferSceneToEditor\(projectId, clip\)/);
  assert.doesNotMatch(completion, /selectWorkbenchScene/);
  assert.match(studio, /onSaved=\{\(\) => clipSavedRef\.current\(project\.id, s\.number\)\}/);
  assert.match(studio, /void clipSavedRef\.current\(data\.projectId, data\.sceneNumber\)/);
  const transfer = studio.slice(studio.indexOf("async function transferSceneToEditor"), studio.indexOf("async function downloadStoryClip"));
  assert.match(transfer, /setVideoEditorOpen\(true\)/);
  assert.match(transfer, /exportStoryClip\(projectId, user\.id, clip\.storage_path, clip\.scene_number\)/);
  assert.match(transfer, /setEditorImports/);
  assert.match(editor, /await addAsset\(item, undefined, true\)/);
});

test("video completion unlocks Next scene without requiring copy prompt", () => {
  assert.match(studio, /!storyClips\[s\.number\] && copiedScenePrompt !== promptKey/);
  assert.match(studio, /Próxima cena — Cena \{s\.number \+ 1\}/);
  assert.match(studio, /!storyClips\[s\.number\] && copiedScenePrompt !== promptKey\(s\.number, chosenPlatform\)/);
});

test("Histórias abre o editor novo e importa cenas gravadas sem excluir os originais", () => {
  assert.match(studio, /<StoryTimelineEditor/);
  assert.doesNotMatch(studio, /<StoryVideoEditor|Abrir montagem anterior/);
  assert.match(studio, /Exportar para o editor/);
  assert.match(editor, /Cenas gravadas/);
  assert.match(editor, /Exportar MP4/);
  assert.match(editor, /Importar montagem anterior/);
  assert.doesNotMatch(library, /\.remove\(/);
  assert.ok(studio.includes('.eq("scene_number", sceneNumber).eq("storage_path", clip.storage_path)'));
});

test("private source adapter renews signed links independently of original reads", async () => {
  const calls = [];
  const source = new Blob(["video"], { type: "video/mp4" });
  const storage = temporaryStoryVideoStorage({
    async createSignedUrl(path, ttl) {
      calls.push({ path, ttl });
      return { data: { signedUrl: "signed-" + calls.length }, error: null };
    },
    async download(path) {
      calls.push({ path });
      return { data: source, error: null };
    },
  }, "owner");

  assert.equal(await storage.preview("other/file.mp4"), null);
  await assert.rejects(storage.read("other/file.mp4"), /biblioteca privada/);
  assert.deepEqual(calls, []);
  assert.equal(await storage.preview("owner/file.mp4"), "signed-1");
  assert.equal(await storage.preview("owner/file.mp4"), "signed-2");
  assert.equal(await storage.read("owner/file.mp4"), source);
  assert.deepEqual(calls, [
    { path: "owner/file.mp4", ttl: 600 },
    { path: "owner/file.mp4", ttl: 600 },
    { path: "owner/file.mp4" },
  ]);
});

test("the montage migration isolates edits by both user and story ownership", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select current_setting('app.user_id')::uuid $$;
      create table public.mv_story_projects (id uuid primary key, user_id uuid not null);
      grant select on public.mv_story_projects to authenticated;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
      insert into public.mv_story_projects values
        ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000022', '00000000-0000-0000-0000-000000000002');
    `);
    await db.exec(readFileSync(new URL("../supabase/migrations/20261209014855_story_video_editor_projects.sql", import.meta.url), "utf8"));
    const owner = "00000000-0000-0000-0000-000000000001";
    const otherOwner = "00000000-0000-0000-0000-000000000002";
    const project = "00000000-0000-0000-0000-000000000011";
    const otherProject = "00000000-0000-0000-0000-000000000022";
    const upsert = "insert into public.mv_story_video_edits values ($1, $2, $3) on conflict (project_id) do update set edit = excluded.edit";
    await db.exec("set role authenticated");
    await db.query("select set_config('app.user_id', $1, false)", [owner]);
    await db.query(upsert, [project, owner, '{"order":[1,2]}']);
    await db.query(upsert, [project, owner, '{"order":[2,1]}']);
    assert.deepEqual((await db.query("select edit from public.mv_story_video_edits")).rows, [{ edit: { order: [2, 1] } }]);
    await assert.rejects(db.query(upsert, [otherProject, owner, "{}"]), /row-level security/);
    await db.query("select set_config('app.user_id', $1, false)", [otherOwner]);
    assert.deepEqual((await db.query("select edit from public.mv_story_video_edits")).rows, []);
    await assert.rejects(db.query(upsert, [project, otherOwner, "{}"]), /row-level security/);
  } finally {
    await db.close();
  }
});

test("clips use validated non-destructive cuts and handle changed source duration", async () => {
  const { playbackRange, sanitizeTrim } = await import("../src/lib/stories/video_editor/trim.ts");
  assert.equal(sanitizeTrim({ start: -1, end: 4 }), null);
  assert.equal(sanitizeTrim({ start: 4, end: 4.01 }), null);
  assert.equal(sanitizeTrim({ start: 0, end: Infinity }), null);
  assert.deepEqual(playbackRange(8, { start: 1.25, end: 3.5 }), { start: 1.25, end: 3.5 });
  assert.deepEqual(playbackRange(2, { start: 1, end: 3.5 }), { start: 1, end: 2 });
  assert.deepEqual(playbackRange(1, { start: 1, end: 3.5 }), { start: 0, end: 1 });
});
