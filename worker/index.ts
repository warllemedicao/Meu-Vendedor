import { handleGoogleFlow } from "./google-flow.ts";
import { handleShopeeCatalogCache } from "./shopee-catalog-cache.ts";

interface WorkerEnv extends WorkerBindings {
  MV_SYNC_JOB_TOKEN: string;
  MV_VIDEO_WORKER_SECRET: string;
  MV_SUPABASE_PUBLISHABLE_KEY: string;
}

const marketplaceCron = "*/30 * * * *";
const videoCron = "* * * * *";
const automaticProductsCron = "*/2 * * * *";
const videoWorkerUrl = "https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/video-generation-worker";

async function auditBrowserLimits(env: WorkerEnv): Promise<void> {
  if (env.MV_FLOW_EXECUTOR_URL || !env.BROWSER) return;
  try {
    const limits = await env.BROWSER.limits();
    console.info(JSON.stringify({ event: "google_flow_browser_limits", activeSessions: limits.activeSessions.length,
      maxConcurrentSessions: limits.maxConcurrentSessions, allowedBrowserAcquisitions: limits.allowedBrowserAcquisitions,
      timeUntilNextAllowedBrowserAcquisition: limits.timeUntilNextAllowedBrowserAcquisition, usedBrowserTimeSeconds: limits.usedBrowserTimeSeconds ?? null }));
  } catch { console.warn(JSON.stringify({ event: "google_flow_browser_limits_unavailable" })); }
}

async function syncMarketplace(env: WorkerEnv): Promise<void> {
  if (!env.MV_SYNC_JOB_TOKEN) throw new Error("marketplace_scheduler_not_configured");
  const response = await fetch("https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/marketplace", {
    method: "POST",
    headers: { "x-mv-job-token": env.MV_SYNC_JOB_TOKEN, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(140_000),
    redirect: "manual",
  });
  if (!response.ok) throw new Error(`marketplace_scheduler_http_${response.status}`);
}

async function processVideoQueue(env: WorkerEnv): Promise<void> {
  if (!env.MV_VIDEO_WORKER_SECRET || !env.MV_SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("video_scheduler_not_configured");
  }
  let response: Response;
  try {
    response = await fetch(videoWorkerUrl, {
      method: "POST",
      headers: {
        "apikey": env.MV_SUPABASE_PUBLISHABLE_KEY,
        "x-worker-secret": env.MV_VIDEO_WORKER_SECRET,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(15_000),
      redirect: "manual",
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    const sanitized = [env.MV_VIDEO_WORKER_SECRET, env.MV_SUPABASE_PUBLISHABLE_KEY]
      .filter(Boolean).reduce((message, secret) => message.split(secret).join("[redacted]"), reason);
    console.error(JSON.stringify({ event: "video_scheduler_fetch_failed", reason: sanitized.slice(0, 300) }));
    throw new Error("video_scheduler_request_failed");
  }
  if (response.status === 503) {
    const body = (await response.text()).trim();
    if (body === '{"error":"processor_disabled"}') {
      console.warn("video_processor_disabled");
      return;
    }
  }
  if (!response.ok) throw new Error(`video_scheduler_http_${response.status}`);
}

async function processAutomaticProducts(env: WorkerEnv): Promise<void> {
  if (!env.MV_VIDEO_WORKER_SECRET || !env.MV_SUPABASE_PUBLISHABLE_KEY) return;
  try {
    const response = await fetch("https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/divulgador-produtos-automatico", {
      method: "POST", headers: { apikey: env.MV_SUPABASE_PUBLISHABLE_KEY, "x-worker-secret": env.MV_VIDEO_WORKER_SECRET, "Content-Type": "application/json" },
      body: JSON.stringify({action:"tick"}), redirect:"manual", signal:AbortSignal.timeout(15_000),
    });
    if (!response.ok) console.warn("automatic_products_scheduler_unavailable", response.status);
  } catch { console.warn("automatic_products_scheduler_unavailable"); }
}

const worker = {
  fetch(request: Request, env: WorkerEnv) {
    if (new URL(request.url).pathname.startsWith("/api/google-flow/")) return handleGoogleFlow(request, env);
    if (new URL(request.url).pathname === "/api/shopee-catalog") return handleShopeeCatalogCache(request, env);
    return env.ASSETS.fetch(request);
  },
  async scheduled(controller: { cron: string }, env: WorkerEnv): Promise<void> {
    if (controller.cron === marketplaceCron) return syncMarketplace(env);
    if (controller.cron === videoCron) { await Promise.all([processVideoQueue(env), auditBrowserLimits(env)]); return; }
    if (controller.cron === automaticProductsCron) return processAutomaticProducts(env);
    throw new Error("unsupported_cron_trigger");
  },
};

export default worker;
