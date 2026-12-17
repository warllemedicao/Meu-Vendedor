import {clipSeconds,speechBudget,type Platform} from "./regras.ts";
import {compileTechnicalPrompt,type Cast,type Scene} from "./prompt.ts";
import {normalizeCharacterProfile} from "../shared/character-profile.ts";
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number)=>typeof v==="string"&&v.trim()&&v.length<=max?v.trim():"";
const norm=(s:string)=>s.replace(/\s+/g," ").trim();
// Match only the same saved identity, tolerating casing, accents and whitespace.
// If two saved names normalize alike, require the exact original name.
const identity=(s:string)=>norm(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
export function resolveYoutubeCastName(value:string,cast:readonly Cast[]):string{
 const exact=cast.filter(c=>c.name===value);
 if(exact.length===1)return exact[0].name;
 const matches=cast.filter(c=>identity(c.name)===identity(value));
 return matches.length===1?matches[0].name:"";
}
// Report the first textual difference, not an assumed omitted event.
export function describeCoverageDifference(original:string,adapted:string){
 const expected=norm(original),actual=norm(adapted);
 if(expected===actual)return null;
 let start=0;
 while(start<expected.length&&start<actual.length&&expected[start]===actual[start])start++;
 let endExpected=expected.length,endActual=actual.length;
 while(endExpected>start&&endActual>start&&expected[endExpected-1]===actual[endActual-1]){endExpected--;endActual--;}
 const excerpt=(s:string,end:number)=>s.slice(Math.max(0,start-50),Math.min(s.length,Math.max(start+100,Math.min(end+50,start+180))));
 return {position:start+1,original:excerpt(expected,endExpected),adapted:excerpt(actual,endActual),kind:start===endActual?"omission":start===endExpected?"addition":"difference"};
}
function spokenLine(s:string){return s.trim().replace(/^(?:\([^()\r\n]*\)\s*)+/,"").replace(/^["“]|["”]$/g,"").trim();}
export type SceneReview={kind:"editorial"|"technical";message:string;source:string;original?:string;adapted?:string};
export type ReviewResult={issues:Record<string,SceneReview>;sources:Record<string,string>};
// For an otherwise usable YouTube scene, split overlong verbatim speech locally.
// Never invent dialogue, character identities, or source text. The normal adapter
// still validates every resulting clip and the complete source coverage.
function splitYoutubeLongScene(raw:unknown,cast:Cast[],duration:number):unknown[]{
 if(!obj(raw)||!Array.isArray(raw.dialogue)||!Array.isArray(raw.characters)||!text(raw.setting,1000)||!text(raw.action,1600)||!text(raw.source,12000))return [raw];
 const segment=norm(String(raw.source));
 const lines:{speaker:string;text:string;start:number;slow:boolean}[]=[];
 let cursor=0;
 for(const d of raw.dialogue){
   if(!obj(d))return [raw];
   const original=text(d.speaker,100);
   const speaker=identity(original)==="narrador"?"Narrador":resolveYoutubeCastName(original,cast);
   const line=norm(text(d.text,500));const at=line?segment.indexOf(line,cursor):-1;
   if(!speaker||!line||at<0)return [raw];
   const slow=["Lento","Hesitante","Cadenciado"].includes(normalizeCharacterProfile(cast.find(c=>c.name===speaker)?.profile).voice.rhythm);
   lines.push({speaker,text:line,start:at,slow});cursor=at+line.length;
 }
 const count=lines.reduce((n,l)=>n+l.text.split(/\s+/).length,0);
 if(count<=speechBudget("youtube-create",duration,lines.some(l=>l.slow),lines.length))return [raw];
 const chunks:{speaker:string;text:string;start:number}[]=[];
 for(const l of lines){
   const words=l.text.split(" "),limit=speechBudget("youtube-create",duration,l.slow,1);let position=l.start;
   for(let i=0;i<words.length;i+=limit){const phrase=words.slice(i,i+limit).join(" ");chunks.push({speaker:l.speaker,text:phrase,start:position});position+=phrase.length+1;}
 }
 if(chunks.length<2||chunks.length>24)return [raw];
 return chunks.map((chunk,i)=>({...raw,source:segment.slice(i===0?0:chunk.start,chunks[i+1]?.start??segment.length).trim(),dialogue:[{speaker:chunk.speaker,text:chunk.text}],action:i===0?raw.action:"Continuação da fala no mesmo cenário.",transition:i===chunks.length-1?raw.transition:"Continuação da mesma cena."}));
}
export async function adaptEpisode(source:string,platform:Platform,cast:Cast[],seconds:number|undefined,key:string,request:typeof fetch=fetch,review?:ReviewResult):Promise<Scene[]>{
 if(!key)throw new Error("story_provider_not_configured");
 const duration=clipSeconds(platform,seconds);
 const maxScenes=platform==="youtube-create"?24:12;
 const basePrompt="Divida a história pronta em clipes consecutivos sem reescrever a trama. Preserve todas as palavras pronunciadas literalmente e na ordem. Rubricas iniciais entre parênteses descrevem ações ou emoções, não palavras faladas; preserve-as no source e action, não em dialogue. atribua o falante correto, use somente o elenco informado. Agrupe ação e diálogo que ocorrem juntos; não crie uma cena silenciosa separada para cada frase de ação. Use quantas cenas forem necessárias, cada uma com até três personagens, ações e falas que caibam em "+duration+" segundos. Cada cena deve conter title, setting, action, characters (nomes), dialogue [{speaker,text}], transition e source (trecho literal consecutivo da história original, incluindo ação e fala). Os trechos source juntos devem reproduzir toda a história, sem omissões. Se uma fala longa precisar de mais de um clipe, divida a fala sem trocar palavras. Não invente câmera, luz, lente, ações ou eventos. Retorne JSON {scenes:[...]}.";
 const prompt=basePrompt+(platform==="youtube-create"?` Cada cena dura 10 segundos. Limite de palavras faladas por cena: ${speechBudget(platform,duration,false,1)} para uma fala normal, ${speechBudget(platform,duration,false,2)} para duas, ${speechBudget(platform,duration,true,1)} para uma fala lenta e ${speechBudget(platform,duration,true,2)} para duas lentas; para turnos adicionais reduza o orçamento. Divida diálogos longos em cenas consecutivas, preservando palavra por palavra. Use somente os nomes EXATOS do elenco, tanto em characters quanto em speaker, nunca grupos genéricos. Enquadre até três personagens por clipe e inclua o falante visível. O source deve manter a grafia original, mesmo que o campo speaker use o nome salvo. Procure ficar em até 12 cenas, mas use até 24 quando indispensável para preservar toda a história.`:"");
 const res=await request("https://api.groq.com/openai/v1/chat/completions",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify({model:"openai/gpt-oss-120b",reasoning_effort:"low",temperature:0.1,max_completion_tokens:platform==="youtube-create"&&source.length>3500?6000:4000,response_format:{type:"json_object"},messages:[{role:"system",content:prompt},{role:"user",content:JSON.stringify({historia:source,elenco:cast.map(c=>({name:c.name,ritmo:normalizeCharacterProfile(c.profile).voice.rhythm}))})}]}),signal:AbortSignal.timeout(35000)});
 if(!res.ok)throw new Error(res.status===429?"story_provider_rate_limit":"story_provider_request_failed");
 const data=await res.json() as {choices?: {finish_reason?: string; message?: {content?: unknown}}[]};const choice=data.choices?.[0];if(choice?.finish_reason!=="stop"||typeof choice.message?.content!=="string")throw new Error("story_provider_invalid_response");
 const parsed=JSON.parse(choice.message.content);if(!Array.isArray(parsed.scenes)||!parsed.scenes.length||parsed.scenes.length>maxScenes)throw new Error(Array.isArray(parsed.scenes)&&parsed.scenes.length>maxScenes?"scene_count_exceeded":"scene_incomplete");
 if(platform==="youtube-create"&&parsed.scenes.some((raw:unknown)=>!obj(raw)))throw new Error("story_provider_invalid_response");
 const rawScenes:unknown[]=platform==="youtube-create"?parsed.scenes.flatMap((raw:unknown)=>splitYoutubeLongScene(raw,cast,duration)):parsed.scenes;
 if(rawScenes.length>maxScenes)throw new Error("scene_count_exceeded");
 const parts:string[]=[];const scenes:Scene[]=rawScenes.map((raw:unknown,i:number)=>{try{
  if(!obj(raw)||!Array.isArray(raw.characters)||!Array.isArray(raw.dialogue))throw new Error("scene_incomplete");
  const segment=text(raw.source,12000); if(review)review.sources[String(i+1)]=segment; const setting=text(raw.setting,1000),action=text(raw.action,1600);
  if(!segment||!setting||!action)throw new Error("scene_incomplete");parts.push(segment);
  const characters=raw.characters.map(n=>{const name=text(n,100);return platform==="youtube-create"?resolveYoutubeCastName(name,cast):name;});
  if(characters.length>3)throw new Error("scene_cast_limit");
  if(characters.some(n=>!cast.some(c=>c.name===n)))throw new Error("scene_cast_unknown");
  const dialogue=raw.dialogue.map(d=>{if(!obj(d))throw new Error("scene_incomplete");const rawSpeaker=text(d.speaker,100),speaker=platform==="youtube-create"?(identity(rawSpeaker)==="narrador"?"Narrador":resolveYoutubeCastName(rawSpeaker,cast)):rawSpeaker,line=text(d.text,500);if(platform==="youtube-create"&&!speaker)throw new Error("scene_cast_unknown");if(!speaker||!line||!norm(segment).includes(norm(line)))throw new Error("prompt_dialogue_mismatch");return {speaker,text:line};});
  const slow=dialogue.some(d=>["Lento","Hesitante","Cadenciado"].includes(normalizeCharacterProfile(cast.find(c=>c.name===d.speaker)?.profile).voice.rhythm));
  if(dialogue.reduce((n,d)=>n+d.text.split(/\s+/).length,0)>speechBudget(platform,duration,slow,dialogue.length))throw new Error("scene_dialogue_too_long");
  let cursor=0;for(const d of dialogue){const pos=norm(segment).indexOf(norm(d.text),cursor);if(pos<0)throw new Error("prompt_dialogue_mismatch");cursor=pos+norm(d.text).length;}
  const scene:Scene={number:i+1,durationSeconds:10,title:text(raw.title,160)||"Cena "+(i+1),setting,action,characters,dialogue,transition:text(raw.transition,500)||"Continuação da história."};
  compileTechnicalPrompt(platform,scene,cast);return scene;
 }catch(error){if(error instanceof Error)Object.assign(error,{scene:i+1});if(!review)throw error; const key=String(i+1);review.issues[key]={kind:"technical",message:error instanceof Error?error.message:"scene_incomplete",source:review.sources[key]||""};return {number:i+1,durationSeconds:10,title:"Cena "+(i+1),setting:"",action:"",characters:[],dialogue:[],transition:""};}
 });
 const coverage=describeCoverageDifference(source,parts.join(" "));
 if(coverage){
 if(!review)throw Object.assign(new Error("story_source_coverage_incomplete"),{coverage});
 // Assign a gap only when exact, unique consecutive source anchors surround it.
 const whole=norm(source);let cursor=0;const gaps:{from:number;to:number;next:number}[]=[];let aligned=true;
 for(let i=1;i<=scenes.length;i++){const segment=norm(review.sources[String(i)]||"");const at=segment?whole.indexOf(segment,cursor):-1;if(at<0||whole.indexOf(segment,at+1)>=0){aligned=false;break;}if(whole.slice(cursor,at).trim())gaps.push({from:cursor,to:at,next:i});cursor=at+segment.length;}
 if(aligned&&whole.slice(cursor).trim())gaps.push({from:cursor,to:whole.length,next:0});
 if(aligned&&gaps.length===1&&gaps[0].next>1){const g=gaps[0],key=String(g.next);if(!review.issues[key]){review.issues[key]={kind:"editorial",message:"Trecho original não incluído antes desta cena. Revise a continuidade.",source:whole.slice(g.from,g.to).trim()+" "+review.sources[key],original:whole.slice(g.from,g.to).trim(),adapted:""};}}
 if(!Object.values(review.issues).some(v=>v.kind==="editorial"))review.issues["0"]={kind:"editorial",message:"Divergência na história sem atribuição segura a uma única cena.",source:"",original:coverage.original,adapted:coverage.adapted};
}
 // Explicit speaker lines must be preserved even if the model claims full source coverage.
 const names=new Map(cast.map(c=>[c.name.toLocaleLowerCase("pt-BR"),c.name]));
 const expected=source.split(/\r?\n/).flatMap(line=>{const m=line.trim().match(/^([^:]{1,100}):\s*(.+)$/);const speaker=m&&(platform==="youtube-create"?resolveYoutubeCastName(m[1].trim(),cast):names.get(m[1].trim().toLocaleLowerCase("pt-BR")));const spoken=speaker?spokenLine(m![2]):"";return speaker&&spoken?[{speaker,text:spoken}]:[];});
 if(expected.length){const actual=scenes.flatMap(s=>s.dialogue);const grouped=(lines:{speaker:string;text:string}[])=>{const out:{speaker:string;text:string}[]=[];for(const l of lines){const last=out.at(-1);if(last?.speaker===l.speaker)last.text+=" "+l.text;else out.push({...l});}return out.map(l=>[l.speaker,norm(l.text)]);};if(JSON.stringify(grouped(expected))!==JSON.stringify(grouped(actual))){if(!review)throw new Error("prompt_dialogue_mismatch");review.issues["0"]={kind:"editorial",message:"Falas originais divergentes: confira a sequência de falantes e diálogos.",source:"",original:expected.map(d=>d.speaker+": "+d.text).join("\n"),adapted:actual.map(d=>d.speaker+": "+d.text).join("\n")};}}
 return scenes;
}
