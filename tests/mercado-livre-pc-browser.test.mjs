import assert from "node:assert/strict";
import test from "node:test";
import {requestCatalogBrowser} from "../src/components/marketplace/mercado-livre/catalog-browser.ts";

const body = {action: "generate_link", source_id: "MLB12345678"};
const job = {id: crypto.randomUUID(), action: body.action, value: "https://www.mercadolivre.com.br/p/MLB12345678"};
const base = "https://test.invalid";

async function usingBrowser(t, exchange, handler) {
  const fetches = [];
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, base + "/functions/v1/vitrine-private-catalog");
    assert.equal(options.headers.Authorization, "Bearer app-session");
    const request = JSON.parse(options.body);
    fetches.push(request);
    return Response.json(exchange(request));
  });
  const browser = {setTimeout, clearTimeout};
  if (handler) browser.chrome = {runtime: {
    sendMessage(id, message, callback) {
      messages.push(message);
      assert.equal(id, "ccnhieaanjejflfpfkmpnbpmcfeiljjl");
      callback(handler(message.type));
    },
  }};
  const previous = globalThis.window;
  globalThis.window = browser;
  try {
    const response = await requestCatalogBrowser(base, "app-session", body, new AbortController().signal);
    return {response, fetches, messages};
  } finally {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  }
}

test("uses the existing Modal action when the PC extension is absent", async (t) => {
  const {fetches} = await usingBrowser(t, () => ({affiliate_url: "https://meli.la/example"}));
  assert.deepEqual(fetches, [body]);
});

test("uses the PC exclusively and never sends the app session or proof to the extension", async (t) => {
  const trail = {
    catalog_pc_ping: {ready: true, protocol: 1},
    catalog_pc_start: {accepted: true},
    catalog_pc_status: {result: {status: "restricted"}},
  };
  const {fetches, messages} = await usingBrowser(t,
    () => ({job, proof: "server-proof"}),
    (type) => trail[type]);
  assert.deepEqual(fetches, [
    {...body, action: "catalog_pc_begin", operation: body.action},
    {...body, action: "catalog_pc_complete", operation: body.action, id: job.id,
      proof: "server-proof", result: {status: "restricted"}},
  ]);
  assert.deepEqual(messages, [
    {type: "catalog_pc_ping"},
    {...job, type: "catalog_pc_start"},
    {type: "catalog_pc_status", id: job.id},
  ]);
});
