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
  recoveringImage?: boolean;
  generationBusy: boolean;
  onGenerate: (sourceId: string) => Promise<void>;
  onShare: (title: string, url: string) => Promise<void>;
};

export function MercadoLivreProductCard({ product, affiliateUrl, generating, refreshing, recoveringImage, generationBusy, onGenerate, onShare }: Props) {
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const imageUrl = [product.imageUrl, product.fallbackImageUrl].find((url) => url && !failedImages.includes(url));
  const details = [product.rating, product.sold].filter(Boolean).join(" · ");
  const actionClass = "mt-auto inline-flex min-h-10 items-center justify-center rounded-md bg-[#eef4ff] px-2.5 py-2 text-center text-xs font-semibold text-[#174eb5] hover:bg-[#dce9ff] sm:text-sm";

  return <article className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900">
    <div className="relative aspect-square bg-white">
      {imageUrl
        ? <Image key={imageUrl} src={imageUrl} alt="" fill sizes="(max-width: 640px) 50vw, 25vw" unoptimized className="object-contain p-3"
          onError={() => setFailedImages((current) => [...current, imageUrl])} />
        : <div className="flex h-full items-center justify-center p-3 text-center text-xs text-slate-600">{recoveringImage ? "Recuperando imagem" : "Imagem indisponível"}</div>}
    </div>
    <div className="flex flex-1 flex-col gap-2 p-2.5 sm:p-3">
      <h3 className="line-clamp-2 min-h-10 break-words text-sm font-medium leading-5">{product.title}</h3>
      {details && <p className="text-xs text-slate-600"><span aria-hidden="true" className="text-blue-600">★</span> {details}</p>}
      {product.commission && <p className="self-start rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Comissão {product.commission}</p>}
      <div className="space-y-0.5">
        {product.originalPrice !== null && <p className="text-xs text-slate-600 line-through">{currency.format(product.originalPrice)}</p>}
        <div className="flex flex-wrap items-baseline gap-x-2">
        {product.price !== null && <p className="break-words text-xl font-semibold leading-6 sm:text-2xl">{currency.format(product.price)}</p>}
        {product.discount && <span className="text-xs font-semibold text-emerald-700">{product.discount}</span>}
        </div>
      </div>
      {product.payment && <p className="text-xs text-slate-600">{product.payment}</p>}
      {product.shipping && <p className="text-xs font-semibold text-emerald-700">{product.shipping}</p>}
      {affiliateUrl
        ? <button type="button" className={actionClass} onClick={() => void onShare(product.title, affiliateUrl)}>Compartilhar</button>
        : product.productUrl && <button type="button" className={actionClass} disabled={generationBusy} aria-busy={generating}
          onClick={() => void onGenerate(product.id)}>{generating
            ? (refreshing ? "Aguardando atualização…" : "Gerando link…")
            : "Gerar link de afiliado"}</button>}
    </div>
  </article>;
}
