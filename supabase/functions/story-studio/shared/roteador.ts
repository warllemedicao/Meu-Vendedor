import { directDynamicYoutube } from "../youtube_create/yt_direcao_dinamica.ts";
import { ytPromptScene, ytPrompts } from "../youtube_create/yt_prompt.ts";
import { dreamPromptScene, dreamPrompts } from "../dreamina/dream_prompt.ts";
import type { PromptSceneInput, PromptBatchInput } from "./prompt-context.ts";
import type { AdaptationInput } from "./direcao.ts";
import { directFlow } from "../google_flow/flow_diretor.ts";
import { directDreamina } from "../dreamina/dream_diretor.ts";
import { originalStoryInstructions } from "./historia-original.ts";
import { youtubeCreateAgent } from "../youtube_create/yt_regras.ts";
import { googleFlowAgent } from "../google_flow/flow_regras.ts";
import { dreaminaAgent } from "../dreamina/dream_regras.ts";

export const storyPromptAgents = {
  "youtube-create": youtubeCreateAgent,
  "google-flow": googleFlowAgent,
  dreamina: dreaminaAgent,
} as const;
export type StoryPromptPlatform = keyof typeof storyPromptAgents;
import { directYoutube } from "../youtube_create/yt_diretor.ts";

// Untagged projects use the original cinematic adaptation.
export function directStory(input: AdaptationInput) {
  const {body} = input;
  if(body.productionPlatform==="youtube-create") return body.youtubeDynamic===true?directDynamicYoutube(input):directYoutube(input);
  if (body.productionPlatform === "dreamina") return directDreamina(input);
  return body.productionPlatform === "google-flow" ? directFlow(input) : directDreamina(input);
}

// Only timing is platform-specific; the literary rules are identical.
export function storyClipSeconds(platform: unknown, flowDurationSeconds?: unknown): number {
  if (platform !== "google-flow") return 10;
  return typeof flowDurationSeconds === "number" && [4,6,8,10].includes(flowDurationSeconds) ? flowDurationSeconds : 8;
}

export function storyInstructions(platform: unknown, totalScenes: number, flowDurationSeconds?: unknown) {
  return originalStoryInstructions(totalScenes, storyClipSeconds(platform, flowDurationSeconds));
}

export function platformPromptScene(input: PromptSceneInput) {
  return input.platform === "youtube-create" ? ytPromptScene(input) : dreamPromptScene(input);
}
export function platformPrompts(input: PromptBatchInput) {
  return input.platform === "youtube-create" ? ytPrompts(input) : dreamPrompts(input);
}
