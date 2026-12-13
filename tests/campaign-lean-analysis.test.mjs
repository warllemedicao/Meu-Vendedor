import test from "node:test";
import assert from "node:assert/strict";
import {selectAnalysisImages,ANALYSIS_IMAGE_BUDGET,leanInstruction,completeLeanContent} from "../supabase/functions/campaign-content/_shared/lean-analysis.ts";
import {normalizeProductFacts} from "../supabase/functions/campaign-content/_shared/product-facts.ts";
import {analyzeCampaignImage} from "../supabase/functions/campaign-content/_shared/content.ts";
const img=n=>({bytes:new Uint8Array(n),mime:"image/jpeg"});
test("keeps primary and enforces total image budget",()=>{
 const primary=img(1200000), large=img(1200000), small=img(500000);
 assert.deepEqual(selectAnalysisImages(primary,[large,small]),[primary,small]);
 assert.throws(()=>selectAnalysisImages(img(ANALYSIS_IMAGE_BUDGET+1),[]),/campaign_primary_image_too_large/);
});
test("lean instructions do not request duplicate prompts or contradictory presenter",()=>{
 const prompt=leanInstruction("Aspirador",10,normalizeProductFacts({presentation:"voiceover",description:"Aspirador 2 em 1"}));
 assert.match(prompt,/sem personagem falando/);assert.ok(!prompt.includes("promptPt"));assert.ok(!prompt.includes("promptEn"));
});
test("canonical dialogue is compiled from compact response",()=>{
 const output={details:"Caneca",benefits:[],speech:"Confira esta caneca no link!",caption:"Caneca",hashtags:["#Caneca"],visualDirection:"Close na alça.",shortDirection:"Close."};
 const result=completeLeanContent(output);
 assert.ok(result.promptPt.includes(output.speech));assert.ok(result.promptEn.includes(output.speech));
});
test("lean request creates and reviews without bilingual prompt output",async()=>{
 const output={details:"Caneca",benefits:[],speech:"Confira esta caneca no link!",caption:"Caneca",hashtags:["#Caneca"],visualDirection:"Close na alça.",shortDirection:"Close."};
 const requests=[];
 const result=await analyzeCampaignImage({...img(1200000),title:"Caneca",seconds:8,notes:"",additional:[img(1200000),img(500000)],productFacts:normalizeProductFacts({})},{groq:"test"},async(_,init)=>{
  requests.push(JSON.parse(init.body));return Response.json({choices:[{message:{content:JSON.stringify(requests.length===1?output:{})}}]});
 });
 assert.equal(requests.length,2);assert.equal(result.reviewStatus,"reviewed");
 assert.equal(requests[0].messages[1].content.filter(p=>p.type==="image_url").length,2);
 assert.equal(requests[1].messages[1].content.filter(p=>p.type==="image_url").length,0);
 assert.ok(initBytes(requests[0])<3000000);
 assert.ok(initBytes(requests[1])<10000);
});
function initBytes(value){return new TextEncoder().encode(JSON.stringify(value)).length;}
