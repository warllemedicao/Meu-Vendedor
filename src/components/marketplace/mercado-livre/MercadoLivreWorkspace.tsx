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
const desktopReserve = 48;
const desktopPrefetchBudget = 4;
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
  const [recoveringImages, setRecoveringImages] = useState<string[]>([]);
  const [refreshNotice, setRefreshNotice] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [olderCursor, setOlderCursor] = useState<ReceiptCursor | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [centralCursor, setCentralCursor] = useState<string | null>();
  const [paginationFailed, setPaginationFailed] = useState(false);
  const [visiblePage, setVisiblePage] = useState(true);
  const desktopReadyRef = useRef(false);
  const prefetchBudget = useRef({limit: 0, attempts: 0});
  const paginationStarted = useRef(false);
  const centralPagingStarted = useRef(false);
  const paginationPending = useRef(false);
  const requestedPage = useRef<number | null>(null);
  const [emptyPage, setEmptyPage] = useState(false);
  const consumedCentralCursors = useRef(new Set<string>());
  const generation = useRef(false);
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

    async function loadSaved(photoIds: string[] = []) {
      if (!client) return;
      const [receipts, snapshots, repaired] = await Promise.all([
        client.from("vitrine_private_catalog_receipts").select("source_fetched_at,source_id,product")
          .order("source_fetched_at", {ascending: false}).order("source_id").limit(receiptBatchSize + 1)
          .abortSignal(browserSignal()),
        client.from("vitrine_private_catalog_refreshes").select("products")
          .order("refreshed_at", {ascending: false}).limit(3).abortSignal(browserSignal()),
        photoIds.length ? client.from("vitrine_private_catalog_receipts").select("product")
          .in("source_id", photoIds).abortSignal(browserSignal()) : null,
      ]);
      if (controller.signal.aborted) return;
      if (receipts.error && snapshots.error) throw receipts.error;
      const rows = receipts.data ?? [];
      if (!receipts.error && !paginationStarted.current) setOlderCursor(nextReceiptCursor(rows));
      const current = catalogProducts({products: rows.slice(0, receiptBatchSize).map((row) => row.product)});
      const historical = catalogProducts({products: (snapshots.data ?? []).flatMap(
        (snapshot) => Array.isArray(snapshot.products) ? snapshot.products : [],
      )});
      const repairedProducts = catalogProducts({products: (repaired?.data ?? []).map(row => row.product)});
      const refreshed = mergeCatalogProducts(mergeCatalogProducts(current, repairedProducts), historical);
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
      return current.filter(product => !product.imageUrl).map(product => product.id);
    }

    async function refreshCatalog() {
      if (!client) throw new Error("Catálogo indisponível.");
      const session = await client.auth.getSession();
      if (controller.signal.aborted) return;
      if (session.error || session.data.session?.user.id !== userId) throw new Error("Catálogo indisponível.");

      const visiblePending = await loadSaved();
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!base || controller.signal.aborted || visit.restricted || document.visibilityState !== "visible") return;
      setRefreshNotice("");
      try {
        const {data: oldest} = await client.from("vitrine_private_catalog_receipts").select("source_id")
          .or("product->>image_url.is.null,product->>image_url.eq.")
          .order("source_fetched_at").order("source_id").limit(256).abortSignal(browserSignal());
        if (controller.signal.aborted) return;
        const pending = [...new Set([...(oldest ?? []).map(row => row.source_id), ...(visiblePending ?? [])])].slice(0, 256);
        setRecoveringImages(pending);
        const response = await requestCatalogBrowser(base, session.data.session.access_token,
          {action: "refresh_catalog", pending_image_ids: pending}, AbortSignal.any([controller.signal, AbortSignal.timeout(130_000)]), userId);
        const result = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (isCatalogRestricted(response.status, result?.code)) {
          visit.restricted = true;
          setCentralCursor(null);
          setRefreshNotice("A atualização da Central foi pausada. Mostrando os produtos salvos.");
          return;
        }
        if (["pc_central_unavailable", "pc_extension_unavailable", "extension_unavailable", "browser_busy"].includes(result?.code) && typeof result.error === "string") {
          setRefreshNotice(result.error);
          return;
        }
        if (response.ok) { detectPagination(); setPaginationFailed(false); }
        if (response.ok && (typeof result?.next_cursor === "string" || result?.next_cursor === null)) {
          const cursor = result.next_cursor;
          setCentralCursor((previous) => centralPagingStarted.current ? previous : cursor);
        }
        if (!response.ok || !result?.stored) {
          setRefreshNotice(response.status === 503
            ? "O serviço da Central está temporariamente indisponível. Mostrando os produtos salvos."
            : "Mostrando os produtos salvos. A Central não retornou uma nova atualização.");
          return;
        }
        const repairedIds = Array.isArray(result?.image_receipt_ids) ? result.image_receipt_ids
          .filter((id: unknown): id is string => typeof id === "string" && /^MLB[0-9]{6,15}$/.test(id)).slice(0, 48) : [];
        await loadSaved(repairedIds);
      } catch {
        if (!controller.signal.aborted) setRefreshNotice("Mostrando os produtos salvos. A Central não retornou uma nova atualização.");
      }
    }

    function refresh() {
      if (visit.done || generation.current || paginationPending.current || controller.signal.aborted || document.visibilityState !== "visible") return;
      lastRefresh = Date.now();
      if (!visit.restricted) setRefreshing(true);
      visit.done = refreshCatalog().catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      }).finally(() => {
        visit.done = null;
        if (!controller.signal.aborted) { setRefreshing(false); setRecoveringImages([]); }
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
  const [notice, setNotice] = useState("");
  const [generating, setGenerating] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const categories = useMemo(() => [...new Set((products ?? []).map(product => product.category).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b, "pt-BR")), [products]);
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    const local = products?.filter((product) => product.id.toLowerCase() === term.replace("-", "") ||
      product.title.toLocaleLowerCase("pt-BR").includes(term));
    const matched = local && mergeCatalogProducts(savedResults, local);
    return category ? matched?.filter(product => product.category === category) : matched;
  }, [category, products, query, savedResults]);
  const availablePages = Math.ceil((filtered?.length ?? 0) / pageSize);
  const currentPage = Math.min(limit / pageSize, Math.max(availablePages, 1));
  const visible = filtered?.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const firstPageLink = Math.max(1, Math.min(currentPage - 1, availablePages - 2));
  const pageLinks = Array.from({length: Math.min(availablePages, 3)}, (_, index) => firstPageLink + index);
  const visibleLimit = currentPage * pageSize;
  const needsCentral = Boolean(filtered && filtered.length <= visibleLimit && !query.trim() && !category && !olderCursor && centralCursor);
  const hasMore = Boolean(filtered && (filtered.length > visibleLimit || (!query.trim() && olderCursor) || needsCentral));

  const loadMore = useCallback(async (prefetch = false) => {
    const visit = catalogVisit.current;
    const client = getSupabase();
    if (query.trim() || (!olderCursor && (!centralCursor || category)) || !visit || visit.signal.aborted || !client || paginationPending.current) return;
    if (!olderCursor && (visit.done || visit.restricted || generation.current)) return;
    if (prefetch && ((!olderCursor && !desktopReadyRef.current) || document.visibilityState !== "visible")) return;
    if (!prefetch) requestedPage.current = currentPage + 1;
    paginationStarted.current = true;
    paginationPending.current = true;
    let finishPage: (() => void) | undefined;
    pageOperation.current = new Promise<void>((resolve) => { finishPage = resolve; });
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
          consumedCentralCursors.current.add(centralCursor);
          const next = result?.next_cursor;
          setCentralCursor(typeof next === "string" && next && !consumedCentralCursors.current.has(next) ? next : null);
          const page = catalogProducts(result);
          setEmptyPage(!page.length && Boolean(next));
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
      setOlderCursor(nextReceiptCursor(data));
      const page = catalogProducts({products: data.slice(0, receiptBatchSize).map((row) => row.product)});
      setProducts((current) => mergeCatalogProducts(current ?? [], page));
    } catch {
      if (!visit.signal.aborted) setPaginationFailed(true);
    } finally {
      paginationPending.current = false;
      finishPage?.();
      pageOperation.current = null;
      if (!visit.signal.aborted) setLoadingOlder(false);
    }
  }, [category, centralCursor, currentPage, olderCursor, query, userId]);

  // Desktop only: maintain a bounded reserve without advancing the visible page.
  useEffect(() => {
    if (!visiblePage || !filtered || query.trim() || loadingOlder || paginationFailed || !olderCursor ||
        filtered.length - limit >= desktopReserve) return;
    if (prefetchBudget.current.limit !== limit) prefetchBudget.current = {limit, attempts: 0};
    if (prefetchBudget.current.attempts >= desktopPrefetchBudget) return;
    const timer = window.setTimeout(() => {
      const visit = catalogVisit.current;
      if (!visit || visit.signal.aborted || (!olderCursor && (visit.done || visit.restricted || generation.current)) ||
          paginationPending.current || document.visibilityState !== "visible") return;
      prefetchBudget.current.attempts += 1;
      void loadMore(true);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [visiblePage, filtered, limit, query, loadingOlder, paginationFailed, olderCursor, loadMore]);

  useEffect(() => {
    if (loadingOlder || requestedPage.current === null) return;
    const target = requestedPage.current;
    requestedPage.current = null;
    if (target <= availablePages && !query.trim() && !category) setLimit(target * pageSize);
  }, [availablePages, category, loadingOlder, query]);

  function goToPage(page: number) {
    setEmptyPage(false);
    setLimit(page * pageSize);
  }

  function nextPage() {
    if (currentPage < availablePages) {
      goToPage(currentPage + 1);
    } else if (hasMore && !loadingOlder && (!needsCentral || (!refreshing && generating === null))) {
      void loadMore();
    }
  }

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
      if (saved.length || controller.signal.aborted || generation.current || !visit || visit.restricted || !base) return;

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
        setProducts((current) => mergeCatalogProducts(found, current ?? []));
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
      if (controller.signal.aborted || error || !connection) return;
      const batches = Array.from({ length: Math.ceil(visible.length / 50) }, (_, index) =>
        visible.slice(index * 50, (index + 1) * 50).map((product) => product.id));
      const results = await Promise.all(batches.map((ids) => client.from("vitrine_private_product_links")
        .select("source_id,affiliate_url").eq("connection_id", connection.id)
        .gte("updated_at", connection.updated_at).in("source_id", ids).abortSignal(controller.signal)));
      if (!controller.signal.aborted) {
        setLinks(privateAffiliateLinks(results.flatMap(({ data, error }) => error || !data ? [] : data)));
      }
    })();
    return () => controller.abort();
  }, [userId, visible]);

  async function generateLink(sourceId: string) {
    if (desktopReadyRef.current && pageOperation.current) {
      setGenerating(sourceId);
      await pageOperation.current;
      setGenerating(null);
    }
    if (generation.current || catalogVisit.current?.signal.aborted) return;
    generation.current = true;
    setGenerating(sourceId);
    setNotice("");
    try {
      const visit = catalogVisit.current;
      await visit?.done;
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
      generation.current = false;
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
    <header className="flex flex-wrap items-center gap-3 rounded-lg bg-[#ffe600] px-3 py-3 sm:px-4">
      <Image src="/mercado-livre/logo.png" alt="Mercado Livre" width={112} height={30} />
      <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(event) => {
        event.preventDefault();
        const term = query.trim();
        if (term && !searchingSaved && generating === null) {
          setNotice("");
          setLimit(pageSize);
          setSearchingSaved(true);
          setSavedQuery({term});
        }
      }}>
        <label className="block min-w-0 flex-1"><span className="sr-only">Pesquisar produtos</span>
          <input type="search" className="block w-full rounded-md border border-yellow-400 bg-white px-3 py-2 text-sm text-slate-900" placeholder="Pesquisar no catálogo"
            value={query} maxLength={100} disabled={searching}
            onChange={(event) => {
              setQuery(event.target.value);
              setSavedQuery(null);
              setSavedResults([]);
              setSearchingSaved(false);
              setLimit(pageSize);
            }} />
        </label>
        <button type="submit" className="rounded-md bg-[#173b77] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
          disabled={!query.trim() || searchingSaved || generating !== null}>{searchingSaved ? "Pesquisando…" : "Pesquisar"}</button>
      </form>
    </header>
    <section className="space-y-4 rounded-xl border border-slate-200 bg-[#f5f6f8] p-3 text-slate-900 sm:p-4">
      {refreshing && <p role="status" className="text-sm text-slate-600">Atualizando produtos em segundo plano…</p>}
      {refreshNotice && <p role="status" className="text-sm text-slate-600">{refreshNotice}</p>}
      {notice && <p role="status">{notice}</p>}

      {categories.length > 0 && <nav aria-label="Categorias do catálogo" className="flex gap-1 overflow-x-auto rounded-lg bg-white px-2">
        {["", ...categories].map(value => <button key={value} type="button" aria-pressed={category === value}
          className="flex shrink-0 flex-col items-center gap-1 border-b-2 border-transparent px-3 py-2 text-xs aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"
          onClick={() => {setCategory(value); setLimit(pageSize);}}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="1.6">
            {value ? <path d="M3 7l9-4 9 4v10l-9 4-9-4V7zm0 0 9 4 9-4m-9 4v10" /> : <path d="M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z" />}
          </svg>
          {value || "Todas as categorias"}
        </button>)}
      </nav>}
      {(failed && !products) || !process.env.NEXT_PUBLIC_SUPABASE_URL ? <p role="status">Catálogo indisponível no momento.</p>
        : !products ? <p role="status">Carregando catálogo…</p>
        : products.length === 0 && !filtered?.length && !query.trim() && !hasMore ? <p role="status">Ainda não há produtos disponíveis no catálogo.</p>
        : <>
          {filtered?.length === 0 && !searchingSaved && <p role="status">Nenhum produto encontrado.</p>}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {visible?.map((product) => (
              <MercadoLivreProductCard key={product.id} product={product} affiliateUrl={links.get(product.id)} generating={generating === product.id}
                refreshing={refreshing} recoveringImage={recoveringImages.includes(product.id)} generationBusy={searching || generating !== null} onGenerate={generateLink} onShare={share} />
            ))}
          </div>
          {(availablePages > 1 || hasMore) && <nav aria-label="Paginação de produtos do Mercado Livre" className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
              disabled={currentPage === 1 || loadingOlder} onClick={() => goToPage(currentPage - 1)}>Anterior</button>
            {firstPageLink > 1 && <span aria-hidden="true">…</span>}
            {pageLinks.map((page) => <button key={page} type="button" aria-label={`Página ${page}`}
              aria-current={page === currentPage ? "page" : undefined} disabled={loadingOlder}
              className="rounded-md border px-3 py-2 text-sm aria-[current=page]:bg-yellow-300"
              onClick={() => goToPage(page)}>{page}</button>)}
            {(pageLinks.at(-1) !== availablePages || hasMore && currentPage === availablePages) && <span aria-hidden="true">…</span>}
            <button type="button" className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
              disabled={loadingOlder || (currentPage >= availablePages && (!hasMore || needsCentral && (refreshing || generating !== null)))}
              onClick={nextPage}>Seguinte</button>
          </nav>}
          {loadingOlder && <p role="status" className="text-sm text-slate-600">Carregando mais produtos…</p>}
          {emptyPage && hasMore && <p role="status" className="text-sm text-slate-600">Este lote não adicionou produtos. Ainda há lotes para consultar.</p>}
          {paginationFailed && <p role="status" className="text-sm text-slate-600">Não foi possível carregar a próxima página. Tente novamente.</p>}
        </>}
    </section>
  </section>;
}
