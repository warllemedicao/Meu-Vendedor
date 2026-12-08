import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source = readFileSync(new URL("../src/components/stories/YouTubeCreateScenePanel.tsx", import.meta.url), "utf8");
const settings = readFileSync(new URL("../src/app/configuracoes/page.tsx", import.meta.url), "utf8");

test("YouTube Create mantém miniatura 9:16 e progresso identificado como estimado", () => {
  assert.match(source, /role="progressbar"/);
  assert.match(source, /animate-pulse/);
  assert.match(source, /blur-xl/);
  assert.match(source, /aria-valuenow=\{percent\}/);
  assert.match(source, /estimado/);
  assert.match(source, /GERAR/);
});

test("GERAR envia o prompt da cena e imagens privadas para a tarefa Automate", () => {
  assert.match(source, /mv-story-images/);
  assert.match(source, /imagePaths\[i\]/);
  assert.match(source, /mv-ytc/);
  assert.match(source, /ytc-automate-pair/);
  assert.match(source, /action:"prepare"/);
  assert.match(source, /prompt:prompt\.trim\(\),images:files/);
  assert.doesNotMatch(source, /X-Lab-Token|trycloudflare|\/api\/prepare-scene/);
});

test("Associa apenas um MP4 concluído à cena correta sem duplicar o upload", () => {
  assert.match(source, /mv_ytc_imports/);
  assert.match(source, /result\.status === "failed"/);
  assert.match(source, /result\.status !== "completed"/);
  assert.match(source, /mv_story_clips/);
  assert.match(source, /scene_number:sceneNumber/);
  assert.match(source, /storage_path:result\.video_path/);
  assert.match(source, /await onSaved\(\)/);
  assert.match(source, /window\.localStorage\.setItem\(jobKey/);
  assert.doesNotMatch(source, /X-Lab-Token|upload_token|device_key/);
});

test("Configurações não mostra mais o painel do Android Automate", () => {
  assert.doesNotMatch(settings, /YouTubeCreateAutomateSettings/);
});

test("Falha libera GERAR e exibe a mensagem somente na cena associada ao job", () => {
  assert.match(source, /const jobKey = .*ownerId.*projectId.*sceneNumber/);
  assert.match(source, /\.select\("id,status,video_path,error_message"\)\.eq\("user_id",ownerId\)\s*\.eq\("id",jobId\)/);
  assert.match(source, /if \(disposed\) return;[\s\S]*if \(result\.id !== jobId\) return;/);
  const failed = source.split('if (result.status === "failed") {')[1].split('return;')[0];
  assert.match(failed, /window\.localStorage\.removeItem\(jobKey\)/);
  assert.match(failed, /setJobId\(""\)/);
  assert.match(failed, /setPercent\(0\)/);
  assert.match(failed, /setPhase\("idle"\)/);
  assert.match(failed, /setFailure\(result\.error_message\?\.trim\(\) \|\| "Processo interrompido/);
  assert.match(source, /failure && !clipUrl && <p .*role="alert">\{failure\}/);
});

test("Servidor aceita interrupção somente do dispositivo pareado e preserva vídeo concluído", () => {
  const endpoint=readFileSync(new URL("../supabase/functions/ytc-automate-pair/index.ts", import.meta.url),"utf8");
  assert.match(endpoint, /robot_stopped/);
  assert.match(endpoint, /x-ytc-device-key/);
  assert.match(endpoint, /\.eq\("user_id",device\.user_id\)/);
  assert.match(endpoint, /\.in\("status",\["awaiting_upload","processing"\]\)\.is\("video_path",null\)/);
  assert.match(endpoint, /status:"failed"/);
});

test("MP4 do Automate exige job_id explícito e tarefa em processamento, sem criar órfão", () => {
  const endpoint=readFileSync(new URL("../supabase/functions/ytc-automate-pair/index.ts",import.meta.url),"utf8");
  assert.match(endpoint, /if \(!jobId \|\| !UUID\.test\(jobId\)\) return json\(400,\{error:"invalid_or_missing_job_id"\}\)/);
  assert.match(endpoint, /const queryJob = new URL\(req\.url\)\.searchParams\.get\("job_id"\)/);
  assert.match(endpoint, /headerJob && queryJob !== null && headerJob !== queryJob/);
  assert.match(endpoint, /job_id_mismatch/);
  assert.match(endpoint, /deviceMode \? job\.status === "processing"/);
  assert.doesNotMatch(endpoint, /active\[0\]\.id/);
  assert.doesNotMatch(endpoint, /insert\(\{user_id:device\.user_id,status:"awaiting_upload"\}\)/);
});

test("GET do Automate exige ID para reivindicar somente a tarefa solicitada", () => {
  const endpoint=readFileSync(new URL("../supabase/functions/ytc-automate-pair/index.ts",import.meta.url),"utf8");
  assert.match(endpoint, /const requestedJob = target\.searchParams\.get\("job_id"\)/);
  assert.match(endpoint, /\(!peek && !requestedJob\)/);
  assert.match(endpoint, /pendingQuery = pendingQuery\.eq\("id",requestedJob\)/);
  assert.match(endpoint, /\.eq\("id",pending\.id\)\.eq\("user_id",device\.user_id\)/);
  assert.match(endpoint, /\.eq\("status","awaiting_upload"\)\.is\("video_path",null\)\.select\("id"\)/);
});

test("Cena libera GERAR quando uma tarefa antiga já foi limpa", () => {
  assert.match(source, /if \(!data\) \{/);
  assert.match(source, /Tarefa antiga encerrada/);
  assert.match(source, /window\.localStorage\.removeItem\(jobKey\)/);
});

test("MP4 é normalizado para H264/AAC antes de ser salvo no Supabase", () => {
  const endpoint=readFileSync(new URL("../supabase/functions/ytc-automate-pair/index.ts", import.meta.url),"utf8");
  assert.match(endpoint, /MV_YTC_TRANSCODE_URL/);
  assert.match(endpoint, /MV_YTC_TRANSCODE_SECRET/);
  assert.match(endpoint, /video_normalizer_not_configured/);
  assert.match(endpoint, /response\.headers\.get\("x-video-codecs"\) !== "h264,aac"/);
  assert.match(endpoint, /\.upload\(path, normalized,/);
  assert.match(endpoint, /video_size: normalized\.length/);
  assert.doesNotMatch(endpoint, /\.upload\(path, bytes,/);
});

test("Normalizador H264 não altera robô Google Flow ou Automate", () => {
  const python=readFileSync(new URL("../executors/ytc_transcode/modal_app.py", import.meta.url),"utf8");
  assert.match(python, /meu-vendedor-ytc-transcode/);
  assert.match(python, /MV_YTC_TRANSCODE_SECRET/);
  assert.match(python, /"libx264"/);
  assert.match(python, /"aac"/);
  assert.match(python, /"yuv420p"/);
  assert.match(python, /"ffprobe"/);
  assert.match(python, /"h264"/);
});
