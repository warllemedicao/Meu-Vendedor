import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source = readFileSync(new URL("../src/components/videos/ProductFlowProduction.tsx", import.meta.url), "utf8");
const body = source.slice(source.indexOf("    let stage ="), source.indexOf('    throw new Error("O Google Flow não confirmou prontidão'));
const run = new Function("call", "delay", "signal", "return (async () => {" + body + "; throw new Error(stage); })()");
test("recover absent Chrome once and wait for readiness", async () => {
  const calls = []; let reads = 0;
  await run(async action => { calls.push(action); if(action === "start") return {}; return ++reads === 1 ? {ready:false,stage:"chrome_not_running"} : {ready:true}; }, async()=>{}, undefined);
  assert.deepEqual(calls, ["ready","start","ready"]);
});
test("persistent absent Chrome cannot repeatedly restart or generate", async () => {
  const calls = [];
  await assert.rejects(run(async action => { calls.push(action); return {ready:false,stage:"chrome_not_running"}; },async()=>{},undefined), /chrome_not_running/);
  assert.equal(calls.filter(x=>x==="start").length,1);
  assert.ok(!calls.includes("stage"));
});
test("unready live editor is never restarted", async () => {
  const calls = [];
  await assert.rejects(run(async action => { calls.push(action); return {ready:false,stage:"flow_control_not_ready"}; },async()=>{},undefined), /flow_control_not_ready/);
  assert.ok(calls.every(x=>x==="ready"));
});
test("generation command remains explicit and unique", () => {
  assert.equal((source.match(/await call\("stage",/g)||[]).length,1);
});


test("home do Flow em Chrome ativo recebe uma recuperação de navegação sem gerar", async () => {
 const calls=[]; let reads=0;
 await run(async action=>{calls.push(action); if(action==="start")return {}; return ++reads===1?{ready:false,stage:"flow_project_not_active"}:{ready:true};},async()=>{},undefined);
 assert.deepEqual(calls,["ready","start","ready"]);
});

test("closed Flow assistant panel receives exactly one safe Start, not a generation", async () => {
  const calls = []; let reads = 0;
  await run(async action => { calls.push(action); if(action === "start") return {}; return ++reads === 1 ? {ready:false,stage:"flow_agent_panel_closed"} : {ready:true}; }, async()=>{}, undefined);
  assert.deepEqual(calls, ["ready","start","ready"]);
  const pending=[];
  await assert.rejects(run(async action=>{pending.push(action); return {ready:false,stage:"flow_agent_panel_closed"};},async()=>{},undefined),/flow_agent_panel_closed/);
  assert.equal(pending.filter(x=>x==="start").length,1);
  assert.ok(!pending.includes("stage"));
});
