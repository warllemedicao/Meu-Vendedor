import { literaryProfile } from "./character-profile.ts";
import { literaryTechnique, dialogueCraft, audiovisualCraft, dialogueExample, retentionCraft } from "./literary-techniques.ts";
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
    "Você escreve histórias curtas envolventes em português brasileiro. Conte uma história audiovisual completa, não uma sinopse, um conto rebuscado ou um roteiro técnico. Respeite o tema e o gênero fornecidos; se o gênero for livre, escolha o tom que melhor serve à premissa. Comédia: humor nasce de situações e consequências. Drama: escolhas e consequências emocionais. Suspense: expectativa, pistas e revelação. Não misture gêneros sem propósito.",
    "Use todos os personagens selecionados com os nomes EXATOS. Preserve relações explicitamente definidas. Quando os papéis forem genéricos ou ausentes, defina papéis narrativos e relações coerentes antes de escrever; essas escolhas não alteram as fichas. Dê a cada personagem uma intenção, uma voz e uma função na trama. Não invente integrantes do elenco nem associe personagens a objetos ou ações sem motivo.",
    "Construa começo, desenvolvimento e desfecho: situe o leitor, mostre a situação solicitada em ordem, desenvolva reações e respostas ligadas por causa e consequência e termine naturalmente quando a situação se completa. Uma rotina não precisa de problema ou revelação. Execute os acontecimentos na narrativa em vez de apenas anunciá-los. Não encerre logo após a apresentação do assunto. Cada fala deve responder ao que aconteceu ou provocar a próxima ação. Evite trocadilhos gratuitos, metáforas forçadas e falas genéricas. Use regionalismos naturais quando pertinentes.",
    "Escreva para aproximadamente "+duration+" segundos de narrativa, com extensão compatível com esse tempo, sem dividir em cenas, contar palavras ou limitar o elenco por clipe. Comece com prosa narrativa que estabeleça o ambiente, quem está presente e o que fazem antes do primeiro diálogo. Execute explicitamente a situação inicial pedida pelo usuário, incluindo apresentações e chegadas quando solicitadas, antes de suas consequências. Intercale ações concretas e diálogos em parágrafos separados; não entregue uma lista de falas com rubricas entre parênteses. Termine com consequência observável em prosa, não uma sequência de despedidas repetidas. Uma fala por linha, no formato Nome: fala, com nomes exatamente como fornecidos. Não escreva prompts, câmera ou instruções de produção.",
    "Revise silenciosamente se o leitor entende quem é quem, o que aconteceu, por que aconteceu e como terminou. Corrija nomes, relações e contradições antes de entregar. Responda somente JSON {story:string}, com a história completa."
  ].join(" ");
}

// Compact causal outline, inspired by StoryWriter/DOC; no audiovisual concepts or extra dependencies.
export const LITERARY_PLAN_TOKENS=1000;
export const LITERARY_WRITE_TOKENS=2000;
type LiteraryInput={title:string;source:string;genre:string;characters:{name:string;role?:string;voice?:string}[];durationSeconds:number};
type LiteraryGenerate=(role:"literary-plan"|"literary-write"|"review",instruction:string,payload:unknown,maxTokens:number,schema:unknown)=>Promise<unknown>;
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
// Structural gate: narrative prose must surround and interrupt dialogue.
export function auditLiteraryStructure(story:string,names:string[]):string[]{
 const lines=story.split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 const labels=[...names,"Narrador"].map(nameKey);
 const isDialogue=(line:string)=>{const m=line.match(/^([^:\n]{1,100}):\s*\S/);return !!m&&labels.includes(nameKey(m[1]));};
 const isProse=(line:string)=>!isDialogue(line)&&!/^\s*\(/.test(line)&&!/^\s*(?:[-–—]\s*)?(?:\*\*|__)?[\p{L}\p{M}][\p{L}\p{M} '-]{0,39}:\s*/u.test(line)&&line.split(/\s+/).length>=5;
 const issues:string[]=[];if(/\/\*|\*\/|```|\{format\}/i.test(story))issues.push("Texto contém fragmento de código ou marcação inválida; reescreva sem esses artefatos.");const first=lines.findIndex(isDialogue);let last=-1;lines.forEach((line,i)=>{if(isDialogue(line))last=i;});
 if(!lines.length||!isProse(lines[0]))issues.push("Introdução narrativa ausente antes das falas.");
 if(first>=0&&last>first&&!lines.slice(first+1,last).some(isProse))issues.push("Faltam ações narrativas intercaladas às falas.");
 if(!lines.at(-1)||!isProse(lines.at(-1)!))issues.push("Desfecho narrativo ausente.");
 if(normalizeLiteraryStory(story,names).unknownLabels)issues.push("Falante não autorizado ou rótulo ambíguo.");
 return issues;
}
const auditSchema={type:"object",properties:{approved:{type:"boolean"},issues:{type:"array",items:{type:"string"}}},required:["approved","issues"]};
export async function generatePlannedLiteraryStory(generate:LiteraryGenerate,input:LiteraryInput,writerInstruction:string):Promise<{story:string}>{
 const rawPlan=await generate("literary-plan",
  "Planeje uma história curta em português brasileiro, SEM escrever a história ainda. Perfis permanentes definem personalidade e expressão; função narrativa é preferência, não papel fixo. Use a técnica literária recebida. O contexto do usuário é a autoridade: preserve tema, local, fatos, gênero e relações informadas. Escolha um gênero dominante se livre. Defina papéis e motivações de TODOS os nomes exatos, sem outros integrantes. O primeiro acontecimento estabelece a situação inicial solicitada, antes de qualquer consequência; registre no campo premise o ambiente, atividades e relações iniciais. Planeje 3 a 6 momentos ligados naturalmente, incluindo cada ação essencial pedida. Para visita ou rotina, use preparação, chegada, interação e encerramento sem criar problema artificial. Preserve relações familiares e quem executa cada ação. O campo conflict pode descrever simplesmente a expectativa, curiosidade ou objetivo da situação; não force conflito, mistério, objeto ou reviravolta se o pedido não exigir. Não atribua a personagens conhecimentos ou relações que ainda não tiveram oportunidade de adquirir. Use frases curtas, concretas, sem diálogos, sem objetos aleatórios e sem cenas técnicas. Se houver revelação ou piada, prepare-a antes do final; coadjuvantes só agem se contribuírem para a trama. Responda JSON compacto com genre,premise,conflict,cast (name,role,motivation),events (cause,event,effect),ending. Máximo aproximado 300 palavras.",
  {...input,technique:literaryTechnique(input.genre),retention:retentionCraft},LITERARY_PLAN_TOKENS,planSchema);
 const plan=normalizeLiteraryPlan(rawPlan,input);
 if(!plan)console.warn("story_literary_plan_warning",{reason:"invalid_plan_structure",castCount:object(rawPlan)&&Array.isArray(rawPlan.cast)?rawPlan.cast.length:null,eventCount:object(rawPlan)&&Array.isArray(rawPlan.events)?rawPlan.events.length:null,expectedCastCount:input.characters.length});
 const writingRules=writerInstruction+" "+dialogueCraft+" "+audiovisualCraft+" "+dialogueExample+" "+retentionCraft+
  " O planejamento causal fornecido é obrigatório e subordinado ao contexto original: realize seus acontecimentos na ordem, sem criar outro conflito ou final. Cada diálogo responde a uma ação ou fala anterior ou prepara a próxima consequência. Personagens secundários não falam só para aparecer. Não introduza pedidos de casamento, objetos, pessoas ou revelações sem preparação no enredo. Se houver mudança de opinião, mostre sua causa; não force mudança quando a situação não exige. Entregue apenas a história, não o planejamento.";
 const writingPayload={...input,technique:literaryTechnique(typeof plan?.genre==="string"?plan.genre:input.genre),plot:plan, ...(!plan?{planningNote:"O planejamento não passou na validação estrutural. Use somente o contexto original e o elenco autorizado para construir uma sequência causal coerente, sem aproveitar o plano rejeitado."}:{})};
 const result=await generate("literary-write",writingRules,writingPayload,LITERARY_WRITE_TOKENS,storySchema);
 if(!object(result)||!nonempty(result.story,12000)){console.warn("story_literary_write_invalid",{reason:"empty_or_oversized_story"});throw new Error("script_invalid");}
 const names=input.characters.map(c=>c.name);
 let story=normalizeLiteraryStory(result.story,names).story;
 const inspect=async(candidate:string)=>{
  const structural=auditLiteraryStructure(candidate,names);
  if(structural.length)return structural;
  const audit=await generate("review","Audite a história como narrativa para vídeo, comparando com o pedido ORIGINAL (não apenas o plano). Verifique ambiente e atividades iniciais, ordem dos fatos, relações, apresentação antes de consequências, todos os acontecimentos pedidos, causalidade, naturalidade dos diálogos, ausência de contradições e resolução. Não exija conflito artificial. Compare explicitamente as relações de parentesco com o pedido, a autoria de cada ação com as falas posteriores e a continuidade de transporte, objetos e ambientes. Examine se perguntas recebem respostas, provocações geram reações e falas soam naturais e curtas. Reprove acidentes gratuitos que dominam uma rotina, prosa rebuscada, desfecho moralizante, parentesco trocado, contradições físicas e diálogos que não se respondem. Examine a abertura: ela cria interesse imediato sem omitir a preparação solicitada? Verifique se cada trecho acrescenta informação ou reação; a piada deve ser compreensível mesmo sem dizer que alguém ri. Reprove conversa burocrática, humor sem preparação ou resposta coerente, regionalismo incompatível com a origem informada, fragmentos de código e descrição que substitui atuação. Cite trechos concretos nos problemas; não aprove superficialmente. Reprove omissões materiais, fatos sem preparação ou repetições que prejudiquem o enredo. Não reprove escolhas estilísticas válidas. Responda JSON {approved:boolean,issues:string[]} com problemas concretos e concisos.",{...input,story:candidate},650,auditSchema);
  if(!object(audit)||typeof audit.approved!=="boolean"||!Array.isArray(audit.issues))throw new Error("script_invalid");
  return audit.approved&&audit.issues.length===0?[]:audit.issues.filter((x):x is string=>typeof x==="string"&&!!x.trim()).slice(0,8).concat(audit.issues.length===0?["A narrativa não foi aprovada."]:[]);
 };
 const issues=await inspect(story);
 if(issues.length){
  const repaired=await generate("literary-write",writingRules+" Reescreva a história corrigindo todos os problemas da auditoria. Preserve o contexto original, os fatos coerentes e os nomes. Não acrescente conflitos artificiais.",{...writingPayload,previousStory:story,auditIssues:issues},LITERARY_WRITE_TOKENS,storySchema);
  if(!object(repaired)||!nonempty(repaired.story,12000))throw new Error("script_invalid");
  story=normalizeLiteraryStory(repaired.story,names).story;
  if((await inspect(story)).length)throw new Error("script_invalid");
 }
 return {story};
}
