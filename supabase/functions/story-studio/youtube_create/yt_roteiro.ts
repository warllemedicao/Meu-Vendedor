import type { Continuity } from "../shared/continuidade/estado.ts";
// YouTube Create only. No provider calls or persistence in this module.
export type DialogueLine={speaker:string;text:string};
export type SourceLine=DialogueLine&{id:number};
export type ClipScene={number:number;durationSeconds:10;title:string;setting:string;action:string;characters:string[];dialogue:DialogueLine[];transition:string;continuity?:Continuity};
export const words=(text:string)=>text.trim().split(/\s+/).filter(Boolean).length;
const plain=(s:string)=>s.trim().replace(/\s+/g," ");
const key=(s:string)=>s.trim().toLocaleLowerCase("pt-BR");
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const field=(v:unknown,max:number)=>typeof v==="string"&&v.trim()&&v.trim().length<=max?v.trim():"";

// Accept explicit screenplay labels only; never treat arbitrary headings as speakers.
export function extractSourceLines(source:string,names:string[]):SourceLine[]{
  const cast=new Map([...names,"Narrador"].map(n=>[key(n),n]));
  const out:SourceLine[]=[];
  for(const row of source.split(/\r?\n/)){
    const line=row.trim().replace(/^\s*[-*]\s+/,"").replace(/\*\*/g,"");
    const match=line.match(/^([^:]{1,100}):\s*(.+)$/);
    if(!match)continue;
    const speaker=cast.get(key(match[1]));
    if(!speaker)continue;
    const original=match[2].trim().replace(/^["“]|["”]$/g,"");
    // Combine adjacent short sentences to preserve a complete conversational turn.
    let current:string[]=[];
    for(const sentence of original.match(/[^.!?;]+[.!?;]*/g)||[original]){
      const parts=sentence.trim().split(/\s+/).filter(Boolean);
      if(current.length&&current.length+parts.length>22){
        out.push({id:out.length+1,speaker,text:current.join(" ")});current=[];
      }
      // Keep an over-budget sentence intact for semantic condensation by the existing director.
      if(parts.length>22){
        out.push({id:out.length+1,speaker,text:parts.join(" ")});
      }else current.push(...parts);
    }
    if(current.length)out.push({id:out.length+1,speaker,text:current.join(" ")});
  }
  return out;
}

// Chronological candidate groups bound the creative selection to the correct story interval.
export function distributeSourceLines(lines:SourceLine[],total:number):SourceLine[][]{
  const groups:SourceLine[][]=Array.from({length:total},()=>[]);
  const weight=lines.reduce((n,l)=>n+words(l.text),0);
  let passed=0;
  for(const line of lines){
    const size=words(line.text);
    const slot=Math.min(total-1,Math.floor((passed+size/2)*total/Math.max(1,weight)));
    groups[slot].push(line);passed+=size;
  }
  return groups;
}

export function youtubePromptLength(scene:ClipScene):number{
  const clean=(s:string)=>plain(s).replace(/\.{3,}|…/g,"").replace(/[.!?]+$/,"");
  const refs="References: "+scene.characters.map((n,i)=>"Image "+(i+1)+" = "+n).join("; ")+".";
  const dialogue=scene.dialogue.map(d=>d.speaker+' (Brazilian Portuguese): "'+d.text+'"').join(" ");
  return ("3D animation. Steady medium shot. Setting: "+clean(scene.setting)+". "+refs+
    " Action: "+clean(scene.action)+"."+
    (dialogue?" Dialogue: "+dialogue:"")).trim().replace(/\.{3,}|…/g,"").replace(/\s+/g," ").length;
}

export function compileYoutubeScene(raw:unknown,number:number,total:number,names:string[],pool:SourceLine[],hasExplicitDialogue:boolean):ClipScene|null{
  if(!obj(raw)||raw.number!==number)return null;
  const title=field(raw.title,160),setting=field(raw.setting,140),action=field(raw.action,280);
  const transition=field(raw.transition,180)||(number===total?"Fim da história.":"");
  if(!title||!setting||!action||!transition||!Array.isArray(raw.characters))return null;
  const cast=new Map(names.map(n=>[key(n),n]));
  const characters=raw.characters.map(n=>typeof n==="string"?cast.get(key(n)):undefined);
  if(characters.length<1||characters.length>3||characters.some(n=>!n)||new Set(characters).size!==characters.length)return null;
  const present=characters as string[];
  let dialogue:DialogueLine[]=[];
  if(hasExplicitDialogue){
    if(!Array.isArray(raw.lineIds)||raw.lineIds.length>2)return null;
    const ids=raw.lineIds;
    if(ids.some((id,i)=>typeof id!=="number"||!Number.isInteger(id)||(i>0&&id<=ids[i-1])))return null;
    const selected=ids.map(id=>pool.find(l=>l.id===id));
    if(selected.some(l=>!l))return null;
    dialogue=selected.map(l=>({speaker:l!.speaker,text:l!.text}));
    if(dialogue.reduce((n,d)=>n+words(d.text),0)>22){
      // Only over-budget selections may be rewritten; preserve source speakers and order.
      if(!Array.isArray(raw.dialogue)||raw.dialogue.length!==dialogue.length)return null;
      const adapted:DialogueLine[]=[];
      for(let i=0;i<dialogue.length;i++){
        const d=raw.dialogue[i];
        if(!obj(d)||d.speaker!==dialogue[i].speaker)return null;
        const text=field(d.text,500);
        if(!text||!/[.!?…]["”']?$/.test(text)||/\b(?:que|tá|está|de|do|da|e|mas|para|com|uma?|o|a)[.!?…]$/i.test(text))return null;
        adapted.push({speaker:dialogue[i].speaker,text});
      }
      dialogue=adapted;
    }
    // A visual beat can be silent, but not a missing dialogue selection disguised as one.
    if(pool.length&&!dialogue.length&&!field(raw.silentReason,120))return null;
  }else{
    if(!Array.isArray(raw.dialogue)||raw.dialogue.length>2)return null;
    for(const d of raw.dialogue){
      if(!obj(d))return null;
      const name=field(d.speaker,100),text=field(d.text,500);
      const speaker=key(name)==="narrador"?"Narrador":cast.get(key(name));
      if(!speaker||!text)return null;
      dialogue.push({speaker,text});
    }
  }
  if(dialogue.some(d=>key(d.speaker)!=="narrador"&&!present.includes(d.speaker))||dialogue.reduce((n,d)=>n+words(d.text),0)>22)return null;
  const scene:ClipScene={number,durationSeconds:10,title,setting,action,characters:present,dialogue,transition};
  return youtubePromptLength(scene)<=900?scene:null;
}

export function isSavedYoutubeScene(raw:unknown,number:number,names:string[]):raw is ClipScene{
  if(!obj(raw)||raw.durationSeconds!==10||raw.number!==number)return false;
  // Previously accepted scenes can have longer visual fields; don't discard them
  // solely because new direction requests use compact target lengths.
  if(!field(raw.title,160)||!field(raw.setting,1000)||!field(raw.action,1600)||!field(raw.transition,500))return false;
  if(!Array.isArray(raw.characters)||raw.characters.length<1||raw.characters.length>3||new Set(raw.characters).size!==raw.characters.length||raw.characters.some(n=>typeof n!=="string"||!names.includes(n)))return false;
  if(!Array.isArray(raw.dialogue)||raw.dialogue.length>2)return false;
  if(raw.dialogue.some(d=>!obj(d)||!field(d.text,500)||typeof d.speaker!=="string"||(key(d.speaker)!=="narrador"&&!(raw.characters as string[]).includes(d.speaker))))return false;
  const scene=raw as ClipScene;
  return scene.dialogue.reduce((n,d)=>n+words(d.text),0)<=22&&youtubePromptLength(scene)<=900;
}


// Editorial fallback is deliberately separate from strict compilation. Technical
// constraints remain mandatory; warnings never certify unverified continuity.
export function recoverYoutubeScene(raw:unknown,number:number,total:number,names:string[],pool:SourceLine[],source:string,neighbors:(ClipScene|null)[]):{scene:ClipScene|null;warnings:string[]}{
  const warnings=["Direção não validada integralmente; confira continuidade e contexto da história."];
  const input=obj(raw)?raw:{};
  const cast=new Map(names.map(n=>[key(n),n]));
  const previous=neighbors.slice(0,number-1).reverse().find(s=>s!==null);
  const next=neighbors.slice(number).find(s=>s!==null);
  const proposed=Array.isArray(input.characters)?input.characters.flatMap(n=>typeof n==="string"&&cast.has(key(n))?[cast.get(key(n))!]:[]):[];
  const dialogue:DialogueLine[]=[];
  const selected=Array.isArray(input.lineIds)?pool.filter(l=>(input.lineIds as unknown[]).includes(l.id)):[];
  const candidates=selected.length?selected:pool;
  let count=0;
  for(const l of candidates){
    const size=words(l.text);
    if(dialogue.length>=2||count+size>22)continue;
    dialogue.push({speaker:l.speaker,text:l.text});count+=size;
  }
  if(!pool.length&&Array.isArray(input.dialogue)){
    for(const d of input.dialogue){
      if(!obj(d)||typeof d.speaker!=="string"||typeof d.text!=="string")continue;
      const speaker=key(d.speaker)==="narrador"?"Narrador":cast.get(key(d.speaker));
      const text=field(d.text,500),size=words(text);
      if(!speaker||!text||count+size>22||dialogue.length>=2)continue;
      dialogue.push({speaker,text});count+=size;
    }
  }
  const speakers=dialogue.filter(d=>key(d.speaker)!=="narrador").map(d=>d.speaker);
  const localContext=pool.map(l=>l.speaker+": "+l.text).join(" ");
  // Use a chronological source excerpt rather than inventing an event.
  const sentences=source.split(/\n+|(?<=[.!?])\s+/).map(s=>s.trim()).filter(Boolean);
  const start=Math.floor((number-1)*sentences.length/total);
  const end=Math.max(start+1,Math.floor(number*sentences.length/total));
  const excerpt=sentences.slice(start,end).join(" ");
  const mentioned=names.filter(n=>key(excerpt).includes(key(n)));
  const present=[...new Set([...speakers,...proposed,...mentioned,...(previous?.characters||[]),...(next?.characters||[])])].slice(0,3);
  if(!present.length&&names.length)present.push(names[0]);
  const compact=(v:string,max:number)=>v.length<=max?v:v.slice(0,max+1).replace(/\s+\S*$/,"").slice(0,max).trim();
  const setting=field(input.setting,140)||compact(previous?.setting||next?.setting||"Ambiente indicado na história original; conferir cenário.",140);
  const action=field(input.action,280)||compact(localContext||excerpt,280);
  if(!action||!present.length)return {scene:null,warnings:["Não há conteúdo suficiente para montar a cena a partir da história."]};
  if(!field(input.action,280))warnings.push("Ação recuperada do texto original; pode precisar de ajuste visual.");
  if(!field(input.setting,140))warnings.push("Cenário recuperado por contexto; confira a continuidade.");
  if(candidates.some(l=>words(l.text)>22))warnings.push("Fala original longa sem condensação validada; revise a cena. O texto não foi cortado.");
  if(count<10)warnings.push("Diálogo curto ou cena visual; confira o ritmo.");
  const scene:ClipScene={number,durationSeconds:10,title:field(input.title,160)||"Cena "+number,setting,action,characters:present,dialogue,transition:field(input.transition,180)||(number===total?"Fim da história.":"Continuar a sequência da história original.")};
  if(youtubePromptLength(scene)>900){
    // Shorten visual directions only. Never truncate a selected dialogue.
    scene.action=compact(scene.action,100);scene.setting=compact(scene.setting,70);
    warnings.push("Descrição visual compactada para o limite de 900 caracteres.");
  }
  return {scene:isSavedYoutubeScene(scene,number,names)?scene:null,warnings};
}
