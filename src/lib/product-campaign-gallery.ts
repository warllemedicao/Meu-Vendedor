import { getSupabase } from "@/lib/supabase/client";

export type CampaignGalleryPhoto = { path: string; file: File; primary: boolean; source?: string };

export type ProductGallery = {
  photos: CampaignGalleryPhoto[];
  details?: {
    name?: string; description?: string; specifications?: string[]; variations?: string[];
    categories?: { id?: string; name?: string }[];
    originalPrice?: number; promotionalPrice?: number; discount?: number; rating?: number;
    shopName?: string; shopRating?: number; condition?: string; likes?: number;
    advertisingDescription?: string; conflictingVoltage?: boolean; advertisingSpecifications?: string[];
  };
  source?: string;
  catalogStatus?: "available" | "syncing" | "absent" | "unavailable";
  incomplete?: boolean;
};

const mimeByExtension: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function loadCampaignGallery(productId: string, userId: string, signal: AbortSignal, refresh = false): Promise<ProductGallery> {
  const client = getSupabase();
  if (!client) throw new Error("Conexão indisponível.");
  const { data, error } = await client.functions.invoke("product-gallery", {
    body: { productId, purpose: "campaign", ...(refresh ? { refresh: true } : {}) },
    signal,
    timeout: 40_000,
  });
  if (error || !Array.isArray(data?.photos)) throw new Error("Falha temporária ao carregar as imagens.");
  const prefix = `${userId}/inputs/gallery-${productId}-`;
  const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const storage = client.storage.from("mv-video-assets");
  const photos = await Promise.all(data.photos.map(async (entry: { path?: unknown; primary?: boolean; source?: string }, index: number) => {
    const path = entry?.path;
    if (typeof path !== "string" || !path.startsWith(prefix) || !/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(path.slice(prefix.length))) return null;
    const { data: blob, error: downloadError } = await storage.download(path, {}, { signal: downloadSignal });
    if (downloadError || !blob?.size) return null;
    const extension = path.split(".").pop()!;
    const file = new File([blob], `foto-do-anuncio-${index + 1}.${extension}`, { type: mimeByExtension[extension] });
    return { path, file, primary: entry.primary === true, source: entry.source };
  }));
  return { photos: photos.filter(photo => photo !== null), details: data.details, source: data.source, catalogStatus: data.catalogStatus, incomplete: Boolean(data.failed) || photos.some(photo => photo === null) };
}

export async function loadProductCommercialDetails(productId: string, signal: AbortSignal): Promise<ProductGallery["details"]> {
  const client = getSupabase();
  if (!client) return;
  const { data, error } = await client.functions.invoke("product-gallery", {
    body: { productId, purpose: "details" }, signal, timeout: 8000,
  });
  if (!error) return data?.details;
}
