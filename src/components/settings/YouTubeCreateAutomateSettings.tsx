"use client";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabase } from "@/lib/supabase/client";
const URL = "https://jzchlrvxdaffnrgbvabv.supabase.co/functions/v1/ytc-automate-pair";
type Device = {id:string;name:string;created_at:string;revoked_at:string|null};
export function YouTubeCreateAutomateSettings() {
  const {user} = useAuth();
  const [devices,setDevices] = useState<Device[]>([]);
  const [credential,setCredential] = useState<{id:string;key:string}|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const refresh = useCallback(async () => {
    if (!user) return;
    const client=getSupabase();
    if (!client) return;
    const {data,error}=await client.from("mv_ytc_devices").select("id,name,created_at,revoked_at").eq("user_id",user.id).order("created_at",{ascending:false});
    if (error) setError("Não foi possível consultar os dispositivos cadastrados.");
    else setDevices((data||[]) as Device[]);
  },[user]);
  useEffect(()=>{const timer=setTimeout(()=>{void refresh();},0);return ()=>clearTimeout(timer);},[refresh]);
  async function action(kind:"device_create"|"device_revoke",id?:string) {
    const client=getSupabase();
    if (!client || !user) return;
    setBusy(true);setError("");setMessage("");
    try {
      const {data,error}=await client.functions.invoke("ytc-automate-pair",{body:kind==="device_create"?{action:kind}:{action:kind,device_id:id}});
      if (error || !data?.ok) throw new Error(data?.error||error?.message||"Falha na solicitação");
      if(kind==="device_create") {
        if (!data.device_key || !data.device_id) throw new Error("Credencial não retornada");
        setCredential({id:data.device_id,key:data.device_key});
        setMessage("Dispositivo cadastrado. Copie os headers e guarde a chave agora: ela não poderá ser consultada novamente.");
      } else {
        if (credential?.id===id) setCredential(null);
        setMessage("Acesso do dispositivo revogado.");
      }
      await refresh();
    } catch(e) {setError(e instanceof Error?e.message:"Erro inesperado");}
    finally {setBusy(false);}
  }
  const headers=credential?JSON.stringify({"x-ytc-device-key":credential.key}):"";
  return <section className="mt-6 max-w-lg space-y-3 rounded-xl border border-border bg-surface p-5">
    <h2 className="font-semibold">YouTube Create · Android Automate</h2>
    <a href="/ytc-transfer/" className="inline-flex rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">Abrir teste: prompt e imagens</a>
    <p className="text-sm text-muted">Configure o envio permanente de vídeos MP4. Cadastre o Android uma vez e substitua os headers temporários do bloco HTTP request. O identificador do vídeo é definido automaticamente pelo servidor.</p>
    {!user?<p className="text-sm">Entre na sua conta para cadastrar um dispositivo.</p>:<>
      <button type="button" disabled={busy} onClick={()=>void action("device_create")} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Cadastrar dispositivo Android</button>
      {credential&&<div className="space-y-2 rounded-lg border p-3">
        <p className="text-sm font-semibold">Request URL fixa</p>
        <p className="break-all text-xs">{URL}</p>
        <p className="text-sm font-semibold">Request headers (fx)</p>
        <pre className="whitespace-pre-wrap break-all rounded bg-gray-100 p-2 text-xs text-black">{headers}</pre>
        <button type="button" className="rounded border px-3 py-2 text-sm" onClick={()=>void navigator.clipboard.writeText(headers).catch(()=>setError("Não foi possível copiar. Copie os headers manualmente."))}>Copiar headers permanentes</button>
        <p className="text-xs text-muted">Automate: POST · video/mp4 · Request content path (fx): videoSelecionado. Não compartilhe esta chave.</p>
      </div>}
      <div className="space-y-2 rounded border p-3 text-sm">
        <h3 className="font-semibold">Receber prompt e imagens no Android</h3>
        <p>Na página YouTube Create — Teste, prepare o prompt e até três URLs HTTPS de imagens e clique em Enviar tarefa ao Automate.</p>
        <p>Adicione ao fluxo Android um bloco HTTP request com método GET, URL fixa abaixo e o mesmo header x-ytc-device-key já cadastrado:</p>
        <pre className="break-all whitespace-pre-wrap rounded bg-gray-100 p-2 text-xs text-black">{URL}</pre>
        <p>A resposta JSON contém available, job_id, prompt e images. Quando available for true, use prompt e images no YouTube Create. No POST do MP4, envie também x-ytc-job-id com o job_id recebido para associar corretamente o vídeo.</p>
        <p>O Automate precisa ser configurado para consultar e interpretar esses campos; apenas cadastrar a chave não inicia o fluxo automaticamente.</p>
      </div>
      <h3 className="text-sm font-semibold">Dispositivos cadastrados</h3>
      {devices.length===0&&<p className="text-sm text-muted">Nenhum dispositivo cadastrado.</p>}
      {devices.map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
        <span>{d.name} · {new Date(d.created_at).toLocaleDateString("pt-BR")} · {d.revoked_at?"Revogado":"Ativo"}</span>
        {!d.revoked_at&&<button type="button" disabled={busy} className="rounded border border-red-500 px-2 py-1 text-red-600 disabled:opacity-50" onClick={()=>void action("device_revoke",d.id)}>Revogar</button>}
      </div>)}
    </>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
  </section>;
}
