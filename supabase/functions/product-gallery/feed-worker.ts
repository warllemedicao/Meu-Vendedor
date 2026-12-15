import { type SupabaseClient } from "npm:@supabase/supabase-js@2.119.0";
import { decryptCredentials, encryptionKey } from "../marketplace/_shared/credentials.ts";
import { validateCredentials } from "../marketplace/_shared/shopee.ts";
import { catalogWriter, supabaseLimit } from "../_shared/shopee-storage/writer.ts";
import { migrateCatalogDetails } from "../_shared/shopee-storage/migration.ts";
import { feedRetryMinutes, listOfficialFeeds, nextFeedCursors, readOfficialFeedPage, smallerFeedPage } from "./feed-sync.ts";

export function createFeedWorker(admin: SupabaseClient) {
  return async (lease: string) => {
    const now = new Date().toISOString();
    const { data: job, error: claimError } = await admin.from("mv_shopee_feed_sync")
      .update({ started_at: now }).eq("lease", lease).gt("lease_until", now).is("started_at", null)
      .select("connection_id,next_probe,failures,last_error").maybeSingle();
    if (claimError || !job) return Response.json({ error: "invalid_sync_lease" }, { status: 401 });

    let pages = 0, rows = 0, rejected = 0;
    const deadline = Date.now() + 43_000;
    const fetcher: typeof fetch = (input, options) => fetch(input, {
      ...options, signal: AbortSignal.any([options?.signal ?? new AbortController().signal, AbortSignal.timeout(Math.max(1, deadline - Date.now()))]),
    });
    const finish = async (values: Record<string, unknown>) => {
      const { error } = await admin.from("mv_shopee_feed_sync").update({ ...values, lease: null, lease_until: null, started_at: null }).eq("lease", lease);
      if (error) throw new Error("sync_state_write_failed");
    };
    try {
      const { data: size, error: sizeError } = await admin.rpc("mv_shopee_database_bytes");
      if (sizeError || typeof size !== "number") throw new Error("catalog_supabase_capacity_unavailable");
      if (size >= supabaseLimit) throw new Error("catalog_supabase_capacity_limit");
      if (size >= 250_000_000) console.warn(JSON.stringify({ event: "shopee_supabase_capacity_alert", bytes: size }));

      const { data: connection, error: connectionError } = await admin.from("mv_connections")
        .select("user_id").eq("id", job.connection_id).eq("platform_id", "shopee").eq("status", "connected").single();
      const { data: secret, error: secretError } = await admin.from("mv_connection_secrets")
        .select("encrypted_value").eq("connection_id", job.connection_id).single();
      if (connectionError || secretError || !secret || !connection) throw new Error("sync_connection_unavailable");
      const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
      const credentials = validateCredentials(await decryptCredentials(secret.encrypted_value, key, connection.user_id));

      const store = catalogWriter(job.connection_id);
      await store.initialize();
      const cursors = await store.cursors();
      if (!cursors.length || job.next_probe <= now || job.next_probe === "-infinity") {
        const feeds = await listOfficialFeeds(credentials, fetcher);
        await store.discover(feeds);
        const { error } = await admin.from("mv_shopee_feed_sync")
          .update({ next_probe: new Date(Date.now() + 4 * 60 * 60_000).toISOString() }).eq("lease", lease);
        if (error) throw new Error("sync_state_write_failed");
      }

      const pending = await store.cursors();
      let cursor = nextFeedCursors(pending)[0];
      let limit = ["catalog_page_too_large", "catalog_turso_transaction_failed"].includes(job.last_error) ? 25 : 100;
      let requests = 0;
      while (cursor && requests < 12 && pages < 10 && Date.now() + 15_000 < deadline) {
        requests++;
        const page = await readOfficialFeedPage(credentials, cursor, fetcher, limit);
        try {
          await store.apply(cursor, page);
        } catch (error) {
          const smaller = smallerFeedPage(limit);
          if (error instanceof Error && error.message === "catalog_page_too_large" &&
              smaller !== null && Date.now() + 10_000 < deadline) {
            limit = smaller;
            continue;
          }
          throw error;
        }
        cursor.next_offset = page.next;
        cursor.last_page_hash = page.digest;
        if (page.done) cursor.completed_at = new Date().toISOString();
        pages++; rows += page.rows.length; rejected += page.rejected;
        const ready = nextFeedCursors(pending);
        const reference = cursor.reference_id;
        cursor = ready.find(candidate => candidate.reference_id !== reference) ?? ready[0];
      }
      // Recompact only incremental overlays under this connection lease.
      // A small bounded batch avoids competing with the initial bulk migration.
      if (Deno.env.get("SHOPEE_DETAIL_COMPACTION_ENABLED") === "true" &&
          !cursor && Date.now() + 25_000 < deadline) {
        try {
          await migrateCatalogDetails(5, job.connection_id, true);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "catalog_capacity_limit") throw error;
          console.info(JSON.stringify({ event: "shopee_detail_compaction_deferred", reason: "capacity" }));
        }
      }
      if (Date.now() + 12_000 < deadline) await store.retire();
      await finish({ failures: 0, last_error: null, next_run: cursor ? new Date().toISOString() : new Date(Date.now() + 30 * 60_000).toISOString() });
      console.info(JSON.stringify({ event: "shopee_feed_sync", pages, rows, rejected, pending: Boolean(cursor) }));
      return Response.json({ pages, rows, rejected, pending: Boolean(cursor) });
    } catch (error) {
      const failure = error as { code?: string; message?: string };
      const candidate = failure.code ?? failure.message ?? "";
      const code = /^[a-z_]{3,60}$/.test(candidate) ? candidate : "feed_sync_failed";
      const failures = pages ? 0 : job.failures;
      await finish({ failures: failures + 1, last_error: code, next_run: new Date(Date.now() + feedRetryMinutes(failures, code) * 60_000).toISOString() });
      console.warn(JSON.stringify({ event: "shopee_feed_sync_retry", code, pages, rows, rejected }));
      return Response.json({ error: code, pages, rows }, { status: 503 });
    }
  };
}
