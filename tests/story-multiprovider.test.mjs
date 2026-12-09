import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../supabase/functions/story-studio/"+p,import.meta.url),"utf8");
test("creative and technical requests use independent models without legacy fallback",()=>{assert.match(read("creative/escritor.ts"),/qwen\/qwen3.8-27b/);assert.match(read("technical/adaptar.ts"),/openai\/gpt-oss-120b/);for(const p of ["creative/escritor.ts","technical/adaptar.ts"])assert.doesNotMatch(read(p),/shared\/providers|openrouter\/free|generativelanguage/);});
test("the writer does not receive reference backgrounds from the video compiler",()=>{assert.doesNotMatch(read("creative/escritor.ts"),/technical\/prompt|flow_identidade|referenceImagePath/);});
