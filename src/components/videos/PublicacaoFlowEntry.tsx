"use client";
import { useState } from "react";
import { affiliateUrlValid, type CampaignProduct } from "@/lib/product-campaign";
import { PublicacaoFlowCampaign } from "./PublicacaoFlowCampaign";
import { PublicacaoFlowConnection } from "../auth/PublicacaoFlowConnection";
export function PublicacaoFlowEntry() {
  const [title,setTitle] = useState("");
  const [url,setUrl] = useState("");
  const [product,setProduct] = useState<CampaignProduct | null>(null);
  return <section className="space-y-4 rounded-xl border border-border p-4">
    <h2 className="font-semibold">Criar vídeo de publicação</h2>
    <details className="rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm">Conta e navegador Google Flow de Publicações</summary><PublicacaoFlowConnection /></details>
    {product ? <><p className="text-sm font-medium">{product.title}</p><PublicacaoFlowCampaign product={product} initialAffiliateUrl={product.productUrl} /><p className="text-xs text-muted">Para criar outro produto, encerre primeiro qualquer produção em andamento.</p><button type="button" className="text-sm text-primary underline" onClick={()=>{ if(window.confirm("Confirma que encerrou a produção atual?")) setProduct(null); }}>Outro produto</button></> :
    <form className="space-y-3" onSubmit={event=>{event.preventDefault(); if(title.trim() && affiliateUrlValid(url.trim())) setProduct({id:crypto.randomUUID(),title:title.trim(),platform:"Manual",productUrl:url.trim(),owned:false});}}>
      <label className="block text-sm">Nome do produto<input required maxLength={200} value={title} onChange={event=>setTitle(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-background p-3" /></label>
      <label className="block text-sm">Link do produto<input required type="url" value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://..." className="mt-1 w-full rounded-lg border border-border bg-background p-3" /></label>
      <p className="text-xs text-muted">Adicione as fotos na etapa Produto e roteiro. Não é necessário conectar uma loja.</p>
      <button type="submit" disabled={!title.trim() || !affiliateUrlValid(url.trim())} className="rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50">Continuar para criação do vídeo</button>
    </form>}
  </section>;
}
