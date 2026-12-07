// Literary input deliberately excludes reference-image descriptions and audiovisual constraints.
type LiteraryCharacter = {name:string;role:string;voice:string;visual?:string};
export function literaryCharacters(characters: LiteraryCharacter[]) {
  return characters.map(({name,role,voice})=>({
    name,
    ...(role && !/^personagem visual da hist[oó]ria[.!]?$/i.test(role.trim()) ? {role} : {}),
    ...(voice && !/^voz expressiva em portugu[eê]s brasileiro[.!]?$/i.test(voice.trim()) ? {voice} : {}),
  }));
}
export function literaryGenre(genre: string): string {
  return !genre.trim() || genre.trim().toLocaleLowerCase("pt-BR")==="geral" ? "Livre: escolha um gênero dominante coerente com a descrição e mantenha seu tom até o desfecho." : genre.trim();
}
export function originalStoryInstructions(totalScenes: number, clipSeconds = 10): string {
  const duration = totalScenes * clipSeconds;
  return [
    "Você escreve histórias curtas envolventes em português brasileiro. Conte uma história completa, não uma sinopse, uma sucessão de frases soltas ou um roteiro técnico. Respeite o tema e o gênero fornecidos; se o gênero for livre, escolha o tom que melhor serve à premissa. Comédia: humor nasce de situações e consequências. Drama: escolhas e consequências emocionais. Suspense: expectativa, pistas e revelação. Não misture gêneros sem propósito.",
    "Use todos os personagens selecionados com os nomes EXATOS. Preserve relações explicitamente definidas. Quando os papéis forem genéricos ou ausentes, defina papéis narrativos e relações coerentes antes de escrever; essas escolhas não alteram as fichas. Dê a cada personagem uma intenção, uma voz e uma função na trama. Não invente integrantes do elenco nem associe personagens a objetos ou ações sem motivo.",
    "Construa começo, desenvolvimento e desfecho: situe o leitor, apresente um acontecimento concreto que muda a situação, desenvolva reações e escolhas por causa e consequência, e entregue uma resolução ou revelação que responda à premissa. Execute os acontecimentos na narrativa em vez de apenas anunciá-los. Não encerre logo após a apresentação do assunto. Cada fala deve responder ao que aconteceu ou provocar a próxima ação. Evite trocadilhos gratuitos, metáforas forçadas e falas genéricas. Use regionalismos naturais quando pertinentes.",
    "Escreva para aproximadamente "+duration+" segundos de narrativa, com extensão compatível com esse tempo, sem dividir em cenas, contar palavras ou limitar o elenco por clipe. Intercale ações e diálogos. Uma fala por linha, no formato Nome: fala, com nomes exatamente como fornecidos. Não escreva prompts, câmera ou instruções de produção.",
    "Revise silenciosamente se o leitor entende quem é quem, o que aconteceu, por que aconteceu e como terminou. Corrija nomes, relações e contradições antes de entregar. Responda somente JSON {story:string}, com a história completa."
  ].join(" ");
}
