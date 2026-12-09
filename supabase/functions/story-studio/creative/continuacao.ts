import { collectMemory, type Episode, type Fact } from "./memoria.ts";

// Use the caller's JWT and existing project RLS, never a service-role key.
type ReadProject = (id:string) => Promise<{id:string;status:string;narrative_plan:unknown} | null>;
const obj=(x:unknown):x is Record<string,unknown> => !!x && typeof x==="object" && !Array.isArray(x);
const uuid=(x:unknown):x is string => typeof x==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);

export async function loadBranchMemory(parentId:string,readProject:ReadProject,context:string,characters:readonly {name:string}[]) {
  const episodes:Episode[]=[];
  const seen=new Set<string>();
  let id:string|null=parentId;
  while(id){
    if(!uuid(id)||seen.has(id)||seen.size>=100)throw new Error("story_memory_invalid_chain");
    seen.add(id);
    const row=await readProject(id);
    if(!row||row.id!==id||row.status!=="approved"||!obj(row.narrative_plan))throw new Error("story_memory_missing_or_unapproved");
    const plan=row.narrative_plan;
    if(typeof plan.literaryStory!=="string"||!plan.literaryStory.trim())throw new Error("story_memory_missing_text");
    const facts:Fact[]=Array.isArray(plan.episodeFacts)?plan.episodeFacts.filter((v):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=300).slice(0,12).map(text=>({text,episodeId:row.id})):[];
    const parent=plan.parentEpisodeId;
    if(parent!=null&&!uuid(parent))throw new Error("story_memory_invalid_chain");
    episodes.push({id:row.id,parentId:parent??null,story:plan.literaryStory,approved:true,facts});
    id=parent??null;
  }
  const memory=collectMemory(episodes,parentId);
  // Keep the latest three originals; older facts only if linked to current context or cast.
  const words=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().match(/[a-z0-9]{4,}/g)||[];
  const keys=new Set(words(context+" "+characters.map(c=>c.name).join(" ")));
  const ranked=memory.facts.map((fact,index)=>({fact,index,score:words(fact.text).filter(w=>keys.has(w)).length})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||b.index-a.index);
  const selected:Fact[]=[];const unique=new Set<string>();let size=0;
  for(const {fact} of ranked){const k=fact.text.trim().toLowerCase();if(unique.has(k)||selected.length>=12||size+fact.text.length>1800)continue;unique.add(k);selected.push(fact);size+=fact.text.length;}
  return {...memory,facts:selected};
}
export function projectReader(base:string,key:string,authorization:string,request:typeof fetch=fetch):ReadProject{
  return async id=>{
    const url=new URL("/rest/v1/mv_story_projects",base);
    url.searchParams.set("select","id,status,narrative_plan");url.searchParams.set("id","eq."+id);url.searchParams.set("limit","1");
    const response=await request(url,{headers:{apikey:key,Authorization:authorization},redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error("story_memory_read_failed");
    const rows=await response.json();return Array.isArray(rows)?rows[0]??null:null;
  };
}
