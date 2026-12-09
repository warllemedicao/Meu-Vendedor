import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { generateStoryText, providerOrder } from "../supabase/functions/story-studio/shared/providers.ts";
import { verifyPromptDialogue, isUnverifiedVisual } from "../supabase/functions/story-studio/shared/editorial.ts";
import { characterIdentityForPlanning, settingLeakedFromReference } from "../supabase/functions/story-studio/shared/personagens.ts";
const fakeKey=()=> "fake-test-key";
const success=()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}],usage:{prompt_tokens:12,completion_tokens:3,total_tokens:15}}),{status:200});
test("fallback after explicit rejection reaches Qwen then free OpenRouter",async()=>{
  const calls=[];
  const result=await generateStoryText({env:fakeKey,gemini:async()=>{throw Error("unexpected Gemini")},request:async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return calls.length<3?new Response("",{status:403}):success();
  }},"creative","Return JSON",{},650);
  assert.deepEqual(result,{ok:true});
  assert.equal(calls.length,3);
  assert.equal(calls[0].body.max_completion_tokens,650);
  assert.equal(calls[0].body.reasoning_effort,"high");
  assert.equal(calls[1].body.reasoning_effort,"medium");
  assert.equal(calls[1].body.model,"qwen/qwen3.8-27b");
  assert.equal(calls[2].body.model,"openrouter/free");
  assert.deepEqual(calls[2].body.provider.max_price,{prompt:0,completion:0});
});
test("invalid JSON tries another model, at most two inference attempts",async()=>{
  let calls=0;
  await assert.rejects(generateStoryText({env:fakeKey,gemini:async()=>{throw Error("unexpected Gemini")},request:async()=>{calls++;return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"invalid"}}]}))}},"creative","JSON",{},650),/story_provider_invalid_response/);
  assert.equal(calls,2);
});
test("Gemini is emergency fallback when other keys are absent",async()=>{
  let calls=0;
  assert.deepEqual(await generateStoryText({env:key=>key==="HIST_ROTEIRO_GEMINI_API_KEY"?"fake":undefined,gemini:async()=>{calls++;return{ok:true}},request:async()=>{throw Error("unexpected")}},"creative","JSON",{},650),{ok:true});
  assert.equal(calls,1);
  assert.deepEqual(providerOrder("creative"),["groq","groq-qwen","openrouter","cloudflare","gemini"]);
});
test("Cloudflare requires explicit free-only confirmation",async()=>{
  const env=key=>key==="HIST_ROTEIRO_CLOUDFLARE_ACCOUNT_ID"?"a".repeat(32):key==="HIST_ROTEIRO_CLOUDFLARE_API_TOKEN"?"fake":undefined;
  let calls=0;
  const deps={env,gemini:async()=>{throw Error("unexpected")},request:async(url,init)=>{calls++;assert.match(url,/api.cloudflare.com/);assert.equal(JSON.parse(init.body).model,"@cf/openai/gpt-oss-120b");return success()}};
  await assert.rejects(generateStoryText(deps,"creative","JSON",{},650),/story_providers_exhausted/);
  assert.equal(calls,0);
  assert.deepEqual(await generateStoryText({...deps,env:key=>key==="HIST_ROTEIRO_CLOUDFLARE_FREE_ONLY"?"true":env(key)},"creative","JSON",{},650),{ok:true});
  assert.equal(calls,1);
});
test("valid JSON with wrong schema is rejected and another model succeeds",async()=>{
  let calls=0;
  const result=await generateStoryText({env:fakeKey,gemini:async()=>{throw Error("unexpected")},request:async()=>++calls===1?new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:'{"wrong":true}'}}]})):success()},"creative","JSON",{},650,{type:"object",required:["ok"],properties:{ok:{type:"boolean"}}});
  assert.deepEqual(result,{ok:true});assert.equal(calls,2);
});
test("prompt dialogue and visual placeholders validated without tokens",()=>{
  const dialogue=[{speaker:"Ana",text:"Oi!"},{speaker:"Beto",text:"Tudo bem?"}];
  assert.equal(verifyPromptDialogue('Ana: "Oi!" Beto: "Tudo bem?"',dialogue),true);
  assert.equal(verifyPromptDialogue('Beto: "Oi!" Ana: "Tudo bem?"',dialogue),false);
  assert.equal(verifyPromptDialogue('Ana: "Oi!" Beto: "Tudo bom?"',dialogue),false);
  assert.equal(isUnverifiedVisual("Personagem Ana conforme imagem de referência privada salva."),true);
  assert.equal(isUnverifiedVisual("Tatu de casco marrom, camisa azul."),false);
});

test("character photos do not dictate the story setting", () => {
  const strawberry = "3D animated strawberry-headed character, goggles, blue denim jumpsuit. Standing inside a laboratory setting with equipment.";
  const donkey = "Anthropomorphic donkey with gray fur and a leather vest, set in a lush forest with tall trees.";
  assert.match(characterIdentityForPlanning(strawberry), /blue denim jumpsuit/);
  assert.doesNotMatch(characterIdentityForPlanning(strawberry), /laboratory|equipment/i);
  assert.match(characterIdentityForPlanning(donkey), /leather vest/);
  assert.doesNotMatch(characterIdentityForPlanning(donkey), /forest/i);
  assert.equal(settingLeakedFromReference("Cozinha de laboratório sci-fi", "Visita para o café", "Mineiro recebe visita para café coado", [strawberry, donkey]), true);
  assert.equal(settingLeakedFromReference("Sala de uma casa mineira", "Visita para o café", "Mineiro recebe visita para café coado", [strawberry, donkey]), false);
  assert.equal(settingLeakedFromReference("Laboratório da cidade", "A experiência no laboratório", "Experimentos num laboratório", [strawberry]), false);
});

test("director validates and repairs reference background drift before storing a plan", () => {
  const code = readFileSync(new URL("../supabase/functions/story-studio/index.ts", import.meta.url), "utf8");
  const block = code.split('if (body.action === "director_plan")')[1]?.split('if (body.action === "director_review")')[0] || "";
  assert.match(block, /characterIdentityForPlanning/);
  assert.match(block, /settingLeakedFromReference/);
  assert.match(block, /story_setting_drift/);
  assert.ok(block.indexOf('settingLeakedFromReference') < block.lastIndexOf('return json({ plan }'));
});

test("Gemini leads direction and prompt but not literary creation",()=>{assert.equal(providerOrder("direction")[0],"gemini");assert.equal(providerOrder("prompt")[0],"gemini");assert.equal(providerOrder("creative")[0],"groq");});

 test("review uses medium reasoning; direction and prompt keep low and token ceilings",async()=>{
  for(const role of ["creative","direction","prompt","review","verification"]){
    const calls=[];
    const result=await generateStoryText({env:key=>key==="HIST_ROTEIRO_GROQ_API_KEY"?"fake":undefined,gemini:async()=>{throw Error("unexpected Gemini")},request:async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return success();}},role,"JSON",{},3000);
    assert.deepEqual(result,{ok:true});assert.equal(calls.length,1);assert.equal(calls[0].body.model,"openai/gpt-oss-120b");assert.equal(calls[0].body.reasoning_effort,role==="creative"?"high":role==="review"?"medium":"low");assert.equal(calls[0].body.max_completion_tokens,3000);assert.equal(calls[0].body.temperature,0.6);
  }
});
test("literary instructions resolve generic roles without altering character profiles and require actual consequences",()=>{
 const code=readFileSync(new URL("../supabase/functions/story-studio/shared/historia-original.ts",import.meta.url),"utf8");
 assert.match(code,/papéis narrativos e relações/);assert.match(code,/Preserve relações explicitamente definidas/);assert.match(code,/não alteram as fichas/);assert.match(code,/Execute os acontecimentos na narrativa/);
});

import { literaryCharacters, literaryGenre, originalStoryInstructions } from "../supabase/functions/story-studio/shared/historia-original.ts";
test("literary input discards visual references and generic character labels, preserving meaningful roles",()=>{
 const input=[{name:"Marinete",role:"Personagem visual da história",voice:"Voz expressiva em português brasileiro",visual:"Sivirino in a laboratory"},{name:"Galeto",role:"Pai de Charlote",voice:"Mineiro desconfiado",visual:"crossed arms"}];
 assert.deepEqual(literaryCharacters(input),[{name:"Marinete"},{name:"Galeto",role:"Pai de Charlote",voice:"Mineiro desconfiado"}]);
 assert.match(literaryGenre("geral"),/gênero dominante/);assert.equal(literaryGenre("comedia"),"comedia");
});
test("literary Groq requests return plain prose wrapped server-side, preserving JSON API contract",async()=>{
 const calls=[];const schema={type:"object",properties:{story:{type:"string"}},required:["story"]};
 const prose="Charlote entrou na cozinha.\nCharlote: Mãe, tenho uma novidade.\nMarinete sorriu.";
 const deps={env:key=>key==="HIST_ROTEIRO_GROQ_API_KEY"?"fake":undefined,gemini:async()=>{throw Error("unexpected Gemini")},request:async(url,init)=>{calls.push(JSON.parse(init.body));return calls.length===1?new Response(JSON.stringify({error:{code:"json_validate_failed"}}),{status:400}):new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:prose}}]}));}};
 const result=await generateStoryText(deps,"creative",originalStoryInstructions(8),{},3000,schema);
 assert.deepEqual(result,{story:prose});assert.equal(calls.length,2);
 assert.equal(calls[0].reasoning_effort,"high");assert.equal(calls[0].include_reasoning,false);assert.equal(calls[0].reasoning_format,undefined);assert.equal(calls[1].reasoning_effort,"medium");assert.equal(calls[1].reasoning_format,"hidden");
 for(const call of calls){assert.equal(call.response_format.type,"text");assert.equal(call.max_completion_tokens,3000);assert.doesNotMatch(call.messages[0].content,/JSON schema:|Responda somente JSON/);}
});

import { generatePlannedLiteraryStory, validateLiteraryPlan } from "../supabase/functions/story-studio/shared/historia-original.ts";
const literaryInput={title:"Visita",source:"Charlote apresenta Jubileu ao pai Galeto.",genre:"comedia",characters:[{name:"Charlote"},{name:"Galeto"},{name:"Jubileu"}],durationSeconds:80};
const literaryPlan={genre:"comedia",premise:"Visita à família",conflict:"Pai desconfiado",cast:[{name:"Charlote",role:"filha",motivation:"aprovação"},{name:"Galeto",role:"pai",motivation:"proteger filha"},{name:"Jubileu",role:"namorado",motivation:"boa impressão"}],events:[{cause:"visita",event:"apresentação",effect:"pergunta"},{cause:"pergunta",event:"resposta",effect:"pai percebe sinceridade"},{cause:"sinceridade",event:"aceitação",effect:"família celebra"}],ending:"Pai aceita a visita."};
test("literary planning is explicit, bounded, and never leaks into story output",async()=>{
 const calls=[];const story="Galeto estava sentado na varanda da casa.\nCharlote: Pai, este é Jubileu.\nGaleto se levantou e estendeu a mão.\nGaleto: Seja bem-vindo.\nJubileu: Obrigado.\nOs três entraram juntos para tomar café.";
 const result=await generatePlannedLiteraryStory(async(role,instruction,payload,maxTokens,schema)=>{calls.push({role,payload,maxTokens,schema});return role==="literary-plan"?literaryPlan:role==="review"?{approved:true,issues:[]}:{story};},literaryInput,originalStoryInstructions(8));
 assert.deepEqual(result,{story});assert.deepEqual(calls.map(c=>c.role),["literary-plan","literary-write","review"]);assert.equal(calls.reduce((n,c)=>n+c.maxTokens,0),3650);assert.deepEqual(calls[1].payload.plot,literaryPlan);assert.equal(calls[1].payload.source,literaryInput.source);
});
test("invalid plans are excluded and dialogue-only drafts are repaired",async()=>{
 assert.equal(validateLiteraryPlan({...literaryPlan,cast:literaryPlan.cast.map(c=>({...c,name:"Outro"}))},literaryInput.characters.map(c=>c.name)),false);
 const calls=[];const fixed="Galeto esperava na varanda da casa.\nCharlote: Pai, este é Jubileu.\nGaleto sorriu e apertou a mão dele.\nGaleto: Seja bem-vindo.\nJubileu agradeceu e entrou com Charlote.";
 const result=await generatePlannedLiteraryStory(async(role,instruction,payload,maxTokens)=>{calls.push({role,payload,maxTokens});if(role==="literary-plan")return {...literaryPlan,events:[]};if(role==="review")return {approved:true,issues:[]};return {story:payload.auditIssues?fixed:"Charlote: Oi.\nOutro: Olá."};},literaryInput,originalStoryInstructions(8));
 assert.equal(calls[1].payload.plot,null);assert.match(calls[1].payload.planningNote,/contexto original/);assert.ok(calls[2].payload.auditIssues.length);assert.equal(result.story,fixed);assert.equal(calls.length,4);
});
test("new literary stages use low planning, medium writing and no extra inference after a consumed attempt",async()=>{
 const calls=[];const deps={env:key=>key==="HIST_ROTEIRO_GROQ_API_KEY"?"fake":undefined,gemini:async()=>{throw Error("unexpected Gemini")},request:async(url,init)=>{calls.push(JSON.parse(init.body));return success();}};
 await generateStoryText(deps,"literary-plan","JSON",{},1000);
 await generateStoryText(deps,"literary-write","JSON",{},2000);
 assert.equal(calls[0].reasoning_effort,"low");assert.equal(calls[1].reasoning_effort,"medium");
 let count=0;await assert.rejects(generateStoryText({...deps,request:async()=>{count++;return new Response(JSON.stringify({choices:[{finish_reason:"length",message:{content:""}}]}));}},"literary-write","JSON",{},2000),/story_provider_output_truncated/);assert.equal(count,1);
});

import { normalizeLiteraryStory } from "../supabase/functions/story-studio/shared/historia-original.ts";
test("literary name normalization fixes casing accents and markdown without changing narrative colons",()=>{
 const raw="**JECA TATU:** Uai!\n- **marinete**: Entre.\nA cozinha tinha uma novidade: o café estava pronto.\nOutro: Oi.";
 const result=normalizeLiteraryStory(raw,["Jeca tatu","Marinete"]);
 assert.equal(result.story,"Jeca tatu: Uai!\nMarinete: Entre.\nA cozinha tinha uma novidade: o café estava pronto.\nOutro: Oi.");assert.equal(result.recognizedLabels,2);assert.equal(result.unknownLabels,1);
});
test("valid plans accept harmless capitalization and normalize before writing",async()=>{
 const altered={...literaryPlan,cast:literaryPlan.cast.map(c=>({...c,name:c.name.toUpperCase()}))};
 assert.equal(validateLiteraryPlan(altered,literaryInput.characters.map(c=>c.name)),true);
 const r=await generatePlannedLiteraryStory(async(role,instruction,payload)=>{if(role==="literary-plan")return altered;if(role==="review")return {approved:true,issues:[]};assert.deepEqual(payload.plot.cast,literaryPlan.cast);return {story:"Galeto estava sentado perto da porta.\nCHARLOTE: Pai, este é Jubileu.\nGaleto recebeu os dois com um sorriso."};},literaryInput,originalStoryInstructions(8));assert.equal(r.story,"Galeto estava sentado perto da porta.\nCharlote: Pai, este é Jubileu.\nGaleto recebeu os dois com um sorriso.");
});

test("literary semantic audit repairs omissions and blocks a second rejection",async()=>{const story="Galeto estava sentado na varanda da casa.\nCharlote: Pai, este é Jubileu.\nGaleto recebeu os dois com um sorriso.";let writes=0,reviews=0;await assert.rejects(generatePlannedLiteraryStory(async(role)=>{if(role==="literary-plan")return literaryPlan;if(role==="review"){reviews++;return {approved:false,issues:["A apresentação não ocorreu no ambiente solicitado."]};}writes++;return {story};},literaryInput,originalStoryInstructions(8)),/script_invalid/);assert.equal(writes,2);assert.equal(reviews,2);});
