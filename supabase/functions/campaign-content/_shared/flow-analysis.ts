import { writeSpeech } from "./escritor.ts";
import { directFlow, type FlowPresentation } from "./diretor_flow.ts";
import type { FlowImage } from "./flow-provedores.ts";
export async function analyzeFlowProduct(title: string, image: FlowImage, presentation: FlowPresentation, keys: { writer?: string; director?: string }, fetcher: typeof fetch, facts?: Record<string, unknown>, additional: FlowImage[] = []) {
  const detail = additional.find(candidate => image.bytes.length + candidate.bytes.length <= 2 * 1024 * 1024);
  const references = detail ? [image, detail] : [image];
  const speech = await writeSpeech(title, references, keys.writer, fetcher, facts);
  const flowPrompt = await directFlow(title, speech, references, presentation, keys.director, fetcher);
  return { details: title, benefits: [], speech, caption: title, hashtags: ["#Publicidade"], promptPt: flowPrompt, promptEn: flowPrompt, flowPrompt, provider: "groq-vision", model: "qwen/qwen3.8-27b" };
}
