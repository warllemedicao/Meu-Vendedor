import test from "node:test";
import assert from "node:assert/strict";
import { generateStoryText, providerOrder } from "../supabase/functions/story-studio/_shared/providers.ts";
import { verifyPromptDialogue, isUnverifiedVisual } from "../supabase/functions/story-studio/_shared/editorial.ts";
const fakeKey=()=> "fake-test-key";
const success=()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}],usage:{prompt_tokens:12,completion_tokens:3,total_tokens:15}}),{status:200});
test("fallback only for explicit rejection; OpenRouter free route is bounded",async()=>{
  const calls=[];
  const result=await generateStoryText({env:fakeKey,gemini:async()=>{throw Error("unexpected Gemini")},request:async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return calls.length===1?new Response("",{status:403}):success();
  }},"creative","Return JSON",{test:true},650);
  assert.deepEqual(result,{ok:true});
  assert.equal(calls.length,2);
  assert.equal(calls[0].body.max_completion_tokens,650);
  assert.equal(calls[0].body.reasoning_effort,"low");
  assert.equal(calls[1].body.model,"openrouter/free");
  assert.deepEqual(calls[1].body.provider.max_price,{prompt:0,completion:0});
  assert.equal(calls[1].body.max_tokens,650);
});
test("invalid JSON never triggers a second inference",async()=>{
  let calls=0;
  await assert.rejects(generateStoryText({env:fakeKey,gemini:async()=>{calls++;return{}},request:async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"invalid"}}]}))}},"creative","JSON",{},650),/story_provider_invalid_response/);
  assert.equal(calls,1);
});
test("missing optional keys preserve existing Gemini fallback",async()=>{
  let calls=0;
  const output=await generateStoryText({env:key=>key==="HIST_ROTEIRO_GEMINI_API_KEY"?"fake":undefined,gemini:async()=>{calls++;return{ok:true}},request:async()=>{throw Error("unexpected")}},"creative","JSON",{},650);
  assert.deepEqual(output,{ok:true});assert.equal(calls,1);
  assert.equal(providerOrder("review")[0],"gemini");
});
test("prompt dialogue and visual placeholders validated without tokens",()=>{
  const dialogue=[{speaker:"Ana",text:"Oi!"},{speaker:"Beto",text:"Tudo bem?"}];
  assert.equal(verifyPromptDialogue('Ana: "Oi!" Beto: "Tudo bem?"',dialogue),true);
  assert.equal(verifyPromptDialogue('Beto: "Oi!" Ana: "Tudo bem?"',dialogue),false);
  assert.equal(verifyPromptDialogue('Ana: "Oi!" Beto: "Tudo bom?"',dialogue),false);
  assert.equal(isUnverifiedVisual("Personagem Ana conforme imagem de referência privada salva."),true);
  assert.equal(isUnverifiedVisual("Tatu de casco marrom, camisa azul."),false);
});
