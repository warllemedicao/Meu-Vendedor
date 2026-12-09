"use client";

import { useEffect, useRef, useState } from "react";
import { uploadAsset } from "@/lib/stories/video_editor/drive-library";

export function SaveStoryVideoToDrive({ url, filename, projectId, className }: {
  url: string; filename: string; projectId: string; className: string;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const asset = useRef("");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  async function save() {
    if (pending.current || savedId) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    asset.current ||= crypto.randomUUID();
    setError("");
    setProgress(0);
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Não foi possível abrir o MP4 montado.");
      const video = await response.blob();
      const result = await uploadAsset(projectId, video, filename, asset.current, undefined, setProgress, signal, true);
      if (!result.driveId) throw new Error("Não foi possível confirmar o arquivo no Drive.");
      setSavedId(result.driveId);
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível salvar no Drive.");
    } finally {
      pending.current = null;
      if (!signal.aborted) setProgress(null);
    }
  }

  return <>
    {savedId
      ? <a className={className} href={"https://drive.google.com/open?id=" + encodeURIComponent(savedId)}
          target="_blank" rel="noopener noreferrer">Abrir no Google Drive</a>
      : <button className={className} type="button" disabled={progress !== null} onClick={() => void save()}>
          {progress === null ? "Salvar no Google Drive" : "Salvando no Drive · " + Math.round(progress * 100) + "%"}
        </button>}
    {error && <p className="basis-full text-xs text-red-600" role="alert">{error}</p>}
  </>;
}
