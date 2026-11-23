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
  const [viewerExpanded, setViewerExpanded] = useState(false);
  const [message, setMessage] = useState("");
  const [robotPrompt, setRobotPrompt] = useState("");
  const [robotImages, setRobotImages] = useState<File[]>([]);
  const [robotConsent, setRobotConsent] = useState(false);
  const [robotLog, setRobotLog] = useState<string[]>([]);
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
      if (action === "disconnect") { setViewUrl(""); setViewerExpanded(false); }
      if (action === "start" && data.viewUrl) {
        const url = new URL(data.viewUrl);
        if (url.protocol !== "https:" || !/^([a-z0-9-]+\.)+(modal\.run|modal\.host)$/.test(url.hostname) || url.pathname !== "/view" || !url.hash) throw new Error("URL do navegador inválida.");
        setViewUrl(url.toString());
      }
      setMessage(action === "disconnect" ? "Sessão encerrada." : data.active ? "Navegador ativo." : "Navegador desligado.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro desconhecido."); }
    finally { setBusy(false); }
  }
  async function saveHistoryLogin(silent = false) {
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Autenticação indisponível.");
      const { data, error } = await supabase.functions.invoke<{ active?: boolean; loginSaved?: boolean; cookieCount?: number; error?: string }>("hist-flow-browser", { body: { action: "save" } });
      if (error || !data?.loginSaved) throw new Error(data?.error || "Não foi possível salvar a sessão Google.");
      setActive(Boolean(data.active));
      if (!data.active) { setViewUrl(""); setViewerExpanded(false); }
      if (!silent) setMessage("Perfil do Chrome salvo no volume privado. Reabra o navegador de Histórias para confirmar o login.");
    } catch (e) {
      if (!silent) setMessage(e instanceof Error ? e.message : "Falha ao salvar login.");
    }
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
  async function runHistoryRobot() {
    if (busy) return;
    if (!active) { setMessage("Abra primeiro o navegador de Histórias."); return; }
    if (!robotPrompt.trim() || robotPrompt.length > 4000) { setMessage("Informe um prompt de até 4.000 caracteres."); return; }
    if (!robotConsent) { setMessage("Confirme que autoriza o teste e eventual consumo de créditos."); return; }
    if (robotImages.length > 3 || robotImages.some(file => !["image/png", "image/jpeg", "image/webp"].includes(file.type)) || robotImages.reduce((sum, file) => sum + file.size, 0) > 2500000) {
      setMessage("Use até três imagens PNG, JPEG ou WebP, somando no máximo 2,5 MB."); return;
    }
    setRobotLog(["Teste iniciado", "Preparando " + robotImages.length + " imagem(ns)", "Enviando comando ao navegador…"]);
    setBusy(true); setMessage("Enviando prompt e imagens ao robô de Histórias…");
    try {
      const images = await Promise.all(robotImages.map(async file => {
        const encoded = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
          reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
          reader.readAsDataURL(file);
        });
        return { mime: file.type, data: encoded };
      }));
      const supabase = getSupabase();
      if (!supabase) throw new Error("Autenticação indisponível.");
      const { data, error } = await supabase.functions.invoke<{ error?: string; stage?: string; generated?: boolean; detail?: string; events?: Array<{code:string;reason?:string;images?:number;verified?:boolean;status?:string;expected?:number;selectedExpected?:number;attachmentMatches?:number;visibleImages?:number;referencesIncluded?:boolean;referencesVerified?:boolean;composerFound?:boolean}> }>("hist-flow-browser", {
        body: { action: "run-test", prompt: robotPrompt.trim(), images, imageRightsConfirmed: true, generateConfirmed: true }
      });
      let result = data;
      if (error && "context" in error && error.context instanceof Response) {
        try { result = await error.context.clone().json() as typeof data; } catch { /* Preserve error. */ }
      }
      if (error || !result || result.error) {
        const response = result as (typeof data & { executorStatus?: number; executorDetail?: string }) | null;
        const suffix = response?.executorStatus ? ` (Modal HTTP ${response.executorStatus}${response.executorDetail ? `, ${response.executorDetail}` : ""})` : "";
        throw new Error((response?.executorDetail || result?.detail || result?.error || "O teste não retornou resposta.") + suffix);
      }
      setRobotLog(current => [...current, ...(result.events || []).map(e => e.code + (e.reason ? " — " + e.reason : "") + (typeof e.images === "number" ? " (" + e.images + " imagens)" : "") + (typeof e.verified === "boolean" ? (e.verified ? " — confirmado" : " — não confirmado") : "") + (e.status ? " [" + e.status + "]" : "") + (typeof e.expected === "number" ? " esperadas=" + e.expected : "") + (typeof e.selectedExpected === "number" ? " selecionadas=" + e.selectedExpected : "") + (typeof e.attachmentMatches === "number" ? " anexos_detectados=" + e.attachmentMatches : "") + (typeof e.visibleImages === "number" ? " miniaturas_visíveis=" + e.visibleImages : "") + (typeof e.referencesIncluded === "boolean" ? " incluídas=" + e.referencesIncluded : "") + (typeof e.referencesVerified === "boolean" ? " verificadas=" + e.referencesVerified : "") + (typeof e.composerFound === "boolean" ? " editor_detectado=" + e.composerFound : "")), result.generated ? "Geração acionada" : "Teste interrompido: " + (result.detail || result.stage || "sem diagnóstico")]);
      setMessage(result.generated ? "Robô acionou a geração. Confira o resultado no Chrome de Histórias." : "Teste interrompido na etapa: " + (result.stage || "não informada") + (result.detail ? ". Motivo: " + result.detail : "") + ". Confira o Chrome.");
    } catch (e) { const reason = e instanceof Error ? e.message : "Falha no teste."; setRobotLog(current => [...current, "Falha de comunicação: " + reason]); setMessage(reason); }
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
          <button type="button" disabled={busy || !active} onClick={() => void saveHistoryLogin()} className="rounded-lg border border-border px-3 py-2 text-sm">Encerrar e salvar login</button>
          <button type="button" disabled={busy} onClick={() => void historyBrowser("disconnect")} className="rounded-lg border border-border px-3 py-2 text-sm">Encerrar</button>
        </div>
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-sm font-semibold">Testes do robô de Histórias</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void testHistoryRobot("health")} className="rounded-lg border border-border px-3 py-2 text-sm">Testar conexão do robô</button>
            <button type="button" disabled={busy || !active} onClick={() => void testHistoryRobot("verify")} className="rounded-lg border border-border px-3 py-2 text-sm">Inspecionar página do Flow</button>
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <label htmlFor="hist-robot-prompt" className="block text-sm font-medium">Prompt do vídeo</label>
            <textarea id="hist-robot-prompt" value={robotPrompt} onChange={e => setRobotPrompt(e.target.value)} maxLength={4000} rows={4} placeholder="Digite o prompt da cena para o Google Flow…" className="w-full rounded-lg border border-border bg-background p-2 text-sm" />
            <label htmlFor="hist-robot-images" className="block text-sm font-medium">Imagens de referência (até 3)</label>
            <input id="hist-robot-images" type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={e => setRobotImages(Array.from(e.target.files || []))} className="block w-full text-sm" />
            <p className="text-xs text-muted">{robotImages.length} imagem(ns) selecionada(s). Limite total: 2,5 MB.</p>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={robotConsent} onChange={e => setRobotConsent(e.target.checked)} /> Autorizo o envio das imagens e a geração de teste, que poderá consumir créditos do Google Flow.</label>
            <button type="button" disabled={busy || !active || !robotPrompt.trim() || !robotConsent} onClick={() => void runHistoryRobot()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-background disabled:opacity-50">Iniciar teste do robô</button>
          </div>
          <p className="text-xs text-muted">Os botões de conexão e inspeção acima são somente de leitura. O teste com prompt e imagens executa ações no Flow.</p>
        </div>
        {robotLog.length > 0 && <details open className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Relatório de execução do robô ({robotLog.length} eventos)</summary>
          <ol className="mt-2 max-h-60 list-decimal space-y-1 overflow-auto pl-5 font-mono text-xs" aria-live="polite">
            {robotLog.map((event, index) => <li key={index}>{event}</li>)}
          </ol>
          <button type="button" className="mt-2 rounded border border-border px-2 py-1 text-xs" onClick={() => void navigator.clipboard.writeText(robotLog.join("\n"))}>Copiar relatório</button>
        </details>}
        {message && <p role="status" className="text-sm">{message}</p>}
        {viewUrl && <div className={viewerExpanded ? "fixed inset-0 z-[100] flex flex-col gap-2 bg-background p-3" : "space-y-2"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">Tela do Chrome: 1280 × 800 · visualização sem alterar o zoom ou os cliques do robô.</p>
            <button type="button" aria-expanded={viewerExpanded} onClick={() => setViewerExpanded(!viewerExpanded)}
              className="rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium">
              {viewerExpanded ? "Voltar à página" : "Ampliar navegador"}
            </button>
          </div>
          <iframe title="Navegador Google Flow de Histórias" src={viewUrl} referrerPolicy="no-referrer"
            className={viewerExpanded ? "min-h-0 w-full flex-1 rounded-lg border border-border" : "h-[min(75vh,800px)] min-h-[540px] w-full rounded-lg border border-border"} />
          <p className="text-xs text-muted">A ampliação altera somente a janela de visualização. Mantenha o zoom do Chrome em 100%.</p>
        </div>}
        <p className="text-xs text-muted">A sessão temporária expira automaticamente. Não informe senhas ao Meu Vendedor.</p>
      </article>}
    </div>
  </section>;
}
