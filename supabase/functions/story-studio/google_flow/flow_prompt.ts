import { flowIdentity, googleFlowAgent } from "./flow_regras.ts";
import { flowMapping, orderedFlowCast, type FlowCast } from "./flow_auditor.ts";
import { directionSchema, readDirection } from "./flow_roteiro.ts";

type Scene = {setting:string; action:string; characters:string[]; dialogue:{speaker:string;text:string}[]; flowDirection?:unknown};
export function compileFlowPrompt(scene: Scene, roster: FlowCast[], fallbackStyle = "") {
  const cast = orderedFlowCast(scene.characters, roster);
  const direction = readDirection(scene.flowDirection);
  if (!scene.setting.trim() || !scene.action.trim() || scene.dialogue.some(d => !d.text.trim() ||
      (!scene.characters.includes(d.speaker) && d.speaker.toLowerCase() !== "narrador"))) throw new Error("scene_incomplete");
  const unpictured = cast.filter(c => !c.referenceImagePath);
  const identities = unpictured.map(c => c.name + ": " + (c.referenceImagePrompt || c.visual || "").split(/[.!?]/)[0].slice(0,160));
  const camera = direction?.camera || (cast.length > 1 ? "Plano de conjunto mantendo olhares e eixo." : "Plano médio acompanhando a ação.");
  const essential = [flowIdentity, "Elenco: " + scene.characters.join(", "), ...identities,
    "Cena: " + scene.setting, "Ação: " + scene.action,
    ...scene.dialogue.map(d => d.speaker + ': "' + d.text + '"'),
    scene.dialogue.length ? "Português brasileiro. One character speaks at a time. Never overlap voices. Only the speaker moves their mouth; distinct voices." : "Sem fala."];
  const detail = [direction?.initial && "Início: " + direction.initial, "Câmera: " + camera,
    direction?.light && "Luz: " + direction.light, direction?.audio && "Áudio: " + direction.audio,
    direction?.final && "Final: " + direction.final];
  const style = unpictured.length === cast.length && fallbackStyle ? "Estilo visual: " + fallbackStyle : "";
  const budget = googleFlowAgent.maximum - flowMapping(scene.characters).length - 1;
  for (const extras of [[...detail,style],detail,[detail[0],detail[4]],[]]) {
    const text = [...essential,...extras].filter(Boolean).join("\n");
    if (text.length <= budget) return text;
  }
  throw new Error("Prompt e referências excedem 1600 caracteres. Divida a ação em cenas sem cortar as falas.");
}

type DirectionWriter = (role:"prompt", instruction:string, payload:unknown, maxTokens:number, schema?:unknown)=>Promise<unknown>;
export async function directFlowPrompts(scenes: Scene[], cast: FlowCast[], write:DirectionWriter) {
  // Approved direction is authoritative: do not spend another model call or rewrite it.
  const pending = scenes.map((scene,index)=>({scene,index})).filter(({scene})=>!readDirection(scene.flowDirection));
  if (!pending.length) return scenes.map(scene=>compileFlowPrompt(scene,cast));
  const inputs = pending.map(({scene}) => ({
    setting:scene.setting, action:scene.action, dialogue:scene.dialogue,
    characters:orderedFlowCast(scene.characters,cast).map(ch=>ch.name),
    approvedDirection:readDirection(scene.flowDirection),
  }));
  const result = await write("prompt",
    "Dirija somente os acontecimentos aprovados, na ordem. Retorne para cada cena initial (posição e olhar), camera (plano, movimento e foco), light (luz e atmosfera), audio (ritmo e som ambiente, sem falas adicionais) e final (posição e objetos). Até 100 caracteres por campo. Respeite a direção aprovada, referências individuais e continuidade. Não descreva corpo, vestuário ou cenário das fotos, nem reescreva ação ou diálogo.",
    {scenes:inputs},Math.min(5000,pending.length*350+200),
    {type:"object",properties:{directions:{type:"array",items:directionSchema,minItems:pending.length,maxItems:pending.length}},required:["directions"]});
  const directions = (result as {directions?:unknown[]} | null)?.directions;
  if (!Array.isArray(directions) || directions.length!==pending.length) throw new Error("prompts_invalid");
  const generated = new Map(pending.map(({index},i)=>[index,readDirection(directions[i])]));
  return scenes.map((scene,index)=>{
    const direction = readDirection(scene.flowDirection) || generated.get(index);
    if (!direction) throw new Error("prompts_invalid");
    return compileFlowPrompt({...scene,flowDirection:direction},cast);
  });
}
