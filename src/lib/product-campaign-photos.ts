export const MAX_SUPPLEMENTAL_PHOTO_BYTES = 2 * 1024 * 1024;

export async function selectProductPhotos(files: File[], limit: number) {
  const photos: File[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > MAX_SUPPLEMENTAL_PHOTO_BYTES) {
      throw new Error("Use fotos JPEG, PNG ou WebP de até 2 MB.");
    }
    const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const key = btoa(String.fromCharCode(...new Uint8Array(hash)));
    if (seen.has(key)) continue;
    if (photos.length === limit) throw new Error(`Selecione até ${limit} fotos do mesmo anúncio.`);
    seen.add(key);
    photos.push(file);
  }
  return photos;
}

export function selectFlowProductReferences<T>(primary: T, supplemental: readonly T[], presenter?: T | null) {
  return presenter ? [primary, presenter, ...supplemental.slice(0, 1)] : [primary, ...supplemental.slice(0, 2)];
}
