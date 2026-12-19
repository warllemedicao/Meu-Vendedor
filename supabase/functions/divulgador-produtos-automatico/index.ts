import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { secretMatches } from "../marketplace/_shared/credentials.ts";
import { isShopeeReviewer } from "../_shared/shopee-review.ts";
import { discoverCatalog } from "../_shared/shopee-storage/reader.ts";
import { importSyncedProductImage } from "../video-generation/_shared/product-image.ts";
import { analyzeFlowProduct } from "../campaign-content/_shared/flow-analysis.ts";
import { normalizeProductFacts } from "../campaign-content/_shared/product-facts.ts";
import { advance, terminal, canHideFailedProcess, type Job, type Services, type Store, type Selection } from "./_shared/orchestrator.ts";
import { scanCatalog, randomPosition, type Position } from "./_shared/catalog-selection.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = db.storage.from("mv-video-assets");
const table = "mv_auto_product_jobs";
const origin = "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
type Row = {id:string;user_id:string;phase:Job["phase"];version:number;state:Partial<Job>&{scanPosition?:Position;videoDeletedAt?:string};next_run_at:string;lease_id:string|null;lease_until:string|null;created_at:string;schedule_batch_id?:string|null;schedule_sequence?:number|null};
class Failure extends Error { constructor(readonly code:string, readonly status=503){super(code);} }
function ownerId(){return Deno.env.get("MV_PRIVATE_BROWSER_OWNER_USER_ID") ?? "";}
function jobFrom(row:Row):Job { return {...row.state,id:row.id,userId:row.user_id,phase:row.phase,version:row.version,nextRunAt:Date.parse(row.next_run_at)}; }
function checked<T>(result:{data:T;error:unknown}):T {if(result.error)throw new Failure("storage_unavailable");return result.data;}
function activeLease(row:Row){return Boolean(row.lease_id&&row.lease_until&&Date.parse(row.lease_until)>Date.now());}
function summary(row:Row){const j=jobFrom(row);return {canDeleteProcess:canHideFailedProcess(j,activeLease(row)),id:j.id,phase:j.phase,title:j.candidate?.title,affiliateUrl:j.affiliateUrl,failure:j.failure,observation:j.observation,createdAt:row.created_at,scheduled:Boolean(row.schedule_batch_id),sequence:row.schedule_sequence??null,videoReady:j.phase==="completed"&&j.outputId===j.id&&!row.state.videoDeletedAt};}
function serviceBase(){
 const base=new URL(Deno.env.get("MV_PRIVATE_BROWSER_URL")??"");
 if(base.protocol!=="https:"||base.pathname!=="/"||base.search||base.hash||base.username||base.password)throw new Failure("flow_not_configured");
 return base;
}
async function flow(job:Job,path:string,method:"GET"|"POST"="POST",payload?:unknown,timeout=30_000){
 const secret=Deno.env.get("MV_PRIVATE_BROWSER_SECRET")??"";
 if(secret.length<32)throw new Failure("flow_not_configured");
 const res=await fetch(new URL(path,serviceBase()),{method,headers:{"authorization":"Bearer "+secret,"x-mv-auto-job":job.id,"content-type":"application/json"},...(method==="POST"?{body:JSON.stringify(payload??{})}:{}),redirect:"error",signal:AbortSignal.timeout(timeout)});
 if(!res.ok){
   const upstream=await res.json().catch(()=>null) as {detail?:{beforeDispatch?:unknown;code?:unknown}}|null;
   const detail=upstream?.detail;
   // Only a structured, explicitly pre-dispatch rejection from the trusted
   // stage endpoint proves that no Generate click was attempted.
   if(path==="/session/stage"&&res.status===409&&detail?.beforeDispatch===true&&
      typeof detail.code==="string"&&/^(?:flow_[a-z_]{1,60}|prompt_field_not_unique|no_context)$/.test(detail.code))
      throw new Failure("stage_pre_dispatch_"+detail.code,409);
   throw new Failure("flow_request_failed",res.status);
 }
 return await res.json() as Record<string,unknown>;
}
async function marketplace(action:"open_product"|"generate_link",payload:Record<string,unknown>){
 const res=await fetch(url+"/functions/v1/marketplace",{method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"x-mv-auto-service":key,"content-type":"application/json"},body:JSON.stringify({action,platform:"shopee",...payload}),signal:AbortSignal.timeout(25_000)});
 const data=await res.json().catch(()=>({})) as {error?:{code?:unknown}}&Record<string,unknown>;
 const code=data?.error?.code;
 if(!res.ok)throw new Failure(typeof code==="string"&&["product_not_found","offer_expired","stale_product","operation_busy","not_connected"].includes(code)?code:"marketplace_unavailable",res.status);
 return data;
}
function ownedReference(job:Job,path:string){return path.startsWith(job.userId+"/inputs/auto-"+job.id+"-");}
async function cleanupReferences(job:Job){
 const paths=(job.referenceIds??[]).filter(path=>ownedReference(job,path));
 if(paths.length)await storage.remove(paths).catch(()=>null);
}
async function readImage(path:string,userId:string){
 if(!path.startsWith(userId+"/inputs/"))throw new Failure("reference_invalid");
 const {data,error}=await storage.download(path);
 if(error||!data||data.size<16||data.size>2_500_000)throw new Failure("reference_invalid");
 const bytes=new Uint8Array(await data.arrayBuffer());
 const mime=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"image/jpeg":
 [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b)?"image/png":
 new TextDecoder().decode(bytes.slice(0,4))==="RIFF"&&new TextDecoder().decode(bytes.slice(8,12))==="WEBP"?"image/webp":null;
 if(!mime)throw new Failure("reference_invalid");
 return {bytes,mime: mime as "image/jpeg"|"image/png"|"image/webp"};
}
function base64(bytes:Uint8Array){let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);}
async function manualSeen(userId:string,externalId:string){
 return Boolean(checked(await db.from("mv_auto_product_manual_history").select("external_id").eq("user_id",userId).eq("platform","shopee").eq("external_id",externalId).maybeSingle()));
}
async function selectProduct(job:Job,position:Position,onPosition:(next:Position)=>void):Promise<Selection>{
 // Do not select while the manually controlled Products Chrome is in use.
 const browser=await flow(job,"/session/automatic/reservation","GET");
 // A terminal database job cannot still own the isolated browser. Only release
 // after checking the exact previous owner; never take over a manual browser.
 if(typeof browser.owner==="string"&&uuid.test(browser.owner)&&browser.owner!==job.id){
   const stale=checked(await db.from(table).select("id,phase").eq("id",browser.owner).eq("user_id",job.userId).maybeSingle());
   if(stale&&["completed","failed"].includes(stale.phase)){
     try{await flow({...job,id:stale.id},"/session/automatic/release","POST",{},90_000);}catch{return {continue:true};}
   }else return {continue:true};
 }else if(browser.running===true||browser.busy===true)return {continue:true};
 const connection=checked(await db.from("mv_connections").select("id,status").eq("user_id",job.userId).eq("platform_id","shopee").maybeSingle());
 if(!connection||connection.status!=="connected")throw new Failure("shopee_not_connected");
 let selected:Selection=null;
 const result=await scanCatalog(position,(after,limit)=>discoverCatalog(connection.id,{term:"",categories:[],photoMode:null,description:false,technical:false,after:after?after.shop_id+":"+after.item_id:null,offset:0,limit}),async candidate=>{
   const externalId=candidate.shop_id+":"+candidate.item_id;
   const previous=checked(await db.from(table).select("id").eq("user_id",job.userId).eq("platform","shopee").eq("external_id",externalId).maybeSingle());
   if(previous||await manualSeen(job.userId,externalId))return false;
   let productId:unknown;
   try{productId=(await marketplace("open_product",{externalId})).id;}catch(e){if(e instanceof Failure&&["product_not_found","offer_expired"].includes(e.code))return false;throw e;}
   if(typeof productId!=="string"||!uuid.test(productId))throw new Failure("product_not_confirmed");
   const product=checked(await db.from("mv_products").select("id,title,platform_id,image_url,offer_ends_at").eq("id",productId).eq("user_id",job.userId).maybeSingle());
   if(!product||product.platform_id!=="shopee"||!product.image_url||product.offer_ends_at&&Date.parse(product.offer_ends_at)<=Date.now())return false;
   let temporaryPath:string|undefined;
   const remap=(path:string)=>path.replace("/inputs/","/inputs/auto-"+job.id+"-");
   try{
     const image=await importSyncedProductImage(job.userId,productId,{
       findProduct:async()=>({platformId:product.platform_id,imageUrl:product.image_url}),
       existing:async path=>{const {data}=await storage.download(remap(path));return data?new Uint8Array(await data.arrayBuffer()):null;},
       upload:async(path,bytes,mime)=>{const {error}=await storage.upload(remap(path),new Blob([new Uint8Array(bytes)],{type:mime}),{contentType:mime,upsert:false});if(error)throw error;},
     });
     temporaryPath=remap(image.path);
     await readImage(temporaryPath,job.userId);
     selected={candidate:{platform:"shopee",externalId,productId,title:product.title,active:true,available:true,imageValid:true},referenceIds:[temporaryPath]};
     return true;
   }catch(e){
     if(temporaryPath)await storage.remove([temporaryPath]).catch(()=>null);
     // Invalid/missing/unreachable image is not eligible. Storage errors must not
     // silently skip an entire catalog.
     if(e instanceof Failure&&e.code==="reference_invalid")return false;
     const code=(e as {code?:string})?.code;
     if(typeof code==="string"&&["product_image_missing","product_image_source_invalid","product_image_format_invalid","product_image_unavailable","product_image_too_large"].includes(code))return false;
     throw e;
   }
 },Math.random,4);
 if(result.kind==="continue"){onPosition(result.position);return {continue:true};}
 if(result.kind==="exhausted")return null;
 return selected;
}
async function runScheduledTick(){
 const owner=ownerId();
 if(uuid.test(owner)&&!isShopeeReviewer(owner)){
   // Schedule errors must not stop an existing manual or automatic job.
   try{checked(await db.rpc("mv_auto_product_schedule_tick",{p_user_id:owner}));}
   catch{console.warn("auto_product_schedule_tick_failed");}
 }
 await runOne();
}
function launchWorker(scheduled=false){
 const task=(scheduled?runScheduledTick():runOne()).catch(()=>console.warn("auto_product_worker_failed"));
 const runtime=(globalThis as unknown as {EdgeRuntime?:{waitUntil(p:Promise<unknown>):void}}).EdgeRuntime;
 if(runtime)runtime.waitUntil(task);
 return task;
}
async function runOne(){
 const lease=crypto.randomUUID();
 const rows=checked(await db.rpc("mv_auto_product_claim",{p_lease_id:lease})) as Row[];
 const row=rows?.[0];if(!row)return;
 let current=jobFrom(row), position=row.state.scanPosition??randomPosition();
 const store:Store={save:async(previous,change)=>{
   // A failure after an irreversible Generate must not deadlock the queue.
   // Persist recovery intent before closing; never issue another Generate.
   const next={...previous,...change,...(change.phase==="needs_review"?{phase:"monitoring" as const,recoveryPending:true}:{}),version:previous.version+1};
   const update=await db.from(table).update({phase:next.phase,version:next.version,state:{...next,scanPosition:position},external_id:next.candidate?.externalId??null,next_run_at:new Date(next.nextRunAt).toISOString(),updated_at:new Date().toISOString()}).eq("id",row.id).eq("lease_id",lease).eq("version",previous.version).gt("lease_until",new Date().toISOString()).select("*").maybeSingle();
   if(update.error||!update.data)throw new Failure("lease_or_reservation_lost");
   current=jobFrom(update.data as Row);
   return current;
 }};
 const services:Services={
   select:j=>selectProduct(j,position,next=>{position=next;}),
   link:async j=>{const result=await marketplace("generate_link",{productId:j.candidate!.productId});return typeof result.url==="string"?result.url:"";},
   analyze:async j=>{
     const image=await readImage(j.referenceIds![0],j.userId);
     const {facts,conflicts}=normalizeProductFacts({presentation:"voiceover"});
     const analysis=await analyzeFlowProduct(j.candidate!.title,image,{mode:"voiceover"},{writer:Deno.env.get("GROQ_API_KEY"),director:Deno.env.get("PROD_CAMPANHA_GEMINI_API_KEY")},fetch,{fatos:facts,conflitos:conflicts});
     return {prompt:analysis.flowPrompt};
   },
   start:async j=>{
     const reserved=await flow(j,"/session/automatic/claim");
     if(reserved.status==="busy")return "busy";
     if(reserved.status!=="reserved")throw new Failure("flow_reservation_failed");
     if(await manualSeen(j.userId,j.candidate!.externalId)){
       await flow(j,"/session/automatic/release");
       await cleanupReferences(j);
       return "product_already_divulged";
     }
     const started=await flow(j,"/session/start","POST",{purpose:"flow"},60_000).catch(()=>null);
     const readiness=await flow(j,"/session/ready","GET",undefined,20_000).catch(()=>null);
     if(readiness?.ready===true)return "ready";
     if(started?.stage==="flow_login_required")return "login_required";
     console.info("auto_product_editor_pending");
     return "not_ready";
   },
   generate:async j=>{
     const images=await Promise.all(j.referenceIds!.map(async path=>{const image=await readImage(path,j.userId);return {mime:image.mime,data:base64(image.bytes)};}));
     try{
       const staged=await flow(j,"/session/stage","POST",{prompt:j.prompt,images,imageRightsConfirmed:true,configureAndGenerate:true},120_000);
       if(staged.generationNotDispatched===true&&staged.generationStarted===false){
         console.info("auto_product_stage", "before_dispatch_inputs_unverified");
         return {beforeDispatchFailure:"stage_pre_dispatch_generation_inputs_unverified"};
       }
       const dispatched=staged.generationStarted===true&&staged.imagesSubmitted===images.length&&staged.referencesIncluded===true;
       console.info("auto_product_stage",dispatched?"click_dispatched":"dispatch_unconfirmed");
       return dispatched?"started":"unknown";
     }catch(e){
       if(e instanceof Failure&&e.code.startsWith("stage_pre_dispatch_")){
         console.info("auto_product_stage",e.code);return {beforeDispatchFailure:e.code};
       }
       console.info("auto_product_stage",e instanceof Failure?e.code:"dispatch_response_unavailable");
       return "unknown";
     }
   },
   observe:async j=>{
     const result=await flow(j,"/session/video/generated-ready","GET",undefined,30_000).catch(()=>null);
     const reason=typeof result?.reason==="string"&&/^[a-z_]{1,64}$/.test(result.reason)?result.reason:"flow_observation_unavailable";
     console.info("auto_product_observation",reason);
     return result?.ready===true?"ready":result?.failed===true?{state:"failed",reason}:result?{state:"pending",reason}:"unknown";
   },
   download:async j=>{
     const result=await flow(j,"/session/automatic/download","POST",{},60_000);
     return result.status==="download_completed"&&result.outputId===j.id&&Number(result.bytes)>16?j.id:"";
   },
   finalize:async j=>{await flow(j,"/session/automatic/release","POST",{requireOutput:true},60_000);await cleanupReferences(j);},
 };
 try{
   if(current.userId!==ownerId()||isShopeeReviewer(current.userId))throw new Failure("owner_not_authorized");
   if(!current.recoveryPending)current=await advance(current,store,services);
   if(current.recoveryPending){
     // Releasing is idempotent. If Modal is busy/unreachable, keep the job due
     // for recovery; do not clear the reservation or repeat generation.
     try{
       await flow(current,"/session/automatic/release","POST",{},90_000);
       await cleanupReferences(current);
       current=await store.save(current,{phase:"failed",recoveryPending:false});
     }catch{
       current=await store.save(current,{nextRunAt:Date.now()+60_000});
     }
     return;
   }
   if(current.phase==="failed"){
     if(["starting","ready_to_send"].includes(row.phase))await flow(current,"/session/automatic/release").catch(()=>null);
     await cleanupReferences(current);
   }
 }catch(e){
   const code=e instanceof Failure?e.code:"automatic_step_failed";
   console.warn("auto_product_step_failure",current.phase,code);
   // Do not retry side effects after the intent is durable. An interrupted
   // monitor can be reconciled later; ambiguous errors need explicit review.
   if(!terminal(current)){
     if(["sending","monitoring","downloading","finalizing"].includes(current.phase)){
       if(current.phase==="finalizing"&&current.outputId&& (current.finalizeRetries??0)<3){
         await store.save(current,{finalizeRetries:(current.finalizeRetries??0)+1,nextRunAt:Date.now()+60_000}).catch(()=>null);
       }else await store.save(current,{phase:"needs_review",failure:code}).catch(()=>null);
     }else if(code==="operation_busy"){
       await store.save(current,{nextRunAt:Date.now()+60_000}).catch(()=>null);
     }else{
       const releaseNeeded=["starting","ready_to_send"].includes(current.phase);
       let released=true;
       if(releaseNeeded)released=await flow(current,"/session/automatic/release").then(()=>true,()=>false);
       await store.save(current,{phase:released?"failed":"needs_review",failure:code}).catch(()=>null);
       if(released)await cleanupReferences(current);
     }
   }
 }finally{await db.from(table).update({lease_id:null,lease_until:null}).eq("id",row.id).eq("lease_id",lease);}
}

Deno.serve(async request=>{
 const headers={"Access-Control-Allow-Origin":request.headers.get("origin")==="http://localhost:3000"?"http://localhost:3000":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return reply({error:"method_not_allowed"},405);
 try{
   const text=await request.text();if(text.length>4000)return reply({error:"invalid_body"},400);
   const body=JSON.parse(text) as Record<string,unknown>;
   if(body.action==="tick"){
     if(!await secretMatches(request.headers.get("x-worker-secret"),Deno.env.get("MV_VIDEO_WORKER_SECRET")??""))return reply({error:"forbidden"},403);
     void launchWorker(true);
     return reply({accepted:true},202);
   }
   const token=request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
   if(!token)return reply({error:"unauthorized"},401);
   const {data:{user},error}=await db.auth.getUser(token);
   if(error||!user||!user.email_confirmed_at||user.id!==ownerId()||isShopeeReviewer(user.id))return reply({error:"forbidden"},403);
   if(body.action==="manual_complete"&&typeof body.productId==="string"&&uuid.test(body.productId)){
     const product=checked(await db.from("mv_products").select("external_id").eq("id",body.productId).eq("user_id",user.id).eq("platform_id","shopee").maybeSingle());
     if(!product||!/^\d{1,20}:\d{1,20}$/.test(product.external_id))return reply({error:"product_not_found"},404);
     checked(await db.from("mv_auto_product_manual_history").upsert({user_id:user.id,platform:"shopee",external_id:product.external_id},{onConflict:"user_id,platform,external_id",ignoreDuplicates:true}));
     return reply({recorded:true});
   }
   if(body.action==="schedule_save"){
     const rules=body.rules;
     if(typeof body.enabled!=="boolean"||!Array.isArray(rules)||rules.length>7||
       body.enabled&&(body.consent!==true||rules.length===0))return reply({error:"invalid_schedule"},400);
     const days=new Set<number>();
     for(const rule of rules){
       if(!rule||typeof rule!=="object"||!Number.isInteger(rule.day)||rule.day<0||rule.day>6||
          days.has(rule.day)||typeof rule.time!=="string"||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)||
          !Number.isInteger(rule.count)||rule.count<1||rule.count>20)return reply({error:"invalid_schedule"},400);
       days.add(rule.day);
     }
     checked(await db.rpc("mv_auto_product_schedule_save",{p_user_id:user.id,p_enabled:body.enabled,p_rules:rules}));
     return reply({schedule:{enabled:body.enabled,rules}});
   }
   if(body.action==="status"){
     const visible=()=>db.from(table).select("*").eq("user_id",user.id).is("state->>videoDeletedAt",null).order("created_at",{ascending:false}).order("id",{ascending:false});
     let rows:Row[],hasMore=false;
     if(body.history==="active"||body.history==="ready"||body.history==="failed"){
       const page=body.page??0;
       if(typeof page!=="number"||!Number.isSafeInteger(page)||page<0||page>100000)return reply({error:"invalid_page"},400);
       // Active/review tasks must remain available even while browsing old videos.
       rows=checked(await visible().not("phase","in","(completed,failed)")) as Row[];
       if(body.history!=="active"){
         const offset=page*6;
         const history=checked(await visible().eq("phase",body.history==="ready"?"completed":"failed").range(offset,offset+6)) as Row[];
         hasMore=history.length>6;
         rows.push(...history.slice(0,6));
       }
     }else{
       rows=checked(await visible().limit(30)) as Row[];
     }
     const cfg=checked(await db.from("mv_auto_product_schedules").select("enabled,rules").eq("user_id",user.id).maybeSingle()) as {enabled:boolean;rules:unknown[]}|null;
     const batch=checked(await db.from("mv_auto_product_batches").select("id,local_date,target,status").eq("user_id",user.id).order("local_date",{ascending:false}).limit(1).maybeSingle()) as {id:string;local_date:string;target:number;status:string}|null;
     let batchSummary=null;
     if(batch){
       const jobs=checked(await db.from(table).select("phase").eq("schedule_batch_id",batch.id).eq("user_id",user.id)) as {phase:string}[];
       batchSummary={date:batch.local_date,target:batch.target,status:batch.status,completed:jobs.filter(j=>j.phase==="completed").length};
     }
     return reply({jobs:rows.map(summary),hasMore,schedule:cfg??{enabled:false,rules:[]},batch:batchSummary});
   }
   if(body.action==="enqueue"){
     if(body.consent!==true||typeof body.requestId!=="string"||!uuid.test(body.requestId))return reply({error:"consent_required"},400);
     const prev=checked(await db.from(table).select("*").eq("user_id",user.id).eq("request_id",body.requestId).maybeSingle()) as Row|null;
     if(prev)return reply({job:summary(prev)});
     const active=checked(await db.from(table).select("*").eq("user_id",user.id).not("phase","in","(completed,failed)").maybeSingle()) as Row|null;
     if(active)return reply({job:summary(active),existing:true});
     const state={scanPosition:randomPosition()};
     const result=await db.from(table).insert({user_id:user.id,request_id:body.requestId,state}).select("*").single();
     if(result.error){
       const other=checked(await db.from(table).select("*").eq("user_id",user.id).not("phase","in","(completed,failed)").maybeSingle()) as Row|null;
       if(other)return reply({job:summary(other),existing:true});
       throw new Failure("storage_unavailable");
     }
     // Start the first stage now; the dedicated cron will resume persisted work.
     void launchWorker();
     return reply({job:summary(result.data as Row)},202);
   }
   if((body.action==="download"||body.action==="resolve"||body.action==="delete_process"||body.action==="delete_video")&&typeof body.jobId==="string"&&uuid.test(body.jobId)){
     const row=checked(await db.from(table).select("*").eq("id",body.jobId).eq("user_id",user.id).maybeSingle()) as Row|null;
     if(!row)return reply({error:"job_not_found"},404);
     const job=jobFrom(row);
     if(body.action==="delete_process"){
       if(body.confirm!==true)return reply({error:"confirmation_required"},400);
       if(!canHideFailedProcess(job,activeLease(row)))return reply({error:"job_not_deletable"},409);
       if(row.state.videoDeletedAt)return reply({deleted:true});
       // No confirmed MP4: only hide the process. Keep its reserved product
       // and batch accounting; do not call or interrupt a different Chrome job.
       const saved=checked(await db.from(table).update({state:{...row.state,videoDeletedAt:new Date().toISOString()},updated_at:new Date().toISOString()}).eq("id",row.id).eq("user_id",user.id).eq("phase","failed").eq("version",row.version).select("id").maybeSingle());
       if(!saved)throw new Failure("process_delete_unconfirmed");
       return reply({deleted:true});
     }
     if(body.action==="delete_video"){
       if(body.confirm!==true)return reply({error:"confirmation_required"},400);
       if(!["completed","failed"].includes(job.phase)||job.phase==="completed"&&job.outputId!==job.id)return reply({error:"job_not_deletable"},409);
       if(row.lease_id&&row.lease_until&&Date.parse(row.lease_until)>Date.now())return reply({error:"job_not_deletable"},409);
       if(row.state.videoDeletedAt)return reply({deleted:true});
       const result=await flow(job,"/session/automatic/delete","POST",{confirm:true},60_000);
       if(result.status!=="deleted"||result.outputId!==job.id)throw new Failure("video_delete_unconfirmed");
       const saved=checked(await db.from(table).update({state:{...row.state,videoDeletedAt:new Date().toISOString()},updated_at:new Date().toISOString()}).eq("id",row.id).eq("user_id",user.id).eq("phase",job.phase).eq("version",row.version).select("id").maybeSingle());
       if(!saved)throw new Failure("video_delete_unconfirmed");
       return reply({deleted:true});
     }
     if(body.action==="download"){
       if(job.phase!=="completed"||job.outputId!==job.id||row.state.videoDeletedAt)return reply({error:"video_not_ready"},409);
       const ticket=await flow(job,"/session/automatic/ticket","POST",{appOrigin:origin});
       if(typeof ticket.ticket!=="string"||! /^[A-Za-z0-9_-]{32,128}$/.test(ticket.ticket))throw new Failure("video_ticket_invalid");
       const video=new URL("/session/video/file",serviceBase());video.searchParams.set("ticket",ticket.ticket);
       return reply({downloadUrl:video.toString(),bytes:ticket.bytes});
     }
     if(job.phase!=="needs_review"||row.lease_id&&row.lease_until&&Date.parse(row.lease_until)>Date.now())return reply({error:"job_not_resolvable"},409);
     if(body.confirm!==true)return reply({error:"confirmation_required"},400);
     await flow(job,"/session/automatic/release");
     await cleanupReferences(job);
     const closed=checked(await db.from(table).update({phase:"failed",state:{...row.state,failure:"closed_by_owner"},version:row.version+1,lease_id:null,lease_until:null}).eq("id",row.id).eq("user_id",user.id).eq("phase","needs_review").eq("version",row.version).select("id").maybeSingle());
     if(!closed)return reply({error:"job_not_resolvable"},409);
     return reply({closed:true});
   }
   return reply({error:"invalid_action"},400);
 }catch(e){return reply({error:e instanceof Failure?e.code:"automatic_unavailable"},e instanceof Failure?e.status:503);}
});


