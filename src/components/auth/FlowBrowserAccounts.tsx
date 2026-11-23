"use client";

import { useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { PrivateBrowserConnection } from "./PrivateBrowserConnection";
import { Clapperboard, Film } from "lucide-react";

type FlowModule = "products" | "stories";

/** Product and story sessions must never share an executor or browser profile. */
export function FlowBrowserAccounts() {
  const [module, setModule] = useState<FlowModule>("products");
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [viewUrl, setViewUrl] = useState("");
  const [message, setMessage] = useState("");
  async function historyBrowser(action: "start" | "status" | "disconnect") {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Autenticação indisponível.");
      const { data, error } = await supabase.functions.invoke<{ active?: boolean; viewUrl?: string; error?: string; executorStatus?: number; executorDetail?: string }>("hist-flow-browser", { body: { action } });
      if (error || !data || data.error) {
        let code = data?.error;
        let executorStatus = data?.executorStatus;
        let executorDetail = data?.executorDetail;
        if (error && "context" in error && error.context instanceof Response) {
          try {
            const payload = await error.context.clone().json() as { error?: string; executorStatus?: number; executorDetail?: string };
            code = code || payload.error;
            executorStatus = executorStatus ?? payload.executorStatus;
            executorDetail = executorDetail || payload.executorDetail;
          } catch { /* Keep the original error. */ }
        }
        const reasons: Record<string, string> = {
          hist_flow_not_configured: "Configuração do executor Modal de Histórias ausente ou inválida no Supabase.",
          origin_denied: "Origem do Meu Vendedor não autorizada pela função de Histórias.",
          unauthorized: "Sua sessão expirou. Entre novamente no Meu Vendedor.",
          hist_flow_executor_unavailable: "O Supabase não conseguiu se comunicar com o executor Modal de Histórias.",
          invalid_executor_response: "O executor Modal retornou uma resposta inesperada.",
          invalid_view_url: "O endereço de visualização retornado pelo Modal é inválido.",
          hist_flow_unavailable: "A função de Histórias não conseguiu concluir a solicitação."
        };
        throw new Error(code ? `${reasons[code] || `Falha no navegador de Histórias: ${code}`}${code === "hist_flow_executor_unavailable" && executorStatus ? ` (Modal HTTP ${executorStatus}${executorDetail ? `, ${executorDetail}` : ""}).` : ""}` : `Falha na conexão com o navegador de Histórias (${error?.name || "sem resposta"}).`);
      }
      setActive(Boolean(data.active));
      if (action === "disconnect") setViewUrl("");
      if (action === "start" && data.viewUrl) {
        const url = new URL(data.viewUrl);
        if (url.protocol !== "https:" || !/^([a-z0-9-]+\.)+(modal\.run|modal\.host)$/.test(url.hostname) || url.pathname !== "/view" || !url.hash) throw new Error("URL do navegador inválida.");
        setViewUrl(url.toString());
      }
      setMessage(action === "disconnect" ? "Sessão encerrada." : data.active ? "Navegador ativo." : "Navegador desligado.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro desconhecido."); }
    finally { setBusy(false); }
  }
  async function testHistoryRobot(action: "health" | "verify") {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Autenticação indisponível.");
      const { data, error } = await supabase.functions.invoke<{ ready?: boolean; generationReady?: boolean; active?: boolean; observed?: { editor?: boolean; loginRequired?: boolean; credits?: number | null }; error?: string }>("hist-flow-browser", { body: { action } });
      if (error || !data || data.error) {
        let code = data?.error;
        if (error && "context" in error && error.context instanceof Response) {
          try { code ||= (await error.context.clone().json() as { error?: string }).error; } catch { /* Keep the original error. */ }
        }
        throw new Error(code ? "Teste não concluído: " + code : "Não foi possível consultar o robô.");
      }
      if (action === "health") {
        setMessage(data.ready ? "Executor de Histórias respondeu. Geração automática: " + (data.generationReady ? "disponível." : "ainda não habilitada.") : "Executor não está pronto.");
      } else if (!data.active) {
        setMessage("Nenhum navegador de Histórias ativo. Inicie a sessão antes de inspecionar.");
      } else if (!data.observed) {
        setMessage("O navegador respondeu, mas não retornou informações da página.");
      } else {
        setMessage("Inspeção concluída. Editor: " + (data.observed.editor ? "identificado" : "não identificado") + ". Login solicitado: " + (data.observed.loginRequired ? "sim" : "não identificado") + ". Créditos: " + (data.observed.credits ?? "não identificados") + ". Nenhuma geração foi iniciada.");
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro desconhecido."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 sm:col-span-2" aria-label="Contas Google Flow">
    <div role="tablist" aria-label="Navegadores Google Flow" className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface p-2">
      <button type="button" role="tab" id="flow-products-tab" aria-controls="flow-products-panel"
        aria-selected={module === "products"} onClick={() => setModule("products")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "products" ? "bg-primary text-background" : "text-muted"}`}>
        <Clapperboard className="h-4 w-4" /> Flow de Produtos
      </button>
      <button type="button" role="tab" id="flow-stories-tab" aria-controls="flow-stories-panel"
        aria-selected={module === "stories"} onClick={() => setModule("stories")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "stories" ? "bg-primary text-background" : "text-muted"}`}>
        <Film className="h-4 w-4" /> Flow de Histórias
      </button>
    </div>
    <div role="tabpanel" id="flow-products-panel" aria-labelledby="flow-products-tab" hidden={module !== "products"}>
      {module === "products" && <PrivateBrowserConnection />}
    </div>
    <div role="tabpanel" id="flow-stories-panel" aria-labelledby="flow-stories-tab" hidden={module !== "stories"}>
      {module === "stories" && <article className="space-y-3 rounded-xl border border-border bg-surface p-4">
        <h3 className="font-semibold">Google Flow de Histórias · navegador independente</h3>
        <p className="text-sm text-muted">Faça login diretamente no Google Flow. A conta e o navegador de Produtos permanecem separados.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void historyBrowser("status")} className="rounded-lg border border-border px-3 py-2 text-sm">Consultar</button>
          <button type="button" disabled={busy} onClick={() => void historyBrowser("start")} className="rounded-lg border border-border px-3 py-2 text-sm">Iniciar e abrir tela</button>
          <button type="button" disabled={busy || !active} onClick={() => { if (viewUrl) window.open(viewUrl, "_blank", "noopener,noreferrer"); else setMessage("Inicie novamente para obter a visualização."); }} className="rounded-lg border border-border px-3 py-2 text-sm">Abrir tela</button>
          <button type="button" disabled={busy} onClick={() => void historyBrowser("disconnect")} className="rounded-lg border border-border px-3 py-2 text-sm">Encerrar</button>
        </div>
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-sm font-semibold">Testes do robô de Histórias</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void testHistoryRobot("health")} className="rounded-lg border border-border px-3 py-2 text-sm">Testar conexão do robô</button>
            <button type="button" disabled={busy || !active} onClick={() => void testHistoryRobot("verify")} className="rounded-lg border border-border px-3 py-2 text-sm">Inspecionar página do Flow</button>
          </div>
          <p className="text-xs text-muted">Testes somente de leitura. Não enviam imagens, não clicam em Gerar e não consomem créditos.</p>
        </div>
        {message && <p role="status" className="text-sm">{message}</p>}
        {viewUrl && <div className="space-y-2">
          <iframe title="Navegador Google Flow de Histórias" src={viewUrl} referrerPolicy="no-referrer" className="h-[480px] w-full rounded-lg border border-border" />
          <a href={viewUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="text-sm underline">Abrir em tela cheia</a>
        </div>}
        <p className="text-xs text-muted">A sessão temporária expira automaticamente. Não informe senhas ao Meu Vendedor.</p>
      </article>}
    </div>
  </section>;
}
