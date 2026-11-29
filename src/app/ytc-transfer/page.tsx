"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth/AuthProvider";

type Ticket = { job_id: string; upload_token: string; expires_at: string };
type Imported = { id: string; status: string; video_path: string | null; created_at: string };
const URL = "https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/ytc-automate-pair";

export default function YouTubeCreateAndroidTransferPage() {
  const { user, loading } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [imageLinks, setImageLinks] = useState(["", "", ""]);
  const [error, setError] = useState("");
  const [jobs, setJobs] = useState<Imported[]>([]);
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase || !user) return;
    const { data } = await supabase.from("mv_ytc_imports")
      .select("id,status,video_path,created_at").eq("user_id", user.id)
      .order("created_at", { ascending: false }).limit(15);
    const rows = (data || []) as Imported[];
    setJobs(rows);
    const urls: Record<string, string> = {};
    for (const job of rows) {
      if (!job.video_path || job.status !== "completed") continue;
      const { data: signed } = await supabase.storage.from("mv-story-clips").createSignedUrl(job.video_path, 600);
      if (signed?.signedUrl) urls[job.id] = signed.signedUrl;
    }
    setVideoUrls(urls);
  }, [user]);

  useEffect(() => { const timeout = setTimeout(() => { void refresh(); }, 0); return () => clearTimeout(timeout); }, [refresh]);

  async function issue() {
    const supabase = getSupabase();
    if (!supabase || !user) return;
    setBusy(true); setError(""); setTicket(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("ytc-automate-pair", { body: { action: "issue", prompt, images: imageLinks.map(x => x.trim()).filter(Boolean) } });
      if (invokeError || !data?.upload_token || !data?.job_id) throw new Error(`Falha ao criar autorização: ${data?.error || invokeError?.message || "resposta inválida"}`);
      setTicket(data as Ticket);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao gerar autorização."); }
    finally { setBusy(false); }
  }

  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); } catch { setError("Copie o texto manualmente."); }
  };
  if (loading) return <main className="p-6">Carregando sessão…</main>;
  if (!user) return <main className="p-6">Entre na sua conta do Meu Vendedor para autorizar o envio do vídeo.</main>;
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-5">
      <h1 className="text-xl font-semibold">YouTube Create — Teste</h1>
      <p>Use a automação que já encontra o vídeo mais recente em Download. Esta autorização dura 30 minutos e serve para um único envio.</p>
      <section className="space-y-2 rounded-lg border p-3"><h2 className="font-semibold">Próxima etapa: prompt e imagens para o Automate</h2><p className="text-sm">Campos opcionais para preparar o próximo teste. Por enquanto, o envio automático do prompt e das imagens ao Android ainda não está ativado.</p><textarea className="w-full rounded border p-2 text-black" rows={3} placeholder="Prompt (opcional)" value={prompt} onChange={e => setPrompt(e.target.value)} />{imageLinks.map((value,i) => <input key={i} className="w-full rounded border p-2 text-black" placeholder={`URL HTTPS da imagem ${i+1} (opcional)`} value={value} onChange={e => setImageLinks(prev => prev.map((v,j) => j === i ? e.target.value : v))} />)}</section>
      <button className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => void issue()}>
        {busy ? "Preparando…" : "Criar autorização de envio"}
      </button>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {ticket && <section className="space-y-3 rounded-lg border p-4">
        <p className="font-semibold">Configure o bloco HTTP request do Automate</p>
        <p>Request method: POST; Request content type: video/mp4; Request content body: vazio; Request content path (fx): videoSelecionado.</p>
        <p>Request URL:</p>
        <div className="break-all rounded bg-gray-100 p-2 text-sm text-black">{URL}</div>
        <button className="rounded border px-3 py-1" onClick={() => void copy(URL)}>Copiar URL</button>
        <p>Request headers (modo expressão):</p>
        <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded bg-gray-100 p-2 text-xs text-black">{`{"x-ytc-job-id":"${ticket.job_id}","x-ytc-upload-token":"${ticket.upload_token}"}`}</pre>
        <button className="rounded border px-3 py-1" onClick={() => void copy(JSON.stringify({ "x-ytc-job-id": ticket.job_id, "x-ytc-upload-token": ticket.upload_token }))}>Copiar headers</button>
        <p className="text-sm">Preparado para o próximo teste: GET {URL}?job_id={ticket.job_id} com o cabeçalho x-ytc-upload-token retorna o prompt e as URLs das imagens cadastradas.</p>
        <p className="text-sm">Expira em: {new Date(ticket.expires_at).toLocaleString("pt-BR")}. Não compartilhe o token. Ao expirar ou após um envio, crie outra autorização.</p>
      </section>}
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Vídeos recebidos</h2><button className="rounded border px-3 py-1" onClick={() => void refresh()}>Atualizar</button></div>
        {jobs.length === 0 && <p>Nenhuma importação registrada.</p>}
        {jobs.map(job => <div key={job.id} className="rounded-lg border p-3">
          <p className="text-sm">{new Date(job.created_at).toLocaleString("pt-BR")} — {job.status === "completed" ? "Vídeo recebido" : "Aguardando envio"}</p>
          {videoUrls[job.id] && <div className="mt-2 space-y-2">
            <video className="max-h-72 w-40 rounded" controls playsInline src={videoUrls[job.id]} />
            <a className="block underline" href={videoUrls[job.id]} download>Visualizar ou baixar MP4</a>
          </div>}
        </div>)}
      </section>
    </main>
  );
}
