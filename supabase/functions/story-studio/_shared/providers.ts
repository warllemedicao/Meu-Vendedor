// Text-only generation. Never send image bytes or private storage paths to alternate providers.
export type StoryProvider = "gemini" | "groq" | "openrouter";
type Role = "creative" | "review" | "verification";
type Generate = (instruction: string, payload: unknown, maxTokens: number, purpose: "script", schema?: unknown) => Promise<unknown>;
type Dependencies = { env: (key: string) => string | undefined; gemini: Generate; request: typeof fetch };
const rejectedBeforeInference = new Set(["gemini_not_configured","gemini_quota_exceeded","gemini_invalid_key","gemini_billing_required","gemini_permission_denied","gemini_model_unavailable","story_provider_quota","story_provider_unavailable"]);
const cooldown = new Map<StoryProvider, number>();
export function providerOrder(role: Role): StoryProvider[] {
  return role === "review" ? ["gemini","groq","openrouter"] : ["groq","openrouter","gemini"];
}
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const safeNumber = (x: unknown) => typeof x === "number" && Number.isFinite(x) ? x : null;
export async function generateStoryText(deps: Dependencies, role: Role, instruction: string, payload: unknown, maxTokens: number, schema?: unknown): Promise<unknown> {
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8500) throw new Error("story_provider_invalid_response");
  for (const provider of providerOrder(role)) {
    const key = deps.env(provider === "groq" ? "HIST_ROTEIRO_GROQ_API_KEY" : provider === "openrouter" ? "HIST_ROTEIRO__OPENROUTER" : "HIST_ROTEIRO_GEMINI_API_KEY");
    if (!key || (cooldown.get(provider) || 0) > Date.now()) continue;
    try {
      if (provider === "gemini") return await deps.gemini(instruction,payload,maxTokens,"script",schema);
      const model = provider === "groq" ? "openai/gpt-oss-120b" : "openrouter/free";
      const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(),45_000);
      try {
        const response = await deps.request(url,{
          method:"POST",redirect:"error",signal:controller.signal,
          headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},
          body:JSON.stringify({
            model,messages:[{role:"system",content:instruction+(schema?"\nJSON schema: "+JSON.stringify(schema):"")},{role:"user",content:JSON.stringify(payload)}],
            temperature:0.6,response_format:{type:"json_object"},
            ...(provider === "groq" ? {max_completion_tokens:maxTokens,reasoning_effort:"low"} : {max_tokens:maxTokens,provider:{max_price:{prompt:0,completion:0},require_parameters:true,allow_fallbacks:false}}),
          }),
        });
        if (!response.ok) {
          console.warn("story_text_provider_rejected",{provider,model,status:response.status,role});
          if (response.status===429) throw new Error("story_provider_quota");
          if ([401,402,403,404].includes(response.status)) throw new Error("story_provider_unavailable");
          throw new Error("story_provider_request_failed");
        }
        const data:unknown=await response.json();
        if (!obj(data)||!Array.isArray(data.choices)||!obj(data.choices[0])) throw new Error("story_provider_invalid_response");
        const choice=data.choices[0],usage=obj(data.usage)?data.usage:{};
        console.info("story_text_provider_usage",{provider,model,role,maxTokens,inputTokens:safeNumber(usage.prompt_tokens),outputTokens:safeNumber(usage.completion_tokens),totalTokens:safeNumber(usage.total_tokens)});
        if (choice.finish_reason==="length") throw new Error("story_provider_output_truncated");
        if (choice.finish_reason!=="stop"||!obj(choice.message)||typeof choice.message.content!=="string"||choice.message.content.length>180_000) throw new Error("story_provider_invalid_response");
        try{return JSON.parse(choice.message.content)}catch{throw new Error("story_provider_invalid_response")}
      } catch(error) {
        if(controller.signal.aborted||error instanceof TypeError) throw new Error("story_provider_request_failed");
        throw error;
      } finally{clearTimeout(timer)}
    } catch(error) {
      const code=error instanceof Error?error.message:"";
      if(!rejectedBeforeInference.has(code)) throw error;
      if(code==="story_provider_quota"||code==="gemini_quota_exceeded") cooldown.set(provider,Date.now()+60_000);
      console.info("story_text_provider_fallback",{provider,role,code});
    }
  }
  throw new Error("story_providers_exhausted");
}
