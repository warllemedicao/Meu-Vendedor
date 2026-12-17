// YouTube Create only: bounded, free OpenRouter fallback; no shared credentials.
type ReadSecret=(name:string)=>string|undefined;
type Work<T>=(key:string,request:typeof fetch)=>Promise<T>;
const names=["HIST_YT_GROQ_API_ILL31","HIST_YT_OPENROUTER_API_ILL31","HIST_YT_OPENROUTER_API_ILL32"] as const;
const fallbackErrors=new Set(["story_provider_not_configured","story_provider_rate_limit","story_provider_request_failed","story_provider_invalid_response","story_provider_output_truncated","scene_incomplete","scene_cast_limit","scene_cast_unknown","scene_dialogue_too_long","prompt_dialogue_mismatch","prompt_limit_or_sequence_invalid","story_source_coverage_incomplete","scene_count_exceeded"]);
function openRouterRequest(request:typeof fetch):typeof fetch {
 return async (input,init)=>{
   if(String(input)!=="https://api.groq.com/openai/v1/chat/completions"||typeof init?.body!=="string")throw new Error("story_provider_request_failed");
   const body=JSON.parse(init.body);
   const maxTokens=body.max_completion_tokens;
   delete body.max_completion_tokens;
   delete body.reasoning_effort;
   delete body.model;
   return request("https://openrouter.ai/api/v1/chat/completions",{...init,redirect:"error",signal:AbortSignal.timeout(25000),body:JSON.stringify({...body,model:"openrouter/free",max_tokens:maxTokens,provider:{max_price:{prompt:0,completion:0,request:0,image:0}}})});
 };
}
export async function runStoryProvider<T>(platform:unknown,readSecret:ReadSecret,work:Work<T>,request:typeof fetch=fetch,preferAlternative=false):Promise<T>{
 if(platform!=="youtube-create")return work(readSecret("HIST_ROTEIRO_GROQ_API_KEY")||"",request);
 let last:unknown=new Error("story_provider_not_configured");
 for(const i of (preferAlternative?[1,2,0]:[0,1,2])){
   const key=readSecret(names[i])?.trim();
   if(!key)continue;
   try{
     return await work(key,i===0?request:openRouterRequest(request));
   }catch(error){
     if(!(error instanceof SyntaxError||error instanceof TypeError||error instanceof DOMException||(error instanceof Error&&fallbackErrors.has(error.message))))throw error;
     last=error;
     console.warn("hist_yt_provider_attempt_failed",{provider:i===0?"groq":i===1?"openrouter_1":"openrouter_2",code:error instanceof Error&&fallbackErrors.has(error.message)?error.message:"transport_or_response"});
   }
 }
 throw last;
}
