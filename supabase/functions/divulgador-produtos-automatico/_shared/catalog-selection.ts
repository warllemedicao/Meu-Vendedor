/**
 * A bounded keyset scan of the complete external catalog. The caller persists
 * the returned position before its next scheduled invocation.
 * Randomness comes from a random starting key plus shuffling each batch;
 * it does not claim mathematically uniform sampling of all catalog items.
 */
export type Key = {shop_id:string; item_id:string};
export type Position = {pivot:Key; after:Key|null; wrapped:boolean};
export type ScanResult = {kind:"selected"; key:Key} | {kind:"continue"; position:Position} | {kind:"exhausted"};
function compare(a:Key,b:Key):number {
  return a.shop_id < b.shop_id ? -1 : a.shop_id > b.shop_id ? 1 : a.item_id < b.item_id ? -1 : a.item_id > b.item_id ? 1 : 0;
}
export function randomPosition(random:()=>number=Math.random):Position {
  const shop_id=String(Math.floor(random()*1_000_000_000_000));
  const item_id=String(Math.floor(random()*1_000_000_000_000));
  const pivot={shop_id,item_id};
  return {pivot,after:pivot,wrapped:false};
}
export async function scanCatalog(
  position:Position,
  page:(after:Key|null, limit:number)=>Promise<Key[]>,
  reserveEligible:(key:Key)=>Promise<boolean>,
  random:()=>number=Math.random,
  limit=40,
):Promise<ScanResult> {
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error("invalid_scan_limit");
  const raw=await page(position.after,limit);
  if(raw.length>limit||raw.some((key,i)=>(i>0&&compare(raw[i-1],key)>=0)||
      (position.after!==null&&compare(position.after,key)>=0)))throw new Error("invalid_catalog_cursor");
  const keys=position.wrapped?raw.filter(key=>compare(key,position.pivot)<=0):raw;
  const reordered=[...keys];
  for(let i=reordered.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));[reordered[i],reordered[j]]=[reordered[j],reordered[i]];
  }
  for(const key of reordered)if(await reserveEligible(key))return {kind:"selected",key};
  if(position.wrapped&&(raw.length<limit||keys.length<raw.length||keys.some(key=>compare(key,position.pivot)===0)))
    return {kind:"exhausted"};
  if(!position.wrapped&&raw.length<limit)
    return {kind:"continue",position:{...position,after:null,wrapped:true}};
  if(!keys.length)return {kind:"exhausted"};
  return {kind:"continue",position:{...position,after:keys[keys.length-1]}};
}
