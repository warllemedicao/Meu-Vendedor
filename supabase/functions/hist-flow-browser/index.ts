import { isShopeeReviewer, reviewRestriction } from "../_shared/shopee-review.ts";
// @ts-expect-error Deno Edge Function resolves remote imports at deployment time.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const origin = Deno.env.get("MV_APP_ORIGIN") || "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info,x-supabase-api-version", "Access-Control-Allow-Methods": "POST,OPTIONS", "Vary": "Origin", "Cache-Control": "no-store" };
function reply(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } }); }
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  if (req.headers.get("origin") && req.headers.get("origin") !== origin) return reply({ error: "origin_denied" }, 403);
  try {
    const jwt = req.headers.get("authorization")?.replace(/^Bearer /i, "") || "";
    if (!jwt) return reply({ error: "unauthorized" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: "Bearer " + jwt } } });
    const { data: { user }, error } = await supabase.auth.getUser(jwt);
    if (error || !user) return reply({ error: "unauthorized" }, 401);
    if (isShopeeReviewer(user.id)) return reply({ error: reviewRestriction.code, message: reviewRestriction.message }, 403);
    const body = await req.text();
    if (body.length > 4100000) return reply({ error: "payload_too_large" }, 413);
    const parsed = JSON.parse(body) as { action?: string; prompt?: string; images?: Array<{mime:string;data:string}>; imageRightsConfirmed?: boolean; generateConfirmed?: boolean; downloadConfirmed?: boolean };
    const action = parsed.action;
    if (!["start", "status", "disconnect", "verify", "health", "run-test", "train-download", "video-file", "auto-status", "save"].includes(action || "")) return reply({ error: "invalid_action" }, 400);
    const endpoint = Deno.env.get("HIST_FLOW_EXECUTOR_URL") || "";
    const secret = Deno.env.get("HIST_FLOW_EXECUTOR_SECRET") || "";
    if (!/^https:\/\/[a-zA-Z0-9.-]+\.modal\.run\/control$/.test(endpoint) || secret.length < 32) return reply({ error: "hist_flow_not_configured" }, 503);
    const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("historias:" + user.id + ":" + secret));
    const userKey = [...new Uint8Array(keyBytes)].map(b => b.toString(16).padStart(2, "0")).join("");
    const response = await fetch(endpoint, { method: "POST", redirect: "manual", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" }, body: JSON.stringify({ action, userKey, ...(action === "run-test" ? { prompt: parsed.prompt, images: parsed.images, imageRightsConfirmed: parsed.imageRightsConfirmed, generateConfirmed: parsed.generateConfirmed } : {}), ...(action === "train-download" ? { downloadConfirmed: parsed.downloadConfirmed } : {}) }), signal: AbortSignal.timeout(action === "start" || action === "run-test" || action === "train-download" || action === "video-file" ? 115000 : 25000) });
    if (action === "video-file" && response.ok) {
      if (!response.body || response.headers.get("content-type")?.split(";")[0] !== "video/mp4") {
        return reply({ error: "invalid_video_response" }, 502);
      }
      const length = Number(response.headers.get("content-length") || "0");
      if (length && (!Number.isSafeInteger(length) || length > 100_000_000)) {
        await response.body.cancel();
        return reply({ error: "video_too_large" }, 413);
      }
      return new Response(response.body, {
        status: 200,
        headers: { ...cors, "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="historia-flow.mp4"',
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, no-store" },
      });
    }
    if (!response.ok) {
      let detail = "";
      try {
        const payload = await response.json() as { detail?: unknown };
        if (typeof payload.detail === "string" && /^(?:flow_[a-z_]{3,64}|browser_not_running|invalid_draft|image_rights_confirmation_required|hist_flow_native_operation_failed|browser_start_failed|browser_start_timeout|executor_session_check_failed|browser_inspection_failed|flow_video_download_failed|flow_video_not_unique|flow_video_editor_not_open|flow_video_download_not_started|flow_video_project_not_unique|flow_video_download_control_not_unique)$/.test(payload.detail)) detail = payload.detail;
      } catch { /* Do not expose upstream response bodies. */ }
      return reply({ error: "hist_flow_executor_unavailable", executorStatus: response.status, ...(detail ? { executorDetail: detail } : {}) }, 502);
    }
    const data = await response.json() as { events?: Array<{code:string;at?:number;reason?:string;images?:number;project?:boolean;verified?:boolean;status?:string;expected?:number;selectedExpected?:number;attachmentMatches?:number;referencesIncluded?:boolean;referencesVerified?:boolean;composerFound?:boolean;visibleImages?:number}>; stage?: string; downloaded?: boolean; bytes?: number; generated?: boolean; failed?: boolean; autoStarted?: boolean; autoRunId?: string; runId?: string; attempt?: number; elapsedSeconds?: number; reason?: string; status?: string; lastAction?: string | null; detail?: string; active?: boolean; liveViewUrl?: string; expires?: number; loginSaved?: boolean; cookieCount?: number; ready?: boolean; generationReady?: boolean; observed?: { editor?: boolean; loginRequired?: boolean; credits?: number | null } };
    if (action === "train-download") {
      const raw = (data as typeof data & { failed?: boolean; error?: string; diagnostic?: Record<string, unknown> }).diagnostic;
      const stages = new Set(["initializing", "start", "project_check", "find_video_preview", "click_video_preview", "wait_for_editor", "editor_check", "editor_open", "find_download_button", "find_720p", "wait_for_mp4", "mp4_confirmed", "find_conclude_button", "click_conclude", "concluded", "completed", "unknown"]);
      const reasons = new Set(["started", "verified", "mp4_not_confirmed", "download_complete", "conclude_button_not_verified", "conclude_pending", "finish_target_covered", "editor_did_not_close", "editor_closed", "mp4_and_editor_confirmed", "download_timeout", "resolution_not_verified", "unknown"]);
      const diagnostic = {
        stage: typeof raw?.stage === "string" && stages.has(raw.stage) ? raw.stage : "unknown",
        reason: typeof raw?.reason === "string" && reasons.has(raw.reason) ? raw.reason : "unknown",
        ...Object.fromEntries(["concludeX", "concludeY", "concludeCandidates"].filter(k => typeof raw?.[k] === "number" && Number.isInteger(raw[k] as number) && (raw[k] as number) >= 0 && (raw?.[k] as number) <= 10000).map(k => [k, raw?.[k]])),
        ...Object.fromEntries(["resolutionClicked", "clickTrialPassed", "clickDispatched", "targetVerified", "editorConcluded"].map(k => [k, raw?.[k] === true])),
      };
      const failCodes = new Set(["flow_video_download_failed", "flow_video_project_not_unique", "flow_video_download_control_not_unique", "flow_video_download_not_started", "flow_video_not_unique", "flow_video_editor_not_open", "flow_native_download_behavior_unverified", "flow_video_finish_control_not_unique", "flow_video_finish_not_confirmed"]);
      const errorCode = (data as typeof data & { error?: string }).error;
      return reply({
        downloaded: data.downloaded === true,
        failed: (data as typeof data & { failed?: boolean }).failed === true,
        stage: diagnostic.stage,
        diagnostic,
        ...(typeof errorCode === "string" && failCodes.has(errorCode) ? { error: errorCode } : {}),
        bytes: typeof data.bytes === "number" && Number.isSafeInteger(data.bytes) && data.bytes > 0 ? data.bytes : 0,
      });
    }
    if (action === "auto-status") {
      const states = new Set(["idle", "waiting", "checking", "downloading", "completed", "not_found", "failed", "cancelled"]);
      const reasons = new Set(["not_started", "waiting_first_check", "checking", "still_processing",
        "gallery_not_visible", "project_not_visible", "preview_not_openable", "editor_not_ready",
        "editor_confirmed", "flow_try_again", "generation_expired", "generation_not_registered",
        "readiness_probe_failed", "download_failed", "mp4_received_by_browser",
        "check_limit_reached", "cancelled", "browser_closed"]);
      return reply({
        runId: typeof data.runId === "string" && /^[0-9a-f]{32}$/.test(data.runId) ? data.runId : "",
        status: typeof data.status === "string" && states.has(data.status) ? data.status : "idle",
        reason: typeof data.reason === "string" && reasons.has(data.reason) ? data.reason : "not_started",
        attempt: typeof data.attempt === "number" && Number.isInteger(data.attempt) && data.attempt >= 0 && data.attempt <= 12 ? data.attempt : 0,
        elapsedSeconds: typeof data.elapsedSeconds === "number" && Number.isInteger(data.elapsedSeconds) && data.elapsedSeconds >= 0 && data.elapsedSeconds <= 240 ? data.elapsedSeconds : 0,
        bytes: typeof data.bytes === "number" && Number.isSafeInteger(data.bytes) && data.bytes >= 0 ? data.bytes : 0,
      });
    }
    if (action === "run-test") return reply({ autoStarted: data.autoStarted === true, autoRunId: typeof data.autoRunId === "string" && /^[0-9a-f]{32}$/.test(data.autoRunId) ? data.autoRunId : "", stage: typeof data.stage === "string" && /^[a-z_]{3,48}$/.test(data.stage) ? data.stage : "executor", generated: data.generated === true, failed: data.failed === true, lastAction: typeof data.lastAction === "string" && /^click_[a-z_]{3,40}$/.test(data.lastAction) ? data.lastAction : null, ...(data.detail ? { detail: data.detail } : { detail: "test_not_executed" }), events: Array.isArray(data.events) ? data.events.slice(0, 80).filter(e => e && typeof e.code === "string").map(e => ({ code: e.code.slice(0, 64), ...(typeof e.at === "number" && Number.isInteger(e.at) ? { at: e.at } : {}), ...(typeof e.reason === "string" ? { reason: e.reason.slice(0, 64) } : {}), ...(typeof e.images === "number" ? { images: e.images } : {}), ...(typeof e.verified === "boolean" ? { verified: e.verified } : {}), ...(typeof e.status === "string" ? { status: e.status.slice(0, 24) } : {}), ...(typeof e.expected === "number" ? { expected: e.expected } : {}), ...(typeof e.selectedExpected === "number" ? { selectedExpected: e.selectedExpected } : {}), ...(typeof e.attachmentMatches === "number" ? { attachmentMatches: e.attachmentMatches } : {}), ...(typeof e.visibleImages === "number" ? { visibleImages: e.visibleImages } : {}), ...(typeof e.referencesIncluded === "boolean" ? { referencesIncluded: e.referencesIncluded } : {}), ...(typeof e.referencesVerified === "boolean" ? { referencesVerified: e.referencesVerified } : {}), ...(typeof e.composerFound === "boolean" ? { composerFound: e.composerFound } : {}) })) : [] });
    if (action === "health") return reply({ ready: data.ready === true, generationReady: data.generationReady === true });
    if (action === "save") return reply({ active: data.active === true, loginSaved: data.loginSaved === true, cookieCount: data.cookieCount ?? 0 });
    if (action === "verify") return reply({ active: data.active === true, observed: data.observed ? { editor: data.observed.editor === true, loginRequired: data.observed.loginRequired === true, credits: typeof data.observed.credits === "number" ? data.observed.credits : null } : null });
    if (typeof data.active !== "boolean") return reply({ error: "invalid_executor_response" }, 502);
    if (data.liveViewUrl) {
      const u = new URL(data.liveViewUrl);
      if (u.protocol !== "https:" || !/^([a-z0-9-]+\.)+(modal\.run|modal\.host)$/.test(u.hostname) || u.pathname !== "/view" || !u.hash) return reply({ error: "invalid_view_url" }, 502);
    }
    return reply({ active: data.active, expires: data.expires, ...(action === "start" ? { viewUrl: data.liveViewUrl } : {}) });
  } catch { return reply({ error: "hist_flow_unavailable" }, 503); }
});
