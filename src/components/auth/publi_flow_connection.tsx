"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Settings2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase/client";

type BrowserResponse = {
  running?: boolean; status?: string; viewUrl?: string; error?: string;
  recorded?: number; active?: boolean;
  generationStarted?: boolean; promptStaged?: boolean; imagesSubmitted?: number;
  referencesIncluded?: boolean; settingsApplied?: boolean;
  ready?: boolean; failed?: boolean; reason?: string;
  video?: VideoInfo; videos?: VideoInfo[];
  downloadUrl?: string; bytes?: number;
  diagnostic?: { stage?: string; reason?: string };
  accounts?: Array<{ id: string; label: string }>;
  selected?: string;
  browserRunning?: boolean;
};
type VideoInfo = { id: string; name: string; bytes: number; modifiedAt: number };
type UploadImage = { mime: string; data: string };
type FlowAction = "status" | "start" | "stop" | "view" | "inspect" |
  "learning_start" | "learning_status" | "learning_stop" | "stage" |
  "video_generated_ready" | "video_generation_error" | "video_train" |
  "video_list" | "video_download" | "accounts_list" | "accounts_select";

const acceptedImages = new Set(["image/png", "image/jpeg", "image/webp"]);
const control = "rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
const maxImageBytes = 2_500_000;
const monitorSeconds = [90, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220];

function imageBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Falha na leitura da imagem."));
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.readAsDataURL(file);
  });
}

/** Controles EXCLUSIVOS de Flow Publicações; nao utiliza hist-flow-browser. */
export function PublicacaoFlowConnection() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [message, setMessage] = useState("");
  const [viewUrl, setViewUrl] = useState("");
  const [running, setRunning] = useState(false);
  const [profiles, setProfiles] = useState<Array<{ id: string; label: string }> | null>(null);
  const [selectedProfile, setSelectedProfile] = useState("");
  const [profileBrowserRunning, setProfileBrowserRunning] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [desiredProfile, setDesiredProfile] = useState("");
  const [profileError, setProfileError] = useState("");
  const [prompt, setPrompt] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [creditConsent, setCreditConsent] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [monitorStartedAt, setMonitorStartedAt] = useState<number | null>(null);
  const [monitorStep, setMonitorStep] = useState(0);
  const [monitoring, setMonitoring] = useState(false);
  const monitorRef = useRef(false);
  const [availableVideos, setAvailableVideos] = useState<VideoInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const urlRef = useRef("");
  const sessionRef = useRef(0);

  useEffect(() => () => {
    sessionRef.current += 1;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const log = useCallback((label: string) =>
    setEvents(previous => [...previous.slice(-39), new Date().toLocaleTimeString("pt-BR") + " · " + label]), []);

  const invoke = useCallback(async (action: FlowAction, extras: Record<string, unknown> = {}): Promise<BrowserResponse> => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("Autenticação indisponível.");
    const { data, error } = await supabase.functions.invoke<BrowserResponse>("publi-flow-browser", {
      body: { action, ...extras },
    });
    let response = data;
    if (error && "context" in error && error.context instanceof Response) {
      try { response = await error.context.clone().json() as BrowserResponse; }
      catch { /* preserve safe fallback */ }
    }
    if (error || !response || response.error) throw new Error(response?.error || "browser_unavailable");
    return response;
  }, []);

  const perform = useCallback(async (label: string, work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage("");
    log(label);
    try { await work(); }
    catch (cause) {
      const code = cause instanceof Error ? cause.message : "browser_unavailable";
      setMessage("Falha: " + code);
      log("Falha: " + code);
    } finally { busyRef.current = false; setBusy(false); }
  }, [log]);

  const refreshVideos = useCallback(async () => {
    const result = await invoke("video_list");
    const videos = (result.videos || []).filter(v =>
      /^[a-f0-9]{64}$/.test(v.id) && v.bytes >= 16 && v.bytes <= 100_000_000);
    setAvailableVideos(videos);
    setSelectedVideoId(previous => videos.some(v => v.id === previous) ? previous : videos[0]?.id || "");
    log("MP4 disponíveis no Chrome: " + videos.length + ".");
    return videos;
  }, [invoke, log]);

  const receiveVideo = useCallback(async (id: string) => {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Selecione um vídeo válido.");
    const response = await invoke("video_download", { downloadId: id });
    const address = new URL(response.downloadUrl || "");
    if (address.protocol !== "https:" || address.pathname !== "/session/video/file" ||
        !address.searchParams.has("ticket") || !response.bytes)
      throw new Error("video_download_invalid_url");
    // The signed single-use ticket authorizes this MP4 only; never expose browser control secrets.
    const fetched = await fetch(address.toString(), { method: "GET", mode: "cors", cache: "no-store" });
    if (!fetched.ok || fetched.headers.get("content-type")?.split(";")[0] !== "video/mp4")
      throw new Error("video_transfer_failed");
    const blob = await fetched.blob();
    if (blob.size < 16 || blob.size > 100_000_000 ||
        (response.bytes && blob.size !== response.bytes))
      throw new Error("video_invalid_mp4");
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (String.fromCharCode(...header.slice(4, 8)) !== "ftyp")
      throw new Error("video_invalid_mp4");
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(new Blob([blob], { type: "video/mp4" }));
    urlRef.current = url;
    setVideoUrl(url);
    setMessage("MP4 recebido no Meu Vendedor. Veja o player e o botão Baixar.");
    log("MP4 recebido: " + blob.size + " bytes.");
  }, [invoke, log]);

  // Keep the explicitly opened browser alive while the user prepares the draft.
  // Bounded to 15 minutes; never starts a stopped browser or submits generation.
  useEffect(() => {
    if (!running) return;
    const deadline = Date.now() + 15 * 60_000;
    let active = true;
    let checking = false;
    const timer = window.setInterval(async () => {
      if (!active || checking || busyRef.current) return;
      if (Date.now() >= deadline) { window.clearInterval(timer); return; }
      checking = true;
      try {
        const state = await invoke("status");
        if (active && state.running !== true) {
          setRunning(false); setViewUrl("");
        }
      } catch { /* next heartbeat may recover */ }
      finally { checking = false; }
    }, 40_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [running, invoke]);

  async function act(action: "status" | "start" | "stop" | "view" | "inspect") {
    await perform("Navegador Publicações: " + action, async () => {
      const data = await invoke(action);
      if (action === "status") {
        setRunning(Boolean(data.running));
        setMessage(data.running ? "Navegador ativo." : "Navegador desligado.");
      } else if (action === "start") {
        const state = await invoke("status");
        setRunning(state.running === true);
        if (!state.running) throw new Error("browser_not_running");
        const view = await invoke("view");
        const url = new URL(view.viewUrl ?? "");
        if (url.protocol !== "https:" || !url.pathname.endsWith("/viewer") ||
            !url.searchParams.has("ticket")) throw new Error("invalid_view_url");
        setViewUrl(url.toString());
        setMessage("Navegador conectado. Faça login no Google Flow se necessário.");
      } else if (action === "stop") {
        sessionRef.current++;
        monitorRef.current = false;
        setMonitoring(false); setMonitorStartedAt(null);
        setRunning(false); setRecording(false); setViewUrl("");
        setMessage("Chrome de Publicações encerrado.");
      } else if (action === "view") {
        const url = new URL(data.viewUrl ?? "");
        if (url.protocol !== "https:" || !url.pathname.endsWith("/viewer") ||
            !url.searchParams.has("ticket")) throw new Error("invalid_view_url");
        setViewUrl(url.toString());
        setMessage("Tela privada do Chrome de Publicações conectada.");
      } else {
        setMessage("Inspeção recebida. Consulte também os registros do Modal.");
        log("Inspeção do editor concluída.");
      }
    });
  }

  async function consultProfiles() {
    if (profileLoading) return;
    setProfileLoading(true);
    setProfileError("");
    try {
      // Read-only request to the existing Products browser service.
      // Never starts Chrome, changes profiles or invokes Flow generation.
      const response = await invoke("accounts_list");
      if (!Array.isArray(response.accounts) ||
          !response.accounts.every(item => item && typeof item.id === "string" &&
            typeof item.label === "string" && item.label.length <= 80) ||
          typeof response.selected !== "string")
        throw new Error("O serviço retornou uma lista de perfis inválida.");
      const accounts = response.accounts.map(item => ({ id: item.id, label: item.label }));
      const selected = response.selected;
      setProfiles(accounts);
      setSelectedProfile(selected);
      setDesiredProfile(previous => accounts.some(item => item.id === previous) ? previous : selected);
      setProfileBrowserRunning(response.browserRunning === true);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "browser_unavailable";
      setProfileError(detail === "forbidden"
        ? "A conta atual do Meu Vendedor não está autorizada a consultar este navegador."
        : detail === "unauthorized"
          ? "Sua sessão do Meu Vendedor expirou. Entre novamente."
          : "Não foi possível consultar os perfis: " + detail);
    } finally {
      setProfileLoading(false);
    }
  }

  async function chooseProfile(accountId: string) {
    if (profileSaving || profileLoading || profileBrowserRunning || running ||
        !profiles?.some(profile => profile.id === accountId) || accountId === selectedProfile) return;
    setProfileSaving(true);
    setProfileError("");
    try {
      const result = await invoke("accounts_select", { accountId });
      if (result.selected !== accountId || result.browserRunning !== false)
        throw new Error("O serviço não confirmou o perfil escolhido.");
      setSelectedProfile(accountId);
      setDesiredProfile(accountId);
      setProfilePickerOpen(false);
      setProfileBrowserRunning(false);
      setMessage("Perfil salvo. Na próxima abertura, o Chrome de Publicações usará automaticamente esse perfil.");
      log("Perfil do Chrome de Publicações selecionado para a próxima abertura.");
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "browser_unavailable";
      setProfileError(detail === "browser_must_be_stopped"
        ? "Feche o Chrome de Publicações antes de trocar o perfil. A sessão e o login serão preservados."
        : detail === "forbidden"
          ? "Esta conta do Meu Vendedor não está autorizada a trocar o perfil."
          : "Não foi possível salvar o perfil: " + detail);
      // A selection failure must not present the requested profile as active.
      try {
        const current = await invoke("accounts_list");
        if (typeof current.selected === "string") setSelectedProfile(current.selected);
        setProfileBrowserRunning(current.browserRunning === true);
      } catch { /* retain prior confirmed selection */ }
    } finally {
      setProfileSaving(false);
    }
  }

  async function buildImages() : Promise<UploadImage[]> {
    if (images.length > 3 || images.some(f => !acceptedImages.has(f.type)) ||
        images.reduce((sum, file) => sum + file.size, 0) > maxImageBytes)
      throw new Error("Use até 3 imagens PNG, JPEG ou WebP, somando no máximo 2,5 MB.");
    return await Promise.all(images.map(async file => ({
      mime: file.type, data: await imageBase64(file),
    })));
  }

  async function startRecording() {
    await perform("Iniciando gravação de treinamento (sem geração automática)", async () => {
      const references = await buildImages();
      const result = await invoke("learning_start", {
        images: references, imageRightsConfirmed: true,
      });
      setRecording(result.active === true);
      setMessage(result.active ? "Gravação iniciada. Execute as etapas manualmente no Flow." : "Gravação não confirmada.");
      log("Referências disponíveis: " + (references.length || 0));
    });
  }

  async function stopRecording() {
    await perform("Finalizando gravação do treinamento", async () => {
      const result = await invoke("learning_stop");
      setRecording(false);
      setMessage("Treinamento encerrado. Interações registradas: " + (result.recorded ?? "não informado") + ".");
      log("Gravação encerrada.");
    });
  }

  async function stageTest() {
    if (!prompt.trim()) { setMessage("Digite um prompt para testar."); return; }
    if (prompt.length > 4000) { setMessage("O prompt excede 4.000 caracteres."); return; }
    if (images.length && !creditConsent) {
      setMessage("Confirme que autoriza a geração e o possível consumo de créditos.");
      return;
    }
    if (!images.length && monitoring) {
      setMessage("A geração anterior ainda está sendo monitorada.");
      return;
    }
    if (monitoring) {
      setMessage("Já existe uma geração em acompanhamento. Não envie outra.");
      return;
    }
    await perform(images.length ? "Testando robô com imagens (GERAR autorizado)" : "Preparando apenas o prompt", async () => {
      const references = await buildImages();
      log("Enviando " + references.length + " imagem(ns) ao executor publi_flow.");
      // With verified images, the existing native stage may click Generate.
      const result = await invoke("stage", {
        prompt: prompt.trim(), images: references, imageRightsConfirmed: true,
        configureAndGenerate: images.length > 0 && creditConsent,
      });
      log("Prompt: " + (result.promptStaged ? "preenchido" : "não confirmado") +
        "; referências: " + (result.imagesSubmitted ?? 0) +
        "; incluídas: " + (result.referencesIncluded ? "sim" : "não") +
        "; configurações: " + (result.settingsApplied ? "confirmadas" : "não confirmadas") +
        "; clique Gerar: " + (result.generationStarted ? "confirmado" : "não confirmado") + ".");
      if (result.generationStarted) {
        monitorRef.current = true;
        setMonitorStartedAt(Date.now());
        setMonitorStep(0);
        setMonitoring(true);
        setMessage("Gerar acionado. Acompanhamento do novo vídeo iniciado, sem reenviar o prompt.");
      } else {
        setMessage(references.length
          ? "O robô não confirmou Gerar; consulte o registro e a tela. Não há repetição automática."
          : "Prompt preparado. Nenhum vídeo foi solicitado.");
      }
    });
  }

  const finishMonitoring = useCallback((detail: string) => {
    monitorRef.current = false;
    setMonitoring(false);
    setMonitorStartedAt(null);
    setMessage(detail);
    log(detail);
  }, [log]);

  useEffect(() => {
    if (!monitoring || monitorStartedAt === null) return;
    let disposed = false;
    const session = sessionRef.current;
    const next = monitorSeconds[monitorStep];
    if (next === undefined) {
      const timer = window.setTimeout(() => {
        if (!disposed && session === sessionRef.current)
          finishMonitoring("Monitor esgotado. Confira o Chrome antes de tentar de novo.");
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const delay = Math.max(0, monitorStartedAt + next * 1000 - Date.now());
    const timer = window.setTimeout(() => {
      const check = async () => {
        if (disposed || !monitorRef.current || session !== sessionRef.current || busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        log("Verificação " + (monitorStep + 1) + "/" + monitorSeconds.length +
          " (" + next + "s após Gerar).");
        try {
          const state = await invoke("video_generated_ready");
          if (disposed || session !== sessionRef.current) return;
          if (state.failed || state.reason === "generation_expired") {
            finishMonitoring("Flow interrompeu a geração: " + (state.reason || "erro não identificado") + ".");
            return;
          }
          if (state.ready) {
            log("Vídeo novo confirmado; iniciando download 720p.");
            const result = await invoke("video_train");
            if (result.status !== "download_completed" || !result.video?.id)
              throw new Error("video_download_not_confirmed");
            log("Download concluído no Chrome. Transferindo MP4.");
            await receiveVideo(result.video.id);
            if (!disposed) finishMonitoring("Vídeo do teste recebido no Meu Vendedor.");
            return;
          }
          log("Vídeo ainda não pronto: " + (state.reason || "processando") + ".");
          setMonitorStep(step => step + 1);
        } catch (e) {
          if (!disposed) {
            const reason = e instanceof Error ? e.message : "monitor_unavailable";
            finishMonitoring("Falha no monitor: " + reason + ". O Chrome não foi encerrado.");
          }
        } finally { busyRef.current = false; if (!disposed) setBusy(false); }
      };
      void check();
    }, delay);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [monitoring, monitorStartedAt, monitorStep, finishMonitoring, invoke, log, receiveVideo]);

  return <article className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-4">
      <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-black text-white" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none"><path d="M4 8c3-5 7-5 10 0s5 5 6 2M4 14c3-5 7-5 10 0s5 5 6 2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/></svg></span><div><p className="text-sm font-semibold">Google Flow</p><p className="text-xs text-muted">{running ? "Navegador ativo" : "Navegador de Publicações"}</p></div></div>
      <button type="button" disabled={busy || monitoring} onClick={()=>void act("start")} className="flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin"/>}{busy ? "Conectando…" : "Iniciar navegador"}</button>
    </div>
    <details className="rounded-xl border border-border p-3">
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted"><Settings2 size={15}/>Opções avançadas</summary>
      <div className="mt-3 space-y-3">
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void act("status")} className={control}>Consultar</button>
      <button type="button" disabled={busy} onClick={() => void act("start")} className={control}>Iniciar</button>
      <button type="button" disabled={busy || !running} onClick={() => void act("view")} className={control}>Abrir tela</button>
      <button type="button" disabled={busy || !running} onClick={() => void act("inspect")} className={control}>Inspecionar Flow</button>
      <button type="button" disabled={busy || monitoring} onClick={() => void act("stop")} className={control}>Encerrar</button>
    </div>
    <section className="space-y-3 rounded-lg border border-border p-3" aria-label="Perfis do Chrome de Publicações">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Perfis do Chrome</h4>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void consultProfiles()}
            disabled={profileLoading || profileSaving || busy} className={control}>
            {profileLoading ? "Consultando…" : profiles ? "Atualizar perfis" : "Consultar perfis"}
          </button>
          <button type="button" onClick={() => {
            setProfilePickerOpen(open => !open);
            if (!profiles) void consultProfiles();
          }}
            disabled={profileLoading || profileSaving || busy} className={control}
            aria-expanded={profilePickerOpen} aria-controls="prod-flow-profile-picker">
            Trocar perfil
          </button>
        </div>
      </div>
      {profiles && <p className="text-sm">Perfil configurado: <strong>{profiles.find(profile => profile.id === selectedProfile)?.label || "Não identificado"}</strong></p>}
      <div id="prod-flow-profile-picker" hidden={!profilePickerOpen} className="space-y-2 rounded-lg border border-border p-3">
        <p className="text-xs text-muted">Selecione o perfil que será usado automaticamente na próxima abertura do Chrome de Publicações, sem mostrar o seletor do Chrome.</p>
        {profiles && profiles.length > 0 ? <>
          <label htmlFor="prod-flow-profile-select" className="block text-sm font-medium">Perfil para a próxima abertura</label>
          <select id="prod-flow-profile-select" className={control + " w-full"}
            value={desiredProfile} onChange={event => setDesiredProfile(event.target.value)}
            disabled={profileSaving || profileLoading}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.label}{profile.id === selectedProfile ? " (atual)" : ""}</option>)}
          </select>
          <button type="button" className={control}
            disabled={profileSaving || profileLoading || busy || profileBrowserRunning || running ||
              !desiredProfile || desiredProfile === selectedProfile}
            onClick={() => void chooseProfile(desiredProfile)}>
            {profileSaving ? "Salvando…" : "Confirmar troca de perfil"}
          </button>
          {(profileBrowserRunning || running) && <p role="status" className="text-sm text-muted">O Chrome está aberto. Clique em Encerrar acima e depois confirme a troca. O login será preservado.</p>}
          {desiredProfile === selectedProfile && <p className="text-xs text-muted">Este já é o perfil escolhido para a próxima abertura.</p>}
        </> : <p className="text-sm text-muted">{profileLoading ? "Consultando os perfis…" : "Clique em Consultar perfis para carregar as contas cadastradas."}</p>}
      </div>
      {profileError && <p role="alert" className="text-sm text-danger">{profileError}</p>}
    </section>
    <section className="space-y-3 rounded-lg border border-border p-3" aria-label="Testes do robô Google Flow Publicações">
      <h4 className="font-semibold">Testes do robô de Publicações</h4>
      <label htmlFor="prod-flow-prompt" className="block text-sm font-medium">Prompt do vídeo</label>
      <textarea id="prod-flow-prompt" className="w-full rounded-lg border border-border bg-background p-2 text-sm"
        rows={4} maxLength={4000} value={prompt} onChange={e => setPrompt(e.target.value)}
        placeholder="Digite o comando para o Google Flow de Publicações..." />
      <label htmlFor="prod-flow-images" className="block text-sm font-medium">Imagens do produto (até 3)</label>
      <input id="prod-flow-images" type="file" accept="image/png,image/jpeg,image/webp" multiple
        className="block w-full text-sm"
        onChange={e => { setImages(Array.from(e.target.files || [])); setCreditConsent(false); }} />
      <p className="text-xs text-muted">{images.length} imagem(ns) · até 2,5 MB no total.</p>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={creditConsent} onChange={e => setCreditConsent(e.target.checked)} />
        Autorizo o teste com imagens, que pode clicar em Gerar e consumir créditos do Google Flow.
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={control} disabled={busy || !running || !prompt.trim() || monitoring ||
          (images.length > 0 && !creditConsent)}
          onClick={() => void stageTest()}>
          {busy ? "Executando..." : images.length ? "Iniciar teste do robô · GERAR" : "Preparar prompt sem gerar"}
        </button>
        <button type="button" className={control} disabled={busy || !running || recording || monitoring}
          onClick={() => void startRecording()}>Iniciar gravação de treinamento</button>
        <button type="button" className={control} disabled={busy || !recording}
          onClick={() => void stopRecording()}>Encerrar gravação</button>
      </div>
      {monitoring && <p role="status" className="text-sm">
        Aguardando vídeo novo. Checagem {Math.min(monitorStep + 1, monitorSeconds.length)}/{monitorSeconds.length}.
        Não envie outro teste enquanto este estiver em andamento.
      </p>}
      <div className="flex flex-wrap gap-2 border-t border-border pt-3">
        <button type="button" className={control} disabled={busy || !running || monitoring}
          onClick={() => void perform("Testando download 720p do vídeo novo", async () => {
            const result = await invoke("video_train");
            if (result.status !== "download_completed" || !result.video?.id)
              throw new Error("video_download_not_confirmed");
            log("Treinamento de download 720p confirmou MP4.");
            await receiveVideo(result.video.id);
          })}>Testar download do vídeo gerado</button>
        <button type="button" className={control} disabled={busy || !running}
          onClick={() => void perform("Consultando MP4 disponíveis", async () => {
            const videos = await refreshVideos();
            setMessage(videos.length ? "Selecione o MP4 para receber." : "Nenhum MP4 baixado encontrado.");
          })}>Consultar MP4 baixados</button>
        {availableVideos.length > 0 && <>
          <select aria-label="Selecionar MP4 do Flow Publicações"
            className="min-w-0 max-w-full rounded-lg border border-border bg-background p-2 text-sm"
            value={selectedVideoId} onChange={e => setSelectedVideoId(e.target.value)}>
            {availableVideos.map(v => <option key={v.id} value={v.id}>
              {v.name} · {(v.bytes / 1048576).toFixed(1)} MB
            </option>)}
          </select>
          <button type="button" className={control} disabled={busy || !selectedVideoId}
            onClick={() => void perform("Recebendo MP4 de Publicações", async () => {
              await receiveVideo(selectedVideoId);
            })}>Receber MP4</button>
        </>}
      </div>
      {videoUrl && <div className="space-y-2" aria-label="Vídeo MP4 recebido de Publicações">
        <p className="text-sm font-medium">Vídeo recebido no Meu Vendedor</p>
        <video src={videoUrl} controls playsInline preload="metadata"
          className="mx-auto max-h-[420px] w-full rounded-lg bg-black" />
        <a href={videoUrl} download="produto-google-flow.mp4" className={control + " inline-block"}>Baixar MP4</a>
      </div>}
      {events.length > 0 && <details open className="rounded-lg border border-border p-2">
        <summary className="cursor-pointer text-sm font-medium">Relatório do robô ({events.length} eventos)</summary>
        <ol className="mt-2 max-h-52 list-decimal space-y-1 overflow-y-auto pl-5 font-mono text-xs">
          {events.map((line, i) => <li key={i}>{line}</li>)}
        </ol>
        <button type="button" className={control + " mt-2"}
          onClick={() => void navigator.clipboard.writeText(events.join("\n"))}>Copiar relatório</button>
      </details>}
    </section>
      </div>
    </details>
    {message && <p role="status" className="text-sm">{message}</p>}
    {viewUrl && <div className="space-y-2"><button type="button" className={control} onClick={()=>setViewUrl("")}>Ocultar tela (manter navegador ativo)</button>
      <iframe title="Tela privada do Chrome de Publicações" src={viewUrl} referrerPolicy="no-referrer"
        className="h-[480px] w-full rounded-lg border border-border" />
      <a href={viewUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
        className="text-sm underline">Abrir em tela cheia</a>
    </div>}
  </article>;
}
