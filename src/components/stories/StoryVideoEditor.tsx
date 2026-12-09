"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useMontage } from "@/lib/stories/video_editor/use-montage";
import { temporaryStoryVideoStorage } from "@/lib/stories/video_editor/storage";
import {
  moveTimelineScene, orderedStoryClips, selectMp4RecorderMime,
  STORY_EDITOR_MAX_INPUT_BYTES, type StoryTimelineClip,
} from "@/lib/stories/video-editor";

type Props = {
  ownerId: string;
  projectId: string;
  sceneCount: number;
  clips: StoryTimelineClip[];
  onOpenScene: (scene: number) => void;
  deletingDisabled: boolean;
};
const button = "rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold disabled:opacity-40";
const WIDTH = 720;
const HEIGHT = 1280;

function waitForVideo(video: HTMLVideoElement, event: "loadedmetadata" | "ended",
  signal: AbortSignal, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Montagem cancelada.")); return; }
    const timer = window.setTimeout(() => finish(new Error("O vídeo não respondeu. Confira se o MP4 está íntegro.")), timeoutMs);
    function onAbort() { finish(new Error("Montagem cancelada.")); }
    function onError() { finish(new Error("Um dos vídeos não pôde ser decodificado neste navegador.")); }
    function onReady() { finish(); }
    function finish(error?: Error) {
      window.clearTimeout(timer);
      video.removeEventListener(event, onReady);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error); else resolve();
    }
    video.addEventListener(event, onReady, { once: true });
    video.addEventListener("error", onError, { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function renderVerticalFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return;
  // Preserve entire footage, including clips with a non-standard aspect ratio.
  const scale = Math.min(WIDTH / video.videoWidth, HEIGHT / video.videoHeight);
  const width = video.videoWidth * scale, height = video.videoHeight * scale;
  try { ctx.drawImage(video, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height); }
  catch { /* Some browsers have not decoded the first frame yet. */ }
}

export function StoryVideoEditor({ ownerId, projectId, sceneCount, clips, onOpenScene, deletingDisabled }: Props) {
  const available = useMemo(() => orderedStoryClips(clips, sceneCount), [clips, sceneCount]);
  const montage = useMontage(ownerId, projectId);
  const { order, excludedPaths } = montage;
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [finishedUrl, setFinishedUrl] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const lastUrlRef = useRef("");

  // The parent keys this editor by project ID, so changing projects remounts it.
  // Derive newly received clips in render instead of setState inside effects.
  const availableIds = available.map(clip => clip.sceneNumber);
  const fullOrder = [...order.filter(n => availableIds.includes(n)), ...availableIds.filter(n => !order.includes(n))];
  const excludedScenes = new Set(available.filter(clip => excludedPaths.includes(clip.storagePath)).map(clip => clip.sceneNumber));
  const effectiveOrder = fullOrder.filter(scene => !excludedScenes.has(scene));
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
    };
  }, []);
  useEffect(() => {
    if (previewIndex !== null) {
      previewRef.current?.play().catch(() => setStatus("Use Reproduzir no player para continuar a prévia."));
    }
  }, [previewIndex]);

  const sequence = effectiveOrder.map(number => available.find(clip => clip.sceneNumber === number))
    .filter((clip): clip is StoryTimelineClip => Boolean(clip));
  const currentPreview = previewIndex === null ? null : sequence[previewIndex] || null;

  function resetPreview() {
    setPreviewIndex(null);
    if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
    lastUrlRef.current = "";
    setFinishedUrl(""); setStatus(""); setProgress(0);
  }

  function changeClipInclusion(path: string, include: boolean) {
    const paths = include ? excludedPaths.filter(item => item !== path) : [...excludedPaths, path];
    montage.edit({ order: fullOrder, excludedPaths: paths });
    resetPreview();
  }

  function moveClip(scene: number, direction: -1 | 1) {
    const moved = moveTimelineScene(effectiveOrder, scene, direction);
    let index = 0;
    montage.edit({ order: fullOrder.map(item => excludedScenes.has(item) ? item : moved[index++]), excludedPaths });
    resetPreview();
  }

  async function exportMovie() {
    if (busy || deletingDisabled || !ownerId || !projectId || !sequence.length) return;
    const mimeType = typeof MediaRecorder !== "undefined" &&
      selectMp4RecorderMime(mime => MediaRecorder.isTypeSupported(mime));
    if (!mimeType) {
      setError("Este navegador não oferece exportação MP4 H.264/AAC. Abra o editor no Chrome atualizado para Windows.");
      return;
    }
    const client = getSupabase();
    if (!client) { setError("Supabase indisponível."); return; }
    const storage = temporaryStoryVideoStorage(client.storage.from("mv-story-clips"), ownerId);
    const abort = new AbortController();
    abortRef.current = abort;
    setBusy(true); setError(""); setProgress(0); setStatus("Baixando os vídeos privados para montagem...");
    const urls: string[] = [];
    let recorder: MediaRecorder | null = null;
    let recorderFinished: Promise<Blob> | null = null;
    let video: HTMLVideoElement | null = null;
    // Unlock audio synchronously from the button click, before any network await.
    // Chrome may otherwise suspend the AudioContext and stall a real-time export.
    let audio: AudioContext | null = null;
    let stream: MediaStream | null = null;
    let frameTimer: number | null = null;
    try {
      const audioContext = new AudioContext({ sampleRate: 48000 });
      audio = audioContext;
      await audioContext.resume();
      // Load clips before starting the recorder: never insert network pauses into the movie.
      let bytes = 0;
      const prepared: string[] = [];
      for (let i = 0; i < sequence.length; i++) {
        if (abort.signal.aborted) throw new Error("Montagem cancelada.");
        const clip = sequence[i];
        const data = await storage.read(clip.storagePath);
        if (data.size < 1024 || data.size > 100_000_000)
          throw new Error("Não foi possível baixar o MP4 da cena " + clip.sceneNumber + ".");
        bytes += data.size;
        if (bytes > STORY_EDITOR_MAX_INPUT_BYTES)
          throw new Error("Os vídeos excedem 240 MB. Reduza os arquivos antes de montar no navegador.");
        const url = URL.createObjectURL(data);
        urls.push(url);
        prepared.push(url);
        setProgress(Math.round((i + 1) / sequence.length * 15));
      }

      const canvas = document.createElement("canvas");
      canvas.width = WIDTH; canvas.height = HEIGHT;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx || !canvas.captureStream) throw new Error("Este navegador não suporta a montagem de vídeo.");
      stream = canvas.captureStream(30);
      // Route the original clip audio to the recording, not through speakers.
      const destination = audioContext.createMediaStreamDestination();
      video = document.createElement("video");
      video.playsInline = true;
      video.preload = "auto";
      video.volume = 1;
      const source = audioContext.createMediaElementSource(video);
      source.connect(destination);
      destination.stream.getAudioTracks().forEach(track => stream!.addTrack(track));
      renderVerticalFrame(ctx, video);

      const parts: Blob[] = [];
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000,
        audioBitsPerSecond: 128_000 });
      const activeRecorder = recorder;
      recorderFinished = new Promise<Blob>((resolve, reject) => {
        activeRecorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
        activeRecorder.onerror = () => reject(new Error("O navegador não conseguiu codificar o MP4."));
        activeRecorder.onstop = () => resolve(new Blob(parts, { type: activeRecorder.mimeType || "video/mp4" }));
      });
      activeRecorder.start(1000);
      const drawingVideo = video;
      frameTimer = window.setInterval(() => renderVerticalFrame(ctx, drawingVideo), 33);

      for (let i = 0; i < prepared.length; i++) {
        if (abort.signal.aborted) throw new Error("Montagem cancelada.");
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.src = prepared[i];
        const metadata = waitForVideo(video, "loadedmetadata", abort.signal, 20000);
        video.load();
        await metadata;
        if (!Number.isFinite(video.duration) || video.duration <= 0)
          throw new Error("Duração inválida no vídeo da cena " + sequence[i].sceneNumber + ".");
        renderVerticalFrame(ctx, video);
        setStatus("Montando cena " + sequence[i].sceneNumber + " de " + sceneCount + "...");
        const end = waitForVideo(video, "ended", abort.signal, Math.max(30000, video.duration * 3000));
        await video.play();
        const progressTimer = window.setInterval(() => {
          setProgress(Math.min(99, Math.round(15 + (i + Math.min(1, video!.currentTime / video!.duration)) /
            prepared.length * 84)));
        }, 400);
        try { await end; }
        finally { window.clearInterval(progressTimer); }
      }
      if (frameTimer !== null) { window.clearInterval(frameTimer); frameTimer = null; }
      renderVerticalFrame(ctx, video);
      activeRecorder.stop();
      const movie = await recorderFinished;
      if (abort.signal.aborted) throw new Error("Montagem cancelada.");
      if (movie.size < 20_000 || !movie.type.startsWith("video/mp4"))
        throw new Error("O gravador não retornou um MP4 válido.");
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
      const movieUrl = URL.createObjectURL(movie);
      lastUrlRef.current = movieUrl;
      setFinishedUrl(movieUrl);
      setStatus("Vídeo único pronto: " + sequence.length + " cenas em 720 × 1280.");
      setProgress(100);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível montar o vídeo.");
      setStatus("");
    } finally {
      if (frameTimer !== null) window.clearInterval(frameTimer);
      if (video) { video.pause(); video.removeAttribute("src"); video.load(); }
      if (recorder?.state === "recording") recorder.stop();
      if (recorderFinished) await recorderFinished.catch(() => undefined);
      stream?.getTracks().forEach(track => track.stop());
      if (audio) await audio.close().catch(() => undefined);
      urls.forEach(url => URL.revokeObjectURL(url));
      abortRef.current = null;
      setBusy(false);
    }
  }

  if (montage.status === "loading") return <p role="status">Carregando montagem…</p>;
  if (montage.status === "load-error") return <div role="alert">
    Não foi possível recuperar a montagem. <button type="button" className={button} onClick={montage.retry}>Tentar novamente</button>
  </div>;

  return <section className="rounded-2xl border border-border bg-surface p-4 space-y-3" aria-label="Editor de vídeo das cenas">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Montagem do vídeo</h3>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={busy || !montage.canUndo}
          onClick={() => { montage.undo(); resetPreview(); }}>Desfazer</button>
        <button type="button" className={button} disabled={busy || !montage.canRedo}
          onClick={() => { montage.redo(); resetPreview(); }}>Refazer</button>
        {montage.status === "save-error"
          ? <button type="button" className={button} onClick={montage.retry}>Falha ao salvar · Tentar novamente</button>
          : <span role="status" className="text-xs text-muted">{montage.status === "saving" ? "Salvando…" : "Montagem salva"}</span>}
      </div>
    </div>
    <p className="text-xs text-muted">Organize os vídeos da história. A prévia reproduz as cenas em sequência. O MP4 final é produzido no navegador, com áudio original e formato vertical 9:16.</p>
    <div className="flex gap-2 overflow-x-auto pb-2" aria-label="Linha do tempo das cenas">
      {sequence.map((clip, index) => <div key={clip.sceneNumber}
        className="w-[104px] shrink-0 space-y-1.5 rounded-xl border border-border p-1.5">
        <button type="button" className="relative h-36 w-full overflow-hidden rounded-lg bg-black"
          onClick={() => setPreviewIndex(index)} aria-label={"Visualizar cena " + clip.sceneNumber}>
          {clip.previewUrl && <video src={clip.previewUrl} muted playsInline preload="metadata"
            className="pointer-events-none h-full w-full object-contain"/>}
          <span className="absolute inset-0 grid place-items-center bg-black/25 text-xl text-white">▶</span>
        </button>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold">Cena {clip.sceneNumber}</span>
          <button type="button" className="text-[10px] underline" disabled={busy}
            onClick={() => onOpenScene(clip.sceneNumber)}>Abrir</button>
        </div>
        <button type="button" className={button + " w-full"}
          aria-label={"Remover cena " + clip.sceneNumber + " da montagem"}
          disabled={busy || deletingDisabled}
          onClick={() => changeClipInclusion(clip.storagePath, false)}>Remover</button>
        <div className="flex justify-between gap-1">
          <button type="button" aria-label={"Mover cena " + clip.sceneNumber + " para esquerda"}
            className={button + " !px-2 !py-1"} disabled={busy || index === 0}
            onClick={() => moveClip(clip.sceneNumber, -1)}>←</button>
          <button type="button" aria-label={"Mover cena " + clip.sceneNumber + " para direita"}
            className={button + " !px-2 !py-1"} disabled={busy || index === sequence.length - 1}
            onClick={() => moveClip(clip.sceneNumber, 1)}>→</button>
        </div>
      </div>)}
      {Array.from({length: sceneCount}, (_, i) => i + 1)
        .filter(n => !available.some(clip => clip.sceneNumber === n))
        .map(n => <button key={n} type="button"
          className="flex h-[205px] w-[104px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-xs text-muted"
          onClick={() => onOpenScene(n)}>Cena {n}<span>+ Adicionar vídeo</span></button>)}
    </div>
    {available.filter(clip => excludedPaths.includes(clip.storagePath)).map(clip =>
      <button key={clip.storagePath} type="button" className={button} disabled={busy}
        onClick={() => changeClipInclusion(clip.storagePath, true)}>Reinserir cena {clip.sceneNumber}</button>)}
    {currentPreview && <div className="space-y-2 rounded-xl border border-border p-2">
      <p className="text-xs font-semibold">Prévia · Cena {currentPreview.sceneNumber}</p>
      <video key={currentPreview.sceneNumber} ref={previewRef} src={currentPreview.previewUrl}
        controls playsInline preload="auto" className="mx-auto max-h-[340px] w-full rounded-lg bg-black"
        onEnded={() => setPreviewIndex(i => i !== null && i + 1 < sequence.length ? i + 1 : null)}/>
      <div className="flex justify-between gap-2">
        <button className={button} type="button" onClick={() => setPreviewIndex(null)}>Fechar prévia</button>
        <button className={button} type="button" onClick={() => setPreviewIndex(0)}>Reproduzir do início</button>
      </div>
    </div>}
    <div className="flex flex-wrap gap-2 items-center">
      <button type="button" className={button + " !bg-primary !text-primary-foreground !border-primary"}
        disabled={busy || deletingDisabled || !sequence.length} onClick={() => void exportMovie()}>
        {busy ? "Montando..." : "Unir cenas e exportar MP4"}
      </button>
      {busy && <button type="button" className={button} onClick={() => abortRef.current?.abort()}>Cancelar</button>}
      {!sequence.length && <span className="text-xs text-muted">Adicione um vídeo à montagem para exportar.</span>}
      {finishedUrl && !busy && <a href={finishedUrl} download={"historia-" + projectId.slice(0,8) + ".mp4"}
        className={button + " !bg-primary !text-primary-foreground !border-primary"}>Baixar vídeo completo</a>}
    </div>
    {busy && <div className="space-y-1" role="status">
      <div className="h-2 overflow-hidden rounded-full bg-surface-secondary">
        <div className="h-full bg-primary transition-all" style={{ width: progress + "%" }}/>
      </div>
      <p className="text-xs text-muted">{progress}% · {status}</p>
    </div>}
    {finishedUrl && !busy && <video src={finishedUrl} controls playsInline
      className="mx-auto max-h-[390px] w-full rounded-lg bg-black" aria-label="Vídeo final montado"/>}
    {!busy && status && <p className="text-xs text-muted" role="status">{status}</p>}
    {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
    <p className="text-[11px] text-muted">Mantenha esta aba aberta e visível durante a exportação. A exportação não altera os arquivos originais no Supabase. A montagem leva pelo menos o tempo de reprodução das cenas.</p>
  </section>;
}
