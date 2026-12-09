"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

type DriveStatus = { configured: boolean; connected: boolean; reconnect?: boolean; email?: string; quota?: { limit?: string; usage?: string } };
const button = "rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50";

async function invoke(action: "start" | "status") {
  const client = getSupabase();
  if (!client) throw new Error("Entre no Meu Vendedor para conectar o Drive.");
  const { data, error } = await client.functions.invoke("editor-drive", { body: { action } });
  if (error || data?.error) throw new Error("O Google Drive está indisponível. Tente novamente.");
  return data;
}

function formatQuota(quota: DriveStatus["quota"]): string | null {
  if (!quota?.limit || !quota.usage) return null;
  const bytes = Number(quota.limit) - Number(quota.usage);
  if (!Number.isFinite(bytes)) return null;
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(Math.max(0, bytes) / 1e9) + " GB disponíveis";
}

export function EditorDriveConnection() {
  const [drive, setDrive] = useState<DriveStatus | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(true);

  async function refresh() {
    setBusy(true);
    setStatus("");
    try { setDrive(await invoke("status")); }
    catch { setStatus("Não foi possível consultar o Google Drive."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      const url = new URL(window.location.href);
      const result = url.searchParams.get("editor_drive");
      if (result) {
        url.searchParams.delete("editor_drive");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
      try {
        const view = await invoke("status");
        if (!active) return;
        setDrive(view);
        if (result && result !== "connected") {
          setStatus(result === "cancelled" ? "Autorização cancelada." : "A autorização não foi concluída. Tente novamente.");
        }
      } catch {
        if (active) setStatus("Não foi possível consultar o Google Drive.");
      } finally {
        if (active) setBusy(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function start() {
    setBusy(true);
    setStatus("");
    try {
      const data = await invoke("start");
      const url = new URL(data.url);
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!base || url.origin !== new URL(base).origin || url.pathname !== "/functions/v1/editor-drive" ||
          !/^[A-Za-z0-9_-]{64}$/.test(url.searchParams.get("begin") ?? "")) throw new Error("Invalid URL");
      window.location.assign(url.href);
    } catch {
      setStatus("Não foi possível iniciar a autorização do Google Drive.");
      setBusy(false);
    }
  }

  const quota = formatQuota(drive?.quota);
  return <article className="rounded-xl border border-border bg-surface p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="font-semibold">Google Drive</h3>
        <p className="text-xs text-muted">{drive?.connected ? drive.email || "Conectado" :
          drive?.reconnect ? "Autorização expirada" : drive?.configured === false ? "Configuração pendente" : "Não conectado"}</p>
        {quota && <p className="text-xs text-muted">{quota}</p>}
      </div>
      {drive?.configured && <button type="button" className={button} disabled={busy} onClick={() => void start()}>
        {drive.connected || drive.reconnect ? "Reconectar" : "Conectar"}
      </button>}
      {!drive && !busy && <button type="button" className={button} onClick={() => void refresh()}>Tentar novamente</button>}
    </div>
    {status && <p className="mt-2 text-xs text-muted" role="status">{status}</p>}
  </article>;
}
