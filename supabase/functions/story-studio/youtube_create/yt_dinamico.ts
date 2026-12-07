import { normalizeCharacterProfile, voiceDirections } from "../shared/character-profile.ts";
import { words, youtubePromptLength, type ClipScene } from "./yt_roteiro.ts";
export const YOUTUBE_MAX_SCENES=60;
export const YOUTUBE_BLOCK_SIZE=4;
export function validYoutubeCount(n:number){return Number.isInteger(n)&&n>=1&&n<=YOUTUBE_MAX_SCENES;}
type Cast={name:string;profile?:unknown};
export type YoutubeSlot={number:number;source:string;dialogue:{speaker:string;text:string}[];kind:"action"|"dialogue"};
const key=(s:string)=>s.trim().normalize("NFC").toLocaleLowerCase("pt-BR");
// Conservative spoken-word allowance, including pauses. Never accelerate a slow character to fit.
export function youtubeSpeechBudget(cast:Cast[],speakers:string[]){
 const rates=speakers.map(name=>{const rhythm=normalizeCharacterProfile(cast.find(c=>key(c.name)===key(name))?.profile).voice.rhythm;return ["Lento","Hesitante","Cadenciado"].includes(rhythm)?16:22;});
 return Math.min(22,...rates)-(speakers.length>1?2:0);
}
// Split at punctuation/phrase boundaries first, then words when a single clause exceeds a clip.
// Preserve every word in order; no summarization or invented punctuation.
export function splitYoutubeSpeech(text:string,budget:number):string[]{
 const tokens=text.trim().split(/\s+/).filter(Boolean),out:string[]=[];
 while(tokens.length){let n=Math.min(budget,tokens.length);if(n<tokens.length){for(let i=n;i>=Math.ceil(n*0.55);i--){if(/[.!?,;:…]["”']?$/.test(tokens[i-1])){n=i;break;}}}out.push(tokens.splice(0,n).join(" "));}
 return out;
}
export function planYoutubeSlots(source:string,cast:Cast[]):YoutubeSlot[]{
 const names=new Map([...cast.map(c=>c.name),"Narrador"].map(n=>[key(n),n]));
 const slots:YoutubeSlot[]=[];
 const add=(slot:Omit<YoutubeSlot,"number">)=>slots.push({...slot,number:slots.length+1});
 for(const raw of source.split(/\r?\n/)){
 const line=raw.trim().replace(/^[-*]\s+/,"").replace(/\*\*/g,"");
 if(!line)continue;
 const m=line.match(/^([^:\n]{1,100}):\s*(.+)$/);
 const speaker=m?names.get(key(m[1])):undefined;
 if(speaker&&m){
 const text=m[2].trim().replace(/^["“]|["”]$/g,"");
 for(const phrase of splitYoutubeSpeech(text,youtubeSpeechBudget(cast,[speaker]))){
 const last=slots.at(-1);
 if(last?.kind==="dialogue"&&last.dialogue.length===1&&words(last.dialogue[0].text)+words(phrase)<=youtubeSpeechBudget(cast,[last.dialogue[0].speaker,speaker])){
 last.dialogue.push({speaker,text:phrase});last.source+="\n"+speaker+": "+phrase;
 }else add({kind:"dialogue",source:speaker+": "+phrase,dialogue:[{speaker,text:phrase}]});
 }
 }else{
 // Each prose sentence is explicitly assigned to a visual slot, including time transitions.
 const sentences=line.match(/[^.!?…]+[.!?…]*|[.!?…]+/g)||[line];
 for(const sentence of sentences){const text=sentence.trim();if(text)add({kind:"action",source:text,dialogue:[]});}
 }
 }
 if(!validYoutubeCount(slots.length))throw new Error("youtube_scene_budget_exceeded");
 return slots;
}
export function matchesYoutubeSlot(scene:ClipScene,slot:YoutubeSlot,cast:Cast[]):boolean{
 if(scene.number!==slot.number||scene.dialogue.length!==slot.dialogue.length)return false;
 if(!scene.dialogue.every((d,i)=>d.speaker===slot.dialogue[i].speaker&&d.text===slot.dialogue[i].text))return false;
 if(scene.dialogue.reduce((n,d)=>n+words(d.text),0)>youtubeSpeechBudget(cast,scene.dialogue.map(d=>d.speaker)))return false;
 const voices=voiceDirections(scene.dialogue,cast);
 return youtubePromptLength(scene)+(voices?voices.length+1:0)<=900;
}
export function auditYoutubeSlots(slots:YoutubeSlot[],scenes:(ClipScene|null)[],cast:Cast[]){
 const covered=slots.filter((slot,i)=>scenes[i]&&matchesYoutubeSlot(scenes[i]!,slot,cast));
 const dialogueTotal=slots.reduce((n,s)=>n+s.dialogue.length,0);
 const dialogueCovered=covered.reduce((n,s)=>n+s.dialogue.length,0);
 return {dialogueTotal,dialogueCovered,actionTotal:slots.filter(s=>s.kind==="action").length,actionAssigned:covered.filter(s=>s.kind==="action").length,complete:slots.length===scenes.length&&covered.length===slots.length};
}
