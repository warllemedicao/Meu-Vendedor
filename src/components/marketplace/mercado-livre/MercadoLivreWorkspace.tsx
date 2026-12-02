"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabase } from "@/lib/supabase/client";
import { catalogProducts, privateAffiliateLinks, canSharePrivateLink } from "./catalog";
import { MercadoLivreConnection } from "./MercadoLivreConnection";
import { MercadoLivreProductCard } from "./MercadoLivreProductCard";

const pageSize = 24;

export function MercadoLivreWorkspace() {
  const { user } = useAuth();
  const userId = user?.id;
  return <Catalog key={userId ?? "guest"} userId={userId} />;
}

function Catalog({ userId }: { userId?: string }) {
  const [products, setProducts] = useState<ReturnType<typeof catalogProducts> | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [sort, setSort] = useState("default");
  const [discountOnly, setDiscountOnly] = useState(false);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [stale, setStale] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!base) return;
    fetch(`${base}/functions/v1/vitrine-catalog`, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    }).then(async (response) => {
      if (!response.ok) throw new Error("Catálogo indisponível.");
      const payload = await response.json();
      setProducts(catalogProducts(payload));
      setGeneratedAt(typeof payload.generated_at === "string" && Number.isFinite(Date.parse(payload.generated_at)) ? payload.generated_at : null);
      setStale(payload.stale !== false);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  const [links, setLinks] = useState(() => new Map<string, string>());
  const [notice, setNotice] = useState("");
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    const result = products?.filter((product) => product.title.toLocaleLowerCase("pt-BR").includes(term) && (!discountOnly || product.originalPrice !== null || Boolean(product.discount)));
    if (sort === "price-asc" || sort === "price-desc") result?.sort((a,b) => a.price === null ? (b.price === null ? 0 : 1) : b.price === null ? -1 : sort === "price-asc" ? a.price-b.price : b.price-a.price);
    return result;
  }, [products, query, discountOnly, sort]);
  const visible = useMemo(() => filtered?.slice(0, limit), [filtered, limit]);

  useEffect(() => {
    const client = getSupabase();
    if (!client || !userId || !visible?.length) return;
    const controller = new AbortController();
    // RLS verifies the authenticated owner. Public catalog URLs are never used here.
    void (async () => {
      const session = await client.auth.getSession();
      if (controller.signal.aborted || session.error || session.data.session?.user.id !== userId) return;
      const batches = Array.from({ length: Math.ceil(visible.length / 50) }, (_, index) =>
        visible.slice(index * 50, (index + 1) * 50).map((product) => product.id));
      const results = await Promise.all(batches.map((ids) => client.from("vitrine_private_product_links")
        .select("source_id,affiliate_url").in("source_id", ids).abortSignal(controller.signal)));
      if (!controller.signal.aborted) {
        setLinks(privateAffiliateLinks(results.flatMap(({ data, error }) => error || !data ? [] : data)));
      }
    })();
    return () => controller.abort();
  }, [userId, visible]);

  async function share(sourceId: string, title: string, url: string, copyOnly = false) {
    setNotice("");
    try {
      const client = getSupabase();
      const session = await client?.auth.getSession();
      if (!canSharePrivateLink(userId, session?.data.session?.user.id, links, sourceId, url)) {
        setNotice("Link pessoal indisponível para esta sessão.");
        return;
      }
      if (!copyOnly && navigator.share) {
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
      <h2 className="text-lg font-semibold">Produtos para afiliados</h2>
      <p className="text-sm text-muted">{generatedAt ? `Última atualização: ${new Date(generatedAt).toLocaleString("pt-BR")}${stale ? " (dados desatualizados)" : ""}.` : "Sem atualização de catálogo registrada."} A atualização automática está indisponível.</p>
      {notice && <p role="status">{notice}</p>}
      {failed || !process.env.NEXT_PUBLIC_SUPABASE_URL ? <p role="status">Catálogo indisponível no momento.</p>
        : !products ? <p role="status">Carregando catálogo…</p>
        : products.length === 0 ? <p role="status">Ainda não há produtos sincronizados. Utilize a Central oficial abaixo enquanto a fonte de catálogo não estiver disponível.</p>
        : <>
          <label className="block text-sm">Pesquisar no catálogo
            <input type="search" className="mt-1 block w-full rounded border border-border bg-background p-2" value={query}
              onChange={(event) => { setQuery(event.target.value); setLimit(pageSize); }} />
          </label>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label>Ordenar <select className="rounded border border-border bg-background p-2" value={sort} onChange={(event) => { setSort(event.target.value); setLimit(pageSize); }}><option value="default">Mais recentes</option><option value="price-asc">Menor preço</option><option value="price-desc">Maior preço</option></select></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={discountOnly} onChange={(event) => { setDiscountOnly(event.target.checked); setLimit(pageSize); }} /> Com desconto</label>
          </div>
          {filtered?.length === 0 && <p role="status">Nenhum produto encontrado.</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {visible?.map((product) => <MercadoLivreProductCard key={product.id} product={product} link={userId ? links.get(product.id) : undefined} onShare={(title,url) => share(product.id,title,url)} onCopy={(title,url) => share(product.id,title,url,true)} />)}
          </div>
          {filtered && filtered.length > limit && <button className="rounded border border-border px-3 py-2 text-sm"
            onClick={() => setLimit((current) => current + pageSize)}>Mostrar mais produtos</button>}
        </>}
    </section>
    <details className="rounded-xl border border-border bg-surface p-4">
      <summary className="cursor-pointer font-semibold">Central de Afiliados — acesso alternativo</summary>
      <div className="mt-3"><MercadoLivreConnection central /></div>
    </details>
  </section>;
}
