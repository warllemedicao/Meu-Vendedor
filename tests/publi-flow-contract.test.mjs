import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL("../"+path, import.meta.url), "utf8");
test("Publicacoes uses manual product input and independent browser", () => {
 const entry=read("src/components/videos/publi_flow_entry.tsx");
 const campaign=read("src/components/videos/publi_flow_campaign.tsx");
 const flow=read("src/components/videos/publi_flow_production.tsx");
 const bridge=read("supabase/functions/publi-flow-browser/index.ts");
 assert.match(entry,/platform:"Manual"/); assert.match(entry,/owned:false/);
 assert.match(campaign,/analyzeProductCampaign\(product, user.id, notes, seconds, photo\)/);
 assert.doesNotMatch(campaign,/marketplaceAction|generate_link/);
 assert.match(flow,/invoke<BrowserResult>\("publi-flow-browser"/);
 assert.match(bridge,/MV_PUBLI_FLOW_URL/);
 assert.doesNotMatch(bridge,/MV_PRIVATE_BROWSER_/);
 assert.match(read("publi_flow/modal_app.py"),/mv-publi-flow-profile/);
 assert.match(read("src/components/videos/PublicationWorkspace.tsx"),/<PublicacaoFlowEntry \/>/);
});

test("Publicacoes simplified entry retains references and browser diagnostics", () => {
 const entry=read("src/components/videos/publi_flow_entry.tsx");
 const campaign=read("src/components/videos/publi_flow_campaign.tsx");
 const connection=read("src/components/auth/publi_flow_connection.tsx");
 assert.match(entry,/initialPhotos=\{photos\}/);
 assert.match(campaign,/useState<File\[\]>\(initialPhotos\)/);
 assert.match(connection,/Iniciar navegador/);
 assert.match(connection,/Opções avançadas/);
 assert.match(connection,/const state = await invoke\("status"\)/);
});

test("Publicações mantém sessão durante preparação e recupera prontidão sem repetir geração", () => {
 const connection=read("src/components/auth/publi_flow_connection.tsx");
 const production=read("src/components/videos/publi_flow_production.tsx");
 assert.match(connection,/40_000/);
 assert.match(connection,/15 \* 60_000/);
 assert.match(production,/if \(existing.running !== true\) await call\("start"/);
 assert.match(production,/stage === "chrome_not_running" && !recovered/);
 assert.match(production,/submissionAttempted.current = true;\s*setSubmitted\(true\);\s*const staged = await call\("stage"/);
 assert.match(production,/Verificar novamente/);
});

test("Publicações tem gatilho único de geração e detalhes recolhidos",()=>{const p=read("src/components/videos/publi_flow_production.tsx");const c=read("src/components/videos/publi_flow_campaign.tsx");assert.match(p,/if \(await start\(\)\) await generate\(true\)/);assert.match(c,/Detalhes do vídeo/);assert.match(c,/window.open\(GENERATOR_LINKS\[generator\]/);});
