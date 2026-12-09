/** Local editorial helpers. These functions never call a video provider or generate media. */
export const STORY_STAGES = [
  { key: "temas", title: "Temas", description: "Escolha uma ideia" },
  { key: "roteiro", title: "Roteiro", description: "Cenas e personagens" },
  { key: "gerador", title: "Ferramenta", description: "Selecione onde criar" },
  { key: "prompts", title: "Prompts", description: "Revise os comandos" },
] as const;
export type StoryStage = (typeof STORY_STAGES)[number]["key"];
export type StoryCharacterStyle = "nao_definido" | "frutinhas" | "infantil" | "pessoas_cabeca_fruta";
export const STORY_CHARACTER_STYLES: { value: Exclude<StoryCharacterStyle, "nao_definido">; label: string; description: string }[] = [
  { value: "frutinhas", label: "Frutinhas", description: "Frutas falantes com corpo de fruta, braços e pernas, animação 3D." },
  { value: "infantil", label: "Infantil", description: "Personagens originais fofinhos, coloridos e expressivos para histórias infantis." },
  { value: "pessoas_cabeca_fruta", label: "Pessoas com cabeça de fruta", description: "Corpo humano estilizado, roupas e cabeça em forma de fruta." },
];
export const STORY_CHARACTER_STYLE_INSTRUCTIONS: Record<StoryCharacterStyle, string> = {
  nao_definido: "",
  frutinhas: "Estilo visual: personagens são frutas antropomórficas completas, corpo da fruta com braços e pernas, expressões e roupas; sem corpo humano realista.",
  infantil: "Estilo visual: personagens infantis originais, fofinhos, arredondados, coloridos e expressivos; conteúdo adequado a crianças, sem elementos assustadores.",
  pessoas_cabeca_fruta: "Estilo visual: personagens com corpo humano estilizado, roupas e acessórios, mas com cabeça em forma de fruta expressiva; preservar sempre esta anatomia.",
};
export type StoryPlatform = "youtube-create" | "google-flow" | "dreamina";
export type StoryCharacter = { profile?:unknown; name: string; role: string; visual: string; voice: string; referenceImagePath?: string; referenceImagePrompt?: string };
export type StoryDialogue = { speaker: string; text: string };
/** Replace one character throughout the entire story, not only the current scene. */
export function replaceStoryCharacterGlobally(
  characters: StoryCharacter[], scenes: StoryScene[], previousName: string, replacement: StoryCharacter,
): { characters: StoryCharacter[]; scenes: StoryScene[] } {
  const source = characters.find(ch => ch.name === previousName);
  if (!source || !replacement.name.trim()) throw new Error("Selecione personagens válidos para a troca.");
  if (characters.some(ch => ch.name.toLocaleLowerCase("pt-BR") === replacement.name.toLocaleLowerCase("pt-BR") && ch.name !== previousName))
    throw new Error("Este personagem já participa do roteiro. Selecione outro para substituir.");
  const replaceMention = (text: string) => {
    // Replace only full names; never turn Mica into Micaela by substring replacement.
    const escaped = previousName.split("").map(char => /[a-zA-Z0-9À-ÿ_ ]/.test(char) ? char : "\\" + char).join("");
    return text.replace(new RegExp("(^|[^\\p{L}\\p{N}_])(" + escaped + ")(?=$|[^\\p{L}\\p{N}_])", "gu"),
      (_, prefix: string) => prefix + replacement.name);
  };
  return {
    characters: characters.map(ch => ch.name === previousName ? { ...replacement } : ch),
    scenes: scenes.map(scene => ({
      ...scene,
      characters: [...new Set(scene.characters.map(name => name === previousName ? replacement.name : name))],
      dialogue: scene.dialogue.map(line => ({
        speaker: line.speaker === previousName ? replacement.name : line.speaker,
        text: replaceMention(line.text),
      })),
      title: replaceMention(scene.title),
      setting: replaceMention(scene.setting),
      action: replaceMention(scene.action),
      transition: replaceMention(scene.transition),
    })),
  };
}

/** Parse a free-form multiline dialogue without rewriting the textarea during typing.
 * Incomplete lines are preserved in the editor and must be corrected before saving. */
export function parseStoryDialogueDraft(raw: string): { dialogue: StoryDialogue[]; invalidLines: number[] } {
  const dialogue: StoryDialogue[] = [];
  const invalidLines: number[] = [];
  raw.split("\n").forEach((line, index) => {
    if (!line.trim()) return;
    const colon = line.indexOf(":");
    const speaker = colon >= 0 ? line.slice(0, colon).trim() : "";
    const text = colon >= 0 ? line.slice(colon + 1).trim() : "";
    if (!speaker || !text) { invalidLines.push(index + 1); return; }
    dialogue.push({ speaker, text });
  });
  return { dialogue, invalidLines };
}

export type StoryScene = {
  number: number; durationSeconds: 10; title: string; setting: string;
  action: string; characters: string[]; dialogue: StoryDialogue[]; transition: string;
};
export const PLATFORM_GUIDES: Record<StoryPlatform, {
  name: string; targetChars: number; absoluteChars: number; duration: string;
  workflow: string; reminder: string;
}> = {
  "youtube-create": {
    name: "YouTube Create", targetChars: 890, absoluteChars: 900,
    duration: "Até 10 segundos, conforme disponibilidade no aplicativo",
    workflow: "Gere uma microação por clipe. Configure proporção e iluminação no YouTube Create e anexe referências manualmente.",
    reminder: "900 caracteres confirmados pelo YouTube; contamos unidades UTF-16 sem presumir normalização. Vídeos aceitam vários idiomas; imagens Nano Banana exigem inglês ou hindi.",
  },
  "google-flow": {
    name: "Google Flow", targetChars: 750, absoluteChars: 1600,
    duration: "Omni Flash 1.2: até 10s em modos compatíveis; Veo 3.1 Lite: 4, 6 ou 8s",
    workflow: "Associe imagens por ordem real, preserve identidade, ação, cenário e falas; o Flow recebe referências anexadas.",
    reminder: "Meta editorial flexível, não limite oficial. Ação e falas exatas têm prioridade; 1.600 caracteres é teto interno.",
  },
  dreamina: {
    name: "Dreamina", targetChars: 650, absoluteChars: 1200,
    duration: "Dependente do modelo e do modo disponível",
    workflow: "Revise os sete campos estruturados e associe as referências @Imagem N aos arquivos carregados na Dreamina.",
    reminder: "Teto editorial interno de 1.200 caracteres; prefira 30–100 palavras quando usar Seedance 2.0.",
  },
};
export function makeEmptyStoryScenes(count: number = 12): StoryScene[] {
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1, durationSeconds: 10,
    title: "Cena " + String(i + 1).padStart(2, "0"),
    setting: "", action: "", characters: ["Personagem 1"], dialogue: [], transition: "",
  }));
}
export function countStoryWords(scene: StoryScene): number {
  return scene.dialogue.reduce((total, line) =>
    total + line.text.trim().split(/\s+/).filter(Boolean).length, 0);
}
/** Browser-only editorial prompts. No automatic translation, model calls, or invented asset IDs. */
export type LocalStoryPrompt = { scene: number; text: string; platform: StoryPlatform; notice?: string };

/** Counts the submitted UTF-16 input conservatively; no invisible whitespace normalization. */
export function countStoryPromptCharacters(text: string): number {
  return text.length;
}
/** Global visual identity belongs in the Flow Agent/project configuration, not repeated scene by scene. */
export function makeStoryFlowAgentInstructions(
  characters: StoryCharacter[], style: StoryCharacterStyle = "nao_definido",
): string {
  return [
    STORY_CHARACTER_STYLE_INSTRUCTIONS[style],
    ...characters.map(char => char.name + ": " + (char.referenceImagePrompt || char.visual) + (char.voice ? ". Voz: " + char.voice : "")),
    "Manter roupas, vozes, identidade e continuidade entre cenas; não criar cortes nem sujeitos extras.",
  ].filter(Boolean).join("\n");
}

/** Download-safe reference name; use the same name in the prompt and the downloaded file. */
export function storyReferenceFileName(name: string, storagePath: string): string {
  const stem = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 70) || "personagem";
  const extension = storagePath.split(".").at(-1)?.toLowerCase();
  return stem + "." + (["png", "jpg", "jpeg", "webp"].includes(extension || "") ? extension : "png");
}

