import type { MarketplaceProduct } from "@/types/marketplace";
import { shopeeOfferPresentation } from "@/lib/shopee-product-summary";

export function ShopeeCommercialPrice({ product, original, promotional, large = false }: {
  product: MarketplaceProduct; original?: number; promotional?: number; large?: boolean;
}) {
  const price = shopeeOfferPresentation(product, original ?? product.content?.original_price ?? undefined,
    promotional ?? product.content?.promotional_price ?? undefined);
  return <div className={large ? "space-y-4" : "mt-2 space-y-2"}>
    <div className={large ? "rounded-md bg-[#EE4D2D]/10 p-4" : ""}>
      {price.upper && <p className="text-xs text-muted">A partir de</p>}
      {price.previous && <p className="text-xs text-muted">Preço original <del>{price.previous}</del></p>}
      <p className={`font-semibold text-[#b93620] dark:text-[#ff927b] ${large ? "text-3xl" : "text-base"}`}>{price.current}</p>
      {price.upper && <p className="text-xs text-muted">Faixa do anúncio até {price.upper}</p>}
      {large && Number(product.discount_percent) > 0 && <p className="text-sm text-[#b93620]">{product.discount_percent}% de desconto informado</p>}
    </div>
    <dl className={large ? "text-sm" : "text-xs"}>
      <div className="flex flex-wrap gap-x-2"><dt>Comissão</dt><dd className="font-semibold">{price.commissionRate}</dd></div>
      {price.commissionEstimate && <div><dt className="inline">Estimativa da Shopee </dt><dd className="inline font-medium">{price.commissionEstimate}</dd>
        {price.upper && <p className="text-muted">Base da estimativa não informada.</p>}</div>}
    </dl>
  </div>;
}
