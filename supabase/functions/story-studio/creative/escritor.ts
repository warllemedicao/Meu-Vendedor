import { WRITER_PROMPT, CONTINUATION_PROMPT } from "./system-prompt.ts";
export type WriterInput = { title: string; context: string; durationSeconds: number; characters: readonly {name:string;role:string;personality?:readonly string[];expression?:string;notes?:string}[]; memory?: {recent:readonly {id:string;story:string}[];facts:readonly {text:string;episodeId:string}[]} };
export function buildWriterRequest(input: WriterInput) {
  if (!input.title.trim() || !input.context.trim() || ![20,40,60,80].includes(input.durationSeconds) || !input.characters.length) throw new Error("invalid_creative_input");
  const characters = input.characters.map(c => ({nome:c.name,funcao:c.role,...(c.personality?.length?{personalidade:c.personality}:{}),...(c.expression?{expressao:c.expression}:{}),...(c.notes?{observacoes:c.notes}:{})}));
  const memory = input.memory ? {episodios:input.memory.recent.slice(-3).map(e=>e.story),fatos:input.memory.facts.map(f=>f.text)} : undefined;
  return {model:"qwen/qwen3.8-27b",temperature:0.6,max_completion_tokens:2000,reasoning_effort:"none",messages:[
    {role:"system",content:WRITER_PROMPT+" Pense em um episódio audiovisual de aproximadamente "+input.durationSeconds+" segundos, sem impor limites individuais às falas durante a criação."+(memory?" "+CONTINUATION_PROMPT:"")},
    {role:"user",content:JSON.stringify({titulo:input.title,contexto:input.context,personagens:characters,...(memory?{memoria:memory}:{})})}
  ]};
}
export async function writeEpisode(input: WriterInput, key: string, request: typeof fetch = fetch): Promise<string> {
  if(!key) throw new Error("story_provider_not_configured");
  const response = await request("https://api.groq.com/openai/v1/chat/completions",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify(buildWriterRequest(input)),signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw new Error(response.status===429?"story_provider_rate_limit":"story_provider_request_failed");
  const data=await response.json() as {choices?: {finish_reason?: string; message?: {content?: unknown}}[]};
  const choice = data.choices?.[0];
  if(choice?.finish_reason!=="stop" || typeof choice.message?.content!=="string" || !choice.message.content.trim() || choice.message.content.length>12000) throw new Error("story_provider_invalid_response");
  return choice.message.content.trim();
}
