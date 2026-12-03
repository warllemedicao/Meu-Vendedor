// Limites editoriais internos, não limites oficiais do Google Flow.
export const googleFlowAgent = {
  name: "Google Flow",
  target: 750,
  maximum: 1600,
  duration: "duração conforme modelo: Omni Flash 1.2 pode oferecer 10s; Veo 3.1 Lite oferece 4s/6s/8s",
  notes: "Descreva uma ação contínua com posição inicial, trajetória, reação, estado final, câmera, iluminação e fala literal. Não invente vínculos @: a integração anexa as imagens em ordem e associa nomes. A imagem individual prevalece sobre o estilo genérico; preserve anatomia, roupa, objetos e identidade. Não dependa de configuração externa do Agente. Use somente fatos da cena e contexto de continuidade, sem encenar a cena seguinte. Preserve falas em português brasileiro e duração disponível; 1600 caracteres é teto interno inclusive a associação das imagens.",
} as const;
