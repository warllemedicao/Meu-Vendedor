"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Film, FolderOpen, Maximize2, Minimize2, Pause, Play, Redo2, Scissors, Trash2, Undo2, Upload, Volume2 } from "lucide-react";
import { callEditor, exportStoryClip, uploadAsset, type Asset, type RenderJob } from "@/lib/stories/video_editor/drive-library";
import { useMontage } from "@/lib/stories/video_editor/use-montage";
import {
  clamp, cursorAfterClipEdit, detachAudio, emptyTimeline, endAt, length, makeClip, minClip, previewTime, renderableVideo, snap,
  placeVideoTransition, reflowVideo, sortLane, splitClip, type TimelineClip, type Transition, type Lane,
} from "@/lib/stories/video_editor/timeline";

type Scene = { sceneNumber: number; storagePath: string };
type Metadata = { duration: number; thumb?: string; peaks: number[] };
type Source = { url: string; metadata: Metadata };
type Drag = { clip: TimelineClip; mode: "move" | "in" | "out"; x: number };
const button = "inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium disabled:opacity-40";
const icon = 15;
const transitionNames: Record<Transition, string> = { cut: "Corte seco", dissolve: "Dissolução", fade: "Fade", slide: "Deslize" };
const activeJob = (job: RenderJob | null) => job?.status === "queued" || job?.status === "rendering" || job?.status === "uploading";

function syncPlayer(media: HTMLMediaElement, clip: TimelineClip, time: number, playing: boolean) {
  media.volume = Math.min(1, clip.volume);
  if (!playing && !media.paused) media.pause();
  if (!media.readyState) return;

  const lastTime = Number.isFinite(media.duration) ? Math.max(0, media.duration - 1 / 30) : Infinity;
  const target = clamp(clip.start + time - clip.position, 0, lastTime);
  const tolerance = playing ? .45 : 1 / 30;
  // Do not restart a seek while the decoder is still resolving the previous one.
  if (media.seeking) return;
  if (Math.abs(media.currentTime - target) > tolerance) {
    media.currentTime = target;
    return;
  }
  if (playing && media.paused && media.readyState >= 2) void media.play().catch(() => undefined);
}

async function describeMedia(blob: Blob, url: string, mime: string): Promise<Metadata> {
  const media = document.createElement(mime.startsWith("audio/") ? "audio" : "video");
  media.preload = "auto";
  media.muted = true;
  let canvas: HTMLCanvasElement | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("O navegador não conseguiu abrir a mídia.")), 15_000);
      media.onloadeddata = () => { window.clearTimeout(timeout); resolve(); };
      media.onerror = () => { window.clearTimeout(timeout); reject(new Error("Formato de vídeo incompatível com a prévia.")); };
      media.src = url;
    });
    const duration = media.duration;
    if (!Number.isFinite(duration) || duration < minClip) throw new Error("A duração da mídia não pôde ser lida.");
    if (media instanceof HTMLVideoElement && media.videoWidth) {
      canvas = document.createElement("canvas");
      canvas.width = 96;
      canvas.height = Math.round(96 * media.videoHeight / media.videoWidth);
      canvas.getContext("2d")?.drawImage(media, 0, 0, canvas.width, canvas.height);
    }
    // Audio analysis is limited to moderate files to avoid decoding large videos into RAM.
    const peaks: number[] = [];
    if (mime.startsWith("audio/") && blob.size <= 40_000_000 && duration <= 180) {
      const context = new AudioContext();
      try {
        const decoded = await context.decodeAudioData(await blob.arrayBuffer());
        const samples = decoded.getChannelData(0);
        const bins = 80;
        for (let index = 0; index < bins; index++) {
          let peak = 0;
          const start = Math.floor(index * samples.length / bins);
          const end = Math.floor((index + 1) * samples.length / bins);
          for (let sample = start; sample < end; sample += 16) peak = Math.max(peak, Math.abs(samples[sample]));
          peaks.push(peak);
        }
      } catch { /* Some video containers cannot be decoded by Web Audio. */ }
      finally { void context.close(); }
    }
    return { duration, thumb: canvas?.toDataURL("image/jpeg", .65), peaks };
  } finally {
    media.removeAttribute("src");
    media.load();
  }
}

function formatTime(seconds: number) {
  return seconds.toFixed(1).replace(".", ",") + " s";
}

export function StoryTimelineEditor({ ownerId, projectId, scenes, imported, onImported, autoSceneCount }: {
  ownerId: string; projectId: string; scenes: Scene[]; imported?: { id: string; stamp: number };
  onImported: (stamp: number) => void; autoSceneCount?: number;
}) {
  const montage = useMontage(ownerId, projectId);
  const timeline = montage.timeline ?? emptyTimeline;
  const [items, setItems] = useState<Asset[]>([]);
  const [sources, setSources] = useState<Record<string, Source>>({});
  const [assetMetadata,setAssetMetadata]=useState<Record<string,Metadata>>({});
  const loadedSources=useRef(new Map<string,Source>());
  const cache = useRef(new Map<string, Promise<Source>>());
  const urls = useRef(new Set<string>());
  const life = useRef<AbortController | null>(null);
  const [library, setLibrary] = useState(false);
  const [importingScene, setImportingScene] = useState<number | null>(null);
  const sceneImportLock = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState("");
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [zoom, setZoom] = useState(42);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [job, setJob] = useState<RenderJob | null>(null);
  const [resolution, setResolution] = useState(autoSceneCount ? 1080 : 720);
  const [dragged, setDragged] = useState<TimelineClip | null>(null);
  const drag = useRef<Drag | null>(null);
  const latest = useRef(timeline);
  const edit = useRef(montage.editTimeline);
  const input = useRef<HTMLInputElement>(null);
  const players = useRef(new Map<string, HTMLMediaElement>());
  const handled = useRef(0);
  const retryIds = useRef(new Map<string, string>());
  const [starting, setStarting] = useState(false);
  const playbackTime = useRef(0);

  useEffect(() => { latest.current = timeline; edit.current = montage.editTimeline; }, [timeline, montage.editTimeline]);

  const reload = useCallback(async () => {
    const result = await callEditor<{ items: Asset[] }>("editor_list", projectId);
    setItems(result.items);
    return result.items;
  }, [projectId]);

  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    const active = urls.current;
    const pending = cache.current;
    const animation = players.current;
    void Promise.resolve().then(reload).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => {
      controller.abort();
      for (const url of active) URL.revokeObjectURL(url);
      active.clear();
      pending.clear();
      loadedSources.current.clear();
      animation.clear();
    };
  }, [reload]);

  const ensure = useCallback((asset: Asset, existing?: Blob) => {
    const current = cache.current.get(asset.id);
    if (current) return current;
    const signal = life.current?.signal;
    const work = (async () => {
      const blob = existing ?? await callEditor<Blob>("editor_media", projectId, { assetId: asset.id }, signal);
      signal?.throwIfAborted();
      const url = URL.createObjectURL(new Blob([blob], { type: asset.mime }));
      urls.current.add(url);
      try {
        const metadata = await describeMedia(blob, url, asset.mime);
        signal?.throwIfAborted();
        const source = { url, metadata };
        loadedSources.current.set(asset.id,source);
        setAssetMetadata(previous=>({...previous,[asset.id]:metadata}));
        setSources(previous => ({ ...previous, [asset.id]: source }));
        return source;
      } catch (cause) {
        URL.revokeObjectURL(url);
        urls.current.delete(url);
        throw cause;
      }
    })();
    cache.current.set(asset.id, work);
    void work.catch(() => { if (cache.current.get(asset.id) === work) cache.current.delete(asset.id); });
    return work;
  }, [projectId]);

  // Hydrate only the current and upcoming clips. Keep metadata/thumbnails but release
  // the full-resolution Blob URLs when the playhead has moved past them.
  const previewIdsKey=JSON.stringify([...new Set([
    ...timeline.clips.filter(clip=>cursor>=clip.position&&cursor<endAt(clip)).map(clip=>clip.assetId),
    ...timeline.clips.filter(clip=>clip.position>cursor).sort((a,b)=>a.position-b.position).slice(0,2).map(clip=>clip.assetId),
    ...timeline.clips.filter(clip=>endAt(clip)<=cursor).sort((a,b)=>endAt(b)-endAt(a)).slice(0,1).map(clip=>clip.assetId),
  ])]);
  useEffect(() => {
    const required=new Set<string>(JSON.parse(previewIdsKey));
    let cancelled=false;
    async function hydrate() {
      for(const asset of items){
        if(cancelled) return;
        if(required.has(asset.id)){
          try{await ensure(asset);}
          catch(cause){if(!cancelled)setError((cause as Error).message);}
        }
      }
      if(cancelled)return;
      const removed:string[]=[];
      for(const [id,source] of loadedSources.current){
        if(required.has(id))continue;
        URL.revokeObjectURL(source.url);urls.current.delete(source.url);cache.current.delete(id);loadedSources.current.delete(id);removed.push(id);
      }
      if(removed.length)setSources(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>!removed.includes(id))));
    }
    void hydrate();
    return ()=>{cancelled=true;};
  },[items,previewIdsKey,ensure]);

  const addAsset = useCallback(async (asset: Asset, blob?: Blob, focus = false) => {
    const { metadata } = await ensure(asset, blob);
    const current = latest.current;
    const lane = asset.mime.startsWith("audio/") ? "audio" : "video";
    function selectClip(clip: TimelineClip) {
      setSelected(clip.id);
      if (focus) {
        setPlaying(false);
        setCursor(clip.position);
      }
    }
    const existing = focus ? sortLane(current.clips, lane).find(clip => clip.assetId === asset.id) : undefined;
    if (existing) {
      selectClip(existing);
      return;
    }
    const position = Math.max(0, ...sortLane(current.clips, lane).map(endAt));
    const clip = makeClip(asset.id, lane, Math.min(metadata.duration, 1800 - position), position);
    if (current.clips.length >= 120 || length(clip) < minClip) throw new Error("A linha do tempo atingiu o limite deste projeto.");
    const next = { ...current, clips: [...current.clips, clip] };
    latest.current = next;
    edit.current(next);
    selectClip(clip);
  }, [ensure]);

  useEffect(() => {
    if (!imported || montage.status === "loading" || montage.status === "load-error" || handled.current === imported.stamp) return;
    handled.current = imported.stamp;
    const signal = life.current?.signal;
    void reload().then(async list => {
      if (signal?.aborted) return;
      const item = list.find(asset => asset.id === imported.id);
      if (!item) throw new Error("O vídeo da cena ainda não apareceu na biblioteca. Tente adicionar pela lista de cenas gravadas.");
      await addAsset(item, undefined, true);
      setError("");
      setMessage(item.name + " na linha do tempo.");
    }).catch(cause => {
      if (!signal?.aborted) setError(cause.message);
    }).finally(() => {
      if (!signal?.aborted) onImported(imported.stamp);
    });
  }, [imported, montage.status, reload, addAsset, onImported]);

  useEffect(() => {
    let open = true;
    let pending = false;
    async function inspect() {
      if (pending) return;
      pending = true;
      try {
        const result = await callEditor<{ job: RenderJob | null }>("editor_job", projectId);
        if (open) setJob(result.job);
      } catch { /* A later poll will recover temporary failures. */ }
      finally { pending = false; }
    }
    void inspect();
    const timer = window.setInterval(() => void inspect(), 2500);
    return () => { open = false; window.clearInterval(timer); };
  }, [projectId]);

  const duration = Math.max(0, ...timeline.clips.map(endAt));
  useEffect(() => { if (!playing) playbackTime.current = cursor; }, [cursor, playing]);
  const videoClips = sortLane(timeline.clips, "video");
  const width = Math.max(640, (duration + 4) * zoom);
  const tick = zoom >= 42 ? 1 : zoom >= 22 ? 2 : 5;
  const ticks = Array.from({ length: Math.ceil(width / zoom / tick) }, (_, index) => index * tick);
  const selection = timeline.clips.find(clip => clip.id === selected);
  const videoTime = previewTime(cursor, duration);
  const activeVideos = videoClips.filter(clip => videoTime >= clip.position && videoTime < endAt(clip));
  const activeAudio = sortLane(timeline.clips, "audio").filter(clip => cursor >= clip.position && cursor < endAt(clip));

  // Keep upcoming media mounted and seek it to its trimmed start before the cut.
  const warmVideos = videoClips.filter(clip => activeVideos.includes(clip) || (clip.position > videoTime && clip.position <= videoTime + 2));
  const warmAudio = sortLane(timeline.clips, "audio").filter(clip => activeAudio.includes(clip) || (clip.position > cursor && clip.position <= cursor + 2));

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now();
    let lastPaint = 0;
    // Reconcile buffering on the first playback frame, including after pause.
    let wasBuffering: boolean | undefined;
    let frame = 0;
    function advance(now: number) {
      const elapsed = Math.min(.1, (now - previous) / 1000);
      previous = now;
      const position = playbackTime.current;
      const current = latest.current.clips.filter(clip => position >= clip.position && position < endAt(clip));
      const ids = new Set(current.map(clip => clip.id));
      for (const [id, media] of players.current) if (!ids.has(id) && !media.paused) media.pause();
      const waiting = current.some(clip => {
        const media = players.current.get(clip.id);
        return !media || media.seeking || media.readyState < 2 || (media.readyState < 3 && !media.ended);
      });
      if (waiting !== wasBuffering) { wasBuffering = waiting; setBuffering(waiting); }
      if (waiting) {
        setCursor(position);
        for (const clip of current) players.current.get(clip.id)?.pause();
        frame = requestAnimationFrame(advance);
        return;
      }
      for (const clip of current) {
        const media = players.current.get(clip.id);
        if (media) syncPlayer(media, clip, position, true);
      }
      const nextStart = Math.min(Infinity, ...latest.current.clips.filter(clip => clip.position > position).map(clip => clip.position));
      const time = Math.min(duration, position + elapsed, nextStart);
      playbackTime.current = time;
      // Keep the decoder running at native speed without rebuilding the entire timeline at 60+ Hz.
      if (now - lastPaint >= 1000 / 30 || time >= duration || time === nextStart || current.some(clip => endAt(clip) <= time)) {
        lastPaint = now;
        setCursor(time);
      }
      if (time >= duration) setPlaying(false);
      else frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  useEffect(() => {
    for (const clip of [...warmVideos, ...warmAudio]) {
      const media = players.current.get(clip.id);
      if (!media) continue;
      const active = clip.lane === "video" ? activeVideos.includes(clip) : activeAudio.includes(clip);
      // The animation clock owns active playback; the effect only positions paused/preloaded media.
      if (active && playing) continue;
      syncPlayer(media, clip, active ? (clip.lane === "video" ? videoTime : cursor) : clip.position, false);
    }
  }, [cursor, videoTime, playing, warmVideos, warmAudio, activeVideos, activeAudio]);

  function commit(clips: TimelineClip[]) {
    setPlaying(false);
    montage.editTimeline({ version: 2, clips });
  }

  function update(part: Partial<TimelineClip>, base = selection) {
    if (!base) return;
    commit(timeline.clips.map(clip => clip.id === base.id ? { ...clip, ...part } : clip));
  }

  function placedTransition(transition: Transition, seconds: number) {
    if (!selection) return;
    if (transition === "cut") {
      if (videoClips[0]?.id === selection.id) update({ transition, transitionDuration: 0 });
      else commit(placeVideoTransition(timeline.clips, selection.id, transition, 0));
      return;
    }
    const previous = videoClips[videoClips.findIndex(clip => clip.id === selection.id) - 1];
    if (!previous) { setError("Posicione outra cena antes desta para aplicar uma transição."); return; }
    const limit = Math.min(10, length(previous) - minClip, length(selection) - minClip);
    if (limit < minClip) { setError("Os clipes são curtos demais para esta transição."); return; }
    const overlap = snap(clamp(seconds, minClip, limit));
    setError("");
    commit(placeVideoTransition(timeline.clips, selection.id, transition, overlap));
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip, mode: Drag["mode"]) {
    if (event.button !== 0) return;
    event.stopPropagation();
    setSelected(clip.id);
    setPlaying(false);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { clip, mode, x: event.clientX };
  }

  function dragValue(x: number) {
    if (!drag.current) return null;
    const { clip, mode, x: offset } = drag.current;
    const delta = snap((x - offset) / zoom);
    if (!delta) return clip;
    const sourceDuration = assetMetadata[clip.assetId]?.duration ?? clip.end;
    if (mode === "move") return { ...clip, position: snap(clamp(clip.position + delta, 0, 1800 - length(clip))) };
    if (mode === "out") return { ...clip, end: clamp(snap(clip.end + delta), clip.start + minClip, Math.min(sourceDuration, clip.start + 1800 - clip.position)) };
    const start = clamp(snap(clip.start + delta), Math.max(0, clip.start - clip.position), clip.end - minClip);
    return { ...clip, start, position: Math.max(0, snap(clip.position + start - clip.start)) };
  }

  function finishDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const moved = dragValue(event.clientX);
    const old = drag.current?.clip;
    drag.current = null;
    setDragged(null);
    if (moved && old && moved !== old) {
      const updated = timeline.clips.map(clip => clip.id === moved.id ? moved : clip);
      const ordered = sortLane(updated, "video");
      const refreshed = updated.map(clip => {
        if (clip.lane !== "video" || clip.transition === "cut") return clip;
        const previous = ordered[ordered.findIndex(item => item.id === clip.id) - 1];
        const overlap = previous ? snap(endAt(previous) - clip.position) : 0;
        return overlap >= minClip && overlap < Math.min(length(clip), length(previous))
          ? { ...clip, transitionDuration: overlap }
          : { ...clip, transition: "cut" as const, transitionDuration: 0 };
      });
      if (moved.lane === "video") setCursor(cursorAfterClipEdit(old, moved, videoTime));
      commit(refreshed);
    }
  }

  async function sendFiles(files: File[]) {
    if (!files.length || uploading || sceneImportLock.current) return;
    setUploading(true); setError(""); setLibrary(true);
    try {
      for (const file of files) {
        const key = [file.name, file.size, file.lastModified].join("/");
        const id = retryIds.current.get(key) ?? crypto.randomUUID();
        retryIds.current.set(key, id);
        setMessage("Enviando " + file.name + "…");
        const { id: assetId } = await uploadAsset(projectId, file, file.name, id, undefined,
          value => setMessage("Enviando " + file.name + " · " + Math.round(value * 100) + "%"), life.current?.signal);
        const asset = (await reload()).find(item => item.id === assetId);
        if (!asset) throw new Error("O arquivo foi enviado, mas a biblioteca ainda não o encontrou.");
        retryIds.current.delete(key);
        await addAsset(asset, file);
      }
      setMessage("Vídeos salvos no Drive e inseridos na linha do tempo.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setUploading(false); }
  }

  async function addRecordedScene(scene: Scene) {
    if (sceneImportLock.current || uploading) return;
    sceneImportLock.current = true;
    setImportingScene(scene.sceneNumber);
    setError("");
    setMessage("");
    try {
      const existing = items.find(item => item.source_path === scene.storagePath);
      const id = existing?.id ?? await exportStoryClip(projectId, ownerId, scene.storagePath, scene.sceneNumber);
      const asset = existing ?? (await reload()).find(item => item.id === id);
      if (!asset) throw new Error("O vídeo da cena ainda não apareceu na biblioteca. Tente novamente.");
      if (!latest.current.clips.some(clip => clip.lane === "video" && clip.assetId === id)) {
        await addAsset(asset);
      }
      setMessage("Cena " + scene.sceneNumber + " adicionada à linha do tempo.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível adicionar a cena.");
    } finally {
      sceneImportLock.current = false;
      setImportingScene(null);
    }
  }

  async function importLegacy() {
    if (sceneImportLock.current || uploading) return;
    setUploading(true); setError("");
    try {
      const ordered = [...scenes].sort((a, b) => {
        const rank = (n: number) => montage.order.includes(n) ? montage.order.indexOf(n) : 1000 + n;
        return rank(a.sceneNumber) - rank(b.sceneNumber);
      });
      const clips: TimelineClip[] = [];
      let position = 0;
      for (const scene of ordered.filter(item => !montage.excludedPaths.includes(item.storagePath))) {
        setMessage("Importando cena " + scene.sceneNumber + "…");
        const id = await exportStoryClip(projectId, ownerId, scene.storagePath, scene.sceneNumber);
        const asset = (await reload()).find(item => item.id === id);
        if (!asset) throw new Error("Cena indisponível na biblioteca.");
        const { metadata } = await ensure(asset);
        const clip = makeClip(id, "video", metadata.duration, position);
        const trim = montage.trims[scene.storagePath];
        if (trim) { clip.start = trim.start; clip.end = Math.min(trim.end, metadata.duration); }
        clips.push(clip);
        position = endAt(clip);
      }
      commit(clips);
      setMessage("Montagem anterior copiada para a linha do tempo.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setUploading(false); }
  }

  async function renderAutomatic() {
    if (starting || activeJob(job) || !autoSceneCount || scenes.length !== autoSceneCount) return;
    setStarting(true); setPlaying(false); setError("");
    try {
      const result = await callEditor<{ job: RenderJob }>("editor_auto_render", projectId, {
        resolution, jobId: crypto.randomUUID(),
      });
      setJob(result.job);
    } catch (cause) { setError((cause as Error).message); }
    finally { setStarting(false); }
  }

  async function render() {
    if (starting || activeJob(job)) return;
    if (!videoClips.length) { setError("Adicione um vídeo à linha do tempo."); return; }
    if (!renderableVideo(timeline.clips)) {
      setError("Ajuste as sobreposições para que cada cena termine depois da anterior.");
      return;
    }
    setStarting(true); setPlaying(false); setError("");
    try {
      const result = await callEditor<{ job: RenderJob }>("editor_render", projectId, {
        clips: timeline.clips, resolution, jobId: crypto.randomUUID(),
      });
      setJob(result.job);
    } catch (cause) { setError((cause as Error).message); }
    finally { setStarting(false); }
  }

  function clipButtons(lane: Lane) {
    const ordered = sortLane(timeline.clips, lane);
    return ordered.map((saved, index) => {
      const clip = dragged?.id === saved.id ? dragged : saved;
      const asset = items.find(item => item.id === clip.assetId);
      const metadata = assetMetadata[clip.assetId];
      const prior = ordered[index - 1];
      const overlap = lane === "video" && prior ? Math.max(0, Math.min(length(clip), endAt(prior) - clip.position)) : 0;
      const peaks = metadata?.peaks.slice(Math.floor(clip.start / metadata.duration * metadata.peaks.length),
        Math.ceil(clip.end / metadata.duration * metadata.peaks.length)) ?? [];
      const handlers = {
        onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => { if (drag.current) setDragged(dragValue(event.clientX)); },
        onPointerUp: finishDrag,
        onPointerCancel: () => { drag.current = null; setDragged(null); },
      };
      return <div key={clip.id} className={"absolute inset-y-1 rounded-md border overflow-hidden " +
        (selected === clip.id ? "border-primary ring-1 ring-primary " : "border-border ") +
        (lane === "video" ? "bg-sky-950 text-white" : "bg-emerald-950 text-white")}
        style={{ left: clip.position * zoom, width: Math.max(12, length(clip) * zoom), zIndex: selected === clip.id ? 4 : index > 0 ? 2 : 1 }}>
        <button type="button" className="absolute inset-0 flex touch-none items-center gap-1 overflow-hidden px-3 text-left text-[11px]"
          aria-label={(asset?.name ?? "Mídia") + " · " + formatTime(clip.position)}
          onClick={() => setSelected(clip.id)} onPointerDown={event => startDrag(event, clip, "move")} {...handlers}>
          {lane === "video" && metadata?.thumb && <img src={metadata.thumb} alt="" className="h-full max-w-16 object-cover opacity-70" />}
          <span className="truncate">{asset?.name ?? "Mídia"}</span>
        </button>
        {lane === "audio" && peaks.length ? <div className="pointer-events-none absolute inset-x-2 bottom-1 flex h-6 items-end gap-px opacity-65" aria-hidden="true">
          {peaks.map((peak, i) => <span key={i} className="flex-1 bg-emerald-300" style={{ height: Math.max(7, peak * 100) + "%" }} />)}
        </div> : null}
        {overlap > 0 && <div title={"Sobreposição: " + formatTime(overlap)} className="pointer-events-none absolute inset-y-0 left-0 bg-violet-400/45"
          style={{ width: overlap * zoom }} />}
        <button type="button" aria-label="Arrastar início do clipe" className="absolute inset-y-0 left-0 w-2 cursor-ew-resize touch-none bg-white/35"
          onPointerDown={event => startDrag(event, clip, "in")} {...handlers} />
        <button type="button" aria-label="Arrastar final do clipe" className="absolute inset-y-0 right-0 w-2 cursor-ew-resize touch-none bg-white/35"
          onPointerDown={event => startDrag(event, clip, "out")} {...handlers} />
      </div>;
    });
  }

  if (montage.status === "loading") return <p role="status" className="p-3 text-sm">Carregando montagem…</p>;
  if (montage.status === "load-error") return <button type="button" className={button} onClick={montage.retry}>Tentar carregar montagem novamente</button>;

  return <div className={(expanded ? "fixed inset-3 z-50 overflow-auto bg-surface shadow-2xl " : "") + "space-y-3 rounded-xl border border-border p-3"}
    onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      if (event.dataTransfer.files.length) void sendFiles(Array.from(event.dataTransfer.files));
    }}>
    <div className="flex items-center justify-between gap-2">
      <div><h2 className="text-base font-semibold">Montagem de histórias</h2><p className="text-xs text-muted">{videoClips.length} clipes · {formatTime(duration)}</p></div>
      <span className="text-xs rounded-full bg-surface-secondary px-2 py-1">Prévia sob demanda</span>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept="video/*,audio/*,.mkv,.avi,.m4v" multiple hidden
        onChange={event => { void sendFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      <button type="button" className={button} disabled={uploading || importingScene !== null} onClick={() => input.current?.click()}><Upload size={icon}/>Upload de vídeo</button>
      <button type="button" className={button} aria-expanded={library} onClick={() => setLibrary(!library)}><FolderOpen size={icon}/>Biblioteca</button>
      <button type="button" className={button} onClick={() => setExpanded(!expanded)}>
        {expanded ? <Minimize2 size={icon}/> : <Maximize2 size={icon}/>} {expanded ? "Reduzir" : "Expandir"}
      </button>
      <span role="status" className="text-xs text-muted">{montage.status === "saving" ? "Salvando edição…" : montage.status === "saved" ? "Edição salva" : "Falha ao salvar"}</span>
      {montage.status === "save-error" && <button type="button" className={button} onClick={montage.retry}>Tentar salvar novamente</button>}
      {!timeline.clips.length && scenes.length > 0 && <button type="button" disabled={uploading || importingScene !== null} className={button}
        onClick={() => void importLegacy()}><Film size={icon}/>Importar montagem anterior</button>}
    </div>
    {!!autoSceneCount && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-secondary/40 p-3">
      <div className="flex-1">
        <p className="text-sm font-semibold">Montagem automática</p>
        <p className="text-xs text-muted">{scenes.length} de {autoSceneCount} cenas gravadas · transições quando o áudio permitir · volume equilibrado</p>
      </div>
      <button type="button" className={button + " bg-primary text-primary-foreground"}
        disabled={starting || !!activeJob(job) || scenes.length !== autoSceneCount}
        onClick={() => void renderAutomatic()}>Gerar vídeo final</button>
    </div>}
    {scenes.length > 0 && <details className="rounded-lg border border-border p-2">
      <summary className="cursor-pointer text-xs font-semibold">Cenas gravadas ({scenes.length})</summary>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {[...scenes].sort((a, b) => a.sceneNumber - b.sceneNumber).map(scene => {
          const asset = items.find(item => item.source_path === scene.storagePath);
          const onTimeline = !!asset && timeline.clips.some(clip => clip.lane === "video" && clip.assetId === asset.id);
          return <li key={scene.storagePath} className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-xs">
            <span>Cena {scene.sceneNumber}</span>
            <button className={button} type="button" disabled={onTimeline || uploading || importingScene !== null}
              aria-label={onTimeline ? "Cena " + scene.sceneNumber + " na linha do tempo" : "Adicionar cena " + scene.sceneNumber}
              onClick={() => void addRecordedScene(scene)}>
              {onTimeline ? "Na linha do tempo" : importingScene === scene.sceneNumber ? "Adicionando…" : "Adicionar"}
            </button>
          </li>;
        })}
      </ul>
    </details>}
    {library && <div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-border p-2">
      {!items.length && <p className="text-xs text-muted">Envie ou arraste arquivos para adicionar à biblioteca.</p>}
      {items.map(asset => <div key={asset.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-xs">
        <span className="truncate">{asset.name}</span>
        <button className={button} type="button" disabled={importingScene !== null || uploading} onClick={() => void addAsset(asset).catch(cause => setError(cause.message))}>Adicionar à linha do tempo</button>
      </div>)}
    </div>}
    <div className="relative mx-auto aspect-[9/16] h-64 max-w-full overflow-hidden rounded-lg bg-black" aria-label="Prévia da montagem">
      {warmVideos.map(clip => {
        const index = activeVideos.indexOf(clip);
        const active = index >= 0;
        const source = sources[clip.assetId];
        if (!source) return null;
        const delta = videoTime - clip.position;
        const mix = clip.transition !== "cut" && clip.transitionDuration > 0 ? clamp(delta / clip.transitionDuration, 0, 1) : 1;
        const slide = clip.transition === "slide" ? (1 - mix) * 100 : 0;
        const fade = clip.transition === "fade" ? Math.abs(2 * mix - 1) : 1;
        return <div key={clip.id} className="absolute inset-0 overflow-hidden bg-black"
          style={{ visibility: active ? "visible" : "hidden", opacity: index > 0 && clip.transition === "dissolve" ? mix : 1, transform: "translateX(" + slide + "%)" }}>
          <video ref={node => { if (node) players.current.set(clip.id, node); else players.current.delete(clip.id); }}
            src={source.url} playsInline preload="auto" className="h-full w-full"
            onLoadedMetadata={event => syncPlayer(event.currentTarget, clip, active ? videoTime : clip.position, false)}
            onSeeked={event => { if (!playing || !active) syncPlayer(event.currentTarget, clip, active ? videoTime : clip.position, false); }}
            style={{ objectFit: clip.fit, transform: "translate(" + clip.x * 100 + "%," + clip.y * 100 + "%) scale(" + clip.scale + ")", filter: "brightness(" + fade + ")" }} />
        </div>;
      })}
      {warmAudio.map(clip => sources[clip.assetId] && <audio key={clip.id} src={sources[clip.assetId].url}
        ref={node => { if (node) players.current.set(clip.id, node); else players.current.delete(clip.id); }} preload="auto"
        onLoadedMetadata={event => syncPlayer(event.currentTarget, clip, activeAudio.includes(clip) ? cursor : clip.position, false)}
        onSeeked={event => { if (!playing || !activeAudio.includes(clip)) syncPlayer(event.currentTarget, clip, activeAudio.includes(clip) ? cursor : clip.position, false); }} />)}
      {buffering && playing && <div role="status" className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/70 px-2 py-1 text-xs text-white">Carregando prévia…</div>}
      {(!activeVideos.length || activeVideos.every(clip => !sources[clip.assetId])) &&
        <div className="grid h-full place-items-center p-4 text-center text-xs text-white/80">
          {activeVideos.length ? "Carregando prévia…" : videoClips.length ? "Sem vídeo neste ponto da linha do tempo" : "Adicione um vídeo para ver a prévia"}
        </div>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={button} disabled={!duration} onClick={() => {
          if (cursor >= duration) setCursor(0);
          setPlaying(!playing || cursor >= duration);
          if (!playing && cursor < duration) for (const clip of [...activeVideos, ...activeAudio]) {
            const player = players.current.get(clip.id);
            if (player) syncPlayer(player, clip, cursor, true);
          }
        }}>{playing && cursor < duration ? <Pause size={icon}/> : <Play size={icon}/>} {playing && cursor < duration ? "Pausar" : "Reproduzir"}</button>
        <button type="button" className={button} disabled={!montage.canUndo} onClick={() => { setPlaying(false); montage.undo(); }}><Undo2 size={icon}/>Desfazer</button>
        <button type="button" className={button} disabled={!montage.canRedo} onClick={() => { setPlaying(false); montage.redo(); }}><Redo2 size={icon}/>Refazer</button>
        <button type="button" className={button} disabled={!selection || cursor <= selection.position || cursor >= endAt(selection)}
          onClick={() => {
            if (!selection || timeline.clips.length >= 120) return;
            const split = splitClip(selection, cursor);
            if (split) { commit(timeline.clips.flatMap(clip => clip.id === selection.id ? split : [clip])); setSelected(split[1].id); }
          }}><Scissors size={icon}/>Dividir</button>
        <button type="button" className={button} disabled={selection?.lane !== "video" || !selection.volume}
          onClick={() => {
            if (!selection || timeline.clips.length >= 120) return;
            const split = detachAudio(selection);
            commit(timeline.clips.flatMap(clip => clip.id === selected ? split : [clip]));
            setSelected(split[1].id);
          }}><Volume2 size={icon}/>Extrair áudio</button>
        <button type="button" className={button} disabled={!selection} onClick={() => commit(timeline.clips.filter(clip => clip.id !== selected))}>
          <Trash2 size={icon}/>Remover clipe
        </button>
      </div>
      <label className="inline-flex items-center gap-2 text-xs">Zoom <input type="range" min={14} max={105} value={zoom} onChange={event => setZoom(event.currentTarget.valueAsNumber)}/></label>
    </div>
    <label className="flex items-center gap-2 text-xs">Cursor
      <input aria-label="Cursor da linha do tempo" className="flex-1" type="range" min={0} max={duration || 1} step={1 / 30}
        value={Math.min(cursor, duration)} onChange={event => { setPlaying(false); setCursor(event.currentTarget.valueAsNumber); }} />
      {formatTime(cursor)} / {formatTime(duration)}
    </label>
    <div className="overflow-x-auto rounded-lg border border-border">
      <div className="relative pl-16" style={{ width: width + 64 }}>
        <div className="relative h-8 cursor-crosshair bg-surface-secondary text-[10px]"
          onPointerDown={event => {
            setPlaying(false);
            setCursor(clamp((event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom, 0, duration));
          }}>
          {ticks.map(second => <span key={second} className="pointer-events-none absolute inset-y-0 border-l border-border pl-1" style={{ left: second * zoom }}>{second}s</span>)}
        </div>
        <div className="relative h-14 border-t border-border bg-surface-secondary/45" aria-label="Faixa de vídeo">
          <span className="absolute -left-14 top-4 text-xs">Vídeo</span>{clipButtons("video")}
        </div>
        <div className="relative h-12 border-t border-border bg-surface-secondary/45" aria-label="Faixa de áudio">
          <span className="absolute -left-14 top-4 text-xs">Áudio</span>{clipButtons("audio")}
        </div>
        <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-red-500" style={{ left: 64 + Math.min(cursor, duration) * zoom }}/>
      </div>
    </div>
    {selection && <fieldset className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-2 text-xs">
      <legend>Clipe selecionado</legend>
      <label className="flex items-center gap-1">Volume <input type="range" min={0} max={1} step={.05} value={selection.volume}
        onChange={event => update({ volume: event.currentTarget.valueAsNumber })}/>{Math.round(selection.volume * 100)}%</label>
      <button className={button} type="button" onClick={() => update({ volume: selection.volume ? 0 : 1 })}>{selection.volume ? "Silenciar" : "Ativar som"}</button>
      {selection.lane === "video" && <>
        <label>Transição <select value={selection.transition} onChange={event => placedTransition(event.currentTarget.value as Transition, selection.transitionDuration || .5)}>
          {Object.entries(transitionNames).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
        </select></label>
        {selection.transition !== "cut" && <label>Duração <input className="w-16" type="number" min={.1} max={10} step={.1}
          value={Number(selection.transitionDuration.toFixed(2))} onChange={event => placedTransition(selection.transition, event.currentTarget.valueAsNumber || .1)}/> s</label>}
        <label>Preenchimento <select value={selection.fit} onChange={event => update({ fit: event.currentTarget.value as TimelineClip["fit"] })}>
          <option value="contain">Ajustar</option><option value="cover">Preencher</option></select></label>
        <label>Escala <input type="range" min={.25} max={4} step={.05} value={selection.scale} onChange={event => update({ scale: event.currentTarget.valueAsNumber })}/></label>
        <label>Horizontal <input type="range" min={-1} max={1} step={.02} value={selection.x} onChange={event => update({ x: event.currentTarget.valueAsNumber })}/></label>
        <label>Vertical <input type="range" min={-1} max={1} step={.02} value={selection.y} onChange={event => update({ y: event.currentTarget.valueAsNumber })}/></label>
      </>}
    </fieldset>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={!videoClips.length}
        onClick={() => commit(reflowVideo(timeline.clips))}>Organizar sem espaços</button>
      <label className="text-xs">Resolução <select value={resolution} onChange={event => setResolution(Number(event.currentTarget.value))}>
        <option value={720}>720p</option><option value={1080}>1080p</option></select></label>
      <button type="button" className={button + " bg-primary text-primary-foreground"} disabled={starting || !!activeJob(job) || !videoClips.length}
        onClick={() => void render()}>Exportar MP4</button>
      {job && activeJob(job) && <p role="status" className="text-xs">{job.status === "uploading" ? "Salvando no Drive" : "Renderizando"} · {Math.round(job.progress * 100)}%</p>}
      {job?.status === "failed" && <p role="alert" className="text-xs text-red-600">A renderização falhou. Você pode tentar novamente.</p>}
      {job?.status === "done" && job.drive_id && <a href={"https://drive.google.com/open?id=" + encodeURIComponent(job.drive_id)}
        target="_blank" rel="noopener noreferrer" className={button}>Abrir MP4 no Google Drive</a>}
    </div>
    {message && <p role="status" className="text-xs text-muted">{message}</p>}
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
  </div>;
}
