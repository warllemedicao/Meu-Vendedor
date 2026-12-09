import { sceneDialogueCraft } from "../shared/literary-techniques.ts";
import { continuityInstruction, withContinuitySchema, readContinuity, mergeContinuityWarnings } from "../shared/continuidade/estado.ts";
import { planYoutubeSlots, auditYoutubeSlots, matchesYoutubeSlot, YOUTUBE_BLOCK_SIZE } from "./yt_dinamico.ts";
import { isSavedYoutubeScene, compileYoutubeScene, type ClipScene } from "./yt_roteiro.ts";
import { youtubeCreateAgent } from "./yt_regras.ts";
import type { DirectionInput } from "../shared/direcao.ts";

export async function directDynamicYoutube({body,title,source,origin,characters,record,json,storyText}:DirectionInput){
 const slots=planYoutubeSlots(source,characters),total=slots.length,names=characters.map(c=>c.name);
 const saved=Array.isArray(body.savedScenes)&&body.savedScenes.length===total?body.savedScenes:[];
 const scenes:(ClipScene|null)[]=slots.map((slot,i)=>{const previous=saved[i];return isSavedYoutubeScene(previous,i+1,names)&&matchesYoutubeSlot(previous,slot,characters)?previous:null;});
 const pending=slots.filter(s=>!scenes[s.number-1]).slice(0,YOUTUBE_BLOCK_SIZE);
 const warnings:Record<string,string[]>={};
 const prior=record(body.sceneWarnings)?body.sceneWarnings:{};
 for(const s of scenes)if(s&&Array.isArray(prior[String(s.number)]))warnings[String(s.number)]=(prior[String(s.number)] as unknown[]).filter((x):x is string=>typeof x==="string").slice(0,8);
 if(pending.length){
 const schema={type:"object",properties:{scenes:{type:"array",minItems:pending.length,maxItems:pending.length,items:withContinuitySchema({type:"object",properties:{number:{type:"integer"},title:{type:"string"},setting:{type:"string"},action:{type:"string"},characters:{type:"array",items:{type:"string"},minItems:1,maxItems:3},transition:{type:"string"},sourceRepresented:{type:"boolean"}},required:["number","title","setting","action","characters","transition","sourceRepresented"]})}},required:["scenes"]};
 const result=await storyText("direction",
 "Diretor exclusivo YouTube Create. Cada slot é uma microação ou fala original obrigatória, não uma sugestão. Gere somente os números solicitados. Não resuma nem substitua acontecimentos. Use contexto vizinho para continuidade, mas não antecipe a ação de outro slot. Dirija a atuação física, não apenas o resumo narrativo. Defina posição e atividade inicial, movimento corporal filmável e reação ou posição final coerentes com o próximo trecho. Em diálogo, use deslocamento curto, mudança de postura, olhar ou interação com objeto pertinente ao ambiente, além de gestos; permita que ouvintes reajam naturalmente sem falar. Pode acrescentar ações cênicas cotidianas de baixo impacto (entrar pela porta já implícita, virar-se ao ouvir, apoiar um objeto), somente se compatíveis com o contexto anterior e posterior; não introduza fatos, personagens, falas, objetos decisivos ou eventos de outro slot. Não force caminhada em cena que exige imobilidade. Prefira uma ação principal e uma reação simultânea, executáveis em 10 segundos, com tempo para a fala. Evite personagens alinhados e imóveis quando a história permitir movimento. Câmera acompanha a ação sem cortes bruscos. Em slot de ação represente concretamente o trecho inteiro; em slot de diálogo, represente quem fala, a reação e o contexto, sem criar fala. O sistema insere as falas literais, portanto não as copie na ação. Até 3 personagens visíveis, nomes exatos, setting até 100 caracteres, action até 200, transition até 140, clipe de 10 segundos. Preserve posições, objetos, mudanças temporais e cenário, sem inventar aparência; a identidade visual salva será aplicada pelo compilador. Marque sourceRepresented=false se a ação não puder ser fielmente representada. Revise internamente a fidelidade antes de responder. "+youtubeCreateAgent.notes+continuityInstruction+" "+sceneDialogueCraft,
 {title,story:source,totalScenes:total,characters,pending,previous:scenes.slice(Math.max(0,pending[0].number-3),pending[0].number-1),next:slots.slice(pending.at(-1)!.number,pending.at(-1)!.number+2)},Math.min(3000,pending.length*650+300),schema);
 const generated=record(result)&&Array.isArray(result.scenes)?result.scenes:[];
 for(const slot of pending){
 const matching=generated.filter(r=>record(r)&&r.number===slot.number);
 const raw=matching.length===1&&record(matching[0])?matching[0]:null;
 if(!raw||raw.sourceRepresented!==true){warnings[String(slot.number)]=["Direção não confirmou a representação do trecho original."];continue;}
 const pool=slot.dialogue.map((d,i)=>({...d,id:i+1}));
 const scene=compileYoutubeScene({...raw,lineIds:pool.map(d=>d.id),dialogue:[],silentReason:slot.kind==="action"?"Ação original sem fala.":""},slot.number,total,names,pool,true);
 if(scene&&matchesYoutubeSlot(scene,slot,characters)){scenes[slot.number-1]={...scene,continuity:readContinuity(raw.continuity)};delete warnings[String(slot.number)];}
 else warnings[String(slot.number)]=["Cena não atende ao limite técnico ou à fala original. Será retomada sem alterar as cenas válidas."];
 }
 }
 const coverage=auditYoutubeSlots(slots,scenes,characters);
 const missing=names.filter(name=>!scenes.some(s=>s?.characters.includes(name)));
 return json({scenes,validated:coverage.complete,sceneWarnings:mergeContinuityWarnings(warnings,scenes),missingCharacters:coverage.complete?missing:[],coverage},200,origin);
}
