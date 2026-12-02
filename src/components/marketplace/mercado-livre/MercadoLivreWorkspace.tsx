"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabase } from "@/lib/supabase/client";
import { catalogProducts, privateAffiliateLinks } from "./catalog";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pageSize = 24;

export function MercadoLivreWorkspace() {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Consultando sua sessão…</p>;
  if (!user) return <p role="status">Entre no Meu Vendedor para consultar seus produtos do Mercado Livre.</p>;
  return <Catalog key={user.id} userId={user.id} />;
}

function Catalog({ userId }: { userId: string }) {
  const [products, setProducts] = useState<ReturnType<typeof catalogProducts> | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const client = getSupabase();
      const session = await client?.auth.getSession();
      if (controller.signal.aborted) return;
      if (!base || session?.error || session?.data.session?.user.id !== userId) throw new Error("Catálogo indisponível.");
      const response = await fetch(`${base}/functions/v1/vitrine-private-catalog`, {
        method: "POST",
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
          Authorization: `Bearer ${session.data.session.access_token}`,
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) throw new Error("Catálogo indisponível.");
      const payload: unknown = await response.json();
      if (!controller.signal.aborted) setProducts(catalogProducts(payload));
    })().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [userId]);

  const [links, setLinks] = useState(() => new Map<string, string>());
  const [notice, setNotice] = useState("");
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    return products?.filter((product) => product.title.toLocaleLowerCase("pt-BR").includes(term));
  }, [products, query]);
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
      {notice && <p role="status">{notice}</p>}
      {failed || !process.env.NEXT_PUBLIC_SUPABASE_URL ? <p role="status">Catálogo indisponível no momento.</p>
        : !products ? <p role="status">Carregando catálogo…</p>
        : products.length === 0 ? <p role="status">Ainda não há produtos disponíveis no catálogo.</p>
        : <>
          <label className="block text-sm">Pesquisar no catálogo
            <input type="search" className="mt-1 block w-full rounded border border-border bg-background p-2" value={query}
              onChange={(event) => { setQuery(event.target.value); setLimit(pageSize); }} />
          </label>
          {filtered?.length === 0 && <p role="status">Nenhum produto encontrado.</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {visible?.map((product) => <article key={product.id} className="space-y-2 rounded-lg border border-border p-3">
              {product.imageUrl && <Image src={product.imageUrl} alt="" width={240} height={160} unoptimized
                className="h-40 w-full object-contain" />}
              <h3 className="break-words text-sm font-semibold">{product.title}</h3>
              {product.price !== null && <p>{currency.format(product.price)}</p>}
              {product.originalPrice !== null && <p className="text-sm text-muted line-through">{currency.format(product.originalPrice)}</p>}
              {product.discount && <p className="text-sm">{product.discount}</p>}
              {product.commission && <p className="text-sm text-muted">Comissão {product.commission}</p>}
              {(product.rating || product.sold) && <p className="text-sm text-muted">{[product.rating, product.sold].filter(Boolean).join(" · ")}</p>}
              {links.has(product.id) && <button type="button" className="rounded border border-border px-3 py-2 text-sm"
                onClick={() => {
                  const url = links.get(product.id);
                  if (url) void share(product.title, url);
                }}>Compartilhar</button>}
            </article>)}
          </div>
          {filtered && filtered.length > limit && <button className="rounded border border-border px-3 py-2 text-sm"
            onClick={() => setLimit((current) => current + pageSize)}>Mostrar mais produtos</button>}
        </>}
    </section>
  </section>;
}
