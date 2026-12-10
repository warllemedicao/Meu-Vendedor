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
 const parts=[platform==="google-flow"?flowIdentity:"Preserve the appearance of each reference image.",(platform==="google-flow"?"Elenco: ":"References: ")+refs,"Setting: "+scene.setting,"Action: "+scene.action,speech.length?"Dialogue (Brazilian Portuguese): "+speech.map(d=>d.speaker+': "'+d.text+'"').join(" "):"",vocal,fallbackVoices].filter(Boolean);
 const mapping=platform==="google-flow"?scene.characters.map((n,i)=>"Imagem "+(i+1)+" anexada = "+n).join("; ")+"\n":"";
 const hasVisibleSpeaker=speech.some(line=>scene.characters.includes(line.speaker));
 const lipDirection=hasVisibleSpeaker?"Only the current speaker moves their lips.":speech.length?"Narration is off-screen; keep mouths still.":"";
 const reactions=ordered.length>1
   ? hasVisibleSpeaker
     ? ["While listening, each character reacts silently to the current beat with a different small movement: a change of gaze, a breath, or a shift of weight. Stagger reactions and keep the speaker in focus.",
        "Listeners react silently in turn with small gaze or posture changes.",
        "Listeners react silently in turn."]
     : ["Keep each character engaged with the action: let their gaze, breathing or posture change at different moments. Use small reactions that fit the scene.",
        "Stagger small gaze or posture reactions across the cast.",
        "Stagger subtle reactions."]
   : [];
 for(const reaction of [...reactions,""]){
   const text=[...parts,lipDirection,reaction].filter(Boolean).join("\n");
   if(mapping.length+text.length<=limits[platform])return text;
 }
 throw new Error("prompt_limit_or_sequence_invalid");
}
