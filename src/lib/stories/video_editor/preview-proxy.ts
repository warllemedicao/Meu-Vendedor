import { callEditor, type Asset } from "./drive-library";

// Cache only for the active editor session; private media is not persisted in shared browser storage.
export async function previewBlob(projectId: string, asset: Asset, existing?: Blob, signal?: AbortSignal) {
  if (asset.mime.startsWith("video/") && asset.bytes <= 250_000_000) {
    try {
      const proxy = await callEditor<Blob>("editor_proxy", projectId, { assetId: asset.id }, signal);
      if (proxy instanceof Blob && proxy.size > 0 && proxy.size <= 30_000_000) {
        return new Blob([proxy], { type: "video/mp4" });
      }
    } catch {
      signal?.throwIfAborted();
    }
  }
  const original = existing ?? await callEditor<Blob>("editor_media", projectId, { assetId: asset.id }, signal);
  return new Blob([original], { type: asset.mime });
}
