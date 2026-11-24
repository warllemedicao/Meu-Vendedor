/** Prepare scene references in their explicit Image 1 → 2 → 3 order.
 * Source images remain intact in the private Story Images bucket. */
export type FlowReference = { character: string; storagePath: string };
export type FlowImagePayload = { mime: "image/jpeg"; data: string };

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível preparar a imagem do Flow."));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string" || !result.includes(","))
        return reject(new Error("Imagem do Flow inválida."));
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.readAsDataURL(blob);
  });
}

function canvasJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) :
      reject(new Error("Não foi possível converter a referência visual.")), "image/jpeg", quality);
  });
}

export async function prepareFlowReferenceImages(
  references: FlowReference[], load: (path: string) => Promise<Blob>,
): Promise<FlowImagePayload[]> {
  if (references.length > 3) throw new Error("Selecione no máximo três imagens para esta cena.");
  const images: FlowImagePayload[] = [];
  for (const [index, ref] of references.entries()) {
    const file = await load(ref.storagePath);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        !file.size || file.size > 10 * 1024 * 1024)
      throw new Error("Imagem " + (index + 1) + " inválida: use PNG, JPG ou WebP de até 10 MB.");
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error("Não foi possível abrir a Imagem " + (index + 1) + "."); }
    try {
      if (!bitmap.width || !bitmap.height) throw new Error("Referência visual vazia.");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Não foi possível preparar a imagem.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let jpeg = await canvasJpeg(canvas, .82);
      for (const quality of [.72, .60, .46]) {
        if (jpeg.size <= 760_000) break;
        jpeg = await canvasJpeg(canvas, quality);
      }
      if (jpeg.size > 760_000) throw new Error(
        "A Imagem " + (index + 1) + " é grande demais para o Flow.");
      images.push({ mime: "image/jpeg", data: await blobToBase64(jpeg) });
    } finally { bitmap.close(); }
  }
  return images;
}

export function flowCharacterMapping(references: FlowReference[]): string {
  return references.map((ref, index) =>
    "Imagem " + (index + 1) + " anexada = " + ref.character.trim()).join("; ");
}

export type FlowSceneJob = {
  jobId: string; projectId: string; sceneNumber: number;
  status: string; reason?: string; startedAt?: string;
  elapsedSeconds?: number; attempt?: number;
  progress?: number;
};
export const FLOW_JOB_ACTIVE = new Set([
  "starting", "running", "downloading", "saving", "closing_failed"
]);

/** The provider does not expose a numerical progress value.
 * This deliberately capped estimate never signals completion until upload. */
export function flowEstimatedPercent(job: FlowSceneJob, now = Date.now()): number {
  if (job.status === "completed") return 100;
  if (job.status === "saving") return 97; // MP4 received, private upload still pending.
  if (job.status === "downloading") return Math.min(94, 86 + Math.max(0, job.attempt || 0));
  if (job.status === "starting")
    return Math.max(3, Math.min(22, job.progress ?? 5));
  if (job.status !== "running") return 0;
  // This is an ESTIMATE inside the confirmed running phase, not provider
  // telemetry. Never show the download/persistence range before those states.
  const serverElapsed = job.elapsedSeconds;
  const start = Date.parse(job.startedAt || "");
  const elapsed = typeof serverElapsed === "number" && serverElapsed >= 0
    ? serverElapsed : Number.isFinite(start) ? Math.max(0, (now - start) / 1000) : 0;
  return Math.min(82, 40 + Math.round(Math.min(180, elapsed) * 42 / 180));
}

export function flowErrorMessage(code?: string): string {
  const names: Record<string, string> = {
    browser_start_failed: "O navegador do Flow não abriu.",
    browser_start_timeout: "O navegador do Flow não respondeu.",
    browser_not_running: "O navegador do Flow foi encerrado.",
    scene_generation_active: "Aguarde terminar a geração da outra cena.",
    flow_try_again: "O Google Flow apresentou “Tente de novo”.",
    credits_unavailable: "Os créditos do Flow estão indisponíveis.",
    flow_image_rights_unresolved: "O Flow não confirmou o uso das imagens.",
    flow_upload_incomplete: "O Flow não conseguiu receber todas as imagens.",
    flow_reference_include_unavailable: "O Flow não conseguiu incluir as imagens.",
    check_limit_reached: "O vídeo não ficou pronto dentro do limite de verificações.",
    download_failed: "Não foi possível baixar o vídeo concluído.",
    browser_close_failed: "Não foi possível encerrar o navegador do Flow.",
    generation_not_confirmed: "O Flow não confirmou o início da geração.",
    flow_generate_button_unverified: "O treinamento não confirmou o botão Gerar do Google Flow.",
    flow_upload_incomplete: "O treinamento não conseguiu confirmar o envio das imagens.",
    flow_reference_include_unavailable: "O treinamento não confirmou a inclusão das imagens.",
    scene_video_already_exists: "Esta cena já tem um vídeo. Exclua-o antes de gerar novamente.",
    flow_not_configured: "A integração do Flow não está configurada.",
  };
  return (code && names[code] || "Falha na geração do vídeo.") +
    " Volte a Personagens e imagens, clique em Iniciar navegador do Flow e depois em GERAR." +
    " Se necessário, consulte os testes em Rede → Flow Histórias.";
}
