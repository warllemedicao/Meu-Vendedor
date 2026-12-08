"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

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
type ImportRow = { id: string; status: string; video_path: string | null; error_message: string | null };
type Phase = "idle" | "preparing" | "waiting" | "saving" | "complete";
const LIMIT = 900;
const WAIT_LIMIT_MS = 45 * 60_000;

export function YouTubeCreateScenePanel({
  ownerId, projectId, sceneNumber, prompt, imagePaths, clipUrl, onSaved, onDownload, onDelete,
}: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [percent, setPercent] = useState(0);
  const [failure, setFailure] = useState("");
  const [note, setNote] = useState("");
  const [showPlayer, setShowPlayer] = useState(false);
  const [jobId, setJobId] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const claimRef = useRef(false);
  const finishRef = useRef(false);
  const jobKey = "mv-ytc-scene:" + ownerId + ":" + projectId + ":" + sceneNumber;
  const waiting = phase === "preparing" || phase === "waiting" || phase === "saving";
  const ready = !!ownerId && !!projectId && !clipUrl && !jobId && phase === "idle" &&
    !!prompt.trim() && Array.from(prompt.trim()).length <= LIMIT && imagePaths.length <= 3;

  // Store ONLY the job UUID (not Android credentials, tokens, prompts or image URLs).
  // Reopening Histórias resumes the same job instead of starting a duplicate video.
  useEffect(() => {
    if (!ownerId || !projectId) return;
    // Resume an existing task after mounting; defer state updates to avoid
    // synchronous React effect updates and preserve server/client hydration.
    const timer = window.setTimeout(() => {
      const saved = window.localStorage.getItem(jobKey);
      if (!saved) return;
      try {
        const parsed = JSON.parse(saved) as { id?: unknown; at?: unknown };
        if (typeof parsed.id !== "string" || !/^[a-f0-9-]{36}$/i.test(parsed.id)) return;
        setJobId(parsed.id);
        setStartedAt(typeof parsed.at === "number" ? parsed.at : Date.now());
        setPhase("waiting");
        setPercent(35);
      } catch { window.localStorage.removeItem(jobKey); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [jobKey, ownerId, projectId]);

  useEffect(() => {
    if (!clipUrl || !jobId) return;
    const timer = window.setTimeout(() => {
      window.localStorage.removeItem(jobKey);
      setJobId("");
      setPhase("complete");
      setPercent(100);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [clipUrl, jobId, jobKey]);

  async function submitScene() {
    if (!ready || claimRef.current) return;
    const client = getSupabase();
    if (!client) { setNote("Supabase indisponível."); return; }
    claimRef.current = true;
    setPhase("preparing"); setPercent(5); setNote(""); setFailure("");
    try {
      const {data: existing, error: existingError} = await client.from("mv_story_clips")
        .select("id").eq("user_id",ownerId).eq("project_id",projectId)
        .eq("scene_number",sceneNumber).maybeSingle();
      if (existingError || existing) throw new Error("Esta cena já possui um vídeo. Atualize Histórias antes de enviar outra tarefa.");

      // Read the exact character references already selected for THIS scene, in their existing order.
      // The robot's task endpoint accepts only objects from the user's private mv-ytc bucket.
      const files: string[] = [];
      for (let i = 0; i < imagePaths.length; i++) {
        const {data: image, error: imageError} = await client.storage.from("mv-story-images").download(imagePaths[i]);
        if (imageError || !image || image.size > 10 * 1024 * 1024)
          throw new Error("Não foi possível preparar a imagem " + (i + 1) + " (limite 10 MB).");
        const contentType = image.type.split(";")[0];
        const extension = contentType === "image/png" ? "png" :
          contentType === "image/webp" ? "webp" : contentType === "image/jpeg" ? "jpg" : "";
        if (!extension) throw new Error("A imagem " + (i + 1) + " precisa ser JPG, PNG ou WebP.");
        const path = ownerId + "/youtube-create/references/" + crypto.randomUUID() + "." + extension;
        const {error: uploadError} = await client.storage.from("mv-ytc")
          .upload(path,image,{contentType,upsert:false});
        if (uploadError) throw new Error("Não foi possível enviar a referência " + (i + 1) + ".");
        files.push("storage:mv-ytc/" + path);
        setPercent(Math.min(29, 9 + (i + 1) * 7));
      }

      // prepare first persists the prompt/images; only then does the server send Cloud wake-up.
      const {data, error} = await client.functions.invoke("ytc-automate-pair", {
        body:{action:"prepare",prompt:prompt.trim(),images:files},
      });
      if (error || !data?.job_id) throw new Error(data?.error || error?.message || "Falha ao registrar a tarefa.");
      const id = String(data.job_id);
      const now = Date.now();
      window.localStorage.setItem(jobKey,JSON.stringify({id,at:now}));
      setJobId(id);setStartedAt(now);setPercent(32);setPhase("waiting");
      if (!data.cloud_sent) setNote("Tarefa salva, mas o envio do sinal remoto não foi confirmado. Verifique o receptor do Automate.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Não foi possível preparar o vídeo.");
      setPhase("idle");setPercent(0);
    } finally { claimRef.current = false; }
  }

  async function cancelJob() {
    if (!jobId || cancelling || phase === "saving" || !window.confirm("Cancelar a tarefa no servidor? Se o robô estiver executando, interrompa-o no celular antes de iniciar outra geração.")) return;
    const client = getSupabase();
    if (!client) { setNote("Supabase indisponível."); return; }
    setCancelling(true);
    try {
      const {data,error} = await client.functions.invoke("ytc-automate-pair",{body:{action:"cancel",job_id:jobId}});
      if (error || !data?.ok || data.job_id !== jobId) throw new Error("Não foi possível cancelar a tarefa.");
      if (data.status === "failed") {
        window.localStorage.removeItem(jobKey);
        setJobId("");setPercent(0);setPhase("idle");setNote("Processo interrompido");
      } else {
        setNote("A tarefa já mudou de estado. Consultando o resultado.");
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Falha ao cancelar.");
    } finally { setCancelling(false); }
  }

  // Import the MP4 already uploaded by Robo_yt. The same private Storage bucket is used
  // for videos and scenes: do not download/reupload, or invent a completed video.
  useEffect(() => {
    if (!jobId || !ownerId || !projectId || clipUrl) return;
    let disposed = false;
    let polling = false;
    async function check() {
      if (polling || finishRef.current || disposed) return;
      polling = true;
      try {
        const client=getSupabase();
        if (!client) throw new Error("Supabase indisponível.");
        const {data,error}=await client.from("mv_ytc_imports")
          .select("id,status,video_path,error_message").eq("user_id",ownerId)
          .eq("id",jobId).maybeSingle();
        if (disposed) return;
        if (error) throw new Error("Não foi possível consultar a tarefa enviada.");
        if (!data) {
          // A previous finished/abandoned task may have been purged from the server.
          // Clear its local reference so GERAR is usable without reloading the page.
          window.localStorage.removeItem(jobKey);
          setJobId("");setPercent(0);setPhase("idle");
          setNote("Tarefa antiga encerrada. Você pode gerar novamente.");
          return;
        }
        const result=data as ImportRow;
        if (result.id !== jobId) return;
        if (result.status === "failed") {
          // A stopped robot is terminal: unlock GERAR and keep the UI minimal.
          // Never reuse its job id for the next attempt.
          window.localStorage.removeItem(jobKey);
          setJobId("");
          setPercent(0);
          setPhase("idle");
          setNote("");
          setFailure(result.error_message?.trim() || "Processo interrompido. Você pode tentar gerar novamente.");
          return;
        }
        if (result.status !== "completed" || !result.video_path) {
          const elapsed=Date.now()-startedAt;
          if (elapsed > WAIT_LIMIT_MS) {
            setNote("O vídeo ainda não foi recebido. Abra esta cena novamente para consultar a tarefa.");
          } else {
            setPercent(Math.min(95,32+Math.floor(elapsed/15000)));
          }
          return;
        }
        finishRef.current=true;
        setPhase("saving");setPercent(98);
        // Ensure no other video has been assigned to this scene in the meantime.
        const {data: existing,error: checkError}=await client.from("mv_story_clips")
          .select("id,storage_path").eq("user_id",ownerId).eq("project_id",projectId)
          .eq("scene_number",sceneNumber).maybeSingle();
        if (checkError) throw new Error("Falha ao verificar a cena.");
        if (existing && existing.storage_path !== result.video_path)
          throw new Error("Esta cena já possui um vídeo diferente. Nenhum arquivo foi substituído.");
        if (!existing) {
          const {error: insertError}=await client.from("mv_story_clips").insert({
            user_id:ownerId,project_id:projectId,scene_number:sceneNumber,
            storage_path:result.video_path,approved:false,
          });
          if (insertError) throw new Error("Vídeo recebido, mas não foi possível associá-lo à cena.");
        }
        await onSaved();
        if (!disposed) {
          window.localStorage.removeItem(jobKey);
          setPhase("complete");setPercent(100);setNote("");setJobId("");
        }
      } catch (error) {
        if (!disposed) {
          setNote(error instanceof Error ? error.message : "Falha ao consultar vídeo.");
          // Keep the job ID to allow manual recovery without duplicating a generation.
          setPhase("waiting");
        }
      } finally { polling=false;finishRef.current=false; }
    }
    void check();
    const timer=window.setInterval(()=>{void check();},8000);
    return ()=>{disposed=true;window.clearInterval(timer);};
  },[jobId,ownerId,projectId,sceneNumber,startedAt,clipUrl,onSaved,jobKey]);

  return <div className="space-y-2" aria-label="Vídeo YouTube Create">
    <div className="flex items-start gap-3">
      <button type="button"
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-indigo-400/40 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-6 py-3 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-violet-700/20 transition-all duration-200 hover:-translate-y-0.5 hover:from-indigo-500 hover:via-violet-500 hover:to-fuchsia-500 hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-400/60 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0"
        disabled={!ready} onClick={()=>void submitScene()}>
        <span aria-hidden="true" className="text-lg leading-none">▶</span>
        GERAR
      </button>
      {waiting && <div className="relative h-40 w-[90px] shrink-0 overflow-hidden rounded-xl border-2 border-primary/60 bg-slate-950 shadow-lg"
        role="progressbar" aria-label="Vídeo YouTube Create em preparação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="absolute inset-[-15%] animate-pulse bg-gradient-to-br from-violet-700 via-sky-600 to-fuchsia-800 blur-xl"/>
        <div className="absolute inset-0 bg-black/25"/>
        <div className="absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums text-white">{percent}%</div>
        <span className="absolute bottom-2 w-full text-center text-[9px] text-white/75">estimado</span>
        <div className="absolute bottom-0 left-0 h-1 bg-sky-300 transition-all duration-700" style={{width:percent+"%"}}/>
      </div>}
      {clipUrl && <button type="button" onClick={()=>setShowPlayer(true)}
        aria-label="Reproduzir vídeo YouTube Create" className="relative h-40 w-[90px] overflow-hidden rounded-xl bg-black">
        <video src={clipUrl} muted playsInline preload="metadata" className="h-full w-full object-cover"/>
        <span className="absolute inset-0 grid place-items-center bg-black/20 text-2xl text-white">▶</span>
      </button>}
    </div>
    {jobId && waiting && phase !== "saving" && <button type="button" disabled={cancelling} onClick={()=>void cancelJob()} className="rounded-lg border border-border px-3 py-1.5 text-xs text-red-600 disabled:opacity-50">{cancelling ? "Cancelando..." : "Cancelar geração"}</button>}
    {failure && !clipUrl && <p className="max-w-sm rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200" role="alert">{failure}</p>}
    {note && <p className="max-w-xs text-xs text-muted" role="status">{note}</p>}
    {showPlayer && clipUrl && <div role="dialog" aria-modal="true" aria-label="Vídeo YouTube Create"
      className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4">
      <div className="w-full max-w-md space-y-3 rounded-xl bg-surface p-3">
        <button type="button" className="block rounded-lg border border-border px-3 py-1 text-sm"
          onClick={()=>setShowPlayer(false)}>Fechar</button>
        <video src={clipUrl} controls autoPlay playsInline className="max-h-[70vh] w-full rounded-lg bg-black"/>
        <div className="flex gap-2">
          <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm"
            onClick={()=>void onDownload()}>Baixar MP4</button>
          <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm text-red-600"
            onClick={()=>{setShowPlayer(false);void onDelete();}}>Excluir vídeo</button>
        </div>
      </div>
    </div>}
  </div>;
}
