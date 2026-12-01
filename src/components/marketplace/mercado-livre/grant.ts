export function remoteGrant(value: string | undefined, expiresAt: number | undefined, now = Date.now() / 1000) {
  if (!value || expiresAt === undefined || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + 901) {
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
  return { url: url.href, socket: socket.href, expiresAt };
}
