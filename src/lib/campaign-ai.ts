import { getSupabase } from "@/lib/supabase/client";
import { edgeFunctionMessage } from "@/lib/video-submission";
import type { CampaignProduct } from "./product-campaign";
import type { CampaignContent } from "../../supabase/functions/campaign-content/_shared/content";
export type CampaignAnalysis = CampaignContent & { imagePath: string; provider: string; model: string; flowPrompt?: string };
export async function campaignInvoke(name: string, body: Record<string, unknown>) {
  const client = getSupabase(); if (!client) throw new Error("Entre na conta para preparar sua divulgação.");
  const { data, error } = await client.functions.invoke(name, { body, timeout: 80000 });
  if (error) throw new Error(await edgeFunctionMessage(error, "Não foi possível preparar esta etapa agora."));
  if (data?.error) throw new Error(data.error.message ?? "Não foi possível preparar esta etapa.");
  return data;
}
const analysisCopyLimit = 1024 * 1024;
async function prepareAnalysisCopy(file: File): Promise<File> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Não foi possível abrir a foto para análise.");
  });
  try {
    if (image.width * image.height > 40_000_000) throw new Error("A foto para análise excede 40 megapixels.");
    const scale = Math.min(1, 640 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível preparar a foto para análise.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.6]) {
      const copy = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (copy?.size && copy.size <= analysisCopyLimit) {
        return new File([copy], "analise.jpg", { type: "image/jpeg" });
      }
    }
    throw new Error("Não foi possível reduzir a foto para análise.");
  } finally {
    image.close();
  }
}

type CampaignGallery = { primary?: string; additional: string[]; primaryFile?: File; additionalFiles?: File[] };

export async function analyzeProductCampaign(product: CampaignProduct, userId: string, notes: string, seconds: number, file?: File, additionalPhotos: readonly File[] = [], gallery?: CampaignGallery, productContext?: Record<string, unknown>, flowAnalysis = false): Promise<CampaignAnalysis> {
  const client = getSupabase(); if (!client) throw new Error("Entre na conta para analisar a foto.");
  const storage = client.storage.from("mv-video-assets");
  async function uploadPhoto(file: File, maxBytes = 10 * 1024 * 1024) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size <= 0 || file.size > maxBytes) throw new Error(`Use uma foto JPEG, PNG ou WebP de até ${maxBytes / 1024 / 1024} MB.`);
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const imagePath = `${userId}/inputs/campaign-${crypto.randomUUID()}.${extension}`;
    const { error } = await storage.upload(imagePath, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("Não foi possível salvar a foto para análise.");
    return imagePath;
  }
  const commercialShopee = product.owned && product.platform === "Shopee" && flowAnalysis;
  let imagePath: string | undefined;
  let additionalImagePaths: string[];
  if (commercialShopee) {
    const primary = file ?? gallery?.primaryFile;
    const detail = additionalPhotos[0] ?? gallery?.additionalFiles?.[0];
    [imagePath, additionalImagePaths] = await Promise.all([
      primary ? prepareAnalysisCopy(primary).then(copy => uploadPhoto(copy, analysisCopyLimit)) : gallery?.primary,
      detail ? prepareAnalysisCopy(detail).then(copy => uploadPhoto(copy, analysisCopyLimit)).then(path => [path]) : (gallery?.additional ?? []).slice(0, 1),
    ]);
  } else {
    imagePath = file ? await uploadPhoto(file) : gallery?.primary;
    const remaining = 2 - (gallery?.additional.length ?? 0);
    additionalImagePaths = [...(gallery?.additional ?? []),
      ...await Promise.all(additionalPhotos.slice(0, remaining).map(image => uploadPhoto(image, 2 * 1024 * 1024)))];
  }
  const data = await campaignInvoke("campaign-content", {
    productId: product.owned ? product.id : undefined, title: product.title, imagePath, notes, seconds,
    ...(flowAnalysis ? { flowAnalysis: true } : {}),
    ...(productContext ? { productContext } : {}),
    ...(additionalImagePaths.length ? { additionalImagePaths } : {}),
  });
  if (typeof data?.speech !== "string" || typeof data?.caption !== "string" || !Array.isArray(data?.hashtags) || !Array.isArray(data?.benefits)) throw new Error("A análise não retornou roteiro e publicação válidos.");
  if (flowAnalysis && product.owned && product.platform === "Shopee" && (typeof data.flowPrompt !== "string" || !data.flowPrompt.trim())) {
    throw new Error("O analisador do Google Flow não retornou o prompt. Tente novamente.");
  }
  return data as CampaignAnalysis;
}
