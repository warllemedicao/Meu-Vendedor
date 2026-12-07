import { literaryProfile } from "./character-profile.ts";
import { literaryTechnique, dialogueCraft } from "./literary-techniques.ts";
// Literary input deliberately excludes reference-image descriptions and audiovisual constraints.
type LiteraryCharacter = {name:string;role:string;voice:string;visual?:string;profile?:unknown};
export function literaryCharacters(characters: LiteraryCharacter[]) {
  return characters.map(({name,role,voice,profile})=>({
    ...(profile?literaryProfile(profile):{}),
    name,
    ...(role && !/^personagem visual da hist[oó]ria[.!]?$/i.test(role.trim()) ? {role} : {}),
    ...(voice && !/^voz expressiva em portugu[eê]s brasileiro[.!]?$/i.test(voice.trim()) ? {voice} : {}),
  }));
}
export function literaryGenre(genre: string): string {
  return !genre.trim() || genre.trim().toLocaleLowerCase("pt-BR")==="geral" ? "Livre: escolha um gênero dominante coerente com a descrição e mantenha seu tom até o desfecho." : genre.trim();
}
export function originalStoryInstructions(totalScenes: number, clipSeconds = 10): string {
  const duration = totalScenes * clipSeconds;
  return [
    "Você escreve histórias curtas envolventes em português brasileiro. Conte uma história completa, não uma sinopse, uma sucessão de frases soltas ou um roteiro técnico. Respeite o tema e o gênero fornecidos; se o gênero for livre, escolha o tom que melhor serve à premissa. Comédia: humor nasce de situações e consequências. Drama: escolhas e consequências emocionais. Suspense: expectativa, pistas e revelação. Não misture gêneros sem propósito.",
    "Use todos os personagens selecionados com os nomes EXATOS. Preserve relações explicitamente definidas. Quando os papéis forem genéricos ou ausentes, defina papéis narrativos e relações coerentes antes de escrever; essas escolhas não alteram as fichas. Dê a cada personagem uma intenção, uma voz e uma função na trama. Não invente integrantes do elenco nem associe personagens a objetos ou ações sem motivo.",
    "Construa começo, desenvolvimento e desfecho: situe o leitor, apresente um acontecimento concreto que muda a situação, desenvolva reações e escolhas por causa e consequência, e entregue uma resolução ou revelação que responda à premissa. Execute os acontecimentos na narrativa em vez de apenas anunciá-los. Não encerre logo após a apresentação do assunto. Cada fala deve responder ao que aconteceu ou provocar a próxima ação. Evite trocadilhos gratuitos, metáforas forçadas e falas genéricas. Use regionalismos naturais quando pertinentes.",
    "Escreva para aproximadamente "+duration+" segundos de narrativa, com extensão compatível com esse tempo, sem dividir em cenas, contar palavras ou limitar o elenco por clipe. Intercale ações e diálogos. Uma fala por linha, no formato Nome: fala, com nomes exatamente como fornecidos. Não escreva prompts, câmera ou instruções de produção.",
    "Revise silenciosamente se o leitor entende quem é quem, o que aconteceu, por que aconteceu e como terminou. Corrija nomes, relações e contradições antes de entregar. Responda somente JSON {story:string}, com a história completa."
  ].join(" ");
}

// Compact causal outline, inspired by StoryWriter/DOC; no audiovisual concepts or extra dependencies.
export const LITERARY_PLAN_TOKENS=1000;
export const LITERARY_WRITE_TOKENS=2000;
type LiteraryInput={title:string;source:string;genre:string;characters:{name:string;role?:string;voice?:string}[];durationSeconds:number};
type LiteraryGenerate=(role:"literary-plan"|"literary-write",instruction:string,payload:unknown,maxTokens:number,schema:unknown)=>Promise<unknown>;
const planSchema={type:"object",properties:{
 genre:{type:"string"},premise:{type:"string"},conflict:{type:"string"},
 cast:{type:"array",items:{type:"object",properties:{name:{type:"string"},role:{type:"string"},motivation:{type:"string"}},required:["name","role","motivation"]}},
 events:{type:"array",minItems:3,maxItems:6,items:{type:"object",properties:{cause:{type:"string"},event:{type:"string"},effect:{type:"string"}},required:["cause","event","effect"]}},
 ending:{type:"string"}
},required:["genre","premise","conflict","cast","events","ending"]};
const storySchema={type:"object",properties:{story:{type:"string"}},required:["story"]};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const nonempty=(x:unknown,max=500):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
// Normalize only unambiguous variations. Never guess an unknown character's identity.
const nameKey=(name:string)=>name.normalize("NFD").replace(/\p{M}/gu,"").trim().replace(/\s+/g," ").toLocaleLowerCase("pt-BR");
function canonicalName(name:string,names:string[]):string|undefined {
 const exact=names.find(n=>n===name);if(exact)return exact;
 const matches=names.filter(n=>nameKey(n)===nameKey(name));return matches.length===1?matches[0]:undefined;
}
export function validateLiteraryPlan(plan:unknown,names:string[]):boolean {
 if(!object(plan)||!nonempty(plan.genre,500)||!nonempty(plan.premise,2000)||!nonempty(plan.conflict,2000)||!nonempty(plan.ending,2000)||!Array.isArray(plan.cast)||!Array.isArray(plan.events)||plan.cast.length!==names.length||plan.events.length<3||plan.events.length>6)return false;
 const cast=plan.cast;
 return names.every(name=>cast.filter(c=>object(c)&&typeof c.name==="string"&&canonicalName(c.name,names)===name&&nonempty(c.role,1000)&&nonempty(c.motivation,1000)).length===1)
  &&plan.events.every(e=>object(e)&&nonempty(e.cause,1500)&&nonempty(e.event,1500)&&nonempty(e.effect,1500));
}
function normalizeLiteraryPlan(plan:unknown,input:LiteraryInput):Record<string,unknown>|null {
 const names=input.characters.map(c=>c.name);
 if(!validateLiteraryPlan(plan,names)||!object(plan)||!Array.isArray(plan.cast))return null;
 return {...plan,cast:plan.cast.map(c=>({...c,name:canonicalName(c.name,names)}))};
}
export function normalizeLiteraryStory(story:string,names:string[]):{story:string;unknownLabels:number;recognizedLabels:number} {
 let unknownLabels=0,recognizedLabels=0;
 const lines=story.trim().split(/\r?\n/).map(line=>{
  const match=line.match(/^\s*(?:[-–—]\s*)?(?:\*\*|__)?([^:\n]{1,100}?)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(\S.*)$/);
  if(!match)return line;
  const label=match[1].trim();
  const name=canonicalName(label,[...names,"Narrador"]);
  if(name){recognizedLabels++;return name+": "+match[2].trim();}
  // A prose sentence containing a colon is not necessarily dialogue.
  if(/^[\p{L}][\p{L}\p{M}' -]{0,39}$/u.test(label)&&label.split(/\s+/).length<=3)unknownLabels++;
  return line;
 });
 return {story:lines.join("\n").trim(),unknownLabels,recognizedLabels};
}
export async function generatePlannedLiteraryStory(generate:LiteraryGenerate,input:LiteraryInput,writerInstruction:string):Promise<{story:string}>{
 const rawPlan=await generate("literary-plan",
  "Planeje uma história curta em português brasileiro, SEM escrever a história ainda. Perfis permanentes definem personalidade e expressão; função narrativa é preferência, não papel fixo. Use a técnica literária recebida. O contexto do usuário é a autoridade: preserve tema, local, fatos, gênero e relações informadas. Escolha um gênero dominante se livre. Defina papéis e motivações de TODOS os nomes exatos, sem outros integrantes. Crie conflito adequado ao tema, 3 a 6 acontecimentos ligados causalmente: cada efeito prepara a próxima causa; o último resolve o conflito. Use frases curtas, concretas, sem diálogos, sem objetos aleatórios e sem cenas técnicas. Prepare a revelação ou piada antes do final; coadjuvantes só agem se contribuírem para a trama. Responda JSON compacto com genre,premise,conflict,cast (name,role,motivation),events (cause,event,effect),ending. Máximo aproximado 300 palavras.",
  {...input,technique:literaryTechnique(input.genre)},LITERARY_PLAN_TOKENS,planSchema);
 const plan=normalizeLiteraryPlan(rawPlan,input);
 if(!plan)console.warn("story_literary_plan_warning",{reason:"invalid_plan_structure",castCount:object(rawPlan)&&Array.isArray(rawPlan.cast)?rawPlan.cast.length:null,eventCount:object(rawPlan)&&Array.isArray(rawPlan.events)?rawPlan.events.length:null,expectedCastCount:input.characters.length});
 const result=await generate("literary-write",writerInstruction+" "+dialogueCraft+
  " O planejamento causal fornecido é obrigatório e subordinado ao contexto original: realize seus acontecimentos na ordem, sem criar outro conflito ou final. Cada diálogo responde a uma ação ou fala anterior ou prepara a próxima consequência. Personagens secundários não falam só para aparecer. Não introduza pedidos de casamento, objetos, pessoas ou revelações sem preparação no enredo. Mostre por que alguém muda de opinião. Entregue apenas a história, não o planejamento.",
  {...input,technique:literaryTechnique(typeof plan?.genre==="string"?plan.genre:input.genre),plot:plan, ...(!plan?{planningNote:"O planejamento não passou na validação estrutural. Use somente o contexto original e o elenco autorizado para construir uma sequência causal coerente, sem aproveitar o plano rejeitado."}:{})},LITERARY_WRITE_TOKENS,storySchema);
 if(!object(result)||!nonempty(result.story,12000)){console.warn("story_literary_write_invalid",{reason:"empty_or_oversized_story"});throw new Error("script_invalid");}
 const normalized=normalizeLiteraryStory(result.story,input.characters.map(c=>c.name));
 if(normalized.unknownLabels)console.warn("story_literary_write_warning",{reason:"unrecognized_or_ambiguous_label",count:normalized.unknownLabels,recognized:normalized.recognizedLabels});
 return {story:normalized.story};
}
