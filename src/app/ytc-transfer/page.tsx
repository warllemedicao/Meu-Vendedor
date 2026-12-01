"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth/AuthProvider";

type Ticket = { job_id: string; upload_token: string; expires_at: string };
type Imported = { id: string; status: string; video_path: string | null; created_at: string; completed_at: string | null };
const URL = "https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/ytc-automate-pair";

export default function YouTubeCreateAndroidTransferPage() {
  const { user, loading } = useAuth();
  const [deviceKey, setDeviceKey] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [imageLinks, setImageLinks] = useState(["", "", ""]);
  const [uploadedNames, setUploadedNames] = useState(["", "", ""]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [dispatchResult, setDispatchResult] = useState("");
  const [jobs, setJobs] = useState<Imported[]>([]);
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase || !user) return;
    const { data } = await supabase.from("mv_ytc_imports")
      .select("id,status,video_path,created_at,completed_at").eq("user_id", user.id)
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

  async function registerDevice() {
    const supabase = getSupabase();
    if (!supabase || !user) return;
    setBusy(true); setError("");
    try {
      const {data,error: invokeError} = await supabase.functions.invoke("ytc-automate-pair",{body:{action:"device_create"}});
      if (invokeError || !data?.device_key || !data?.device_id) throw new Error(data?.error || invokeError?.message || "Falha no cadastro do dispositivo");
      setDeviceKey(data.device_key); setDeviceId(data.device_id);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro ao cadastrar dispositivo"); }
    finally {setBusy(false);}
  }
  async function revokeDevice() {
    const supabase = getSupabase();
    if (!supabase || !deviceId) return;
    setBusy(true); setError("");
    try {
      const {data,error: invokeError} = await supabase.functions.invoke("ytc-automate-pair",{body:{action:"device_revoke",device_id:deviceId}});
      if (invokeError || !data?.ok) throw new Error(data?.error || invokeError?.message || "Falha ao revogar");
      setDeviceKey("");setDeviceId("");
    } catch (e) {setError(e instanceof Error ? e.message : "Erro ao revogar");}
    finally {setBusy(false);}
  }
  async function uploadImages(files: FileList | null) {
    if (!files?.length || !user) return;
    if (files.length > 3) { setError("Selecione no máximo três imagens."); return; }
    const supabase = getSupabase();
    if (!supabase) return;
    setUploading(true); setError("");
    try {
      const paths: string[] = [];
      const names: string[] = [];
      for (const file of Array.from(files)) {
        if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) throw new Error("Use imagens JPG, PNG ou WebP de até 10 MB.");
        const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        const path = `${user.id}/youtube-create/references/${crypto.randomUUID()}.${ext}`;
        const {error:uploadError} = await supabase.storage.from("mv-ytc").upload(path,file,{contentType:file.type,upsert:false});
        if (uploadError) throw new Error(uploadError.message);
        paths.push(`storage:mv-ytc/${path}`);
        names.push(file.name);
      }
      setImageLinks([...paths,...Array(3-paths.length).fill("")]);
      setUploadedNames([...names,...Array(3-names.length).fill("")]);
    } catch(e) {setError(e instanceof Error?e.message:"Falha no upload das imagens");}
    finally {setUploading(false);}
  }
  async function prepareForAutomate() {
    const supabase = getSupabase();
    if (!supabase || !user) return;
    setBusy(true); setError(""); setDispatchResult("");
    try {
      const {data,error:invokeError} = await supabase.functions.invoke("ytc-automate-pair",{body:{action:"prepare",prompt,images:imageLinks.map(x=>x.trim()).filter(Boolean)}});
      if (invokeError || !data?.job_id) throw new Error(data?.error || invokeError?.message || "Falha ao preparar");
      setDispatchResult(data.cloud_sent
        ? "Tarefa salva e sinal remoto enviado ao Redmi. Aguardando execução do robô."
        : "Tarefa salva no Supabase, mas o sinal remoto não foi enviado (" + (data.cloud_error || "retorno indisponível") + "). O robô ainda pode consultar a tarefa.");
      await refresh();
    } catch(e) {setError(e instanceof Error?e.message:"Falha ao preparar envio");}
    finally {setBusy(false);}
  }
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
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-semibold">Automate — configuração permanente</h2>
        <p className="text-sm">Cadastre este Android uma única vez. A credencial ficará fixa no bloco HTTP; o servidor cria e associa cada importação automaticamente. Guarde a chave com segurança: ela aparece somente neste cadastro.</p>
        <button disabled={busy} className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50" onClick={() => void registerDevice()}>Cadastrar dispositivo Automate</button>
        {deviceKey && <div className="space-y-2">
          <p className="text-sm font-semibold">Request URL (fixa):</p><pre className="break-all rounded bg-gray-100 p-2 text-xs text-black">{URL}</pre>
          <p className="text-sm font-semibold">Request headers (fx):</p>
          <pre className="break-all whitespace-pre-wrap rounded bg-gray-100 p-2 text-xs text-black">{JSON.stringify({"x-ytc-device-key":deviceKey})}</pre>
          <button className="rounded border px-3 py-1" onClick={() => void copy(JSON.stringify({"x-ytc-device-key":deviceKey}))}>Copiar headers permanentes</button>
          <p className="text-sm">Mantenha POST, video/mp4 e Request content path (fx): videoSelecionado. Não use os headers temporários anteriores.</p>
          <button disabled={busy} className="rounded border border-red-500 px-3 py-1 text-red-600" onClick={() => void revokeDevice()}>Revogar este dispositivo</button>
        </div>}
      </section>
      <section className="space-y-2 rounded-lg border p-3"><h2 className="font-semibold">Próxima etapa: prompt e imagens para o Automate</h2><p className="text-sm">Selecione até três imagens JPG, PNG ou WebP (até 10 MB cada). Elas serão guardadas privadamente no Supabase e receberão links temporários quando o Android consultar a tarefa. Os links são gerados automaticamente; não é necessário colar URLs.</p><textarea className="w-full rounded border p-2 text-black" rows={3} placeholder="Prompt (opcional)" value={prompt} onChange={e => setPrompt(e.target.value)} /><label className="block text-sm font-semibold" htmlFor="ytc-image-upload">Selecionar imagens (até 3)</label><input id="ytc-image-upload" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading || busy} onChange={e => {void uploadImages(e.target.files); e.target.value="";}} className="block w-full text-sm" />{uploading && <p role="status">Enviando imagens ao Supabase…</p>}{uploadedNames.some(Boolean) && <p className="text-sm">Imagens enviadas: {uploadedNames.filter(Boolean).join(", ")}</p>}<button className="rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50" disabled={busy || uploading || !prompt.trim()} onClick={() => void prepareForAutomate()}>Enviar tarefa ao Automate</button></section>
      <button className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => void issue()}>
        {busy ? "Preparando…" : "Criar autorização de envio"}
      </button>
      {dispatchResult && <p role="status" className="rounded border p-3 text-sm">{dispatchResult}</p>}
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
          <p className="text-sm">{new Date(job.completed_at || job.created_at).toLocaleString("pt-BR")} — {job.status === "completed" ? "Vídeo recebido" : "Aguardando envio"}</p>
          {videoUrls[job.id] && <div className="mt-2 space-y-2">
            <video className="max-h-72 w-40 rounded" controls playsInline src={videoUrls[job.id]} />
            <a className="block underline" href={videoUrls[job.id]} download>Visualizar ou baixar MP4</a>
          </div>}
        </div>)}
      </section>
    </main>
  );
}
