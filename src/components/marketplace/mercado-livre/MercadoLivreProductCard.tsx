"use client";

import Image from "next/image";
import { useState } from "react";
import type { catalogProducts } from "./catalog";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

type Props = {
  product: ReturnType<typeof catalogProducts>[number];
  affiliateUrl?: string;
  generating: boolean;
  refreshing: boolean;
  generationBusy: boolean;
  onGenerate: (sourceId: string) => Promise<void>;
  onShare: (title: string, url: string) => Promise<void>;
};

export function MercadoLivreProductCard({ product, affiliateUrl, generating, refreshing, generationBusy, onGenerate, onShare }: Props) {
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const imageUrl = [product.imageUrl, product.fallbackImageUrl].find((url) => url && !failedImages.includes(url));
  const details = [product.rating, product.sold].filter(Boolean).join(" · ");
  const officialProductUrl = product.productUrl && /\/up\/MLBU[0-9]+\/?$/.test(new URL(product.productUrl).pathname)
    ? product.productUrl : null;
  const actionClass = "mt-auto inline-flex min-h-10 items-center justify-center rounded-lg border border-border px-2 py-2 text-center text-xs font-semibold hover:bg-accent-soft sm:text-sm";

  return <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface">
    <div className="relative aspect-square bg-surface-muted">
      {imageUrl
        ? <Image key={imageUrl} src={imageUrl} alt="" fill sizes="(max-width: 640px) 50vw, 25vw" unoptimized className="object-contain p-1.5"
          onError={() => setFailedImages((current) => [...current, imageUrl])} />
        : <div className="flex h-full items-center justify-center p-3 text-center text-xs text-muted">Imagem indisponível</div>}
    </div>
    <div className="flex flex-1 flex-col gap-2 p-2.5 sm:p-3">
      <h3 className="line-clamp-2 min-h-10 break-words text-sm font-semibold leading-5">{product.title}</h3>
      {details && <p className="text-xs text-muted"><span aria-hidden="true" className="text-blue-600">★</span> {details}</p>}
      {product.commission && <p className="self-start rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Comissão {product.commission}</p>}
      <div className="space-y-0.5">
        {product.originalPrice !== null && <p className="text-xs text-muted line-through">{currency.format(product.originalPrice)}</p>}
        {product.price !== null && <p className="break-words text-lg font-semibold leading-6 sm:text-xl">{currency.format(product.price)}</p>}
        {product.discount && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{product.discount}</p>}
      </div>
      {affiliateUrl
        ? <button type="button" className={actionClass} onClick={() => void onShare(product.title, affiliateUrl)}>Compartilhar</button>
        : officialProductUrl
          ? <a className={actionClass} href={officialProductUrl} target="_blank" rel="noopener noreferrer">Abrir anúncio no Mercado Livre</a>
          : product.productUrl && <button type="button" className={actionClass} disabled={generationBusy} aria-busy={generating}
          onClick={() => void onGenerate(product.id)}>{generating
            ? (refreshing ? "Aguardando atualização…" : "Gerando link…")
            : "Gerar link de afiliado"}</button>}
    </div>
  </article>;
}
