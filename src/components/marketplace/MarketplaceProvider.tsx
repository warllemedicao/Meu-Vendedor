"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { marketplaceAction } from "@/lib/marketplace";
import { getSupabase } from "@/lib/supabase/client";
import type { MarketplaceConnection } from "@/types/marketplace";
interface State {connections:MarketplaceConnection[];loading:boolean;error:string;refresh:()=>void;}
const Context=createContext<State>({connections:[],loading:false,error:"",refresh:()=>{}});
export function MarketplaceProvider({children}:{children:ReactNode}) {
  const {user,loading}=useAuth();
  if(!user)return <Context.Provider value={{connections:[],loading,error:"",refresh:()=>{}}}>{children}</Context.Provider>;
  return <UserConnections key={user.id} userId={user.id} review={user.app_metadata?.purpose === "shopee_product_review"}>{children}</UserConnections>;
}
function UserConnections({children,userId,review}:{children:ReactNode;userId:string;review:boolean}) {
  const [connections,setConnections]=useState<MarketplaceConnection[]>([]);
  const [loading,setLoading]=useState(true);const [error,setError]=useState("");const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let active=true;const client=getSupabase();if(!client)return;
    const load = async () => {
      try {
        const {data,error} = await client.from("mv_connections").select("id,platform_id,status,last_sync_at,last_error_code,sync_scope").eq("user_id",userId);
        if (error) throw error;
        let connections = data ?? [];
        if (review) {
          const status = await marketplaceAction("status");
          if (status.connected && status.connectionId) {
            connections = connections.map(connection => connection.id === status.connectionId && connection.platform_id === "shopee"
              ? { ...connection, status: "connected" as const }
              : connection);
          }
        }
        if(active){setConnections(connections);setError("");}
      } catch {
        if(active)setError("Não foi possível verificar as conexões.");
      } finally {
        if(active)setLoading(false);
      }
    };
    load();const timer=setInterval(load,60000);return()=>{active=false;clearInterval(timer);};
  },[userId,revision,review]);
  return <Context.Provider value={{connections,loading,error,refresh:()=>{setLoading(true);setRevision(x=>x+1);}}}>{children}</Context.Provider>;
}
export function useMarketplace(){return useContext(Context);}
