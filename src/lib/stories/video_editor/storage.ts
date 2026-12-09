export const STORY_CLIP_URL_TTL_SECONDS = 600;
export const STORY_CLIP_URL_RENEW_MS = 8 * 60_000;

export interface EditorVideoStorage {
  preview(path: string): Promise<string | null>;
  read(path: string): Promise<Blob>;
}

interface PrivateVideoBucket {
  createSignedUrl(path: string, expiresIn: number): PromiseLike<{
    data: { signedUrl: string } | null;
    error: unknown;
  }>;
  download(path: string): PromiseLike<{ data: Blob | null; error: unknown }>;
}

export function temporaryStoryVideoStorage(bucket: PrivateVideoBucket, ownerId: string): EditorVideoStorage {
  function owns(path: string) {
    return Boolean(ownerId) && path.startsWith(ownerId + "/");
  }

  return {
    async preview(path) {
      if (!owns(path)) return null;
      const { data, error } = await bucket.createSignedUrl(path, STORY_CLIP_URL_TTL_SECONDS);
      return error ? null : data?.signedUrl ?? null;
    },
    async read(path) {
      if (!owns(path)) throw new Error("Vídeo fora da biblioteca privada.");
      const { data, error } = await bucket.download(path);
      if (error || !data) throw new Error("Não foi possível baixar o vídeo original.");
      return data;
    },
  };
}
