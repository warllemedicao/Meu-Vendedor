import { isShopeeReviewer, reviewRestriction } from "../_shared/shopee-review.ts";
// YouTube Create remote: authenticated readiness gate and isolated GitHub Actions preflight.
// IMPORTANT: Android boot / Google Play sign-in != YouTube Create ready.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: CORS });
const uuid = (x: unknown) => typeof x === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_ANON_KEY"))
    return reply({ error: "unauthorized", message: "Faça login para usar a integração." }, 401);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: "Bearer " + token } } });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return reply({ error: "unauthorized", message: "Sessão inválida." }, 401);
  if (isShopeeReviewer(user.id)) return reply({ error: reviewRestriction.code, message: reviewRestriction.message }, 403);
  let payload: Record<string, unknown>;
  try { payload = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  const { action, projectId, sceneNumber } = payload;
  if (!uuid(projectId) || !Number.isInteger(sceneNumber) || Number(sceneNumber) < 1 || Number(sceneNumber) > 12)
    return reply({ error: "invalid_scene", message: "Selecione um projeto e uma cena válidos." }, 400);
  const { data: project, error: projectError } = await supabase.from("mv_story_projects")
    .select("id,scenes").eq("id", projectId).eq("user_id", user.id).maybeSingle();
  if (projectError || !project || !Array.isArray(project.scenes) ||
    !project.scenes.some((scene: { number?: number }) => scene.number === sceneNumber))
    return reply({ error: "scene_not_found", message: "Esta cena não pertence ao seu projeto." }, 404);

  // No implementation can claim readiness until the official app is successfully installed
  // and verified. No credentials, prompt, or image paths ever go to workflow inputs.
  if (action === "generate")
    return reply({ ready: false, error: "youtube_create_not_ready",
      message: "Geração bloqueada: o YouTube Create oficial ainda não foi validado no Android do GitHub. Nenhum vídeo foi enviado." }, 409);
  if (action !== "start" && action !== "status")
    return reply({ error: "invalid_action" }, 400);

  const githubToken = Deno.env.get("YT_CREATE_GITHUB_DISPATCH_TOKEN");
  const workflowPage = "https://github.com/warllemleitorvoz/Android-Create-Lab/actions/workflows/android-interactive-playstore.yml";
  if (!githubToken)
    return reply({ ready: false, configured: false, workflowUrl: workflowPage,
      error: "github_dispatch_not_configured",
      message: "A conexão segura do GitHub ainda precisa ser configurada no Supabase. Abra o workflow da nova conta para iniciar manualmente, sem expor credenciais." }, 503);

  const workflowApi = "https://api.github.com/repos/warllemleitorvoz/Android-Create-Lab/actions/workflows/android-interactive-playstore.yml";
  const headers = {
    Authorization: "Bearer " + githubToken, "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json",
  };
  try {
    // Observe the newest runs first. This is a cost safety gate, not a readiness claim.
    const list = await fetch(workflowApi + "/runs?per_page=12", {
      headers, signal: AbortSignal.timeout(12000),
    });
    if (!list.ok) return reply({ ready: false, workflowUrl: workflowPage,
      error: "github_status_failed", message: "Não foi possível consultar as sessões do Android (" + list.status + "). Nenhuma nova sessão foi iniciada." }, 502);
    const data = await list.json() as { workflow_runs?: Array<{ status?: string; html_url?: string }> };
    const runs = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
    const active = runs.find((run: { status?: string }) => run.status === "queued" ||
      run.status === "in_progress" || run.status === "waiting" || run.status === "pending");
    if (active) return reply({
      ready: false, status: "android_session_active",
      runUrl: typeof active.html_url === "string" ? active.html_url : workflowPage,
      workflowUrl: workflowPage,
      message: "Já existe uma sessão Android em execução. Abra o GitHub Actions para obter o endereço privado e token do painel; não iniciarei outra para economizar minutos.",
    });
    if (action === "status") return reply({
      ready: false, status: "no_active_session", workflowUrl: workflowPage,
      message: "Não há sessão Android ativa. A autenticação Google e a geração automática ainda não estão confirmadas.",
    });
    if (action !== "start") return reply({ error: "invalid_action" }, 400);
    const response = await fetch(workflowApi + "/dispatches", {
      method: "POST", headers,
      body: JSON.stringify({ ref: "main", inputs: { session_minutes: "30" } }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status !== 204)
      return reply({ ready: false, workflowUrl: workflowPage, error: "github_dispatch_failed",
        message: "GitHub recusou o início da sessão (" + response.status + "). Verifique permissões Actions:write." }, 502);
    return reply({ ready: false, status: "android_session_requested",
      workflowUrl: workflowPage,
      message: "Sessão Android de até 30 minutos solicitada na nova conta. Abra a execução para pegar o link e token privados do painel. O YouTube Create ainda exigeoperação manual para vídeo e login." });
  } catch {
    return reply({ ready: false, workflowUrl: workflowPage, error: "github_unreachable",
      message: "Falha ao contatar o GitHub. Confira as execuções antes de tentar novamente, pois a solicitação pode ter sido recebida." }, 502);
  }
});
