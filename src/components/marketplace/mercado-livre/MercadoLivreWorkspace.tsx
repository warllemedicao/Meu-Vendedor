"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabase } from "@/lib/supabase/client";
import { catalogProducts, mergeCatalogProducts, privateAffiliateLinks } from "./catalog";
import { MercadoLivreProductCard } from "./MercadoLivreProductCard";

const pageSize = 24;
const refreshIntervalMs = 60_000;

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
  const [remoteResults, setRemoteResults] = useState<ReturnType<typeof catalogProducts> | null>(null);
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [refreshNotice, setRefreshNotice] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const generation = useRef(false);
  const catalogVisit = useRef<CatalogVisit | null>(null);
  const handledRefreshRequest = useRef(refreshRequest);

  useEffect(() => {
    const controller = new AbortController();
    const client = getSupabase();
    const visit: CatalogVisit = {done: null, signal: controller.signal, restricted: false, refresh};
    let lastRefresh = 0;
    const browserSignal = () => AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);

    async function loadSaved() {
      if (!client) return;
      const [receipts, snapshots] = await Promise.all([
        client.from("vitrine_private_catalog_receipts").select("product")
          .order("source_fetched_at", {ascending: false}).order("source_id").limit(144)
          .abortSignal(browserSignal()),
        client.from("vitrine_private_catalog_refreshes").select("products")
          .order("refreshed_at", {ascending: false}).limit(3).abortSignal(browserSignal()),
      ]);
      if (controller.signal.aborted) return;
      if (receipts.error && snapshots.error) throw receipts.error;
      const current = catalogProducts({products: (receipts.data ?? []).map((row) => row.product)});
      const historical = catalogProducts({products: (snapshots.data ?? []).flatMap(
        (snapshot) => Array.isArray(snapshot.products) ? snapshot.products : [],
      )});
      setProducts(mergeCatalogProducts(current, historical));
      setFailed(false);
    }

    async function refreshCatalog() {
      if (!client) throw new Error("Catálogo indisponível.");
      const session = await client.auth.getSession();
      if (controller.signal.aborted) return;
      if (session.error || session.data.session?.user.id !== userId) throw new Error("Catálogo indisponível.");

      await loadSaved();
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!base || controller.signal.aborted || visit.restricted || document.visibilityState !== "visible") return;
      setRefreshNotice("");
      try {
        const response = await fetch(`${base}/functions/v1/vitrine-private-catalog`, {
          method: "POST",
          headers: {
            apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
            Authorization: `Bearer ${session.data.session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({action: "refresh_catalog"}),
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(130_000)]),
        });
        const result = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (isCatalogRestricted(response.status, result?.code)) {
          visit.restricted = true;
          setRefreshNotice("A atualização da Central foi pausada. Mostrando os produtos salvos.");
          return;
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
      if (visit.done || generation.current || controller.signal.aborted || document.visibilityState !== "visible") return;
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
  const filtered = useMemo(() => {
    if (remoteResults) return remoteResults;
    const term = query.trim().toLocaleLowerCase("pt-BR");
    const local = products?.filter((product) => product.id.toLowerCase() === term.replace("-", "") ||
      product.title.toLocaleLowerCase("pt-BR").includes(term));
    return local && mergeCatalogProducts(savedResults, local);
  }, [products, query, remoteResults, savedResults]);
  const visible = useMemo(() => filtered?.slice(0, limit), [filtered, limit]);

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
      setSavedResults(catalogProducts({products: data.map((row) => row.product)}));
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

  async function searchCentral() {
    if (generation.current || catalogVisit.current?.done || !query.trim()) return;
    const visit = catalogVisit.current;
    if (visit?.restricted) {
      setNotice("A atualização da Central foi pausada nesta visita.");
      return;
    }
    generation.current = true;
    setSearching(true);
    setNotice("");
    try {
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const session = await getSupabase()?.auth.getSession();
      if (!base || session?.error || session?.data.session?.user.id !== userId) {
        throw new Error("Entre no Meu Vendedor para pesquisar na Central de Afiliados.");
      }
      const response = await fetch(`${base}/functions/v1/vitrine-private-catalog`, {
        method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(100_000),
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
          Authorization: `Bearer ${session.data.session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({action: "search_catalog", query: query.trim()}),
      });
      const payload = await response.json().catch(() => null);
      if (visit && isCatalogRestricted(response.status, payload?.code)) visit.restricted = true;
      if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "A pesquisa da Central está indisponível.");
      const found = catalogProducts(payload);
      setProducts((current) => mergeCatalogProducts(found, current ?? []));
      const foundById = new Set(found.map((product) => product.id));
      setRemoteResults(mergeCatalogProducts(found, (products ?? []).filter((product) => foundById.has(product.id))));
      setFailed(false);
      setLimit(pageSize);
    } catch (error) {
      setNotice(error instanceof Error && error.name === "Error" ? error.message : "A pesquisa da Central está indisponível.");
    } finally {
      generation.current = false;
      setSearching(false);
    }
  }

  async function generateLink(sourceId: string) {
    if (generation.current) return;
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
      const response = await fetch(`${base}/functions/v1/vitrine-private-catalog`, {
        method: "POST", redirect: "error", cache: "no-store",
        signal: visit ? AbortSignal.any([visit.signal, timeout]) : timeout,
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
          Authorization: `Bearer ${session.data.session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "generate_link", source_id: sourceId }),
      });
      const data = await response.json().catch(() => null);
      if (visit && isCatalogRestricted(response.status, data?.code)) visit.restricted = true;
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
        setRemoteResults(null);
        if (term) {
          setNotice("");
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
              setRemoteResults(null);
              setLimit(pageSize);
            }} />
        </label>
        <button type="submit" className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
          disabled={!query.trim() || searchingSaved || searching}>{searchingSaved ? "Pesquisando…" : "Pesquisar"}</button>
        <button type="button" onClick={() => void searchCentral()} className="rounded-lg border border-border px-3 py-2 text-sm font-medium"
          disabled={!query.trim() || refreshing || searching || generating !== null}>{searching ? "Consultando a Central…" : "Buscar na Central"}</button>
      </form>
      {(failed && !products) || !process.env.NEXT_PUBLIC_SUPABASE_URL ? <p role="status">Catálogo indisponível no momento.</p>
        : !products ? <p role="status">Carregando catálogo…</p>
        : products.length === 0 && !filtered?.length && !query.trim() ? <p role="status">Ainda não há produtos disponíveis no catálogo.</p>
        : <>
          {filtered?.length === 0 && !searchingSaved && <p role="status">Nenhum produto encontrado.</p>}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {visible?.map((product) => (
              <MercadoLivreProductCard key={product.id} product={product} affiliateUrl={links.get(product.id)} generating={generating === product.id}
                refreshing={refreshing} generationBusy={searching || generating !== null} onGenerate={generateLink} onShare={share} />
            ))}
          </div>
          {filtered && filtered.length > limit && <button className="rounded border border-border px-3 py-2 text-sm"
            onClick={() => setLimit((current) => current + pageSize)}>Mostrar mais produtos</button>}
        </>}
    </section>
  </section>;
}
