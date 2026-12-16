"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

type Job = {id:string;phase:string;title?:string;affiliateUrl?:string;failure?:string;createdAt:string;videoReady:boolean};
type Result = {jobs?:Job[];job?:Job;downloadUrl?:string;bytes?:number;error?:string};
const labels:Record<string,string>={
 selecting:"Selecionando produto",linking:"Gerando link",analyzing:"Criando e aprovando roteiro",
 starting:"Aguardando navegador de Produtos",ready_to_send:"Preparando geração",sending:"Enviando comando ao Flow",
 monitoring:"Aguardando vídeo",downloading:"Baixando vídeo",finalizing:"Finalizando",completed:"Divulgação pronta",
 failed:"Não concluído",needs_review:"Precisa de revisão",
};
const active=(j:Job)=>!["completed","failed","needs_review"].includes(j.phase);
const button="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
async function invoke(body:Record<string,unknown>):Promise<Result>{
 const client=getSupabase();if(!client)throw new Error("Entre na sua conta.");
 const {data,error}=await client.functions.invoke<Result>("divulgador-produtos-automatico",{body});
 if(error){
   let code="automatic_unavailable";
   if("context" in error&&error.context instanceof Response){try{code=(await error.context.clone().json()).error??code;}catch{}}
   throw new Error(code);
 }
 if(!data||data.error)throw new Error(data?.error??"automatic_unavailable");
 return data;
}
export function AutomaticProductPromotion(){
 const [jobs,setJobs]=useState<Job[]>([]),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const pending=useRef(false), requestId=useRef<string|null>(null);
 useEffect(()=>{
   let disposed=false, running=false;
   async function refresh(){
     if(running)return;running=true;
     try{const data=await invoke({action:"status"});if(!disposed){setJobs(data.jobs??[]);setAvailable(true);}}
     catch(e){if(!disposed&&e instanceof Error&&e.message==="forbidden")setAvailable(false);}
     finally{running=false;}
   }
   void refresh();const timer=setInterval(()=>void refresh(),15000);
   return()=>{disposed=true;clearInterval(timer);};
 },[]);
 async function enqueue(){
   if(pending.current)return;
   pending.current=true;setBusy(true);setMessage("");
   requestId.current??=crypto.randomUUID();
   try{
     const result=await invoke({action:"enqueue",requestId:requestId.current,consent:true});
     if(result.job){const job=result.job;setJobs(prev=>[job,...prev.filter(j=>j.id!==job.id)]);}
     requestId.current=null;setMessage("Solicitação registrada. Você pode fechar o aplicativo.");
   }catch{setMessage("Não foi possível confirmar a solicitação. Tente novamente; o mesmo pedido será consultado.");}
   finally{pending.current=false;setBusy(false);}
 }
 async function download(job:Job){
   if(pending.current)return;pending.current=true;setBusy(true);setMessage("");
   try{
     const result=await invoke({action:"download",jobId:job.id});
     const target=new URL(result.downloadUrl??"");
     if(target.protocol!=="https:"||target.pathname!=="/session/video/file"||!target.searchParams.has("ticket"))throw new Error("invalid_ticket");
     const response=await fetch(target.toString(),{cache:"no-store",mode:"cors"});
     if(!response.ok||response.headers.get("content-type")?.split(";")[0]!=="video/mp4")throw new Error("invalid_video");
     const blob=await response.blob();
     if(blob.size!==result.bytes||blob.size<16||String.fromCharCode(...new Uint8Array(await blob.slice(4,8).arrayBuffer()))!=="ftyp")throw new Error("invalid_video");
     const href=URL.createObjectURL(blob);const a=document.createElement("a");a.href=href;a.download="divulgacao-"+job.id+".mp4";a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
   }catch{setMessage("Não foi possível receber o vídeo. O arquivo continua vinculado à tarefa.");}
   finally{pending.current=false;setBusy(false);}
 }
 async function resolve(job:Job){
   if(pending.current||!window.confirm("Encerrar esta tarefa sem repetir a geração?"))return;
   pending.current=true;setBusy(true);
   try{await invoke({action:"resolve",jobId:job.id,confirm:true});setJobs(prev=>prev.map(item=>item.id===job.id?{...item,phase:"failed"}:item));}
   catch{setMessage("Não foi possível encerrar a tarefa. Aguarde e tente novamente.");}
   finally{pending.current=false;setBusy(false);}
 }
 if(!available)return null;
 const blocked=jobs.some(j=>active(j)||j.phase==="needs_review");
 return <section className="rounded-xl border border-border p-4 space-y-3" aria-label="Divulgador automático">
   <div className="flex flex-wrap items-center gap-3">
     <button type="button" disabled={busy||blocked} onClick={()=>void enqueue()} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Divulgador automático</button>
     <span className="text-xs text-muted">Inicia uma divulgação Shopee e autoriza o consumo de créditos do Flow. Você pode fechar o app.</span>
   </div>
   {message&&<p role="status" className="text-sm">{message}</p>}
   {jobs.length>0&&<div className="space-y-2" aria-label="Histórico de divulgações">
     {jobs.map(job=><div key={job.id} className="rounded-lg border border-border p-3 text-sm">
       <div className="flex flex-wrap justify-between gap-2"><strong>{job.title??"Produto aleatório"}</strong><span role={active(job)?"status":undefined}>{labels[job.phase]??job.phase}</span></div>
       {job.phase==="needs_review"&&<p className="text-xs mt-1 text-muted">A geração não será repetida automaticamente. Encerrar libera o navegador sem solicitar outro vídeo.</p>}
       {job.phase==="failed"&&<p className="text-xs mt-1 text-muted">{job.failure==="no_eligible_product"?"Nenhum produto elegível encontrado.":"Confira a conexão Shopee, as referências ou o status do Flow."}</p>}
       <div className="mt-2 flex flex-wrap items-center gap-2">
         {job.affiliateUrl&&<a className={button} href={job.affiliateUrl} target="_blank" rel="noopener noreferrer">Link de afiliado</a>}
         {job.videoReady&&<button className={button} disabled={busy} type="button" onClick={()=>void download(job)}>Baixar vídeo</button>}
         {job.phase==="needs_review"&&<button className={button} disabled={busy} type="button" onClick={()=>void resolve(job)}>Encerrar tarefa</button>}
       </div>
     </div>)}
   </div>}
 </section>;
}
