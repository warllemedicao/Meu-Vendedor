// Isolated Android upload pairing endpoint. Does not modify the Google Flow robots.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const MAX_BYTES = 100 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-ytc-job-id, x-ytc-upload-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hash = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))).map(x => x.toString(16).padStart(2, "0")).join("");
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x => x.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json(503, { error: "server_not_configured" });
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const type = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type === "application/json") {
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) return json(401, { error: "missing_user_token" });
    const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: authError } = await auth.auth.getUser(bearer);
    if (authError || !user || user.is_anonymous) return json(401, { error: "invalid_user_token" });
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || !("action" in body) || body.action !== "issue") return json(400, { error: "invalid_action" });
    // Create a dedicated import job; never claim a preexisting generation job.
    const { data: job, error: jobError } = await admin.from("mv_ytc_jobs")
      .insert({ user_id: user.id, prompt: "Importação Android YouTube Create", images: [], status: "preparing" })
      .select("id").single();
    if (jobError || !job) return json(500, { error: "job_creation_failed" });
    const secret = token();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const { error: ticketError } = await admin.from("mv_ytc_upload_tickets").insert({
      job_id: job.id, user_id: user.id, token_hash: await hash(secret), expires_at: expiresAt,
    });
    if (ticketError) {
      await admin.from("mv_ytc_jobs").delete().eq("id", job.id).eq("user_id", user.id);
      return json(500, { error: "ticket_creation_failed" });
    }
    return json(200, { ok: true, job_id: job.id, upload_token: secret, expires_at: expiresAt });
  }
  if (type !== "video/mp4") return json(415, { error: "mp4_required" });
  const jobId = req.headers.get("x-ytc-job-id")?.trim();
  const secret = req.headers.get("x-ytc-upload-token")?.trim();
  if (!jobId || !UUID.test(jobId) || !secret || !/^[0-9a-f]{64}$/i.test(secret)) return json(401, { error: "invalid_upload_credentials" });
  const { data: ticket, error: ticketError } = await admin.from("mv_ytc_upload_tickets")
    .select("id,user_id,job_id,expires_at,consumed_at")
    .eq("job_id", jobId).eq("token_hash", await hash(secret)).maybeSingle();
  if (ticketError || !ticket || ticket.consumed_at || Date.parse(ticket.expires_at) <= Date.now())
    return json(401, { error: "ticket_expired_or_invalid" });
  const { data: job } = await admin.from("mv_ytc_jobs")
    .select("id,user_id,status,video_path,cancel_requested").eq("id", jobId).eq("user_id", ticket.user_id).maybeSingle();
  if (!job || job.video_path || job.cancel_requested || job.status !== "preparing")
    return json(409, { error: "job_not_ready_for_upload" });
  if (Number(req.headers.get("content-length") || 0) > MAX_BYTES) return json(413, { error: "file_too_large" });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 12 || bytes.length > MAX_BYTES) return json(413, { error: "invalid_file_size" });
  if (String.fromCharCode(...bytes.subarray(4, 8)) !== "ftyp") return json(415, { error: "invalid_mp4_signature" });
  // Atomic claim prevents concurrent replay of a one-time ticket.
  const { data: claimed } = await admin.from("mv_ytc_upload_tickets")
    .update({ consumed_at: new Date().toISOString() }).eq("id", ticket.id).is("consumed_at", null)
    .gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
  if (!claimed) return json(409, { error: "ticket_already_used" });
  const path = `${ticket.user_id}/youtube-create/${jobId}/${crypto.randomUUID()}.mp4`;
  const { error: uploadError } = await admin.storage.from("mv-story-clips")
    .upload(path, bytes, { contentType: "video/mp4", upsert: false });
  if (uploadError) return json(502, { error: "storage_upload_failed_issue_new_ticket" });
  const { data: updated, error: updateError } = await admin.from("mv_ytc_jobs")
    .update({ video_path: path, video_size: bytes.length, status: "completed", progress: 100,
      progress_is_estimate: false, completed_at: new Date().toISOString() })
    .eq("id", jobId).eq("user_id", ticket.user_id).eq("status", "preparing").is("video_path", null)
    .eq("cancel_requested", false).select("id").maybeSingle();
  if (updateError || !updated) {
    await admin.storage.from("mv-story-clips").remove([path]);
    return json(409, { error: "job_update_conflict_issue_new_ticket" });
  }
  return json(200, { ok: true, job_id: jobId, bytes: bytes.length });
});
