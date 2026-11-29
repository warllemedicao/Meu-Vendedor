// Receives an MP4 exported by the user's Android Automate flow.
// Isolated endpoint: does not change the Flow robots or existing YouTube Create UI.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const MAX_BYTES = 100 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const response = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ error, ...extra }), { status, headers });

Deno.serve(async (req) => {
  if (req.method !== "POST") return response(405, "method_not_allowed");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return response(503, "server_not_configured");
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const jobId = req.headers.get("x-ytc-job-id")?.trim();
  if (!bearer) return response(401, "missing_user_token");
  if (!jobId || !UUID.test(jobId)) return response(400, "invalid_job_id");
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "video/mp4")
    return response(415, "mp4_required");
  const declared = Number(req.headers.get("content-length") || "0");
  if (declared > MAX_BYTES) return response(413, "file_too_large");

  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await auth.auth.getUser(bearer);
  if (authError || !user) return response(401, "invalid_user_token");
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: job, error: lookupError } = await admin.from("mv_ytc_jobs")
    .select("id,user_id,status,video_path,cancel_requested").eq("id", jobId).eq("user_id", user.id).maybeSingle();
  if (lookupError) return response(500, "job_lookup_failed");
  if (!job) return response(404, "job_not_found");
  if (job.cancel_requested || job.status === "cancelled") return response(409, "job_cancelled");
  if (job.status === "completed" || job.video_path) return response(409, "job_already_has_video");
  if (!["claimed", "downloading_images", "preparing", "generating", "exporting", "uploading"].includes(job.status))
    return response(409, "job_not_ready_for_upload");

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 12 || bytes.length > MAX_BYTES) return response(413, "invalid_file_size");
  // ISO BMFF/MP4 must contain the ftyp box at byte offset 4.
  if (String.fromCharCode(...bytes.subarray(4, 8)) !== "ftyp")
    return response(415, "invalid_mp4_signature");

  const path = `${user.id}/youtube-create/${jobId}/${crypto.randomUUID()}.mp4`;
  const { error: uploadError } = await admin.storage.from("mv-story-clips")
    .upload(path, bytes, { contentType: "video/mp4", upsert: false });
  if (uploadError) return response(502, "storage_upload_failed");

  // Conditional update prevents attaching a second video to an already completed job.
  const { data: updated, error: updateError } = await admin.from("mv_ytc_jobs")
    .update({ video_path: path, video_size: bytes.length, status: "completed",
      progress: 100, progress_is_estimate: false, completed_at: new Date().toISOString() })
    .eq("id", jobId).eq("user_id", user.id).is("video_path", null)
    .in("status", ["claimed", "downloading_images", "preparing", "generating", "exporting", "uploading"])
    .eq("cancel_requested", false).select("id").maybeSingle();
  if (updateError || !updated) {
    await admin.storage.from("mv-story-clips").remove([path]);
    return response(409, "job_update_conflict");
  }
  return new Response(JSON.stringify({ ok: true, job_id: jobId, bytes: bytes.length }), {
    status: 200, headers,
  });
});
