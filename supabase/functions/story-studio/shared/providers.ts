import { STORY_MAX_TOKENS, STORY_MAX_ATTEMPTS, STORY_DEADLINE_MS, STORY_REQUEST_TIMEOUT_MS } from "./controle-tokens.ts";
// Text-only generation. Never send image bytes or private storage paths to alternate providers.
export type StoryProvider = "gemini" | "groq" | "groq-qwen" | "openrouter" | "cloudflare";
export type Role = "literary-plan" | "literary-write" | "creative" | "review" | "verification" | "direction" | "prompt";
type Generate = (instruction: string, payload: unknown, maxTokens: number, purpose: "script", schema?: unknown) => Promise<unknown>;
type Dependencies = { env: (key: string) => string | undefined; gemini: Generate; request: typeof fetch };
const rejectedBeforeInference = new Set(["gemini_not_configured","gemini_quota_exceeded","gemini_invalid_key","gemini_billing_required","gemini_permission_denied","gemini_model_unavailable","gemini_request_rejected","story_provider_quota","story_provider_unavailable"]);
const recoverable = new Set(["story_provider_invalid_response","story_provider_output_truncated","story_provider_request_failed","gemini_invalid_json","gemini_output_truncated","gemini_invalid_response","gemini_response_too_large","gemini_timeout","gemini_network_error","gemini_service_unavailable","gemini_unavailable"]);
const cooldown = new Map<StoryProvider, number>();
export function providerOrder(role: Role): StoryProvider[] {
  if(role==="direction"||role==="prompt") return ["gemini","groq","groq-qwen","openrouter","cloudflare"];
  return role === "review" ? ["openrouter","groq","groq-qwen","cloudflare","gemini"] : ["groq","groq-qwen","openrouter","cloudflare","gemini"];
}
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const safeNumber = (x: unknown) => typeof x === "number" && Number.isFinite(x) ? x : null;
// Check the basic response shape before accepting an otherwise syntactically valid JSON object.
export function hasContinuityContract(schema:unknown):boolean {
  if(!obj(schema))return false;
  if(obj(schema.properties)&&(Object.hasOwn(schema.properties,"continuity")||Object.values(schema.properties).some(hasContinuityContract)))return true;
  return hasContinuityContract(schema.items);
}
function matchesSchema(value:unknown,schema:unknown):boolean {
  if(!obj(schema)) return obj(value);
  if(schema.type==="object") {
    if(!obj(value))return false;
    if(Array.isArray(schema.required)&&schema.required.some(k=>typeof k==="string"&&!(k in value)))return false;
    return !obj(schema.properties)||Object.entries(schema.properties).every(([k,v])=>!(k in value)||matchesSchema(value[k],v));
  }
  if(schema.type==="array")return Array.isArray(value)&&!(typeof schema.minItems==="number"&&value.length<schema.minItems)&&!(typeof schema.maxItems==="number"&&value.length>schema.maxItems)&&value.every(v=>matchesSchema(v,schema.items));
  if(schema.type==="string")return typeof value==="string";
  if(schema.type==="boolean")return typeof value==="boolean";
  if(schema.type==="integer")return typeof value==="number"&&Number.isInteger(value);
  if(schema.type==="number")return typeof value==="number"&&Number.isFinite(value);
  return true;
}
export async function generateStoryText(deps: Dependencies, role: Role, instruction: string, payload: unknown, maxTokens: number, schema?: unknown): Promise<unknown> {
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > STORY_MAX_TOKENS) throw new Error("story_provider_invalid_response");
  // At most two potentially billable inference attempts per operation. Explicit quota/auth rejections do not consume this allowance.
  let inferenceAttempts=0;
  const started=Date.now();
  let lastRecoverable="";
  const payloadText=JSON.stringify(payload);
  const literaryStage = role==="literary-plan" || role==="literary-write";
  const attemptLimit = literaryStage ? 1 : STORY_MAX_ATTEMPTS;
  for (const provider of providerOrder(role)) {
    if(inferenceAttempts>=attemptLimit || Date.now()-started>=STORY_DEADLINE_MS) break;
    const isGroq=provider==="groq"||provider==="groq-qwen";
    const key=deps.env(isGroq?"HIST_ROTEIRO_GROQ_API_KEY":provider==="openrouter"?"HIST_ROTEIRO__OPENROUTER":provider==="cloudflare"?"HIST_ROTEIRO_CLOUDFLARE_API_TOKEN":"HIST_ROTEIRO_GEMINI_API_KEY");
    if(!key||(cooldown.get(provider)||0)>Date.now())continue;
    const account=deps.env("HIST_ROTEIRO_CLOUDFLARE_ACCOUNT_ID");
    // Paid Workers plans can charge over the free allowance. Require explicit confirmation of free-only account before invoking.
    if(provider==="cloudflare"&&(!account||!/^[a-f0-9]{32}$/i.test(account)||deps.env("HIST_ROTEIRO_CLOUDFLARE_FREE_ONLY")!=="true"))continue;
    inferenceAttempts++;
    try {
      if(provider==="gemini"){
        // Gemini rejects some nested response schemas before inference. Keep the full contract
        // in the instruction and validate the returned object locally, not in its transport schema.
        const compact=hasContinuityContract(schema);
        const result=await deps.gemini(compact?instruction+"\nJSON schema obrigatório: "+JSON.stringify(schema):instruction,payload,maxTokens,"script",compact?undefined:schema);
        if(!matchesSchema(result,schema))throw new Error("story_provider_invalid_response");
        console.info("story_text_provider_success",{provider,role});
        return result;
      }
      const model=provider==="groq"?"openai/gpt-oss-120b":provider==="groq-qwen"?"qwen/qwen3.8-27b":provider==="cloudflare"?"@cf/openai/gpt-oss-120b":"openrouter/free";
      const url=isGroq?"https://api.groq.com/openai/v1/chat/completions":provider==="cloudflare"?"https://api.cloudflare.com/client/v4/accounts/"+account+"/ai/v1/chat/completions":"https://openrouter.ai/api/v1/chat/completions";
      const reasoningEffort = provider==="groq" ? (role==="literary-write" || role==="review" ? "medium" : role==="creative" ? "high" : "low") : provider==="groq-qwen" ? (role==="creative" ? "medium" : "none") : provider==="cloudflare" ? "low" : undefined;
      const literaryText = isGroq && (role==="creative" || role==="literary-write") && obj(schema) && obj(schema.properties) && Object.keys(schema.properties).length===1 && obj(schema.properties.story) && schema.properties.story.type==="string";
      const literaryInstruction = literaryText ? instruction.replace("Responda somente JSON {story:string}, com a história completa.","Entregue somente o texto completo da história, sem JSON, título adicional ou comentário.") : instruction;
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),Math.min(STORY_REQUEST_TIMEOUT_MS,Math.max(1000,STORY_DEADLINE_MS-(Date.now()-started))));
      try {
        const response=await deps.request(url,{
          method:"POST",redirect:"error",signal:controller.signal,
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
          body:JSON.stringify({
            model,messages:[{role:"system",content:literaryInstruction+(!literaryText&&schema?"\nJSON schema: "+JSON.stringify(schema):"")},{role:"user",content:payloadText}],
            temperature:0.6,response_format:{type:literaryText?"text":"json_object"},
            ...(isGroq?{max_completion_tokens:maxTokens,reasoning_effort:reasoningEffort,...((role==="creative"||role==="literary-write")?(provider==="groq"?{include_reasoning:false}:{reasoning_format:"hidden"}):{})}:provider==="cloudflare"?{max_tokens:maxTokens,reasoning_effort:reasoningEffort}:{max_tokens:maxTokens,provider:{max_price:{prompt:0,completion:0},require_parameters:true,allow_fallbacks:false}}),
          }),
        });
        if(!response.ok){
          let errorCode: string | null = null;
          try { const failure:unknown=await response.json(); if(obj(failure)&&obj(failure.error)&&typeof failure.error.code==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(failure.error.code)) errorCode=failure.error.code; } catch { /* Do not log raw provider bodies or user content. */ }
          console.warn("story_text_provider_rejected",{provider,model,status:response.status,role,reasoningEffort,errorCode});
          if(response.status===429){const retry=Number(response.headers.get("retry-after"));cooldown.set(provider,Date.now()+Math.max(60,Math.min(86400,Number.isFinite(retry)?retry:60))*1000);throw new Error("story_provider_quota");}
          if([401,402,403,404].includes(response.status))throw new Error("story_provider_unavailable");
          throw new Error("story_provider_request_failed");
        }
        let data:unknown;
        try{data=await response.json()}catch{throw new Error("story_provider_invalid_response")}
        if(!obj(data)||!Array.isArray(data.choices)||!obj(data.choices[0]))throw new Error("story_provider_invalid_response");
        const choice=data.choices[0],usage=obj(data.usage)?data.usage:{};
        console.info("story_text_provider_usage",{provider,model,role,reasoningEffort,maxTokens,inputTokens:safeNumber(usage.prompt_tokens),outputTokens:safeNumber(usage.completion_tokens),totalTokens:safeNumber(usage.total_tokens),reasoningTokens:obj(usage.completion_tokens_details)?safeNumber(usage.completion_tokens_details.reasoning_tokens):null,finishReason:choice.finish_reason});
        if(choice.finish_reason==="length")throw new Error("story_provider_output_truncated");
        if(choice.finish_reason!=="stop"||!obj(choice.message)||typeof choice.message.content!=="string"||choice.message.content.length>180_000)throw new Error("story_provider_invalid_response");
        let parsed:unknown;
        try{parsed=literaryText?{story:choice.message.content.trim()}:JSON.parse(choice.message.content)}catch{throw new Error("story_provider_invalid_response")}
        if(literaryText&&obj(parsed)&&(!parsed.story||typeof parsed.story!=="string"||parsed.story.length>12000))throw new Error("story_provider_invalid_response");
        if(!matchesSchema(parsed,schema))throw new Error("story_provider_invalid_response");
        return parsed;
      }catch(error){
        if(controller.signal.aborted||error instanceof TypeError)throw new Error("story_provider_request_failed");
        throw error;
      }finally{clearTimeout(timer)}
    }catch(error){
      const code=error instanceof Error?error.message:"";
      if(rejectedBeforeInference.has(code)){
        inferenceAttempts--;
        if(code==="gemini_quota_exceeded")cooldown.set(provider,Date.now()+60_000);
        if(code==="gemini_request_rejected")lastRecoverable=code;
      }else if(recoverable.has(code)){lastRecoverable=code;}
      else throw error;
      console.info("story_text_provider_fallback",{provider,role,code,inferenceAttempts});
    }
  }
  throw new Error(lastRecoverable||"story_providers_exhausted");
}
