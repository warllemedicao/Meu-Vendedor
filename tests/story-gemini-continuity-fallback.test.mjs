import test from "node:test";
import assert from "node:assert/strict";
import { generateStoryText, hasContinuityContract } from "../supabase/functions/story-studio/shared/providers.ts";
import { withContinuitySchema } from "../supabase/functions/story-studio/shared/continuidade/estado.ts";
import { auditLiteraryStructure } from "../supabase/functions/story-studio/shared/historia-original.ts";
import { retentionCraft } from "../supabase/functions/story-studio/shared/literary-techniques.ts";
const schema={type:"object",properties:{scenes:{type:"array",minItems:1,maxItems:1,items:withContinuitySchema({type:"object",properties:{number:{type:"integer"}},required:["number"]})}},required:["scenes"]};
const state={positions:[{character:"Jubileu",location:"varanda",anchor:"porta",posture:"em pé"}],objects:[]};
const valid={scenes:[{number:1,continuity:{start:state,end:state,passages:[],movements:[],cutReason:""}}]};
const env=key=>["HIST_ROTEIRO_GEMINI_API_KEY","HIST_ROTEIRO_GROQ_API_KEY"].includes(key)?"test-key":undefined;
const response=body=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:JSON.stringify(body)}}]}));
test("nested continuity is excluded from Gemini API schema but contract is still validated",async()=>{
 assert.equal(hasContinuityContract(schema),true);
 assert.deepEqual(await generateStoryText({env,gemini:async(instruction,payload,maxTokens,purpose,transportSchema)=>{assert.equal(transportSchema,undefined);assert.match(instruction,/JSON schema obrigatório/);assert.match(instruction,/continuity/);return valid},request:async()=>{throw Error("unexpected fallback")}},"direction","adapt",{},2000,schema),valid);
});
test("Gemini 400 falls back to Groq and preserves continuity",async()=>{
 let calls=0;
 assert.deepEqual(await generateStoryText({env,gemini:async()=>{throw Error("gemini_request_rejected")},request:async()=>{calls++;return response(valid)}},"direction","adapt",{},2000,schema),valid);
 assert.equal(calls,1);
});
test("missing continuity is not accepted silently",async()=>{
 const result=await generateStoryText({env,gemini:async()=>({scenes:[{number:1}]}),request:async()=>response(valid)},"direction","adapt",{},2000,schema);
 assert.deepEqual(result,valid);
});
test("simple literary schema is still sent to Gemini unchanged",async()=>{
 const simple={type:"object",properties:{story:{type:"string"}},required:["story"]};
 assert.equal(hasContinuityContract(simple),false);
 const result=await generateStoryText({env:key=>key==="HIST_ROTEIRO_GEMINI_API_KEY"?"test":undefined,gemini:async(i,p,m,purpose,transportSchema)=>{assert.deepEqual(transportSchema,simple);return {story:"Texto."}},request:async()=>{throw Error("unexpected")}},"literary-write","write",{},2000,simple);
 assert.equal(result.story,"Texto.");
});
test("literal code artifacts are rejected before adaptation",()=>{
 const story="Jubileu ajeita o chapéu no quarto.\nJubileu: Vou lá!\nEle bate a mão no/**/*.{format} lombo do cavalo.";
 assert.ok(auditLiteraryStructure(story,["Jubileu"]).some(x=>x.includes("fragmento de código")));
 assert.match(retentionCraft,/sem pular preparação/);
 assert.match(retentionCraft,/sem depender/);
});
