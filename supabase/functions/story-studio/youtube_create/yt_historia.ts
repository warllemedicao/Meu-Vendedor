import { originalStoryInstructions } from "../shared/historia-original.ts";

export function youtubeStoryInstructions(totalScenes: number) {
  return "Escreva para vídeo curto, com gancho imediato e desfecho rápido; orçamento de fala de aproximadamente "+(totalScenes*18)+" palavras. Identifique cada fala numa linha própria Nome: fala, sem colocar duas pessoas na mesma linha. Evite cenas de preenchimento. Escreva cada turno como frase completa de até 22 palavras, preferencialmente 12–18; encadeie acontecimentos por causa e consequência, preserve a conclusão das piadas e não introduza assuntos sem ligação. " + originalStoryInstructions;
}
