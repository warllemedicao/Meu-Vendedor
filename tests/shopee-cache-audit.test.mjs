import assert from "node:assert/strict";
import test from "node:test";
import { handleShopeeCatalogCache } from "../worker/shopee-catalog-cache.ts";

test("Cloudflare cache key isolates accounts and reuses only a short-lived first page", async () => {
  const entries = new Map();
  globalThis.caches = { default: {
    match: async request => entries.get(request.url)?.cached ?? null,
    put: async (request, response) => entries.set(request.url, { cached: response.clone() }),
  }};
  let authCalls = 0;
  let functionCalls = 0;
  const priorFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/auth/v1/user")) {
      authCalls++;
      return Response.json({ id: init?.headers?.Authorization?.includes("account-b") ? "b" : "a" });
    }
    functionCalls++;
    return Response.json({ products: [{ external_id: "1:1" }], hasNextPage: true });
  };
  try {
    const env = { MV_SUPABASE_PUBLISHABLE_KEY: "public-key" };
    const make = (token, extra = {}) => new Request("https://example.com/api/shopee-catalog", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "browse_products", connectionId: "c1", page: 1, keyword: "", sort: "sales", cursor: null, ...extra }),
    });
    assert.equal((await handleShopeeCatalogCache(make("account-a"), env)).status, 200);
    const hit = await handleShopeeCatalogCache(make("account-a"), env);
    assert.equal(hit.headers.get("X-Meu-Vendedor-Cache"), "hit");
    assert.equal(authCalls, 2);
    assert.equal(functionCalls, 1);
    assert.equal((await handleShopeeCatalogCache(make("account-b"), env)).headers.get("X-Meu-Vendedor-Cache"), "miss");
    assert.equal((await handleShopeeCatalogCache(make("account-a",{fallback:true}), env)).headers.get("X-Meu-Vendedor-Cache"), "miss");
    assert.equal((await handleShopeeCatalogCache(make("account-a",{page:2}), env)).headers.get("X-Meu-Vendedor-Cache"), "miss");
    assert.equal((await handleShopeeCatalogCache(make("account-a",{page:2}), env)).headers.get("X-Meu-Vendedor-Cache"), "miss");
    const firstEntry=entries.values().next().value;
    const expired=new Response(firstEntry.cached.clone().body,firstEntry.cached);
    expired.headers.set("X-Shopee-Expires","0");
    firstEntry.cached=expired;
    assert.equal((await handleShopeeCatalogCache(make("account-a"), env)).headers.get("X-Meu-Vendedor-Cache"), "miss");
  } finally {
    globalThis.fetch = priorFetch;
    delete globalThis.caches;
  }
});
