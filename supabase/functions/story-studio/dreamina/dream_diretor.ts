import type { AdaptationInput } from "../shared/direcao.ts";

export async function directDreamina({body,title,source,totalScenes,origin,characters,names,record,json,storyText,clean,normalizeScene}: AdaptationInput) {
      const sceneSchema = {type:"object",properties:{
        title:{type:"string"},setting:{type:"string"},action:{type:"string"},
        characters:{type:"array",items:{type:"string"},minItems:1,maxItems:3},
        dialogue:{type:"array",items:{type:"object",properties:{speaker:{type:"string"},text:{type:"string"}},required:["speaker","text"]},maxItems:2},
        transition:{type:"string"},
      },required:["title","setting","action","characters","dialogue","transition"]};
      const saved = Array.isArray(body.savedScenes) && body.savedScenes.length===totalScenes ? body.savedScenes : [];
      const locked = new Set<number>();
      const candidates: unknown[] = Array.from({length:totalScenes},(_,i)=>saved[i]||null);
      const conversational = /(?:^|\n)\s*[^:\n]{1,100}:\s*[^\n]+/m.test(source);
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
        if(scene.dialogue.length>2||words>22) issues.push("até duas falas e 22 palavras");
        if(conversational && words<10 && !/silêncio|pausa dramática|sem fala/i.test(scene.action)) issues.push("aproveitar melhor o diálogo original: preferir 14–22 palavras sem inventar conteúdo");
        if(scene.dialogue.some(d=>d.speaker.toLocaleLowerCase("pt-BR")!=="narrador"&&!scene.characters.includes(d.speaker))) issues.push("falante precisa estar presente ou ser narrador");
        return {scene,issues};
      }
      for(let i=0;i<saved.length;i++){
        const previous=inspect(saved[i],i);
        if(previous.scene && previous.issues.length===0){candidates[i]=saved[i];locked.add(i+1);}
      }
      if(!locked.size){
      const result = await storyText("direction",
        "Você é diretor de cinema. Adapte a história literária fornecida, sem inventar outra trama, para exatamente "+totalScenes+" clipes consecutivos de até 10 segundos. Preserve personalidade, humor, falas essenciais, ordem dos acontecimentos e desfecho; quando a duração exigir condensação, remova redundâncias, não os acontecimentos principais. Planeje primeiro a distribuição cronológica das falas originais pelos clipes: use o máximo do orçamento de "+(totalScenes*22)+" palavras faladas no total, sem repetir frases nem inventar subtramas. Em diálogo, mantenha as frases originais, as respostas e as piadas juntas quando possível; não transforme uma conversa em uma pergunta isolada. Use apenas os nomes exatos do elenco escolhido; preserve anatomia, roupa e voz das fichas. Não use o fundo das fotos como cenário. Distribua TODOS os personagens selecionados ao longo do roteiro, com no máximo três visíveis simultaneamente, nunca renomeie o elenco. Preencha os dez segundos com ação principal, reação e diálogo útil. Em cenas de conversa, procure 14–22 palavras faladas, até duas falas, copiando frases completas da história original sempre que couberem. Divida falas longas entre cenas consecutivas em vez de resumir a poucas palavras. Não invente falas para preencher silêncio dramático intencional. Uma ação principal filmável com reação natural; cenário e ação concretos, estado final compatível com o início seguinte, sem saltos gratuitos. Antes de responder, faça sua própria revisão silenciosa: confira continuidade física, causalidade, nomes, posição, objetos, ritmo, conclusão e limite de palavras; corrija internamente sem modificar a história. Não gere prompts. Retorne somente JSON {scenes:[{title,setting,action,characters,dialogue,transition}]}.",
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
          "Corrija APENAS as cenas indicadas, mantendo os números originais, enredo, falas completas da história e continuidade com as vizinhas. Para conversa, aproveite 14–22 palavras quando natural; não reduza diálogos a frases vazias. Respeite os nomes exatos e distribua o elenco. Use nomes exatos do elenco, até 3 visíveis, até 2 falas e 22 palavras por cena; preencha ambiente, ação e transição. Não reescreva a história. As cenas lockedScenes são imutáveis; não repita suas falas. Retorne JSON {corrections:[{number,title,setting,action,characters,dialogue,transition}]}.",
          {title,characters,story:source,lockedScenes:[...locked].map(number=>({number,scene:candidates[number-1]})),invalid:invalid.map(({number,issues})=>({number,issues,original:candidates[number-1],previous:candidates[number-2]||null,next:candidates[number]||null}))},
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
      return json({scenes,validated:true},200,origin);
}
