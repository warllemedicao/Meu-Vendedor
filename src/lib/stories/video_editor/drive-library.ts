import { getSupabase } from "@/lib/supabase/client";

export type Asset = {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  source: "manual" | "scene";
  source_path: string | null;
  drive_id: string;
};

export type RenderJob = {
  id: string; status: "queued" | "rendering" | "uploading" | "done" | "failed";
  progress: number; drive_id?: string; created_at?: string;
};

type UploadState = { id: string; offset: number; done: boolean; driveId?: string };
const chunk = 4 * 1024 * 1024;

export async function callEditor<T>(action: string, projectId: string, input: object = {}, signal?: AbortSignal): Promise<T> {
  const client = getSupabase();
  if (!client) throw new Error("Entre no Meu Vendedor para abrir o editor.");
  const { data, error } = await client.functions.invoke("editor-drive", { body: { ...input, projectId, action }, signal });
  if (error || data?.error) {
    const body = await error?.context?.json?.().catch(() => null);
    throw new Error(body?.error || data?.error || "Não foi possível acessar o editor. Tente novamente.");
  }
  return data as T;
}

const formats: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
  mpeg: "video/mpeg", mpg: "video/mpeg", m4v: "video/x-m4v", mp3: "audio/mpeg", m4a: "audio/mp4",
  wav: "audio/wav", aac: "audio/aac", ogg: "audio/ogg", flac: "audio/flac",
};

export function mediaType(file: Blob, name: string) {
  return formats[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? file.type;
}

export async function uploadAsset(projectId: string, file: Blob, name: string, assetId: string,
                                  sourcePath?: string, progress?: (value: number) => void, signal?: AbortSignal, rendered = false) {
  const client = getSupabase();
  if (!client) throw new Error("Entre no Meu Vendedor para enviar vídeos.");
  let state = await callEditor<UploadState>("editor_start_upload", projectId, {
    assetId, name, mime: mediaType(file, name), bytes: file.size, sourcePath, rendered,
  }, signal);
  while (!state.done) {
    const start = state.offset;
    const part = file.slice(start, start + chunk);
    const headers = {
      "Content-Type": "application/octet-stream", "x-editor-project": projectId, "x-editor-asset": state.id,
      "x-editor-offset": String(start), "x-editor-size": String(part.size),
    };
    let attempts = 0;
    while (state.offset === start && !state.done && attempts++ < 3) {
      if (signal?.aborted) throw signal.reason;
      const { data, error } = await client.functions.invoke("editor-drive", { body: part, headers, signal });
      state = error
        ? await callEditor<UploadState>("editor_upload_state", projectId, { assetId: state.id }, signal)
        : data as UploadState;
    }
    if (state.offset <= start && !state.done) throw new Error("O envio foi interrompido. Tente novamente.");
    progress?.(Math.min(1, state.offset / file.size));
  }
  return state;
}

export async function exportStoryClip(projectId: string, ownerId: string, storagePath: string, scene: number) {
  if (!storagePath.startsWith(ownerId + "/")) throw new Error("Vídeo indisponível.");
  const client = getSupabase();
  if (!client) throw new Error("Entre no Meu Vendedor para abrir o editor.");
  const current = await callEditor<{ items: Asset[] }>("editor_list", projectId);
  const existing = current.items.find(item => item.source_path === storagePath);
  if (existing) return existing.id;
  const { data, error } = await client.storage.from("mv-story-clips").download(storagePath);
  if (error || !data) throw new Error("Não foi possível abrir o vídeo da cena.");
  return (await uploadAsset(projectId, data, "Cena " + scene + ".mp4", crypto.randomUUID(), storagePath)).id;
}
