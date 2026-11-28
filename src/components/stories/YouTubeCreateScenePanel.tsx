"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { StoryAutomateBridge } from "@/components/stories/StoryAutomateBridge";

type ExportFile = { path: string; name: string };
type Props = {
  ownerId: string;
  projectId: string;
  sceneNumber: number;
  prompt: string;
  imagePaths: string[];
  clipUrl?: string;
  onSaved: () => Promise<void>;
  onDownload: () => Promise<void>;
  onDelete: () => Promise<void>;
};

function protectedUrl(raw: string) {
  const url = new URL(raw.trim());
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname) ||
      (url.pathname !== "/" && url.pathname !== "") || url.port || url.search || url.hash ||
      url.username || url.password) throw Error("Endereço Android inválido.");
  return url.origin;
}

async function labRequest(base: string, token: string, path: string,
  method = "GET", body?: BodyInit, extra?: Record<string,string>) {
  const response = await fetch(base + path, {
    method, body, headers: { "X-Lab-Token": token, ...extra },
    mode: "cors", cache: "no-store", credentials: "omit",
    redirect: "error", referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(method === "GET" && path.startsWith("/api/download") ? 180_000 : 25_000),
  });
  if (!response.ok) throw Error("O painel Android não respondeu corretamente (" + response.status + ").");
  return response;
}

function validateMp4(data: Blob) {
  if (data.size < 1024 || data.size > 100_000_000) throw Error("MP4 vazio ou acima de 100 MB.");
  return data.slice(4, 8).arrayBuffer().then(bytes => {
    if (new TextDecoder().decode(bytes) !== "ftyp") throw Error("O arquivo não parece ser um MP4 válido.");
  });
}

// Private browser-to-emulator link: token stays only in this React component,
// never in GitHub inputs, Supabase records, URLs or diagnostic logs.
export function YouTubeCreateScenePanel({
  ownerId, projectId, sceneNumber, prompt, imagePaths, clipUrl, onSaved, onDownload, onDelete,
}: Props) {
  const [baseInput, setBaseInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [phase, setPhase] = useState<"idle"|"preparing"|"waiting"|"saving"|"complete">("idle");
  const [percent, setPercent] = useState(0);
  const [note, setNote] = useState("");
  const [showPlayer, setShowPlayer] = useState(false);
  const baselineRef = useRef(new Set<string>());
  const startedRef = useRef(0);
  const claimRef = useRef(false);
  const connectionRef = useRef({ base: "", token: "" });

  const ready = connected && phase === "idle" && !clipUrl && !!prompt.trim() &&
    [...prompt].length <= 900;
  const waiting = phase === "waiting" || phase === "preparing" || phase === "saving";

  async function connect() {
    setConnecting(true);
    setNote("");
    try {
      const base = protectedUrl(baseInput);
      if (!/^[a-f0-9]{64}$/i.test(tokenInput.trim())) throw Error("Token Android inválido.");
      const token = tokenInput.trim();
      const response = await labRequest(base, token, "/api/diagnostics");
      const diagnostics = await response.json() as { youtube_create?: string };
      if (diagnostics.youtube_create !== "present")
        throw Error("O YouTube Create ainda não está instalado nesta sessão Android.");
      await labRequest(base, token, "/api/open-create", "POST", JSON.stringify({}),
        { "Content-Type": "application/json" });
      connectionRef.current = { base, token };
      setTokenInput("");
      setConnected(true);
    } catch (error) {
      setConnected(false);
      setNote(error instanceof Error ? error.message : "Falha na conexão Android.");
    } finally { setConnecting(false); }
  }

  async function submitScene() {
    if (!ready || claimRef.current) return;
    const { base, token } = connectionRef.current;
    const client = getSupabase();
    if (!client) { setNote("Supabase indisponível."); return; }
    claimRef.current = true;
    setPhase("preparing"); setPercent(4); setNote("");
    try {
      const previous = await labRequest(base, token, "/api/exports");
      const baseline = await previous.json() as { files?: ExportFile[] };
      baselineRef.current = new Set((baseline.files ?? []).map(file => file.path));
      const files: string[] = [];
      for (let i = 0; i < Math.min(3, imagePaths.length); i++) {
        const path = imagePaths[i];
        const { data: media, error } = await client.storage.from("mv-story-images").download(path);
        if (error || !media || media.size > 12_000_000) throw Error("Não foi possível obter a imagem " + (i + 1) + ".");
        const type = media.type.split(";")[0];
        const extension = type === "image/png" ? "png" :
          type === "image/webp" ? "webp" : type === "image/jpeg" ? "jpg" : "";
        if (!extension) throw Error("Formato de imagem não suportado.");
        const filename = "mvscene_" + crypto.randomUUID().replace(/-/g, "") + "_" + i + "." + extension;
        await labRequest(base, token, "/api/upload", "POST", media, { "X-Filename": filename });
        files.push(filename);
        setPercent(Math.min(30, 8 + (i + 1) * 7));
      }
      await labRequest(base, token, "/api/prepare-scene", "POST",
        JSON.stringify({ prompt: prompt.trim(), images: files }),
        { "Content-Type": "application/json" });
      startedRef.current = Date.now();
      setPercent(32);
      // Exact UI clicks/attachments inside Create are not yet verified. We
      // monitor actual exported files and never fabricate a generated MP4.
      setNote("Mídias preparadas. Confirme a geração e toque em Salvar no Android.");
      setPhase("waiting");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Não foi possível preparar o vídeo.");
      setPhase("idle"); setPercent(0);
    } finally { claimRef.current = false; }
  }

  useEffect(() => {
    if (phase !== "waiting" || !connected || !ownerId || !projectId) return;
    let disposed = false;
    let polling = false;
    async function check() {
      if (polling || claimRef.current || disposed) return;
      polling = true;
      const { base, token } = connectionRef.current;
      try {
        if (Date.now() - startedRef.current > 28 * 60_000) {
          setNote("Sessão expirada. Verifique o Android; o vídeo ainda não foi importado.");
          setPhase("idle"); return;
        }
        setPercent(Math.min(95, 32 + Math.floor((Date.now() - startedRef.current) / 12_000)));
        const response = await labRequest(base, token, "/api/exports");
        const data = await response.json() as { files?: ExportFile[] };
        const candidate = (data.files ?? []).find(file => !baselineRef.current.has(file.path) &&
          /\.mp4$/i.test(file.name));
        if (!candidate) return;
        claimRef.current = true;
        setPhase("saving"); setPercent(96);
        let path = "";
        let uploaded = false;
        try {
          const fileResponse = await labRequest(base, token, "/api/download?path=" + encodeURIComponent(candidate.path));
          const blob = await fileResponse.blob();
          await validateMp4(blob);
          const client = getSupabase();
          if (!client) throw Error("Supabase indisponível.");
          const { data: current, error: checkError } = await client.from("mv_story_clips")
            .select("id").eq("project_id", projectId).eq("scene_number", sceneNumber).maybeSingle();
          if (checkError || current) throw Error("Esta cena já possui vídeo salvo.");
          path = ownerId + "/" + projectId + "/scene-" + sceneNumber + "/" + crypto.randomUUID() + ".mp4";
          const { error: uploadError } = await client.storage.from("mv-story-clips")
            .upload(path, blob, { contentType: "video/mp4", cacheControl: "3600", upsert: false });
          if (uploadError) throw Error("Não foi possível enviar o MP4 ao Meu Vendedor.");
          uploaded = true;
          const { error: recordError } = await client.from("mv_story_clips").insert({
            user_id: ownerId, project_id: projectId, scene_number: sceneNumber,
            storage_path: path, approved: false,
          });
          if (recordError) throw Error("Não foi possível registrar o MP4 nesta cena.");
          uploaded = false;
          await onSaved();
          if (!disposed) { setPercent(100); setPhase("complete"); setNote(""); }
        } catch (error) {
          if (uploaded && path) {
            const client = getSupabase();
            await client?.storage.from("mv-story-clips").remove([path]);
          }
          if (!disposed) { setPhase("idle"); setNote(error instanceof Error ? error.message : "Falha na importação do MP4."); }
        } finally { claimRef.current = false; }
      } catch {
        if (!disposed) { setNote("Conexão temporária com Android interrompida. Verifique a sessão."); setPhase("idle"); }
      } finally { polling = false; }
    }
    void check();
    const timer = window.setInterval(() => { void check(); }, 8500);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [phase, connected, ownerId, projectId, sceneNumber, onSaved]);

  return <div className="space-y-2" aria-label="Vídeo YouTube Create">
    <StoryAutomateBridge projectId={projectId} sceneNumber={sceneNumber} prompt={prompt} imagePaths={imagePaths}/>
    <details className="rounded-lg border border-border p-2 text-xs">
      <summary className="cursor-pointer">Emulador antigo (opcional)</summary>
    <div className="flex items-start gap-3">
      <button type="button" className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-40"
        disabled={!ready} onClick={() => void submitScene()}>GERAR (emulador antigo)</button>
      {waiting && <div className="relative h-40 w-[90px] shrink-0 overflow-hidden rounded-xl border-2 border-primary/60 bg-slate-950 shadow-lg"
        role="progressbar" aria-label="Vídeo YouTube Create em preparação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="absolute inset-[-15%] animate-pulse bg-gradient-to-br from-violet-700 via-sky-600 to-fuchsia-800 blur-xl"/>
        <div className="absolute inset-0 bg-black/25"/>
        <div className="absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums text-white">{percent}%</div>
        <span className="absolute bottom-2 w-full text-center text-[9px] text-white/75">estimado</span>
        <div className="absolute bottom-0 left-0 h-1 bg-sky-300 transition-all duration-700" style={{width: percent + "%"}}/>
      </div>}
      {clipUrl && <button type="button" onClick={() => setShowPlayer(true)}
        aria-label="Reproduzir vídeo YouTube Create" className="relative h-40 w-[90px] overflow-hidden rounded-xl bg-black">
        <video src={clipUrl} muted playsInline preload="metadata" className="h-full w-full object-cover"/>
        <span className="absolute inset-0 grid place-items-center bg-black/20 text-2xl text-white">▶</span>
      </button>}
    </div>
    {!connected && <details className="rounded-lg border border-border p-2 text-xs">
      <summary className="cursor-pointer font-semibold">Conectar painel Android</summary>
      <div className="mt-2 grid gap-2">
        <input aria-label="Endereço privado Android" type="url" placeholder="https://...trycloudflare.com"
          className="w-full rounded-lg border border-border bg-background p-2" value={baseInput}
          onChange={event => setBaseInput(event.target.value)}/>
        <input aria-label="Token privado Android" type="password" placeholder="Token do painel Android"
          autoComplete="off" className="w-full rounded-lg border border-border bg-background p-2" value={tokenInput}
          onChange={event => setTokenInput(event.target.value)}/>
        <button type="button" disabled={connecting} className="rounded-lg bg-primary p-2 text-primary-foreground"
          onClick={() => void connect()}>{connecting ? "Conectando..." : "Conectar"}</button>
      </div>
    </details>}
    {note && <p className="max-w-xs text-xs text-muted" role="status">{note}</p>}
    {showPlayer && clipUrl && <div role="dialog" aria-modal="true" aria-label="Vídeo YouTube Create"
      className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4">
      <div className="w-full max-w-md space-y-3 rounded-xl bg-surface p-3">
        <button type="button" className="block rounded-lg border border-border px-3 py-1 text-sm"
          onClick={() => setShowPlayer(false)}>Fechar</button>
        <video src={clipUrl} controls autoPlay playsInline className="max-h-[70vh] w-full rounded-lg bg-black"/>
        <div className="flex gap-2">
          <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm"
            onClick={() => void onDownload()}>Baixar MP4</button>
          <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm text-red-600"
            onClick={() => { setShowPlayer(false); void onDelete(); }}>Excluir vídeo</button>
        </div>
      </div>
    </div>}
    </details>
  </div>;
}
