import { normalizeCharacterProfile, voiceDirections, addVoiceDirections } from "../shared/character-profile.ts";
import type { PromptSceneInput, PromptBatchInput } from "../shared/prompt-context.ts";
import { verifyPromptDialogue } from "./yt_auditor.ts";

// Extracted verbatim from the previously shared handler; preserve provider inputs.
export async function ytPromptScene({platform,body,origin,RULES,record,string,json,storyText,characterStyleRule,sceneNumber,scene,roster}: PromptSceneInput) {
      const styleRule = characterStyleRule(body.characterStyle);
      const names = new Set(roster.map(ch => ch.name.toLowerCase()));
      if (!scene.setting || !scene.action || scene.characters.some(ch => !names.has(ch.toLowerCase())) ||
        scene.dialogue.some(d => d.speaker.toLowerCase() !== "narrador" && !names.has(d.speaker.toLowerCase())))
        throw new Error("scene_incomplete");
      const rule = RULES[platform];
      const vocal=voiceDirections(scene.dialogue,roster);
      // Use ordered references and verified compact visual identifiers for original characters.
      const sceneRoster = scene.characters.map(name => roster.find(ch => ch.name.toLowerCase() === name.toLowerCase())!);
      const youtubeRoster = sceneRoster.map((ch, index) => ({
        name: ch.name,
        attachedImage: "Image " + (index + 1), visualIdentity:normalizeCharacterProfile(ch.profile).visualIdentity||"",
        
      }));
      const reserve=vocal?vocal.length+1:0;
      const identityRule="Use each saved visualIdentity beside its matching image number and name once. Describe characters and their actions positively in plain scene language, without redundant identity-control instructions. Use references as visual guidance. Show the approved physical movement, initial and final positions, object interactions and listener reactions; frame bodies to make movement visible, tracking gently if useful. Only the current speaker moves their mouth. Do not replace movement with hand gestures or add events. Reference images determine style. Never invent missing traits.";
      let result = await storyText("prompt",
        "Transforme APENAS esta cena aprovada em um prompt de vídeo. Responda JSON {text:\"...\"}, sem comentários. Para YouTube Create, escreva TODAS as instruções visuais, ambiente, ações, câmera e descrições em INGLÊS; mantenha SOMENTE as falas entre aspas em português brasileiro, literalmente, sem tradução. Para as demais plataformas, preserve a linguagem original das descrições e mantenha as falas literalmente em português brasileiro. Não invente nem substitua ações, cenário, personagens ou falas. Preserve a sequência integral da ação desta cena, sem trocar por outra cena. Duração: " +
        rule.duration + ". Plataforma: " + rule.name + ". Meta de caracteres: " + (rule.target-reserve) +
        "; máximo absoluto: " + (rule.maximum-reserve) + ". " + rule.notes +
        " Estilo geral (nunca sobrepor à ficha individual do personagem): " + styleRule + ". Para YouTube Create, use exclusivamente visualIdentity quando disponível; NÃO invente descrições físicas. Use name, visualIdentity e attachedImage para identificar cada personagem da cena, escrevendo em inglês: References: Image 1 = [first character name]; Image 2 = [second character name]; Image 3 = [third character name, only if present]. Use only the actual attached-image order. Do not include file names or unverified appearance descriptions. Respeite a ordem do elenco recebido e preserve as ações e falas originais. As imagens anexadas pelo usuário definem a aparência. Não presuma associação automática por nome de arquivo. Para outras plataformas, mantenha as fichas completas. Nunca exponha endereços privados do Supabase. Use continuity.current ou scene.continuity como estado físico autorizado; preserve porta, origem, destino, postura e estado dos objetos. Contexto vizinho serve apenas para continuidade, nunca para encenar ações futuras. Gere somente o prompt desta cena, sem incluir as outras cenas. Para Flow, use contexto vizinho apenas para conservar estado inicial/final, sem encenar acontecimentos futuros; explicite ação filmável, relação espacial, câmera e luz. A referência anexada prevalece sobre estilo genérico. Não presuma elementos @ cadastrados. Associe as falas literais ao falante e à ordem exata. Use somente os detalhes úteis de ação, reação, expressão, ambiente e continuidade presentes na cena; a meta é teto editorial, não quantidade mínima. Não adicione acontecimentos nem palavras para preencher o limite. "+identityRule,
        { platform, sceneNumber, scene, characterStyle: body.characterStyle, characters: platform === "youtube-create" ? youtubeRoster : sceneRoster,
          continuity: body.continuity },
        platform === "youtube-create" ? 1100 : 1500);
      const valid = (value:unknown): value is {text:string} => record(value) && string(value.text,rule.maximum-reserve) && verifyPromptDialogue(value.text,scene.dialogue) && youtubeRoster.every(ch=>!ch.visualIdentity||String(value.text).includes(ch.visualIdentity));
      if (!valid(result)) {
        const previous = record(result) && typeof result.text==="string" ? result.text.slice(0,6000) : "";
        result = await storyText("prompt",
          "Corrija apenas o prompt desta cena. Preserve estados físicos de scene.continuity e contexto recebido, sem antecipar ações futuras. Preserve integralmente a ação e o diálogo aprovado, nomes, referências e ordem das falas. Não invente conteúdo. Respeite rigorosamente as regras da plataforma: "+rule.notes+" Limite absoluto incluindo espaços: "+(rule.maximum-reserve)+". Para YouTube Create, instruções visuais em inglês, falas literais em português brasileiro, nomes, ordem das imagens e visualIdentity literal quando disponível, sem detalhes inventados ou nomes de arquivos. Descreva a cena positivamente, sem comandos redundantes de controle de identidade. Preserve a movimentação corporal, interação com objetos e reações aprovadas; não fixe os personagens em posições imóveis. Para Flow preserve o estado inicial/final e não encene ações futuras. Responda somente JSON {text:string}.",
          {platform,scene,previous,characters:platform==="youtube-create"?youtubeRoster:sceneRoster,characterStyle:body.characterStyle,continuity:body.continuity},
          platform==="youtube-create"?1100:1500);
      }
      if (!record(result) || !string(result.text, rule.maximum)) throw new Error("prompt_limit_or_sequence_invalid");
      if (!verifyPromptDialogue(result.text,scene.dialogue)) throw new Error("prompt_dialogue_mismatch");
      if(!valid(result))throw new Error("prompt_limit_or_sequence_invalid");
      return json({ prompt: { scene: sceneNumber, platform, text: addVoiceDirections(result.text,vocal,rule.maximum) } }, 200, origin);
}

export async function ytPrompts({platform,body,origin,RULES,json,storyText,characterStyleRule,script,normalizePrompts,PROMPTS_MAX_TOKENS}: PromptBatchInput) {
      const rule = RULES[platform];
      const styleRule = characterStyleRule(body.characterStyle);
      const result = await storyText("prompt",
        "Você transforma roteiros APROVADOS em prompts de geração de vídeo, sem mudar o enredo, personagem ou fala. Responda APENAS JSON com prompts de cena 1 a " + script.scenes.length + ": {prompts:[{scene:1,text:'...'},...]}. Um prompt por cena, mesma ordem. Preserve os estados físicos inicial/final de scene.continuity, portas e trajetórias; não antecipe ações de outra cena. Preservar a ficha dos personagens em cada cena, voz, função e aparência. Indicar fala em português brasileiro. Alvo máximo de caracteres por prompt: " + rule.target + ". Limite absoluto: " + rule.maximum + ". Plataforma: " + rule.name + ". Duração: " + rule.duration + ". " + rule.notes + " Tipo visual: " + styleRule + ". Nunca exponha links privados. As falas são literais, não reescreva nem traduza. Não invente recursos incompatíveis. Associe cada nome à referência e ao identificador visual cadastrado, uma única vez, com descrição positiva da cena. Preserve o deslocamento corporal, a posição inicial/final e as interações aprovadas, não reduza a atuação a gestos de mãos; ouvintes reagem naturalmente sem falar.",
        { platform, script, characterStyle: body.characterStyle }, PROMPTS_MAX_TOKENS);
      const prompts = normalizePrompts(result, platform, script.scenes.length);
      if (prompts.some((p,i)=>!verifyPromptDialogue(p.text,script.scenes[i].dialogue))) throw new Error("prompt_dialogue_mismatch");
      return json({ prompts:prompts.map((p,i)=>({...p,text:addVoiceDirections(p.text,voiceDirections(script.scenes[i].dialogue,script.characters),rule.maximum)})) }, 200, origin);
}
