// Only a draft YouTube Create scene may be replaced; existing later artifacts block a split.
export function shiftSceneMap<T>(map:Record<string,T>|undefined,number:number,count:number):Record<string,T>{
 const next:Record<string,T>={};
 for(const [key,value] of Object.entries(map||{})){
   const n=Number(key);
   if(!Number.isInteger(n)||n<0||String(n)!==key)throw new Error("Mapa de cenas inválido.");
   if(n===number)continue;
   next[String(n>number?n+count-1:n)]=value;
 }
 return next;
}
export function replaceYoutubeScene<T extends {number:number}>(existing:readonly T[],number:number,replacement:readonly T[],protectedScenes:readonly number[],maximum=60):T[]{
 if(!Number.isInteger(number)||number<1||existing.some((s,i)=>s.number!==i+1)||!existing.some(s=>s.number===number)||!replacement.length||replacement.some((s,i)=>s.number!==i+1))throw new Error("Sequência de cenas inválida.");
 if(replacement.length>1){
   if(protectedScenes.some(n=>n>=number))throw new Error("Não é seguro dividir esta cena porque há prompts, vídeos ou tarefas salvas nesta posição ou depois dela. As cenas existentes foram preservadas.");
   if(existing.length+replacement.length-1>maximum)throw new Error("A divisão ultrapassa o limite de "+maximum+" cenas. Encurte a história manualmente; nenhuma fala foi removida.");
 }
 return existing.flatMap(s=>s.number===number?replacement.map((v,i)=>({...v,number:number+i})): [{...s,number:s.number>number?s.number+replacement.length-1:s.number}]);
}
