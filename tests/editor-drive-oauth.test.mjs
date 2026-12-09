import assert from "node:assert/strict";
import test from "node:test";
import { DRIVE_SCOPE, driveConsentUrl, pkceChallenge } from "../supabase/functions/editor-drive/google.ts";

test("Drive requests per-file access with offline consent and PKCE", async () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = await pkceChallenge(verifier);
  assert.equal(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  const callback = "https://project.supabase.co/functions/v1/editor-drive";
  const url = await driveConsentUrl("client", callback, "state", verifier);
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), DRIVE_SCOPE);
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("state"), "state");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), challenge);
  assert.equal(url.searchParams.get("redirect_uri"), callback);
  assert.ok(!url.href.includes(verifier));
});

test("browser authorization is consumed once and Drive tokens stay service-only", async () => {
  const { readFile } = await import("node:fs/promises");
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('00000000-0000-0000-0000-000000000001');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261209010445_editor_drive_oauth.sql", import.meta.url), "utf8"));
    await db.exec(`
      set role service_role;
      insert into public.mv_editor_drive_connections values ('00000000-0000-0000-0000-000000000001', 'encrypted');
      insert into public.mv_editor_drive_oauth(state_hash, user_id, browser_hash)
        values ('state', '00000000-0000-0000-0000-000000000001', 'browser');
    `);
    const consume = "delete from public.mv_editor_drive_oauth where state_hash = $1 and browser_hash = $2 and expires_at > now() returning user_id";
    assert.equal((await db.query(consume, ["state", "wrong"])).rows.length, 0);
    assert.equal((await db.query(consume, ["state", "browser"])).rows.length, 1);
    assert.equal((await db.query(consume, ["state", "browser"])).rows.length, 0);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.exec("select encrypted_tokens from public.mv_editor_drive_connections"), /permission denied/);
    await assert.rejects(db.exec("select * from public.mv_editor_drive_oauth"), /permission denied/);
  } finally {
    await db.close();
  }
});
