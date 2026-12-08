import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../supabase/functions/ytc-automate-pair/index.ts", import.meta.url), "utf8");
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}});
const loadHandler = new Function("require", "Deno", "fetch", "exports", outputText);
const key = "a".repeat(64);
const keyHash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))).toString("hex");
const jobId = "12345678-1234-4123-8123-123456789abc";
const otherId = "12345678-1234-4123-8123-123456789abd";
const details = {error_code: "YTC_GENERATION_FAILED", message: "Falha na geração. Revise o prompt e as imagens."};
const mp4 = new Uint8Array([0, 0, 0, 12, 102, 116, 121, 112, 0, 0, 0, 0]);

function fixture(overrides = {}) {
  const job = {id: jobId, user_id: "owner", status: "processing", video_path: null,
    error_code: null, error_message: null, last_heartbeat_at: null, ...overrides};
  const other = {...job, id: otherId, user_id: "another-owner"};
  const rows = {
    mv_ytc_imports: [job, other],
    mv_ytc_devices: [{key_hash: keyHash, user_id: "owner", revoked_at: null}],
  };
  const uploads = new Map();
  const client = {
    from(table) {
      let candidates = rows[table];
      let update;
      let columns;
      const query = {
        select(value) { columns = value.split(","); return query; },
        eq(column, value) { candidates = candidates.filter(row => row[column] === value); return query; },
        is(column, value) { return query.eq(column, value); },
        in(column, values) { candidates = candidates.filter(row => values.includes(row[column])); return query; },
        update(values) { update = values; return query; },
        async maybeSingle() {
          const row = candidates[0];
          if (!row) return {data: null};
          if (update) Object.assign(row, update);
          return {data: Object.fromEntries(columns.map(column => [column, row[column]]))};
        },
      };
      return query;
    },
    storage: {from(bucket) {
      assert.equal(bucket, "mv-story-clips");
      return {async upload(path, bytes, options) {
        assert.equal(options.upsert, false);
        uploads.set(path, bytes);
        return {};
      }};
    }},
  };
  let handler;
  loadHandler(() => ({createClient: () => client}), {
    env: {get: name => name === "MV_YTC_TRANSCODE_URL" ? "https://test.modal.run/normalize" : "test"},
    serve: callback => { handler = callback; },
  }, async () => new Response(mp4, {headers: {"x-video-codecs": "h264,aac"}}), {});
  const url = "https://example.test/ytc-automate-pair";
  const post = (body, deviceKey = key) => handler(new Request(url, {
    method: "POST", headers: {"content-type": "application/json", "x-ytc-device-key": deviceKey},
    body: JSON.stringify(body),
  }));
  const stop = (fields = {}, deviceKey = key) => post({action: "robot_stopped", job_id: jobId, ...fields}, deviceKey);
  const upload = () => handler(new Request(url, {method: "POST", headers: {
    "content-type": "video/mp4", "x-ytc-device-key": key, "x-ytc-job-id": jobId,
  }, body: mp4}));
  return {job, other, stop, post, upload, uploads};
}

test("robot_stopped persiste a falha específica uma única vez", async () => {
  const {job, other, stop} = fixture();
  const response = await stop(details);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, job_id: jobId, status: "failed"});
  assert.equal((await stop({...details, message: "Mensagem atrasada"})).status, 200);
  assert.equal((await stop()).status, 200);
  assert.equal(job.status, "failed");
  assert.equal(job.error_code, details.error_code);
  assert.equal(job.error_message, details.message);
  assert.equal(other.status, "processing");
});

test("robot_stopped antigo continua aceito sem detalhes", async () => {
  const {job, stop} = fixture({status: "awaiting_upload"});
  assert.equal((await stop()).status, 200);
  assert.equal(job.status, "failed");
  assert.equal(job.error_code, null);
  assert.equal(job.error_message, null);
});

test("rejeita detalhes inválidos, UUID inválido, job de outro dono e chave desconhecida", async () => {
  const {job, other, stop} = fixture();
  for (const invalid of [
    {error_code: details.error_code}, {...details, error_code: "invalid"},
    {...details, message: " "}, {...details, message: "a".repeat(301)}, {...details, message: "a\nb"},
  ]) assert.equal((await stop(invalid)).status, 400);
  assert.equal((await stop({...details, job_id: "inválido"})).status, 400);
  assert.equal((await stop({...details, job_id: otherId})).status, 404);
  assert.equal((await stop(details, "b".repeat(64))).status, 401);
  assert.equal(job.status, "processing");
  assert.equal(other.status, "processing");
});

test("heartbeat e upload continuam ativos e o retorno atrasado preserva o MP4 concluído", async () => {
  const {job, post, upload, uploads, stop} = fixture();
  const heartbeat = await post({action: "heartbeat", job_id: jobId});
  assert.equal((await heartbeat.json()).active, true);
  assert.ok(job.last_heartbeat_at);
  assert.equal((await upload()).status, 200);
  const path = job.video_path;
  assert.deepEqual(uploads.get(path), mp4);
  const response = await stop(details);
  assert.equal((await response.json()).status, "completed");
  assert.equal(job.status, "completed");
  assert.equal(job.video_path, path);
  assert.equal(job.error_code, null);
  assert.equal(job.error_message, null);
});

test("registro com vídeo existente permanece intacto mesmo com status ativo legado", async () => {
  const {job, stop} = fixture({video_path: "existing.mp4"});
  assert.equal((await stop(details)).status, 200);
  assert.equal(job.status, "processing");
  assert.equal(job.video_path, "existing.mp4");
  assert.equal(job.error_message, null);
});
