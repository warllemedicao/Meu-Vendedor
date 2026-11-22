import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const products = read("executors/google-flow/modal_app.py");
const stories = read("executors/robo_historia_flow/modal_app.py");
const pick = (source, regex) => source.match(regex)?.[1];
test("Modal App, Dict e Secret não colidem com Produtos",()=>{
 for(const [regex,label] of [[/modal\.App\('([^']+)'\)/,"app"],[/modal\.Dict\.from_name\('([^']+)'/,"dict"],[/modal\.Secret\.from_name\('([^']+)'\)/,"secret"]]){
  const a=pick(products,regex),b=pick(stories,regex);assert.ok(a&&b,label+" ausente");assert.notEqual(a,b,label+" colide");
 }
});
test("nomes de Produtos não aparecem no executor de Histórias",()=>{
 for(const x of ["meu-vendedor-flow","mv-flow-control","mv-flow-browser-sessions"]) assert.ok(!stories.includes(x),x);
});
test("cópia resolve arquivos a partir de sua pasta",()=>{
 assert.match(stories,/Path\(__file__\)\.parent/);assert.ok(!stories.includes("executors/google-flow"));
});
test("Produtos não referencia o executor de Histórias",()=>{
 const roots=[".github","scripts","worker","supabase/functions/hyperbrowser-profile","supabase/functions/video-generation","src/components/videos","src/components/auth"];
 const walk=(dir)=>readdirSync(dir).flatMap(n=>{const full=join(dir,n);return statSync(full).isDirectory()?walk(full):[full]});
 for(const root of roots)for(const file of walk(new URL("../"+root,import.meta.url).pathname)){
  if(file.endsWith("/.github/workflows/deploy-historias-flow-modal.yml") || file.endsWith("/scripts/deploy-historias-flow-executor.py")) continue;
  assert.ok(!readFileSync(file,"utf8").includes("robo_historia_flow"),file);
}
});
