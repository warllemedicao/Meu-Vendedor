import assert from "node:assert/strict";
import test from "node:test";
import {requestCatalogBrowser, desktopPaginationAvailable} from "../src/components/marketplace/mercado-livre/catalog-browser.ts";

const body = {action: "generate_link", source_id: "MLB12345678"};
const job = {id: crypto.randomUUID(), action: body.action, value: "https://www.mercadolivre.com.br/p/MLB12345678"};
const base = "https://test.invalid";

async function usingBrowser(t, exchange, handler, action = body, mode = null) {
  const fetches = [];
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, base + "/functions/v1/vitrine-private-catalog");
    assert.equal(options.headers.Authorization, "Bearer app-session");
    const request = JSON.parse(options.body);
    fetches.push(request);
    return Response.json(exchange(request));
  });
  const browser = {setTimeout, clearTimeout, localStorage: {getItem: () => mode}};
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
    const response = await requestCatalogBrowser(base, "app-session", action, new AbortController().signal, "fixture-user");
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

test("continues through the capable desktop extension with a server-issued cursor", async (t) => {
  const desktopJob = {id: crypto.randomUUID(), action: "catalog_page", value: "", offset: 48};
  const payload = {action: "catalog_page", cursor: "server-cursor"};
  const result = {status: "collected", products: [], next_offset: 72};
  const trail = {
    catalog_pc_ping: {ready: true, protocol: 1, pagination: true},
    catalog_pc_start: {accepted: true},
    catalog_pc_status: {result},
  };
  const {fetches, messages} = await usingBrowser(t, () => ({job: desktopJob, proof: "proof"}),
    (type) => trail[type], payload);
  assert.deepEqual(fetches, [
    {...payload, action: "catalog_pc_begin", operation: "catalog_page"},
    {...payload, action: "catalog_pc_complete", operation: "catalog_page", id: desktopJob.id, proof: "proof", result, offset: 48},
  ]);
  assert.deepEqual(messages[1], {...desktopJob, type: "catalog_pc_start"});
});

test("a newer desktop starts one page on refresh, while old readers retain refresh compatibility", async (t) => {
  const desktopJob = {id: crypto.randomUUID(), action: "catalog_page", value: "", offset: 0};
  const trail = {
    catalog_pc_ping: {ready: true, protocol: 1, pagination: true},
    catalog_pc_start: {accepted: true},
    catalog_pc_status: {result: {status: "empty"}},
  };
  const {fetches} = await usingBrowser(t, () => ({job: desktopJob, proof: "proof"}),
    (type) => trail[type], {action: "refresh_catalog"});
  assert.deepEqual(fetches[0], {action: "catalog_pc_begin", operation: "catalog_page"});
  assert.equal(fetches[1].offset, 0);
});

test("a continuation never switches to Modal or an old Chrome extension", async (t) => {
  const {response, fetches} = await usingBrowser(t, () => ({}), () => ({ready: true, protocol: 1}),
    {action: "catalog_page", cursor: "server-cursor"});
  assert.equal(response.status, 409);
  assert.deepEqual(fetches, []);
});


test("prefetch is enabled only for a desktop with pagination capability", async () => {
  const previous = globalThis.window;
  try {
    for (const [reply, expected] of [[undefined, false], [{ready: true, protocol: 1}, false], [{ready: true, protocol: 1, pagination: true}, true]]) {
      globalThis.window = {setTimeout, clearTimeout, chrome: {runtime: {sendMessage(id, message, callback) {callback(reply);}}}};
      assert.equal(await desktopPaginationAvailable("fixture-user"), expected);
    }
  } finally {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  }
});

test("PC mode preserves the catalog without attempting Modal when the extension is absent", async (t) => {
  const {response, fetches} = await usingBrowser(t, () => ({}), undefined, body, "pc");
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "pc_extension_unavailable");
  assert.deepEqual(fetches, []);
});

test("Modal mode does not probe the extension even after the PC was recognized", async (t) => {
  const {fetches, messages} = await usingBrowser(t, () => ({}),
    () => ({ready: true, protocol: 1}), body, "modal");
  assert.deepEqual(messages, []);
  assert.deepEqual(fetches, [body]);
});
