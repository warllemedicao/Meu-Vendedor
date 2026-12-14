import { FLOW_DIRECTOR_PROMPT } from "./diretor_flow_prompt.ts";
import { requestFlowDirection, type FlowImage } from "./flow-provedores.ts";
export type FlowPresentation = { mode: "presenter" | "voiceover"; presenterName?: string; presenterIdentity?: string; presenterVoice?: string };
export async function directFlow(title: string, speech: string, images: FlowImage[], presentation: FlowPresentation, key: string | undefined, fetcher: typeof fetch) {
  const mode = presentation.mode === "presenter"
    ? "Selected presenter speaks on camera. Preserve the attached presenter reference, identity and voice."
    : "Off-camera Brazilian Portuguese voiceover. Product demonstration may show hands in first-person POV, no visible presenter face or speaking lips.";
  const prompt = await requestFlowDirection(FLOW_DIRECTOR_PROMPT, { titulo: title, fala: speech, duracao_segundos: 10, formato: "9:16", apresentacao: mode, ...(presentation.mode === "presenter" ? { personagem: presentation.presenterName, identidade: presentation.presenterIdentity, voz: presentation.presenterVoice } : {}) }, images, key, fetcher);
  const parts = prompt.split(speech);
  if (prompt.length > 6000 || parts.length !== 2 || !/:\s*["“]?\s*$/.test(parts[0])) throw new Error("flow_speech_integrity");
  return prompt;
}
