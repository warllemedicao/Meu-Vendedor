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
