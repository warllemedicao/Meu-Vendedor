import { WRITER_PROMPT } from "./escritor_prompt.ts";
import { requestFlowText, type FlowImage } from "./flow-provedores.ts";
export async function writeSpeech(title: string, images: FlowImage[], key: string | undefined, fetcher: typeof fetch) {
  const speech = (await requestFlowText(WRITER_PROMPT, { titulo: title }, images, key, 100, fetcher)).replace(/^["“]|["”]$/g, "").trim();
  const count = speech.split(/\s+/).length;
  if (count < 18 || count > 25) throw new Error("flow_speech_length");
  return speech;
}
