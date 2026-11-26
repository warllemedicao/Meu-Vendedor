/** Local editorial helpers. These functions never call a video provider or generate media. */
export const STORY_STAGES = [
  { key: "temas", title: "Temas", description: "Escolha uma ideia" },
  { key: "roteiro", title: "Roteiro", description: "12 cenas e personagens" },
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
export type StoryCharacter = { name: string; role: string; visual: string; voice: string; referenceImagePath?: string; referenceImagePrompt?: string };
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
    name: "YouTube Create", targetChars: 550, absoluteChars: 900,
    duration: "Até 10 segundos, conforme disponibilidade no aplicativo",
    workflow: "Gere uma microação por clipe. Configure proporção e iluminação no YouTube Create e anexe referências manualmente.",
    reminder: "900 caracteres confirmados pelo YouTube; contamos unidades UTF-16 sem presumir normalização. Vídeos aceitam vários idiomas; imagens Nano Banana exigem inglês ou hindi.",
  },
  "google-flow": {
    name: "Google Flow", targetChars: 300, absoluteChars: 1600,
    duration: "Omni Flash 1.2: até 10s em modos compatíveis; Veo 3.1 Lite: 4, 6 ou 8s",
    workflow: "Use instruções de identidade no Agente; prompt de cena curto, elementos @ cadastrados e frames configurados no Flow.",
    reminder: "Meta editorial de 30 palavras para cenas simples, não limite oficial. Falas exatas podem exigir mais; 1.600 caracteres é teto interno.",
  },
  dreamina: {
    name: "Dreamina", targetChars: 650, absoluteChars: 1200,
    duration: "Dependente do modelo e do modo disponível",
    workflow: "Revise os sete campos estruturados e associe as referências @Imagem N aos arquivos carregados na Dreamina.",
    reminder: "Teto editorial interno de 1.200 caracteres; prefira 30–100 palavras quando usar Seedance 2.0.",
  },
};
export function makeEmptyStoryScenes(): StoryScene[] {
  return Array.from({ length: 12 }, (_, i) => ({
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
function cleanStoryText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}
function storyWords(value: string): number {
  return cleanStoryText(value).split(/\s+/).filter(Boolean).length;
}
function storyAssetName(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "Personagem";
}
function pickStoryCandidate(platform: StoryPlatform, scene: StoryScene, texts: string[]): string {
  const cap = PLATFORM_GUIDES[platform].absoluteChars;
  const result = texts.find(text => countStoryPromptCharacters(text) <= cap);
  if (!result) throw new Error("O conteúdo essencial da cena " + scene.number +
    " excede " + cap + " caracteres em " + PLATFORM_GUIDES[platform].name +
    ". Divida a ação ou reduza as falas no roteiro; o gerador não apaga texto silenciosamente.");
  return result;
}

/** Detect ambiguous physical actions; never invent a route through an obstacle. */
export function reviewStoryScene(scene: StoryScene): string[] {
  const issues: string[] = [];
  if (/(atravess|passa|passou).{0,55}(corda|parede|grade|cerca|barreira|mesa|obstáculo)/i.test(scene.action) &&
      !/(por baixo|por cima|ao redor|contorn|pela abertura|pela porta|salt|escal|desvi)/i.test(scene.action)) {
    issues.push("Explique se o personagem passa por baixo, por cima ou ao redor do obstáculo.");
  }
  if (scene.dialogue.length > 1 && !/(depois|em seguida|responde|espera|termina|na sequência)/i.test(scene.action)) {
    issues.push("Confira a ordem das falas para evitar vozes simultâneas.");
  }
  return issues;
}
function directedSpeech(scene: StoryScene): string {
  if (!scene.dialogue.length) return "";
  const turns = scene.dialogue.map((line, i) => (i + 1) + ". " + line.speaker + ': "' + line.text + '"').join("\n");
  return "Exact dialogue in Brazilian Portuguese, in this order. One character speaks at a time; all others stay silent with mouths closed. Never overlap voices:\n" + turns;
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

/**
 * Revisão local, sem custo de API: verifica problemas objetivos de continuidade.
 * Não reescreve fatos, ações ou falas aprovadas; coerência semântica requer revisão humana.
 */
export type StoryContinuityIssue = { scene: number; message: string };
export function reviewStoryScriptContinuity(characters: StoryCharacter[], scenes: StoryScene[]): StoryContinuityIssue[] {
  const issues: StoryContinuityIssue[] = [];
  const knownNames = new Set(characters.map(ch => ch.name.trim().toLocaleLowerCase("pt-BR")));
  const firstAppearance = new Map<string, number>();
  const completed = [...scenes].filter(s => s.action.trim() && s.setting.trim()).sort((a, b) => a.number - b.number);
  for (const scene of completed) {
    for (const name of scene.characters) {
      const key = name.trim().toLocaleLowerCase("pt-BR");
      if (!knownNames.has(key)) issues.push({ scene: scene.number, message: "Personagem " + name + " não pertence ao elenco aprovado." });
      if (!firstAppearance.has(key)) firstAppearance.set(key, scene.number);
    }
    for (const line of scene.dialogue) {
      if (line.speaker.toLocaleLowerCase("pt-BR") !== "narrador" &&
          !scene.characters.some(name => name.toLocaleLowerCase("pt-BR") === line.speaker.toLocaleLowerCase("pt-BR")))
        issues.push({ scene: scene.number, message: "A fala de " + line.speaker + " não pertence aos personagens desta cena." });
    }
    if (countStoryWords(scene) > 22)
      issues.push({ scene: scene.number, message: "As falas ultrapassam 22 palavras para um clipe de 10 segundos; encurte sem perder o sentido." });
    if (scene.dialogue.length > 2)
      issues.push({ scene: scene.number, message: "A cena tem mais de duas falas e pode ultrapassar o tempo disponível." });
    for (const warning of reviewStoryScene(scene)) issues.push({ scene: scene.number, message: warning });
  }
  // O elenco já foi selecionado pelo usuário; a estreia efetiva de participantes adicionais
  // deve ocorrer até a cena 8, não como surpresa nas cenas finais.
  for (const character of characters.slice(2)) {
    const first = firstAppearance.get(character.name.trim().toLocaleLowerCase("pt-BR"));
    if (first && first > 8)
      issues.push({ scene: first, message: "O personagem " + character.name +
        " aparece pela primeira vez na cena " + first + ". Introduza-o até a cena 8 ou retire sua participação tardia." });
  }
  return issues;
}

/**
 * YouTube Create sem IA: uma cena inteira por prompt, elenco fechado, fala literal pt-BR.
 * Ações/ambientes de origem não são traduzidos automaticamente nem substituídos por invenções.
 * Nenhuma instrução sobre imagem ou aparência é enviada no prompt.
 */
export function makeLocalYouTubeClipDrafts(
  characters: StoryCharacter[], scene: StoryScene,
  _characterStyle: StoryCharacterStyle = "nao_definido",
  options: { youtubeAudio?: "dialogue" | "voiceover" } = {},
): LocalStoryPrompt[] {
  const cast = scene.characters.map(name => characters.find(ch =>
    name.trim().toLocaleLowerCase("pt-BR") === ch.name.trim().toLocaleLowerCase("pt-BR")));
  if (!cast.length || cast.some(ch => !ch))
    throw new Error("A cena " + scene.number + " contém personagens que não correspondem à ficha salva.");
  if (!scene.setting.trim() || !scene.action.trim())
    throw new Error("A cena " + scene.number + " precisa de ambiente e ação.");
  if (scene.dialogue.some(line => line.speaker.toLocaleLowerCase("pt-BR") !== "narrador" &&
    !scene.characters.some(name => name.toLocaleLowerCase("pt-BR") === line.speaker.toLocaleLowerCase("pt-BR"))))
    throw new Error("A fala da cena " + scene.number + " menciona um personagem fora do elenco.");

  const names = cast.map(ch => ch!.name);
  const setting = cleanStoryText(scene.setting).replace(/\\.{3,}|…/g, "").replace(/[.!?]+$/, "");
  const action = cleanStoryText(scene.action).replace(/\\.{3,}|…/g, "").replace(/[.!?]+$/, "");
  const voiceover = options.youtubeAudio === "voiceover";
  const turns = voiceover ? "" : scene.dialogue
    .filter(line => line.speaker.toLocaleLowerCase("pt-BR") !== "narrador")
    .map(line => line.speaker + ' says: "' + line.text + '"').join(" ");
  if (!voiceover && scene.dialogue.some(line => line.speaker.toLocaleLowerCase("pt-BR") === "narrador"))
    throw new Error("A cena " + scene.number + " possui narrador. Para YouTube Create, selecione locução ou remova a narração do roteiro.");
  const speaking = turns ? " Speaking in Brazilian Portuguese, " + turns : "";
  const participants = names.join(" and ");
  // Preserve every approved action and dialogue turn. Remove only optional boilerplate.
  const variants = [
    "One continuous shot, 3D animation. " + participants + ". Setting: " + setting +
      ". Action and positions: " + action + "." + speaking,
    "Single shot. " + participants + ". Setting: " + setting +
      ". Action and positions: " + action + "." + speaking,
    participants + ". " + setting + ". Action and positions: " + action + "." + speaking,
  ].map(text => text.trim().replace(/\\.{3,}|…/g, "").replace(/\\s+/g, " "));
  const preferred = variants.find(text => countStoryPromptCharacters(text) <= 550);
  const text = preferred || pickStoryCandidate("youtube-create", scene, variants);
  return [{
    scene: scene.number, platform: "youtube-create", text,
    notice: "Prompt local: uma cena por comando, máximo de 900 caracteres e meta de 550. " +
      "Ação e ambiente foram mantidos no idioma do roteiro; o gerador sem IA não traduz automaticamente. " +
      (voiceover ? "Modo de locução: grave as falas separadamente no editor." :
        "As falas originais em português foram preservadas na ordem, sem narrador extra.") +
      " Confira se a ação informa a posição de cada personagem antes de copiar.",
  }];
}

/** One scene => one prompt. Essential dialogue remains verbatim. */
export function makeLocalPromptDrafts(
  platform: StoryPlatform, characters: StoryCharacter[], scenes: StoryScene[],
  characterStyle: StoryCharacterStyle = "nao_definido",
  options: { youtubeAudio?: "dialogue" | "voiceover" } = {},
): LocalStoryPrompt[] {
  return scenes.map(scene => {
    // Resolve the cast by saved identity, not by array order or an old generic preset.
    const characterNames = new Set(scene.characters.map(name => name.trim().toLocaleLowerCase("pt-BR")));
    const cast = characters.filter(ch => characterNames.has(ch.name.trim().toLocaleLowerCase("pt-BR")));
    const missing = scene.characters.filter(name => !characters.some(ch =>
      ch.name.trim().toLocaleLowerCase("pt-BR") === name.trim().toLocaleLowerCase("pt-BR")));
    if (missing.length || !cast.length)
      throw new Error("A cena " + scene.number + " contém personagens que não correspondem à ficha salva. Revise o elenco antes de gerar o prompt.");
    const setting = cleanStoryText(scene.setting);
    const action = cleanStoryText(scene.action);
    const speech = scene.dialogue.map(line => line.speaker + ': "' + line.text + '"').join("\n");
    const speechDirection = directedSpeech(scene);
    const reviewNotes = reviewStoryScene(scene);
    const style = STORY_CHARACTER_STYLE_INSTRUCTIONS[characterStyle];
    const styleLine = style ? "Tipo visual da história: " + style : "Tipo visual: seguir integralmente as imagens de referência.";
    const identityLines = (limit: number) => cast.map(ch => {
      const visual = cleanStoryText(ch.referenceImagePrompt || ch.visual)
        .replace(/\b(?:reference image attached manually|attach(?:ed)? reference image manually)\b/gi, "").trim();
      const concise = visual.length > limit ? visual.slice(0, limit).replace(/\s+\S*$/, "").trim() + "…" : visual;
      return ch.name + ": " + (concise || "seguir imagem de referência aprovada");
    }).join("; ");
    if (scene.dialogue.some(line => line.speaker.toLocaleLowerCase("pt-BR") !== "narrador" &&
      !characterNames.has(line.speaker.trim().toLocaleLowerCase("pt-BR"))))
      throw new Error("A fala da cena " + scene.number + " menciona um personagem fora do elenco.");

    if (!setting || !action) throw new Error("A cena " + scene.number + " precisa de ambiente e ação.");

    let text = "";
    let notice: string | undefined;
    if (platform === "youtube-create") {
      const clips = makeLocalYouTubeClipDrafts(characters, scene, characterStyle, options);
      text = clips[0].text;
      notice = clips.map(clip => clip.notice).filter(Boolean).join(" ");
    } else if (platform === "google-flow") {
      const mentions = cast.map(ch => "@" + storyAssetName(ch.name)).join(" ");
      const subject = mentions || cast.map(ch => ch.name).join(", ");
      const dialogue = speech ? speechDirection : "";
      const variants = [220, 130, 65].map(limit => [
        styleLine,
        subject,
        "Identidades das imagens aprovadas: " + identityLines(limit),
        "Ação do roteiro: " + action,
        "Ambiente do roteiro: " + setting,
        dialogue,
      ].filter(Boolean).join("\n"));
      text = pickStoryCandidate(platform, scene, variants);
      notice = "No Flow, crie os personagens como Elementos/Ingredientes com os mesmos nomes das menções @. As menções não vinculam imagens automaticamente.";
      if (storyWords(text) > 30) notice += " O prompt excede a meta editorial de 30 palavras porque mantém a ação e as falas; revise se desejar encurtar.";
    } else {
      const labeledAction = cast.reduce((value, ch, i) =>
        value.replaceAll(ch.name, "Sujeito " + (i + 1)), action);
      const variants = [230, 140, 70].map(limit => [
        "Sujeito preciso: " + cast.map((ch,i) => "Sujeito " + (i + 1) + ": " +
          ch.name + (ch.referenceImagePath ? " (@Imagem " + (i + 1) + ")" : "") + ", " +
          cleanStoryText(ch.referenceImagePrompt || ch.visual).slice(0, limit)).join("; "),
        "Ação: " + labeledAction,
        "Ambiente: " + setting,
        "Iluminação e cor: seguir as referências visuais.",
        "Câmera: plano médio contínuo.",
        "Estilo visual: " + (style || "manter identidade da referência."),
        "Qualidade/restrições: seguir referências individuais acima de regras visuais gerais.",
        speech ? speechDirection : "",
      ].filter(Boolean).join("\n"));
      text = pickStoryCandidate(platform, scene, variants);
      notice = "Dreamina: confira se @Imagem 1, @Imagem 2 etc. correspondem às imagens realmente anexadas. Os rótulos não carregam arquivos automaticamente.";
    }
    if (reviewNotes.length) notice = [notice, ...reviewNotes].filter(Boolean).join(" ");
    return { scene: scene.number, platform, text, ...(notice ? { notice } : {}) };
  });
}
