import type { getSupabase } from "@/lib/supabase/client";
import type { callEditor, RenderJob } from "./video_editor/drive-library";

export type AutoCheckpoint = { scene?: number; jobId?: string; attempts?: number; renderId?: string; done?: boolean; driveId?: string };
type Client = NonNullable<ReturnType<typeof getSupabase>>;
type SceneInput = { number: number; prompt: string; imagePaths: string[] };
type Options = {
  client: Client; owner: string; projectId: string; scenes: SceneInput[];
  checkpoint: AutoCheckpoint; save: (checkpoint: AutoCheckpoint) => Promise<void>;
  report: (message: string) => void; cancelled: () => boolean; editor: typeof callEditor;
  sleep?: (ms: number) => Promise<void>;
};
const active = new Set(["awaiting_upload", "processing"]);
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export function retryableRobotError(code: unknown) {
  return typeof code === "string" && /(?:NETWORK|TIMEOUT|TEMPORARY|UPLOAD|CONNECTION)/i.test(code) &&
    !/(?:POLICY|SAFETY|QUOTA|CREDIT|AUTH|AGE|BLOCK|INVALID)/i.test(code);
}
export function assertAutoSequence(numbers: number[]) {
  if (!numbers.length || numbers.length > 60 || numbers.some((n, i) => n !== i + 1))
    throw new Error("Roteiro incompleto ou numeração inválida.");
}

export async function runYoutubeAuto(o: Options) {
  const {client, owner, projectId, scenes, report, cancelled, editor} = o;
  const sleep=o.sleep??wait;
  assertAutoSequence(scenes.map(s => s.number));
  let cp = o.checkpoint;
  const save = async (next: AutoCheckpoint) => { await o.save(next); cp = next; };
  const guard = () => { if (cancelled()) throw new Error("Produção pausada. O trabalho salvo será retomado."); };
  const readJob = async (jobId: string) => {
    const { data, error } = await client.from("mv_ytc_imports").select("id,status,video_path,error_code,error_message")
      .eq("user_id", owner).eq("id", jobId).maybeSingle();
    if (error) throw new Error("Não foi possível consultar a tarefa do celular.");
    return data;
  };
  for (const scene of scenes) {
    guard();
    const {data: existing, error: clipError} = await client.from("mv_story_clips").select("id,storage_path")
      .eq("user_id",owner).eq("project_id",projectId).eq("scene_number",scene.number).maybeSingle();
    if (clipError) throw new Error("Não foi possível verificar os vídeos existentes.");
    if (existing?.storage_path) continue;
    if(!scene.prompt.trim()||Array.from(scene.prompt).length>900)throw new Error("Prompt inválido na cena "+scene.number);
    const priorPrompt=await client.from("mv_story_prompts").select("prompt").eq("project_id",projectId).eq("user_id",owner).eq("scene_number",scene.number).eq("platform","youtube-create").maybeSingle();
    if(priorPrompt.error)throw new Error("Não foi possível verificar o prompt.");
    if(priorPrompt.data && priorPrompt.data.prompt!==scene.prompt)throw new Error("A cena possui um prompt editado. Revise antes da automação.");
    if(!priorPrompt.data){ const inserted=await client.from("mv_story_prompts").insert({user_id:owner,project_id:projectId,scene_number:scene.number,platform:"youtube-create",prompt:scene.prompt}); if(inserted.error)throw new Error("Não foi possível salvar o prompt."); }
    if (cp.renderId) throw new Error("Uma cena foi removida após a montagem. Revise o projeto antes de renderizar novamente.");
    if (cp.scene !== scene.number || !cp.jobId) await save({scene:scene.number,jobId:crypto.randomUUID(),attempts:0});
    for (;;) {
      guard();
      const jobId = cp.jobId!;
      report("Cena " + scene.number + " de " + scenes.length + " · preparando");
      let job = await readJob(jobId);
      if (!job) {
        // Persist the UUID before sending; a lost response reuses exactly this job.
        const files: string[] = [];
        for (const path of scene.imagePaths) {
          guard();
          const {data:image,error} = await client.storage.from("mv-story-images").download(path);
          if(error || !image || image.size > 10*1024*1024) throw new Error("Referência da cena indisponível.");
          const mime=image.type.split(";")[0], ext=({ "image/png":"png","image/jpeg":"jpg","image/webp":"webp" } as Record<string,string>)[mime];
          if(!ext) throw new Error("Referência precisa ser JPG, PNG ou WebP.");
          const dest=owner+"/youtube-create/references/"+crypto.randomUUID()+"."+ext;
          const upload=await client.storage.from("mv-ytc").upload(dest,image,{contentType:mime,upsert:false});
          if(upload.error)throw new Error("Falha no envio da referência.");
          files.push("storage:mv-ytc/"+dest);
        }
        guard();
        const result=await client.functions.invoke("ytc-automate-pair",{body:{action:"prepare_story_scene",project_id:projectId,scene_number:scene.number,job_id:jobId,prompt:scene.prompt,images:files}});
        if(result.error || result.data?.job_id!==jobId)throw new Error("Não foi possível confirmar o envio ao celular. Retome para consultar a mesma tarefa.");
        job=await readJob(jobId);
      }
      const deadline=Date.now()+45*60_000;
      while (job && active.has(job.status)) {
        guard();
        report("Cena "+scene.number+" de "+scenes.length+" · aguardando "+(job.status==="processing"?"vídeo do celular":"celular pareado"));
        if(Date.now()>deadline)throw new Error("Tempo de espera atingido. Retome para consultar a mesma tarefa.");
        await sleep(8000);
        job=await readJob(jobId);
      }
      if(job?.status==="completed" && job.video_path) {
        const { error }=await client.from("mv_story_clips").insert({user_id:owner,project_id:projectId,scene_number:scene.number,storage_path:job.video_path,approved:false});
        if(error) {
          const prior=await client.from("mv_story_clips").select("storage_path").eq("user_id",owner).eq("project_id",projectId).eq("scene_number",scene.number).maybeSingle();
          if(prior.error || prior.data?.storage_path!==job.video_path)throw new Error("Vídeo recebido, mas a associação precisa ser revista.");
        }
        break;
      }
      if(job?.status==="failed" && retryableRobotError(job.error_code) && (cp.attempts??0)<1) {
        await save({scene:scene.number,jobId:crypto.randomUUID(),attempts:(cp.attempts??0)+1});
        continue;
      }
      if(job?.status==="failed") {
        // Do not bypass moderation, account limits or unknown failures. A deliberate
        // user resume may retry the original scene after the problem is resolved.
        await save({scene:scene.number,attempts:(cp.attempts??0)+1});
        throw new Error("Cena "+scene.number+": "+(job.error_message||"O robô interrompeu a tarefa. Verifique o celular antes de retomar."));
      }
      throw new Error("Tarefa não confirmada. Nenhum novo vídeo foi solicitado.");
    }
    report("Cena "+scene.number+" de "+scenes.length+" · salva");
  }
  guard();
  if(cp.done) return cp;
  if(!cp.renderId)await save({renderId:crypto.randomUUID()});
  const renderId=cp.renderId!;
  let job=(await editor<{job:RenderJob|null}>("editor_job",projectId,{jobId:renderId})).job;
  if(!job) {
    const result=await editor<{job:RenderJob}>("editor_auto_render",projectId,{jobId:renderId,resolution:1080});
    job=result.job;
  }
  const renderDeadline=Date.now()+35*60_000;
  while(job && ["queued","rendering","uploading"].includes(job.status)) {
    guard();
    report("Montando vídeo final · "+Math.round(job.progress*100)+"%");
    if(Date.now()>renderDeadline)throw new Error("Renderização ainda não concluída. Retome a mesma tarefa.");
    await sleep(5000);
    job=(await editor<{job:RenderJob|null}>("editor_job",projectId,{jobId:renderId})).job;
  }
  if(job?.status==="failed"){await save({});throw new Error("A montagem falhou. Retome para repetir somente a renderização.");}
  if(job?.status!=="done" || !job.drive_id)throw new Error("O arquivo final ainda não foi confirmado.");
  await save({renderId,done:true,driveId:job.drive_id});
  report("Vídeo final salvo no Google Drive");
  return cp;
}
