"use client";

import { useEffect, useRef, useState } from "react";
import type RFB from "@novnc/novnc";
import { useAuth } from "@/components/auth/AuthProvider";
import { connectionRequest, type ConnectionAction, type ConnectionState } from "./api";
import { remoteGrant } from "./grant";
import { collectorMode, saveCollectorMode, type CollectorMode } from "./catalog-browser";

const button = "rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
const disconnectWarning = "Sair removerá o perfil salvo e os links privados desta conexão. Deseja continuar?";

export function MercadoLivreConnection({ central = false }: { central?: boolean } = {}) {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Consultando sua sessão…</p>;
  if (!user) return <p><a className="underline" href="/entrar">Entre no Meu Vendedor</a> para conectar sua conta do Mercado Livre.</p>;
  return <Connection key={user.id} userId={user.id} central={central} />;
}

function Connection({ userId, central }: { userId: string; central: boolean }) {
  const [mode, setMode] = useState<CollectorMode>("auto");
  const [modeError, setModeError] = useState(false);
  const [state, setState] = useState<ConnectionState | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [grant, setGrant] = useState<ReturnType<typeof remoteGrant> | null>(null);
  const [external, setExternal] = useState(false);
  const [clipboard, setClipboard] = useState("");
  const screen = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const tab = useRef<Window | null>(null);

  function clearDisplay() {
    tab.current?.close();
    tab.current = null;
    setGrant(null);
    setExternal(false);
    setClipboard("");
  }

  useEffect(() => {
    setMode(collectorMode(userId));
    active.current = true;
    let current = true;
    connectionRequest(userId).then((data) => {
      if (current) setState(data);
    }).catch((error: Error) => {
      if (current) setMessage(error.message);
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => {
      current = false;
      active.current = false;
      tab.current?.close();
    };
  }, [userId]);

  useEffect(() => {
    if (!grant) return;
    const timer = window.setTimeout(() => {
      tab.current?.close();
      tab.current = null;
      setGrant(null);
      setExternal(false);
      setClipboard("");
      setMessage("A sessão do navegador temporário expirou. Abra o login novamente.");
    }, Math.max(0, grant.deadlineMs - performance.now()));
    return () => clearTimeout(timer);
  }, [grant]);

  useEffect(() => {
    const target = screen.current;
    if (!grant || external || !target) return;
    let disposed = false;
    let display: RFB | undefined;
    import("@novnc/novnc").then(({ default: Client }) => {
      if (disposed) return;
      display = new Client(target, grant.socket, { shared: false });
      display.scaleViewport = true;
      if (central) display.resizeSession = true;
      display.addEventListener("clipboard", (event) => {
        if (!disposed && central) setClipboard((event as CustomEvent<{ text: string }>).detail.text);
      });
      display.addEventListener("connect", () => setMessage(central ? "Use a Central oficial para pesquisar e compartilhar. Se solicitado, entre na sua conta." : "Entre na sua conta no Mercado Livre. Depois, clique em Concluir login."));
      display.addEventListener("disconnect", () => {
        if (!disposed) {
          setMessage("Tela desconectada. Abra o login novamente ou tente em nova aba.");
        }
      });
    }).catch(() => {
      if (!disposed) setMessage("A tela incorporada está indisponível. Tente abrir em nova aba.");
    });
    return () => {
      disposed = true;
      display?.disconnect();
      target.replaceChildren();
    };
  }, [grant, external, central]);

  async function run(action?: Exclude<ConnectionAction, "access" | "reset">) {
    if (busy) return;
    if (action === "disconnect" && !window.confirm(disconnectWarning)) return;
    if (action === "confirm" && !window.confirm("Você confirmou visualmente que está autenticado no Mercado Livre?")) return;
    if (action === "open") clearDisplay();
    setBusy(true);
    setMessage("");
    try {
      const status = await connectionRequest(userId, action, central ? "central" : "login");
      if (!active.current) return;
      setState(status);
      if (action === "confirm" || action === "close" || action === "disconnect" || action === "recover") clearDisplay();
      if (action === "open") {
        if (!status.browser_running) throw new Error("O navegador ainda está indisponível.");
        const access = await connectionRequest(userId, "access");
        if (!active.current) return;
        if (!access.browser_available) throw new Error("A tela remota está indisponível.");
        setGrant(remoteGrant(access.browser_url, access.expires_at, access.grant_server_now, access.grant_elapsed_ms));
        setMessage(central ? "Abrindo a Central de Afiliados…" : "Abrindo o navegador de login…");
      }
      if (action === "confirm") setMessage("Login confirmado pelo titular. Navegador fechado.");
      if (action === "close") setMessage(status.browser_running === false ? "Navegador fechado. Seu perfil permanece salvo." : "O fechamento ainda não foi confirmado. Consulte o estado novamente.");
      if (action === "disconnect") setMessage("Perfil do Mercado Livre desvinculado.");
      if (action === "recover") setMessage("Operação recuperada. Você pode tentar o login novamente.");
    } catch (error) {
      if (active.current) setMessage(error instanceof Error ? error.message : "Operação indisponível.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  function openExternal() {
    if (!grant || grant.deadlineMs <= performance.now()) return;
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setMessage("Permita a abertura de nova aba e tente novamente.");
      return;
    }
    popup.opener = null;
    tab.current?.close();
    tab.current = popup;
    setExternal(true);
    popup.location.replace(grant.url);
  }

  const enabled = Boolean(state?.connection && state.browser_enabled);
  const confirmed = state?.connection?.status === "manual_confirmed";
  return <div className="space-y-3 text-sm">
    {!central && <div>
      <label className="flex flex-wrap items-center gap-2">
        Coletor neste navegador
        <select className={button} value={mode} onChange={(event) => {
          const value = event.currentTarget.value as CollectorMode;
          try {
            saveCollectorMode(userId, value);
            setMode(value);
            setModeError(false);
          } catch {
            setModeError(true);
          }
        }}>
          <option value="auto">Automático</option>
          <option value="pc">PC</option>
          <option value="modal">Modal</option>
        </select>
      </label>
      {modeError && <p role="alert">Não foi possível salvar a preferência neste navegador.</p>}
    </div>
    <p>{confirmed ? "Login confirmado pelo titular. A sessão pode expirar."
      : state ? "Conta do Mercado Livre desconectada." : busy ? "Consultando conexão…" : "Estado da conexão indisponível."}</p>
    {state?.connection && !enabled && <p>Aguardando autorização do navegador. Identificador do vínculo: <code className="break-all">{state.connection.id}</code></p>}
    <div className="flex flex-wrap gap-2">
      {state && !state.connection && <button className={button} disabled={busy} onClick={() => void run("initialize")}>Preparar login</button>}
      {enabled && !grant && <button className={button} disabled={busy} onClick={() => void run("open")}>{central ? "Abrir Central" : confirmed ? "Reabrir navegador" : "Fazer login"}</button>}
      {enabled && !grant && state?.browser_running === true && <button className={button} disabled={busy} onClick={() => void run("close")}>Fechar navegador</button>}
      {enabled && grant && <>
        <button className={button} disabled={busy} onClick={() => void run("confirm")}>Concluir login</button>
        <button className={button} disabled={busy} onClick={() => void run("close")}>{"Fechar navegador"}</button>
      </>}
      {!central && enabled && confirmed && <button className={button} disabled={busy} onClick={() => void run("disconnect")}>Sair do Mercado Livre</button>}
      {!enabled && <button className={button} disabled={busy} onClick={() => void run()}>Consultar estado</button>}
      {enabled && (message.includes("reserva") || message.includes("andamento")) && <button className={button} disabled={busy}
        onClick={() => void run("recover")}>Recuperar operação expirada</button>}
    </div>
    {central && <p className="text-muted">Se o navegador já estiver aberto, use a janela existente. Fechar preserva o perfil; reabra a Central para iniciar no destino correto.</p>}
    <p role="status">{busy ? "Aguarde…" : message}</p>
    {grant && <section aria-label={central ? "Central de Afiliados" : "Login do Mercado Livre"} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={openExternal}>Abrir em nova aba</button>
        {!external && <button className={button} onClick={() => {
          void screen.current?.requestFullscreen().catch(() => setMessage("Tela cheia indisponível neste dispositivo."));
        }}>Tela cheia</button>}
      </div>
      {!external && <div ref={screen} className="mx-auto aspect-[8/5] w-full max-w-[116svh] overflow-hidden rounded-lg border border-border bg-surface-muted fullscreen:h-full fullscreen:max-w-none" />}
      {central && !external && clipboard && <div className="space-y-2">
        <label className="block">Texto copiado na Central
          <textarea readOnly value={clipboard} className="block w-full rounded border border-border bg-background p-2" />
        </label>
        <button className={button} onClick={() => void navigator.clipboard.writeText(clipboard).then(() => setMessage("Texto copiado.")).catch(() => setMessage("Selecione o texto e copie manualmente."))}>Copiar para o dispositivo</button>
      </div>}
    </section>}
  </div>;
}
