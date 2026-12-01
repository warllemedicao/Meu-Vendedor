"use client";

import { useEffect, useRef, useState } from "react";
import type RFB from "@novnc/novnc";
import { useAuth } from "@/components/auth/AuthProvider";
import { connectionRequest, type ConnectionAction, type ConnectionState } from "./api";
import { remoteGrant } from "./grant";

const button = "rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";
const destructive = {
  reset: "Mudar de conta removerá o perfil salvo e os links privados desta conexão. Deseja continuar?",
  disconnect: "Desvincular removerá o perfil salvo e os links privados desta conexão. Outras sessões no Mercado Livre podem continuar abertas. Deseja continuar?",
};

export function MercadoLivreConnection() {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Consultando sua sessão…</p>;
  if (!user) return <p><a className="underline" href="/entrar">Entre no Meu Vendedor</a> para acessar a Central de Afiliados.</p>;
  return <Connection key={user.id} userId={user.id} />;
}

function Connection({ userId }: { userId: string }) {
  const [state, setState] = useState<ConnectionState | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [grant, setGrant] = useState<ReturnType<typeof remoteGrant> | null>(null);
  const [external, setExternal] = useState(false);
  const [clipboard, setClipboard] = useState("");
  const screen = useRef<HTMLDivElement>(null);
  const clipboardField = useRef<HTMLTextAreaElement>(null);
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
      setMessage("Acesso à tela expirado. Abra novamente a Central.");
    }, Math.max(0, grant.expiresAt * 1000 - Date.now()));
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
      display.resizeSession = true;
      display.addEventListener("connect", () => setMessage("Tela conectada. Use os controles do Mercado Livre para pesquisar e compartilhar."));
      display.addEventListener("disconnect", () => {
        if (!disposed) {
          setClipboard("");
          setMessage("Tela desconectada. Reabra a Central ou tente em nova aba.");
        }
      });
      display.addEventListener("clipboard", (event) => {
        if (!disposed) setClipboard((event as CustomEvent<{ text: string }>).detail.text);
      });
    }).catch(() => {
      if (!disposed) setMessage("A tela incorporada está indisponível. Tente abrir em nova aba.");
    });
    return () => {
      disposed = true;
      display?.disconnect();
      target.replaceChildren();
    };
  }, [grant, external]);

  async function run(action?: Exclude<ConnectionAction, "access">) {
    if (busy) return;
    if ((action === "reset" || action === "disconnect") && !window.confirm(destructive[action])) return;
    if (action === "confirm" && !window.confirm("Você já entrou e verificou visualmente o acesso à Central de Afiliados?")) return;
    if (action) clearDisplay();
    setBusy(true);
    setMessage("");
    try {
      const status = await connectionRequest(userId, action);
      if (!active.current) return;
      setState(status);
      if (action === "open") {
        if (!status.browser_running) throw new Error("O navegador ainda está indisponível.");
        const access = await connectionRequest(userId, "access");
        if (!active.current) return;
        if (!access.browser_available) throw new Error("A tela remota está indisponível.");
        setGrant(remoteGrant(access.browser_url, access.expires_at));
        setMessage("Conectando à Central…");
      }
      if (action === "confirm") setMessage("Login confirmado pelo titular. Reabra a Central para continuar.");
      if (action === "close") setMessage(status.browser_running === false ? "Navegador fechado. Seu perfil permanece salvo." : "O fechamento ainda não foi confirmado. Consulte o estado novamente.");
      if (action === "reset") setMessage("Perfil anterior removido. Use Fazer login para entrar na nova conta.");
      if (action === "disconnect") setMessage("Perfil do Mercado Livre desvinculado.");
      if (action === "recover") setMessage("Operação recuperada. Você pode abrir a Central novamente.");
    } catch (error) {
      if (active.current) setMessage(error instanceof Error ? error.message : "Operação indisponível.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  function openExternal() {
    if (!grant || grant.expiresAt * 1000 <= Date.now()) return;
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

  async function copyClipboard() {
    try {
      await navigator.clipboard.writeText(clipboard);
      setMessage("Texto copiado.");
    } catch {
      clipboardField.current?.select();
      setMessage("Use a opção de copiar do seu dispositivo.");
    }
  }

  const enabled = Boolean(state?.connection && state.browser_enabled);
  const confirmed = state?.connection?.status === "manual_confirmed";
  return <div className="space-y-3 text-sm">
    <p>{confirmed ? "Login confirmado pelo titular. Abra a Central para verificar se a sessão continua válida."
      : state?.connection ? "Login ainda não confirmado." : state ? "Vínculo ainda não iniciado." : "Estado da conexão indisponível."}
      {state?.browser_running === true && " Navegador aberto."}
    </p>
    {state?.connection && !enabled && <p>Aguardando autorização do navegador. Identificador do vínculo: <code className="break-all">{state.connection.id}</code></p>}
    <div className="flex flex-wrap gap-2">
      {state && !state.connection && <button className={button} disabled={busy} onClick={() => void run("initialize")}>Iniciar vínculo</button>}
      {enabled && <>
        <button className={button} disabled={busy} onClick={() => void run("open")}>{confirmed ? "Abrir Central" : "Fazer login"}</button>
        <button className={button} disabled={busy || state?.browser_running !== true} onClick={() => void run("confirm")}>Confirmar login</button>
        <button className={button} disabled={busy} onClick={() => void run("close")}>Fechar navegador</button>
        <button className={button} disabled={busy} onClick={() => void run("reset")}>Mudar de conta</button>
        <button className={button} disabled={busy} onClick={() => void run("disconnect")}>Desvincular Mercado Livre</button>
        <button className={button} disabled={busy} onClick={() => void run("recover")}>Recuperar operação expirada</button>
      </>}
      <button className={button} disabled={busy} onClick={() => void run()}>Consultar estado</button>
    </div>
    <p className="text-muted">Fechar o navegador preserva o perfil. Sair do Meu Vendedor mantém o vínculo.</p>
    <p role="status">{busy ? "Aguarde…" : message}</p>
    {grant && <section aria-label="Central de Afiliados" className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={openExternal}>Abrir em nova aba</button>
        {!external && <button className={button} onClick={() => {
          void screen.current?.requestFullscreen().catch(() => setMessage("Tela cheia indisponível neste dispositivo."));
        }}>Tela cheia</button>}
      </div>
      {!external && <div ref={screen} className="h-[55vh] w-full overflow-hidden rounded-lg bg-black sm:h-[65vh]" />}
      {!external && clipboard && <div className="space-y-2">
        <label className="block" htmlFor="meli-clipboard">Texto copiado na Central</label>
        <textarea id="meli-clipboard" ref={clipboardField} readOnly value={clipboard} className="w-full rounded border border-border bg-background p-2" />
        <button className={button} onClick={() => void copyClipboard()}>Copiar para o dispositivo</button>
      </div>}
    </section>}
  </div>;
}
