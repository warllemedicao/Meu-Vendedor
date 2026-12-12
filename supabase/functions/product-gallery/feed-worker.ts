import { type SupabaseClient } from "npm:@supabase/supabase-js@2.119.0";
import { decryptCredentials, encryptionKey } from "../marketplace/_shared/credentials.ts";
import { validateCredentials } from "../marketplace/_shared/shopee.ts";
import { feedRetryMinutes, listOfficialFeeds, nextFeedCursors, readOfficialFeedPage, smallerFeedPage, type Cursor } from "./feed-sync.ts";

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
      const { data: connection, error: connectionError } = await admin.from("mv_connections")
        .select("user_id").eq("id", job.connection_id).eq("platform_id", "shopee").eq("status", "connected").single();
      const { data: secret, error: secretError } = await admin.from("mv_connection_secrets")
        .select("encrypted_value").eq("connection_id", job.connection_id).single();
      if (connectionError || secretError || !secret || !connection) throw new Error("sync_connection_unavailable");
      const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
      const credentials = validateCredentials(await decryptCredentials(secret.encrypted_value, key, connection.user_id));

      if (job.next_probe <= now || job.next_probe === "-infinity") {
        const feeds = await listOfficialFeeds(credentials, fetcher);
        if (feeds.length) {
          const { error } = await admin.from("mv_shopee_feed_cursors").upsert(
            feeds.map(feed => ({ ...feed, connection_id: job.connection_id })),
            { onConflict: "connection_id,datafeed_id", ignoreDuplicates: true },
          );
          if (error) throw new Error("sync_feed_write_failed");
        }
        const { error } = await admin.from("mv_shopee_feed_sync")
          .update({ next_probe: new Date(Date.now() + 4 * 60 * 60_000).toISOString() }).eq("lease", lease);
        if (error) throw new Error("sync_state_write_failed");
      }

      // Seven days covers the FULL/DELTA history reported by the provider.
      // Keep the latest known FULL separately because it anchors any DELTAs after that snapshot.
      const recentCutoff = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      const [recent, baseline] = await Promise.all([
        admin.from("mv_shopee_feed_cursors").select("connection_id,datafeed_id,reference_id,mode,feed_day,next_offset,last_page_hash,completed_at").eq("connection_id", job.connection_id).gte("feed_day", recentCutoff),
        admin.from("mv_shopee_feed_cursors").select("connection_id,datafeed_id,reference_id,mode,feed_day,next_offset,last_page_hash,completed_at").eq("connection_id", job.connection_id).eq("mode", "FULL").lt("feed_day", recentCutoff)
          .order("feed_day", { ascending: false }).limit(100),
      ]);
      if (recent.error || baseline.error) throw new Error("sync_cursor_read_failed");
      const cursors = [...recent.data, ...baseline.data] as Cursor[];
      let cursor = nextFeedCursors(cursors)[0];
      let limit = job.last_error === "sync_page_timeout" || job.last_error === "sync_page_write_failed" ? 100 : 250;
      let requests = 0;
      while (cursor && requests < 12 && pages < 10 && Date.now() + 3_000 < deadline) {
        requests++;
        const page = await readOfficialFeedPage(credentials, cursor, fetcher, limit);
        const { data: saved, error } = await admin.rpc("mv_apply_shopee_feed_page", {
          p_lease: lease, p_id: cursor.datafeed_id, p_offset: cursor.next_offset, p_next: page.next,
          p_done: page.done, p_hash: page.digest, p_rows: page.rows,
        });
        if (error) {
          const code = /^[A-Z0-9]{5,12}$/.test(error.code) ? error.code : "unknown";
          console.warn(JSON.stringify({ event: "shopee_feed_database_error", code, offset: cursor.next_offset }));
          if (code === "57014") {
            const smaller = smallerFeedPage(limit);
            if (smaller !== null && requests < 12 && Date.now() + 5_000 < deadline) {
              limit = smaller;
              continue;
            }
            throw new Error("sync_page_timeout");
          }
          throw new Error("sync_page_write_failed");
        }
        if (!saved) throw new Error("sync_cursor_conflict");
        cursor.next_offset = page.next;
        cursor.last_page_hash = page.digest;
        if (page.done) cursor.completed_at = new Date().toISOString();
        pages++; rows += page.rows.length; rejected += page.rejected;
        const ready = nextFeedCursors(cursors);
        const reference = cursor.reference_id;
        cursor = ready.find(candidate => candidate.reference_id !== reference) ?? ready[0];
      }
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
