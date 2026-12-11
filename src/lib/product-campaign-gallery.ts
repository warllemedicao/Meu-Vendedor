import { getSupabase } from "@/lib/supabase/client";

export type CampaignGalleryPhoto = { path: string; file: File; primary: boolean };

const mimeByExtension: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function loadCampaignGallery(productId: string, userId: string, signal: AbortSignal) {
  const client = getSupabase();
  if (!client) return [];
  const { data, error } = await client.functions.invoke("product-gallery", {
    body: { productId, purpose: "campaign" },
    signal,
    timeout: 55_000,
  });
  if (error || !Array.isArray(data?.photos) || data.photos.length > 3) return [];
  const prefix = `${userId}/inputs/gallery-${productId}-`;
  const storage = client.storage.from("mv-video-assets");
  const photos = await Promise.all(data.photos.map(async (entry: { path?: unknown; primary?: boolean }, index: number) => {
    const path = entry?.path;
    if (typeof path !== "string" || !path.startsWith(prefix) || !/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(path.slice(prefix.length))) return null;
    const { data: blob, error: downloadError } = await storage.download(path, {}, { signal });
    if (downloadError || !blob?.size) return null;
    const extension = path.split(".").pop()!;
    const file = new File([blob], `foto-do-anuncio-${index + 1}.${extension}`, { type: mimeByExtension[extension] });
    return { path, file, primary: entry.primary === true };
  }));
  return photos.filter((photo): photo is CampaignGalleryPhoto => photo !== null);
}
