export type CampaignGenerator = "youtube-create" | "google-flow" | "dreamina";
export type CampaignPresentation = "presenter" | "voiceover";
export interface GeneratorBrief {
  title: string;
  details: string;
  scene: string;
  speech: string;
  durationSeconds: number;
  presentation: CampaignPresentation;
  presenterName?: string;
  presenterIdentity?: string;
  presenterVoice?: string;
  masterPrompt: string;
  continuityBible?: string;
  sceneActions?: string[];
  reviewedDirection?: { full: string; compact: string; originalSpeech: string };
}
export const GENERATOR_LINKS: Record<CampaignGenerator, string> = {
  "youtube-create": "https://support.google.com/youtube/answer/13521789?hl=pt-BR",
  "google-flow": "https://labs.google/fx/tools/flow",
  dreamina: "https://dreamina.capcut.com/pt-br/",
};
export const YOUTUBE_PROMPT_LIMIT = 900;
export const DREAMINA_PROMPT_LIMIT = 4000;
const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
const sentence = (value: string, limit: number) => {
  const clean = normalize(value);
  if (clean.length <= limit) return clean;
  const end = clean.slice(0, limit + 1).lastIndexOf(" ");
  return clean.slice(0, end > limit / 2 ? end : limit).trim();
};
export function splitCampaignSpeech(speech: string, durationSeconds: number, clipSeconds = 8): string[] {
  const words = normalize(speech).split(" ").filter(Boolean);
  const clips = Math.max(1, Math.ceil(durationSeconds / clipSeconds), Math.ceil(words.length / 16));
  if (!words.length) return [""];
  const segments: string[] = [];
  for (let i = 0; i < clips; i++) {
    const start = Math.floor(i * words.length / clips);
    const end = Math.floor((i + 1) * words.length / clips);
    segments.push(words.slice(start, end).join(" "));
  }
  return segments;
}

// The reviewed Shopee route is deliberately separate from legacy/manual prompts.
function compileReviewedPrompt(generator: CampaignGenerator, brief: GeneratorBrief): string {
  const direction = brief.reviewedDirection!;
  const speech = normalize(brief.speech);
  if (!speech) throw new Error("Informe a fala do anúncio.");
  const limit = generator === "youtube-create" ? YOUTUBE_PROMPT_LIMIT : generator === "dreamina" ? DREAMINA_PROMPT_LIMIT : 12000;
  const short = generator === "youtube-create";
  const identity = brief.presentation === "presenter"
    ? "Apresentador " + (brief.presenterName || "selecionado") + ": preserve rosto, roupa e voz da referência. " + sentence(brief.presenterIdentity || "", short ? 100 : 600) + ". Voz: " + sentence(brief.presenterVoice || "natural", short ? 45 : 160) + "."
    : "Somente produto, narração externa; sem personagem falando.";
  const header = "Vídeo vertical 9:16, " + brief.durationSeconds + "s, um único anúncio. " + identity + " Produto: " + sentence(brief.title, short ? 90 : 400) + ". Preserve a referência exata; não invente características.";
  const visual = normalize(short ? direction.compact : direction.full);
  // No old dialogue is silently retained when the user edits the script.
  if (!visual || [direction.originalSpeech, speech].filter(Boolean).some(line => visual.includes(normalize(line)))) {
    throw new Error("A direção visual contém fala ou está ausente. Analise novamente o produto.");
  }
  const action = "\nDireção visual: " + visual;
  const spoken = '\nFala EXATA em português brasileiro: "' + speech + '". Sem outras falas.';
  const prompt = header + action + spoken;
  if (prompt.length > limit) throw new Error("A direção visual e a fala ultrapassam o limite do gerador. Reduza a fala ou analise novamente.");
  return prompt;
}

export function buildGeneratorPrompts(generator: CampaignGenerator, brief: GeneratorBrief): string[] {
  if (!Number.isInteger(brief.durationSeconds) || brief.durationSeconds < 1 || brief.durationSeconds > 10) throw new Error("Anúncios devem ter duração de 1 a 10 segundos.");
  if (normalize(brief.speech).split(" ").filter(Boolean).length > Math.max(1, Math.floor(brief.durationSeconds * 2.5))) throw new Error("A fala está longa para um único vídeo curto. Resuma o roteiro antes de gerar o anúncio.");
  if (brief.reviewedDirection) return [compileReviewedPrompt(generator, brief)];
  const parts = [normalize(brief.speech)];
  return parts.map((speech, index) => {
    const seconds = brief.durationSeconds;
    const role = brief.presentation === "presenter"
      ? `Imagem 1: personagem ${brief.presenterName || "fixo"}; imagem 2: produto. Preserve rosto, roupas e identidade do personagem, cores e formato do produto. Personagem mostra o produto e fala em português brasileiro.`
      : "Imagem 1: produto. Exiba o produto com narração externa em português brasileiro, sem personagem falando.";
    if (generator === "youtube-create") {
      // Reserve space for the exact spoken line before fitting optional directions.
      const identity = brief.presentation === "presenter" ? ` Identidade fixa: ${sentence(brief.presenterIdentity || "", 180)}. Voz: ${sentence(brief.presenterVoice || "", 55)}.` : "";
      const lead = `Vídeo vertical 9:16, ${seconds}s, cena ${index + 1}/${parts.length}. ${role}${identity} Produto: ${sentence(brief.title, 90)}. `;
      const spoken = `Fala exata: "${speech}".`;
      if ((lead + spoken).length > YOUTUBE_PROMPT_LIMIT) {
        throw new Error("A fala desta cena ultrapassa 900 caracteres. Reduza a fala para manter o anúncio em um único vídeo.");
      }
      const room = YOUTUBE_PROMPT_LIMIT - lead.length - spoken.length;
      const extras = ` Cenário: ${normalize(brief.scene)}. Detalhes confirmados: ${normalize(brief.details) || "somente os visíveis"}. Luz natural, câmera suave, áudio limpo, sem inventar benefícios ou alterar o produto.`;
      const optional = room > 0 ? sentence(extras, room) : "";
      return lead + optional + spoken;
    }
    const character = brief.presentation === "presenter"
      ? `Use a referência visual do personagem ${brief.presenterName || "selecionado"} e a foto do produto separadamente. Preserve identidade: ${brief.presenterIdentity || "imagem de referência"}. Voz: ${brief.presenterVoice || "natural"}.`
      : "Use a foto do produto como referência. Exiba somente o produto, com narração externa e sem sincronização labial.";
    const direction = generator === "google-flow"
      ? "Direção cinematográfica: câmera fluida, gestos naturais, iluminação coerente, continuidade entre cenas."
      : "Movimento natural e consistente, foco no produto, enquadramento comercial, sem deformar objetos.";
    const fullPrompt = `Vídeo vertical 9:16, ${seconds} segundos. Cena ${index + 1} de ${parts.length}. ${character}\nProduto: ${brief.title}. Detalhes confirmados: ${brief.details || "apenas detalhes visíveis na imagem"}.\nAmbiente: ${brief.scene}. ${direction}\nFala EXATA em português brasileiro: "${speech}".\nNão inventar características, preços, descontos ou resultados. Manter produto e personagem consistentes. Não alterar a fala nem inserir outras falas.\nBÍBLIA DE CONTINUIDADE E ROTEIRO MESTRE (REPETIR EM TODAS AS CENAS):\n${brief.continuityBible?.trim() || brief.masterPrompt}\nAÇÃO EXCLUSIVA DESTA CENA: ${brief.sceneActions?.[index]?.trim() || "Apresentar o produto de forma natural, preservando as referências visuais."}\nREGRA DE PRIORIDADE: a bíblia acima define identidade, voz, roupa, cenário, estilo e continuidade; NÃO execute falas, gestos ou eventos de outras cenas que estejam descritos nela. A única fala autorizada nesta geração é: "${speech}". Não alterar o produto nem a aparência do personagem.`;
    if (generator !== "dreamina" || fullPrompt.length <= DREAMINA_PROMPT_LIMIT) return fullPrompt;
    // Preserve the exact spoken line, product instructions and fixed character identity.
    // Reduce only the redundant master/continuity section to fit Dreamina.
    const marker = "BÍBLIA DE CONTINUIDADE E ROTEIRO MESTRE (REPETIR EM TODAS AS CENAS):\n";
    const actionMarker = "\nAÇÃO EXCLUSIVA DESTA CENA:";
    const start = fullPrompt.indexOf(marker);
    const end = fullPrompt.indexOf(actionMarker, start + marker.length);
    if (start < 0 || end < 0) throw new Error("Não foi possível adaptar o roteiro para o Dreamina.");
    const prefix = fullPrompt.slice(0, start + marker.length);
    const suffix = fullPrompt.slice(end);
    const budget = DREAMINA_PROMPT_LIMIT - prefix.length - suffix.length;
    if (budget < 0) throw new Error("Os dados essenciais ultrapassam 4000 caracteres. Resuma os detalhes do produto ou do personagem.");
    const bible = fullPrompt.slice(start + marker.length, end);
    return prefix + sentence(bible, budget) + suffix;
  });
}
