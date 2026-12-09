import { continuityInstruction, withContinuitySchema, readContinuity, mergeContinuityWarnings } from "../shared/continuidade/estado.ts";
import { extractSourceLines, distributeSourceLines, compileYoutubeScene, recoverYoutubeScene, isSavedYoutubeScene, type ClipScene } from "./yt_roteiro.ts";
import type { DirectionInput } from "../shared/direcao.ts";

export async function directYoutube({body,title,source,totalScenes,origin,characters,record,json,storyText}: DirectionInput) {
        const castNames=characters.map(ch=>ch.name);
        const lines=extractSourceLines(source,castNames);
        const groups=distributeSourceLines(lines,totalScenes);
        const saved=Array.isArray(body.savedScenes)&&body.savedScenes.length===totalScenes?body.savedScenes:[];
        const scenes:(ClipScene|null)[]=Array.from({length:totalScenes},(_,i)=>{
          const previous=saved[i];
          return isSavedYoutubeScene(previous,i+1,castNames)?previous:null;
        });
        const warnings:Record<string,string[]>={};
        const oldWarnings=record(body.sceneWarnings)?body.sceneWarnings:{};
        for(const scene of scenes)if(scene&&Array.isArray(oldWarnings[String(scene.number)])) warnings[String(scene.number)]=(oldWarnings[String(scene.number)] as unknown[]).filter((x):x is string=>typeof x==="string").slice(0,8);
        const pending=scenes.map((scene,i)=>scene?0:i+1).filter(Boolean).slice(0,4);
        if(pending.length){
          const used=new Set(scenes.flatMap(scene=>scene?.dialogue.map(d=>d.speaker+"\u0000"+d.text)||[]));
          const slots=pending.map(number=>({number,dialogueCandidates:groups[number-1].filter(d=>!used.has(d.speaker+"\u0000"+d.text))}));
          let result:unknown=null;
          try { result=await storyText("direction",
            "Diretor de vídeo curto EXCLUSIVO YouTube Create, TikTok e Kwai. Conte a essência da história em clipes de 10s, com gancho imediato, desenvolvimento rápido, clímax e desfecho; não force uma estrutura quando inadequada. Preserve humor, fatos, ordem, elenco e continuidade. Dirija a atuação física, não apenas o resumo narrativo. Defina posição e atividade inicial, movimento corporal filmável e reação ou posição final coerentes com o próximo trecho. Em diálogo, use deslocamento curto, mudança de postura, olhar ou interação com objeto pertinente ao ambiente, além de gestos; permita que ouvintes reajam naturalmente sem falar. Pode acrescentar ações cênicas cotidianas de baixo impacto (entrar pela porta já implícita, virar-se ao ouvir, apoiar um objeto), somente se compatíveis com o contexto anterior e posterior; não introduza fatos, personagens, falas, objetos decisivos ou eventos de outro slot. Não force caminhada em cena que exige imobilidade. Prefira uma ação principal e uma reação simultânea, executáveis em 10 segundos, com tempo para a fala. Evite personagens alinhados e imóveis quando a história permitir movimento. Câmera acompanha a ação sem cortes bruscos. Gere APENAS os números solicitados, em ordem. Para cada cena, title, setting (até 140 caracteres), action (até 280 caracteres, ação filmável concreta), characters (1 a 3 nomes exatos), transition (até 180 caracteres). Quando explicitDialogue=true, selecione até dois lineIds do respectivo grupo, em ordem. Se as falas selecionadas couberem em 22 palavras somadas, preserve-as literalmente e dialogue=[]. Se excederem, dialogue deve conter uma versão condensada completa para cada lineId, no mesmo falante e ordem, até 22 palavras somadas. Preserve a informação principal, intenção, humor, resposta e desfecho; nunca corte por quantidade de palavras nem termine uma frase pela metade. Faça essa revisão na mesma resposta, sem nova chamada. Se houver fala candidata e a cena precisar ser silenciosa, indique silentReason factual. Quando explicitDialogue=false, lineIds=[], use até duas falas essenciais da fonte ou narração adaptada, no máximo 22 palavras, sem inventar acontecimentos. Não copie cenas locked. Use os personagens necessários, sem introduzir figurantes inexistentes. JSON {scenes:[{number,title,setting,action,characters,lineIds,dialogue,transition,silentReason}]}. "+continuityInstruction,
            {title,story:source,totalScenes,characters,explicitDialogue:lines.length>0,slots,locked:scenes.filter(Boolean).map(scene=>({number:scene!.number,characters:scene!.characters,dialogue:scene!.dialogue,action:scene!.action,transition:scene!.transition,setting:scene!.setting,continuity:scene!.continuity}))},
            Math.min(3000,slots.length*650+300),
            {type:"object",properties:{scenes:{type:"array",minItems:slots.length,maxItems:slots.length,items:withContinuitySchema({type:"object",properties:{
              number:{type:"integer"},title:{type:"string"},setting:{type:"string"},action:{type:"string"},characters:{type:"array",items:{type:"string"},minItems:1,maxItems:3},
              lineIds:{type:"array",items:{type:"integer"},maxItems:2},dialogue:{type:"array",items:{type:"object",properties:{speaker:{type:"string"},text:{type:"string"}},required:["speaker","text"]},maxItems:2},
              transition:{type:"string"},silentReason:{type:"string"}},required:["number","title","setting","action","characters","lineIds","dialogue","transition","silentReason"]})}},required:["scenes"]}); } catch(error){console.warn("youtube_direction_fallback",error instanceof Error?error.message:"unknown");}
          const generated=record(result)&&Array.isArray(result.scenes)?result.scenes:[];
          for(const slot of slots){
            const matches=generated.filter(item=>record(item)&&item.number===slot.number);
            const raw=matches.length===1?matches[0]:null;
            const scene=compileYoutubeScene(raw,slot.number,totalScenes,castNames,slot.dialogueCandidates,lines.length>0);
            if(scene){
              scenes[slot.number-1]={...scene,continuity:record(raw)?readContinuity(raw.continuity):undefined};
              if(scene.dialogue.reduce((n,d)=>n+d.text.trim().split(/\s+/).filter(Boolean).length,0)<10)warnings[String(slot.number)]=["Diálogo curto ou cena visual; confira o ritmo."];
              else delete warnings[String(slot.number)];
            }else{
              const recovered=recoverYoutubeScene(raw,slot.number,totalScenes,castNames,slot.dialogueCandidates,source,scenes);
              if(recovered.scene)scenes[slot.number-1]=recovered.scene;
              warnings[String(slot.number)]=recovered.warnings;
            }
          }
          const advanced=pending.filter(number=>scenes[number-1]).length;
          console.info("youtube_compiler_progress",{requested:pending,advanced,ready:scenes.filter(Boolean).length,totalScenes,explicitDialogue:lines.length>0});
        }
        const complete=scenes.every(Boolean);
        const missing=castNames.filter(name=>!scenes.some(scene=>scene?.characters.includes(name)));
        return json({scenes,validated:complete,sceneWarnings:mergeContinuityWarnings(warnings,scenes),missingCharacters:complete?missing:[]},200,origin);
}
