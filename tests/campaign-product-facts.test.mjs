import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProductFacts } from "../supabase/functions/campaign-content/_shared/product-facts.ts";

test("normalizes seller, catalog and user evidence separately, retaining conflicts", () => {
  const result = normalizeProductFacts({specifications:["127 V","127 V",""],variations:["220 V"],description:"Descrição",price:"R$ 99",categories:["Casa"],notes:"Conferir",conflictingVoltage:true,presentation:"presenter"});
  assert.equal(result.facts.filter(f=>f.field==="specification").length,1);
  assert.equal(result.facts.find(f=>f.field==="description").source,"seller");
  assert.equal(result.facts.find(f=>f.field==="display_price_not_verified_live").source,"catalog");
  assert.equal(result.facts.find(f=>f.field==="notes").source,"user");
  assert.equal(result.conflicts.length,1);
  assert.equal(result.presentation,"presenter");
  assert.equal(new Set(result.facts.map(f=>f.id)).size,result.facts.length);
});
test("missing or malformed context never fabricates facts and caps entries",()=>{
  assert.deepEqual(normalizeProductFacts(null),{facts:[],conflicts:[],presentation:"voiceover"});
  const result=normalizeProductFacts({specifications:Array.from({length:50},(_,i)=>i+"x".repeat(500)),description:"a".repeat(4000),price:99,conflictingVoltage:"true"});
  assert.equal(result.facts.length,13);
  assert.equal(result.facts[0].value.length,180);
  assert.equal(result.facts.at(-1).value.length,1800);
  assert.equal(result.conflicts.length,0);
});
