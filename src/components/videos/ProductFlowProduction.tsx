"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

type BrowserResult = {
  running?: boolean; generationStarted?: boolean; status?: string;
  ready?: boolean; failed?: boolean; reason?: string; error?: string;
  video?: { id: string; bytes: number };
  downloadUrl?: string; bytes?: number; viewUrl?: string;
  inspectionAvailable?: boolean; automationReady?: boolean; readinessStage?: string; stage?: string;
  diagnostics?: {events?: Array<{code?: string}>};
};
type Reference = { mime: "image/jpeg"; data: string };

const checks = [90, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220];
const button = "rounded-xl border border-border px-4 py-2.5 text-sm disabled:opacity-50";

async function call(action: string, extras: Record<string, unknown> = {}): Promise<BrowserResult> {
  const client = getSupabase();
  if (!client) throw new Error("Entre na sua conta para utilizar o Google Flow.");
  const { data, error } = await client.functions.invoke<BrowserResult>("private-browser", {
    body: { action, ...extras },
  });
  let response = data;
  if (error && "context" in error && error.context instanceof Response) {
    try { response = await error.context.clone().json() as BrowserResult; } catch { /* fallback */ }
  }
  if (error || !response || response.error) throw new Error(response?.error || "Navegador de Produtos indisponível.");
  return response;
}

async function reference(source: string | File): Promise<Reference> {
  // The original reference is never changed; only a temporary JPEG is sent.
  const blob = source instanceof File ? source : await (async () => {
    const result = await fetch(source, { credentials: "omit" });
    if (!result.ok) throw new Error("Não foi possível acessar a imagem de referência.");
    return result.blob();
  })();
  if (!blob.type.startsWith("image/") || blob.size > 15_000_000)
    throw new Error("Imagem de referência inválida ou muito grande.");
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Conversão de imagem indisponível.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error("Erro ao preparar JPEG.")), "image/jpeg", 0.77));
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Erro ao ler JPEG."));
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.readAsDataURL(jpeg);
    });
    return { mime: "image/jpeg", data };
  } finally { bitmap.close(); }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Sessão encerrada."));
    const timer = window.setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    const cancel = () => { window.clearTimeout(timer); reject(new Error("Sessão encerrada.")); };
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function ProductFlowProduction({ prompt, productPhoto, presenterPhoto, trackingView, onNext, onVideoReady }: {
  prompt: string;
  productPhoto: string | File | null;
  presenterPhoto?: string | null;
  trackingView: boolean;
  onNext: () => void;
  onVideoReady: (blob: Blob) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "ready" | "preparing" | "monitoring" | "downloading" | "completed" | "failed" | "closing">("idle");
  const [error, setError] = useState("");
  const [preparation, setPreparation] = useState("");
  const [robotEvents, setRobotEvents] = useState<string[]>([]);
  const [percent, setPercent] = useState(0);
  const [video, setVideo] = useState("");
  const [viewerUrl, setViewerUrl] = useState("");
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState("");
  const viewerRequest = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const output = useRef("");
  const generation = useRef(0);
  useEffect(() => () => {
    generation.current++;
    controller.current?.abort();
    if (output.current) URL.revokeObjectURL(output.current);
  }, []);

  async function verifyEditor(signal?: AbortSignal) {
    let stage = "aguardando página";
    for (let attempt = 0; attempt < 6; attempt++) {
      if (signal?.aborted) throw new Error("Verificação interrompida.");
      try {
        const result = await call("ready");
        if (result.ready === true) return;
        stage = result.stage ?? "editor não preparado";
      } catch (reason) {
        stage = reason instanceof Error ? reason.message : "conexão indisponível";
      }
      if (attempt < 5) await delay(2000, signal ?? new AbortController().signal);
    }
    throw new Error("O Google Flow não confirmou prontidão (" + stage + "). Nenhuma geração foi solicitada.");
  }

  async function collectEvents() {
    try {
      const report = await call("status");
      setRobotEvents((report.diagnostics?.events ?? []).slice(-20).map(item => item.code ?? "unknown"));
    } catch { setRobotEvents([]); }
  }

  const fail = (reason: unknown) => {
    setError(reason instanceof Error ? reason.message : "Não foi possível concluir a geração.");
    setPhase("failed");
  };

  async function start() {
    if (busy.current || phase !== "idle") return;
    busy.current = true;
    setPhase("starting"); setError("");
    try {
      await call("start", { purpose: "flow" });
      // The established Redes control does not require a running flag from start.
      // Confirm operation with a separate status request instead of treating
      // an absent optional field as an error.
      const status = await call("status");
      if (status.running !== true) throw new Error("O Chrome de Produtos não confirmou a execução.");
      await verifyEditor();
      setPhase("ready");
    } catch (reason) { await collectEvents(); fail(reason); }
    finally { busy.current = false; }
  }

  async function generate() {
    if (busy.current || phase !== "ready") return;
    busy.current = true;
    const current = ++generation.current;
    const abort = new AbortController();
    controller.current = abort;
    setError(""); setRobotEvents([]); setPreparation("Preparando imagens"); setPercent(3); setPhase("preparing");
    try {
      if (!productPhoto) throw new Error("Selecione uma imagem do produto antes de gerar.");
      if (!prompt.trim() || prompt.length > 12000)
        throw new Error("O prompt excede o limite de segurança da integração (12.000 caracteres). Revise o texto antes de gerar.");
      const images = await Promise.all([reference(productPhoto), ...(presenterPhoto ? [reference(presenterPhoto)] : [])]);
      if (images.reduce((sum, item) => sum + item.data.length, 0) > 3_300_000)
        throw new Error("As referências excederam o limite do robô; escolha imagens menores.");
      if (abort.signal.aborted) return;
      setPercent(12); setPreparation("Confirmando editor e conexão Playwright");
      await verifyEditor(abort.signal);
      if (abort.signal.aborted || generation.current !== current) return;
      setPreparation("Enviando prompt e imagens e aguardando as confirmações do robô");
      const staged = await call("stage", {
        prompt: prompt.trim(), images, imageRightsConfirmed: true, configureAndGenerate: true,
      });
      if (!staged.generationStarted) throw new Error("O robô não confirmou o clique Gerar. Nenhuma repetição foi solicitada.");
      await collectEvents();
      if (abort.signal.aborted || generation.current !== current) return;
      setPhase("monitoring"); setPercent(40);
      const started = Date.now();
      let ready = false;
      for (let i = 0; i < checks.length; i++) {
        const remaining = Math.max(0, checks[i] * 1000 - (Date.now() - started));
        await delay(remaining, abort.signal);
        const state = await call("video_generated_ready");
        if (abort.signal.aborted || generation.current !== current) return;
        if (state.failed) throw new Error(state.reason || "A geração foi interrompida pelo Flow.");
        if (state.ready) { ready = true; break; }
        setPercent(Math.min(82, 40 + Math.floor((i + 1) * 42 / checks.length)));
      }
      if (!ready) throw new Error("O vídeo novo não ficou pronto no limite de verificações. Não foi solicitada outra geração.");
      setPhase("downloading"); setPercent(86);
      const downloaded = await call("video_train");
      if (downloaded.status !== "download_completed" || !downloaded.video?.id)
        throw new Error("O download 720p não foi confirmado.");
      setPercent(94);
      const transfer = await call("video_download", { downloadId: downloaded.video.id });
      const url = new URL(transfer.downloadUrl || "");
      if (url.protocol !== "https:" || url.pathname !== "/session/video/file" || !url.searchParams.has("ticket"))
        throw new Error("Transferência privada do MP4 indisponível.");
      const response = await fetch(url.toString(), { cache: "no-store", mode: "cors", signal: abort.signal });
      if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "video/mp4")
        throw new Error("Não foi possível receber o MP4 de Produtos.");
      const blob = await response.blob();
      if (blob.size < 16 || blob.size > 100_000_000 || (transfer.bytes && blob.size !== transfer.bytes))
        throw new Error("Tamanho do MP4 não confere.");
      const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
      if (String.fromCharCode(...header.slice(4, 8)) !== "ftyp")
        throw new Error("Arquivo recebido não é um MP4 válido.");
      if (abort.signal.aborted || generation.current !== current) return;
      const preview = URL.createObjectURL(new Blob([blob], { type: "video/mp4" }));
      if (output.current) URL.revokeObjectURL(output.current);
      output.current = preview;
      setVideo(preview); onVideoReady(blob);
      setViewerVisible(false); setViewerUrl(""); setViewerError("");
      setPercent(100); setPhase("completed");
      // The MP4 is already in the Products view; close only the Products Chrome.
      // A close failure must not discard or invalidate the successfully received MP4.
      try { await call("stop"); } catch { /* recoverable on the next browser start */ }
    } catch (reason) {
      if (!abort.signal.aborted && generation.current === current) {
        await collectEvents();
        fail(reason);
      }
    } finally { busy.current = false; }
  }

  async function toggleViewer() {
    if (viewerVisible) {
      setViewerVisible(false);
      setViewerUrl("");
      setViewerError("");
      return;
    }
    if (viewerRequest.current) return;
    viewerRequest.current = true;
    setViewerLoading(true);
    setViewerError("");
    try {
      // Reuse exactly the authenticated viewer-ticket flow from Redes/Produtos.
      // This request never starts Chrome or triggers a video generation.
      const response = await call("view");
      const url = new URL(response.viewUrl ?? "");
      if (url.protocol !== "https:" || !url.pathname.endsWith("/viewer") || !url.searchParams.has("ticket"))
        throw new Error("O serviço retornou um endereço de visualização inválido.");
      setViewerUrl(url.toString());
      setViewerVisible(true);
    } catch (reason) {
      setViewerError(reason instanceof Error ? reason.message : "Não foi possível exibir o Chrome de Produtos.");
    } finally {
      viewerRequest.current = false;
      setViewerLoading(false);
    }
  }

  async function close() {
    if (busy.current || phase !== "failed") return;
    busy.current = true;
    setPhase("closing");
    setViewerVisible(false); setViewerUrl(""); setViewerError("");
    controller.current?.abort();
    generation.current++;
    try {
      await call("stop");
      setError("");
      setPercent(0);
      setPhase("idle");
    } catch (reason) { fail(reason); }
    finally { busy.current = false; }
  }

  const processing = ["preparing", "monitoring", "downloading", "completed"].includes(phase);
  return <section className="space-y-3 rounded-xl border border-border bg-background p-3" aria-label="Produção automática Google Flow de Produtos">
    {!trackingView && phase === "idle" && <button type="button" onClick={() => void start()} className={button}>Iniciar</button>}
    {!trackingView && phase === "starting" && <p role="status" className="text-sm">Iniciando Chrome de Produtos de forma oculta…</p>}
    {!trackingView && phase === "ready" && <>
      <p className="text-xs text-muted">Navegador de Produtos pronto. Confira o prompt e as referências antes de gerar. A geração pode consumir créditos do Google Flow.</p>
      <button type="button" onClick={() => void generate()} className="rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white">Gerar produção</button>
    </>}
    {!trackingView && processing && <button type="button" onClick={onNext} className={`${button} w-full border-primary font-semibold text-primary`}>Próximo · Acompanhar vídeo</button>}
    {trackingView && processing && <div className="flex flex-col items-center gap-2">
      {video ? <video src={video} controls playsInline preload="metadata" className="aspect-[9/16] w-28 rounded-lg bg-black object-contain" /> :
        <div className="flex aspect-[9/16] w-28 items-center justify-center rounded-lg border border-border bg-surface" role="status" aria-label="Vídeo em processamento">
          <span className="animate-pulse text-lg font-semibold">{percent}%</span>
        </div>}
      {phase === "completed" ? <a href={video} download="produto-google-flow.mp4" className={button}>Baixar MP4</a> :
        <p className="text-xs text-muted">{phase === "preparing" ? preparation : "Progresso estimado"}</p>}
    </div>}
    {phase === "failed" && <div className="space-y-2">
      <p role="alert" className="text-sm text-danger">{error}</p>
      {robotEvents.length > 0 && <details className="rounded-lg border border-border p-2"><summary className="cursor-pointer text-xs">Eventos do robô ({robotEvents.length})</summary><ol className="list-decimal pl-4 font-mono text-xs">{robotEvents.map((event, i) => <li key={i}>{event}</li>)}</ol><p className="text-xs text-muted">Evento de clique indica tentativa registrada, não clique concluído.</p></details>}
      <button type="button" onClick={() => void close()} className={button}>Encerrar</button>
      <p className="text-xs text-muted">Após encerrar, retorne à etapa anterior e clique novamente em Gerar produção. O sistema não repete a geração automaticamente.</p>
    </div>}
    {(phase === "failed" || (trackingView && ["preparing", "monitoring", "downloading"].includes(phase))) && <div className="space-y-2">
      <button type="button" disabled={viewerLoading} onClick={() => void toggleViewer()} aria-expanded={viewerVisible} aria-controls="prod-flow-private-viewer" className={button}>
        {viewerLoading ? "Conectando ao navegador…" : viewerVisible ? "Ocultar navegador" : "Exibir navegador"}
      </button>
      {viewerError && <p role="alert" className="text-xs text-danger">{viewerError}</p>}
      {viewerVisible && viewerUrl && <div id="prod-flow-private-viewer" className="space-y-2">
        <iframe title="Navegador privado Google Flow de Produtos" src={viewerUrl} referrerPolicy="no-referrer" className="h-[480px] w-full rounded-lg border border-border bg-background" />
        <p className="text-xs text-muted">Visualização do mesmo Chrome de Produtos utilizado pelo robô. Ocultar não interrompe a geração.</p>
      </div>}
    </div>}
    {phase === "closing" && <p role="status" className="text-sm">Encerrando o Chrome de Produtos…</p>}
  </section>;
}
