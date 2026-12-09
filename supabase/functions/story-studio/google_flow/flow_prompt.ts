import { readContinuity } from "../shared/continuidade/estado.ts";
import { voiceDirections } from "../shared/character-profile.ts";
import { googleFlowAgent } from "./flow_regras.ts";
import { flowIdentity, flowPhysics } from "./flow_identidade.ts";
import { flowCamera, flowLight } from "./flow_biblioteca.ts";
import { flowMapping, orderedFlowCast, type FlowCast } from "./flow_auditor.ts";
import { directionSchema, readDirection } from "./flow_roteiro.ts";

type Scene = {setting:string; action:string; characters:string[]; dialogue:{speaker:string;text:string}[]; flowDirection?:unknown;continuity?:unknown};
export function compileFlowPrompt(scene: Scene, roster: FlowCast[], fallbackStyle = "") {
  const cast = orderedFlowCast(scene.characters, roster);
  const direction = readDirection(scene.flowDirection);
  const physical=readContinuity(scene.continuity);
  const stateText=(state:NonNullable<typeof physical>["start"])=>state.positions.map(p=>p.character+" em "+p.location+", "+p.anchor+", "+p.posture).concat(state.objects.map(o=>o.id+": "+o.state+" em "+o.location+", posse: "+o.holder)).join("; ");
  if (!scene.setting.trim() || !scene.action.trim() || scene.dialogue.some(d => !d.text.trim() ||
      (!scene.characters.includes(d.speaker) && d.speaker.toLowerCase() !== "narrador"))) throw new Error("scene_incomplete");
  const unpictured = cast.filter(c => !c.referenceImagePath);
  const identities = unpictured.map(c => c.name + ": " + (c.referenceImagePrompt || c.visual || "").split(/[.!?]/)[0].slice(0,160));
  const camera = flowCamera(scene.action,cast.length,scene.dialogue.length>0,direction?.camera);
  const speech = scene.dialogue.map(d => d.speaker + ': "' + d.text + '"');
  const core = [flowIdentity, "Elenco: " + scene.characters.join(", "), ...identities, "Cena: " + scene.setting];
  const sequence = [physical ? "First: "+stateText(physical.start) : direction?.initial && "First: " + direction.initial, "Then — Ação: " + scene.action, ...speech, physical ? "Finally: "+stateText(physical.end) : direction?.final && "Finally: " + direction.final];
  const voice = scene.dialogue.length ? "Português brasileiro. One character speaks at a time. Never overlap voices. Only the speaker moves their mouth; distinct voices." : "Sem fala.";
  const individualVoices=voiceDirections(scene.dialogue,cast);
  const detail = ["Câmera: " + camera, "Luz: " + flowLight(scene.setting,direction?.light), direction?.audio && "Áudio: " + direction.audio];
  const style = unpictured.length === cast.length && fallbackStyle ? "Estilo visual: " + fallbackStyle : "";
  const budget = googleFlowAgent.maximum - flowMapping(scene.characters).length - 1;
  // Identity, physical integrity, full action, approved dialogue and continuity are non-negotiable.
  for (const extras of [[flowPhysics,...detail,style],[flowPhysics,...detail.slice(0,2)],[flowPhysics,detail[0]], [flowPhysics],[]]) {
    const text = [...core,...sequence,voice,individualVoices,...extras].filter(Boolean).join("\n");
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
    "Dirija somente os acontecimentos aprovados, na ordem. Retorne para cada cena initial (posição e olhar), camera (plano, movimento e foco), light (luz e atmosfera), audio (ritmo e som ambiente, sem falas adicionais) e final (posição e objetos). Até 100 caracteres por campo. Respeite a direção aprovada, referências individuais e continuidade. Use câmera estável, corpo coeso, membros conectados, trajetória e contato naturais. Preserve o estilo da imagem; não imponha pele humana ou fotorrealismo. Não descreva corpo, vestuário ou cenário das fotos, nem reescreva ação ou diálogo.",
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
