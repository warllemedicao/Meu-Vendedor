import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const studio = new URL('../src/components/stories/StoriesStudio.tsx', import.meta.url);
const flowUtil = new URL('../src/lib/stories/flow-video.ts', import.meta.url);
const edge = new URL('../supabase/functions/story-flow-scene/index.ts', import.meta.url);
const schema = new URL('../supabase/migrations/20261124140000_story_flow_jobs.sql', import.meta.url);

test('HIST_FLOW scenes start without viewer and show compact GERAR/9:16 video', async () => {
  const s = await readFile(studio, 'utf8');
  assert.match(s, /Iniciar navegador do Flow/);
  assert.match(s, /action: "start-hidden"/);
  assert.match(s, /Continuar: preparar prompt/);
  assert.match(s, /action: "generate-scene"/);
  assert.match(s, />\s*GERAR\s*</);
  assert.match(s, /role="progressbar"/);
  assert.match(s, /h-44 w-\[99px\]/);
  assert.match(s, /flowEstimatedPercent\(flowJob\)/);
  assert.match(s, /prepareFlowReferenceImages\(orderedReferences/);
  assert.match(s, /action: "finish-scene"/);
  assert.match(s, /\.upload\(storagePath, new Blob/);
  assert.match(s, /downloadStoryClip\(s.number\)/);
  assert.match(s, /deleteStoryClip\(s.number\)/);
});

test('referenced images keep scene-defined 1->2->3 order and no fake completion', async () => {
  const studioCode = await readFile(studio, 'utf8');
  const helper = await readFile(flowUtil, 'utf8');
  assert.match(studioCode, /orderedFlowCast\(scene.characters,project.characters,true\)/);
  assert.match(studioCode, /flowCharacterMapping\(orderedReferences\)/);
  assert.match(helper, /for \(const \[index, ref\] of references.entries\(\)\)/);
  assert.match(helper, /if \(job.status === "completed"\) return 100/);
  assert.match(helper, /Math.min\(94/);
});

test('Edge validates project/scene, makes one active job, and persists only own video', async () => {
  const s = await readFile(edge, 'utf8');
  const sql = await readFile(schema, 'utf8');
  assert.match(s, /auth\.getUser\(auth\)/);
  assert.match(s, /\.eq\("id", payload.projectId\)\.eq\("user_id", user.id\)/);
  assert.match(s, /action: "video-file"/);
  assert.match(s, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(s, /scene_video_not_saved/);
  assert.match(s, /scene-finish/);
  assert.match(sql, /create unique index if not exists mv_story_flow_single_active_user/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /grant select on public\.mv_story_flow_jobs to authenticated/);
});

test('Manual ENCERRAR closes the Histórias Chrome and acknowledges only failed jobs', async () => {
  const studioCode = await readFile(studio, 'utf8');
  const backend = await readFile(edge, 'utf8');
  assert.match(studioCode, /async function closeFlowAfterError\(\)/);
  assert.match(studioCode, /action: "close-after-error", jobId/);
  assert.match(studioCode, /data\?\.closed !== true/);
  assert.match(studioCode, /flowDismissedJobIdRef\.current = jobId/);
  assert.match(studioCode, /flowDismissedJobIdRef\.current = data\.jobId/);
  assert.match(studioCode, /flowClosing \? "Encerrando\.\.\." : "ENCERRAR"/);
  assert.match(backend, /if \(action === "close-after-error"\)/);
  assert.match(backend, /\["failed", "closing_failed"\]\.includes\(job\.status\)/);
  assert.match(backend, /await modal\("disconnect"/);
  assert.match(backend, /await modal\("status"/);
  assert.match(backend, /stopped\.active !== false/);
  assert.match(backend, /if \(job.status === "closing_failed"\)/);
  assert.match(backend, /\.update\(\{ status: "failed", updated_at:/);
  assert.match(backend, /Preserve the original error_code/);
  assert.match(backend, /if \(updateError \|\| !updated\)/);
  assert.match(backend, /Preserve the original error_code/);
});

test('Histórias hides historical failures per visit and shows same Chrome and phase logs', async () => {
  const s = await readFile(studio, 'utf8');
  const p = await readFile(flowUtil, 'utf8');
  const backend = await readFile(edge, 'utf8');
  assert.match(s, /flowStartedThisVisitRef/);
  assert.match(s, /if \(data\.status === "failed"\)/);
  assert.match(s, /flowDismissedJobIdRef\.current = data\.jobId/);
  assert.match(s, /Treinamento interrompido e Chrome encerrado/);
  assert.match(s, /action: "status"/);
  assert.match(s, /"hist-flow-browser", \{ body: \{ action: "start" \} \}/);
  assert.match(s, /<HistoryFlowChromeFrame src={flowViewerUrl} \/>/);
  assert.match(s, /Mostrar navegador e logs \(temporário\)/);
  assert.match(s, /addFlowLog\("Enviando comando ao Supabase/);
  assert.match(s, /addFlowLog\("MP4 persistido/);
  assert.match(p, /job\.status === "starting"/);
  assert.match(p, /job\.status === "downloading"/);
  assert.match(p, /job\.status === "saving"/);
  assert.match(p, /Math\.min\(82/);
  assert.match(backend, /flow_generate_button_unverified/);
});

test('Histórias uses the same trusted Modal viewer host regex as Redes', async () => {
  const studioCode = await readFile(studio, 'utf8');
  const redesCode = await readFile(new URL('../src/components/auth/FlowBrowserAccounts.tsx', import.meta.url), 'utf8');
  const pick = code => code.match(/\/\^\(\[a-z0-9-\]\+.*?\$\/\.test\(url\.hostname\)/)?.[0];
  assert.ok(pick(studioCode), 'Histórias must validate the Modal viewer host');
  assert.equal(pick(studioCode), pick(redesCode), 'Use exactly the same host allowlist as Redes');
  const hostname = 'proelite-gil4--meu-vendedor-historia-flow-gateway.us-east.modal.run';
  const regex = /^([a-z0-9-]+\.)+(modal\.run|modal\.host)$/;
  assert.equal(regex.test(hostname), true);
  assert.equal(regex.test('malicious-modal.run.evil.invalid'), false);
  assert.equal(regex.test('example.com'), false);
});

test('Redes and Histórias render one identical shared 1280x800-scaled Chrome frame', async () => {
  const redes = await readFile(new URL('../src/components/auth/FlowBrowserAccounts.tsx', import.meta.url), 'utf8');
  const stories = await readFile(studio, 'utf8');
  const shared = await readFile(new URL('../src/components/auth/HistoryFlowChromeFrame.tsx', import.meta.url), 'utf8');
  assert.match(redes, /<HistoryFlowChromeFrame src={viewUrl} \/>/);
  assert.match(stories, /<HistoryFlowChromeFrame src={flowViewerUrl} \/>/);
  assert.match(shared, /min-w-0 w-full overflow-hidden rounded-lg border border-border/);
  assert.match(shared, /block aspect-\[8\/5\] w-full border-0/);
  assert.match(shared, /referrerPolicy="no-referrer"/);
  assert.match(shared, /1280×800/);
  const nativeChrome = await readFile(new URL('../executors/historia_flow/app.py', import.meta.url), 'utf8');
  assert.match(nativeChrome, /--window-size=1280,800/);
  assert.doesNotMatch(redes, /<iframe/);
  assert.doesNotMatch(stories, /<iframe/);
});

test('Opening Historia Flow is independent of previous jobs and does not close Chrome', async () => {
  const studioCode = await readFile(studio, 'utf8');
  const backend = await readFile(edge, 'utf8');
  const modal = await readFile(new URL('../executors/historia_flow/compat_control.py', import.meta.url), 'utf8');
  const startUi = studioCode.split('async function startFlowHidden()')[1]?.split('async function closeFlowAfterError()')[0] || '';
  const startEdge = backend.split('if (action === "start-hidden")')[1]?.split('if (action === "generate-scene")')[0] || '';
  const modalStart = modal.split('if action in ("start", "start-hidden"):')[1]?.split('if action in ("disconnect", "save"):')[0] || '';
  assert.doesNotMatch(startUi, /FLOW_JOB_ACTIVE/);
  assert.doesNotMatch(startEdge, /modal\("disconnect"|status === "closing_failed"|return ok\(\{ error: "scene_generation_active"/);
  assert.doesNotMatch(modalStart, /scene_generation_active/);
  assert.match(startEdge, /modal\("start-hidden"/);
  assert.match(backend, /mv_story_flow_jobs/);
  const oldFailure = studioCode.split('if (data.status === "failed")')[1]?.split('if (FLOW_JOB_ACTIVE.has(data.status)')[0] || '';
  assert.doesNotMatch(oldFailure, /setFlowReady\(false\)|setFlowViewerUrl\(" "\)|setFlowViewerUrl\(""\)/);
});
