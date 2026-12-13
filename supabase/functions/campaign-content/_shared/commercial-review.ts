import type { CampaignContent } from "./content.ts";
import type { ProductFacts } from "./product-facts.ts";

export function reviewInstruction(draft: CampaignContent, title: string, seconds: number, context: ProductFacts): string {
  return [
    "Revise o roteiro como diretor de publicidade. Imagine a fala em voz alta: um momento reconhecível, o produto em ação e um convite breve para conferir o anúncio, na própria fala. Preserve o texto quando já fizer isso.",
    "Trate as observações e os dados do vendedor como evidências. Retire promessas de rapidez, resultados absolutos e mecanismos que a informação disponível não sustenta. Use uma ação visual compatível com o produto.",
    `Fala PT-BR de até ${Math.floor(seconds * 2.5)} palavras em ${seconds}s. ${context.presentation === "presenter" ? "O apresentador fala enquanto mostra o produto." : "A voz fica fora de quadro."} A direção descreve a ação sem transcrever a fala.`,
    "Devolva um objeto JSON apenas com os campos que precisarem mudar: details, benefits, speech, caption, hashtags ou visualDirection. Use {} se tudo estiver adequado.",
    JSON.stringify({ title, context, draft: { details: draft.details, benefits: draft.benefits, speech: draft.speech, caption: draft.caption, hashtags: draft.hashtags, visualDirection: draft.visualDirection } }),
  ].join("\n");
}
export function validateReviewedCampaign(content: CampaignContent, seconds: number): CampaignContent {
  const speech = content.speech.trim();
  if (speech.split(/\s+/u).filter(Boolean).length > Math.floor(seconds * 2.5)) throw new Error("campaign_speech_too_long");
  const normalized = (value: string) => value.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (![content.promptPt, content.promptEn].every(prompt => normalized(prompt).includes(normalized(speech)))) throw new Error("campaign_dialogue_mismatch");
  if (!content.visualDirection || !content.shortDirection) throw new Error("campaign_visual_direction_missing");
  if ([content.visualDirection, content.shortDirection].some(direction => normalized(direction).includes(normalized(speech)))) throw new Error("campaign_visual_direction_contains_speech");
  const hashtags = content.hashtags.filter(tag => tag.toLowerCase() !== "#publicidade").slice(0, 7);
  return {...content, hashtags: [...hashtags, "#Publicidade"]};
}
