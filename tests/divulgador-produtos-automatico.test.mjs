import test from 'node:test';
import assert from 'node:assert/strict';
import {advance,eligible,terminal} from '../supabase/functions/divulgador-produtos-automatico/_shared/orchestrator.ts';
const valid={platform:'shopee',externalId:'123:456',productId:'product',title:'Item',active:true,available:true,imageValid:true};
const initial=()=>({id:'job',userId:'user',phase:'selecting',version:0,nextRunAt:0});
function harness(overrides={}){
 let state=initial(), calls=[];
 const store={save:async(prev,change)=>{assert.equal(prev.version,state.version,'exclusive compare-and-swap');state={...state,...change,version:state.version+1};return state}};
 const services={
 select:async()=>({candidate:valid,referenceIds:['ref']}),
 link:async()=> 'https://s.shopee.com.br/example',
 analyze:async()=>({prompt:'Apresente o produto.'}),
 start:async()=> 'ready',
 generate:async()=>{calls.push('generate');return 'started'},
 observe:async()=> 'ready',
 download:async()=> 'private-output-id',
 finalize:async()=>{calls.push('finalize')},
 ...overrides};
 return {store,services,calls,current:()=>state,step:async(now=1000)=>advance(state,store,services,now)};
}
test('somente as condições de elegibilidade solicitadas são obrigatórias',()=>{
 assert.equal(eligible(valid),true);
 for(const key of ['active','available','imageValid'])assert.equal(eligible({...valid,[key]:false}),false);
 assert.equal(eligible({...valid,externalId:'incorrect'}),false);
});
test('executa pipeline sem navegador do usuário; concluir só depois do MP4',async()=>{
 const h=harness();
 for(const phase of ['linking','analyzing','starting','ready_to_send','monitoring'])assert.equal((await h.step()).phase,phase);
 assert.equal(h.calls.filter(c=>c==='generate').length,1);
 assert.equal((await h.step(91000)).phase,'downloading');
 assert.equal((await h.step(91000)).phase,'finalizing');
 assert.equal((await h.step(91000)).phase,'completed');
 assert.deepEqual(h.calls,['generate','finalize']);
 assert.equal(terminal(h.current()),true);
});
test('resposta ambígua depois de Gerar não dispara novo vídeo',async()=>{
 let generates=0;
 const h=harness({generate:async()=>{generates++;throw new Error('timeout')},observe:async()=> 'pending'});
 for(let i=0;i<5;i++)await h.step();
 assert.equal(h.current().phase,'monitoring');
 await h.step(91000);await h.step(106000);
 assert.equal(generates,1);
 assert.equal((await h.step(850000)).phase,'needs_review');
});
test('retomada de tarefa em sending não repete o efeito',async()=>{
 const h=harness();
 await h.store.save(h.current(),{phase:'sending',generationRequestedAt:1000});
 assert.equal((await h.step(91000)).phase,'downloading');
 assert.deepEqual(h.calls,[]);
});
test('Flow ocupado espera; não gera sem reserva do navegador',async()=>{
 const h=harness({start:async()=> 'busy'});
 for(let i=0;i<4;i++)await h.step();
 assert.equal(h.current().phase,'starting');
 assert.equal(h.current().nextRunAt,31000);
 assert.deepEqual(h.calls,[]);
});
test('produto indisponível, ausência de imagem ou duplicidade no seletor param antes de link',async()=>{
 for(const s of [null,{candidate:{...valid,available:false},referenceIds:['ref']},{candidate:valid,referenceIds:[]}]){
  const h=harness({select:async()=>s});
  assert.equal((await h.step()).phase,'failed');
 }
});
test('link ou prompt inválidos não iniciam Flow',async()=>{
 const h=harness({link:async()=> 'http://example.com'});
 await h.step();assert.equal((await h.step()).phase,'failed');assert.deepEqual(h.calls,[]);
 const j=harness({analyze:async()=>({prompt:' '})});
 await j.step();await j.step();assert.equal((await j.step()).phase,'failed');assert.deepEqual(j.calls,[]);
});
test('erro de download não cria segundo vídeo nem conclui produto',async()=>{
 const h=harness({download:async()=>''});
 for(let i=0;i<5;i++)await h.step();
 await h.step(91000);assert.equal((await h.step(91000)).phase,'needs_review');
 assert.deepEqual(h.calls,['generate']);
});

test('lote sem produto elegível continua a seleção em vez de marcar catálogo esgotado',async()=>{
 const h=harness({select:async()=>({continue:true})});
 assert.equal((await h.step()).phase,'selecting');
 assert.equal(h.current().nextRunAt,2000);
});

test('produto divulgado manualmente enquanto o job aguardava volta à seleção',async()=>{
 const h=harness({start:async()=> 'product_already_divulged'});
 for(let i=0;i<3;i++)await h.step();
 assert.equal((await h.step()).phase,'selecting');
 assert.equal(h.current().candidate,undefined);
 assert.deepEqual(h.calls,[]);
});

test('last reconciliation can rescue a ready video even after the timeout',async()=>{
 const h=harness({observe:async()=> 'ready'});
 for(let i=0;i<5;i++)await h.step();
 assert.equal((await h.step(850000)).phase,'downloading');
 assert.deepEqual(h.calls,['generate']);
});


test('editor de Produtos não pronto nunca chega ao comando Gerar',async()=>{
 const h=harness({start:async()=> 'not_ready'});
 for(let i=0;i<3;i++)await h.step();
 assert.equal((await h.step(1000)).phase,'starting');
 assert.equal((await h.step(31000)).phase,'starting');
 assert.equal((await h.step(61000)).phase,'failed');
 assert.equal(h.current().failure,'flow_editor_not_ready');
 assert.deepEqual(h.calls,[]);
});
test('rejeição comprovadamente anterior ao clique não espera a geração nem repete o envio',async()=>{
 const h=harness({generate:async()=>({beforeDispatchFailure:'stage_pre_dispatch_flow_project_not_active'})});
 for(let i=0;i<5;i++)await h.step();
 assert.equal(h.current().phase,'needs_review');
 assert.match(h.current().failure,/stage_pre_dispatch/);
});


test('aprovação de créditos não confirmada permanece identificada e nunca repete Gerar',async()=>{
 const h=harness({observe:async()=>({state:'pending',reason:'credit_approval_unverified'})});
 for(let i=0;i<5;i++)await h.step();
 assert.equal((await h.step(91000)).observation,'credit_approval_unverified');
 assert.equal((await h.step(850000)).failure,'credit_approval_unverified');
 assert.deepEqual(h.calls,['generate']);
});
test('falha explícita do Flow preserva motivo em vez de informar falha genérica',async()=>{
 const h=harness({observe:async()=>({state:'failed',reason:'flow_credits_exhausted'})});
 for(let i=0;i<5;i++)await h.step();
 assert.equal((await h.step(91000)).failure,'flow_credits_exhausted');
 assert.deepEqual(h.calls,['generate']);
});
