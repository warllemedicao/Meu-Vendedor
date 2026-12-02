export function remoteGrant(value: string | undefined, expiresAt: number | undefined, serverNow: number | undefined, elapsedMs = 0, monotonicNow = performance.now()) {
  if (!value || expiresAt === undefined || !Number.isSafeInteger(expiresAt) || serverNow === undefined || !Number.isFinite(serverNow) || !Number.isFinite(elapsedMs) || elapsedMs < 0 || !Number.isFinite(monotonicNow) || expiresAt <= serverNow || expiresAt > serverNow + 901 || (expiresAt - serverNow) * 1000 <= elapsedMs) {
    throw new Error("Acesso remoto expirado ou indisponível.");
  }

  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      url.pathname !== "/" || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.modal\.(?:host|run)$/.test(url.hostname) ||
      !url.searchParams.get("_modal_connect_token") || [...url.searchParams.keys()].length !== 1) {
    throw new Error("Endereço remoto inválido.");
  }

  const socket = new URL(url);
  socket.protocol = "wss:";
  socket.pathname = "/ws";
  return { url: url.href, socket: socket.href, expiresAt, deadlineMs: monotonicNow + (expiresAt - serverNow) * 1000 - elapsedMs };
}
