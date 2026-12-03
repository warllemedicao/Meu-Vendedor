"use client";

import { useState } from "react";
import { MercadoLivreWorkspace } from "./mercado-livre/MercadoLivreWorkspace";
import { useAuth } from "@/components/auth/AuthProvider";
import { useMarketplace } from "./MarketplaceProvider";
import { ProductCatalog } from "./ProductCatalog";
import { PublicProductCatalog } from "./PublicProductCatalog";

/** Página Produtos: somente catálogo. A gestão de lojas e conexões pertence a Conta e conexões. */
export function ProductsWorkspace() {
  const [showMercadoLivre, setShowMercadoLivre] = useState(false);
  const [mercadoLivreRefresh, setMercadoLivreRefresh] = useState(0);
  const { user, loading } = useAuth();
  const marketplace = useMarketplace();
  const connected = Boolean(user && marketplace.connections.some((connection) => connection.platform_id === "shopee" && connection.status === "connected"));

  if (loading || (user && marketplace.loading)) {
    return <p role="status">Carregando produtos…</p>;
  }

  return <div className="space-y-6">
    <nav className="flex flex-wrap gap-2" aria-label="Catálogos de produtos">
      <button className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:bg-accent-soft"
        aria-pressed={!showMercadoLivre} onClick={() => setShowMercadoLivre(false)}>Explorar produtos</button>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:bg-accent-soft"
          aria-pressed={showMercadoLivre} onClick={() => {
            if (showMercadoLivre) setMercadoLivreRefresh((current) => current + 1);
            else setShowMercadoLivre(true);
          }}>Mercado Livre</button>
        {showMercadoLivre && user && <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm"
          onClick={() => setMercadoLivreRefresh((current) => current + 1)}>Atualizar catálogo</button>}
      </div>
    </nav>
    {showMercadoLivre && <MercadoLivreWorkspace refreshRequest={mercadoLivreRefresh} />}
    <section hidden={showMercadoLivre} aria-label="Produtos da vitrine pública">
      <h2 className="mb-3 text-lg font-semibold">Explorar produtos</h2>
      <PublicProductCatalog excludeShopee={connected} connectedShopeeCatalog={connected ? <ProductCatalog /> : undefined} />
    </section>
  </div>;
}
