// Memory extraction is deliberately separate from creative writing.
// It cannot rewrite the story, invent events, or call a video platform.
export async function extractEpisodeFacts(story:string,key:string,request:typeof fetch=fetch):Promise<string[]> {
  if(!key)throw new Error("story_provider_not_configured");
  if(!story.trim()||story.length>12000)throw new Error("story_memory_missing_text");
  const prompt="Extraia somente fatos explícitos e consequências duradouras desta história que possam importar em episódios futuros. Preserve nomes, registre mudanças de relacionamento e conflitos em aberto sem inventar acontecimentos ou conclusões. Ignore detalhes passageiros. Devolva JSON {facts:[\"fato curto\"]}, até 12 fatos, ou uma lista vazia.";
  const response=await request("https://api.groq.com/openai/v1/chat/completions",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify({model:"openai/gpt-oss-120b",temperature:0.1,max_completion_tokens:1200,reasoning_effort:"medium",response_format:{type:"json_object"},messages:[{role:"system",content:prompt},{role:"user",content:JSON.stringify({historia:story})}]}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(response.status===429?"story_provider_rate_limit":"story_provider_request_failed");
  const data=await response.json() as {choices?: {finish_reason?: string; message?: {content?: unknown}}[]};
  const choice=data.choices?.[0];
  if(choice?.finish_reason!=="stop"||typeof choice.message?.content!=="string")throw new Error("story_provider_invalid_response");
  let parsed:unknown;try{parsed=JSON.parse(choice.message.content)}catch{throw new Error("story_provider_invalid_response")}
  const facts=(parsed as {facts?:unknown})?.facts;
  if(!Array.isArray(facts)||facts.length>12||facts.some(f=>typeof f!=="string"||!f.trim()||f.length>300))throw new Error("story_provider_invalid_response");
  return [...new Set(facts.map(f=>f.trim()))];
}
