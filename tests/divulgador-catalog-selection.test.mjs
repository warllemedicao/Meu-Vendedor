import test from 'node:test';
import assert from 'node:assert/strict';
import {scanCatalog} from '../supabase/functions/divulgador-produtos-automatico/_shared/catalog-selection.ts';
const keys=['1','2','3','4','5','6'].map(shop_id=>({shop_id,item_id:'1'}));
const page=async(after,limit)=>keys.filter(key=>!after||key.shop_id>after.shop_id).slice(0,limit);
test('varre outras páginas, contorna o fim e encontra produto anterior ao ponto aleatório',async()=>{
 let position={pivot:keys[3],after:keys[3],wrapped:false};
 const visited=[];
 for(let i=0;i<8;i++){
  const result=await scanCatalog(position,page,async key=>{visited.push(key.shop_id);return key.shop_id==='2'},()=>0.99,2);
  if(result.kind==='selected'){assert.equal(result.key.shop_id,'2');assert.deepEqual(visited,['5','6','1','2']);return}
  assert.equal(result.kind,'continue');position=result.position;
 }
 assert.fail('não encontrou produto');
});
test('esgotamento só depois de percorrer todo o catálogo, sem duplicar identidade',async()=>{
 let position={pivot:keys[2],after:keys[2],wrapped:false};const visited=[];
 for(let i=0;i<8;i++){
  const result=await scanCatalog(position,page,async key=>{visited.push(key.shop_id);return false},()=>0.99,2);
  if(result.kind==='exhausted'){assert.deepEqual(visited.sort(),['1','2','3','4','5','6']);return}
  assert.equal(result.kind,'continue');position=result.position;
 }
 assert.fail('não encerrou');
});
test('reserva concorrente rejeitada é ignorada e não impede escolher outro produto',async()=>{
 const result=await scanCatalog({pivot:keys[0],after:keys[0],wrapped:false},page,async key=>key.shop_id==='3',()=>0.99,3);
 assert.equal(result.kind,'selected');assert.equal(result.key.shop_id,'3');
});
