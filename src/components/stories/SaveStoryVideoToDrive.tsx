"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

const maxDriveVideoBytes = 50_000_000;

export function SaveStoryVideoToDrive({ url, filename, className }: {
  url: string;
  filename: string;
  className: string;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const reservedId = useRef("");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  async function save() {
    if (pending.current || savedId) return;
    const client = getSupabase();
    if (!client) {
      setError("Entre no Meu Vendedor para salvar no Drive.");
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Não foi possível abrir o MP4 montado.");
      const video = await response.blob();
      if (video.size > maxDriveVideoBytes) throw new Error("O limite de envio ao Drive é de 50 MB. Baixe o MP4 ou reduza a montagem.");

      if (!reservedId.current) {
        const { data, error } = await client.functions.invoke("editor-drive", { body: { action: "reserve_video" }, signal });
        if (error || typeof data?.id !== "string") {
          const result = await error?.context?.json?.().catch(() => null);
          if (result?.error === "drive_not_connected" || data?.reconnect) {
            throw new Error("Conecte o Google Drive em Conta e conexões e tente novamente.");
          }
          throw new Error("Não foi possível preparar o envio ao Drive. Tente novamente.");
        }
        reservedId.current = data.id;
      }

      const { data, error } = await client.functions.invoke("editor-drive", {
        body: video,
        headers: { "Content-Type": "video/mp4", "x-drive-file-id": reservedId.current, "x-drive-filename": filename },
        signal,
      });
      if (data?.reconnect) throw new Error("Reconecte o Google Drive em Conta e conexões e tente novamente.");
      if (error || data?.id !== reservedId.current) throw new Error("Não foi possível confirmar o envio. Tente novamente com o mesmo vídeo.");
      setSavedId(data.id);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível salvar no Drive.");
    } finally {
      pending.current = null;
      if (!signal.aborted) setSaving(false);
    }
  }

  return <>
    {savedId
      ? <a className={className} href={"https://drive.google.com/open?id=" + encodeURIComponent(savedId)}
          target="_blank" rel="noopener noreferrer">Abrir no Google Drive</a>
      : <button className={className} type="button" disabled={saving} onClick={() => void save()}>
          {saving ? "Salvando no Drive…" : "Salvar no Google Drive"}
        </button>}
    {error && <p className="basis-full text-xs text-red-600" role="alert">{error}</p>}
  </>;
}
