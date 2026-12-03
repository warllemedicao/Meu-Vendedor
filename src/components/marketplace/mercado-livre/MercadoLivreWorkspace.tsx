"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabase } from "@/lib/supabase/client";
import { catalogProducts, mergeCatalogProducts, privateAffiliateLinks } from "./catalog";
import { desktopPaginationAvailable, requestCatalogBrowser, shouldKeepModalRunning } from "./catalog-browser";
import { MercadoLivreProductCard } from "./MercadoLivreProductCard";

const pageSize = 24;
const receiptBatchSize = 144;
const savedReserve = pageSize * 2;
const savedPageRetryLimit = 2;
const refreshIntervalMs = 60_000;

type ReceiptCursor = {source_fetched_at: string; source_id: string};

function nextReceiptCursor(rows: ReceiptCursor[]) {
  return rows.length > receiptBatchSize ? rows[receiptBatchSize - 1] : null;
}

type CatalogVisit = {
  done: Promise<void> | null;
  signal: AbortSignal;
  restricted: boolean;
  refresh: () => void;
};

function isCatalogRestricted(status: number, code: unknown) {
  return [401, 403, 429].includes(status) || code === "restricted";
}

export function MercadoLivreWorkspace({refreshRequest}: {refreshRequest: number}) {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Consultando sua sessão…</p>;
  if (!user) return <p role="status">Entre no Meu Vendedor para consultar seus produtos do Mercado Livre.</p>;
  return <Catalog key={user.id} userId={user.id} refreshRequest={refreshRequest} />;
}

function Catalog({userId, refreshRequest}: {userId: string; refreshRequest: number}) {
  const [products, setProducts] = useState<ReturnType<typeof catalogProducts> | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [savedQuery, setSavedQuery] = useState<{term: string} | null>(null);
  const [savedResults, setSavedResults] = useState<ReturnType<typeof catalogProducts>>([]);
  const [searchingSaved, setSearchingSaved] = useState(false);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshNotice, setRefreshNotice] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [olderCursor, setOlderCursor] = useState<ReceiptCursor | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [centralCursor, setCentralCursor] = useState<string | null>();
  const [paginationFailed, setPaginationFailed] = useState(false);
  const [visiblePage, setVisiblePage] = useState(true);
  const [savedPageFailures, setSavedPageFailures] = useState(0);
  const desktopReadyRef = useRef(false);
  const paginationStarted = useRef(false);
  const centralPagingStarted = useRef(false);
  const paginationPending = useRef(false);
  const loadMoreAnchor = useRef<HTMLDivElement>(null);
  const consumedCentralCursors = useRef(new Set<string>());
  const generation = useRef(false);
  const linkRequested = useRef(false);
  const remotePageOperation = useRef<Promise<void> | null>(null);
  const pageOperation = useRef<Promise<void> | null>(null);
  const catalogVisit = useRef<CatalogVisit | null>(null);
  const handledRefreshRequest = useRef(refreshRequest);

  useEffect(() => {
    const controller = new AbortController();
    const client = getSupabase();
    const visit: CatalogVisit = {done: null, signal: controller.signal, restricted: false, refresh};
    let lastRefresh = 0;
    const browserSignal = () => AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);

    function detectPagination() {
      void desktopPaginationAvailable(userId).then((available) => {
        if (!controller.signal.aborted) {
          desktopReadyRef.current = available;
        }
      });
    }
    detectPagination();

    async function loadSaved() {
      if (!client) return;
      const [receipts, snapshots] = await Promise.all([
        client.from("vitrine_private_catalog_receipts").select("source_fetched_at,source_id,product")
          .order("source_fetched_at", {ascending: false}).order("source_id").limit(receiptBatchSize + 1)
          .abortSignal(browserSignal()),
        client.from("vitrine_private_catalog_refreshes").select("products")
          .order("refreshed_at", {ascending: false}).limit(3).abortSignal(browserSignal()),
      ]);
      if (controller.signal.aborted) return;
      if (receipts.error && snapshots.error) throw receipts.error;
      const rows = receipts.data ?? [];
      if (!receipts.error && !paginationStarted.current) setOlderCursor(nextReceiptCursor(rows));
      const current = catalogProducts({products: rows.slice(0, receiptBatchSize).map((row) => row.product)});
      const historical = catalogProducts({products: (snapshots.data ?? []).flatMap(
        (snapshot) => Array.isArray(snapshot.products) ? snapshot.products : [],
      )});
      const refreshed = mergeCatalogProducts(current, historical);
      setProducts((previous) => {
        if (previous?.length) {
          const latest = new Map(mergeCatalogProducts(refreshed, previous).map(product => [product.id, product]));
          const ordered = previous.map(product => { const value = latest.get(product.id) ?? product; latest.delete(product.id); return value; });
          return [...ordered, ...latest.values()];
        }
        return (paginationStarted.current || receipts.error) && refreshed.length
          ? mergeCatalogProducts(refreshed, previous ?? []) : refreshed;
      });
      setFailed(false);
    }

    async function refreshCatalog() {
      if (!client) throw new Error("Catálogo indisponível.");
      const session = await client.auth.getSession();
      if (controller.signal.aborted) return;
      if (session.error || session.data.session?.user.id !== userId) throw new Error("Catálogo indisponível.");

      await loadSaved();
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!base || controller.signal.aborted || visit.restricted || linkRequested.current || document.visibilityState !== "visible") return;
      setRefreshNotice("");
      try {
        const response = await requestCatalogBrowser(base, session.data.session.access_token,
          {action: "refresh_catalog"}, AbortSignal.any([controller.signal, AbortSignal.timeout(130_000)]), userId);
        const result = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (isCatalogRestricted(response.status, result?.code)) {
          visit.restricted = true;
          setCentralCursor(null);
          setRefreshNotice("A atualização da Central foi pausada. Mostrando os produtos salvos.");
          return;
        }
        if (["pc_central_unavailable", "pc_extension_unavailable"].includes(result?.code) && typeof result.error === "string") {
          setRefreshNotice(result.error);
          return;
        }
        if (response.ok) detectPagination();
        if (response.ok && (typeof result?.next_cursor === "string" || result?.next_cursor === null)) {
          const cursor = result.next_cursor;
          setCentralCursor((previous) => centralPagingStarted.current ? previous : cursor);
        }
        if (!response.ok || !result?.stored) {
          setRefreshNotice("Mostrando os produtos salvos. A Central não retornou uma nova atualização.");
          return;
        }
        await loadSaved();
      } catch {
        if (!controller.signal.aborted) setRefreshNotice("Mostrando os produtos salvos. A Central não retornou uma nova atualização.");
      }
    }

    function refresh() {
      if (visit.done || generation.current || linkRequested.current || paginationPending.current || controller.signal.aborted || document.visibilityState !== "visible") return;
      lastRefresh = Date.now();
      if (!visit.restricted) setRefreshing(true);
      visit.done = refreshCatalog().catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      }).finally(() => {
        visit.done = null;
        if (!controller.signal.aborted) setRefreshing(false);
      });
    }

    async function renewBrowser() {
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!base || !client || visit.restricted || document.visibilityState !== "visible" || controller.signal.aborted) return;
      try {
        if (!(await shouldKeepModalRunning(userId))) return;
        const {data, error} = await client.auth.getSession();
        if (error || data.session?.user.id !== userId || controller.signal.aborted) return;
        await fetch(`${base}/functions/v1/vitrine-private-catalog`, {
          method: "POST", redirect: "error", cache: "no-store",
          headers: {
            apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
            Authorization: `Bearer ${data.session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({action: "catalog_keepalive"}),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
      } catch {
        // The next explicit action can reopen a stopped browser.
      }
    }
    const renew = () => { void renewBrowser(); };
    function refreshIfDue() {
      if (Date.now() - lastRefresh >= refreshIntervalMs) refresh();
    }
    function onVisible() {
      const visible = document.visibilityState === "visible";
      setVisiblePage(visible);
      if (!visible) return;
      detectPagination();
      refreshIfDue();
      renew();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) onVisible();
    }
    catalogVisit.current = visit;
    refresh();
    const refreshTimer = window.setInterval(refresh, refreshIntervalMs);
    const renewTimer = window.setInterval(renew, 35_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      controller.abort();
      window.clearInterval(refreshTimer);
      window.clearInterval(renewTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [userId]);

  useEffect(() => {
    if (handledRefreshRequest.current === refreshRequest) return;
    handledRefreshRequest.current = refreshRequest;
    catalogVisit.current?.refresh();
  }, [refreshRequest]);

  const [links, setLinks] = useState(() => new Map<string, string>());
  const linkConnection = useRef<string | null>(null);
  const [notice, setNotice] = useState("");
  const [generating, setGenerating] = useState<string | null>(null);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    const local = products?.filter((product) => product.id.toLowerCase() === term.replace("-", "") ||
      product.title.toLocaleLowerCase("pt-BR").includes(term));
    return local && mergeCatalogProducts(savedResults, local);
  }, [products, query, savedResults]);
  const visible = useMemo(() => filtered?.slice(0, limit), [filtered, limit]);
  const needsCentral = Boolean(filtered && filtered.length <= limit && !query.trim() && !olderCursor && centralCursor);
  const hasMore = Boolean(filtered && (filtered.length > limit || (!query.trim() && olderCursor) || needsCentral));

  const loadMore = useCallback(async (prefetch = false) => {
    if (!prefetch && filtered && filtered.length > limit) {
      setLimit(limit + pageSize);
      return;
    }
    const visit = catalogVisit.current;
    const client = getSupabase();
    if (query.trim() || (!olderCursor && !centralCursor) || !visit || visit.signal.aborted || !client || paginationPending.current) return;
    if (!olderCursor && (prefetch || visit.done || visit.restricted || generation.current || linkRequested.current)) return;
    paginationStarted.current = true;
    paginationPending.current = true;
    let finishPage: (() => void) | undefined;
    pageOperation.current = new Promise<void>((resolve) => { finishPage = resolve; });
    if (!olderCursor) remotePageOperation.current = pageOperation.current;
    setLoadingOlder(true);
    setPaginationFailed(false);
    try {
      if (!olderCursor && centralCursor) {
        centralPagingStarted.current = true;
        generation.current = true;
        try {
          const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
          const session = await client.auth.getSession();
          if (visit.signal.aborted) return;
          if (!base || session.error || session.data.session?.user.id !== userId) throw new Error("Catálogo indisponível.");
          const response = await requestCatalogBrowser(base, session.data.session.access_token,
            {action: "catalog_page", cursor: centralCursor},
            AbortSignal.any([visit.signal, AbortSignal.timeout(100_000)]), userId);
          const result = await response.json().catch(() => null);
          if (visit.signal.aborted) return;
          if (isCatalogRestricted(response.status, result?.code)) {
            visit.restricted = true;
            setCentralCursor(null);
            setRefreshNotice("A atualização da Central foi pausada. Mostrando os produtos salvos.");
            return;
          }
          if (["pc_pagination_unavailable", "pc_extension_unavailable"].includes(result?.code)) {
            setRefreshNotice(result.error);
          }
          if (!response.ok) throw new Error("A próxima página da Central está indisponível.");
          const next = result?.next_cursor;
          if (next !== null && (typeof next !== "string" || !next || next === centralCursor || consumedCentralCursors.current.has(next))) {
            setRefreshNotice("A Central repetiu a paginação ou não informou a próxima página. Os produtos salvos continuam disponíveis.");
            throw new Error("Cursor inválido.");
          }
          const page = catalogProducts(result);
          consumedCentralCursors.current.add(centralCursor);
          setCentralCursor(next);
          setProducts((current) => {
            const existing = current ?? [];
            const latest = new Map(mergeCatalogProducts(page, existing).map(product => [product.id, product]));
            const ordered = existing.map(product => { const value = latest.get(product.id) ?? product; latest.delete(product.id); return value; });
            return [...ordered, ...latest.values()];
          });
        } finally {
          generation.current = false;
        }
        return;
      }
      if (!olderCursor) return;
      const {source_fetched_at: fetchedAt, source_id: sourceId} = olderCursor;
      const {data, error} = await client.from("vitrine_private_catalog_receipts")
        .select("source_fetched_at,source_id,product")
        .or(`source_fetched_at.lt.${fetchedAt},and(source_fetched_at.eq.${fetchedAt},source_id.gt.${sourceId})`)
        .order("source_fetched_at", {ascending: false}).order("source_id").limit(receiptBatchSize + 1)
        .abortSignal(AbortSignal.any([visit.signal, AbortSignal.timeout(15_000)]));
      if (visit.signal.aborted) return;
      if (error) throw error;
      const next = nextReceiptCursor(data);
      if (next?.source_id === sourceId && next.source_fetched_at === fetchedAt) {
        throw new Error("O catálogo salvo repetiu a página.");
      }
      setOlderCursor(next);
      setSavedPageFailures(0);
      const page = catalogProducts({products: data.slice(0, receiptBatchSize).map((row) => row.product)});
      setProducts((current) => mergeCatalogProducts(current ?? [], page));
    } catch {
      if (!visit.signal.aborted) {
        if (olderCursor) setSavedPageFailures((failures) => failures + 1);
        setPaginationFailed(true);
      }
    } finally {
      paginationPending.current = false;
      finishPage?.();
      pageOperation.current = null;
      remotePageOperation.current = null;
      if (!visit.signal.aborted) setLoadingOlder(false);
    }
  }, [centralCursor, filtered, limit, olderCursor, query, userId]);

  useEffect(() => {
    if (!visiblePage || !filtered || query.trim() || loadingOlder || !olderCursor ||
        filtered.length - limit >= savedReserve || savedPageFailures > savedPageRetryLimit) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void loadMore(true);
    }, savedPageFailures ? 1000 * savedPageFailures : 0);
    return () => window.clearTimeout(timer);
  }, [visiblePage, filtered, limit, query, loadingOlder, olderCursor, savedPageFailures, loadMore]);

  const bufferedPage = Boolean(filtered && filtered.length > limit);
  useEffect(() => {
    const anchor = loadMoreAnchor.current;
    const canReadSaved = Boolean(olderCursor && !loadingOlder && savedPageFailures <= savedPageRetryLimit);
    if (!anchor || (!bufferedPage && !canReadSaved) || !visiblePage || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && document.visibilityState === "visible") {
        observer.disconnect();
        void loadMore();
      }
    }, {rootMargin: "0px 0px 360px 0px"});
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [bufferedPage, visiblePage, loadMore, olderCursor, loadingOlder, savedPageFailures]);

  useEffect(() => {
    const client = getSupabase();
    if (!savedQuery) return;
    const controller = new AbortController();
    void (async () => {
      if (!client) throw new Error("Catálogo indisponível.");
      const session = await client.auth.getSession();
      if (controller.signal.aborted || session.error || session.data.session?.user.id !== userId) return;
      const receipts = client.from("vitrine_private_catalog_receipts").select("product");
      const id = /^mlb-?[0-9]{6,15}$/i.test(savedQuery.term) ? savedQuery.term.toUpperCase().replace("-", "") : null;
      const term = savedQuery.term.replaceAll("*", "%").replace(/[\\%_]/g, "\\$&");
      const lookup = id ? receipts.eq("source_id", id) : receipts.ilike("product->>title", `%${term}%`);
      const {data, error} = await lookup.order("source_fetched_at", {ascending: false}).order("source_id").limit(144)
        .abortSignal(AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]));
      if (controller.signal.aborted) return;
      if (error) throw error;
      const saved = catalogProducts({products: data.map((row) => row.product)});
      setSavedResults(saved);
      const visit = catalogVisit.current;
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (desktopReadyRef.current && pageOperation.current) await pageOperation.current;
      if (saved.length || controller.signal.aborted || generation.current || linkRequested.current || !visit || visit.restricted || !base) return;

      generation.current = true;
      setSearching(true);
      try {
        await visit.done;
        if (controller.signal.aborted || visit.signal.aborted || visit.restricted) return;
        const response = await requestCatalogBrowser(base, session.data.session.access_token,
          {action: "search_catalog", query: savedQuery.term},
          AbortSignal.any([controller.signal, visit.signal, AbortSignal.timeout(100_000)]), userId);
        const payload = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (isCatalogRestricted(response.status, payload?.code)) {
          visit.restricted = true;
          setCentralCursor(null);
        }
        if (!response.ok) {
          setNotice(typeof payload?.error === "string" ? payload.error : "A pesquisa da Central está indisponível.");
          return;
        }
        const found = catalogProducts(payload);
        setSavedResults(found);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setNotice("A pesquisa da Central está indisponível.");
      } finally {
        generation.current = false;
        if (!visit.signal.aborted) setSearching(false);
      }
    })().catch(() => {
      if (!controller.signal.aborted) setNotice("A busca no Supabase está indisponível. Mostrando os resultados já carregados.");
    }).finally(() => {
      if (!controller.signal.aborted) setSearchingSaved(false);
    });
    return () => controller.abort();
  }, [savedQuery, userId]);

  useEffect(() => {
    const client = getSupabase();
    if (!client || !userId || !visible?.length) return;
    const controller = new AbortController();
    // RLS verifies the authenticated owner. Public catalog URLs are never used here.
    void (async () => {
      const session = await client.auth.getSession();
      if (controller.signal.aborted || session.error || session.data.session?.user.id !== userId) return;
      const { data: connection, error } = await client.from("vitrine_private_connections")
        .select("id,updated_at").eq("marketplace", "mercado_livre").eq("status", "manual_confirmed")
        .abortSignal(controller.signal).maybeSingle();
      if (controller.signal.aborted || error) return;
      if (!connection) {
        linkConnection.current = null;
        setLinks(new Map());
        return;
      }
      const connectionKey = connection.id + ":" + connection.updated_at;
      if (linkConnection.current !== connectionKey) {
        linkConnection.current = connectionKey;
        setLinks(new Map());
      }
      const batches = Array.from({ length: Math.ceil(visible.length / 50) }, (_, index) =>
        visible.slice(index * 50, (index + 1) * 50).map((product) => product.id));
      const results = await Promise.all(batches.map((ids) => client.from("vitrine_private_product_links")
        .select("source_id,affiliate_url").eq("connection_id", connection.id)
        .gte("updated_at", connection.updated_at).in("source_id", ids).abortSignal(controller.signal)));
      if (!controller.signal.aborted) {
        const fresh = privateAffiliateLinks(results.flatMap(({ data, error }) => error || !data ? [] : data));
        setLinks((current) => new Map([...current, ...fresh]));
      }
    })();
    return () => controller.abort();
  }, [userId, visible]);

  async function generateLink(sourceId: string) {
    if (linkRequested.current || catalogVisit.current?.signal.aborted) return;
    linkRequested.current = true;
    setGenerating(sourceId);
    setNotice("");
    let ownsGeneration = false;
    try {
      const visit = catalogVisit.current;
      const client = getSupabase();
      if (client) {
        const signal = visit ? AbortSignal.any([visit.signal, AbortSignal.timeout(2000)]) : AbortSignal.timeout(2000);
        const {data: connection} = await client.from("vitrine_private_connections")
          .select("id,updated_at").eq("marketplace", "mercado_livre").eq("status", "manual_confirmed")
          .abortSignal(signal).maybeSingle();
        if (connection) {
          const {data: existing} = await client.from("vitrine_private_product_links")
            .select("source_id,affiliate_url").eq("connection_id", connection.id)
            .eq("source_id", sourceId).gte("updated_at", connection.updated_at).abortSignal(signal).maybeSingle();
          const saved = existing && privateAffiliateLinks([existing]).get(sourceId);
          if (saved && !visit?.signal.aborted) {
            const connectionKey = connection.id + ":" + connection.updated_at;
            const sameConnection = linkConnection.current === connectionKey;
            linkConnection.current = connectionKey;
            setLinks((current) => new Map(sameConnection ? current : []).set(sourceId, saved));
            setNotice("Link de afiliado disponível. Toque em Compartilhar.");
            return;
          }
        }
      }
      if (visit?.signal.aborted) return;
      // A local database read never holds the browser. Let only an active remote page finish.
      await remotePageOperation.current;
      await visit?.done;
      if (generation.current) throw new Error("Outra operação da Central está em andamento. Tente novamente.");
      generation.current = true;
      ownsGeneration = true;
      if (visit?.signal.aborted) return;
      if (visit?.restricted) throw new Error("O Mercado Livre restringiu a operação nesta sessão.");
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const session = await getSupabase()?.auth.getSession();
      if (!base || session?.error || session?.data.session?.user.id !== userId) {
        throw new Error("Entre no Meu Vendedor para gerar o link.");
      }
      if (visit?.signal.aborted) return;
      const timeout = AbortSignal.timeout(130_000);
      const response = await requestCatalogBrowser(base, session.data.session.access_token,
        {action: "generate_link", source_id: sourceId},
        visit ? AbortSignal.any([visit.signal, timeout]) : timeout, userId);
      const data = await response.json().catch(() => null);
      if (visit && isCatalogRestricted(response.status, data?.code)) {
        visit.restricted = true;
        setCentralCursor(null);
      }
      if (!response.ok || typeof data?.affiliate_url !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "Não foi possível gerar o link de afiliado.");
      }
      const url = privateAffiliateLinks([{ source_id: sourceId, affiliate_url: data.affiliate_url }]).get(sourceId);
      if (!url) throw new Error("O Mercado Livre não retornou um link válido.");
      setLinks((current) => new Map(current).set(sourceId, url));
      setNotice("Link de afiliado gerado. Toque em Compartilhar.");
    } catch (error) {
      setNotice(error instanceof Error && error.name === "Error" ? error.message : "Não foi possível gerar o link de afiliado.");
    } finally {
      if (ownsGeneration) generation.current = false;
      linkRequested.current = false;
      setGenerating(null);
    }
  }

  async function share(title: string, url: string) {
    setNotice("");
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
      } else {
        await navigator.clipboard.writeText(url);
        setNotice("Link de afiliado copiado.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setNotice("Não foi possível compartilhar o link.");
    }
  }

  return <section aria-label="Mercado Livre" className="space-y-4">
    <div className="rounded-lg bg-[#ffe600] p-4">
      <Image src="/mercado-livre/logo.png" alt="Mercado Livre" width={134} height={34} />
    </div>
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Catálogo Mercado Livre</h2>
      {refreshing && <p role="status" className="text-sm text-muted">Atualizando produtos em segundo plano…</p>}
      {refreshNotice && <p role="status" className="text-sm text-muted">{refreshNotice}</p>}
      {notice && <p role="status">{notice}</p>}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        const term = query.trim();
        if (term && !searchingSaved && generating === null) {
          setNotice("");
          setLimit(pageSize);
          setSearchingSaved(true);
          setSavedQuery({term});
        }
      }}>
        <label className="block min-w-[10rem] flex-1 text-sm">Pesquisar produtos
          <input type="search" className="mt-1 block w-full rounded border border-border bg-background p-2"
            value={query} maxLength={100} disabled={searching}
            onChange={(event) => {
              setQuery(event.target.value);
              setSavedQuery(null);
              setSavedResults([]);
              setSearchingSaved(false);
              setLimit(pageSize);
            }} />
        </label>
        <button type="submit" className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
          disabled={!query.trim() || searchingSaved || generating !== null}>{searchingSaved ? "Pesquisando…" : "Pesquisar"}</button>
      </form>
      <a className="inline-block text-sm underline" href={query.trim() ? "https://lista.mercadolivre.com.br/" + encodeURIComponent(query.trim()) : "https://www.mercadolivre.com.br/"} target="_blank" rel="noopener noreferrer">
        Buscar no Mercado Livre
      </a>
      {(failed && !products) || !process.env.NEXT_PUBLIC_SUPABASE_URL ? <p role="status">Catálogo indisponível no momento.</p>
        : !products ? <p role="status">Carregando catálogo…</p>
        : products.length === 0 && !filtered?.length && !query.trim() && !hasMore ? <p role="status">Ainda não há produtos disponíveis no catálogo.</p>
        : <>
          {filtered?.length === 0 && !searchingSaved && <p role="status">Nenhum produto encontrado.</p>}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {visible?.map((product) => (
              <MercadoLivreProductCard key={product.id} product={product} affiliateUrl={links.get(product.id)} generating={generating === product.id}
                refreshing={refreshing} generationBusy={searching || generating !== null} onGenerate={generateLink} onShare={share} />
            ))}
          </div>
          {hasMore && <div ref={loadMoreAnchor}>
            {loadingOlder && !bufferedPage ? <p role="status" className="text-sm text-muted">Carregando mais produtos…</p>
              : <button className="rounded border border-border px-3 py-2 text-sm" onClick={() => void loadMore()}>
                  {paginationFailed ? "Tentar carregar mais produtos" : "Mostrar mais produtos"}
                </button>}
          </div>}
        </>}
    </section>
  </section>;
}
