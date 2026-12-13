import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCampaignImage } from "../supabase/functions/campaign-content/_shared/content.ts";
import { normalizeProductFacts } from "../supabase/functions/campaign-content/_shared/product-facts.ts";
import { validateReviewedCampaign } from "../supabase/functions/campaign-content/_shared/commercial-review.ts";
const speech="Veja esta caneca. Confira no link!";
const good={visualDirection:"Exibir caneca em close.",shortDirection:"Close na caneca.",details:"Caneca",benefits:[],speech,caption:"Caneca",hashtags:["#Caneca"],promptPt:"Mostrar caneca. "+speech,promptEn:"Show mug. "+speech};
const input={title:"Caneca",notes:"",seconds:8,bytes:new Uint8Array([1,2,3]),mime:"image/png",productFacts:normalizeProductFacts({})};
const response=value=>Response.json({choices:[{message:{content:JSON.stringify(value)}}]});
test("director replaces draft, retains speech and disclosure",async()=>{
 let calls=0;
 const result=await analyzeCampaignImage(input,{groq:"test"},async()=>response(++calls===1?{...good,speech:"Promoção imperdível!"}:good));
 assert.equal(calls,2);assert.equal(result.speech,speech);assert.equal(result.reviewStatus,"reviewed");assert.ok(result.hashtags.includes("#Publicidade"));
});
test("rejects mismatched dialogue and excessive speech",()=>{
 assert.throws(()=>validateReviewedCampaign({...good,promptEn:"Wrong speech"},8),/dialogue_mismatch/);
 assert.throws(()=>validateReviewedCampaign({...good,speech:"palavra ".repeat(21)},8),/speech_too_long/);
});
test("review failure preserves unreviewed draft with bounded fallback",async()=>{
 let calls=0;
 const result=await analyzeCampaignImage(input,{groq:"test",gemini:"test"},async()=>++calls===1?response(good):new Response("",{status:503}));
 assert.equal(calls,3);assert.equal(result.reviewStatus,"unreviewed");assert.equal(result.speech,speech);
});
test("review can recover with a different provider",async()=>{
 let calls=0;
 const result=await analyzeCampaignImage(input,{groq:"test",gemini:"test"},async()=>{calls++;return calls===1?response(good):calls===2?new Response("",{status:503}):Response.json({candidates:[{content:{parts:[{text:JSON.stringify(good)}]}}]});});
 assert.equal(calls,3);assert.equal(result.reviewStatus,"reviewed");assert.equal(result.provider,"google-gemini-vision");
});

test("review tries the alternate provider after the text model fails",async()=>{
 const hosts=[];
 const result=await analyzeCampaignImage(input,{openrouter:"test",groq:"test",gemini:"test"},async(url)=>{
   const host=new URL(String(url)).hostname;hosts.push(host);
   if(host==="api.groq.com")return hosts.length===1?response(good):new Response("",{status:429});
   if(host==="openrouter.ai")return response(good);
   return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(good)}]}}]});
 });
 assert.deepEqual(hosts,["api.groq.com","api.groq.com","openrouter.ai"]);
 assert.equal(result.reviewStatus,"reviewed");
});
test("uses a separate text model without passing the photos again",async()=>{
 const models=[];
 const result=await analyzeCampaignImage(input,{openrouter:"test",groq:"test"},async(url,init)=>{
   if(new URL(String(url)).hostname==="openrouter.ai")return new Response("",{status:503});
   models.push(JSON.parse(init.body).model);
   return response(good);
 });
 assert.deepEqual(models,["qwen/qwen3.8-27b","openai/gpt-oss-120b"]);
 assert.equal(result.reviewStatus,"reviewed");
});
