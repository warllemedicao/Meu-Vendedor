"use client";

import { useState } from "react";
import { MercadoLivreWorkspace } from "./mercado-livre/MercadoLivreWorkspace";
import { useAuth } from "@/components/auth/AuthProvider";
import { useMarketplace } from "./MarketplaceProvider";
import { ShopeeWorkspace } from "./ShopeeWorkspace";
import { PublicProductCatalog } from "./PublicProductCatalog";
import { AutomaticProductPromotion } from "./AutomaticProductPromotion";

/** Página Produtos: somente catálogo. A gestão de lojas e conexões pertence a Conta e conexões. */
export function ProductsWorkspace() {
  const [market, setMarket] = useState<"others" | "shopee" | "mercado-livre">("others");
  const showMercadoLivre = market === "mercado-livre";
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
        aria-pressed={market === "others"} onClick={() => setMarket("others")}>Explorar produtos</button>
      <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:border-[#EE4D2D]" aria-pressed={market === "shopee"} onClick={() => setMarket("shopee")}>Shopee</button>
      <button type="button" className="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:bg-accent-soft"
        aria-pressed={showMercadoLivre} onClick={() => {
          if (showMercadoLivre) setMercadoLivreRefresh((current) => current + 1);
          else setMarket("mercado-livre");
        }}>Mercado Livre</button>
    </nav>
    {connected && <AutomaticProductPromotion key={user?.id}/>}
    {showMercadoLivre && <MercadoLivreWorkspace refreshRequest={mercadoLivreRefresh} />}
    {market === "shopee" && <ShopeeWorkspace connected={connected} signedIn={Boolean(user)} />}
    <section hidden={market !== "others"} aria-label="Produtos da vitrine pública">
      <h2 className="mb-3 text-lg font-semibold">Explorar produtos</h2>
      <PublicProductCatalog excludeShopee />
    </section>
  </div>;
}
