"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { affiliateUrlValid } from "@/lib/product-campaign";
import { publicationShareTargets, sharePublication, type PublicationShareTarget } from "@/lib/publication-share";

type BrowserResult = {
  running?: boolean; generationStarted?: boolean; status?: string;
  ready?: boolean; failed?: boolean; reason?: string; error?: string;
  video?: { id: string; bytes: number };
  downloadUrl?: string; bytes?: number; viewUrl?: string;
  inspectionAvailable?: boolean; automationReady?: boolean; readinessStage?: string; stage?: string;
  diagnostics?: {events?: Array<{code?: string}>};
  notice?: { kind: "credits_exhausted" | "flow_error" | "flow_notice"; text: string; fresh?: boolean; terminal?: boolean } | null;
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

export function ProductFlowProduction({ prompt, productPhoto, presenterPhoto, productLink, productTitle, trackingView, onNext, onVideoReady }: {
  prompt: string;
  productPhoto: string | File | null;
  presenterPhoto?: string | null;
  productLink: string;
  productTitle: string;
  trackingView: boolean;
  onNext: () => void;
  onVideoReady: (blob: Blob) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "starting" | "ready" | "preparing" | "monitoring" | "downloading" | "completed" | "failed" | "closing">("idle");
  const [error, setError] = useState("");
  const [preparation, setPreparation] = useState("");
  const [robotEvents, setRobotEvents] = useState<string[]>([]);
  const [flowNotices, setFlowNotices] = useState<NonNullable<BrowserResult["notice"]>[]>([]);
  const [autoStopped, setAutoStopped] = useState(false);
  const [stopPending, setStopPending] = useState(false);
  const [stopSeconds, setStopSeconds] = useState(20);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStopping = useRef(false);
  const generationConfirmed = useRef(false);
  const downloadStarted = useRef(false);
  const [percent, setPercent] = useState(0);
  const [video, setVideo] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<PublicationShareTarget>("facebook_stories");
  const [shareNotice, setShareNotice] = useState("");
  const videoBlob = useRef<Blob | null>(null);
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
    if (stopTimer.current) clearTimeout(stopTimer.current);
    if (output.current) URL.revokeObjectURL(output.current);
    videoBlob.current = null;
  }, []);

  useEffect(() => {
    // Observe only after the generation command finishes, to avoid lock
    // contention with the trained stage/upload sequence.
    if (!["monitoring", "downloading", "failed"].includes(phase) || autoStopping.current) return;
    let active = true;
    let nextCheck: ReturnType<typeof setTimeout> | undefined;
    const checkNotice = async () => {
      try {
        // Read-only, best-effort observation: never blocks or changes the job.
        const response = await call("flow_notice");
        const notice = response.notice;
        if (active && notice?.text && notice.fresh === true && notice.terminal === true && generationConfirmed.current && !downloadStarted.current) {
          setFlowNotices(previous => previous.some(item => item.text === notice.text)
            ? previous : [notice]);

          // An unknown/informational notice never closes the Chrome. A new,
          // confirmed terminal failure starts a cancellable 20-second grace
          // period. Do not interrupt the active generation or hide the notice.
          if (phase === "monitoring" && notice.fresh === true &&
              notice.terminal === true && generationConfirmed.current &&
              !downloadStarted.current && !autoStopping.current) {
            autoStopping.current = true;
            const attempt = generation.current;
            const detail = notice.kind === "credits_exhausted"
              ? "O Google Flow informou que não há créditos suficientes para esta geração."
              : "O Google Flow informou que esta geração não pode ser concluída.";
            setError(detail);
            setStopSeconds(20);
            setStopPending(true);
            stopTimer.current = setTimeout(() => {
              stopTimer.current = null;
              // The user may have cancelled, the component may have unmounted,
              // or the generated MP4 may already be available for download.
              if (generation.current !== attempt || !generationConfirmed.current ||
                  downloadStarted.current || !autoStopping.current) return;
              void (async () => {
                setStopPending(false);
                setPhase("closing");
                controller.current?.abort();
                generation.current++;
                generationConfirmed.current = false;
                try {
                  const stopped = await call("stop");
                  if (stopped.status !== "stopped") throw new Error("Encerramento não confirmado.");
                  setViewerVisible(false);
                  setViewerUrl("");
                  setAutoStopped(true);
                  setError(detail + " O Chrome de Produtos foi encerrado após 20 segundos.");
                } catch {
                  setAutoStopped(false);
                  setError(detail + " Não foi possível confirmar o encerramento. Use Encerrar.");
                } finally {
                  setPhase("failed");
                }
              })();
            }, 20_000);
          }
        }
      } catch { /* A notification probe failure cannot fail video generation. */ }
      finally {
        if (active) nextCheck = setTimeout(() => void checkNotice(), 8000);
      }
    };
    void checkNotice();
    return () => {
      active = false;
      if (nextCheck) clearTimeout(nextCheck);
    };
  }, [phase]);

  useEffect(() => {
    if (!stopPending) return;
    const id = window.setInterval(() => setStopSeconds(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(id);
  }, [stopPending]);

  function cancelAutomaticStop() {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    autoStopping.current = false;
    setStopPending(false);
    setError("Encerramento automático cancelado. O Chrome de Produtos continua aberto.");
  }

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
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    setStopPending(false);
    autoStopping.current = false; generationConfirmed.current = false; downloadStarted.current = false;
    setAutoStopped(false);
    setError(""); setRobotEvents([]); setFlowNotices([]); setPreparation("Preparando imagens"); setPercent(3); setPhase("preparing");
    try {
      if (!productPhoto) throw new Error("Selecione uma imagem do produto antes de gerar.");
      if (!prompt.trim() || prompt.length > 12000)
        throw new Error("O prompt excede o limite de segurança da integração (12.000 caracteres). Revise o texto antes de gerar.");
      const images = await Promise.all([reference(productPhoto), ...(presenterPhoto ? [reference(presenterPhoto)] : [])]);
      if (images.reduce((sum, item) => sum + item.data.length, 0) > 3_300_000)
        throw new Error("As referências excederam o limite do robô; escolha imagens menores.");
      if (abort.signal.aborted) return;
      setPercent(12); setPreparation("Preparando o ambiente");
      await verifyEditor(abort.signal);
      if (abort.signal.aborted || generation.current !== current) return;
      setPreparation("Enviando referências e preparando o vídeo");
      const staged = await call("stage", {
        prompt: prompt.trim(), images, imageRightsConfirmed: true, configureAndGenerate: true,
      });
      if (!staged.generationStarted) throw new Error("O robô não confirmou o clique Gerar. Nenhuma repetição foi solicitada.");
      generationConfirmed.current = true;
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
      downloadStarted.current = true;
      if (stopTimer.current) clearTimeout(stopTimer.current);
      stopTimer.current = null;
      setStopPending(false);
      autoStopping.current = false;
      setFlowNotices([]); setError("");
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
      videoBlob.current = blob;
      setVideo(preview); onVideoReady(blob);
      setViewerVisible(false); setViewerUrl(""); setViewerError("");
      generationConfirmed.current = false;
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

  const productLinkValid = affiliateUrlValid(productLink);
  const sharingDestinations = publicationShareTargets.filter(target =>
    ["facebook_stories", "shopee_video", "kwai", "pinterest"].includes(target.id));
  const selectedDestination = sharingDestinations.find(target => target.id === shareTarget) ?? sharingDestinations[0];

  async function copyProductLink() {
    if (!productLinkValid) return;
    try {
      await navigator.clipboard.writeText(productLink);
      setShareNotice("Link do produto copiado.");
    } catch { setShareNotice("Não foi possível copiar automaticamente. Selecione o link acima."); }
  }

  async function shareVideo() {
    if (!videoBlob.current || phase !== "completed") return;
    const file = new File([videoBlob.current], "produto-google-flow.mp4", { type: "video/mp4" });
    const text = [productTitle, productLinkValid ? productLink : ""].filter(Boolean).join("\n");
    const outcome = await sharePublication(navigator, { title: productTitle, text, files: [file] });
    if (outcome === "shared") setShareNotice("Compartilhamento enviado ao aplicativo escolhido pelo dispositivo. A publicação ainda não está confirmada.");
    else if (outcome === "cancelled") setShareNotice("Compartilhamento cancelado. Nenhuma publicação foi confirmada.");
    else setShareNotice("O navegador não conseguiu compartilhar o MP4. Use Baixar vídeo, abra a plataforma escolhida e envie o arquivo manualmente.");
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
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    setStopPending(false);
    autoStopping.current = false;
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
        <div className="w-full max-w-sm overflow-hidden rounded-3xl border border-border bg-surface p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-muted">Google Flow</span>
            <span className="flex items-center gap-2 text-xs font-medium text-primary"><span className="h-2 w-2 rounded-full bg-primary motion-safe:animate-pulse" /> Em produção</span>
          </div>
          <div className="relative mx-auto my-6 grid h-36 w-36 place-items-center">
            <svg viewBox="0 0 128 128" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="64" cy="64" r="56" fill="none" stroke="currentColor" strokeWidth="7" className="text-primary opacity-10" />
              <circle cx="64" cy="64" r="56" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeDasharray="351.86" strokeDashoffset={351.86 * (1 - percent / 100)} className="text-primary motion-safe:transition-all motion-safe:duration-700" />
            </svg>
            <div role="progressbar" aria-label="Progresso estimado da produção" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="text-center">
              <div className="text-4xl font-semibold tabular-nums tracking-tight">{percent}<span className="text-xl text-muted">%</span></div>
              <div className="mt-1 text-[11px] text-muted">Estimado</div>
            </div>
          </div>
          <p role="status" className="text-center text-sm font-semibold">{phase === "preparing" ? preparation : phase === "downloading" ? "Finalizando e recebendo o vídeo" : "Gerando seu vídeo"}</p>
          <div className="mt-5 grid grid-cols-3 gap-2" aria-hidden="true">
            {["Preparação", "Geração", "Entrega"].map((label, index) => {
              const current = phase === "preparing" ? 0 : phase === "monitoring" ? 1 : 2;
              return <div key={label} className="space-y-2 text-center">
                <div className={`h-1.5 rounded-full ${index <= current ? "bg-primary" : "bg-primary/10"}`} />
                <span className={`text-[11px] ${index === current ? "font-semibold text-primary" : "text-muted"}`}>{label}</span>
              </div>;
            })}
          </div>
          <p className="mt-4 text-center text-xs text-muted">O navegador pode permanecer oculto.</p>
        </div>}
      {phase === "completed" ? <div className="w-full max-w-lg space-y-3 text-sm">
        <div className="space-y-1 rounded-lg border border-border p-3">
          <p className="font-medium">Link do produto divulgado</p>
          {productLinkValid ? <>
            <a href={productLink} target="_blank" rel="noopener noreferrer" className="block break-all text-primary underline">{productLink}</a>
            <button type="button" onClick={() => void copyProductLink()} className="text-xs text-primary underline">Copiar link</button>
          </> : <p className="text-xs text-muted">Nenhum link válido foi informado na primeira etapa. Volte para informar o link de divulgação antes de compartilhar.</p>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => { setShareOpen(value => !value); setShareNotice(""); }} aria-expanded={shareOpen} className={`${button} border-primary font-medium text-primary`}>Compartilhar</button>
          <a href={video} download="produto-google-flow.mp4" className={`${button} text-center font-medium`}>Baixar vídeo</a>
        </div>
        {shareOpen && <div className="space-y-3 rounded-lg border border-border p-3">
          <p className="font-medium">Escolha o destino</p>
          <div className="grid grid-cols-2 gap-2">
            {sharingDestinations.map(destination => <button key={destination.id} type="button" aria-pressed={shareTarget === destination.id} onClick={() => { setShareTarget(destination.id); setShareNotice(""); }} className={`${button} ${shareTarget === destination.id ? "border-primary bg-primary-soft" : ""}`}>{destination.label}</button>)}
          </div>
          {selectedDestination.siteUrl && <a href={selectedDestination.siteUrl} target="_blank" rel="noopener noreferrer" className="block text-sm text-primary underline">Abrir {selectedDestination.label}</a>}
          <button type="button" onClick={() => void shareVideo()} className={`${button} w-full border-primary text-primary`}>Compartilhar arquivo pelo dispositivo</button>
          <p className="text-xs text-muted">O sistema abre o seletor de aplicativos do dispositivo, quando disponível. A escolha acima não direciona o compartilhamento automaticamente e não publica o vídeo. Se necessário, baixe o arquivo e envie pela página ou aplicativo oficial.</p>
        </div>}
        {shareNotice && <p role="status" className="text-xs text-primary">{shareNotice}</p>}
      </div> : null}
    </div>}
    {flowNotices.length > 0 && (phase === "failed" || phase === "closing" || (trackingView && ["preparing", "monitoring", "downloading"].includes(phase))) && <div role="status" aria-live="polite" className="space-y-2">
      {flowNotices.map((notice, index) => <div key={`${index}-${notice.kind}`} className="rounded-lg border border-border bg-surface p-3 text-sm">
        <p className="mb-1 font-semibold">{notice.kind === "credits_exhausted" ? "Aviso de créditos do Google Flow" : "Mensagem do Google Flow"}</p>
        <p className="whitespace-pre-wrap break-words">{notice.kind === "credits_exhausted"
          ? "O Google Flow informou que os créditos disponíveis são insuficientes para gerar este vídeo."
          : notice.kind === "flow_error"
            ? "O Google Flow informou que ocorreu uma falha na solicitação de geração."
            : "O Google Flow informou uma condição que impede a geração."}</p>
        <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">Ver mensagem original do Google Flow</summary>
          <p className="mt-1 whitespace-pre-wrap break-words text-xs">{notice.text}</p></details>
      </div>)}

    </div>}
    {stopPending && <div role="alert" className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <p className="font-semibold">Aviso do Google Flow recebido. Encerramento previsto em {stopSeconds} segundos.</p>
      <p>{error} A notificação permanece disponível acima para conferência.</p>
      <button type="button" onClick={cancelAutomaticStop} className={button}>Manter navegador aberto</button>
    </div>}
    {phase === "failed" && <div className="space-y-2">
      <p role="alert" className="text-sm text-danger">{error}</p>
      {robotEvents.length > 0 && <details className="rounded-lg border border-border p-2"><summary className="cursor-pointer text-xs">Eventos do robô ({robotEvents.length})</summary><ol className="list-decimal pl-4 font-mono text-xs">{robotEvents.map((event, i) => <li key={i}>{event}</li>)}</ol><p className="text-xs text-muted">Evento de clique indica tentativa registrada, não clique concluído.</p></details>}
      {!autoStopped ? <button type="button" onClick={() => void close()} className={button}>Encerrar</button> : <p role="status" className="text-xs text-muted">Chrome de Produtos encerrado automaticamente. A mensagem do Flow permanece disponível acima.</p>}
      <p className="text-xs text-muted">Para tentar novamente, volte à etapa anterior e inicie uma nova sessão de Produtos. A geração não será repetida automaticamente.</p>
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
