"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { PrivateBrowserConnection } from "./PrivateBrowserConnection";
import { Clapperboard, Film } from "lucide-react";

type FlowModule = "products" | "stories";

/** Event labels express observations, not proof that a click actually landed. */
const flowEventLabels: Record<string, string> = {
  stage_started: "Iniciou a preparação da cena",
  click_new_project: "Localizou Novo projeto e marcou tentativa de clique (ainda não confirma abertura)",
  click_prompt: "Localizou o campo de prompt e marcou tentativa de clique",
  stage_prompt_filled: "Preencheu o prompt",
  click_add_elements: "Tentou abrir Adicionar elementos",
  click_upload: "Tentou enviar as imagens",
  click_rights: "Tentou confirmar os direitos das imagens",
  click_reference: "Tentou selecionar uma imagem de referência",
  click_include: "Tentou incluir referências no comando",
  click_settings: "Tentou configurar a geração",
  click_generate: "Tentou iniciar a geração",
  reference_wait_started: "Aguardando referências",
  reference_click_confirmed: "Seleção de referência confirmada pelo robô",
  reference_selection_finished: "Seleção de referências encerrada",
  include_button_ready: "Botão Incluir no comando disponível",
  stage_failed: "A preparação encontrou uma falha",
  stage_completed: "Preparação concluída",
};
const flowPhaseLabels: Record<string, string> = {
  new_project_locator: "Localização do botão Novo projeto",
  project_navigation: "Abertura e confirmação do projeto",
  flow_tab: "Identificação da aba Google Flow",
  prompt_locator: "Localização do campo de prompt",
  prompt: "Preenchimento do prompt",
  references_or_settings: "Referências ou configurações",
  settings: "Configurações de geração",
  generation: "Geração",
  project_discovery: "Identificação do projeto",
};
const flowFailureLabels: Record<string, string> = {
  new_project_button_not_found: "O robô não encontrou um botão Novo projeto válido. Investigar seletor e estado da página.",
  flow_project_not_active: "O robô não confirmou a abertura do editor após a tentativa de Novo projeto. Investigar navegação e carregamento; isso não prova um clique errado.",
  flow_page_not_active: "Nenhuma aba Google Flow foi identificada.",
  prompt_field_not_unique: "O editor abriu, mas o campo de prompt não foi identificado de maneira única.",
  flow_interaction_failed: "Ocorreu uma falha não classificada na interação. Confira a última ação registrada.",
  hist_flow_native_operation_failed: "O controlador devolveu um erro não reconhecido. É necessário consultar os logs do Modal.",
  browser_not_running: "O Chrome não estava em execução.",
};


/** Product and story sessions must never share an executor or browser profile. */
export function FlowBrowserAccounts() {
  const [module, setModule] = useState<FlowModule | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [viewUrl, setViewUrl] = useState("");
  const [message, setMessage] = useState("");
  const [robotPrompt, setRobotPrompt] = useState("");
  const [robotImages, setRobotImages] = useState<File[]>([]);
  const [robotConsent, setRobotConsent] = useState(false);
  const [robotLog, setRobotLog] = useState<string[]>([]);
  const [receivedMp4Url, setReceivedMp4Url] = useState("");
  const [receivedMp4Bytes, setReceivedMp4Bytes] = useState(0);
  const [autoRunId, setAutoRunId] = useState("");
  const [autoStatus, setAutoStatus] = useState("");
  const [receivedMp4Blob, setReceivedMp4Blob] = useState<Blob | null>(null);
  const [storyProjects, setStoryProjects] = useState<Array<{ id: string; title: string }>>([]);
  const [selectedStoryProject, setSelectedStoryProject] = useState("");
  const [selectedStoryScene, setSelectedStoryScene] = useState(1);

  useEffect(() => {
    return () => { if (receivedMp4Url) URL.revokeObjectURL(receivedMp4Url); };
  }, [receivedMp4Url]);

  const receiveLastHistoryMp4 = useCallback(async () => {
    const client = getSupabase();
    if (!client) throw new Error("Autenticação indisponível.");
    const { data, error } = await client.functions.invoke<Blob>("hist-flow-browser", {
      body: { action: "video-file" },
    });
    if (error || !(data instanceof Blob) || data.size < 16 ||
        data.size > 100_000_000 || data.type.split(";")[0] !== "application/octet-stream") {
      throw new Error("O MP4 foi baixado no Chrome, mas não foi transferido ao Meu Vendedor.");
    }
    const video = new Blob([data], { type: "video/mp4" });
    setReceivedMp4Blob(video);
    setReceivedMp4Url(URL.createObjectURL(video));
    setReceivedMp4Bytes(data.size);
    setRobotLog(current => [...current, "MP4 transferido ao Meu Vendedor: " + data.size + " bytes."]);
  }, []);

  async function retryReceiveHistoryMp4() {
    if (busy) return;
    setBusy(true);
    try {
      await receiveLastHistoryMp4();
      setMessage("Vídeo recebido! Você pode assistir e baixar o MP4 abaixo.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao receber MP4.");
    } finally {
      setBusy(false);
    }
  }

  async function loadStoryProjects() {
    const client = getSupabase();
    if (!client) { setMessage("Autenticação indisponível."); return; }
    setBusy(true);
    try {
      const { data: { user }, error: userError } = await client.auth.getUser();
      if (userError || !user) throw new Error("Entre na sua conta para consultar os projetos.");
      const { data, error } = await client.from("mv_story_projects")
        .select("id,title").eq("user_id", user.id).limit(100);
      if (error) throw new Error("Não foi possível carregar os projetos de Histórias.");
      setStoryProjects((data || []) as Array<{ id: string; title: string }>);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Erro ao consultar projetos.");
    } finally {
      setBusy(false);
    }
  }

  async function saveReceivedToStoryScene() {
    if (busy || !receivedMp4Blob) return;
    const projectId = selectedStoryProject;
    const scene = selectedStoryScene;
    if (!storyProjects.some(project => project.id === projectId) ||
        !Number.isInteger(scene) || scene < 1 || scene > 12) {
      setMessage("Escolha um projeto e uma cena válida antes de salvar.");
      return;
    }
    const client = getSupabase();
    if (!client) { setMessage("Autenticação indisponível."); return; }
    setBusy(true);
    let newStoragePath = "";
    try {
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) throw new Error("Sessão expirada. Entre novamente.");
      const { data: foundProject, error: projectError } = await client.from("mv_story_projects")
        .select("id").eq("id", projectId).eq("user_id", user.id).maybeSingle();
      if (projectError || !foundProject) throw new Error("Projeto não encontrado na sua conta.");
      const { data: existing, error: existingError } = await client.from("mv_story_clips")
        .select("id").eq("project_id", projectId).eq("user_id", user.id)
        .eq("scene_number", scene).maybeSingle();
      if (existingError) throw new Error("Não foi possível verificar o vídeo da cena.");
      if (existing) throw new Error("Esta cena já tem um vídeo. Exclua-o em Histórias antes de enviar outro.");
      newStoragePath = user.id + "/" + projectId + "/scene-" + scene + "/" + crypto.randomUUID() + ".mp4";
      const { error: uploadError } = await client.storage.from("mv-story-clips")
        .upload(newStoragePath, receivedMp4Blob, {
          contentType: "video/mp4", upsert: false, cacheControl: "3600",
        });
      if (uploadError) throw new Error("Falha ao salvar MP4 no armazenamento privado.");
      const { error: insertError } = await client.from("mv_story_clips").insert({
        user_id: user.id, project_id: projectId, scene_number: scene,
        storage_path: newStoragePath, approved: false,
      });
      if (insertError) {
        await client.storage.from("mv-story-clips").remove([newStoragePath]);
        throw new Error("Vídeo enviado, mas não foi possível vinculá-lo à cena.");
      }
      setRobotLog(current => [...current, "MP4 salvo no projeto selecionado, cena " + scene + "."]);
      setMessage("MP4 salvo na cena " + scene + ". Abra o projeto em Histórias para assistir e revisar.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Falha ao salvar vídeo na cena.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!autoRunId) return;
    let closed = false;
    let inFlight = false;
    let lastAttempt = 0;
    const poll = async () => {
      if (closed || inFlight) return;
      inFlight = true;
      try {
        const client = getSupabase();
        if (!client) throw new Error("Autenticação indisponível.");
        type AutoStatus = { runId?: string; status?: string; reason?: string;
          attempt?: number; elapsedSeconds?: number; bytes?: number; error?: string };
        const { data, error } = await client.functions.invoke<AutoStatus>("hist-flow-browser", {
          body: { action: "auto-status" },
        });
        if (closed || error || !data || data.error || data.runId !== autoRunId) return;
        const state = data.status || "idle";
        if (data.attempt && data.attempt !== lastAttempt) {
          lastAttempt = data.attempt;
          setRobotLog(current => [...current,
            "Verificação " + data.attempt + "/12 (" + (data.elapsedSeconds || 0) +
            "s após Gerar): " + (data.reason || state)]);
        }
        if (state === "completed") {
          // Keep this poll effect alive while the MP4 stream is transferred;
          // clearing autoRunId first would cancel its own completion handler.
          setAutoStatus("MP4 baixado automaticamente; recebendo no Meu Vendedor.");
          try {
            await receiveLastHistoryMp4();
            if (!closed) {
              setAutoStatus("Vídeo recebido automaticamente no Meu Vendedor.");
              setMessage("Treinamentos A + B concluídos. MP4 disponível no player.");
            }
          } catch (err) {
            if (!closed) {
              const detail = err instanceof Error ? err.message : "Falha de transferência.";
              setAutoStatus("MP4 baixado; transferência pendente.");
              setMessage(detail + " Use 'Receber último MP4 sem baixar novamente'.");
            }
          } finally {
            if (!closed) setAutoRunId("");
          }
        } else if (["not_found", "failed", "cancelled"].includes(state)) {
          setAutoRunId("");
          setAutoStatus("Monitor encerrado: " + state + " (" + (data.reason || "sem detalhe") + ").");
          setRobotLog(current => [...current, "Treinamento automático encerrado: " + (data.reason || state)]);
        } else {
          setAutoStatus("Monitor A → B: " + state + " · verificação " + (data.attempt || 0) + "/12");
        }
      } catch {
        if (!closed) setAutoStatus("Sem resposta do monitor; você pode consultar o navegador.");
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => { closed = true; window.clearInterval(timer); };
  }, [autoRunId, receiveLastHistoryMp4]);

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
      if (action === "disconnect") { setViewUrl(""); setAutoRunId(""); }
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
      if (!data.active) setViewUrl("");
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
  async function trainHistoryDownload() {
    if (busy) return;
    if (!active) { setMessage("Abra o navegador de Histórias primeiro."); return; }
    if (!window.confirm("Baixar o primeiro vídeo concluído da biblioteca aberta? Esse teste não gera vídeos novos.")) return;
    setBusy(true);
    setRobotLog(["Treinamento B iniciado", "Procurando vídeo concluído no projeto aberto…"]);
    setMessage("Testando download 720p do vídeo existente, sem gerar outro.");
    type ClickDiagnostic = {
      stage?: string; reason?: string; concludeX?: number; concludeY?: number;
      concludeCandidates?: number; resolutionClicked?: boolean;
      clickTrialPassed?: boolean; clickDispatched?: boolean;
      targetVerified?: boolean; editorConcluded?: boolean;
    };
    type DownloadResponse = {
      downloaded?: boolean; failed?: boolean; stage?: string; bytes?: number;
      error?: string; executorStatus?: number; executorDetail?: string;
      diagnostic?: ClickDiagnostic;
    };
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error("Autenticação indisponível.");
      const { data, error } = await supabase.functions.invoke<DownloadResponse>("hist-flow-browser", {
        body: { action: "train-download", downloadConfirmed: true }
      });
      let result = data;
      if (error && "context" in error && error.context instanceof Response) {
        try { result = await error.context.clone().json() as DownloadResponse; }
        catch { /* Preserve original error. */ }
      }
      const d = result?.diagnostic;
      const debugLines = d ? [
        "Etapa do robô: " + (d.stage || "não identificada"),
        "Motivo técnico: " + (d.reason || "não identificado"),
        "Botões Concluir encontrados: " + (d.concludeCandidates ?? "não verificado"),
        "Alvo do clique: " + (d.concludeX !== undefined && d.concludeY !== undefined ? "X=" + d.concludeX + ", Y=" + d.concludeY : "não calculado"),
        "720p acionado: " + (d.resolutionClicked ? "sim" : "não confirmado"),
        "Alvo DOM verificado: " + (d.targetVerified ? "sim" : "não confirmado"),
        "Teste de clique aprovado: " + (d.clickTrialPassed ? "sim" : "não confirmado"),
        "Clique Concluir enviado: " + (d.clickDispatched ? "sim" : "não confirmado"),
        "Editor fechado: " + (d.editorConcluded ? "sim" : "não confirmado"),
      ] : ["Diagnóstico detalhado indisponível: confira a publicação da função Supabase e do Modal."];
      setRobotLog(current => [...current, ...debugLines]);
      if (error || !result || result.error || !result.downloaded || result.failed) {
        const reason = (result?.executorDetail || result?.error || "Download ou conclusão não confirmados.") +
          (result?.executorStatus ? " (Modal HTTP " + result.executorStatus + ")" : "");
        setRobotLog(current => [...current, "Treinamento B interrompido: " + reason]);
        setMessage("Treinamento B: " + reason);
        return;
      }
      setRobotLog(current => [...current,
        "Download MP4 confirmado: " + result.bytes + " bytes.",
        "Nenhuma geração foi solicitada."]);
      try {
        await receiveLastHistoryMp4();
        setMessage("Vídeo baixado e recebido no Meu Vendedor. Veja a prévia abaixo.");
      } catch (transferError) {
        const detail = transferError instanceof Error ? transferError.message : "Falha na transferência.";
        setRobotLog(current => [...current, "Download confirmado, transferência pendente: " + detail]);
        setMessage("Download concluído no Chrome; transferência ao Meu Vendedor pendente.");
      }
    } catch (e) {
      const reason = e instanceof Error ? e.message : "Falha desconhecida";
      setRobotLog(current => [...current, "Falha de comunicação: " + reason]);
      setMessage("Treinamento B: " + reason);
    } finally {
      setBusy(false);
    }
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
      const { data, error } = await supabase.functions.invoke<{ error?: string; stage?: string; generated?: boolean; failed?: boolean; autoStarted?: boolean; autoRunId?: string; lastAction?: string | null; detail?: string; events?: Array<{code:string;at?:number;reason?:string;images?:number;verified?:boolean;status?:string;expected?:number;selectedExpected?:number;attachmentMatches?:number;visibleImages?:number;referencesIncluded?:boolean;referencesVerified?:boolean;composerFound?:boolean}> }>("hist-flow-browser", {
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
      if (result.autoStarted && result.autoRunId) {
        setAutoRunId(result.autoRunId);
        setAutoStatus("Gerar acionado. Primeiro teste aos 90s; depois 120s e até 10 verificações de 10s.");
        setRobotLog(current => [...current, "Monitor A + B iniciado após Gerar; não será gerado outro vídeo."]);
      }
      const recorded = (result.events || []).map(e =>
        (typeof e.at === "number" ? "[" + new Date(e.at * 1000).toLocaleTimeString("pt-BR") + "] " : "") +
        (flowEventLabels[e.code] || e.code) + " [" + e.code + "]" +
        (typeof e.images === "number" ? " (" + e.images + " imagens)" : "") +
        (typeof e.verified === "boolean" ? (e.verified ? " — confirmado" : " — não confirmado") : "") +
        (e.status ? " [" + e.status + "]" : "") +
        (typeof e.expected === "number" ? " esperadas=" + e.expected : "") +
        (typeof e.selectedExpected === "number" ? " selecionadas=" + e.selectedExpected : "") +
        (typeof e.attachmentMatches === "number" ? " anexos_detectados=" + e.attachmentMatches : "") +
        (typeof e.visibleImages === "number" ? " miniaturas_visíveis=" + e.visibleImages : "") +
        (typeof e.referencesIncluded === "boolean" ? " incluídas=" + e.referencesIncluded : "") +
        (typeof e.referencesVerified === "boolean" ? " verificadas=" + e.referencesVerified : "") +
        (typeof e.composerFound === "boolean" ? " editor_detectado=" + e.composerFound : "")
      );
      const phase = flowPhaseLabels[result.stage || ""] || result.stage || "não identificada";
      const failure = result.detail ? (flowFailureLabels[result.detail] || result.detail) : "Sem código de falha";
      setRobotLog(current => [
        ...current, ...recorded,
        ...(result.lastAction ? ["Última ação registrada: " + (flowEventLabels[result.lastAction] || result.lastAction) + " [" + result.lastAction + "]"] : []),
        "Etapa alcançada: " + phase,
        result.failed
          ? "FALHA IDENTIFICADA: " + failure + (result.detail ? " [" + result.detail + "]" : "")
          : result.generated
            ? "Geração acionada"
            : "Preparação finalizada sem comprovação de vídeo: " + (result.detail || "sem confirmação"),
      ]);
      setMessage(result.failed
        ? "Falha na etapa: " + phase + ". " + failure
        : result.generated
          ? "Robô acionou a geração. Confira o Chrome de Histórias."
          : result.autoStarted
          ? "Treinamento A acionou Gerar. Monitor B automático iniciado (90s, 120s, depois 10x10s)."
          : "Preparação retornou: " + phase + ". " + (result.detail || "Sem geração confirmada") + ".");
    } catch (e) { const reason = e instanceof Error ? e.message : "Falha no teste."; setRobotLog(current => [...current, "Falha de comunicação: " + reason]); setMessage(reason); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 sm:col-span-2" aria-label="Contas Google Flow">
    <div aria-label="Navegadores Google Flow" className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface p-2">
      <button type="button" id="flow-products-toggle" aria-controls="flow-products-panel"
        aria-expanded={module === "products"} onClick={() => setModule(current => current === "products" ? null : "products")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "products" ? "bg-primary text-background" : "text-muted"}`}>
        <Clapperboard className="h-4 w-4" /> Flow Produtos
        <span aria-hidden="true">{module === "products" ? "▴" : "▾"}</span>
      </button>
      <button type="button" id="flow-stories-toggle" aria-controls="flow-stories-panel"
        aria-expanded={module === "stories"} onClick={() => setModule(current => current === "stories" ? null : "stories")}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${module === "stories" ? "bg-primary text-background" : "text-muted"}`}>
        <Film className="h-4 w-4" /> Flow Histórias
        <span aria-hidden="true">{module === "stories" ? "▴" : "▾"}</span>
      </button>
    </div>
    <div id="flow-products-panel" aria-labelledby="flow-products-toggle" hidden={module !== "products"}>
      {module === "products" && <PrivateBrowserConnection />}
    </div>
    <div id="flow-stories-panel" aria-labelledby="flow-stories-toggle" hidden={module !== "stories"}>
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
            <p className="text-sm font-semibold">Treinamento B · Baixar vídeo da biblioteca</p>
            <p className="text-xs text-muted">Abra no Chrome de Histórias um projeto com vídeo já concluído. O robô tentará baixar o primeiro vídeo visível em 720p, sem enviar prompt ou gerar outro vídeo.</p>
            <button type="button" disabled={busy || !active}
              onClick={() => void trainHistoryDownload()}
              className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Testar download de vídeo existente</button>
            <button type="button" disabled={busy || !active}
              onClick={() => void retryReceiveHistoryMp4()}
              className="ml-2 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Receber último MP4 sem baixar novamente</button>
            {receivedMp4Url && <div className="space-y-2 rounded-lg border border-border p-3" aria-label="Vídeo recebido do Google Flow">
              <p className="text-sm font-semibold">Vídeo recebido do Google Flow · MP4</p>
              <video key={receivedMp4Url} src={receivedMp4Url} controls playsInline preload="metadata"
                className="mx-auto max-h-96 w-full rounded-lg bg-black" aria-label="Prévia do vídeo recebido" />
              <p className="text-xs text-muted">{(receivedMp4Bytes / 1048576).toFixed(1)} MB · Prévia nesta sessão.</p>
              <a href={receivedMp4Url} download="historia-flow.mp4"
                className="inline-block rounded-lg border border-border px-3 py-2 text-sm">Salvar MP4</a>
              <details className="rounded-lg border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium">Vincular este MP4 a uma cena de Histórias (opcional)</summary>
                <div className="mt-3 space-y-2">
                  <button type="button" disabled={busy} onClick={() => void loadStoryProjects()}
                    className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Carregar meus projetos</button>
                  <label htmlFor="hist-flow-video-project" className="block text-xs font-medium">Projeto</label>
                  <select id="hist-flow-video-project" value={selectedStoryProject}
                    onChange={e => setSelectedStoryProject(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background p-2 text-sm">
                    <option value="">Selecione o projeto</option>
                    {storyProjects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
                  </select>
                  <label htmlFor="hist-flow-video-scene" className="block text-xs font-medium">Cena</label>
                  <select id="hist-flow-video-scene" value={selectedStoryScene}
                    onChange={e => setSelectedStoryScene(Number(e.target.value))}
                    className="rounded-lg border border-border bg-background p-2 text-sm">
                    {Array.from({ length: 12 }, (_, index) => index + 1).map(scene =>
                      <option key={scene} value={scene}>Cena {scene}</option>)}
                  </select>
                  <button type="button" disabled={busy || !receivedMp4Blob || !selectedStoryProject}
                    onClick={() => void saveReceivedToStoryScene()}
                    className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50">Salvar vídeo nesta cena</button>
                  <p className="text-xs text-muted">O vídeo ficará privado e aparecerá abaixo da cena no projeto Histórias. Não substituímos vídeos já existentes.</p>
                </div>
              </details>
            </div>}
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
          {autoStatus && <p role="status" className="rounded-lg border border-border p-2 text-sm">
            {autoStatus}
          </p>}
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
        {viewUrl && <div className="min-w-0 w-full overflow-hidden rounded-lg border border-border" aria-label="Tela incorporada do Chrome de Histórias">
          <iframe
            title="Navegador Google Flow de Histórias"
            src={viewUrl}
            referrerPolicy="no-referrer"
            className="block aspect-[8/5] w-full border-0"
          />
        </div>}
        <p className="text-xs text-muted">A sessão temporária expira automaticamente. Não informe senhas ao Meu Vendedor.</p>
      </article>}
    </div>
  </section>;
}
