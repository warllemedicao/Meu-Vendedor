// Separate physical-Android Automate bridge for Histórias. Never touches Flow.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.10";
const BASE = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SITE = Deno.env.get("MV_APP_ORIGIN") || "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const JOB_STATES = ["queued","claimed","downloaded","failed","cancelled"];
type Dict = Record<string,unknown>;
const record = (v:unknown):v is Dict => !!v && typeof v==="object" && !Array.isArray(v);
const uuid = (x:unknown):x is string => typeof x==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const hex = (b:Uint8Array)=>[...b].map(x=>x.toString(16).padStart(2,"0")).join("");
async function digest(s:string):Promise<string>{
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));
}
function cors(req:Request){
  const origin=req.headers.get("origin");
  const allowed=origin && (origin===SITE || origin==="http://localhost:3000" ||
    origin==="https://meu-vendedor.warllemedicao.workers.dev");
  return {"Access-Control-Allow-Origin":allowed?origin!:"null",
    "Access-Control-Allow-Methods":"GET,POST,OPTIONS",
    "Access-Control-Allow-Headers":"authorization,apikey,content-type,x-device-token",
    "Cache-Control":"no-store","Vary":"Origin"};
}
function result(req:Request,data:unknown,status=200):Response{
  return new Response(status===204?null:JSON.stringify(data),{status,headers:{...cors(req),"Content-Type":"application/json; charset=utf-8"}});
}
async function owner(req:Request,anon:ReturnType<typeof createClient>) {
  const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!token) return null;
  const {data,error}=await anon.auth.getUser(token);
  return !error && data.user ? data.user.id : null;
}
async function device(req:Request, db:ReturnType<typeof createClient>){
  const token=req.headers.get("X-Device-Token") || "";
  if(!/^mvauto_[a-f0-9]{64}$/.test(token)) return null;
  const hash=await digest(token);
  const {data,error}=await db.from("mv_story_automate_devices")
    .select("id,user_id,name").eq("token_hash",hash).is("revoked_at",null).maybeSingle();
  return !error?data:null;
}
async function signed(db:ReturnType<typeof createClient>,paths:string[], userId:string, seconds:number){
  const images=[];
  for(let i=0;i<paths.length;i++){
    const path=paths[i];
    if(!path.startsWith(userId+"/") || path.includes("..") || !/\.(?:png|jpe?g|webp)$/i.test(path))
      throw Error("invalid_owned_image_path");
    const {data,error}=await db.storage.from("mv-story-images").createSignedUrl(path,seconds);
    if(error || !data?.signedUrl) throw Error("image_unavailable");
    const extension=path.split(".").at(-1)?.toLowerCase()==="jpeg"?"jpg":path.split(".").at(-1)?.toLowerCase();
    images.push({index:i+1,name:"mv_story_"+(i+1)+"."+extension,url:data.signedUrl});
  }
  return images;
}
Deno.serve(async (req:Request)=>{
  if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors(req)});
  if(!["GET","POST"].includes(req.method)) return result(req,{error:"method_not_allowed"},405);
  if(!BASE || !ANON || !SERVICE) return result(req,{error:"server_not_configured"},503);
  const db=createClient(BASE,SERVICE,{auth:{persistSession:false,autoRefreshToken:false}});
  const anon=createClient(BASE,ANON,{auth:{persistSession:false,autoRefreshToken:false}});
  try{
    const action=req.method==="GET"?new URL(req.url).searchParams.get("action"):
      (await req.json().catch(()=>null) as unknown);
    const body=req.method==="POST" && record(action)?action as Dict:{};
    const operation=req.method==="GET"?action:body.action;
    if(operation==="poll"){
      const dev=await device(req,db);
      if(!dev) return result(req,{error:"device_unauthorized"},401);
      await db.from("mv_story_automate_devices").update({last_seen_at:new Date().toISOString()}).eq("id",dev.id);
      // Re-serve the same claimed job after network failure: never dispatch two jobs.
      const {data:claimed,error:ce}=await db.from("mv_story_automate_jobs").select("*")
        .eq("device_id",dev.id).eq("status","claimed").order("claimed_at",{ascending:true}).limit(1);
      if(ce) throw Error("db_unavailable");
      let job=claimed?.[0]||null;
      if(!job){
        const {data:queued,error:qe}=await db.from("mv_story_automate_jobs").select("*")
          .eq("device_id",dev.id).eq("status","queued").order("created_at",{ascending:true}).limit(1);
        if(qe) throw Error("db_unavailable");
        if(!queued?.length) return result(req,{job:null});
        const {data:locked,error:le}=await db.from("mv_story_automate_jobs")
          .update({status:"claimed",claimed_at:new Date().toISOString(),updated_at:new Date().toISOString()})
          .eq("id",queued[0].id).eq("status","queued").select("*").maybeSingle();
        if(le) throw Error("db_unavailable");
        job=locked;
        if(!job) return result(req,{job:null});
      }
      const images=await signed(db,job.image_paths,dev.user_id,600);
      return result(req,{job:{id:job.id,project_id:job.project_id,scene_number:job.scene_number,
        prompt:job.prompt,images,folder:"Download/MeuVendedor/"+job.id,expires_in_seconds:600}});
    }
    if(operation==="ack"){
      const dev=await device(req,db);
      if(!dev) return result(req,{error:"device_unauthorized"},401);
      if(!uuid(body.job_id) || !["downloaded","failed"].includes(String(body.status)))
        return result(req,{error:"invalid_ack"},400);
      const code=body.status==="failed" && typeof body.error_code==="string" &&
        /^[a-z0-9_]{1,50}$/.test(body.error_code)?body.error_code:null;
      const {data,error}=await db.from("mv_story_automate_jobs")
        .update({status:body.status,error_code:code,updated_at:new Date().toISOString()})
        .eq("id",body.job_id).eq("device_id",dev.id).eq("status","claimed")
        .select("id,status").maybeSingle();
      if(error) throw Error("db_unavailable");
      return result(req,{ok:!!data,job:data});
    }
    const uid=await owner(req,anon);
    if(!uid) return result(req,{error:"unauthorized"},401);
    if(operation==="register"){
      const name=typeof body.name==="string"?body.name.trim().slice(0,80):"Automate Android";
      if(!name) return result(req,{error:"invalid_device_name"},400);
      const token="mvauto_"+hex(crypto.getRandomValues(new Uint8Array(32)));
      const {data,error}=await db.from("mv_story_automate_devices")
        .insert({user_id:uid,name,token_hash:await digest(token)})
        .select("id,name").single();
      if(error) throw Error("db_unavailable");
      return result(req,{device:data,device_token:token,note:"Exibido somente nesta resposta. Guarde no Automate."},201);
    }
    if(operation==="devices"){
      const {data,error}=await db.from("mv_story_automate_devices")
        .select("id,name,last_seen_at,created_at").eq("user_id",uid).is("revoked_at",null)
        .order("created_at",{ascending:false}).limit(10);
      if(error) throw Error("db_unavailable");
      return result(req,{devices:data});
    }
    if(operation==="revoke"){
      if(!uuid(body.device_id)) return result(req,{error:"invalid_device"},400);
      const {error}=await db.from("mv_story_automate_devices").update({revoked_at:new Date().toISOString()})
        .eq("id",body.device_id).eq("user_id",uid);
      if(error) throw Error("db_unavailable");
      return result(req,{ok:true});
    }
    if(operation==="enqueue"){
      if(!uuid(body.device_id)||!uuid(body.project_id)||
        !Number.isInteger(body.scene_number)||Number(body.scene_number)<1||Number(body.scene_number)>12||
        typeof body.prompt!=="string"||[...body.prompt].length<1||[...body.prompt].length>900||
        !Array.isArray(body.image_paths)||body.image_paths.length<1||body.image_paths.length>3||
        !body.image_paths.every((p:unknown)=>typeof p==="string" && p.length<500))
        return result(req,{error:"invalid_scene"},400);
      const {data:dev}=await db.from("mv_story_automate_devices").select("id")
        .eq("id",body.device_id).eq("user_id",uid).is("revoked_at",null).maybeSingle();
      const {data:proj}=await db.from("mv_story_projects").select("id")
        .eq("id",body.project_id).eq("user_id",uid).maybeSingle();
      if(!dev||!proj) return result(req,{error:"device_or_project_unavailable"},404);
      const paths=body.image_paths as string[];
      // Ownership + storage URL validation happen before creating a queue item.
      await signed(db,paths,uid,60);
      const {data,error}=await db.from("mv_story_automate_jobs")
        .insert({user_id:uid,device_id:dev.id,project_id:proj.id,scene_number:body.scene_number,
          prompt:body.prompt,image_paths:paths,status:"queued"})
        .select("id,status,created_at").single();
      if(error?.code==="23505") return result(req,{error:"scene_already_queued"},409);
      if(error) throw Error("db_unavailable");
      return result(req,{job:data},201);
    }
    if(operation==="status"){
      const {data,error}=await db.from("mv_story_automate_jobs")
        .select("id,device_id,project_id,scene_number,status,error_code,created_at,updated_at")
        .eq("user_id",uid).eq("project_id",body.project_id)
        .eq("scene_number",body.scene_number).order("created_at",{ascending:false}).limit(1);
      if(error) throw Error("db_unavailable");
      return result(req,{job:data?.[0]||null});
    }
    return result(req,{error:"unknown_action"},400);
  }catch(error){
    const code=error instanceof Error?error.message:"unknown";
    return result(req,{error:["invalid_owned_image_path","image_unavailable"].includes(code)?code:"service_unavailable"},
      ["invalid_owned_image_path","image_unavailable"].includes(code)?400:503);
  }
});