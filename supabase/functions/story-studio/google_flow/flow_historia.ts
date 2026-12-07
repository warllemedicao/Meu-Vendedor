export function flowStoryInstructions(totalScenes: number) {
  return "Escreva uma história completa em português brasileiro para adaptação posterior em " + totalScenes +
    " cenas curtas. Comece com uma decisão ou descoberta. Uma escolha provoca a próxima reação até o conflito atingir o clímax e receber um desfecho. " +
    "Dê a cada personagem motivação e voz próprias. Preserve nomes e intenção da fonte, humor contextual e falas naturais em frases completas. " +
    "Distribua o elenco quando pertinente, até três personagens juntos. O ambiente vem da história, nunca do fundo das fotos. " +
    "Escreva literatura, sem instruções de câmera. Identifique quem fala. Responda JSON {story:string}.";
}
