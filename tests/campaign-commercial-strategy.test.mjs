import test from "node:test";
import assert from "node:assert/strict";
import { commercialInstruction } from "../supabase/functions/campaign-content/_shared/commercial-strategy.ts";
import { normalizeProductFacts } from "../supabase/functions/campaign-content/_shared/product-facts.ts";
test("direction uses category and presentation",()=>{
  const prompt= commercialInstruction("Parafusadeira",8,normalizeProductFacts({presentation:"presenter"}));
  assert.match(prompt,/empunhadura/);
  assert.match(prompt,/0–2s/);
  assert.match(prompt,/2–6s/);
  assert.match(prompt,/6–8s/);
  assert.match(prompt,/meta de 16 palavras/);
  assert.match(prompt,/Apresentador selecionado/);
});
test("unknown products remain conservative and voiceover excludes speaking presenter",()=>{
  const prompt=commercialInstruction("Produto X",6,normalizeProductFacts({}));
  assert.match(prompt,/fisicamente plausível/);
  assert.match(prompt,/sem personagem falando/);
  assert.match(prompt,/0–1.5s/);
  assert.match(prompt,/meta de 12 palavras/);
});
test("all supported durations use the correct word budget",()=>{
  for(const seconds of [6,7,8,10]){
    const prompt=commercialInstruction("Camisa",seconds,normalizeProductFacts({}));
    assert.ok(prompt.includes("meta de "+seconds*2+" palavras"));
    assert.match(prompt,/caimento/);
  }
});
