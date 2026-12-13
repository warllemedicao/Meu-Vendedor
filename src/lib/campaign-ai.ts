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
export async function analyzeProductCampaign(product: CampaignProduct, userId: string, notes: string, seconds: number, file?: File, additionalPhotos: readonly File[] = [], gallery?: { primary?: string; additional: string[] }, productContext?: Record<string, unknown>, flowAnalysis = false): Promise<CampaignAnalysis> {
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
  const imagePath = file ? await uploadPhoto(file) : gallery?.primary;
  const remaining = 2 - (gallery?.additional.length ?? 0);
  const additionalImagePaths = [...(gallery?.additional ?? []), ...await Promise.all(additionalPhotos.slice(0, remaining).map(file => uploadPhoto(file, 2 * 1024 * 1024)))];
  const data = await campaignInvoke("campaign-content", {
    productId: product.owned ? product.id : undefined, title: product.title, imagePath, notes, seconds,
    ...(flowAnalysis ? { flowAnalysis: true } : {}),
    ...(productContext ? { productContext } : {}),
    ...(additionalImagePaths.length ? { additionalImagePaths } : {}),
  });
  if (typeof data?.speech !== "string" || typeof data?.caption !== "string" || !Array.isArray(data?.hashtags) || !Array.isArray(data?.benefits)) throw new Error("A análise não retornou roteiro e publicação válidos.");
  return data as CampaignAnalysis;
}
