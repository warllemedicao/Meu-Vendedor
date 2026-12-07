import { flowStoryInstructions } from "../google_flow/flow_historia.ts";
import type { AdaptationInput } from "./direcao.ts";
import { directFlow } from "../google_flow/flow_diretor.ts";
import { directDreamina } from "../dreamina/dream_diretor.ts";
import { originalStoryInstructions } from "./historia-original.ts";
import { youtubeStoryInstructions } from "../youtube_create/yt_historia.ts";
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
  if(body.productionPlatform==="youtube-create") return directYoutube(input);
  if (body.productionPlatform === "dreamina") return directDreamina(input);
  return body.productionPlatform === "google-flow" ? directFlow(input) : directDreamina(input);
}

export function storyInstructions(platform: unknown, totalScenes: number) {
  if (platform === "google-flow") return flowStoryInstructions(totalScenes);
  return platform === "youtube-create" ? youtubeStoryInstructions(totalScenes) : originalStoryInstructions;
}
