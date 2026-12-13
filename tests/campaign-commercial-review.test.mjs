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
test("review failure does not silently approve draft or repeat calls",async()=>{
 let calls=0;
 await assert.rejects(analyzeCampaignImage(input,{groq:"test",gemini:"test"},async()=>++calls===1?response(good):new Response("",{status:503})));
 assert.equal(calls,2);
});
