// YouTube Create only. No provider calls or persistence in this module.
export type DialogueLine={speaker:string;text:string};
export type SourceLine=DialogueLine&{id:number};
export type ClipScene={number:number;durationSeconds:10;title:string;setting:string;action:string;characters:string[];dialogue:DialogueLine[];transition:string};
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
    // Split only at natural punctuation where possible; never invent words.
    for(const sentence of original.match(/[^.!?;]+[.!?;]*/g)||[original]){
      const parts=sentence.trim().split(/\s+/).filter(Boolean);
      while(parts.length){
        const segment=parts.splice(0,18).join(" ");
        if(segment)out.push({id:out.length+1,speaker,text:segment});
      }
    }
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
    " Keep each character's appearance consistent with their attached image. Action: "+clean(scene.action)+"."+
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
  const valid=compileYoutubeScene(raw,number,number,names,[],false);
  // Keep existing validated scene only when it satisfies the same prompt constraints.
  return !!valid&&!!field(raw.transition,180);
}
