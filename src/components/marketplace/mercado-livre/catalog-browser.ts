const extensionId = "ccnhieaanjejflfpfkmpnbpmcfeiljjl";

export type CollectorMode = "auto" | "pc" | "modal";

const modeKey = (userId: string) => `mercado-livre:collector:${userId}`;

export function collectorMode(userId: string): CollectorMode {
  try {
    const value = window.localStorage.getItem(modeKey(userId));
    return value === "pc" || value === "modal" ? value : "auto";
  } catch {
    return "auto";
  }
}

export function saveCollectorMode(userId: string, mode: CollectorMode) {
  window.localStorage.setItem(modeKey(userId), mode);
}

type ExtensionReply = {
  ready?: boolean;
  version?: string;
  protocol?: number;
  pagination?: boolean;
  accepted?: boolean;
  expired?: boolean;
  result?: unknown;
};

type ChromeRuntime = {
  lastError?: { message?: string };
  sendMessage?: (id: string, message: object, callback: (reply?: ExtensionReply) => void) => void;
};

type CatalogAction =
  | {action: "refresh_catalog"; pending_image_ids?: string[]}
  | {action: "catalog_page"; cursor: string}
  | {action: "search_catalog"; query: string}
  | {action: "generate_link"; source_id: string};

function contactExtension(message: object, timeout = 900): Promise<ExtensionReply | undefined> {
  const runtime = (window as Window & {chrome?: { runtime?: ChromeRuntime }}).chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeout);
    try {
      runtime.sendMessage?.(extensionId, message, (reply) => {
        window.clearTimeout(timer);
        resolve(runtime.lastError ? undefined : reply);
      });
    } catch {
      window.clearTimeout(timer);
      resolve(undefined);
    }
  });
}

let desktopSeen = false;
let pendingProbe: Promise<ExtensionReply | undefined> | undefined;
async function desktopCatalog() {
  if (pendingProbe) return pendingProbe;
  pendingProbe = (async () => {
    for (const timeout of [1500, 3000, 4500]) {
      const response = await contactExtension({type: "catalog_pc_ping"}, timeout);
      if (response?.ready === true && response.protocol === 1) {
        desktopSeen = true;
        return response;
      }
      if (!(window as Window & {chrome?: {runtime?: ChromeRuntime}}).chrome?.runtime?.sendMessage) break;
    }
    return undefined;
  })();
  try { return await pendingProbe; } finally { pendingProbe = undefined; }
}

export async function shouldKeepModalRunning(userId: string) {
  const mode = collectorMode(userId);
  if (mode !== "auto") return mode === "modal";
  return !(await desktopCatalog()) && !desktopSeen && collectorMode(userId) === "auto";
}

export async function desktopPaginationAvailable(userId: string) {
  return collectorMode(userId) !== "modal" && (await desktopCatalog())?.pagination === true;
}

export async function requestCatalogBrowser(
  base: string, accessToken: string, payload: CatalogAction, signal: AbortSignal, userId: string,
) {
  function request(body: object) {
    return fetch(`${base}/functions/v1/vitrine-private-catalog`, {
      method: "POST", redirect: "error", cache: "no-store", signal,
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }

  const mode = collectorMode(userId);
  const desktop = mode === "modal" ? undefined : await desktopCatalog();
  signal.throwIfAborted();
  if (!desktop && (mode === "pc" || (mode === "auto" && desktopSeen))) {
    return Response.json({error: "A extensão PC não respondeu. Confira se ela está ativa no Chrome.", code: "pc_extension_unavailable"}, {status: 409});
  }
  if (payload.action === "catalog_page" && !desktop?.pagination) {
    return Response.json({error: "Atualize a extensão do Chrome para continuar pela Central.", code: "pc_pagination_unavailable"},
      {status: 409});
  }
  if (!desktop) return request(payload);
  const operation = payload.action === "refresh_catalog" && desktop.pagination ? "catalog_page" : payload.action;
  const begin = await request({...payload, action: "catalog_pc_begin", operation});
  if (!begin.ok) return begin;
  const permission = await begin.clone().json();
  if (!permission?.job) return begin;

  const {job, proof} = permission;
  signal.throwIfAborted();
  const started = await contactExtension({...job, type: "catalog_pc_start"}, 4_000);
  let result: unknown = {status: "extension_unavailable"};
  if (started?.accepted !== false) {
    const deadline = Date.now() + 47_000;
    if (started?.accepted) result = {status: "central_unavailable"};
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const status = await contactExtension({type: "catalog_pc_status", id: job.id});
      if (status?.result) {
        result = status.result;
        break;
      }
      if (status?.expired) {
        if (started?.accepted) break;
        // The worker may still be preparing the dedicated tab after the reply timed out.
        if (Date.now() >= deadline - 39_000) break;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 650));
    }
  }
  if (!started && (result as {status?: string})?.status === "extension_unavailable") {
    // A lost response can leave a live operation. Let its bounded lock expire.
    throw new Error("O Chrome não confirmou o recebimento. Aguarde antes de tentar novamente.");
  }

  const completed = await request({...payload, action: "catalog_pc_complete", operation, id: job.id, proof, result,
    ...(operation === "catalog_page" ? {offset: job.offset} : {})});
  if (completed.ok && (operation === "refresh_catalog" || operation === "catalog_page")) {
    const saved = await completed.clone().json().catch(() => null);
    if (Array.isArray(saved?.image_ack_ids) && saved.image_ack_ids.length) {
      void contactExtension({type: "catalog_pc_ack_photos", id: job.id, ids: saved.image_ack_ids});
    }
  }
  return completed;
}
