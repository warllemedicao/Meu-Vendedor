import test from "node:test";
import assert from "node:assert/strict";
import { analyzeFlowProduct } from "../supabase/functions/campaign-content/_shared/flow-analysis.ts";
import { WRITER_PROMPT } from "../supabase/functions/campaign-content/_shared/escritor_prompt.ts";
import { FLOW_DIRECTOR_PROMPT } from "../supabase/functions/campaign-content/_shared/diretor_flow_prompt.ts";
const speech = "Aquele peso no braço acabou. Agora, com essa sucção forte e leveza, limpo o chão e o sofá sem nem perceber o esforço.";
const keys = { writer: "groq-test", director: "gemini-test" };
const image = { bytes: new Uint8Array([255,216,255]), mime: "image/jpeg" };
const prompt = "Vertical 9:16, 10 seconds. Hands demonstrate the vacuum. Off-camera Brazilian Portuguese voiceover: " + speech;
function mock(outputs, calls) {
 return async (_url, opts) => {
  calls.push(JSON.parse(opts.body));
  const text = outputs.shift();
  if (String(_url).includes("generativelanguage.googleapis.com")) {
    return Response.json({candidates:[{finishReason:"STOP", content:{parts:[{text}]}}]});
  }
  return Response.json({choices:[{finish_reason:"stop",message:{content:text}}]});
 };
}
test("Flow: two isolated calls, approved writer, original speech and POV mode", async () => {
 const calls = [];
 const result = await analyzeFlowProduct("Gaabor", image, {mode:"voiceover"}, keys, mock([speech,prompt],calls));
 assert.equal(calls.length,2);
 assert.equal(calls[0].messages[0].content,WRITER_PROMPT);
 assert.equal(calls[0].max_completion_tokens,100);
 assert.deepEqual(JSON.parse(calls[0].messages[1].content[0].text),{titulo:"Gaabor"});
 assert.equal(calls[1].systemInstruction.parts[0].text,FLOW_DIRECTOR_PROMPT);
 const data=JSON.parse(calls[1].contents[0].parts[0].text);
 assert.equal(data.fala,speech);
 assert.match(data.apresentacao,/no visible presenter face/);
 assert.equal(result.speech,speech);
 assert.equal(result.flowPrompt,prompt);
});
test("Flow: rejects modified dialogue", async () => {
 await assert.rejects(analyzeFlowProduct("Gaabor",image,{mode:"presenter"},keys,mock([speech,"Different dialogue"],[])),/flow_speech_integrity/);
});
test("Flow forwards product evidence and a supplementary reference, and identifies the presenter", async () => {
 const calls = [];
 const directed = "Vertical 9:16, 10 seconds. Ana demonstrates the product. Ana says in Brazilian Portuguese: " + speech;
 const result = await analyzeFlowProduct("Gaabor", image, {mode:"presenter", presenterName:"Ana", presenterIdentity:"Selected reference"}, keys, mock([speech, directed], calls), {fatos:[{value:"2 em 1"}]}, [{...image,bytes:new Uint8Array([1,2,3])}]);
 assert.equal(calls.length,2);
 assert.equal(calls[0].temperature,0.6);
 assert.equal(calls[0].reasoning_effort,"none");
 assert.deepEqual(JSON.parse(calls[0].messages[1].content[0].text),{titulo:"Gaabor",fatos:[{value:"2 em 1"}]});
 assert.equal(calls[0].messages[1].content.filter(part=>part.type==="image_url").length,2);
 assert.equal(JSON.parse(calls[1].contents[0].parts[0].text).personagem,"Ana");
 assert.equal(result.flowPrompt,directed);
});

test("Flow: 429 stops the chain", async () => {
 let calls=0;
 await assert.rejects(analyzeFlowProduct("Gaabor",image,{mode:"voiceover"},keys,async()=>{calls++;return new Response("",{status:429,headers:{"retry-after":"60"}})}),{message:"flow_rate_limit",retryAfter:60});
 assert.equal(calls,1);
});
