import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createVideoGenerationHandler } from "../supabase/functions/video-generation/_shared/service.ts";
import { routeAdvertisingScript } from "../supabase/functions/video-generation/_shared/script-router.ts";
import { handleGoogleFlow } from "../worker/google-flow.ts";

const reviewer = "428e481c-27a8-48d9-b680-758bd6eb7abf";
const owner = "11111111-1111-4111-8111-111111111111";

test("review access is private, never consumes the source credentials in SQL, and enforces the daily budget", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated, anon, service_role;
      create table public.mv_story_automate_devices (user_id uuid not null);
      create table public.mv_story_automate_jobs (user_id uuid not null);
      grant insert on public.mv_story_automate_devices, public.mv_story_automate_jobs to service_role;
    `);
    for (const name of ["20261104000100_affiliate_base.sql", "20261104000200_marketplace_connections.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
    }
    await db.exec(`
      create table public.mv_shopee_feed_items (
        connection_id uuid, shop_id text, item_id text, content jsonb,
        feed_day date, updated_at timestamptz, reference_id text
      );
    `);
    const migration = new URL("../supabase/migrations/20261213015026_shopee_review_access.sql", import.meta.url);
    await db.exec(await readFile(migration, "utf8"));
    await db.query("insert into auth.users values ($1),($2)", [reviewer, owner]);
    const { rows: connections } = await db.query(`
      insert into public.mv_connections (user_id,platform_id,status)
      values ($1,'shopee','connected'),($2,'shopee','disconnected')
      returning id, user_id, status
    `, [owner, reviewer]);
    const source = connections.find(c => c.user_id === owner).id;
    const evaluation = connections.find(c => c.user_id === reviewer).id;
    await db.query("insert into public.mv_connection_secrets values ($1,'synthetic-test-ciphertext')", [source]);
    await db.query("insert into public.mv_shopee_review_access values ($1,$2)", [reviewer, source]);
    const { rows: products } = await db.query(`
      insert into public.mv_products (user_id,connection_id,platform_id,external_id,shop_id,item_id,title,product_url,image_url)
      values ($1,$2,'shopee','1:3','1','3','Owner item','https://shopee.com.br/product/1/3','https://example.test/a.png'),
             ($3,$4,'shopee','1:2','1','2','Review item','https://shopee.com.br/product/1/2','https://example.test/b.png')
      returning id,user_id
    `, [owner, source, reviewer, evaluation]);
    await db.query(`
      insert into public.mv_shopee_feed_items values
        ($1,'1','2','{"photos":[{"url":"https://example.test/c.png"}]}',current_date,now(),'fixture'),
        ($1,'1','3','{"description":"Owner item","photos":[{"url":"https://example.test/d.png"}]}',current_date,now(),'fixture')
    `, [source]);

    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [reviewer]);
    assert.deepEqual((await db.query("select title from public.mv_products")).rows, [{ title: "Review item" }]);
    for (const table of ["mv_connection_secrets", "mv_shopee_review_access", "mv_shopee_review_usage"]) {
      await assert.rejects(db.query(`select * from public.${table}`), /permission denied/i);
    }
    await assert.rejects(db.query("select * from public.mv_shopee_review_context($1)", [reviewer]), /permission denied/i);
    await assert.rejects(db.query("update public.mv_connections set status = 'connected'"), /permission denied/i);
    await db.exec("reset role; set role service_role");
    assert.deepEqual((await db.query("select * from public.mv_shopee_review_context($1)", [reviewer])).rows,
      [{ review_connection_id: evaluation, source_connection_id: source, source_user_id: owner }]);
    assert.equal((await db.query("select * from public.mv_shopee_review_context($1)", [owner])).rows.length, 0);
    assert.deepEqual((await db.query(`
      select external_id,images from public.mv_shopee_review_card_content($1,array['1:2','1:3'])
    `, [reviewer])).rows, [{ external_id: "1:2", images: 2 }]);
    const attempts = await Promise.all(Array.from({ length: 12 }, () =>
      db.query("select public.mv_shopee_review_consume($1,'link') as allowed", [reviewer])));
    assert.equal(attempts.filter(result => result.rows[0].allowed).length, 10);
    assert.equal((await db.query("select public.mv_shopee_review_consume($1,'link') as allowed", [owner])).rows[0].allowed, false);
    const lock = crypto.randomUUID();
    await db.query("select public.mv_acquire_connector_lock($1,$2)", [reviewer, lock]);
    await assert.rejects(db.query("select public.mv_save_generated_link($1,$2,$3,$4)",
      [reviewer, lock, products.find(x => x.user_id === owner).id, "https://s.shopee.com.br/test"]), /product_not_found/);
    const generated = await db.query("select public.mv_save_generated_link($1,$2,$3,$4) as link",
      [reviewer, lock, products.find(x => x.user_id === reviewer).id, "https://s.shopee.com.br/test"]);
    assert.equal(generated.rows[0].link.url, "https://s.shopee.com.br/test");
    for (const table of ["mv_story_automate_devices", "mv_story_automate_jobs"]) {
      await assert.rejects(db.query(`insert into public.${table} values ($1)`, [reviewer]), /check constraint/);
      await db.query(`insert into public.${table} values ($1)`, [owner]);
    }
    assert.equal(connections.find(c => c.user_id === reviewer).status, "disconnected");
  } finally {
    await db.close();
  }
});

test("marketing review uses the existing local script and never fetches balances or enqueues a robot", async () => {
  const forbidden = () => assert.fail("A review request called a paid provider or a shared wallet");
  const handler = createVideoGenerationHandler({
    authenticate: async () => reviewer,
    generateReviewScript: input => routeAdvertisingScript(input, { fetcher: forbidden }),
    generateScriptWithFallback: forbidden,
    enqueueJob: forbidden,
    productionServiceBalances: forbidden,
    productionReadiness: forbidden,
    geminiApiKey: forbidden,
  });
  const call = body => handler(new Request("https://example.test/video-generation", {
    method: "POST", headers: { Authorization: "Bearer session" }, body: JSON.stringify(body),
  }));
  assert.equal((await call({ action: "enqueue-job" })).status, 403);
  assert.deepEqual(await (await call({ action: "service-balances" })).json(), { services: [] });
  const caps = await (await call({ action: "capabilities" })).json();
  assert.equal(caps.billing.paidGenerationAllowed, false);
  const result = await call({ action: "generate-script", configuration: {
    templateId: "wearing-product", scenePresetId: "fashion-studio", durationSeconds: 8,
    format: "9:16", targetAudience: "pessoas interessadas", product: { name: "Camiseta", description: "Algodão", price: "R$ 39", features: "Leve" },
  } });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).provider, "local");
});

test("Flow shows an empty review status without touching the executor", async () => {
  const env = {
    MV_SUPABASE_PUBLISHABLE_KEY: "public-test-key",
    GOOGLE_FLOW_SESSIONS: { getByName: () => assert.fail("Review opened a Flow session") },
  };
  const call = action => handleGoogleFlow(new Request(`https://app.example/api/google-flow/${action}`, {
    method: "POST", headers: { Origin: "https://app.example", "Content-Type": "application/json", Authorization: "Bearer " + "a".repeat(40) },
  }), env, async () => Response.json({ id: reviewer, email: "review@example.test", email_confirmed_at: "2026-11-06" }));
  assert.equal((await (await call("status")).json()).state, "disconnected");
  assert.equal((await call("start")).status, 403);
});

test("marketplace isolates the review session and uses only approved Shopee operations", async () => {
  const { registerHooks } = await import("node:module");
  const { encryptionKey, encryptCredentials } = await import("../supabase/functions/marketplace/_shared/credentials.ts");
  const key = btoa("x".repeat(32));
  const secret = await encryptCredentials({ appId: "mock-source", secret: "fixture-only" }, await encryptionKey(key), owner);
  const reviewConnection = "11111111-0000-4000-8000-111111111111";
  const sourceConnection = "11111111-0000-4000-8000-222222222222";
  const productId = "11111111-0000-4000-8000-333333333333";
  const foreignProductId = "22222222-0000-4000-8000-333333333333";
  const budget = [];
  const providerCalls = [];
  const catalogCursors = [];
  let handler;
  let savedProduct;
  let routed;
  const priorDeno = globalThis.Deno;
  const priorFetch = globalThis.fetch;
  const clientKey = Symbol.for("shopee-review-test-db");

  globalThis.Deno = {
    env: { get: name => ({
      MV_CREDENTIAL_ENCRYPTION_KEY: key,
      SHOPEE_TURSO_DATABASE_URL: "libsql://catalog.example.test",
      SHOPEE_TURSO_AUTH_TOKEN: "test-only",
    })[name] },
    serve: callback => { handler = callback; },
  };
  globalThis[clientKey] = {
    auth: { getUser: async token => ({ data: { user: token === "review-session" ? { id: reviewer } : null } }) },
    from(table) {
      const filters = {};
      const api = {
        eq(field, value) { filters[field] = value; return api; },
        upsert(rows) {
          assert.equal(table, "mv_products");
          assert.equal(rows.user_id, reviewer);
          assert.equal(rows.connection_id, reviewConnection);
          assert.equal(rows.title, "Ração para cães");
          savedProduct = { id: productId, ...rows };
          return { select: () => ({ single: async () => ({ data: savedProduct }) }) };
        },
        select() { return api; },
        async maybeSingle() {
          if (table === "mv_connections") {
            assert.deepEqual(filters, { user_id: reviewer, platform_id: "shopee" });
            return { data: { id: reviewConnection } };
          }
          assert.equal(table, "mv_products");
          assert.equal(filters.user_id, reviewer);
          assert.equal(filters.connection_id, reviewConnection);
          return { data: filters.id === productId ? savedProduct : null };
        },
        async single() {
          assert.equal(table, "mv_connection_secrets");
          assert.deepEqual(filters, { connection_id: sourceConnection });
          return { data: { encrypted_value: secret } };
        },
      };
      return api;
    },
    rpc(name, args) {
      assert.equal(args.p_user_id ?? args.p_owner, reviewer);
      switch (name) {
        case "mv_shopee_review_context":
          return { maybeSingle: async () => ({ data: { review_connection_id: reviewConnection, source_connection_id: sourceConnection, source_user_id: owner } }) };
        case "mv_shopee_review_consume": budget.push(args.p_operation); return { data: true };
        case "mv_acquire_connector_lock":
        case "mv_release_connector_lock": return { data: true };
        case "mv_save_generated_link":
          assert.equal(args.p_product_id, productId);
          return { data: { url: args.p_url } };
        default: assert.fail(`Unexpected database operation: ${name}`);
      }
    },
  };

  globalThis.fetch = async (input, options) => {
    if (String(input) === "https://catalog.example.test/v2/pipeline") {
      const { requests: [request] } = JSON.parse(options.body);
      if (request.type === "batch") {
        assert.match(request.batch.steps[1].stmt.sql, /catalog_usage/);
        return Response.json({ results: [{ type: "ok", response: { result: {
          step_errors: [null, null, null, null], step_results: [{}, {}, {}, null],
        } } }] });
      }
      const { stmt } = request;
      if (stmt.sql.startsWith("SELECT rows_read")) {
        return Response.json({ results: [{ type: "ok", response: { result: { rows: [], cols: [] } } }] });
      }
      const args = stmt.args.map(arg => arg.value);
      assert.ok(args.includes(sourceConnection));
      assert.ok(!args.includes(reviewConnection));
      const cardQuery = stmt.sql.includes("json_object('photos'");
      let rows;
      if (cardQuery) {
        rows = [["1", "2", JSON.stringify({ photos: [{ url: "https://example.test/a" }, { url: "https://example.test/b" }] })]];
      } else {
        // The indexed keyword+category query binds the source scope first,
        // followed by the keyset cursor, scoped FTS expression, category,
        // limit and offset. The previous category-first fixture mistook the
        // current page limit (13) for a cursor and returned an empty page.
        assert.match(stmt.sql, /catalog_search CROSS JOIN catalog_active/);
        assert.match(stmt.sql, /m\.connection_id=\? AND \(m\.shop_id,m\.item_id\)>\(\?,\?\)/);
        assert.match(stmt.sql, /c\.connection_id=m\.connection_id/);
        assert.equal(args.length, 7);
        const [scope, shop, item, match, categories, limit, offset] = args;
        assert.equal(scope, sourceConnection);
        assert.equal(match, `scope : "${sourceConnection.replaceAll("-", "")}" AND terms : ("ração"*)`);
        assert.equal(categories, '["100631"]');
        assert.equal(limit, "13");
        assert.equal(offset, "0");
        assert.deepEqual([shop, item], catalogCursors.length === 0 ? ["", ""] : ["1", "13"]);
        catalogCursors.push([shop, item]);
        rows = item === "13" ? [] : Array.from({ length: 13 }, (_, i) => ["1", String(i + 2)]);
      }
      return Response.json({ results: [{ type: "ok", response: { result: {
        cols: (cardQuery ? ["shop_id", "item_id", "content"] : ["shop_id", "item_id"]).map(name => ({ name })),
        rows: rows.map(row => row.map(value => ({ type: "text", value }))),
      } } }] });
    }
    assert.equal(String(input), "https://open-api.affiliate.shopee.com.br/graphql");
    assert.match(options.headers.Authorization, /Credential=mock-source,/);
    const { query } = JSON.parse(options.body);
    providerCalls.push(query);
    if (query.includes("generateShortLink")) {
      return Response.json({ data: { generateShortLink: { shortLink: "https://s.shopee.com.br/fixture" } } });
    }
    if (query.includes("shopeeOfferV2")) {
      return Response.json({ data: { shopeeOfferV2: { nodes: [], pageInfo: { hasNextPage: false } } } });
    }
    if (query.includes("CatalogCandidates")) {
      const aliases = [...query.matchAll(/(offer\d+):productOfferV2/g)].map(match => match[1]);
      assert.equal(aliases.length, 11); // The native offer is not verified a second time.
      return Response.json({ data: Object.fromEntries(aliases.map(alias => [alias, { nodes: [] }])) });
    }
    assert.match(query, /listType:3,matchId:100631|shopId:1,itemId:2/);
    return Response.json({ data: { productOfferV2: {
      nodes: [{ itemId: 2, shopId: 1, productName: "Ração para cães", productLink: "https://shopee.com.br/product/1/2" }],
      pageInfo: { hasNextPage: false },
    } } });
  };
  try {
    routed = registerHooks({
      resolve(specifier, context, next) {
        if (specifier === "npm:@supabase/supabase-js@2.119.0") {
          return { url: "data:text/javascript,export function createClient(){return globalThis[Symbol.for('shopee-review-test-db')]}", shortCircuit: true };
        }
        return next(specifier, context);
      },
    });
    await import("../supabase/functions/marketplace/index.ts");
    const call = (action, values = {}, token = "review-session") => handler(new Request("https://example.test/marketplace", {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ platform: "shopee", action, ...values }),
    }));
    assert.equal((await call("status", {}, "invalid-session")).status, 401);
    for (const action of ["connect", "disconnect", "sync"]) assert.equal((await call(action)).status, 403);
    assert.equal((await call("shopee_performance", { from: "2026-11-11", to: "2026-11-11" })).status, 200);
    const status = await (await call("status")).json();
    assert.equal(status.connectionId, reviewConnection);
    assert.equal(status.credentialsStored, false);
    assert.ok(!JSON.stringify(status).includes(sourceConnection));
    assert.equal(providerCalls.length, 0);
    const offers = await call("shopee_offers");
    assert.equal(offers.status, 200);
    const browse = await call("browse_products", { catalog: true, category: "pets", singlePhoto: false, sort: "recommended", keyword: "ração" });
    assert.equal(browse.status, 200);
    const { products, hasNextPage, catalogAfter, providerExhausted, nextMatchIds } = await browse.json();
    assert.equal(hasNextPage, true);
    assert.equal(catalogAfter, "1:13");
    assert.equal(savedProduct, undefined);
    assert.equal(providerExhausted, true);
    const later = await call("browse_products", {
      catalog: true, category: "pets", singlePhoto: false, sort: "recommended", keyword: "ração",
      page: 2, catalogAfter, providerExhausted, nextMatchIds,
    });
    assert.equal(later.status, 200);
    assert.equal((await later.json()).hasNextPage, false);
    assert.deepEqual(catalogCursors, [["", ""], ["1", "13"]]);
    assert.equal(products[0].id, "1:2");
    assert.equal(products[0].content.images, 2);
    assert.equal((await call("generate_link", { productId: foreignProductId })).status, 404);
    const opened = await call("open_product", { externalId: "1:2", product: { title: "forged" } });
    assert.equal(opened.status, 200);
    assert.equal((await opened.json()).id, productId);
    const link = await call("generate_link", { productId });
    assert.equal(link.status, 200);
    assert.equal((await link.json()).url, "https://s.shopee.com.br/fixture");
    assert.deepEqual(budget, ["offers", "browse", "browse", "browse", "link"]);
    assert.equal(providerCalls.length, 5);
  } finally {
    routed?.deregister();
    delete globalThis[clientKey];
    if (priorDeno) globalThis.Deno = priorDeno;
    else delete globalThis.Deno;
    globalThis.fetch = priorFetch;
  }
});
