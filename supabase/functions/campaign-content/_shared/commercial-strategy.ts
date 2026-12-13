import type { ProductFacts } from "./product-facts.ts";

export const commercialFormats = [
  "UGC sem depoimento fictício", "problema e solução", "POV demonstrativo",
  "cinematográfico", "experimentação", "unboxing somente com embalagem confirmada",
] as const;
export const categoryDirections = [
  { match: /vestuário|moda|roupa|camisa|camiseta|calça|vestido|bermuda/i, direction: "Mostre caimento e acabamento com caminhada curta, ajuste da peça ou giro parcial; mantenha estampa e corte." },
  { match: /calçado|sapato|tênis|sandália|bota/i, direction: "Mostre perfil, detalhe e passo natural; não prometa conforto ou resistência." },
  { match: /ferramenta|parafusadeira|furadeira|alicate/i, direction: "Mostre empunhadura e ação segura compatível com a ferramenta; não invente acessórios, torque ou autonomia." },
  { match: /eletrônico|celular|fone|informática|áudio/i, direction: "Destaque controles e conexões confirmadas; não invente tela, funções ou compatibilidade." },
  { match: /aspirador|eletrodoméstico|liquidificador/i, direction: "Mostre uma função confirmada em contexto doméstico; preserve escala e peças, sem prometer desempenho." },
  { match: /perfume|beleza|cosmético/i, direction: "Destaque embalagem, frasco ou textura visível; não invente fragrância ou efeitos." },
  { match: /bolsa|mochila|acessório/i, direction: "Mostre alça, acabamento e compartimento confirmado; não invente capacidade." },
  { match: /automóve|veículo|moto|carro/i, direction: "Destaque a peça; não simule montagem ou compatibilidade não confirmada." },
  { match: /cozinha|casa|utensílio|caneca/i, direction: "Mostre interação cotidiana simples com objeto e mãos; não invente desempenho." },
] as const;

export function commercialInstruction(title: string, seconds: number, context: ProductFacts): string {
  const categories = context.facts.filter(f => f.field === "category").map(f => f.value).join(" ");
  const directions = categoryDirections.filter(rule => rule.match.test(title + " " + categories)).slice(0, 2).map(rule => rule.direction);
  const duration = Math.max(1, Math.min(10, seconds));
  const hookEnd = Math.round(duration * 0.25 * 10) / 10;
  const demoEnd = Math.round(duration * 0.75 * 10) / 10;
  return [
    "DIREÇÃO EDITORIAL COMERCIAL: escolha internamente público provável, uma necessidade ou desejo e um único argumento sustentado por evidência.",
    "Escolha um formato adequado: " + commercialFormats.join("; ") + ".",
    "Abra com gancho específico (identificação, curiosidade, desejo, demonstração, descoberta ou oportunidade comprovada). Evite saudações, frases genéricas repetitivas, falsa urgência e testemunhos inventados.",
    "Ação sugerida por categoria, somente se compatível com as referências: " + (directions.join(" ") || "Mostre uma interação simples e fisicamente plausível ou um detalhe visual comprovado."),
    "Um único vídeo, não três cenas independentes. Planeje " + duration + "s: 0–" + hookEnd + "s gancho visual e verbal; " + hookEnd + "–" + demoEnd + "s demonstração; " + demoEnd + "–" + duration + "s CTA breve.",
    "Defina nos prompts enquadramento, ação principal, expressão, movimento de câmera e iluminação concretos. Poucos gestos coerentes. Preserve identidade, escala, cor, embalagem e variante.",
    context.presentation === "voiceover" ? "Narração externa: produto em destaque, sem personagem falando; mãos apenas se necessárias." : "Apresentador selecionado: preservar referência e identidade; gestos naturais e interação realista.",
    "Fala única PT-BR, meta de " + Math.floor(duration * 2) + " palavras, teto de " + Math.floor(duration * 2.5) + "; não cortar fala. Legenda e hashtags específicas com #Publicidade.",
    "Mantenha o JSON de saída solicitado. Não inclua o raciocínio editorial na fala. Estas orientações complementam, não substituem, os critérios de fidelidade factual.",
  ].join("\n");
}
