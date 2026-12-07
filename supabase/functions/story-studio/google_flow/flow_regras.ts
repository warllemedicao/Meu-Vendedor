// Limites editoriais internos, não limites oficiais do Google Flow.
export const googleFlowAgent = {
  name: "Google Flow",
  target: 1200,
  maximum: 1600,
  duration: "duração conforme modelo: Omni Flash 1.2 pode oferecer 10s; Veo 3.1 Lite oferece 4s/6s/8s",
  notes: "Descreva uma ação contínua com posição inicial, trajetória, reação, estado final, câmera, iluminação e fala literal. Não invente vínculos @: a integração anexa as imagens em ordem e associa nomes. A imagem individual prevalece sobre o estilo genérico; preserve anatomia, roupa, objetos e identidade. Não dependa de configuração externa do Agente. Use somente fatos da cena e contexto de continuidade, sem encenar a cena seguinte. Preserve falas em português brasileiro e duração disponível; 1600 caracteres é teto interno inclusive a associação das imagens.",
} as const;

// The executor does not report the active clip duration. Use a conservative
// editorial estimate until an explicit duration is available for this request. Eight seconds is an
// editorial planning assumption, not a claim about the active model.
export function flowSpeechBudget(seconds: unknown, turns: number) {
  const available = typeof seconds === "number" && [4,6,8,10].includes(seconds) ? seconds : 8;
  const actionAndPauses = 1 + Math.max(0, turns - 1) * 0.5;
  return Math.floor((available - actionAndPauses) * 150 / 60);
}

export const flowIdentity = "Each named character is the same individual as its mapped attached image in every frame. Preserve face, species, anatomy, silhouette, proportions, colors, clothing and accessories. Keep identities distinct; realistic motion and light, original visual style.";
