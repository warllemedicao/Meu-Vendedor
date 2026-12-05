"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ImagePlus, Link2, Package, Sparkles, X } from "lucide-react";
import { affiliateUrlValid, type CampaignProduct } from "@/lib/product-campaign";
import { PublicacaoFlowCampaign } from "./publi_flow_campaign";
import { PublicacaoFlowConnection } from "../auth/publi_flow_connection";

export function PublicacaoFlowEntry() {
  const [title,setTitle] = useState("");
  const [url,setUrl] = useState("");
  const [photos,setPhotos] = useState<File[]>([]);
  const [previews,setPreviews] = useState<string[]>([]);
  const previewUrls = useRef(new Set<string>());
  const [error,setError] = useState("");
  const [product,setProduct] = useState<CampaignProduct | null>(null);
  useEffect(() => {
    const urls = previewUrls.current;
    return () => { urls.forEach(value => URL.revokeObjectURL(value)); urls.clear(); };
  }, []);
  function addPhotos(files: File[]) {
    if (photos.length + files.length > 3 || files.some(file => !["image/jpeg","image/png","image/webp"].includes(file.type) || !file.size || file.size > 10*1024*1024)) {
      setError("Use até 3 imagens JPEG, PNG ou WebP, com até 10 MB cada.");
      return;
    }
    const urls = files.map(file => URL.createObjectURL(file));
    urls.forEach(value => previewUrls.current.add(value));
    setPreviews(previous => [...previous,...urls]);
    setPhotos(previous => [...previous,...files]);
    setError("");
  }
  const field = "mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";
  return <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
    <header className="flex items-center gap-3 border-b border-border px-5 py-5 sm:px-7">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><Sparkles size={22}/></span>
      <div><h2 className="text-lg font-semibold">Criar vídeo de publicação</h2><p className="text-sm text-muted">Transforme seu produto em uma divulgação.</p></div>
    </header>
    <div className="space-y-6 p-5 sm:p-7">
      <PublicacaoFlowConnection />
      {product ? <><PublicacaoFlowCampaign product={product} initialAffiliateUrl={product.productUrl} initialPhotos={photos}/><button type="button" className="rounded-xl border border-border px-4 py-2 text-sm font-medium" onClick={()=>{ if(window.confirm("Confirma que encerrou a produção atual?")) setProduct(null); }}>Outro produto</button></> :
      <form className="space-y-5" onSubmit={event=>{event.preventDefault(); if(title.trim() && affiliateUrlValid(url.trim()) && photos.length) setProduct({id:crypto.randomUUID(),title:title.trim(),platform:"Manual",productUrl:url.trim(),owned:false});}}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium"><span className="flex items-center gap-2"><Package size={16}/>Nome do produto</span><input required maxLength={200} value={title} onChange={event=>setTitle(event.target.value)} placeholder="Ex.: Fone Bluetooth" className={field}/></label>
          <label className="block text-sm font-medium"><span className="flex items-center gap-2"><Link2 size={16}/>Link do produto</span><input required type="url" value={url} onChange={event=>setUrl(event.target.value)} placeholder="https://..." className={field}/></label>
        </div>
        <div className="space-y-3"><p className="text-sm font-medium">Imagens do produto <span className="font-normal text-muted">· {photos.length}/3</span></p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {photos.map((photo,index)=><div key={index} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-background">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {previews[index] && <img src={previews[index]} alt={photo.name} className="h-full w-full object-contain"/>}
              <button type="button" aria-label={"Remover "+photo.name} onClick={()=>{const removed=previews[index]; if(removed){URL.revokeObjectURL(removed);previewUrls.current.delete(removed);} setPreviews(previous=>previous.filter((_,i)=>i!==index));setPhotos(previous=>previous.filter((_,i)=>i!==index));setError("");}} className="absolute right-2 top-2 rounded-full bg-black/70 p-2 text-white"><X size={14}/></button>
            </div>)}
            {photos.length<3 && <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-background p-3 text-center text-sm transition hover:border-primary" onDragOver={event=>event.preventDefault()} onDrop={event=>{event.preventDefault();addPhotos(Array.from(event.dataTransfer.files));}}>
              <ImagePlus size={26} className="text-primary"/><span className="font-medium">Adicionar fotos</span><span className="text-xs text-muted">Clique ou arraste</span><input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={event=>{addPhotos(Array.from(event.target.files??[]));event.target.value="";}}/>
            </label>}
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
        <button type="submit" disabled={!title.trim() || !affiliateUrlValid(url.trim()) || !photos.length} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-4 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"><Sparkles size={18}/> Gerar vídeo <ArrowRight size={18}/></button>
      </form>}
    </div>
  </section>;
}
