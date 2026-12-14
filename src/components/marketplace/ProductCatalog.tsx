"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CarFront, Dumbbell, Grid2X2, House, Laptop, PawPrint, Shirt, Sparkles } from "lucide-react";
import { appendUniqueCatalogRows, takeCatalogWindow } from "../../../supabase/functions/marketplace/_shared/catalog-pagination";
import type { ShopeeCategory } from "../../../supabase/functions/marketplace/_shared/shopee-categories";
import { getSupabase } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth/AuthProvider";
import { loadCampaignGallery, loadShopeeListing, type ProductGallery, type ProductListing } from "@/lib/product-campaign-gallery";
import { ShopeeListingGallery } from "./ShopeeListingGallery";
import { ProductCampaign } from "@/components/videos/ProductCampaign";
import { useMarketplace } from "./MarketplaceProvider";
import { browseShopeeCatalog, displayDate,marketplaceAction } from "@/lib/marketplace";
import { ShopeeCommercialPrice } from "./ShopeeCommercialPrice";
import { ShopeeProductFacts } from "./ShopeeProductFacts";
import { shopeeProductSummary } from "@/lib/shopee-product-summary";
import type { MarketplaceProduct } from "@/types/marketplace";
export function ProductCatalog({discovery=false,view="products",shopeeStyle=false,promotional=false}:{discovery?:boolean;shopeeStyle?:boolean;promotional?:boolean;view?:"offers"|"products"|"dashboard"|"trends"|"top10"}) {
  const {user,loading}=useAuth();const state=useMarketplace();
  if(loading||state.loading)return <p role="status">Carregando suas conexões…</p>;
  if(!user)return <p><Link href="/entrar" className="text-primary underline">Entre na sua conta</Link> para consultar os produtos das plataformas conectadas.</p>;
  if(state.error)return <p role="alert">{state.error} <button onClick={state.refresh} className="text-primary underline">Tentar novamente</button></p>;
  const connection=state.connections.find(x=>x.platform_id==="shopee");
  if(!connection)return <div className="rounded-xl border border-border bg-surface p-5"><h2 className="font-semibold">Seu catálogo começa com uma conexão real</h2><p className="mt-2 text-sm text-muted">Conecte a Open API de afiliados Shopee para trazer ofertas para o Meu Vendedor. Nenhum produto demonstrativo será misturado ao catálogo.</p><Link href="/entrar#lojas" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm text-background">Conectar Shopee</Link><p className="mt-4 text-xs text-muted">TikTok, Mercado Livre, Amazon e Magazine Luiza serão disponibilizados conforme integração e acesso oficiais.</p></div>;
  return <UserProducts key={`${user.id}-${connection.id}`} userId={user.id} connectionId={connection.id} discovery={discovery} view={view} shopeeStyle={shopeeStyle} promotional={promotional}/>;
}
type View = "offers" | "products" | "dashboard" | "trends" | "top10";
// Coalescência evita duas consultas idênticas na montagem em Strict Mode.
const noFilters = { singlePhoto: false, description: false, technical: false };
type ContentFilters = typeof noFilters;
const categories = [
  ["todos", "Todos", Grid2X2],
  ["moda", "Moda", Shirt],
  ["casa", "Casa e construção", House],
  ["veiculos", "Veículos", CarFront],
  ["eletronicos", "Eletrônicos", Laptop],
  ["beleza", "Beleza", Sparkles],
  ["esportes", "Esportes", Dumbbell],
  ["pets", "Pets", PawPrint],
] satisfies [ShopeeCategory, string, typeof Shirt][];
const shopeePageSize = 40;
type DiscoveryContinuation = { nextMatchIds?: number[]; catalogAfter?: string | null; providerExhausted?: boolean };
const pendingPages = new Map<string, Promise<Awaited<ReturnType<typeof marketplaceAction>>>>();
function browsePage(userId: string, connectionId: string, keyword: string, sort: string, page: number, fallback: boolean, catalog: boolean, filters: ContentFilters, category?: ShopeeCategory, continuation?: DiscoveryContinuation) {
  const key = JSON.stringify([userId, connectionId, keyword, sort, page, fallback, catalog, filters, category, continuation]);
  const existing = pendingPages.get(key); if (existing) return existing;
  const pending = browseShopeeCatalog({ keyword, sort, page, fallback, catalog, ...filters, category, connectionId, ...continuation });
  pendingPages.set(key, pending);
  void pending.finally(() => { if (pendingPages.get(key) === pending) pendingPages.delete(key); }).catch(() => {});
  return pending;
}
function UserProducts({userId,connectionId,discovery,view,shopeeStyle,promotional}:{userId:string;connectionId:string;discovery:boolean;view:View;shopeeStyle:boolean;promotional:boolean}) {
  const showCategories = shopeeStyle && view === "products";
  const showRecommendedSort = showCategories && !promotional;
  const [keyword,setKeyword]=useState(""); const [query,setQuery]=useState(""); const [sort,setSort]=useState("sales");
  const [filters,setFilters]=useState(noFilters);
  const [category, setCategory] = useState<ShopeeCategory>("todos");
  const [onlyDiscounts,setOnlyDiscounts]=useState(false);
  const [favoritesOnly,setFavoritesOnly]=useState(false);
  useEffect(() => { const timer = setTimeout(() => setQuery(keyword.trim()), 450); return () => clearTimeout(timer); }, [keyword]);
  return <div className="space-y-5">
    <div className="flex flex-wrap items-end gap-3"><label className="min-w-48 flex-1 text-sm">Buscar produtos na Shopee<input value={keyword} maxLength={120} onChange={e=>setKeyword(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2" placeholder="Ex.: camisa, vestido, garrafa"/></label><label className="text-sm">Ordenar<select value={sort} onChange={e=>setSort(e.target.value)} className="mt-1 block rounded-lg border border-border bg-surface px-3 py-2">{showRecommendedSort && <option value="recommended">{query && category === "todos" ? "Relevância" : "Recomendados pela Shopee"}</option>}<option value="sales">{showRecommendedSort ? "Mais vendidos entre os carregados" : "Mais vendidos"}</option><option value="price">Menor preço</option><option value="commission">Maior comissão</option>{shopeeStyle && !favoritesOnly && !showRecommendedSort && <option value="content">Priorizar conteúdo complementar</option>}</select></label></div>
    {showCategories && !favoritesOnly && <div role="group" aria-label="Categorias da Shopee" className="-mt-2 flex flex-wrap gap-1.5">
      {categories.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={category === id}
        onClick={() => setCategory(id)} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted aria-pressed:border-[#EE4D2D] aria-pressed:text-foreground">
        <Icon aria-hidden="true" className="size-4" />{label}
      </button>)}
    </div>}
    {shopeeStyle && <button type="button" aria-pressed={favoritesOnly} onClick={()=>setFavoritesOnly(v=>!v)} className="rounded-md border border-[#EE4D2D] px-4 py-2 text-sm text-[#b93620]">{favoritesOnly ? "Ver catálogo" : "♡ Meus produtos"}</button>}
    {shopeeStyle && !favoritesOnly && <fieldset className="flex flex-wrap gap-3 text-sm">
      <legend className="sr-only">Filtrar conteúdo</legend>
      <button type="button" aria-pressed={!Object.values(filters).some(Boolean)} className="rounded-md border border-border px-2 py-1 aria-pressed:bg-accent-soft" onClick={()=>setFilters(noFilters)}>Limpar filtros</button>
      {([["singlePhoto","Somente produtos com uma foto"],["description","Com descrição comercial"],["technical","Com informações técnicas"]] as const).map(([field,label])=>
        <label key={field} className="flex items-center gap-1"><input type="checkbox" checked={filters[field]} onChange={event=>setFilters(previous=>({...previous,[field]:event.target.checked}))}/>{label}</label>)}
    </fieldset>}
    {!shopeeStyle && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyDiscounts} onChange={e=>setOnlyDiscounts(e.target.checked)}/>Somente com desconto informado nas páginas carregadas</label>}
    <ShopeeResults key={JSON.stringify([query,sort,view,favoritesOnly,filters,category,onlyDiscounts])} category={showCategories ? category : undefined} userId={userId} connectionId={connectionId} keyword={query} sort={sort} filters={filters} discovery={discovery} onlyDiscounts={onlyDiscounts || promotional} favoritesOnly={favoritesOnly} view={view} shopeeStyle={shopeeStyle}/>
  </div>;
}
function ShopeeResults({userId,connectionId,keyword,sort,filters,discovery,onlyDiscounts,view,shopeeStyle,favoritesOnly,category}:{category?:ShopeeCategory;userId:string;connectionId:string;keyword:string;sort:string;filters:ContentFilters;discovery:boolean;onlyDiscounts:boolean;view:View;shopeeStyle:boolean;favoritesOnly:boolean}) {
  const [products,setProducts]=useState<MarketplaceProduct[]>([]); const [loading,setLoading]=useState(true);
  const [error,setError]=useState(""); const [page,setPage]=useState(0); const [hasNext,setHasNext]=useState(false); const [updated,setUpdated]=useState<string|null>(null);
  const [catalogPartial,setCatalogPartial]=useState(false);
  const [searchFallback,setSearchFallback]=useState(false);
  const [selected,setSelected]=useState<MarketplaceProduct|null>(null);
  const [revision,setRevision]=useState(0);
  const [opening,setOpening]=useState(false);
  const [openError,setOpenError]=useState("");
  const openingLock=useRef(false);
  const active=useRef(true);
  const lock=useRef(false);
  const state=useRef({
    pages: [] as Array<{ products: MarketplaceProduct[]; fetchedAt?: string; catalogPartial?: boolean; searchFallback?: boolean }>,
    buffered: [] as MarketplaceProduct[],
    seen: new Set<string>(),
    sourcePage: 1,
    continuation: undefined as DiscoveryContinuation | undefined,
    exhausted: false,
    pending: null as Promise<void> | null,
    metadata: {} as { fetchedAt?: string; catalogPartial?: boolean; searchFallback?: boolean },
  });

  async function loadPage(target: number) {
    const cursor = state.current;
    if (cursor.pages[target - 1]) return;
    cursor.pending ??= (async () => {
      let requests = 0;
      while (cursor.buffered.length < shopeePageSize && !cursor.exhausted) {
        if (requests++ >= 24) throw new Error("A consulta ainda não reuniu produtos suficientes. Tente novamente para continuar.");
        const data = await browsePage(userId,connectionId,keyword,sort,cursor.sourcePage,
          !category && Boolean(cursor.metadata.searchFallback),shopeeStyle,filters,category,cursor.continuation);
        if (!active.current) return;
        if (!Array.isArray(data.products) || typeof data.hasNextPage !== "boolean") {
          throw new Error("A Shopee não retornou uma lista válida.");
        }
        appendUniqueCatalogRows(cursor.buffered,cursor.seen,data.products,product=>!onlyDiscounts ||
          (Number(product.discount_percent)>0 && (!product.offer_ends_at ||
            Date.parse(product.offer_ends_at)>Date.parse(data.fetchedAt??""))));
        cursor.metadata = { fetchedAt: data.fetchedAt, catalogPartial: data.catalogPartial,
          searchFallback: cursor.metadata.searchFallback || data.searchFallback };
        cursor.exhausted = !data.hasNextPage;
        cursor.continuation = { nextMatchIds: data.nextMatchIds, catalogAfter: data.catalogAfter, providerExhausted: data.providerExhausted };
        cursor.sourcePage++;
      }
      cursor.pages.push({ ...cursor.metadata, products: takeCatalogWindow(cursor.buffered,shopeePageSize) });
    })().finally(() => { cursor.pending = null; });
    await cursor.pending;
  }

  async function showPage(target: number) {
    if (lock.current) return;
    lock.current=true;setLoading(true);setError("");
    try {
      await loadPage(target);
      if (!active.current) return;
      const cursor=state.current;
      const result=cursor.pages[target-1];
      if (!result) return;
      if (target>1 && !result.products.length && cursor.exhausted) {setHasNext(false);return;}
      setProducts(result.products);setPage(target);setUpdated(result.fetchedAt??null);
      setCatalogPartial(Boolean(result.catalogPartial));setSearchFallback(Boolean(result.searchFallback));
      setHasNext(cursor.pages.length>target || cursor.buffered.length>0 || !cursor.exhausted);
      if (target>1) window.scrollTo({top:0});
      const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      if(view !== "top10" && !network?.saveData && !/2g/.test(network?.effectiveType ?? "") && !cursor.exhausted) {
        const ahead = network?.effectiveType === "4g" && !keyword ? 2 : 1;
        void (async () => {
          for(let next=target+1;next<=target+ahead && active.current && !cursor.exhausted;next++) {
            if (cursor.pages.length < next - 1) break;
            await loadPage(next);
          }
        })().catch(() => {});
      }
    } catch(failure) {
      if(active.current)setError(failure instanceof Error?failure.message:"Não foi possível carregar os produtos.");
    } finally {lock.current=false;if(active.current)setLoading(false);}
  }

  useEffect(() => {
    active.current=true;
    let alive=true;
    if (!favoritesOnly) {
      // Strict Mode can clean up this first subscription before the request starts.
      queueMicrotask(() => {if(alive)void showPage(1);});
      return () => {alive=false;active.current=false;};
    }
    const load=async()=>{
      const client=getSupabase();if(!client)throw new Error("Conexão indisponível.");
      const {data,error}=await client.from("mv_shopee_favorites").select("mv_products(*)").eq("user_id",userId).eq("connection_id",connectionId).order("created_at",{ascending:false}).range(0,999);
      if(error)throw error;
      const rows=(data??[]).map(row=>row.mv_products as unknown as MarketplaceProduct)
        .filter(product=>product&&product.title.toLocaleLowerCase("pt-BR").includes(keyword.toLocaleLowerCase("pt-BR")));
      const content=await marketplaceAction("shopee_card_content",{ids:rows.slice(0,150).map(row=>row.external_id)}).catch(()=>null);
      if(!alive)return;
      const byId=new Map(content?.content?.map(row=>[row.external_id,row]));
      setProducts(rows.map(row=>({...row,content:byId.get(row.external_id)})));
      setCatalogPartial(!content);setPage(1);setHasNext(false);
    };
    void load().catch(failure=>{if(alive)setError(failure instanceof Error?failure.message:"Não foi possível consultar os favoritos.");})
      .finally(()=>{if(alive)setLoading(false);});
    return ()=>{alive=false;active.current=false;};
    // Query changes remount the results and reset their buffers and history.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[revision]);

  async function openProduct(product: MarketplaceProduct) {
    if (openingLock.current) return;
    if (favoritesOnly) { setSelected(product); return; }
    openingLock.current=true;setOpening(true);setOpenError("");
    try {
      const result=await marketplaceAction("open_product",{externalId:product.external_id});
      if (!result.id) throw new Error("Não foi possível preparar o produto.");
      if(active.current)setSelected({...product,id:result.id});
    } catch(failure) {
      if(active.current)setOpenError(failure instanceof Error?failure.message:"Não foi possível abrir a ficha.");
    } finally {openingLock.current=false;if(active.current)setOpening(false);}
  }
  const filtered=[...products];
  if (!favoritesOnly && sort !== "recommended" && sort !== "content") {
    filtered.sort((left, right) => {
      if (sort === "price") return (left.price_min ?? left.price_max ?? Infinity) - (right.price_min ?? right.price_max ?? Infinity);
      if (sort === "commission") return (right.commission_rate ?? -1) - (left.commission_rate ?? -1);
      const a = BigInt(left.sales ?? "0"), b = BigInt(right.sales ?? "0");
      return a === b ? left.external_id.localeCompare(right.external_id) : a > b ? -1 : 1;
    });
  }
  const visible = view === "top10" ? filtered.slice(0,10) : favoritesOnly ? filtered : filtered.slice(0, shopeePageSize);
  return <div className="space-y-5">
    {view==="dashboard"&&<section aria-label="Resumo do catálogo" className="grid gap-3 sm:grid-cols-3">{[["Produtos carregados",products.length],["Com desconto informado",products.filter(p=>Number(p.discount_percent)>0).length],["Páginas consultadas",page]].map(([label,value])=><div key={label} className="rounded-xl border border-border bg-surface p-4"><p className="text-sm text-muted">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}</section>}
    {(view==="trends"||view==="top10")&&<p className="text-sm text-muted">{view==="top10"?"Até dez produtos dos resultados carregados, conforme a ordenação escolhida.":"Explore o volume de vendas informado. Ainda não há medição de crescimento ao longo do tempo."}</p>}
    {!shopeeStyle && <p className="text-xs text-muted">Consulta automática à Shopee: {displayDate(updated)} · {products.length} produtos carregados. Preço, comissão e elegibilidade são confirmados pela plataforma.</p>}
    {shopeeStyle && !category && !favoritesOnly && Object.values(filters).some(Boolean) && <p className="text-xs text-muted">Resultados do catálogo complementar, com ofertas confirmadas na Shopee a cada página.</p>}
    {catalogPartial && <p role="status" className="text-sm text-muted">O catálogo complementar está temporariamente indisponível. As ofertas oficiais podem aparecer com a foto de capa.</p>}
    {searchFallback&&<p role="status" className="rounded-lg border border-border bg-accent-soft p-3 text-sm">Resultados parciais para “{keyword}”.</p>}
    {error&&<div role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">{error} <button type="button" onClick={()=>{if(favoritesOnly){setLoading(true);setError("");setRevision(x=>x+1);}else void showPage(page+1);}} className="underline">Tentar novamente</button></div>}
    {openError&&<p role="alert" className="text-sm text-danger">{openError}</p>}
    {selected&&<ProductDetails key={selected.id} product={selected} discovery={discovery} shopeeStyle={shopeeStyle} onClose={()=>{setSelected(null);if(favoritesOnly)setRevision(v=>v+1);}}/>}
    {visible.length>0&&<>{!shopeeStyle && <p className="text-xs text-muted">{visible.length} produtos exibidos · Shopee</p>}<ul className={shopeeStyle ? "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5" : "grid gap-4 sm:grid-cols-2 xl:grid-cols-3"}>{visible.map(product=><li key={product.id} className={`overflow-hidden rounded-lg border bg-surface ${shopeeStyle ? "border-[#EE4D2D]/40 hover:border-[#EE4D2D]" : "border-border"}`}>
      <div className={shopeeStyle ? "flex aspect-square items-center justify-center bg-white p-1" : "flex h-44 items-center justify-center bg-white p-3"}>{product.image_url?<Image unoptimized loading="lazy" src={product.image_url} alt={product.title} width={240} height={160} className="h-full w-full object-contain"/>:<span className="text-sm text-slate-500">Imagem não fornecida</span>}</div>
      <div className={shopeeStyle ? "p-2" : "p-4"}><h2 className="line-clamp-2 text-sm font-semibold">{product.title}</h2>{shopeeStyle ? <><ShopeeCommercialPrice product={product}/>{product.content && <p className="mt-2 flex flex-wrap gap-x-2 text-xs text-muted">
        {product.content.images > 0 && <span>{product.content.images} {product.content.images === 1 ? "imagem indicada" : "imagens indicadas"}</span>}
        {category === "todos" && !keyword && product.from_catalog && <span>Catálogo complementar</span>}{product.content.description && <span>Descrição</span>}{product.content.technical && <span>Ficha técnica</span>}
      </p>}</> : <ShopeeProductFacts {...shopeeProductSummary(product)} />}{onlyDiscounts && <p className="mt-2 text-xs font-medium text-[#b93620] dark:text-[#ff927b]">{product.discount_percent}% de desconto</p>}<button type="button" disabled={opening} onClick={()=>void openProduct(product)} className={shopeeStyle ? "mt-2 w-full rounded-md border border-[#EE4D2D] px-2 py-2 text-sm text-[#b93620] dark:text-[#ff927b]" : "mt-4 w-full rounded-lg border border-border px-3 py-2 text-sm text-primary"}>Ver produto<span className="sr-only">: {product.title}</span></button></div>
    </li>)}</ul></>}
    {loading&&<p role="status">{page?"Carregando mais produtos da Shopee…":"Atualizando produtos da Shopee…"}</p>}
    {!loading&&!error&&!visible.length&&<p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">{onlyDiscounts?"Nenhum desconto informado nas páginas carregadas. Continue para consultar mais produtos.":searchFallback?"Nenhum produto com esse nome nas páginas carregadas. Continue carregando ou tente outra busca.":category && hasNext?"Nenhum produto com os filtros escolhidos nas páginas carregadas.":"A Shopee não retornou produtos para esta busca. Tente outro nome de produto."}</p>}
    {view !== "top10" && (page > 1 || hasNext) && <nav aria-label="Paginação do catálogo" className="flex items-center justify-between gap-3 pt-2">
      <button type="button" disabled={loading || page <= 1} onClick={() => void showPage(page-1)} className="rounded-lg border border-border px-4 py-2 text-sm text-primary disabled:opacity-50">Anterior</button>
      <span className="text-xs text-muted">Página {page}</span>
      <button type="button" disabled={loading || !hasNext} onClick={() => void showPage(page+1)} className="rounded-lg border border-[#EE4D2D] px-4 py-2 text-sm text-[#b93620] disabled:opacity-50">Próxima</button>
    </nav>}
    {!shopeeStyle&&!hasNext&&page>0&&!loading&&!error&&<p className="text-xs text-muted">Fim dos resultados que a API disponibilizou para esta busca. Pesquise outro produto para explorar outras ofertas.</p>}
  </div>;
}
const noPhotos: ProductListing["photos"] = [];
function ProductDetails({product,onClose,discovery,shopeeStyle}:{product:MarketplaceProduct;onClose:()=>void;discovery:boolean;shopeeStyle:boolean}) {
  const { user } = useAuth();
  const [openedId,setOpenedId]=useState<string>(product.id);
  const [gallery, setGallery] = useState<ProductGallery | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [listing, setListing] = useState<ProductListing | null>(null);
  const [preparingReferences, setPreparingReferences] = useState(false);
  const referenceRequest = useRef<{ controller: AbortController; pending: Promise<ProductGallery> } | null>(null);
  const ownerId = user?.id;
  const [favorite,setFavorite]=useState<boolean|null>(null);
  const [favoriteBusy,setFavoriteBusy]=useState(false);
  const [favoriteError,setFavoriteError]=useState("");
  useEffect(() => {
    if (!ownerId || !shopeeStyle) return;
    let active=true;
    void marketplaceAction("open_product",{externalId: product.external_id}).then(result=>{
      if (active && typeof result.id==="string") setOpenedId(result.id);
    }).catch(()=>{});
    return()=>{active=false;};
  },[ownerId,shopeeStyle,product]);
  useEffect(()=>{const client=getSupabase();if(!ownerId||!shopeeStyle||!client||openedId===product.external_id)return;let active=true;void client.from("mv_shopee_favorites").select("product_id").eq("user_id",ownerId).eq("product_id",openedId).maybeSingle().then(({data,error})=>{if(active){if(error)setFavoriteError("Não foi possível consultar favoritos.");else setFavorite(Boolean(data));}});return()=>{active=false;};},[ownerId,openedId,shopeeStyle,product.external_id]);
  async function toggleFavorite(){const client=getSupabase();if(!client||!ownerId||favorite===null||favoriteBusy||openedId===product.external_id)return;setFavoriteBusy(true);setFavoriteError("");try{const result=favorite?await client.from("mv_shopee_favorites").delete().eq("user_id",ownerId).eq("product_id",openedId):await client.from("mv_shopee_favorites").insert({user_id:ownerId,product_id:openedId,connection_id:product.connection_id});if(result.error)throw result.error;setFavorite(!favorite);}catch{setFavoriteError("Não foi possível atualizar Meus produtos.");}finally{setFavoriteBusy(false);}}
  useEffect(() => {
    if (!ownerId || !shopeeStyle || openedId === product.external_id) return;
    const request = new AbortController();
    void loadShopeeListing(openedId, request.signal).then(result => {
      if (!request.signal.aborted) setListing(result);
    }).catch(() => { if (!request.signal.aborted) setListing({ photos: [], incomplete: true }); });
    return () => request.abort();
  }, [ownerId, openedId, shopeeStyle, attempt, product.external_id]);
  useEffect(() => () => referenceRequest.current?.controller.abort(), []);
  function prepareReferences(): Promise<ProductGallery> {
    if (gallery) return Promise.resolve(gallery);
    if (referenceRequest.current) return referenceRequest.current.pending;
    if (!ownerId) return Promise.resolve({ photos: [] });
    setPreparingReferences(true);
    const controller = new AbortController();
    const pending = loadCampaignGallery(product.id, ownerId, controller.signal).then(result => {
      if (!controller.signal.aborted) setGallery(result);
      return result;
    }).catch(() => ({ photos: [], details: listing?.details, incomplete: true }))
      .finally(() => {
        referenceRequest.current = null;
        if (!controller.signal.aborted) setPreparingReferences(false);
      });
    referenceRequest.current = { controller, pending };
    return pending;
  }
  const details = listing?.details ?? gallery?.details;
  const title = details?.name || product.title;
  const [launchRequest,setLaunchRequest]=useState(0);
  const [busy,setBusy]=useState(false);const [url,setUrl]=useState("");const [error,setError]=useState("");const [notice,setNotice]=useState("");
  async function generate(){if(busy || (shopeeStyle && listing === null))return;if(url){setLaunchRequest(value=>value+1);return;}setBusy(true);setError("");setNotice("");try{const result=await marketplaceAction("generate_link",{productId:openedId});if(!result.url)throw new Error("Nenhum link foi retornado.");setUrl(result.url);setNotice("Link gerado e salvo.");}catch(err){setError(err instanceof Error?err.message:"Não foi possível gerar o link.");if(!shopeeStyle)setLaunchRequest(value=>value+1);}finally{setBusy(false);}}
  async function copy(){try{await navigator.clipboard.writeText(url);setNotice("Link copiado.");}catch{setNotice("Selecione o link e copie manualmente.");}}
  async function share(){if(!navigator.share){await copy();return;}try{await navigator.share({title:product.title,url});}catch(err){if(!(err instanceof Error&&err.name==="AbortError"))setNotice("Não foi possível abrir o compartilhamento. Você pode copiar o link.");}}
  if (shopeeStyle) return <ProductCampaign hideLauncher launchRequest={1} onClose={onClose} managedGallery={listing ? { photos: gallery?.photos ?? [], details } : null} prepareReferences={prepareReferences} product={{id:product.id,title,platform:"Shopee",imageUrl:product.image_url,productUrl:product.product_url,price:product.price_min!=null||product.price_max!=null?shopeeProductSummary(product).price:undefined,owned:true}} productCard={({generateLink,busy,affiliateUrl})=><div className="space-y-4">
    <div className="grid gap-6 rounded-lg border border-[#EE4D2D]/40 bg-surface p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:p-6">
      <div className="space-y-3"><ShopeeListingGallery title={title} cover={product.image_url} photos={listing?.photos ?? noPhotos}/><button type="button" aria-pressed={favorite===true} disabled={favorite===null||favoriteBusy} onClick={()=>void toggleFavorite()} className="flex w-full items-center justify-center gap-2 rounded-md border border-[#EE4D2D] px-4 py-2 text-[#b93620] disabled:opacity-50"><span aria-hidden="true">{favorite?"♥":"♡"}</span>{favorite?"Favoritado":"Favoritar"}</button>{favoriteError&&<p role="alert" className="text-sm text-danger">{favoriteError}</p>}</div>
      <div className="min-w-0 space-y-4">
        <h2 className="text-xl font-semibold">{title}</h2>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {details?.shopName || product.shop_name ? <span>{product.shop_name || details?.shopName}</span> : null}
          {(product.rating ?? details?.rating) != null && <span className="text-[#b93620]">★ {product.rating ?? details?.rating}</span>}
          {product.sales != null && <span>{shopeeProductSummary(product).sales} vendidos</span>}
        </div>
        <ShopeeCommercialPrice product={product} original={details?.originalPrice} promotional={details?.promotionalPrice} large/>
        <div role="status" className="space-y-1 text-sm text-muted">
          {listing === null ? <p>Carregando informações complementares…</p> :
            listing.incomplete ? <p>Algumas informações ou imagens estão temporariamente indisponíveis. <button type="button" className="underline" onClick={()=>{setListing(null);setAttempt(value=>value+1);}}>Tentar novamente</button></p> :
            listing.catalogStatus === "syncing" ? <p>Catálogo complementar em sincronização. A oferta já está disponível.</p> :
            listing.catalogStatus === "unavailable" ? <p>O catálogo complementar está temporariamente indisponível.</p> :
            listing.catalogStatus === "absent" ? <p>Anúncio sem correspondência no catálogo complementar.</p> :
            listing.photos.length <= 1 ? <p>{product.image_url || listing.photos.length ? "Somente uma imagem disponível." : "Imagem indisponível."}</p> :
            <p>{listing.photos.length} imagens do anúncio.</p>}
        </div>
        {preparingReferences && <p role="status" className="text-sm text-muted">Preparando as fotos para divulgação…</p>}
        {!affiliateUrl && <button type="button" disabled={busy} onClick={() => { void prepareReferences(); void generateLink(); }} className="w-full rounded-md bg-[#EE4D2D] px-5 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Gerando link…" : "Gerar link e criar divulgação"}</button>}
        
      </div>
    </div>
    {details && <ShopeeCommercialDetails details={details}/>}
  </div>}/>;
  return <section aria-label={`Ficha de ${product.title}`} className="rounded-xl border border-primary bg-surface p-5">
    <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2><button type="button" onClick={onClose} className="shrink-0 text-sm text-muted underline">Fechar ficha</button></div>
    <div className="mt-4 grid gap-5 md:grid-cols-2">
      <ShopeeListingGallery title={title} cover={product.image_url} photos={listing?.photos ?? noPhotos} />
      <div>
        <ShopeeProductFacts emphasized={shopeeStyle} {...shopeeProductSummary(product)} />
        {shopeeStyle && listing === null && <p role="status" className="mt-3 text-xs text-muted">Buscando fotos e detalhes do anúncio…</p>}
        {(details?.description || details?.specifications?.length || details?.variations?.length) && <details className="mt-3 rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Descrição e especificações</summary>
          {details.description && <p className="mt-2">{details.description}</p>}
          {(details.specifications?.length || details.variations?.length) ? <ul className="mt-2 list-disc space-y-1 pl-4">
            {[...(details.specifications ?? []), ...(details.variations ?? [])].map((value, index) => <li key={index}>{value}</li>)}
          </ul> : null}
        </details>}
      </div>
    </div>
    <div className="mt-4 border-t border-border pt-2">
      {!discovery&&<button type="button" disabled={busy} onClick={generate} className={`mt-4 rounded-lg px-4 py-2 text-sm disabled:opacity-50 ${shopeeStyle ? "bg-[#b93620] text-white" : "bg-primary text-background"}`}>{busy?"Gerando link…":url?"Criar divulgação":"Gerar link e criar divulgação"}</button>}
      {url&&<div className="mt-4 space-y-3"><label className="block text-sm">Seu link de afiliado<input readOnly value={url} onFocus={e=>e.target.select()} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"/></label><div className="flex flex-wrap gap-3"><button type="button" onClick={copy} className="rounded-lg border border-border px-3 py-2 text-sm">Copiar link</button><button type="button" onClick={share} className="rounded-lg border border-border px-3 py-2 text-sm">Compartilhar link</button><Link href="/afiliados" className="px-2 py-2 text-sm text-primary underline">Meus links</Link></div><p className="text-xs text-muted">Compartilhar usa as opções do seu dispositivo. Não publica automaticamente em vitrines ou redes sociais.</p></div>}
      {error&&<p role="alert" className="mt-3 text-sm text-danger">{error}</p>}{notice&&<p role="status" className="mt-3 text-sm text-primary">{notice}</p>}
    </div>
    <ProductCampaign managedGallery={shopeeStyle ? gallery : undefined} hideLauncher={!discovery} launchRequest={launchRequest} product={{id:product.id,title,platform:"Shopee",imageUrl:product.image_url,productUrl:product.product_url,price:product.price_min!=null||product.price_max!=null?shopeeProductSummary(product).price:undefined,owned:true}} initialAffiliateUrl={url}/>
  </section>;
}

function ShopeeCommercialDetails({ details }: { details: NonNullable<ProductGallery["details"]> }) {
  const categories = details.categories?.flatMap(category => category.name ? [category.name] : []);
  return <div className="space-y-2">
    {details.description && <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer font-medium">Descrição do vendedor</summary>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm">{details.description}</p>
      {details.conflictingVoltage && <p className="mt-3 text-sm text-muted">A descrição cita uma voltagem diferente das opções anunciadas.</p>}
    </details>}
    {!!details.specifications?.length && <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer font-medium">Características técnicas</summary>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{details.specifications.map((value, index) => <li key={index}>{value}</li>)}</ul>
    </details>}
    {!!details.variations?.length && <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer font-medium">Variações</summary>
      <ul className="mt-3 flex flex-wrap gap-2 text-sm">{details.variations.map((value, index) => <li key={index} className="rounded-md border border-border px-3 py-1">{value}</li>)}</ul>
    </details>}
    {(Boolean(categories?.length) || details.condition || details.shopRating != null || details.likes != null) && <details className="rounded-lg border border-border p-4">
      <summary className="cursor-pointer font-medium">Mais informações</summary>
      <dl className="mt-3 grid gap-2 text-sm">
        {!!categories?.length && <div><dt className="font-medium">Categoria</dt><dd>{categories.join(" / ")}</dd></div>}
        {details.condition && <div><dt className="font-medium">Condição</dt><dd>{details.condition}</dd></div>}
        {details.shopRating != null && <div><dt className="font-medium">Avaliação da loja</dt><dd>{details.shopRating}</dd></div>}
        {details.likes != null && <div><dt className="font-medium">Favoritos na Shopee</dt><dd>{details.likes}</dd></div>}
      </dl>
    </details>}
  </div>;
}
