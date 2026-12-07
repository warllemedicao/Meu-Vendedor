import type { AnyRecord, record, json, storyText, string, normalizeScene, normalizeScript, normalizePrompts, characterStyleRule } from "../index.ts";
import type { storyPromptAgents } from "./roteador.ts";
// Preserve the legacy fallback type; the handler routes valid Flow requests earlier.
export type PromptPlatform = keyof typeof storyPromptAgents;
export type PromptCommon = { platform: PromptPlatform; body: AnyRecord; origin: string; RULES: typeof storyPromptAgents; record: typeof record; string: typeof string; json: typeof json; storyText: typeof storyText; characterStyleRule: typeof characterStyleRule };
export type PromptSceneInput = PromptCommon & { sceneNumber: number; scene: ReturnType<typeof normalizeScene>; roster: {name:string;role:string;visual:string;voice:string;profile?:unknown;referenceImageAttached:boolean;referenceFileName:string;imageReferencePrompt:string}[] };
export type PromptBatchInput = PromptCommon & { script: ReturnType<typeof normalizeScript>; normalizePrompts: typeof normalizePrompts; PROMPTS_MAX_TOKENS: number };
