"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { CampaignGalleryPhoto } from "@/lib/product-campaign-gallery";

export function ShopeeListingGallery({ title, cover, photos }: {
  title: string;
  cover: string | null;
  photos: CampaignGalleryPhoto[];
}) {
  const [images, setImages] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  useEffect(() => {
    const urls = photos.map(({ file }) => URL.createObjectURL(file));
    const frame = requestAnimationFrame(() => setImages(urls));
    return () => {
      cancelAnimationFrame(frame);
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [photos]);
  const main = images[selected] ?? cover;
  const informational = images[selected] && photos[selected]?.source === "description";
  return <div className="min-w-0 space-y-2">
    {main && !unavailable.includes(main) ? <button type="button" onClick={() => setZoom(value => !value)} aria-pressed={zoom}
      aria-label={zoom ? "Reduzir foto" : "Ampliar foto"} className="block w-full overflow-hidden rounded-lg bg-white p-3">
      <Image unoptimized src={main} alt={informational ? `Imagem da descrição de ${title}` : title} width={640} height={640}
        onError={() => setUnavailable(current => [...current, main])}
        className={`w-full object-contain ${zoom ? "h-auto max-h-[75vh]" : "h-64 md:h-72"}`}/>
    </button> : <p className="rounded-lg bg-background p-4 text-sm text-muted">Foto indisponível.</p>}
    {informational && <p className="text-xs text-muted">Imagem da descrição do vendedor</p>}
    {images.length > 1 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Fotos do anúncio">
      {images.map((src, index) => <button key={src} type="button" aria-label={`${photos[index]?.source === "description" ? "Imagem informativa" : "Foto"} ${index + 1} de ${images.length}`}
        aria-pressed={index === selected} onClick={() => { setSelected(index); setZoom(false); }}
        className="size-14 shrink-0 rounded-md border border-border bg-white p-0.5 aria-pressed:border-[#EE4D2D]">
        <Image unoptimized loading="lazy" src={src} width={50} height={50} alt="" className="size-full object-contain"/>
      </button>)}
    </div>}
  </div>;
}
