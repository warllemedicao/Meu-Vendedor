"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

// This bridge is intentionally separate from Historia Flow and the legacy
// GitHub/Modal emulator. Only job creation and safe status polling happen here.
type Device = { id:string; name:string; last_seen_at:string|null };
type Job = {id:string;status:string;error_code?:string|null}|null;
type Props={projectId:string;sceneNumber:number;prompt:string;imagePaths:string[]};
const hint="text-xs text-muted";
const button="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold disabled:opacity-40";

async function request<T>(action:string, payload:Record<string,unknown>={}):Promise<T>{
  const client=getSupabase();
  if(!client) throw Error("Supabase indisponível.");
  const {data:{session}}=await client.auth.getSession();
  if(!session) throw Error("Faça login no Meu Vendedor.");
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if(!base||!apikey) throw Error("Configuração do Supabase indisponível.");
  const response=await fetch(base+"/functions/v1/story-automate-bridge",{
    method:"POST",cache:"no-store",
    headers:{"Authorization":"Bearer "+session.access_token,apikey,
      "Content-Type":"application/json"},
    body:JSON.stringify({action,...payload}),
    signal:AbortSignal.timeout(30000),
  });
  const data=await response.json().catch(()=>({})) as Record<string,unknown>;
  if(!response.ok) {
    const code=typeof data.error==="string"?data.error:"http_"+response.status;
    throw Error(({
      scene_already_queued:"Esta cena já está na fila do celular.",
      invalid_owned_image_path:"A imagem selecionada não pertence à conta.",
      image_unavailable:"Imagem não encontrada no Supabase.",
      device_or_project_unavailable:"Celular ou história não encontrado.",
      service_unavailable:"Não foi possível acessar a fila do Automate.",
    } as Record<string,string>)[code]||"Erro na fila: "+code);
  }
  return data as T;
}

export function StoryAutomateBridge({projectId,sceneNumber,prompt,imagePaths}:Props){
  const [devices,setDevices]=useState<Device[]>([]);
  const [selected,setSelected]=useState("");
  const [secret,setSecret]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [job,setJob]=useState<Job>(null);
  const [showSetup,setShowSetup]=useState(false);
  const endpoint=(process.env.NEXT_PUBLIC_SUPABASE_URL||"")+"/functions/v1/story-automate-bridge";

  const refresh=useCallback(async()=>{
    const data=await request<{devices:Device[]}>("devices");
    const available=data.devices||[];
    setDevices(available);
    setSelected(old=>available.some(d=>d.id===old)?old:(available[0]?.id||""));
  },[]);
  useEffect(()=>{void refresh().catch(()=>{});},[refresh]);
  useEffect(()=>{
    if(!projectId||!sceneNumber) return;
    let alive=true;
    async function check(){
      try{
        const data=await request<{job:Job}>("status",{project_id:projectId,scene_number:sceneNumber});
        if(alive)setJob(data.job);
      }catch{/* Status is informational; never restart generation from polling. */}
    }
    void check();
    const timer=setInterval(()=>{void check();},12000);
    return ()=>{alive=false;clearInterval(timer);};
  },[projectId,sceneNumber]);

  async function register(){
    if(busy)return;
    setBusy(true);setError("");setSecret("");
    try{
      const response=await request<{device:Device;device_token:string}>("register",{name:"Celular Automate"});
      setSecret(response.device_token);
      setShowSetup(true);
      await refresh();
      setSelected(response.device.id);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível vincular.");}
    finally{setBusy(false);}
  }
  async function enqueue(){
    if(busy||!selected)return;
    setBusy(true);setError("");
    try{
      const images=imagePaths.slice(0,3);
      if(!images.length)throw Error("Selecione pelo menos uma imagem da cena.");
      if(!prompt.trim()||[...prompt].length>900)throw Error("O prompt deve ter até 900 caracteres.");
      const data=await request<{job:Job}>("enqueue",{
        device_id:selected,project_id:projectId,scene_number:sceneNumber,
        prompt:prompt.trim(),image_paths:images});
      setJob(data.job);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível enviar.");}
    finally{setBusy(false);}
  }
  const pending=job && ["queued","claimed"].includes(job.status);
  return <div className="rounded-xl border border-border bg-surface p-3 space-y-2"
      aria-label="Celular físico Automate">
    <div className="flex items-center gap-2">
      <button type="button" className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-40"
        disabled={!selected||!!pending||busy||!imagePaths.length||!prompt.trim()}
        onClick={()=>void enqueue()}>{busy?"Aguarde...":"GERAR"}</button>
      <span className={hint}>Celular físico • Automate</span>
    </div>
    {devices.length>0 && <label className="block text-xs">Celular de destino
      <select className="mt-1 block w-full rounded-lg border border-border bg-background p-2"
        value={selected} onChange={e=>setSelected(e.target.value)}>
        {devices.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
    </label>}
    {job && <p className={hint} role="status">{
      ({queued:"Cena enviada; aguardando o celular.",
        claimed:"Celular recebeu a tarefa; aguardando confirmação das imagens.",
        downloaded:"Imagens baixadas no celular. A automação do YouTube Create é a próxima etapa.",
        failed:"Falha no celular: "+(job.error_code||"não identificada"),
        cancelled:"Tarefa cancelada."} as Record<string,string>)[job.status]||"Status: "+job.status
      }</p>}
    {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
    <details open={showSetup} onToggle={e=>setShowSetup(e.currentTarget.open)}
      className="rounded-lg border border-border p-2 text-xs">
      <summary className="cursor-pointer">Configurar celular Automate</summary>
      <div className="mt-2 space-y-2">
        <p className={hint}>Crie um acesso exclusivo para o seu celular. Configure o Automate para consultar a fila pela URL abaixo.</p>
        <button type="button" className={button} disabled={busy} onClick={()=>void register()}>
          Criar acesso do celular
        </button>
        <label className="block">Endereço da fila
          <input className="mt-1 w-full rounded-lg border border-border bg-background p-2"
            value={endpoint+"?action=poll"} readOnly aria-label="Endereço da fila Automate"/>
        </label>
        {secret && <div className="space-y-1">
          <p className="font-semibold">Token do celular (exibido uma única vez)</p>
          <input type="text" readOnly value={secret}
            className="w-full rounded-lg border border-border bg-background p-2" aria-label="Token do Automate"/>
          <button type="button" className={button} onClick={()=>void navigator.clipboard.writeText(secret)}>
            Copiar token
          </button>
          <p className={hint}>No Automate, use o cabeçalho X-Device-Token. Não publique este token nem coloque-o na URL.</p>
          <button type="button" className={button} onClick={()=>setSecret("")}>Ocultar token</button>
        </div>}
        <button type="button" className={button} onClick={()=>void refresh().catch(()=>setError("Falha ao consultar os celulares."))}>
          Atualizar celulares
        </button>
      </div>
    </details>
  </div>;
}
