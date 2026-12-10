// Conservative estimates: never treat prose duration or inferred speakers as exact.
export function estimateStoryDuration(source:string,clip=10):number|null{
 const lines=source.replace(/\*\*/g,"").split(/\r?\n/);
 const headings=lines.filter(l=>/^\s*(?:#{1,6}\s*)?Cena\s+\d+\b/i.test(l)).length;
 const speech=lines.flatMap(l=>{
  const t=l.trim();
  const dash=t.match(/^[—–]\s*(.+?)(?:\s+[—–]\s+.*)?$/);
  const named=t.match(/^[^:]{1,100}:\s*[—–]\s*(.+)$/);
  return dash?[dash[1]]:named?[named[1]]:[];
 });
 const words=speech.reduce((n,l)=>n+l.trim().split(/\s+/).length,0);
 if(!headings&&!words)return null;
 return Math.max(headings*clip,Math.ceil(words/2.5/clip)*clip);
}
export function missingExplicitSpeakers(source:string,cast:readonly {name:string}[]):string[]{
 const names=new Set(cast.map(c=>c.name.trim().toLocaleLowerCase("pt-BR")));
 const missing=new Set<string>();
 for(const raw of source.replace(/\*\*/g,"").split(/\r?\n/)){
  const line=raw.trim();
  // Only explicit dialogue labels and unambiguous attribution after a dash.
  const label=line.match(/^([\p{L}][\p{L}\p{M} '\-]{0,60}):\s*[—–]\s*.+$/u);
  const attribution=line.match(/^[—–].+\s[—–]\s*(?:gritou|respondeu|perguntou|disse|comentou|anunciou|sussurrou)\s+([\p{Lu}][\p{L}\p{M}\-]*(?:\s+(?:de|da|do|dos|das|[\p{Lu}][\p{L}\p{M}\-]*))*)/u);
  const before=line.match(/^([\p{Lu}][\p{L}\p{M}\-]*(?:\s+(?:de|da|do|[\p{Lu}][\p{L}\p{M}\-]*))*)\s+(?:respondeu|perguntou|disse|comentou|anunciou|sussurrou|gritou)(?:\s+[^:]*)?:$/u);
  const name=(label?.[1]??attribution?.[1]??before?.[1])?.trim();
  if(name&&!names.has(name.toLocaleLowerCase("pt-BR"))&&!/^narrador$/i.test(name))missing.add(name);
 }
 return [...missing];
}
