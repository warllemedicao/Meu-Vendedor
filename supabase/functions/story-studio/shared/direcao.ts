import type { AnyRecord, record, json, storyText, clean, normalizeScene } from "../index.ts";

export type DirectionInput = {
  body: AnyRecord; title: string; source: string; totalScenes: number; origin: string;
  characters: {name: string; visual: string; role: string; voice: string}[];
  record: typeof record; json: typeof json; storyText: typeof storyText;
};

export type AdaptationInput = DirectionInput & {
  names: Set<string>; clean: typeof clean; normalizeScene: typeof normalizeScene;
};
