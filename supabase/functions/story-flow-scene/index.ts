// Histórias → Flow: isolated, JWT-authenticated scene video controller.
// The original hist-flow-browser / Rede diagnostic contract stays unchanged.
// Never forward a Chrome viewer ticket to the Histórias UI.
 // @ts-expect-error Edge runtime resolves this pinned Deno import.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

type Job = { id: string; user_id: string; project_id: string; scene_number: number;
  run_id: string | null; status: string; error_code: string | null; started_at: string };
type ModalStatus = { active?: boolean; closed?: boolean; autoStarted?: boolean; autoRunId?: string;
  failed?: boolean; detail?: string; jobId?: string; runId?: string; status?: string;
  reason?: string; attempt?: number; elapsedSeconds?: number; stage?: string };
type Payload = { action?: string; projectId?: string; sceneNumber?: number; jobId?: string;
  prompt?: string; images?: Array<{mime: string; data: string}>; imageRightsConfirmed?: boolean };
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const ORIGIN = Deno.env.get("MV_APP_ORIGIN") ||
  "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const cors = { "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info,x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST,OPTIONS", "Vary": "Origin",
  "Cache-Control": "private, no-store" };
const ok = (data: unknown, code = 200) => new Response(JSON.stringify(data),
  { status: code, headers: { ...cors, "Content-Type": "application/json" } });
const activeStatuses = ["starting", "running", "downloading", "saving", "closing_failed"];
const allowedReasons = new Set(["not_started","waiting_first_check","checking","still_processing",
  "gallery_not_visible","project_not_visible","preview_not_openable","editor_not_ready",
  "editor_confirmed","flow_try_again","generation_expired","generation_not_registered",
  "readiness_probe_failed","download_failed","mp4_received_by_browser",
  "check_limit_reached","browser_closed","browser_close_failed","preparing",
  "generation_not_confirmed","stored","invalid_draft","flow_interaction_failed",
  "flow_generate_button_unverified","flow_upload_incomplete",
  "flow_reference_include_unavailable",
  "browser_not_running","browser_start_failed","credits_unavailable","unknown"]);
const reasonSafe = (value: unknown) => typeof value === "string" && allowedReasons.has(value)
  ? value : "unknown";
const idOk = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
const validBase64 = (value: unknown) => typeof value === "string" &&
  value.length <= 1300000 && value.length > 0 &&
  /^[A-Za-z0-9+/]*={0,2}$/.test(value);

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return ok({ error: "method_not_allowed" }, 405);
  if (req.headers.get("origin") && req.headers.get("origin") !== ORIGIN)
    return ok({ error: "origin_denied" }, 403);
  try {
    const auth = req.headers.get("authorization")?.replace(/^Bearer /i, "") || "";
    if (!auth) return ok({ error: "unauthorized" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const modalUrl = Deno.env.get("HIST_FLOW_EXECUTOR_URL") || "";
    const secret = Deno.env.get("HIST_FLOW_EXECUTOR_SECRET") || "";
    if (!supabaseUrl || !anon || !service || !/^https:\/\/[a-zA-Z0-9.-]+\.modal\.run\/control$/.test(modalUrl)
        || secret.length < 32) return ok({ error: "flow_not_configured" }, 503);
    const userClient = createClient(supabaseUrl, anon,
      { global: { headers: { Authorization: "Bearer " + auth } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser(auth);
    if (authError || !user) return ok({ error: "unauthorized" }, 401);
    const raw = await req.text();
    if (raw.length > 4100000) return ok({ error: "payload_too_large" }, 413);
    let payload: Payload;
    try { payload = JSON.parse(raw) as Payload; }
    catch { return ok({ error: "invalid_request" }, 400); }
    if (!payload || typeof payload !== "object") return ok({ error: "invalid_request" }, 400);
    const action = payload.action;
    if (!["start-hidden", "generate-scene", "scene-status", "video-file",
          "finish-scene", "abort-scene", "close-after-error"].includes(action || ""))
      return ok({ error: "invalid_action" }, 400);

    const admin = createClient(supabaseUrl, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const digest = await crypto.subtle.digest("SHA-256",
      new TextEncoder().encode("historias:" + user.id + ":" + secret));
    const userKey = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
    const modal = async (task: string, extras: Record<string, unknown> = {}, timeout = 25000) => {
      const res = await fetch(modalUrl, { method: "POST", redirect: "manual",
        headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ action: task, userKey, ...extras }), signal: AbortSignal.timeout(timeout) });
      if (!res.ok) {
        let reason = "flow_executor_unavailable";
        try { const body = await res.json() as { detail?: unknown };
          if (typeof body.detail === "string" && /^[a-z][a-z0-9_]{2,75}$/.test(body.detail))
            reason = body.detail;
        } catch { /* Never expose arbitrary response bodies. */ }
        throw new Error(reason);
      }
      return await res.json() as ModalStatus;
    };
    const update = async (jobId: string, values: Record<string, unknown>) => {
      await admin.from("mv_story_flow_jobs").update({ ...values,
        updated_at: new Date().toISOString() }).eq("id", jobId).eq("user_id", user.id);
    };
    const latest = async (): Promise<Job | null> => {
      const { data, error } = await admin.from("mv_story_flow_jobs").select(
        "id,user_id,project_id,scene_number,run_id,status,error_code,started_at"
      ).eq("user_id", user.id).order("started_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("job_lookup_failed");
      return data as Job | null;
    };
    const ownJob = async () => {
      if (!idOk(payload.jobId)) return null;
      const { data } = await admin.from("mv_story_flow_jobs").select(
        "id,user_id,project_id,scene_number,run_id,status,error_code,started_at"
      ).eq("id", payload.jobId).eq("user_id", user.id).maybeSingle();
      return (data || null) as Job | null;
    };
    const safeJob = (j: Job, status = j.status, reason: string | null = j.error_code) => ({
      jobId: j.id, projectId: j.project_id, sceneNumber: j.scene_number,
      status, reason: reasonSafe(reason), startedAt: j.started_at,
    });
    const abort = async (job: Job, errorCode: string) => {
      try {
        await modal("scene-abort", { jobId: job.id });
        await update(job.id, { status: "failed", error_code: reasonSafe(errorCode) });
        return "failed";
      } catch {
        await update(job.id, { status: "closing_failed", error_code: "browser_close_failed" });
        return "closing_failed";
      }
    };

    if (action === "close-after-error") {
      // Manual recovery is allowed only for the owner's failed/closing-failed
      // latest task. Do not interrupt a generation that might be in progress.
      const job = await ownJob();
      const current = await latest();
      if (!job || !current || current.id !== job.id ||
          !["failed", "closing_failed"].includes(job.status))
        return ok({ error: "scene_generation_active", closed: false }, 409);
      // Claim the existing failed job as a closing lock. Concurrent tabs may
      // not start a new generation while this browser is being stopped.
      if (job.status === "failed") {
        const { data: claimed, error: claimError } = await admin.from("mv_story_flow_jobs")
          .update({ status: "closing_failed", updated_at: new Date().toISOString() })
          .eq("id", job.id).eq("user_id", user.id).eq("status", "failed")
          .select("id").maybeSingle();
        if (claimError || !claimed)
          return ok({ error: "scene_generation_active", closed: false }, 409);
      }
      try {
        await modal("disconnect", {}, 30000);
        const stopped = await modal("status", {}, 15000);
        if (stopped.active !== false) throw new Error("browser_close_failed");
        // Preserve the original error_code for future diagnosis.
        const { data: updated, error: updateError } = await admin.from("mv_story_flow_jobs")
          .update({ status: "failed", updated_at: new Date().toISOString() })
          .eq("id", job.id).eq("user_id", user.id).eq("status", "closing_failed")
          .select("id").maybeSingle();
        if (updateError || !updated) throw new Error("job_recovery_failed");
        return ok({ closed: true, status: "failed", jobId: job.id });
      } catch {
        // A failed shutdown cannot release a server-side active lock.
        return ok({ error: "browser_close_failed", closed: false }, 503);
      }
    }

    if (action === "start-hidden") {
      const current = await latest();
      if (current?.status === "closing_failed") {
        // Permit recovery after a failed browser stop without freeing an
        // active job while Chrome may still be running.
        try {
          await modal("disconnect", {}, 30000);
          await update(current.id, { status: "failed", error_code: "browser_closed" });
        } catch {
          return ok({ error: "browser_close_failed", ...safeJob(current) }, 503);
        }
      } else if (current && activeStatuses.includes(current.status)) {
        return ok({ error: "scene_generation_active", ...safeJob(current) }, 409);
      }
      const res = await modal("start-hidden", {}, 115000);
      return ok({ active: res.active === true });
    }

    if (action === "generate-scene") {
      if (!idOk(payload.projectId) || typeof payload.sceneNumber !== "number" ||
          !Number.isInteger(payload.sceneNumber) || payload.sceneNumber < 1 ||
          payload.sceneNumber > 12 ||
          typeof payload.prompt !== "string" || !payload.prompt.trim() ||
          payload.prompt.length > 1600 || !Array.isArray(payload.images) ||
          payload.images.length > 3 || payload.imageRightsConfirmed !== true ||
          !payload.images.every(img => img && ["image/jpeg","image/png","image/webp"].includes(img.mime)
             && validBase64(img.data)))
        return ok({ error: "invalid_scene_materials" }, 400);
      const { data: project, error: projectError } = await userClient.from("mv_story_projects")
        .select("id,scenes").eq("id", payload.projectId).eq("user_id", user.id).maybeSingle();
      if (projectError || !project || !Array.isArray(project.scenes) ||
          !project.scenes.some((x: { number?: number }) => x.number === payload.sceneNumber))
        return ok({ error: "story_scene_not_found" }, 404);
      const { data: clip } = await userClient.from("mv_story_clips").select("id")
        .eq("project_id", payload.projectId).eq("scene_number", payload.sceneNumber)
        .eq("user_id", user.id).maybeSingle();
      if (clip) return ok({ error: "scene_video_already_exists" }, 409);

      const { data: inserted, error: insertError } = await admin.from("mv_story_flow_jobs")
        .insert({ user_id: user.id, project_id: payload.projectId,
          scene_number: payload.sceneNumber, status: "starting" }).select("id").single();
      if (insertError || !inserted) {
        if (insertError?.code === "23505")
          return ok({ error: "scene_generation_active" }, 409);
        return ok({ error: "job_creation_failed" }, 503);
      }
      const jobId = inserted.id as string;
      try {
        const outcome = await modal("scene-generate", {
          jobId, projectId: payload.projectId, sceneNumber: payload.sceneNumber,
          prompt: payload.prompt, images: payload.images, imageRightsConfirmed: true,
          generateConfirmed: true,
        }, 115000);
        if (!outcome.autoStarted || typeof outcome.autoRunId !== "string" ||
            !/^[a-f0-9]{32}$/.test(outcome.autoRunId)) {
          const state = await abort({ id: jobId } as Job, reasonSafe(outcome.detail || "generation_not_confirmed"));
          return ok({ error: state === "closing_failed" ? "browser_close_failed" :
             reasonSafe(outcome.detail || "generation_not_confirmed") }, 409);
        }
        await update(jobId, { status: "running", run_id: outcome.autoRunId });
        return ok({ jobId, runId: outcome.autoRunId, status: "running",
          projectId: payload.projectId, sceneNumber: payload.sceneNumber });
      } catch (e) {
        const code = e instanceof Error ? reasonSafe(e.message) : "unknown";
        const state = await abort({ id: jobId } as Job, code);
        return ok({ error: state === "closing_failed" ? "browser_close_failed" : code }, 502);
      }
    }

    if (action === "scene-status") {
      const job = await latest();
      if (!job) return ok({ status: "idle" });
      if (!activeStatuses.includes(job.status)) return ok(safeJob(job));
      // Starting is an in-flight HTTP submit, not an available Flow video.
      if (job.status === "starting")
        return ok(safeJob(job, "starting", "preparing"));
      // Manual shutdown owns this lock; polling must not run auto-status/abort.
      if (job.status === "closing_failed") {
        // Chrome may have stopped after a delayed stop response. Reconcile
        // only when the owner-pinned Modal confirms there is no active Chrome.
        // Never release the cross-tab generation lock on an unverified stop.
        try {
          const browser = await modal("status", {}, 15000);
          if (browser.active === false) {
            const preserved = reasonSafe(job.error_code || "browser_closed");
            await update(job.id, { status: "failed", error_code: preserved });
            return ok({ ...safeJob(job, "failed", preserved), closed: true });
          }
        } catch { /* Keep the lock if status is unavailable. */ }
        return ok(safeJob(job, "closing_failed", "browser_close_failed"));
      }
      try {
        const state = await modal("auto-status", {}, 30000);
        if (state.jobId !== job.id || state.runId !== job.run_id) {
          const elapsed = Date.now() - Date.parse(job.started_at);
          if (elapsed > 600000) {
            const final = await abort(job, "generation_not_confirmed");
            return ok(safeJob(job, final, "generation_not_confirmed"));
          }
          return ok(safeJob(job, job.status, "preparing"));
        }
        if (state.status === "completed" && job.status !== "saving") {
          await update(job.id, { status: "saving", error_code: null });
          return ok({ ...safeJob(job, "saving", "mp4_received_by_browser"),
            attempt: state.attempt || 0, elapsedSeconds: state.elapsedSeconds || 0 });
        }
        if (["not_found", "failed", "cancelled", "closing_failed"].includes(state.status || "")) {
          const reason = reasonSafe(state.reason || "flow_interaction_failed");
          const final = await abort(job, reason);
          return ok(safeJob(job, final, reason));
        }
        const status = state.status === "downloading" ? "downloading" :
          job.status === "saving" ? "saving" : "running";
        if (status !== job.status) await update(job.id, { status });
        return ok({ ...safeJob(job, status, state.reason || "still_processing"),
          attempt: typeof state.attempt === "number" ? state.attempt : 0,
          elapsedSeconds: typeof state.elapsedSeconds === "number" ? state.elapsedSeconds : 0 });
      } catch {
        if (Date.now() - Date.parse(job.started_at) > 600000) {
          const final = await abort(job, "flow_executor_unavailable");
          return ok(safeJob(job, final, "flow_executor_unavailable"));
        }
        return ok(safeJob(job, job.status, "flow_executor_unavailable"));
      }
    }

    const job = await ownJob();
    if (!job) return ok({ error: "job_not_found" }, 404);

    if (action === "video-file") {
      if (job.status !== "saving") return ok({ error: "scene_video_not_ready" }, 409);
      // Request the MP4 only from the pinned browser owner's finished training.
      const res = await fetch(modalUrl, { method: "POST", redirect: "manual",
        headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "video-file", userKey }),
        signal: AbortSignal.timeout(115000) });
      if (!res.ok || !res.body ||
          res.headers.get("content-type")?.split(";")[0] !== "video/mp4")
        return ok({ error: "video_transfer_failed" }, 502);
      const length = Number(res.headers.get("content-length") || "0");
      if (length && (!Number.isSafeInteger(length) || length > 100000000)) {
        await res.body.cancel();
        return ok({ error: "video_too_large" }, 413);
      }
      return new Response(res.body, { status: 200, headers: {
        ...cors, "Content-Type": "application/octet-stream",
        "Content-Disposition": 'attachment; filename="historia-scene.mp4"',
        "X-Content-Type-Options": "nosniff" } });
    }

    if (action === "finish-scene") {
      if (job.status !== "saving") return ok({ error: "scene_video_not_ready" }, 409);
      const { data: clip, error: clipError } = await userClient.from("mv_story_clips")
        .select("storage_path").eq("user_id", user.id).eq("project_id", job.project_id)
        .eq("scene_number", job.scene_number).maybeSingle();
      if (clipError || !clip?.storage_path ||
          !clip.storage_path.startsWith(user.id + "/" + job.project_id + "/"))
        return ok({ error: "scene_video_not_saved" }, 409);
      try {
        const closed = await modal("scene-finish", { jobId: job.id }, 30000);
        if (!closed.closed) throw new Error("browser_close_failed");
        await update(job.id, { status: "completed",
          completed_at: new Date().toISOString(), error_code: null });
        return ok({ status: "completed", closed: true });
      } catch {
        await update(job.id, { status: "closing_failed", error_code: "browser_close_failed" });
        return ok({ error: "browser_close_failed" }, 503);
      }
    }
    if (action === "abort-scene") {
      const state = await abort(job, "generation_aborted");
      return ok({ status: state, closed: state === "failed" });
    }
    return ok({ error: "invalid_action" }, 400);
  } catch { return ok({ error: "story_flow_unavailable" }, 503); }
});
