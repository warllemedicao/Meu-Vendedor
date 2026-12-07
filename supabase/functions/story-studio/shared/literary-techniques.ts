// Select only the relevant techniques; no model call and no hardcoded story examples.
const guides:Record<string,string>={
 comedia:"Humor por personalidade e situação: expectativa, virada e reação. Prepare a piada antes de sua resolução; retome um detalhe anterior. Exemplo abstrato: em vez de um personagem anunciar que é engraçado, faça sua tentativa de ajudar piorar um problema concreto. Não transforme toda fala em piada.",
 drama:"Desejo e obstáculo emocional; escolhas difíceis revelam caráter. Demonstre a mudança por ações e consequências, não por discursos moralizantes. Exemplo: um pedido de desculpas só vale quando acompanhado de reparação concreta.",
 suspense:"Distribua pistas discretas, aumente o risco e restrinja o que o leitor sabe. A revelação final deve explicar pistas anteriores; evite coincidências salvadoras.",
 terror:"Atmosfera, ameaça plausível, antecipação e escalada. A reação deve ser proporcional ao que foi percebido; não revele toda a ameaça no começo.",
 romance:"Mostre afinidade e tensão por gestos, escolhas e subtexto. Evite declarações súbitas sem desenvolvimento e resoluções que neguem a autonomia dos personagens.",
 aventura:"Objetivo concreto, obstáculos progressivos, decisões e consequências. A solução deve usar habilidade, informação ou recurso estabelecido anteriormente.",
 educativo:"Ensine por uma situação concreta e pela consequência de uma decisão. Preserve a exatidão factual e evite transformar o diálogo em palestra."
};
export function literaryTechnique(genre:string):string{
 const key=genre.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();
 return guides[key]||"Escolha um gênero dominante pelo contexto; use sua técnica própria: humor por situação, drama por escolha, suspense por pistas, aventura por obstáculos ou romance por subtexto.";
}
export const dialogueCraft="Diálogo espontâneo: cada pessoa fala conforme idade, personalidade, relação e região, sem caricatura. Prefira reações concretas e subtexto a explicações. Exemplo: em vez de 'Desejo demonstrar minha dignidade', 'Preciso consertar a besteira que fiz'. Não copie o exemplo. Dê função a cada coadjuvante, indique passagem de tempo quando necessária e faça o final decorrer de uma escolha que revele caráter. Evite moral explícita e sentimentalismo automático. Se faltar tempo, reduza acontecimentos e falas redundantes, não corte o desfecho.";
