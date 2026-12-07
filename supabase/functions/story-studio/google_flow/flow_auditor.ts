import { flowIdentity } from "./flow_identidade.ts";
export type FlowCast = {name: string; referenceImagePath?: string; visual?: string; referenceImagePrompt?: string; profile?:unknown};
export function orderedFlowCast(names: string[], roster: FlowCast[], requireImages = false) {
  if (!names.length || names.length > 3 || new Set(names).size !== names.length)
    throw new Error("Selecione de um a três personagens distintos na cena.");
  const paths = new Set<string>();
  return names.map(name => {
    const matches = roster.filter(ch => ch.name === name);
    if (matches.length !== 1) throw new Error("Os personagens da cena não correspondem à ficha salva.");
    const ch = matches[0];
    const path = ch.referenceImagePath;
    if (requireImages && !path) throw new Error("Adicione a imagem de " + name + " antes de gerar.");
    if (path && paths.has(path)) throw new Error("Dois personagens usam a mesma referência visual.");
    if (path) paths.add(path);
    return ch;
  });
}
export function flowMapping(names: string[]) {
  return names.map((name,index) => "Imagem " + (index+1) + " anexada = " + name.trim()).join("; ");
}

// Verify the authored material before submitting a paid video request.
// Image paths establish association, not pixel-level fidelity of the rendered video.
export function auditFlowMaterial(prompt: string, names: string[], roster: FlowCast[], dialogue: {speaker:string;text:string}[], maximum = 1600) {
  orderedFlowCast(names, roster, true);
  if (!prompt.trim()) throw new Error("Prepare o prompt da cena.");
  if (/^\s*Imagem\s+\d+\s+anexada\s*=/im.test(prompt)) throw new Error("Remova o mapeamento duplicado das imagens; o sistema já o inclui.");
  const protectedPrompt = prompt.includes(flowIdentity) ? prompt.trim() : flowIdentity + "\n" + prompt.trim();
  const material = flowMapping(names) + "\n" + protectedPrompt;
  if (material.length > maximum) throw new Error("Prompt e referências excedem 1600 caracteres.");
  let cursor = 0;
  for (const line of dialogue) {
    const index = prompt.indexOf(line.text,cursor);
    if (index < 0 || !prompt.slice(cursor,index).toLocaleLowerCase("pt-BR").includes(line.speaker.toLocaleLowerCase("pt-BR"))) throw new Error("O prompt não preserva a fala de " + line.speaker + " na ordem aprovada.");
    cursor = index + line.text.length;
  }
  return material;
}

// Parse explicit speaker-labelled source lines without guessing prose dialogue.
export function flowSourceLines(source: string, names: string[]) {
  const lookup = new Map(names.map(name=>[name.toLocaleLowerCase("pt-BR"),name]));
  return source.split(/\r?\n/).flatMap(line=>{
    const match = line.trim().match(/^([^:\n]{1,100}):\s*(.+)$/);
    if (!match) return [];
    const speaker = lookup.get(match[1].trim().toLocaleLowerCase("pt-BR"));
    return speaker ? [{speaker,text:match[2].trim().replace(/^["“]|["”]$/g,"")}] : [];
  });
}
export function flowDialogueIssues(dialogue: {speaker:string;text:string}[], source: {speaker:string;text:string}[]) {
  if (!source.length) return [];
  const norm = (text:string)=>text.normalize("NFC").replace(/\s+/g," ").trim();
  return dialogue.filter(line=>line.speaker.toLowerCase()!=="narrador" && !source.some(original=>original.speaker===line.speaker && norm(original.text).includes(norm(line.text)))).map(line=>"Preservar a fala original de "+line.speaker+" sem inventar texto");
}
