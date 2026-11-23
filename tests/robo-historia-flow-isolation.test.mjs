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

test("Histórias permite ampliar o mesmo iframe sem modificar zoom nem seletores", () => {
  const ui = read("src/components/auth/FlowBrowserAccounts.tsx");
  assert.match(ui, /viewerExpanded/);
  assert.match(ui, /Ampliar navegador/);
  assert.match(ui, /Voltar à página/);
  assert.match(ui, /1280 × 800/);
  assert.ok(!ui.includes('h-[480px]'));
});
test("Erros do executor preservam somente códigos diagnósticos controlados", () => {
  const bridge = read("executors/historia_flow/compat_control.py");
  const edge = read("supabase/functions/hist-flow-browser/index.ts");
  assert.match(bridge, /hist_flow_native_operation_failed/);
  assert.match(bridge, /flow_\[a-z_\]/);
  assert.match(edge, /executorDetail/);
});
