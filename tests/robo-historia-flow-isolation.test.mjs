import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const manifest = JSON.parse(read("executors/historia_flow/PARIDADE.json"));
test("módulos treinados foram copiados com hashes idênticos", () => {
  assert.equal(manifest.sourceRef, "8e661568685358f4ec25d91eaa645119407076e2");
  for (const [relative, hash] of Object.entries(manifest.files)) {
    const path = "executors/historia_flow/" + relative;
    assert.ok(existsSync(new URL("../" + path, import.meta.url)), path);
    const actual = execFileSync("git", ["hash-object", path], {encoding:"utf8"}).trim();
    assert.equal(actual, hash, path);
  }
});
test("Modal de Histórias tem nomes exclusivos", () => {
  const source = read("executors/historia_flow/modal_app.py");
  assert.match(source, /modal\.App\("meu-vendedor-historia-flow"\)/);
  assert.match(source, /modal\.Secret\.from_name\("mv-historia-flow-control"\)/);
  assert.match(source, /modal\.Volume\.from_name\("mv-historia-flow-profile"/);
  for (const forbidden of ["meu-vendedor-private-browser", "mv-private-browser-profile", "mv-private-browser-control", "meu-vendedor-flow", "mv-flow-control"]) assert.ok(!source.includes(forbidden), forbidden);
});
test("implantação permanece manual e bloqueada até validar contrato da Edge Function",()=>{
  const workflow = read(".github/workflows/deploy-historias-flow-modal.yml");
  const script = read("scripts/deploy-historias-flow-executor.py");
  assert.ok(!workflow.includes("branches: [main]"));
  assert.match(script,/HIST_FLOW_MIGRATION_APPROVED/);
  assert.match(script,/executors\/historia_flow\/modal_app.py/);
});
test("Produtos continua independente e implementação antiga não é fonte",()=>{
  const source = read("executors/google-flow/modal_app.py");
  assert.match(source,/meu-vendedor-flow/);
  assert.ok(!existsSync(new URL("../executors/robo_historia_flow/browser.py", import.meta.url)));
});

test("Histórias usa somente um visor enquadrado no retângulo sem botão de ampliação", () => {
  const ui = read("src/components/auth/FlowBrowserAccounts.tsx");
  assert.match(ui, /aspect-\[8\/5\]/);
  assert.match(ui, /min-w-0 w-full overflow-hidden/);
  assert.ok(!ui.includes("viewerExpanded"));
  assert.ok(!ui.includes("Ampliar navegador"));
  assert.ok(!ui.includes("Voltar à página"));
  assert.ok(!ui.includes('h-[480px]'));
});
test("Erros do executor preservam somente códigos diagnósticos controlados", () => {
  const bridge = read("executors/historia_flow/compat_control.py");
  const edge = read("supabase/functions/hist-flow-browser/index.ts");
  assert.match(bridge, /hist_flow_native_operation_failed/);
  assert.match(bridge, /SAFE_NATIVE_ERRORS/);
  assert.match(edge, /executorDetail/);
});

test("Google Flow voltou à página Início", () => {
  const page = read("src/app/page.tsx");
  assert.match(page, /title: "Google Flow"/);
  assert.match(page, /link: "Abrir Google Flow"/);
  assert.match(page, /href: "\/entrar#google"/);
});
test("A visualização não encerra o Chrome ao mudar seu tamanho", () => {
  const ui = read("src/components/auth/FlowBrowserAccounts.tsx");
  assert.ok(!ui.includes("onClick={() => setViewerExpanded"));
  assert.match(ui, /Encerrar e salvar login/);
});

test("Relatório diferencia clique solicitado, navegação e erro 409 específico", () => {
  const bridge = read("executors/historia_flow/compat_control.py");
  const edge = read("supabase/functions/hist-flow-browser/index.ts");
  const frontend = read("src/components/auth/FlowBrowserAccounts.tsx");
  assert.match(bridge, /recent_stage_events/);
  assert.match(bridge, /stage_diagnostic/);
  assert.match(bridge, /flow_project_not_active/);
  assert.match(bridge, /new_project_button_not_found/);
  assert.match(edge, /lastAction/);
  assert.match(edge, /failed:/);
  assert.match(frontend, /Última ação registrada/);
  assert.match(frontend, /isso não prova um clique errado/);
  assert.match(frontend, /marcou tentativa de clique/);
});

test("Histórias adapta apenas Padrões de vídeo sem alterar o treinamento das imagens", () => {
  const source = read("executors/historia_flow/story_video_settings.py");
  const modal = read("executors/historia_flow/modal_app.py");
  assert.match(modal, /configure_flow_agent = configure_story_video_settings/);
  assert.match(source, /_video_defaults_row/);
  assert.match(source, /_video_option_scope/);
  assert.match(source, /_option\(video_scope, "9:16"\)/);
  assert.match(source, /_option\(video_scope, "16:9"\)/);
  assert.match(source, /story_video_ratio_verified/);
  assert.match(source, /story_video_back_to_agent/);
  assert.match(source, /story_video_back_to_composer/);
  assert.ok(!source.includes("Padrão da geração de imagens"));
  assert.ok(!source.includes("click_flow_generate"));
  assert.ok(!source.includes('get_by_role("button", name="Salvar")'));
});
