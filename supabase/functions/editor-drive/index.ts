import { isShopeeReviewer, reviewRestriction } from "../_shared/shopee-review.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { encryptionKey } from "../marketplace/_shared/credentials.ts";
import { decryptGoogleValue, encryptGoogleValue, randomToken, sha256 } from "../youtube-connection/_shared/google.ts";
import { editorAction, editorError, editorWorker } from "./editor.ts";
import { DRIVE_SCOPE, driveConsentUrl } from "./google.ts";
import { driveFileId, sendDriveVideo, driveVideoName, maxDriveVideoBytes, readDriveVideo, VideoUploadError } from "./upload.ts";

const env = (name: string) => Deno.env.get(name) ?? "";
const baseUrl = env("SUPABASE_URL");
const admin = createClient(baseUrl, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const clientId = env("EDITOR_DRIVE_CLIENT_ID");
const secret = env("EDITOR_DRIVE_CLIENT_SECRET");
const appOrigin = env("EDITOR_DRIVE_APP_ORIGIN");
const callback = baseUrl + "/functions/v1/editor-drive";
const stateTable = "mv_editor_drive_oauth";
const connections = "mv_editor_drive_connections";
const tokenShape = /^[A-Za-z0-9_-]{64}$/;
const cookie = "__Secure-mv-editor-drive";
const cookieFlags = "; Path=/functions/v1/editor-drive; Secure; HttpOnly; SameSite=Lax";
const cacheHeaders = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

type Tokens = { access_token: string; refresh_token: string; expires_at: number };

class GoogleFailure extends Error {
  constructor(readonly reconnect = false) { super("Google Drive indisponível"); }
}

function configured() {
  try {
    const url = new URL(appOrigin);
    return url.protocol === "https:" && url.origin === appOrigin && clientId.endsWith(".apps.googleusercontent.com") &&
      Boolean(secret) && atob(env("MV_CREDENTIAL_ENCRYPTION_KEY")).length === 32;
  } catch { return false; }
}

function key() {
  return encryptionKey(env("MV_CREDENTIAL_ENCRYPTION_KEY"));
}

async function googleToken(params: Record<string, string>, previous?: Tokens): Promise<Tokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: secret }),
  });
  const data = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new GoogleFailure(data.error === "invalid_grant");
  const refresh = data.refresh_token ?? previous?.refresh_token;
  if ((!previous && !String(data.scope).split(" ").includes(DRIVE_SCOPE)) ||
      typeof data.access_token !== "string" || typeof refresh !== "string" ||
      typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw new GoogleFailure(true);
  return { access_token: data.access_token, refresh_token: refresh, expires_at: Date.now() + data.expires_in * 1000 };
}

async function saveTokens(user: string, tokens: Tokens, expected?: string) {
  const encrypted = await encryptGoogleValue(tokens, await key(), "drive:" + user);
  const result = expected
    ? await admin.from(connections).update({ encrypted_tokens: encrypted }).eq("user_id", user).eq("encrypted_tokens", expected)
    : await admin.from(connections).upsert({ user_id: user, encrypted_tokens: encrypted });
  if (result.error) throw result.error;
}

async function getTokens(user: string): Promise<Tokens | null> {
  const { data, error } = await admin.from(connections).select("encrypted_tokens").eq("user_id", user).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const tokens = await decryptGoogleValue(data.encrypted_tokens, await key(), "drive:" + user) as Tokens;
  if (tokens.expires_at > Date.now() + 60000) return tokens;
  const renewed = await googleToken({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }, tokens);
  await saveTokens(user, renewed, data.encrypted_tokens);
  return renewed;
}

async function driveAccount(tokens: Tokens) {
  const endpoint = new URL("https://www.googleapis.com/drive/v3/about");
  endpoint.searchParams.set("fields", "storageQuota,user(emailAddress)");
  const response = await fetch(endpoint, {
    headers: { Authorization: "Bearer " + tokens.access_token }, redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new GoogleFailure(response.status === 401);
  return await response.json() as { user?: { emailAddress?: string }; storageQuota?: { limit?: string; usage?: string } };
}

async function reserveDriveId(accessToken: string) {
  const response = await fetch("https://www.googleapis.com/drive/v3/files/generateIds?count=1&space=drive", {
    headers: { Authorization: "Bearer " + accessToken }, redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new GoogleFailure(response.status === 401);
  const result = await response.json() as { ids?: unknown } | null;
  const id = Array.isArray(result?.ids) ? result.ids[0] : null;
  if (typeof id !== "string" || !driveFileId.test(id)) throw new GoogleFailure();
  return id;
}

async function saveDriveVideo(tokens: Tokens, id: string, name: string, video: Blob) {
  const authorization = "Bearer " + tokens.access_token;
  const response = await sendDriveVideo(authorization, id, name, video);
  if (response.status === 409) {
    const endpoint = new URL("https://www.googleapis.com/drive/v3/files/" + id);
    endpoint.searchParams.set("fields", "id,name,mimeType,size,trashed,appProperties");
    const existing = await fetch(endpoint, {
      headers: { Authorization: authorization }, redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!existing.ok) throw new GoogleFailure(existing.status === 401);
    const file = await existing.json() as {
      id?: string; name?: string; mimeType?: string; size?: string; trashed?: boolean;
      appProperties?: { source?: string };
    } | null;
    if (file?.id === id && file.name === name && file.mimeType === "video/mp4" &&
        Number(file.size) === video.size && !file.trashed && file.appProperties?.source === "story-editor") return id;
    throw new VideoUploadError(409, "upload_conflict");
  }
  if (!response.ok) throw new GoogleFailure(response.status === 401);
  const created = await response.json() as { id?: string } | null;
  if (created?.id !== id) throw new GoogleFailure();
  return id;
}

function returnToApp(status: string) {
  const location = new URL("/entrar", appOrigin);
  location.searchParams.set("editor_drive", status);
  location.hash = "google";
  return new Response(null, { status: 303, headers: {
    ...cacheHeaders, Location: location.href, "Set-Cookie": cookie + "=; Max-Age=0" + cookieFlags,
  } });
}

async function oauth(request: Request) {
  if (!configured()) return new Response("Google Drive indisponível.", { status: 503, headers: cacheHeaders });
  const params = new URL(request.url).searchParams;
  const begin = params.get("begin");
  if (begin) {
    if (!tokenShape.test(begin)) return returnToApp("expired");
    const verifier = randomToken();
    const { data, error } = await admin.from(stateTable).update({ browser_hash: await sha256(verifier) })
      .eq("state_hash", await sha256(begin)).is("browser_hash", null).gt("expires_at", new Date().toISOString())
      .select("state_hash").maybeSingle();
    if (error || !data) return returnToApp("expired");
    const destination = await driveConsentUrl(clientId, callback, begin, verifier);
    return new Response(null, { status: 303, headers: {
      ...cacheHeaders, Location: destination.href, "Set-Cookie": cookie + "=" + verifier + "; Max-Age=600" + cookieFlags,
    } });
  }
  const state = params.get("state") ?? "";
  const verifier = request.headers.get("cookie")?.split(/;\s*/).find(value => value.startsWith(cookie + "="))?.slice(cookie.length + 1) ?? "";
  if (!tokenShape.test(state) || !tokenShape.test(verifier)) return returnToApp("expired");
  const { data, error } = await admin.from(stateTable).delete()
    .eq("state_hash", await sha256(state)).eq("browser_hash", await sha256(verifier))
    .gt("expires_at", new Date().toISOString()).select("user_id").maybeSingle();
  if (error || !data) return returnToApp("expired");
  const code = params.get("code");
  if (!code) return returnToApp("cancelled");
  try {
    const tokens = await googleToken({ code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: callback });
    await driveAccount(tokens);
    await saveTokens(data.user_id, tokens);
    return returnToApp("connected");
  } catch { return returnToApp("failed"); }
}

Deno.serve(async request => {
  if (request.method === "GET") {
    try { return await oauth(request); }
    catch { return new Response("Google Drive indisponível.", { status: 503, headers: cacheHeaders }); }
  }
  const origin = request.headers.get("origin");
  const previewOrigin = "https://meu-vendedor-story-editor-preview.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
  const editorOrigin = origin === previewOrigin ? previewOrigin : appOrigin;
  const headers = { ...cacheHeaders, "Access-Control-Allow-Origin": editorOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-drive-file-id, x-drive-filename, x-editor-project, x-editor-asset, x-editor-offset, x-editor-size",
    "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
  const json = (value: object, status = 200) => Response.json(value, { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return json({ error: "unauthorized" }, 401);
  const editorContext = {
    admin, json, callback, hash: sha256, reserve: reserveDriveId,
    random: () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join(""),
    token: async (userId: string) => (await getTokens(userId))?.access_token ?? null,
    seal: async (value: string, id: string) => await encryptGoogleValue(value, await key(), "editor-upload:" + id),
    open: async (value: string, id: string) => await decryptGoogleValue(value, await key(), "editor-upload:" + id),
    rendererUrl: env("STORY_EDITOR_RENDER_URL"), rendererSecret: env("STORY_EDITOR_RENDER_SECRET"),
  };
  if (request.headers.has("x-editor-worker")) {
    try { return await editorWorker(request, editorContext, bearer); }
    catch (cause) { return editorError(cause, json); }
  }
  const { data, error } = await admin.auth.getUser(bearer);
  if (error || !data.user) return json({ error: "unauthorized" }, 401);
  const user = data.user.id;
  try {
    if (request.headers.has("x-editor-project")) {
      try {
        return await editorAction(request, editorContext, user, {
          action: "editor_chunk",
          projectId: request.headers.get("x-editor-project"), assetId: request.headers.get("x-editor-asset"),
        }, editorOrigin);
      } catch (cause) { return editorError(cause, json); }
    }
    if (request.headers.get("content-type") === "video/mp4") {
      if (!configured()) return json({ error: "drive_unavailable" }, 503);
      const id = request.headers.get("x-drive-file-id") ?? "";
      const name = request.headers.get("x-drive-filename") ?? "";
      if (!driveFileId.test(id) || !driveVideoName.test(name)) return json({ error: "invalid_video" }, 400);
      if (Number(request.headers.get("content-length")) > maxDriveVideoBytes) return json({ error: "video_too_large" }, 413);
      const tokens = await getTokens(user);
      if (!tokens) return json({ error: "drive_not_connected" }, 409);
      const video = await readDriveVideo(request);
      return json({ id: await saveDriveVideo(tokens, id, name, video) });
    }
    const body = await request.json();
    const action = body && typeof body === "object" && "action" in body ? body.action : null;
    if (isShopeeReviewer(user) && (action === "editor_render" || action === "editor_auto_render")) return json({ error: reviewRestriction.message }, 403);
    if (typeof action === "string" && action.startsWith("editor_")) {
      try {
        return await editorAction(request, editorContext, user, body as Record<string, unknown>, editorOrigin);
      } catch (cause) { return editorError(cause, json); }
    }
    if (!configured()) return json({ configured: false, connected: false });
    if (action === "start") {
      const cleanup = await admin.from(stateTable).delete().eq("user_id", user).lt("expires_at", new Date().toISOString());
      if (cleanup.error) throw cleanup.error;
      const pending = await admin.from(stateTable).select("state_hash", { head: true, count: "exact" }).eq("user_id", user);
      if (pending.error) throw pending.error;
      if ((pending.count ?? 0) >= 5) return json({ error: "too_many_attempts" }, 429);
      const ticket = randomToken();
      const write = await admin.from(stateTable).insert({ user_id: user, state_hash: await sha256(ticket) });
      if (write.error) throw write.error;
      return json({ url: callback + "?begin=" + ticket });
    }
    if (action === "reserve_video") {
      const tokens = await getTokens(user);
      if (!tokens) return json({ error: "drive_not_connected" }, 409);
      return json({ id: await reserveDriveId(tokens.access_token) });
    }
    if (action === "status") {
      const tokens = await getTokens(user);
      if (!tokens) return json({ configured: true, connected: false });
      const info = await driveAccount(tokens);
      return json({ configured: true, connected: true, email: info.user?.emailAddress, quota: info.storageQuota });
    }
    return json({ error: "unknown_action" }, 400);
  } catch (cause) {
    if (cause instanceof VideoUploadError) return json({ error: cause.reason }, cause.status);
    if (cause instanceof GoogleFailure && cause.reconnect) return json({ configured: true, connected: false, reconnect: true });
    return json({ error: "drive_unavailable" }, 503);
  }
});
