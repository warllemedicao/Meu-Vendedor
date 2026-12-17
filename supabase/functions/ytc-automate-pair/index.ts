import { isShopeeReviewer, reviewRestriction } from "../_shared/shopee-review.ts";
// Isolated Android upload pairing endpoint. Does not modify the Google Flow robots.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.119.0";

const MAX_BYTES = 100 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-ytc-job-id, x-ytc-upload-token, x-ytc-device-key", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map(x => x.toString(16).padStart(2, "0")).join("");
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x => x.toString(16).padStart(2, "0")).join("");

// Optional server-only wake-up signal. The payload is a job ID, never images or credentials.
const notifyAutomate = async (jobId: string): Promise<{sent: boolean; reason?: string}> => {
  const secret = Deno.env.get("YTC_CLOUD_SECRET")?.trim();
  const to = Deno.env.get("YTC_CLOUD_TO")?.trim();
  if (!secret || !to) return {sent:false,reason:"cloud_not_configured"};
  const data = new URLSearchParams({secret,to,priority:"high",payload:jobId});
  // Deliberately omit "device": the LlamaLab brand filter is case-sensitive.
  try {
    const response = await fetch("https://llamalab.com/automate/cloud/message", {
      method:"POST",
      headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:data.toString(),
      signal:AbortSignal.timeout(10000),
    });
    if (!response.ok) return {sent:false,reason:"cloud_send_failed"};
    return {sent:true};
  } catch {
    return {sent:false,reason:"cloud_unreachable"};
  }
};

const resolveImages = async (admin: SupabaseClient, userId: string, images: unknown): Promise<string[]> => {
  if (!Array.isArray(images)) return [];
  const output: string[] = [];
  for (const value of images) {
    if (typeof value !== "string") continue;
    if (!value.startsWith("storage:mv-ytc/")) { output.push(value); continue; }
    const path = value.slice("storage:mv-ytc/".length);
    if (!path.startsWith(userId + "/youtube-create/references/")) throw new Error("invalid_image_owner");
    const {data,error} = await admin.storage.from("mv-ytc").createSignedUrl(path,3600);
    if (error || !data?.signedUrl) throw new Error("image_signing_failed");
    output.push(data.signedUrl);
  }
  return output;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST" && req.method !== "GET") return json(405, { error: "method_not_allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json(503, { error: "server_not_configured" });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const type = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (req.method === "GET") {
    const target = new URL(req.url);
    const deviceKey = req.headers.get("x-ytc-device-key")?.trim();
    if (deviceKey) {
      if (!/^[0-9a-f]{64}$/i.test(deviceKey)) return json(401,{error:"invalid_device_key"});
      const {data:device}=await admin.from("mv_ytc_devices").select("user_id").eq("key_hash",await hash(deviceKey)).is("revoked_at",null).maybeSingle();
      if (!device) return json(401,{error:"device_not_authorized"});
      const requestedJob = target.searchParams.get("job_id");
      const peek = target.searchParams.get("peek") === "1";
      if ((requestedJob !== null && !UUID.test(requestedJob)) || (!peek && !requestedJob))
        return json(400,{error:"invalid_or_missing_job_id"});
      let pendingQuery = admin.from("mv_ytc_imports").select("id,prompt,images,created_at").eq("user_id",device.user_id).eq("status","awaiting_upload").is("video_path",null);
      if (requestedJob) pendingQuery = pendingQuery.eq("id",requestedJob);
      const {data:pendingRows,error:pendingError}=await pendingQuery.order("created_at",{ascending:false}).limit(requestedJob ? 1 : 20);
      if (pendingError) return json(500,{error:"pending_query_failed"});
      // A listener may check for work without taking it away from the trained robot.
      // Only the original robot uses the default GET, which atomically claims the task.
      if (target.searchParams.get("peek") === "1") {
        const available = (pendingRows || []).some(row => typeof row.prompt === "string" && row.prompt.trim().length > 0);
        return json(200,{ok:true,available});
      }
      // Claim the task atomically before telling the listener to start the trained flow.
      // A second poll must never start the same job again.
      for (const pending of pendingRows || []) {
        if (typeof pending.prompt !== "string" || !pending.prompt.trim()) continue;
        let images: string[];
        try { images = await resolveImages(admin, device.user_id, pending.images); }
        catch { return json(500,{error:"image_link_generation_failed"}); }
        const {data: claimed,error:claimError} = await admin.from("mv_ytc_imports")
          .update({status:"processing"}).eq("id",pending.id).eq("user_id",device.user_id)
          .eq("status","awaiting_upload").is("video_path",null).select("id").maybeSingle();
        if (claimError) return json(500,{error:"task_claim_failed"});
        if (claimed) return json(200,{ok:true,available:true,job_id:pending.id,prompt:pending.prompt,images});
      }
      return json(200,{ok:true,available:false,job_id:null,prompt:"",images:[]});
    }
    const jobId = target.searchParams.get("job_id");
    const secret = req.headers.get("x-ytc-upload-token");
    if (!jobId || !UUID.test(jobId) || !secret || !/^[0-9a-f]{64}$/i.test(secret)) return json(401, { error: "invalid_credentials" });
    const { data: ticket } = await admin.from("mv_ytc_upload_tickets").select("user_id,expires_at,consumed_at").eq("job_id",jobId).eq("token_hash",await hash(secret)).maybeSingle();
    if (!ticket || ticket.consumed_at || Date.parse(ticket.expires_at) <= Date.now()) return json(401,{error:"ticket_expired_or_invalid"});
    const { data: job } = await admin.from("mv_ytc_imports").select("prompt,images,status").eq("id",jobId).eq("user_id",ticket.user_id).maybeSingle();
    if (!job) return json(404,{error:"import_not_found"});
    try { return json(200,{ok:true,job_id:jobId,prompt:job.prompt || "",images:await resolveImages(admin,ticket.user_id,job.images),status:job.status}); } catch { return json(500,{error:"image_link_generation_failed"}); }
  }
  if (type === "application/json") {
    // A receiver flow supervises Robo_yt without modifying the trained robot.
    // Its device key authenticates ONLY the task owned by the paired device.
    // Never mark a completed MP4 as interrupted.
    const receiverKey = req.headers.get("x-ytc-device-key")?.trim();
    if (receiverKey) {
      if (!/^[0-9a-f]{64}$/i.test(receiverKey)) return json(401,{error:"invalid_device_key"});
      const {data: device} = await admin.from("mv_ytc_devices").select("user_id")
        .eq("key_hash",await hash(receiverKey)).is("revoked_at",null).maybeSingle();
      if (!device) return json(401,{error:"device_not_authorized"});
      const body: unknown = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || !("action" in body) || (body.action !== "robot_stopped" && body.action !== "heartbeat") ||
          !("job_id" in body) || typeof body.job_id !== "string" || !UUID.test(body.job_id))
        return json(400,{error:"invalid_robot_stop"});
      const jobId = body.job_id;
      if (body.action === "heartbeat") {
        const {data: active,error: heartbeatError} = await admin.from("mv_ytc_imports")
          .update({last_heartbeat_at:new Date().toISOString()}).eq("id",jobId).eq("user_id",device.user_id)
          .eq("status","processing").is("video_path",null).select("id").maybeSingle();
        if (heartbeatError) return json(500,{error:"heartbeat_failed"});
        return json(200,{ok:true,job_id:jobId,active:!!active});
      }
      const errorCode = "error_code" in body ? body.error_code : undefined;
      const message = "message" in body ? body.message : undefined;
      const failure = {status:"failed", error_code: null as string | null, error_message: null as string | null};
      if (errorCode !== undefined || message !== undefined) {
        if (typeof errorCode !== "string" || !/^[A-Z][A-Z0-9_]{0,63}$/.test(errorCode) ||
            typeof message !== "string" || message.length > 300 || !message.trim() || /\p{Cc}/u.test(message))
          return json(400,{error:"invalid_robot_error_details"});
        failure.error_code = errorCode;
        failure.error_message = message.trim();
      }
      const {data: stopped,error: stopError} = await admin.from("mv_ytc_imports")
        .update(failure).eq("id",jobId).eq("user_id",device.user_id)
        .in("status",["awaiting_upload","processing"]).is("video_path",null)
        .select("id").maybeSingle();
      if (stopError) return json(500,{error:"robot_stop_update_failed"});
      if (stopped) return json(200,{ok:true,job_id:jobId,status:"failed"});
      const {data: current,error: lookupError} = await admin.from("mv_ytc_imports")
        .select("status,video_path").eq("id",jobId).eq("user_id",device.user_id).maybeSingle();
      if (lookupError) return json(500,{error:"robot_stop_lookup_failed"});
      if (!current) return json(404,{error:"job_not_found"});
      return json(200,{ok:true,job_id:jobId,status:current.status});
    }
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return json(401, { error: "missing_user_token" });
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(bearer);
    if (authError || !user || user.is_anonymous) return json(401, { error: "invalid_user_token" });
    if (isShopeeReviewer(user.id)) return json(403, { error: reviewRestriction.code, message: reviewRestriction.message });
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || !("action" in body)) return json(400, { error: "invalid_action" });
    if (body.action === "cancel") {
      const jobId = "job_id" in body ? body.job_id : null;
      if (typeof jobId !== "string" || !UUID.test(jobId)) return json(400,{error:"invalid_job_id"});
      const {data: cancelled,error: cancelError} = await admin.from("mv_ytc_imports")
        .update({status:"failed"}).eq("id",jobId).eq("user_id",user.id)
        .in("status",["awaiting_upload","processing"]).is("video_path",null).select("id").maybeSingle();
      if (cancelError) return json(500,{error:"cancel_failed"});
      if (cancelled) return json(200,{ok:true,job_id:jobId,status:"failed"});
      const {data: current,error: lookupError} = await admin.from("mv_ytc_imports")
        .select("status").eq("id",jobId).eq("user_id",user.id).maybeSingle();
      if (lookupError) return json(500,{error:"cancel_lookup_failed"});
      if (!current) return json(404,{error:"job_not_found"});
      return json(200,{ok:true,job_id:jobId,status:current.status});
    }
    if (body.action === "device_create") {
      const secret = token();
      const { data: device, error } = await admin.from("mv_ytc_devices").insert({ user_id: user.id, key_hash: await hash(secret) }).select("id").single();
      return error || !device ? json(500,{error:"device_creation_failed"}) : json(200,{ok:true,device_id:device.id,device_key:secret});
    }
    if (body.action === "device_revoke") {
      const id = "device_id" in body ? body.device_id : null;
      if (typeof id !== "string" || !UUID.test(id)) return json(400,{error:"invalid_device_id"});
      const { data: revoked } = await admin.from("mv_ytc_devices").update({revoked_at:new Date().toISOString()}).eq("id",id).eq("user_id",user.id).is("revoked_at",null).select("id").maybeSingle();
      return revoked ? json(200,{ok:true}) : json(404,{error:"device_not_found"});
    }
    if (body.action === "prepare_story_scene") {
      const p = body as {project_id?:unknown;scene_number?:unknown;job_id?:unknown;prompt?:unknown;images?:unknown};
      if(typeof p.project_id!=="string"||!UUID.test(p.project_id)||typeof p.job_id!=="string"||!UUID.test(p.job_id)||
        typeof p.scene_number!=="number"||!Number.isInteger(p.scene_number)||p.scene_number<1||p.scene_number>60||
        typeof p.prompt!=="string"||!p.prompt.trim()||Array.from(p.prompt).length>900||
        !Array.isArray(p.images)||p.images.length>3||!p.images.every(x=>typeof x==="string"&&x.length<=2000&&
        x.startsWith("storage:mv-ytc/"+user.id+"/youtube-create/references/")&&!x.includes("..")))return json(400,{error:"invalid_story_scene"});
      const {data:story,error:storyError}=await admin.from("mv_story_projects").select("status,narrative_plan,scenes")
        .eq("id",p.project_id).eq("user_id",user.id).maybeSingle();
      const plan=story?.narrative_plan, checkpoint=plan?.autoProduction;
      if(storyError||!story||story.status!=="approved"||plan?.productionPlatform!=="youtube-create"||
        checkpoint?.jobId!==p.job_id||checkpoint?.scene!==p.scene_number||
        !Array.isArray(story.scenes)||!story.scenes.some((scene:{number:number})=>scene.number===p.scene_number))
        return json(409,{error:"story_checkpoint_mismatch"});
      const {data:prior,error:priorError}=await admin.from("mv_ytc_imports").select("id,status,prompt")
        .eq("id",p.job_id).eq("user_id",user.id).maybeSingle();
      if(priorError)return json(500,{error:"job_lookup_failed"});
      if(prior){
        if(prior.prompt!==p.prompt.trim())return json(409,{error:"story_prompt_changed"});
        return json(200,{ok:true,job_id:prior.id,status:prior.status});
      }
      const {data:occupied,error:occupiedError}=await admin.from("mv_ytc_imports").select("id")
        .eq("user_id",user.id).in("status",["awaiting_upload","processing"]).limit(1);
      if(occupiedError)return json(500,{error:"job_lookup_failed"});
      if(occupied?.length)return json(409,{error:"robot_busy"});
      const {data:job,error:jobError}=await admin.from("mv_ytc_imports")
        .insert({id:p.job_id,user_id:user.id,status:"awaiting_upload",prompt:p.prompt.trim(),images:p.images}).select("id").single();
      if(jobError||!job)return json(409,{error:"job_creation_failed"});
      const cloud=await notifyAutomate(job.id);
      return json(200,{ok:true,job_id:job.id,cloud_sent:cloud.sent});
    }
    if (body.action !== "issue" && body.action !== "prepare") return json(400,{error:"invalid_action"});
    const payload = body as { prompt?: unknown; images?: unknown };
    const prompt = typeof payload.prompt === "string" ? payload.prompt.trim() : "";
    const images = payload.images === undefined ? [] : payload.images;
    if (prompt.length > 9000 || !Array.isArray(images) || images.length > 3 || !images.every(x => typeof x === "string" && x.length <= 2000 && (/^https:\/\//.test(x) || (x.startsWith(`storage:mv-ytc/${user.id}/youtube-create/references/`) && !x.includes(".."))))) return json(400,{error:"invalid_prompt_or_images"});
    // Separate import job; optional prompt/image URLs prepare future Automate delivery.
    const { data: job, error: jobError } = await admin.from("mv_ytc_imports")
      .insert({ user_id: user.id, status: "awaiting_upload", prompt, images })
      .select("id").single();
    if (jobError || !job) return json(500, { error: "job_creation_failed" });
    if (body.action === "prepare") {
      const cloud = await notifyAutomate(job.id);
      return json(200,{ok:true,job_id:job.id,cloud_sent:cloud.sent,cloud_error:cloud.reason || null});
    }
    const secret = token();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const { error: ticketError } = await admin.from("mv_ytc_upload_tickets").insert({
      job_id: job.id, user_id: user.id, token_hash: await hash(secret), expires_at: expiresAt,
    });
    if (ticketError) {
      await admin.from("mv_ytc_imports").delete().eq("id", job.id).eq("user_id", user.id);
      return json(500, { error: "ticket_creation_failed" });
    }
    return json(200, { ok: true, job_id: job.id, upload_token: secret, expires_at: expiresAt });
  }
  if (type !== "video/mp4") return json(415, { error: "mp4_required" });
  const deviceKey = req.headers.get("x-ytc-device-key")?.trim();
  const headerJob = req.headers.get("x-ytc-job-id")?.trim();
  const queryJob = new URL(req.url).searchParams.get("job_id");
  if (headerJob && queryJob !== null && headerJob !== queryJob) return json(400,{error:"job_id_mismatch"});
  const jobId = headerJob ?? queryJob ?? undefined;
  const secret = req.headers.get("x-ytc-upload-token")?.trim();
  let ticket: {id:string;user_id:string;job_id:string;expires_at:string;consumed_at:string|null} | null = null;
  let deviceMode = false;
  if (deviceKey) {
    if (!/^[0-9a-f]{64}$/i.test(deviceKey)) return json(401,{error:"invalid_device_key"});
    const {data: device} = await admin.from("mv_ytc_devices").select("user_id").eq("key_hash",await hash(deviceKey)).is("revoked_at",null).maybeSingle();
    if (!device) return json(401,{error:"device_not_authorized"});
    deviceMode = true;
    // Device uploads must explicitly identify the claimed task.
    if (!jobId || !UUID.test(jobId)) return json(400,{error:"invalid_or_missing_job_id"});
    ticket = {id:"",user_id:device.user_id,job_id:jobId!,expires_at:new Date(Date.now()+60000).toISOString(),consumed_at:null};
  } else {
    if (!jobId || !UUID.test(jobId) || !secret || !/^[0-9a-f]{64}$/i.test(secret)) return json(401, { error: "invalid_upload_credentials" });
    const { data: found, error: ticketError } = await admin.from("mv_ytc_upload_tickets")
      .select("id,user_id,job_id,expires_at,consumed_at")
      .eq("job_id", jobId).eq("token_hash", await hash(secret)).maybeSingle();
    if (ticketError || !found || found.consumed_at || Date.parse(found.expires_at) <= Date.now())
      return json(401, { error: "ticket_expired_or_invalid" });
    ticket = found;
  }
  const { data: job } = await admin.from("mv_ytc_imports")
    .select("id,user_id,status,video_path").eq("id", jobId).eq("user_id", ticket!.user_id).maybeSingle();
  if (!job || job.video_path || !(deviceMode ? job.status === "processing" : job.status === "awaiting_upload"))
    return json(409, { error: "job_not_ready_for_upload" });
  if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return json(413, { error: "file_too_large" });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 12 || bytes.length > MAX_BYTES) return json(413, { error: "invalid_file_size" });
  if (String.fromCharCode(...bytes.subarray(4, 8)) !== "ftyp") return json(415, { error: "invalid_mp4_signature" });
  // Supabase Edge Functions cannot run FFmpeg reliably. Normalize at the isolated
  // authenticated Modal endpoint BEFORE storing or marking the job completed.
  // Never serve the original HEVC file as if it were an edit-ready H.264 MP4.
  const normalizeUrl = Deno.env.get("MV_YTC_TRANSCODE_URL")?.trim();
  const normalizeSecret = Deno.env.get("MV_YTC_TRANSCODE_SECRET")?.trim();
  if (!normalizeUrl || !normalizeSecret) return json(503, { error: "video_normalizer_not_configured" });
  let target: URL;
  try {
    target = new URL(normalizeUrl);
    if (target.protocol !== "https:" || !target.hostname.endsWith(".modal.run") ||
        target.pathname !== "/normalize") return json(503, { error: "video_normalizer_invalid_url" });
  } catch { return json(503, { error: "video_normalizer_invalid_url" }); }
  let normalized: Uint8Array;
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "video/mp4", "x-ytc-transcode-secret": normalizeSecret },
      body: new Blob([bytes], { type: "video/mp4" }),
      signal: AbortSignal.timeout(150000),
    });
    if (!response.ok || response.headers.get("x-video-codecs") !== "h264,aac")
      return json(502, { error: "video_normalization_failed" });
    normalized = new Uint8Array(await response.arrayBuffer());
  } catch { return json(502, { error: "video_normalizer_unreachable" }); }
  if (normalized.length < 12 || normalized.length > MAX_BYTES ||
      String.fromCharCode(...normalized.subarray(4, 8)) !== "ftyp")
    return json(502, { error: "invalid_normalized_mp4" });
  // Atomic claim prevents concurrent replay of a one-time ticket.
  const { data: claimed } = deviceMode ? { data: {id:"device"} } : await admin.from("mv_ytc_upload_tickets")
    .update({ consumed_at: new Date().toISOString() }).eq("id", ticket.id).is("consumed_at", null)
    .gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
  if (!claimed) return json(409, { error: "ticket_already_used" });
  const path = `${ticket!.user_id}/youtube-create/${jobId}/${crypto.randomUUID()}.mp4`;
  const { error: uploadError } = await admin.storage.from("mv-story-clips")
    .upload(path, normalized, { contentType: "video/mp4", upsert: false });
  if (uploadError) return json(502, { error: "storage_upload_failed_issue_new_ticket" });
  const { data: updated, error: updateError } = await admin.from("mv_ytc_imports")
    .update({ video_path: path, video_size: normalized.length, status: "completed", completed_at: new Date().toISOString() })
    .eq("id", jobId).eq("user_id", ticket!.user_id).eq("status", job.status).is("video_path", null).select("id").maybeSingle();
  if (updateError || !updated) {
    await admin.storage.from("mv-story-clips").remove([path]);
    return json(409, { error: "job_update_conflict_issue_new_ticket" });
  }
  return json(200, { ok: true, job_id: jobId, bytes: normalized.length, video_codec: "h264", audio_codec: "aac" });
});
