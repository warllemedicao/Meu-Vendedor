import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(new URL("../src/components/videos/ProductFlowProduction.tsx", import.meta.url), "utf8");
test("Products progress is explicitly estimated and accessible", () => {
  assert.match(source, /role="progressbar"/);
  assert.match(source, /aria-valuenow=\{percent\}/);
  assert.match(source, /Progresso estimado da produção/);
  assert.match(source, /motion-safe:animate-pulse/);
  assert.match(source, /aspect-\[9\/16\] w-28/);
  assert.match(source, /blur-xl/);
  assert.match(source, /size-9 place-items-center/);
  assert.match(source, /strokeDasharray=/);
  assert.match(source, /{percent}%/);
  assert.ok(source.indexOf("Arquivo recebido não é um MP4 válido") < source.indexOf("setPercent(100)"));
  assert.ok(!source.includes("Em produção"));
});
test("Only fresh terminal notices of the active generation are surfaced", () => {
  assert.ok(source.includes("notice.fresh === true && notice.terminal === true && generationConfirmed.current && !downloadStarted.current"));
  assert.ok(source.includes("previous : [notice]"));
  assert.ok(!source.includes("slice(-5)"));
  assert.ok(source.includes("setFlowNotices([]); setError("));
});
test("Preserve single explicit generation, grace period and optional viewer", () => {
  assert.equal((source.match(/await call\("stage",/g) || []).length, 1);
  assert.ok(source.includes("}, 20_000)"));
  assert.ok(source.includes("Manter navegador aberto"));
  assert.ok(source.includes("Exibir navegador"));
});
