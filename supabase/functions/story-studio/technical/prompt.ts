import {limits,type Platform} from "./regras.ts";
import {normalizeCharacterProfile,voiceDirections} from "../shared/character-profile.ts";
import {flowIdentity} from "../google_flow/flow_identidade.ts";
export type Cast={name:string;visual?:string;voice?:string;profile?:unknown;referenceImagePath?:string;referenceImagePrompt?:string};
export type Scene={number:number;durationSeconds:number;title:string;setting:string;action:string;characters:string[];dialogue:{speaker:string;text:string}[];transition:string};
export function compileTechnicalPrompt(platform:Platform,scene:Scene,roster:readonly Cast[],voiceover=false){
 const cast=scene.characters.map(name=>roster.find(c=>c.name===name));
 if(!cast.length||cast.length>3||new Set(scene.characters).size!==cast.length||cast.some(c=>!c)||!scene.setting.trim()||!scene.action.trim())throw new Error("scene_incomplete");
 const ordered=cast as Cast[];
 if(scene.dialogue.some(d=>!d.text.trim()||(!scene.characters.includes(d.speaker)&&d.speaker.toLowerCase()!=="narrador")))throw new Error("scene_incomplete");
 const refs=ordered.map((c,i)=>platform==="google-flow"?c.name:"Image "+(i+1)+" = "+c.name+(normalizeCharacterProfile(c.profile).visualIdentity?", "+normalizeCharacterProfile(c.profile).visualIdentity:"")).join("; ");
 const speech=voiceover?[]:scene.dialogue;
 const vocal=voiceover?"":voiceDirections(speech,ordered);
 const fallbackVoices=[...new Set(speech.map(d=>d.speaker))].flatMap(name=>{const c=ordered.find(x=>x.name===name);return c?.voice&&!voiceDirections([{speaker:name,text:""}],[c])?[name+": "+c.voice]:[];}).join("; ");
 const text=[platform==="google-flow"?flowIdentity:"Preserve the appearance of each reference image.",(platform==="google-flow"?"Elenco: ":"References: ")+refs,"Setting: "+scene.setting,"Action: "+scene.action,speech.length?"Dialogue (Brazilian Portuguese): "+speech.map(d=>d.speaker+': "'+d.text+'"').join(" "):"",vocal,fallbackVoices,speech.length?"Only the current speaker moves their lips.":""].filter(Boolean).join("\n");
 const mapping=platform==="google-flow"?scene.characters.map((n,i)=>"Imagem "+(i+1)+" anexada = "+n).join("; ")+"\n":"";
 if(mapping.length+text.length>limits[platform])throw new Error("prompt_limit_or_sequence_invalid");
 return text;
}
