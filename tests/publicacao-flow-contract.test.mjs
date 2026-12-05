import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL("../"+path, import.meta.url), "utf8");
test("Publicacoes uses manual product input and independent browser", () => {
 const entry=read("src/components/videos/PublicacaoFlowEntry.tsx");
 const campaign=read("src/components/videos/PublicacaoFlowCampaign.tsx");
 const flow=read("src/components/videos/PublicacaoFlowProduction.tsx");
 const bridge=read("supabase/functions/publicacao-flow-browser/index.ts");
 assert.match(entry,/platform:"Manual"/); assert.match(entry,/owned:false/);
 assert.match(campaign,/analyzeProductCampaign\(product, user.id, notes, seconds, photo\)/);
 assert.doesNotMatch(campaign,/marketplaceAction|generate_link/);
 assert.match(flow,/invoke<BrowserResult>\("publicacao-flow-browser"/);
 assert.match(bridge,/MV_PUBLICACAO_FLOW_URL/);
 assert.doesNotMatch(bridge,/MV_PRIVATE_BROWSER_/);
 assert.match(read("publicação_flow/modal_app.py"),/mv-publicacao-flow-profile/);
 assert.match(read("src/components/videos/PublicationWorkspace.tsx"),/<PublicacaoFlowEntry \/>/);
});
