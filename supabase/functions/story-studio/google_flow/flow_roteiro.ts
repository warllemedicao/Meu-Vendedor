import { sceneDialogueCraft } from "../shared/literary-techniques.ts";
export const directionFields = ["initial", "camera", "light", "audio", "final"] as const;
export type FlowDirection = Record<typeof directionFields[number], string>;
export const directionSchema = {
  type: "object",
  properties: Object.fromEntries(directionFields.map(key => [key, {type:"string"}])),
  required: [...directionFields],
};

export function readDirection(value: unknown): FlowDirection | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Record<string, unknown>;
  if (!directionFields.every(key => typeof data[key] === "string" && data[key].trim() && data[key].length <= 200)) return;
  return Object.fromEntries(directionFields.map(key => [key, (data[key] as string).trim()])) as FlowDirection;
}

export const flowAdaptation = "Adapte a história aprovada em cenas consecutivas. Preserve conflito, piada, perguntas e respostas, clímax e desfecho. Uma ação principal com trajetória fisicamente possível e reação por cena. Organize posição inicial, ação e estado final em ordem temporal. Mantenha cabeça, tronco e membros conectados, silhueta estável, peso, contato e articulações coerentes com a espécie original. Prefira câmera estável em diálogo e corpo inteiro em deslocamento; não imponha textura humana a personagens estilizados. Cada fala deve ser uma frase completa em português atribuída ao falante original; redistribua frases inteiras pelas cenas, sem preencher silêncios. Use os nomes exatos e até três personagens por cena. Mantenha identidade, espécie, proporções, figurino e anatomia das referências individuais; ignore o fundo das fotos. Nunca troque identidades nem redesenhe personagens. Use ação e reação fisicamente coerentes, sem teletransporte, objetos surgindo ou movimentos simultâneos conflitantes. Em flowDirection escreva cinco indicações concisas (até 100 caracteres cada): initial indica posições, olhar e objetos; camera indica plano, movimento e foco adequados à ação; light descreve luz e profundidade; audio indica ambiente, ritmo e pausas sem novas falas; final registra posições e objetos para a cena seguinte. Não encene a transição seguinte. Cada início respeita o fim anterior salvo elipse explícita. "+sceneDialogueCraft;
