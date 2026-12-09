// Shared physical state only; no provider, duration or platform-specific rules.
export type Position={character:string;location:string;anchor:string;posture:string};
export type ObjectState={id:string;location:string;state:string;holder:string};
export type Passage={id:string;from:string;to:string};
export type Movement={character:string;from:string;to:string;via:string};
export type PhysicalState={positions:Position[];objects:ObjectState[]};
export type Continuity={start:PhysicalState;end:PhysicalState;passages:Passage[];movements:Movement[];cutReason:string};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==="string"&&v.length<=100&&v.trim().length>0;
const key=(v:string)=>v.trim().normalize("NFC").toLocaleLowerCase("pt-BR");
const fieldSchema=(fields:string[])=>({type:"object",properties:Object.fromEntries(fields.map(f=>[f,{type:"string"}])),required:fields});
const arraySchema=(fields:string[],maxItems:number)=>({type:"array",items:fieldSchema(fields),maxItems});
const stateSchema={type:"object",properties:{positions:arraySchema(["character","location","anchor","posture"],3),objects:arraySchema(["id","location","state","holder"],6)},required:["positions","objects"]};
export const continuitySchema={type:"object",properties:{start:stateSchema,end:stateSchema,passages:arraySchema(["id","from","to"],4),movements:arraySchema(["character","from","to","via"],3),cutReason:{type:"string"}},required:["start","end","passages","movements","cutReason"]};
export const continuityInstruction=" CONTINUIDADE FÍSICA: inclua continuity com start/end (positions: character,location,anchor,posture; objects: id,location,state,holder), passages (id,from,to), movements (character,from,to,via), cutReason. Use identificadores estáveis e descritivos em português para ambientes, portas e objetos, os mesmos em todas as cenas. Cada personagem visível tem posição inicial e final. Reutilize o último estado conhecido, inclusive para quem reaparece depois. Registre objetos relevantes e suas mudanças. Cada deslocamento entre ambientes precisa de passagem identificada e ação que atravesse essa passagem; nunca invente outra porta. cutReason vazio para ação contínua, não vazio somente para corte temporal/espacial realmente sustentado pela história. Não encene acontecimentos futuros. Use campos concisos, sem inventar informação incerta. A ação escrita deve corresponder aos estados físicos.";
export function withContinuitySchema<T extends {properties:object;required:string[]}>(schema:T){return {...schema,properties:{...schema.properties,continuity:continuitySchema},required:[...schema.required,"continuity"]};}
function rows<T>(v:unknown,fields:string[],max:number):T[]|undefined{
 if(!Array.isArray(v)||v.length>max||!v.every(r=>obj(r)&&fields.every(f=>str(r[f]))))return;
 return v.map(r=>Object.fromEntries(fields.map(f=>[f,(r[f] as string).trim()]))) as T[];
}
function state(v:unknown):PhysicalState|undefined{
 if(!obj(v))return;
 const positions=rows<Position>(v.positions,["character","location","anchor","posture"],3),objects=rows<ObjectState>(v.objects,["id","location","state","holder"],6);
 if(!positions||!objects||new Set(positions.map(p=>key(p.character))).size!==positions.length||new Set(objects.map(o=>key(o.id))).size!==objects.length)return;
 return {positions,objects};
}
export function readContinuity(v:unknown):Continuity|undefined{
 if(!obj(v)||typeof v.cutReason!=="string"||v.cutReason.length>200)return;
 const start=state(v.start),end=state(v.end),passages=rows<Passage>(v.passages,["id","from","to"],4),movements=rows<Movement>(v.movements,["character","from","to","via"],3);
 if(!start||!end||!passages||!movements)return;
 return {start,end,passages,movements,cutReason:v.cutReason.trim()};
}
type Scene={number:number;characters:string[];continuity?:unknown};
export function auditContinuity(scenes:(Scene|null)[]):Record<string,string[]>{
 const warnings:Record<string,string[]>={},positions=new Map<string,Position>(),objects=new Map<string,ObjectState>(),passages=new Map<string,Passage>();
 const eq=(a:string,b:string)=>key(a)===key(b);
 for(const scene of scenes){
  if(!scene)continue;
  const issues:string[]=[],c=readContinuity(scene.continuity);
  if(!c){warnings[scene.number]=["Continuidade física ainda não registrada; revise a ligação com as cenas vizinhas."];positions.clear();objects.clear();continue;}
  for(const p of c.passages){const prior=passages.get(key(p.id));if(prior&&!((eq(prior.from,p.from)&&eq(prior.to,p.to))||(eq(prior.from,p.to)&&eq(prior.to,p.from))))issues.push("Passagem "+p.id+" conecta ambientes diferentes dos registrados anteriormente.");else passages.set(key(p.id),p);}
  for(const name of scene.characters){
   const a=c.start.positions.find(p=>eq(p.character,name)),b=c.end.positions.find(p=>eq(p.character,name)),last=positions.get(key(name));
   if(!a||!b){issues.push("Posição inicial/final ausente: "+name+".");continue;}
   if(last&&!c.cutReason&&(!eq(last.location,a.location)||!eq(last.anchor,a.anchor)||!eq(last.posture,a.posture)))issues.push(name+" começa em posição diferente do último estado registrado.");
   if(!eq(a.location,b.location)){
    const m=c.movements.find(m=>eq(m.character,name)&&eq(m.from,a.location)&&eq(m.to,b.location));
    const p=m&&passages.get(key(m.via));
    if(!m||!p||!((eq(p.from,a.location)&&eq(p.to,b.location))||(eq(p.to,a.location)&&eq(p.from,b.location))))issues.push(name+" muda de ambiente sem passagem compatível.");
   }
   positions.set(key(name),b);
  }
  for(const o of c.start.objects){const last=objects.get(key(o.id));if(last&&!c.cutReason&&(!eq(last.location,o.location)||!eq(last.state,o.state)||!eq(last.holder,o.holder)))issues.push("Estado inicial inconsistente do objeto "+o.id+".");}
  for(const o of c.end.objects)objects.set(key(o.id),o);
  if(issues.length)warnings[scene.number]=[...new Set(issues)];
 }
 return warnings;
}
export function continuityContext(scene:unknown,previous?:unknown,next?:unknown){
 const get=(v:unknown)=>obj(v)?readContinuity(v.continuity):undefined;
 return {current:get(scene),previousEnd:get(previous)?.end,nextStart:get(next)?.start};
}
export function mergeContinuityWarnings(existing:Record<string,string[]>,scenes:(Scene|null)[]){
 const out={...existing};for(const [n,issues] of Object.entries(auditContinuity(scenes)))out[n]=[...new Set([...(out[n]||[]),...issues])];return out;
}
