import { continuityInstruction, withContinuitySchema, readContinuity, mergeContinuityWarnings } from "../shared/continuidade/estado.ts";
import { flowSourceLines, flowDialogueIssues } from "./flow_auditor.ts";
import { flowAdaptation, directionSchema, readDirection } from "./flow_roteiro.ts";
import { flowSpeechBudget } from "./flow_regras.ts";
import type { AdaptationInput } from "../shared/direcao.ts";

export async function directFlow({body,title,source,totalScenes,origin,characters,names,record,json,storyText,clean,normalizeScene}: AdaptationInput) {
      const sceneSchema = withContinuitySchema({type:"object",properties:{
        title:{type:"string"},setting:{type:"string"},action:{type:"string"},
        characters:{type:"array",items:{type:"string"},minItems:1,maxItems:3},
        dialogue:{type:"array",items:{type:"object",properties:{speaker:{type:"string"},text:{type:"string"}},required:["speaker","text"]},maxItems:2},
        flowDirection:directionSchema, transition:{type:"string"},
      },required:["title","setting","action","characters","dialogue","transition","flowDirection"]});
      const saved = Array.isArray(body.savedScenes) && body.savedScenes.length===totalScenes ? body.savedScenes : [];
      const locked = new Set<number>();
      const candidates: unknown[] = Array.from({length:totalScenes},(_,i)=>saved[i]||null);
      const sourceLines = flowSourceLines(source,characters.map(ch=>ch.name));
      const canonical = new Map(characters.map(ch=>[ch.name.toLocaleLowerCase("pt-BR"),ch.name]));
      function inspect(raw:unknown,index:number) {
        if (!record(raw)) return {scene:null,issues:["estrutura inválida"]};
        const adjusted = {...raw,
          characters:Array.isArray(raw.characters)?raw.characters.map(name=>typeof name==="string"?canonical.get(name.trim().toLocaleLowerCase("pt-BR"))||name:name):raw.characters,
          dialogue:Array.isArray(raw.dialogue)?raw.dialogue.map(d=>record(d)&&typeof d.speaker==="string"?{...d,speaker:canonical.get(d.speaker.trim().toLocaleLowerCase("pt-BR"))||d.speaker.trim()}:d):raw.dialogue,
          transition: index===totalScenes-1 && !clean(raw.transition,500) ? "Fim da história." : raw.transition,
        };
        let scene:ReturnType<typeof normalizeScene>;
        try {scene=normalizeScene(adjusted,index);} catch {return {scene:null,issues:["falas acima do limite ou estrutura inválida"]};}
        const issues:string[]=[];
        if(!scene.setting||!scene.action||!scene.transition) issues.push("preencher ambiente, ação e transição");
        if(scene.characters.length<1||scene.characters.length>3||scene.characters.some(name=>!names.has(name.toLocaleLowerCase("pt-BR")))) issues.push("usar de 1 a 3 nomes exatos do elenco");
        const words=scene.dialogue.reduce((n,d)=>n+d.text.split(/\s+/).filter(Boolean).length,0);
        const budget = flowSpeechBudget(body.flowDurationSeconds,scene.dialogue.length);
        if(scene.dialogue.length>2 || words>budget) issues.push("redistribuir frases completas: até "+budget+" palavras nesta cena");
        const direction = readDirection(raw.flowDirection);
        if (!direction && raw !== saved[index]) issues.push("completar os cinco campos da direção");
        if(raw !== saved[index]) issues.push(...flowDialogueIssues(scene.dialogue,sourceLines));
        if(scene.dialogue.some(d=>d.speaker.toLocaleLowerCase("pt-BR")!=="narrador"&&!scene.characters.includes(d.speaker))) issues.push("falante precisa estar presente ou ser narrador");
        return {scene:{...scene,continuity:readContinuity(raw.continuity),...(direction?{flowDirection:direction}:{})},issues};
      }
      for(let i=0;i<saved.length;i++){
        const previous=inspect(saved[i],i);
        if(previous.scene && previous.issues.length===0){candidates[i]=saved[i];locked.add(i+1);}
      }
      if(!locked.size){
      const result = await storyText("direction",
        flowAdaptation+continuityInstruction+" Gere exatamente "+totalScenes+" cenas. Orçamento de palavras para um ou dois turnos: "+[1,2].map(n=>flowSpeechBudget(body.flowDurationSeconds,n)).join("/")+".",
        {title,story:source,characters,totalScenes,genre:clean(body.genre,80)},Math.min(5500,totalScenes*500),
        {type:"object",properties:{scenes:{type:"array",items:sceneSchema,minItems:totalScenes,maxItems:totalScenes}},required:["scenes"]});

        if (!record(result) || !Array.isArray(result.scenes) || result.scenes.length !== totalScenes) throw new Error("script_invalid");
        result.scenes.forEach((scene,i)=>{candidates[i]=scene;});
      }
      const inspected=candidates.map((raw,i)=>({number:i+1,...inspect(raw,i)}));
      const invalid=inspected.filter(x=>x.issues.length);
      // Missing cast members are a narrative issue, not permission to add a fourth visible person.
      const missing=characters.filter(ch=>!inspected.some(x=>x.scene?.characters.includes(ch.name))).map(ch=>ch.name);
      if(missing.length && characters.length<=totalScenes*3){
        for(const [i,name] of missing.entries()){
          const available=inspected.filter(x=>!locked.has(x.number));
          if(!available.length) break;
          const target=available[Math.min(available.length-1,Math.floor(i/3))];
          target.issues.push("incluir "+name+" em uma cena coerente sem exceder três visíveis");
          if(!invalid.includes(target)) invalid.push(target);
        }
      }
      if(invalid.length){
        try {
        console.info("story_adaptation_repair",JSON.stringify(invalid.map(({number,issues})=>({number,issues}))));
        const repair = await storyText("direction",
          flowAdaptation+continuityInstruction+" Orçamento de palavras para um ou dois turnos: "+[1,2].map(n=>flowSpeechBudget(body.flowDurationSeconds,n)).join("/")+". Corrija somente os números indicados, preservando as cenas válidas e suas falas. Responda JSON {corrections:[...]}.",
          {title,characters,story:source,lockedScenes:inspected.filter(x=>x.scene&&!invalid.includes(x)).map(x=>({number:x.number,scene:x.scene})),invalid:invalid.map(({number,issues})=>({number,issues,original:candidates[number-1],previous:candidates[number-2]||null,next:candidates[number]||null}))},
          Math.min(5500,invalid.length*500+300),
          {type:"object",properties:{corrections:{type:"array",items:{...sceneSchema,properties:{...sceneSchema.properties,number:{type:"integer"}},required:[...sceneSchema.required,"number"]},minItems:invalid.length,maxItems:invalid.length}},required:["corrections"]});
        if(!record(repair)||!Array.isArray(repair.corrections)) throw new Error("scene_incomplete");
        const pending=new Set(invalid.map(x=>x.number));
        for(const item of repair.corrections){
          if(!record(item)||typeof item.number!=="number"||!pending.has(item.number)) throw new Error("scene_incomplete");
          candidates[item.number-1]=item; pending.delete(item.number);
        }
        if(pending.size) throw new Error("scene_incomplete");
        } catch(error) { console.warn("story_adaptation_partial",error instanceof Error?error.message:"unknown"); }
      }
      const checked=candidates.map(inspect);
      if(checked.some(x=>x.issues.length||!x.scene)) return json({scenes:checked.map(x=>x.issues.length?null:x.scene),validated:false},200,origin);
      const scenes=checked.map(x=>x.scene!);
      if(characters.length<=totalScenes*3 && characters.some(ch=>!scenes.some(scene=>scene.characters.includes(ch.name)))) {
        const retryIndex=scenes.findIndex((_,i)=>!locked.has(i+1));
        if(retryIndex>=0) return json({scenes:scenes.map((scene,i)=>i===retryIndex?null:scene),validated:false},200,origin);
        throw new Error("scene_incomplete");
      }
      return json({scenes,validated:true,sceneWarnings:mergeContinuityWarnings({},scenes)},200,origin);
}
