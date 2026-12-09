import test from "node:test";
import assert from "node:assert/strict";
import { auditContinuity, readContinuity, continuityContext } from "../supabase/functions/story-studio/shared/continuidade/estado.ts";
const position=(location,anchor)=>({character:"Galeto",location,anchor,posture:"em pé"});
const door=(state)=>({id:"porta-principal",location:"entrada",state,holder:"ninguém"});
const passage={id:"porta-principal",from:"rua",to:"sala"};
const scene=(number,start,end,opts={})=>({number,characters:["Galeto"],continuity:{start:{positions:[start],objects:[door(number===1?"fechada":"aberta")]},end:{positions:[end],objects:[door("aberta")]},passages:[passage],movements:[],cutReason:"",...opts}});
test("physical handoff preserves the same entrance",()=>{
 const a=scene(1,position("rua","calçada"),position("rua","soleira"));
 const b=scene(2,position("rua","soleira"),position("sala","entrada"),{movements:[{character:"Galeto",from:"rua",to:"sala",via:"porta-principal"}]});
 assert.deepEqual(auditContinuity([a,b]),{});
 assert.deepEqual(continuityContext(b,a).previousEnd,a.continuity.end);
});
test("detect wrong door, teleportation and mismatched starting position",()=>{
 const a=scene(1,position("rua","calçada"),position("rua","soleira"));
 const b=scene(2,position("cozinha","porta lateral"),position("sala","entrada"),{passages:[{id:"porta-principal",from:"cozinha",to:"sala"}]});
 assert.equal(auditContinuity([a,b])["2"].length,3);
});
test("legacy scene is not falsely certified",()=>{
 assert.equal(readContinuity(undefined),undefined);
 assert.ok(auditContinuity([{number:1,characters:["Galeto"]}])["1"].length);
});
