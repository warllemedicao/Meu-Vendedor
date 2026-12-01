"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { catalogProducts } from "./catalog";
import { MercadoLivreConnection } from "./MercadoLivreConnection";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pageSize = 24;

export function MercadoLivreWorkspace() {
  const [products, setProducts] = useState<ReturnType<typeof catalogProducts> | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);

  useEffect(() => {
    const controller = new AbortController();
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!base) return;
    fetch(`${base}/functions/v1/vitrine-catalog`, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    }).then(async (response) => {
      if (!response.ok) throw new Error("Catálogo indisponível.");
      setProducts(catalogProducts(await response.json()));
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  const filtered = products?.filter((product) => product.title.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  return <section aria-label="Mercado Livre" className="space-y-4">
    <div className="rounded-lg bg-[#ffe600] p-4">
      <Image src="/mercado-livre/logo.png" alt="Mercado Livre" width={134} height={34} />
    </div>
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Central de Afiliados</h2>
      <MercadoLivreConnection />
    </section>
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Catálogo Mercado Livre</h2>
      <p className="text-sm text-muted">A atualização automática está desativada. Pesquise ofertas e gere seus links na Central de Afiliados.</p>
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
            {filtered?.slice(0, limit).map((product) => <article key={product.id} className="space-y-2 rounded-lg border border-border p-3">
              {product.imageUrl && <Image src={product.imageUrl} alt="" width={240} height={160} unoptimized
                className="h-40 w-full object-contain" />}
              <h3 className="break-words text-sm font-semibold">{product.title}</h3>
              {product.price !== null && <p>{currency.format(product.price)}</p>}
              {product.sold && <p className="text-sm text-muted">{product.sold}</p>}
            </article>)}
          </div>
          {filtered && filtered.length > limit && <button className="rounded border border-border px-3 py-2 text-sm"
            onClick={() => setLimit((current) => current + pageSize)}>Mostrar mais produtos</button>}
        </>}
    </section>
  </section>;
}
