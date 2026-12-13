import { writeSpeech } from "./escritor.ts";
import { directFlow, type FlowPresentation } from "./diretor_flow.ts";
import type { FlowImage } from "./flow-provedores.ts";
export async function analyzeFlowProduct(title: string, image: FlowImage, presentation: FlowPresentation, key: string | undefined, fetcher: typeof fetch) {
  const speech = await writeSpeech(title, [image], key, fetcher);
  const flowPrompt = await directFlow(title, speech, [image], presentation, key, fetcher);
  return { details: title, benefits: [], speech, caption: title, hashtags: ["#Publicidade"], promptPt: flowPrompt, promptEn: flowPrompt, flowPrompt, provider: "groq-vision", model: "qwen/qwen3.8-27b" };
}
