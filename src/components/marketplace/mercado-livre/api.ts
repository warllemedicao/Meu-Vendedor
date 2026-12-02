import { getSupabase } from "@/lib/supabase/client";

export type ConnectionAction = "initialize" | "open" | "access" | "close" | "confirm" | "reset" | "disconnect" | "recover";

export type ConnectionState = {
  ok: boolean;
  connection: { id: string; status: string } | null;
  browser_enabled: boolean;
  browser_running: boolean | null;
  browser_available: boolean;
  browser_url?: string;
  expires_at?: number;
  grant_server_now?: number;
  grant_elapsed_ms?: number;
};

export async function connectionRequest(userId: string, action?: ConnectionAction, mode: "login" | "central" = "login"): Promise<ConnectionState> {
  const client = getSupabase();
  const session = await client?.auth.getSession();
  if (session?.error || session?.data.session?.user.id !== userId) {
    throw new Error("Entre novamente no Meu Vendedor para acessar sua conexão.");
  }
  const requestStart = performance.now();
  const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/vitrine-connections`, {
    method: action ? "POST" : "GET",
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      Authorization: `Bearer ${session.data.session.access_token}`,
      ...(action ? { "Content-Type": "application/json" } : {}),
    },
    body: action ? JSON.stringify(action === "open" ? { action, mode } : { action }) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(145_000),
  }).catch(() => {
    throw new Error("A conexão com o serviço Mercado Livre está indisponível.");
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    throw new Error(typeof data?.error === "string" ? data.error : "Não foi possível consultar a conexão Mercado Livre.");
  }
  return { ...data, grant_elapsed_ms: performance.now() - requestStart };
}
