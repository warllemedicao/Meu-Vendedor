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
  if (action !== "start")
    return reply({ error: "invalid_action" }, 400);

  const githubToken = Deno.env.get("YT_CREATE_GITHUB_DISPATCH_TOKEN");
  if (!githubToken)
    return reply({ ready: false, error: "github_dispatch_not_configured",
      message: "GitHub não configurado para iniciar o emulador: falta o segredo YT_CREATE_GITHUB_DISPATCH_TOKEN no Supabase. A geração permanece bloqueada." }, 503);
  try {
    const response = await fetch(
      "https://api.github.com/repos/warllemedicao/Android-Create-Lab/actions/workflows/android-playstore-preflight.yml/dispatches",
      { method: "POST", headers: {
        Authorization: "Bearer " + githubToken, "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json",
      }, body: JSON.stringify({ ref: "main" }), signal: AbortSignal.timeout(12000) }
    );
    if (response.status !== 204)
      return reply({ ready: false, error: "github_dispatch_failed",
        message: "GitHub recusou a inicialização do diagnóstico (" + response.status + "). Verifique a permissão Actions:write." }, 502);
    return reply({ ready: false, status: "preflight_dispatched",
      message: "Diagnóstico do Android iniciado no GitHub Actions. O YouTube Create ainda não foi instalado ou autenticado; Gerar vídeo permanece bloqueado." });
  } catch {
    return reply({ ready: false, error: "github_unreachable",
      message: "Não foi possível contatar o GitHub. Nenhum vídeo foi gerado." }, 502);
  }
});
