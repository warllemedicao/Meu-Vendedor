"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

type Job = {id:string;phase:string;title?:string;affiliateUrl?:string;failure?:string;observation?:string;createdAt:string;videoReady:boolean;canDeleteProcess?:boolean;scheduled?:boolean;sequence?:number|null};
type Rule={day:number;time:string;count:number};
type Schedule={enabled:boolean;rules:Rule[]};
type Batch={date:string;target:number;status:string;completed:number};
type HistoryFilter="active"|"ready"|"failed";
type Result = {jobs?:Job[];hasMore?:boolean;closed?:boolean;job?:Job;downloadUrl?:string;bytes?:number;deleted?:boolean;error?:string;schedule?:Schedule;batch?:Batch|null};
const labels:Record<string,string>={
 selecting:"Selecionando produto",linking:"Gerando link",analyzing:"Criando e aprovando roteiro",
 starting:"Aguardando navegador de Produtos",ready_to_send:"Preparando geração",sending:"Enviando comando ao Flow",
 monitoring:"Aguardando vídeo",downloading:"Baixando vídeo",finalizing:"Finalizando",completed:"Divulgação pronta",
 failed:"Não concluído",needs_review:"Precisa de revisão",
};
const active=(j:Job)=>!["completed","failed","needs_review"].includes(j.phase);
const button="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
const steps = ["Produto", "Link", "Prompt", "Navegador", "Vídeo", "Download"];
const stepByPhase:Record<string,number>={selecting:0,linking:1,analyzing:2,starting:3,ready_to_send:4,sending:4,monitoring:4,downloading:5,finalizing:5};
const phaseDetails:Record<string,string>={
 selecting:"Aguardando seleção e conferência do produto.",
 linking:"Aguardando confirmação do link de afiliado.",
 analyzing:"Aguardando o roteiro e a validação do prompt.",
 starting:"Aguardando navegador disponível. Se houver uma sessão manual aberta, a tarefa aguarda.",
 ready_to_send:"Navegador reservado. Aguardando envio das referências e do prompt.",
 sending:"Aguardando confirmação do comando de geração.",
 monitoring:"Aguardando o resultado do Flow; o tempo depende da plataforma.",
 downloading:"Aguardando a transferência do vídeo já gerado.",
 finalizing:"Aguardando gravação e confirmação do arquivo.",
};
const observationDetails:Record<string,string>={
 credit_recovery_in_progress:"Verificando a opção de 10 créditos e o saldo da conta.",
 credit_approval_pending:"Validando a aprovação de 10 créditos antes de gerar.",
 credit_economy_selected:"Opção econômica selecionada; aguardando a confirmação do Flow.",
 credit_economy_dispatch_unconfirmed:"A seleção de 10 créditos ainda não foi confirmada. Não será repetida automaticamente.",
 credit_approval_dispatch_unconfirmed:"O comando de aprovação foi tentado; o retorno do Flow ainda não foi confirmado.",
 credit_approval_dispatched:"Aprovação enviada; aguardando o vídeo confirmado pelo Flow.",
 credit_approval_unverified:"A aprovação dos créditos não foi confirmada. Verificando se há vídeo, sem repetir o comando.",
 credit_inspection_unavailable:"Não foi possível inspecionar os créditos; verificando o resultado sem repetir a geração.",
 credit_recovery_unverified:"Não foi possível confirmar a recuperação de créditos; aguardando o resultado.",
 generation_acceptance_unverified:"O Flow não confirmou que começou a gerar. Verificando o resultado sem repetir o comando.",
 generation_dispatch_unconfirmed:"O comando de geração foi tentado, mas não confirmado.",
 generation_click_dispatched:"Comando de geração enviado; aguardando confirmação do Flow.",
 generation_not_registered:"Nenhuma geração foi registrada pelo navegador. Reconciliando a tentativa.",
 gallery_not_visible:"A galeria do projeto ainda não está visível.",
 preview_not_openable:"Nova mídia detectada; aguardando o editor do vídeo.",
};
const failureDetails:Record<string,string>={
 no_eligible_product:"Nenhum produto elegível encontrado.",
 flow_editor_not_ready:"O Flow não confirmou que o campo de criação estava pronto. Nenhuma geração foi solicitada.",
 flow_credits_exhausted:"Nenhuma conta disponível possui créditos suficientes para a opção econômica.",
 flow_try_again:"O Flow informou erro na geração.",
 generation_reconciliation_expired:"O Flow não confirmou um vídeo dentro do prazo. Nenhum novo comando foi enviado automaticamente.",
 credit_approval_pending:"A aprovação de 10 créditos não foi confirmada dentro do prazo.",
 credit_confirmation_timed_out:"O Flow cancelou a geração por falta de confirmação, sem cobrança de créditos.",
 credit_approval_unverified:"O Flow não confirmou a aprovação de 10 créditos nem um vídeo pronto.",
 credit_economy_dispatch_unconfirmed:"Não foi possível confirmar a seleção da opção de 10 créditos.",
 credit_approval_dispatch_unconfirmed:"Não foi possível confirmar a aprovação dos créditos.",
 credit_inspection_unavailable:"O navegador não conseguiu inspecionar a aprovação dos créditos.",
 credit_recovery_unverified:"O robô não conseguiu confirmar a recuperação dos créditos.",
 generation_acceptance_unverified:"O Flow não confirmou que recebeu e iniciou a geração.",
 generation_dispatch_unconfirmed:"O robô não conseguiu confirmar o envio do comando de geração.",
 generation_not_registered:"O navegador não registrou uma geração e nenhum vídeo foi confirmado.",
};
function JobProgress({job,stale,lastChecked}:{job:Job;stale:boolean;lastChecked:number|null}){
 const step=stepByPhase[job.phase]??0;
 return <div className="mt-3 flex items-start gap-4">
   <div className="relative isolate aspect-[9/16] w-20 shrink-0 sm:w-24" aria-hidden="true">
     <div className="absolute inset-0 -z-10 translate-x-1.5 rotate-3 rounded-xl bg-slate-500/20 blur-[2px]" />
     <div className="absolute inset-0 -z-10 -translate-x-1.5 -rotate-3 rounded-xl bg-indigo-500/15 blur-[2px]" />
     <div className="absolute inset-0 overflow-hidden rounded-xl bg-slate-800 shadow-md">
       <div className={`absolute -inset-6 scale-110 blur-xl ${stale?"":"motion-safe:animate-pulse"}`} style={{background:"radial-gradient(ellipse at 28% 24%, #8396b7 0%, transparent 46%), radial-gradient(ellipse at 75% 72%, #695f88 0%, transparent 55%), linear-gradient(155deg, #303d50, #151d2c)"}} />
       <div className={`absolute -inset-4 blur-lg ${stale?"":"motion-safe:animate-pulse"}`} style={{background:"radial-gradient(ellipse at 58% 38%, rgba(226,232,240,.32), transparent 38%), radial-gradient(ellipse at 37% 83%, rgba(80,113,135,.48), transparent 45%)",animationDelay:"900ms",animationDuration:"3.5s"}} />
       <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-white/5" />
     </div>
     <div className="absolute inset-0 grid place-items-center">
       <div className="grid size-10 place-items-center rounded-full bg-slate-950/70 text-white">
         {stale?<span className="text-sm font-semibold">?</span>:<span className="size-5 rounded-full border-2 border-white/30 border-t-white motion-safe:animate-spin" />}
       </div>
     </div>
   </div>
   <div className="min-w-0 flex-1 space-y-2" role="status" aria-live="polite">
     <div className="text-sm font-semibold">{stale?"Última etapa conhecida: ":"Etapa registrada: "}{labels[job.phase]??job.phase}</div>
     <p className="text-xs text-muted">{stale?"Não foi possível atualizar o estado. A tarefa pode continuar no servidor.":(job.phase==="monitoring"&&job.observation?observationDetails[job.observation]:undefined)??phaseDetails[job.phase]??"Aguardando confirmação do servidor."}</p>
     <div className="grid grid-cols-3 gap-1 sm:grid-cols-6" aria-label="Etapas confirmadas">
       {steps.map((label,index)=><div key={label} aria-current={index===step?"step":undefined} className={`rounded-md border px-1 py-1.5 text-center text-[10px] leading-tight ${index<step?"border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400":index===step?"border-primary bg-primary/10 font-semibold text-primary":"border-border text-muted"}`}>
         <span className="block tabular-nums">{index<step?"✓":index+1}</span>{label}
       </div>)}
     </div>
     <p className="text-[11px] text-muted">Etapa {step+1} de {steps.length}{lastChecked?` · Consultado às ${new Date(lastChecked).toLocaleTimeString("pt-BR")}`:""}{!stale?" · O processamento continua mesmo com o app fechado.":""}</p>
   </div>
 </div>;
}
const weekdays=[{day:1,name:"Segunda-feira"},{day:2,name:"Terça-feira"},{day:3,name:"Quarta-feira"},{day:4,name:"Quinta-feira"},{day:5,name:"Sexta-feira"},{day:6,name:"Sábado"},{day:0,name:"Domingo"}];
function Programmer({schedule,batch,busy,onSave}:{schedule:Schedule;batch:Batch|null;busy:boolean;onSave:(schedule:Schedule)=>Promise<boolean>}){
 const [rules,setRules]=useState<Rule[]>(schedule.rules);
 const [enabled,setEnabled]=useState(schedule.enabled);
 const [consent,setConsent]=useState(false);
 const [notice,setNotice]=useState("");
 const batchLabels:Record<string,string>={active:"Em andamento",completed:"Concluído",failed:"Interrompido por falha",cancelled:"Pausado"};
 const valid=rules.length>0&&rules.every(rule=>/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)&&Number.isInteger(rule.count)&&rule.count>=1&&rule.count<=20);
 function toggle(day:number){setRules(prev=>prev.some(rule=>rule.day===day)?prev.filter(rule=>rule.day!==day):[...prev,{day,time:"08:00",count:1}]);}
 function edit(day:number,patch:Partial<Rule>){setRules(prev=>prev.map(rule=>rule.day===day?{...rule,...patch}:rule));}
 async function save(){
   setNotice("");
   const ok=await onSave({enabled,rules:!enabled&&!valid&&rules.length>0?schedule.rules:rules});
   if(ok){setConsent(false);setNotice(enabled?"Programação salva e ativada.":"Programação pausada; a geração em curso não será interrompida.");}
   else setNotice("Não foi possível salvar a programação. Tente novamente.");
 }
 return <details className="group rounded-xl border border-border bg-muted/5">
   <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3 [&::-webkit-details-marker]:hidden">
     <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">Programador semanal</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${schedule.enabled?"bg-emerald-500/10 text-emerald-600 dark:text-emerald-400":"bg-muted/10 text-muted"}`}>{schedule.enabled?"Ativo":"Pausado"}</span></div>
       <p className="mt-1 text-xs text-muted">{schedule.rules.length} {schedule.rules.length===1?"dia":"dias"} · {schedule.rules.reduce((sum,rule)=>sum+rule.count,0)} vídeos/semana · Brasília</p></div>
     <span aria-hidden="true" className="text-muted transition-transform group-open:rotate-180">⌄</span>
   </summary>
   <div className="space-y-3 border-t border-border p-3">
     <div className="flex items-center justify-between gap-2">
       <span className="text-xs font-medium">Dias de geração</span>
       <label className="flex cursor-pointer items-center gap-2 text-xs font-medium"><input type="checkbox" className="peer sr-only" checked={enabled} disabled={busy} onChange={e=>{setEnabled(e.target.checked);setConsent(false);}}/><span aria-hidden="true" className="relative h-5 w-9 rounded-full bg-slate-400/60 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:bg-emerald-600 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-disabled:opacity-50"/>{enabled?"Ativado":"Pausado"}</label>
     </div>
     <div className="grid grid-cols-7 gap-1.5">
       {weekdays.map(({day,name})=><button key={day} type="button" title={name} aria-label={name} aria-pressed={rules.some(rule=>rule.day===day)} disabled={busy} onClick={()=>toggle(day)} className={`rounded-lg border px-1 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${rules.some(rule=>rule.day===day)?"border-primary bg-primary/10 text-primary":"border-border text-muted hover:bg-muted/10"}`}>{name.slice(0,3)}</button>)}
     </div>
     {rules.length>0&&<div className="divide-y divide-border rounded-lg border border-border px-2">
       <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)_minmax(0,4rem)] gap-2 py-1.5 text-[11px] font-medium text-muted"><span>Dia</span><span>Início</span><span>Vídeos</span></div>
       {weekdays.map(({day,name})=>{
         const rule=rules.find(item=>item.day===day);
         if(!rule)return null;
         return <div key={day} className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)_minmax(0,4rem)] items-center gap-2 py-1.5">
           <span className="truncate text-xs" title={name}>{name}</span>
           <input type="time" aria-label={`Horário de ${name}`} value={rule.time} onChange={e=>edit(day,{time:e.target.value})} disabled={busy} className="min-w-0 w-full rounded-md border border-border bg-transparent px-1.5 py-1.5 text-xs text-foreground"/>
           <input type="number" aria-label={`Vídeos de ${name}`} min={1} max={20} value={Number.isFinite(rule.count)?rule.count:""} onChange={e=>edit(day,{count:e.target.valueAsNumber})} disabled={busy} className="min-w-0 w-full rounded-md border border-border bg-transparent px-1.5 py-1.5 text-xs text-foreground"/>
         </div>;
       })}
     </div>}
     <p className="text-xs text-muted">Um vídeo por vez, mesmo com o app fechado. Uma falha isolada pode ser recuperada; falhas consecutivas ou bloqueios interrompem o lote. No dia da ativação, escolha um horário futuro.</p>
     {enabled&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>Autorizo as gerações programadas e o consumo de créditos do Flow.</label>}
     <div className="flex flex-wrap items-center justify-between gap-2">
       <span className="text-[11px] text-muted">Horário de Brasília. Pausar não interrompe o vídeo em curso.</span>
       <button type="button" className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" disabled={busy||(enabled&&(!valid||!consent))} onClick={()=>void save()}>{enabled?"Salvar e ativar":"Salvar e pausar"}</button>
     </div>
     {notice&&<p role="status" className="text-xs">{notice}</p>}
     {batch&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2 py-2 text-xs"><span><strong>Último lote</strong> · {batch.date.split("-").reverse().join("/")} · {batchLabels[batch.status]??batch.status}</span><span className="font-semibold tabular-nums">{batch.completed}/{batch.target} vídeos</span><div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-400/20"><div className="h-full rounded-full bg-emerald-500" style={{width:`${batch.target>0?Math.min(100,batch.completed/batch.target*100):0}%`}}/></div></div>}
   </div>
 </details>;
}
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
 const [filter,setFilter]=useState<HistoryFilter>("active"),[page,setPage]=useState(0),[hasMore,setHasMore]=useState(false),[loadedKey,setLoadedKey]=useState(""),[refreshId,setRefreshId]=useState(0);
 const historyKey=filter+":"+page;
 const pending=useRef(false), requestId=useRef<string|null>(null), mutation=useRef(0);
 const [schedule,setSchedule]=useState<Schedule|null>(null),[batch,setBatch]=useState<Batch|null>(null);
 const [statusStale,setStatusStale]=useState(false),[lastChecked,setLastChecked]=useState<number|null>(null);
 useEffect(()=>{
   let disposed=false, running=false, hasActive=false;
   let timer:ReturnType<typeof setTimeout>|undefined;
   async function refresh(){
     if(disposed||running)return;
     if(timer)clearTimeout(timer);
     running=true;const revision=mutation.current;
     try{
       const data=await invoke({action:"status",history:filter,page});
       if(!disposed&&revision===mutation.current&&!pending.current){
         const current=data.jobs??[];hasActive=current.some(active);
         setJobs(current);setHasMore(data.hasMore===true);setLoadedKey(historyKey);if(data.schedule)setSchedule(data.schedule);setBatch(data.batch??null);setAvailable(true);setStatusStale(false);setLastChecked(Date.now());
       }
     }
     catch(e){
       if(!disposed&&revision===mutation.current){
         if(e instanceof Error&&e.message==="forbidden")setAvailable(false);
         setStatusStale(true);
       }
     }
     finally{
       running=false;
       if(!disposed)timer=setTimeout(()=>void refresh(),document.hidden?30000:hasActive?5000:10000);
     }
   }
   const onVisible=()=>{if(!document.hidden)void refresh();};
   void refresh();window.addEventListener("focus",onVisible);document.addEventListener("visibilitychange",onVisible);
   return()=>{disposed=true;if(timer)clearTimeout(timer);window.removeEventListener("focus",onVisible);document.removeEventListener("visibilitychange",onVisible);};
 },[filter,page,historyKey,refreshId]);
 function selectFilter(value:HistoryFilter){setFilter(value);setPage(0);}
 async function enqueue(){
   if(pending.current)return;
   pending.current=true;mutation.current++;setBusy(true);setMessage("");
   requestId.current??=crypto.randomUUID();
   try{
     const result=await invoke({action:"enqueue",requestId:requestId.current,consent:true});
     if(result.job){const job=result.job;setJobs(prev=>[job,...prev.filter(j=>j.id!==job.id)]);}
     requestId.current=null;selectFilter("active");setRefreshId(id=>id+1);setStatusStale(false);setLastChecked(Date.now());setMessage("Solicitação registrada. Continue acompanhando aqui ou feche o app; o servidor mantém a tarefa.");
   }catch{setMessage("Não foi possível confirmar a solicitação. Tente novamente; o mesmo pedido será consultado.");}
   finally{mutation.current++;pending.current=false;setBusy(false);}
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
 async function deleteVideo(job:Job){
   const processOnly=job.phase==="failed"&&job.canDeleteProcess===true;
   const prompt=processOnly?"Excluir este processo não concluído da lista? O registro técnico será preservado para evitar repetir o produto. Nenhum vídeo será apagado.":job.phase==="needs_review"?"Encerrar esta tarefa sem repetir a geração, remover qualquer vídeo armazenado e ocultar a divulgação?":"Excluir definitivamente esta divulgação e qualquer vídeo armazenado? O histórico do produto será preservado para evitar repetir a divulgação.";
   if(pending.current||!window.confirm(prompt))return;
   pending.current=true;mutation.current++;setBusy(true);setMessage("");
   try{
     if(job.phase==="needs_review"){
       const closed=await invoke({action:"resolve",jobId:job.id,confirm:true});
       if(closed.closed!==true)throw new Error("job_not_resolvable");
       setJobs(prev=>prev.map(item=>item.id===job.id?{...item,phase:"failed"}:item));
     }
     const result=await invoke({action:processOnly?"delete_process":"delete_video",jobId:job.id,confirm:true});
     if(result.deleted!==true)throw new Error("video_delete_unconfirmed");
     setJobs(prev=>prev.filter(item=>item.id!==job.id));setMessage(processOnly?"Processo excluído.":job.phase==="completed"?"Vídeo excluído.":"Divulgação excluída.");
     setPage(0);setRefreshId(id=>id+1);
   }catch{setMessage(processOnly?"Não foi possível excluir o processo. Atualize o histórico e tente novamente.":"Não foi possível confirmar a exclusão. Encerre o navegador de Produtos e aguarde a geração atual, se houver, antes de tentar novamente.");setRefreshId(id=>id+1);}
   finally{mutation.current++;pending.current=false;setBusy(false);}
 }
 async function resolve(job:Job){
   if(pending.current||!window.confirm("Encerrar esta tarefa sem repetir a geração?"))return;
   pending.current=true;mutation.current++;setBusy(true);
   try{const result=await invoke({action:"resolve",jobId:job.id,confirm:true});if(result.closed!==true)throw new Error("job_not_resolvable");setJobs(prev=>prev.map(item=>item.id===job.id?{...item,phase:"failed"}:item));}
   catch{setMessage("Não foi possível encerrar a tarefa. Aguarde e tente novamente.");}
   finally{mutation.current++;pending.current=false;setBusy(false);}
 }
 async function saveSchedule(value:Schedule){
   if(pending.current)return false;
   pending.current=true;mutation.current++;setBusy(true);
   try{const result=await invoke({action:"schedule_save",...value,consent:value.enabled});
     if(!result.schedule)return false;
     setSchedule(result.schedule);return true;
   }catch{return false;}
   finally{mutation.current++;pending.current=false;setBusy(false);}
 }
 if(!available)return null;
 const blocked=jobs.some(j=>active(j)||j.phase==="needs_review");
 const review=jobs.some(j=>j.phase==="needs_review");
 const loadingHistory=loadedKey!==historyKey;
 const visibleJobs=jobs.filter(j=>filter==="active"?active(j):filter==="ready"?j.phase==="completed":j.phase==="failed"||j.phase==="needs_review");
 const filters:{value:HistoryFilter;label:string}[]=[{value:"active",label:"Em andamento"},{value:"ready",label:"Prontos"},{value:"failed",label:"Não concluídos"}];
 return <section className="rounded-xl border border-border p-4 space-y-3" aria-label="Divulgador automático">
   <div className="flex flex-wrap items-center gap-3">
     <button type="button" disabled={busy||blocked||statusStale} onClick={()=>void enqueue()} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Divulgador automático</button>
     <span className="text-xs text-muted">Inicia uma divulgação Shopee e autoriza o consumo de créditos do Flow.</span>
   </div>
   {schedule&&<Programmer schedule={schedule} batch={batch} busy={busy} onSave={saveSchedule}/>}
   {message&&<p role="status" className="text-sm">{message}</p>}
   {statusStale&&<p role="status" className="text-xs text-amber-600 dark:text-amber-400">Estado não atualizado. Mantendo o último resultado confirmado pelo servidor.</p>}
   <div className="space-y-2" aria-label="Histórico de divulgações">
     <div className="grid grid-cols-3 gap-1 rounded-lg border border-border p-1" role="group" aria-label="Filtrar divulgações">
       {filters.map(item=><button key={item.value} type="button" onClick={()=>selectFilter(item.value)} aria-pressed={filter===item.value} className={`rounded-md px-1.5 py-2 text-xs font-medium transition-colors ${filter===item.value?"bg-primary/10 text-primary":"text-muted hover:bg-muted/10"}`}>{item.label}{item.value==="failed"&&review&&<span className="ml-1 text-amber-600" aria-label="Precisa de revisão">●</span>}</button>)}
     </div>
     {review&&filter!=="failed"&&<button type="button" onClick={()=>selectFilter("failed")} className="text-xs font-medium text-amber-600 dark:text-amber-400">Uma divulgação precisa de revisão. Ver tarefa.</button>}
     {loadingHistory?<p role="status" className="py-2 text-xs text-muted">Carregando divulgações…</p>:visibleJobs.length===0?<p className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-xs text-muted">{filter==="active"?"Nenhuma geração em andamento.":filter==="ready"?"Nenhum vídeo pronto nesta página.":"Nenhuma divulgação não concluída nesta página."}</p>:visibleJobs.map(job=><div key={job.id} className="rounded-lg border border-border p-3 text-sm">
       <div className="flex flex-wrap justify-between gap-2"><strong>{job.title??"Produto aleatório"}{job.scheduled&&<span className="ml-2 text-xs font-normal text-muted">Programado{job.sequence?` #${job.sequence}`:""}</span>}</strong>{!active(job)&&<span>{labels[job.phase]??job.phase}</span>}</div>
       {active(job)&&<JobProgress job={job} stale={statusStale} lastChecked={lastChecked}/>}
       {job.phase==="needs_review"&&<p className="text-xs mt-1 text-muted">A geração não será repetida automaticamente. Encerrar libera o navegador sem solicitar outro vídeo.</p>}
       {job.phase==="failed"&&<p className="text-xs mt-1 text-muted">{failureDetails[job.failure??""]??"Confira a conexão Shopee, as referências ou o status do Flow."}</p>}
       <div className="mt-2 flex flex-wrap items-center gap-2">
         {job.affiliateUrl&&<a className={button} href={job.affiliateUrl} target="_blank" rel="noopener noreferrer">Link de afiliado</a>}
         {job.videoReady&&<button className={button} disabled={busy} type="button" onClick={()=>void download(job)}>Baixar vídeo</button>}
         {(job.videoReady||job.phase==="failed"||job.phase==="needs_review")&&<button className={`${button} text-red-600 dark:text-red-400`} disabled={busy||(!job.canDeleteProcess&&(jobs.some(active)||(review&&job.phase!=="needs_review")))} type="button" onClick={()=>void deleteVideo(job)}>{job.phase==="completed"?"Excluir vídeo":job.phase==="needs_review"?"Encerrar e excluir":"Excluir processo"}</button>}
         {job.phase==="needs_review"&&<button className={button} disabled={busy} type="button" onClick={()=>void resolve(job)}>Encerrar tarefa</button>}
       </div>
     </div>)}
     {filter!=="active"&&(page>0||hasMore)&&<div className="flex items-center justify-between gap-2 text-xs"><button className={button} type="button" disabled={busy||loadingHistory||page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><span className="text-muted">Página {page+1}</span><button className={button} type="button" disabled={busy||loadingHistory||!hasMore} onClick={()=>setPage(p=>p+1)}>Próxima</button></div>}
   </div>
 </section>;
}

