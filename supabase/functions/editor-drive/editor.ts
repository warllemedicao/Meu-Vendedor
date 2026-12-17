import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.0";
import { driveFileId } from "./upload.ts";

const chunkBytes = 4 * 1024 * 1024;
const maxBytes = 1_000_000_000;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const mimePattern = /^(?:video\/(?:mp4|quicktime|webm|x-matroska|x-msvideo|mpeg|ogg|3gpp|x-m4v)|audio\/(?:mpeg|mp4|aac|ogg|wav|x-wav|webm|flac))$/;
const google = "https://www.googleapis.com";
const mediaTable = "mv_story_editor_media";
const jobsTable = "mv_story_editor_jobs";
const visibleMedia = "id,name,mime,bytes,source,source_path,drive_id,ready_at";

type Json = (data: object, status?: number) => Response;
type Values = Record<string, unknown>;
type Media = {
  id: string; name: string; mime: string; bytes: number; source: string;
  drive_id: string; upload_cipher: string | null; ready_at: string | null;
};
type Job = { id: string; user_id: string; project_id: string; media_ids: string[]; status: string; created_at: string };
type Context = {
  admin: SupabaseClient;
  token: (user: string) => Promise<string | null>;
  reserve: (access: string) => Promise<string>;
  seal: (value: string, id: string) => Promise<string>;
  open: (value: string, id: string) => Promise<unknown>;
  hash: (value: string) => Promise<string>;
  random: () => string;
  callback: string;
  rendererUrl: string;
  rendererSecret: string;
  json: Json;
};

class EditorError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function id(value: unknown) {
  if (typeof value !== "string" || !uuid.test(value)) throw new EditorError("Identificador inválido.");
  return value;
}

function requiredMedia(value: unknown) {
  if (typeof value !== "string" || !mimePattern.test(value)) throw new EditorError("Formato de mídia não aceito.");
  return value;
}

function uploadLocation(value: unknown) {
  if (typeof value !== "string") throw new EditorError("Sessão de upload inválida.", 502);
  const url = new URL(value);
  if (![google, "https://content.googleapis.com"].includes(url.origin) || url.username || url.password ||
      url.pathname !== "/upload/drive/v3/files" || !url.searchParams.get("upload_id")) {
    throw new EditorError("Sessão de upload inválida.", 502);
  }
  return url;
}

function requestGoogle(resource: string | URL, init: RequestInit = {}) {
  return fetch(resource, { ...init, redirect: "manual", signal: AbortSignal.timeout(65_000) });
}

async function access(ctx: Context, user: string) {
  const token = await ctx.token(user);
  if (!token) throw new EditorError("Conecte o Google Drive em Conta e conexões.", 409);
  return token;
}

async function checkProject(ctx: Context, user: string, project: string) {
  const { data, error } = await ctx.admin.from("mv_story_projects").select("id")
    .eq("id", project).eq("user_id", user).maybeSingle();
  if (error) throw error;
  if (!data) throw new EditorError("Roteiro indisponível.", 404);
}

async function getMedia(ctx: Context, user: string, project: string, mediaId: string) {
  const { data, error } = await ctx.admin.from(mediaTable).select("*")
    .eq("id", mediaId).eq("user_id", user).eq("project_id", project).maybeSingle();
  if (error) throw error;
  return data as Media | null;
}

async function uploadState(ctx: Context, row: Media) {
  if (row.ready_at) return { id: row.id, offset: row.bytes, done: true, driveId: row.drive_id };
  if (!row.upload_cipher) throw new EditorError("Sessão expirada. Inicie o envio novamente.", 410);
  const location = uploadLocation(await ctx.open(row.upload_cipher, row.id));
  const probe = await requestGoogle(location, {
    method: "PUT", headers: { "Content-Range": "bytes */" + row.bytes }, body: new Uint8Array(),
  });
  return acknowledge(ctx, row, probe);
}

async function acknowledge(ctx: Context, row: Media, response: Response) {
  if (response.status === 308) {
    const range = /^bytes=0-(\d+)$/.exec(response.headers.get("range") ?? "");
    const offset = range ? Number(range[1]) + 1 : 0;
    if (offset >= row.bytes || offset % (256 * 1024)) throw new EditorError("O Drive retornou uma posição de envio inválida.", 502);
    return { id: row.id, offset, done: false };
  }
  if (response.status === 404 || response.status === 410) throw new EditorError("A sessão de envio expirou.", 410);
  if (!response.ok) throw new EditorError("O Drive não confirmou o envio. Verifique a conexão e a cota.", 502);
  const result = await response.json() as { id?: string };
  if (result.id !== row.drive_id) throw new EditorError("O Drive retornou um arquivo inesperado.", 502);
  const { error } = await ctx.admin.from(mediaTable).update({ ready_at: new Date().toISOString(), upload_cipher: null })
    .eq("id", row.id).eq("drive_id", row.drive_id);
  if (error) throw error;
  return { id: row.id, offset: row.bytes, done: true, driveId: row.drive_id };
}

async function startUpload(ctx: Context, user: string, project: string, input: Values, job?: Job) {
  const assetId = job?.id ?? id(input.assetId);
  const mime = job ? "video/mp4" : requiredMedia(input.mime);
  const name = String(input.name ?? "").trim().slice(0, 180);
  const bytes = input.bytes;
  if (!name || typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxBytes) {
    throw new EditorError("Escolha um arquivo de até 1 GB.");
  }
  const sourcePath = job ? null : input.sourcePath;
  let existing = await getMedia(ctx, user, project, assetId);
  if (typeof sourcePath === "string") {
    const { data, error } = await ctx.admin.from("mv_story_clips").select("storage_path")
      .eq("project_id", project).eq("user_id", user).eq("storage_path", sourcePath).maybeSingle();
    if (error) throw error;
    if (!data) throw new EditorError("Vídeo da cena indisponível.", 404);
    const prior = await ctx.admin.from(mediaTable).select("*").eq("user_id", user)
      .eq("project_id", project).eq("source_path", sourcePath).maybeSingle();
    if (prior.error) throw prior.error;
    existing = prior.data as Media | null ?? existing;
  }
  if (existing) {
    if (existing.bytes !== bytes || existing.mime !== mime) throw new EditorError("O arquivo mudou durante o envio.", 409);
    try {
      return await uploadState(ctx, existing);
    } catch (cause) {
      if (!(cause instanceof EditorError) || cause.status !== 410) throw cause;
    }
  }
  const token = await access(ctx, user);
  const driveId = existing?.drive_id ?? await ctx.reserve(token);
  const auth = { Authorization: "Bearer " + token };
  const created = await requestGoogle(google + "/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(bytes) },
    body: JSON.stringify({ id: driveId, name, mimeType: mime, appProperties: { project, editorAsset: existing?.id ?? assetId } }),
  });
  if (created.status === 409 && existing) {
    const file = await requestGoogle(google + "/drive/v3/files/" + driveId + "?fields=id,size,trashed,appProperties", { headers: auth });
    if (file.ok) {
      const metadata = await file.json() as { size?: string; trashed?: boolean; appProperties?: Record<string, string> };
      if (!metadata.trashed && Number(metadata.size) === bytes && metadata.appProperties?.editorAsset === existing.id) {
        return acknowledge(ctx, existing, Response.json({ id: driveId }));
      }
    }
  }
  if (!created.ok) throw new EditorError("Não foi possível iniciar o envio ao Drive.", 502);
  const rowId = existing?.id ?? assetId;
  const cipher = await ctx.seal(uploadLocation(created.headers.get("location")).href, rowId);
  const query = existing
    ? ctx.admin.from(mediaTable).update({ upload_cipher: cipher }).eq("id", rowId)
    : ctx.admin.from(mediaTable).insert({
      id: rowId, user_id: user, project_id: project, name, mime, bytes,
      source: job || input.rendered === true ? "render" : typeof sourcePath === "string" ? "scene" : "manual",
      source_path: typeof sourcePath === "string" ? sourcePath : null,
      drive_id: driveId, upload_cipher: cipher,
    });
  const { error } = await query;
  if (error) throw error;
  return { id: rowId, offset: 0, done: false };
}

async function receiveChunk(request: Request, ctx: Context, user: string, project: string, asset: string) {
  const row = await getMedia(ctx, user, project, asset);
  if (!row) throw new EditorError("Envio indisponível.", 404);
  if (row.ready_at) return uploadState(ctx, row);
  const start = Number(request.headers.get("x-editor-offset"));
  const size = Number(request.headers.get("x-editor-size"));
  if (!request.body || !Number.isSafeInteger(start) || !Number.isSafeInteger(size) || start < 0 ||
      start % (256 * 1024) || size <= 0 || size > chunkBytes || start + size > row.bytes ||
      (start + size < row.bytes && size % (256 * 1024))) throw new EditorError("Parte de upload inválida.");
  const reader = request.body.getReader();
  const bytes = new Uint8Array(size);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + length > size) {
        await reader.cancel();
        throw new EditorError("Parte maior que o tamanho informado.", 413);
      }
      bytes.set(value, length);
      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== size || !row.upload_cipher) throw new EditorError("Parte ou sessão inválida.");
  const location = uploadLocation(await ctx.open(row.upload_cipher, row.id));
  const result = await requestGoogle(location, {
    method: "PUT",
    headers: { "Content-Range": "bytes " + start + "-" + (start + size - 1) + "/" + row.bytes, "Content-Type": row.mime },
    body: bytes,
  });
  return acknowledge(ctx, row, result);
}

async function mediaBytes(ctx: Context, row: Media | null, user: string, origin: string) {
  if (!row?.ready_at || !driveFileId.test(row.drive_id)) throw new EditorError("Mídia não encontrada.", 404);
  const token = await access(ctx, user);
  const response = await requestGoogle(google + "/drive/v3/files/" + row.drive_id + "?alt=media", {
    headers: { Authorization: "Bearer " + token },
  });
  if (!response.ok || !response.body) throw new EditorError("Não foi possível ler o arquivo no Drive.", 502);
  return new Response(response.body, { headers: {
    "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store",
    "Access-Control-Allow-Origin": origin, Vary: "Origin", "X-Content-Type-Options": "nosniff",
  } });
}

export function editorError(cause: unknown, json: Json) {
  if (cause instanceof EditorError) return json({ error: cause.message }, cause.status);
  return json({ error: "Não foi possível concluir a operação do editor." }, 503);
}

export async function editorAction(request: Request, ctx: Context, user: string, input: Values, origin: string) {
  const action = input.action;
  const project = id(input.projectId);
  await checkProject(ctx, user, project);
  if (action === "editor_chunk") return ctx.json(await receiveChunk(request, ctx, user, project, id(input.assetId)));
  if (action === "editor_start_upload") return ctx.json(await startUpload(ctx, user, project, input));
  if (action === "editor_upload_state") {
    const row = await getMedia(ctx, user, project, id(input.assetId));
    if (!row) throw new EditorError("Envio indisponível.", 404);
    return ctx.json(await uploadState(ctx, row));
  }
  if (action === "editor_media") return mediaBytes(ctx, await getMedia(ctx, user, project, id(input.assetId)), user, origin);
  if (action === "editor_list") {
    const { data, error } = await ctx.admin.from(mediaTable).select(visibleMedia).eq("project_id", project)
      .eq("user_id", user).not("ready_at", "is", null).neq("source", "render").order("created_at").limit(300);
    if (error) throw error;
    return ctx.json({ items: data });
  }
  if (action === "editor_job") {
    let query = ctx.admin.from(jobsTable).select("id,status,progress,drive_id,created_at")
      .eq("user_id", user).eq("project_id", project);
    if (input.jobId !== undefined) query = query.eq("id", id(input.jobId));
    const { data, error } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return ctx.json({ job: data });
  }
  if (action === "editor_render" || action === "editor_auto_render") {
    if (!ctx.rendererUrl || !ctx.rendererSecret) throw new EditorError("Executor de vídeo ainda não configurado.", 503);
    const automatic = action === "editor_auto_render";
    const jobId = id(input.jobId);
    if (automatic) {
      const prior = await ctx.admin.from(jobsTable).select("id,status,progress,drive_id,created_at")
        .eq("id", jobId).eq("user_id", user).eq("project_id", project).maybeSingle();
      if (prior.error) throw prior.error;
      if (prior.data) return ctx.json({ job: prior.data });
      await access(ctx, user);
    }
    let clips = input.clips;
    if (automatic) {
      const { data: story, error: storyError } = await ctx.admin.from("mv_story_projects")
        .select("status,scenes,narrative_plan").eq("id", project).eq("user_id", user).single();
      if (storyError) throw storyError;
      const numbers = Array.isArray(story?.scenes) ? story.scenes.map((scene: {number: number}) => scene.number) : [];
      if (story?.status !== "approved" || story.narrative_plan?.productionPlatform !== "youtube-create" ||
          !numbers.length || numbers.length > 60 || !numbers.every((n: number, i: number) => n === i + 1))
        throw new EditorError("A montagem automática requer um roteiro YouTube Create aprovado e completo.");
      const { data: recorded, error: clipsError } = await ctx.admin.from("mv_story_clips")
        .select("id,scene_number,storage_path").eq("project_id", project).eq("user_id", user).order("scene_number");
      if (clipsError) throw clipsError;
      if (!recorded || recorded.length !== numbers.length || !recorded.every((clip: {scene_number: number; storage_path: string}, i: number) =>
        clip.scene_number === numbers[i] && typeof clip.storage_path === "string" && clip.storage_path.startsWith(user + "/")))
        throw new EditorError("Aguarde todos os vídeos das cenas antes de montar.", 409);
      clips = recorded.map((clip: {id: string}) => ({ assetId: clip.id, lane: "video" }));
    }
    if (!Array.isArray(clips) || !clips.length || clips.length > 120 || JSON.stringify(clips).length > 80_000 ||
        ![720, 1080].includes(Number(input.resolution))) throw new EditorError("Montagem inválida.");
    const mediaIds = [...new Set(clips.map(clip => id(clip?.assetId)))];
    if (!automatic) {
      const { data, error } = await ctx.admin.from(mediaTable).select("id").eq("user_id", user)
        .eq("project_id", project).in("id", mediaIds).not("ready_at", "is", null);
      if (error) throw error;
      if (data?.length !== mediaIds.length) throw new EditorError("Há arquivos indisponíveis na montagem.", 409);
    }
    const raw = ctx.random();
    const expired = await ctx.admin.from(jobsTable).update({ status: "failed" }).eq("user_id", user).eq("project_id", project)
      .in("status", ["queued", "rendering", "uploading"]).lt("created_at", new Date(Date.now() - 7_200_000).toISOString());
    if (expired.error) throw expired.error;
    const created = await ctx.admin.from(jobsTable).insert({
      id: jobId, user_id: user, project_id: project, token_hash: await ctx.hash(raw), media_ids: mediaIds, status: "queued",
    });
    if (created.error?.code === "23505") throw new EditorError("Já há uma renderização em andamento.", 409);
    if (created.error) throw created.error;
    try {
      const started = await fetch(ctx.rendererUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + ctx.rendererSecret },
        body: JSON.stringify({ callback: ctx.callback, token: raw, jobId, clips, resolution: input.resolution, ...(automatic ? { autoScenes: true } : {}) }),
      });
      if (!started.ok) throw new Error("Executor indisponível");
    } catch {
      await ctx.admin.from(jobsTable).update({ status: "failed" }).eq("id", jobId).eq("status", "queued");
      throw new EditorError("O executor de vídeo não respondeu.", 502);
    }
    return ctx.json({ job: { id: jobId, status: "queued", progress: 0 } }, 202);
  }
  throw new EditorError("Operação do editor inválida.");
}

export async function editorWorker(request: Request, ctx: Context, bearer: string) {
  const jobId = id(request.headers.get("x-editor-job"));
  const { data, error } = await ctx.admin.from(jobsTable).select("id,user_id,project_id,media_ids,status,created_at")
    .eq("id", jobId).eq("token_hash", await ctx.hash(bearer)).maybeSingle();
  if (error) throw error;
  const job = data as Job | null;
  if (!job || Date.now() - Date.parse(job.created_at) > 7_200_000 || job.status === "failed" || job.status === "done") {
    throw new EditorError("Sessão de renderização inválida.", 401);
  }
  const { user_id: user, project_id: project } = job;
  const action = request.headers.get("x-editor-worker");
  if (action === "scene_media") {
    const asset = id(request.headers.get("x-editor-asset"));
    if (!job.media_ids.includes(asset)) throw new EditorError("Cena fora da renderização.", 403);
    const { data: scene, error: sceneError } = await ctx.admin.from("mv_story_clips").select("storage_path")
      .eq("id", asset).eq("user_id", user).eq("project_id", project).maybeSingle();
    if (sceneError) throw sceneError;
    if (!scene?.storage_path?.startsWith(user + "/")) throw new EditorError("Cena indisponível.", 404);
    const { data: signed, error: signError } = await ctx.admin.storage.from("mv-story-clips").createSignedUrl(scene.storage_path, 120);
    if (signError || !signed?.signedUrl) throw new EditorError("Não foi possível abrir a cena.", 502);
    const response = await fetch(signed.signedUrl, { redirect: "error", signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) throw new EditorError("Não foi possível ler a cena.", 502);
    return new Response(response.body, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" } });
  }
  if (action === "media") {
    const asset = id(request.headers.get("x-editor-asset"));
    if (!job.media_ids.includes(asset)) throw new EditorError("Arquivo fora da renderização.", 403);
    return mediaBytes(ctx, await getMedia(ctx, user, project, asset), user, "");
  }
  if (action === "chunk") return ctx.json(await receiveChunk(request, ctx, user, project, jobId));
  const input = await request.json() as Values;
  if (action === "start_upload") {
    return ctx.json(await startUpload(ctx, user, project, input, job));
  }
  if (action === "upload_state") {
    const row = await getMedia(ctx, user, project, jobId);
    if (!row) throw new EditorError("Envio indisponível.", 404);
    return ctx.json(await uploadState(ctx, row));
  }
  if (action !== "progress") throw new EditorError("Operação de renderização inválida.");
  const status = String(input.status ?? "");
  const progress = Number(input.progress);
  if (!["rendering", "uploading", "done", "failed"].includes(status) || !Number.isFinite(progress) ||
      progress < 0 || progress > 1) throw new EditorError("Progresso inválido.");
  const result = status === "done" ? await getMedia(ctx, user, project, jobId) : null;
  if (status === "done" && !result?.ready_at) throw new EditorError("O resultado ainda não foi enviado.", 409);
  const saved = await ctx.admin.from(jobsTable).update({ status, progress, ...(result ? { drive_id: result.drive_id } : {}) })
    .eq("id", jobId).in("status", ["queued", "rendering", "uploading"]);
  if (saved.error) throw saved.error;
  return ctx.json({ ok: true });
}
