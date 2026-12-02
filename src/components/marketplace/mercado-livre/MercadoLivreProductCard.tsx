"use client";

import Image from "next/image";
import type { catalogProducts } from "./catalog";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

type Props = {
  product: ReturnType<typeof catalogProducts>[number];
  affiliateUrl?: string;
  onShare: (title: string, url: string) => Promise<void>;
};

export function MercadoLivreProductCard({ product, affiliateUrl, onShare }: Props) {
  const details = [product.rating, product.sold].filter(Boolean).join(" · ");
  return <article className="space-y-2 rounded-lg border border-border p-3">
    {product.imageUrl && <Image src={product.imageUrl} alt="" width={240} height={160} unoptimized
      className="h-40 w-full object-contain" />}
    <h3 className="break-words text-sm font-semibold">{product.title}</h3>
    {product.price !== null && <p>{currency.format(product.price)}</p>}
    {product.originalPrice !== null && <p className="text-sm text-muted line-through">{currency.format(product.originalPrice)}</p>}
    {product.discount && <p className="text-sm">{product.discount}</p>}
    {product.commission && <p className="text-sm text-muted">Comissão {product.commission}</p>}
    {details && <p className="text-sm text-muted">{details}</p>}
    {affiliateUrl && <button type="button" className="rounded border border-border px-3 py-2 text-sm"
      onClick={() => void onShare(product.title, affiliateUrl)}>Compartilhar</button>}
  </article>;
}
