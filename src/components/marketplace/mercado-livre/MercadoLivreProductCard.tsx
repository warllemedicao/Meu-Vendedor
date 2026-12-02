"use client";

import Image from "next/image";
import { useState } from "react";
import type { catalogProducts } from "./catalog";

type Product = ReturnType<typeof catalogProducts>[number];
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function MercadoLivreProductCard({ product, link, onShare, onCopy }: { product: Product; link?: string; onShare: (title: string, url: string) => Promise<void>; onCopy: (title: string, url: string) => Promise<void> }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  return <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
    {product.imageUrl && failedImage !== product.imageUrl ? <Image src={product.imageUrl} alt={product.title} width={240} height={200} unoptimized onError={() => setFailedImage(product.imageUrl)} className="h-48 w-full object-contain" /> : <div className="flex h-48 items-center justify-center rounded bg-background text-xs text-muted">Imagem indisponível</div>}
    <h3 className="break-words text-sm font-semibold">{product.title}</h3>
    {(product.rating || product.sold) && <p className="text-xs text-muted">{[product.rating, product.sold].filter(Boolean).join(" | ")}</p>}
    {product.commission && <p className="text-sm text-muted">Comissão informada no catálogo: {product.commission} (sujeita à conta e à oferta)</p>}
    {product.originalPrice !== null && <p className="text-xs text-muted line-through">{currency.format(product.originalPrice)}</p>}
    {product.price !== null ? <p className="text-xl font-semibold">{currency.format(product.price)}</p> : <p className="text-sm text-muted">Preço indisponível</p>}
    <p className="text-xs text-muted">{product.observedAt ? `Preço observado em ${new Date(product.observedAt).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"})} (horário de Brasília).` : "Data da oferta indisponível."} Valores sujeitos a alteração.</p>
    {product.discount && <p className="text-sm font-medium">{product.discount}</p>}
    {link ? <div className="mt-auto flex flex-wrap gap-2"><button type="button" className="mt-auto rounded-lg bg-[#ffe600] px-3 py-2 text-sm font-medium text-black" onClick={() => void onShare(product.title, link)}>Compartilhar</button><button type="button" className="rounded-lg border border-border px-3 py-2 text-sm" onClick={() => void onCopy(product.title, link)}>Copiar link</button></div> : <p className="mt-auto text-xs text-muted">Link pessoal ainda indisponível.</p>}
  </article>;
}
