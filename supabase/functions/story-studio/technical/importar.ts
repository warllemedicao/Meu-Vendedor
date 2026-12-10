import {clipSeconds,speechBudget,type Platform} from "./regras.ts";
import {compileTechnicalPrompt,type Cast,type Scene} from "./prompt.ts";
import {normalizeCharacterProfile} from "../shared/character-profile.ts";

// Only explicit numbered scripts enter the deterministic path. Prose stays with the adapter.
export function importNumberedScript(source:string,platform:Platform,cast:Cast[],seconds?:number):Scene[]|null{
 const plain=source.replace(/\*\*/g,"").replace(/\r\n/g,"\n");
 const heading=/^\s*(?:#{1,6}\s*)?Cena\s+(\d+)\s*(?:[—–:\-]\s*(.*))?$/gim;
 const marks=[...plain.matchAll(heading)];
 if(!marks.length)return null;
 const preface=plain.slice(0,marks[0].index);
 const setting=preface.match(/^\s*Cen[aá]rio:\s*(.+)$/im)?.[1]?.trim();
 if(!setting)throw new Error("import_setting_missing");
 const duration=clipSeconds(platform,seconds);
 const names=new Map(cast.map(c=>[c.name.toLocaleLowerCase("pt-BR"),c.name]));
 const scenes:Scene[]=[];
 for(let i=0;i<marks.length;i++){
  const mark=marks[i];
  if(Number(mark[1])!==i+1)throw new Error("import_scene_sequence_invalid");
  const body=plain.slice(mark.index!+mark[0].length,marks[i+1]?.index??plain.length);
  const title=mark[2]?.trim()||"Cena "+(i+1);
  const events:{action?:string;speaker?:string;text?:string}[]=[];
  for(const raw of body.split("\n")){
   const line=raw.trim();
   if(!line||/^FIM(?:\s*[—–:\-].*)?$/i.test(line))continue;
   const m=line.match(/^([^:]{1,100}):\s*(.*)$/);
   const speaker=m&&names.get(m[1].trim().toLocaleLowerCase("pt-BR"));
   if(speaker&&m){
    let speech=m[2].replace(/^[—–]\s*/,"").trim();
    const direction=speech.match(/^\(([^()]*)\)\s*/);
    if(direction){events.push({action:speaker+": "+direction[1]});speech=speech.slice(direction[0].length);}
    if(!speech)throw new Error("import_dialogue_missing");
    events.push({speaker,text:speech});
   }else{
    if(/^[-—–]\s/.test(line)||m&&/^[—–]/.test(m[2]))throw new Error("import_speaker_unrecognized");
    events.push({action:line});
   }
  }
  let pending:typeof events=[];
  let previousAction="";
  const build=(items:typeof events):Scene=>{
   const dialogue=items.flatMap(e=>e.speaker&&e.text?[{speaker:e.speaker,text:e.text}]:[]);
   const action=items.map(e=>e.action??(e.speaker+" fala.")).join(" ");
   const mentioned=cast.filter(c=>items.some(e=>e.speaker===c.name||e.action?.toLocaleLowerCase("pt-BR").includes(c.name.toLocaleLowerCase("pt-BR")))).map(c=>c.name);
   const characters=[...new Set([...dialogue.map(d=>d.speaker),...mentioned])];
   if(!characters.length){const last=scenes.at(-1);if(last)characters.push(...last.characters);else if(cast.length===1)characters.push(cast[0].name);else throw new Error("import_speaker_unrecognized");}
   return {number:scenes.length+1,durationSeconds:duration,title,setting,action:action||previousAction,characters,dialogue,transition:"Continuação da história."};
  };
  const validate=(scene:Scene)=>{
   const slow=scene.dialogue.some(d=>["Lento","Hesitante","Cadenciado"].includes(normalizeCharacterProfile(cast.find(c=>c.name===d.speaker)?.profile).voice.rhythm));
   if(scene.dialogue.reduce((n,d)=>n+d.text.split(/\s+/).length,0)>speechBudget(platform,duration,slow,scene.dialogue.length))throw new Error("scene_dialogue_too_long");
   compileTechnicalPrompt(platform,scene,cast);
  };
  const flush=()=>{if(!pending.length)return;const scene=build(pending);validate(scene);scenes.push(scene);previousAction=scene.action;pending=[];};
  for(const event of events){
   // Break long speeches at word boundaries without deleting words.
   const words=event.text?.split(/\s+/);
   const slow=event.speaker&&["Lento","Hesitante","Cadenciado"].includes(normalizeCharacterProfile(cast.find(c=>c.name===event.speaker)?.profile).voice.rhythm);
   const budget=speechBudget(platform,duration,!!slow,1);
   const chunks=words&&words.length>budget?Array.from({length:Math.ceil(words.length/budget)},(_,j)=>({...event,text:words.slice(j*budget,(j+1)*budget).join(" ")})):[event];
   for(const chunk of chunks){
    try{validate(build([...pending,chunk]));pending.push(chunk);}
    catch(error){if(!pending.length)throw error;flush();validate(build([chunk]));pending.push(chunk);}
   }
  }
  flush();
 }
 if(!scenes.length||scenes.length>120)throw new Error("import_scene_sequence_invalid");
 return scenes;
}
