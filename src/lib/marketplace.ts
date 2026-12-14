"use client";
import { getSupabase } from "@/lib/supabase/client";
import type { MarketplaceConnectionStatus, MarketplaceProduct, ShopeeOffer, ShopeePerformanceReport, ShopeeCardContent } from "@/types/marketplace";
type MarketplaceAction = "connect" | "sync" | "disconnect" | "generate_link" | "open_product" | "browse_products" | "shopee_card_content" | "status";
type MarketplaceResult = { connectionId?: string; productsCount?: number; id?: string; url?: string; message?: string; products?: MarketplaceProduct[]; page?: number; hasNextPage?: boolean; nextMatchIds?: number[]; catalogAfter?: string | null; providerExhausted?: boolean; searchFallback?: boolean; catalogPartial?: boolean; content?: ShopeeCardContent[]; fetchedAt?: string } & Partial<MarketplaceConnectionStatus>;

export function marketplaceAction(action: "shopee_offers", payload: Record<string, unknown>): Promise<{ offers: ShopeeOffer[]; hasNextPage: boolean }>;
export function marketplaceAction(action: "shopee_performance", payload: Record<string, unknown>): Promise<ShopeePerformanceReport>;
export function marketplaceAction(action: MarketplaceAction, payload?: Record<string, unknown>): Promise<MarketplaceResult>;
export async function marketplaceAction(action: MarketplaceAction | "shopee_offers" | "shopee_performance", payload: Record<string, unknown> = {}) {
  const client=getSupabase();if(!client)throw new Error("A conexão com o banco não está configurada.");
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw new Error("Entre na sua conta para continuar.");
  const {data,error}=await client.functions.invoke("marketplace",{body:{...payload,action,platform:"shopee"}});
  if(error) {
    let message="Não foi possível concluir a operação. Verifique sua conexão e tente novamente.";
    if(error.context instanceof Response) {
      try {
        const result=await error.context.json();
        if(typeof result?.error?.message==="string")message=result.error.message;
      }catch{ /* Respostas não JSON nunca são apresentadas ao usuário. */ }
    }
    throw new Error(message);
  }
  if(data?.error)throw new Error(typeof data.error.message==="string"?data.error.message:"Operação não concluída.");
  return data;
}
export function displayDate(value:string|null):string {
  return value?new Date(value).toLocaleString("pt-BR"):"Ainda não realizada";
}
