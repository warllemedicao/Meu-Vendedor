const supabaseUrl = "https://jzchlrvxdaffnrgbvabv.supabase.co";

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function handleShopeeCatalogCache(request: Request, env: { MV_SUPABASE_PUBLISHABLE_KEY: string }) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return Response.json({ error: { code: "unauthorized", message: "Entre na sua conta do Meu Vendedor." } }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch {
    return Response.json({ error: { code: "invalid_json", message: "Requisição inválida." } }, { status: 400 });
  }
  if (body.action !== "browse_products") return Response.json({ error: { code: "invalid_action", message: "Operação não suportada neste cache." } }, { status: 400 });
  const auth = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, apikey: env.MV_SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(5000),
  });
  if (!auth.ok) return Response.json({ error: { code: "unauthorized", message: "Sua sessão expirou." } }, { status: 401 });
  const user = await auth.json() as { id?: string; app_metadata?: { purpose?: string } };
  if (!user.id) return Response.json({ error: { code: "unauthorized", message: "Sessão inválida." } }, { status: 401 });
  // Normalize field order while keeping every parameter forwarded to the provider.
  const scope = JSON.stringify([user.id, token, Object.entries(body).sort(([a], [b]) => a.localeCompare(b))]);
  const cacheKey = new Request(new URL(`/__shopee_cache/v2/${await sha256(scope)}`, request.url));
  const cache = (caches as unknown as { default?: Cache }).default;
  // A continuation belongs to a specific browse traversal. Never reuse it at the edge.
  const cacheable = user.app_metadata?.purpose !== "shopee_product_review" && !body.cursor && (body.page === undefined || body.page === 1);
  const cached = cacheable ? await cache?.match(cacheKey).catch(() => undefined) : undefined;
  if (cached && Number(cached.headers.get("X-Shopee-Expires")) > Date.now()) {
    const response = new Response(cached.body, cached);
    response.headers.delete("X-Shopee-Expires");
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Meu-Vendedor-Cache", "hit");
    return response;
  }
  const upstream = await fetch(`${supabaseUrl}/functions/v1/marketplace`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.MV_SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...body, platform: "shopee" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!upstream.ok) {
    return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
  }
  const bytes = await upstream.arrayBuffer();
  const cloned = new Response(bytes, {
    status: upstream.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", "X-Meu-Vendedor-Cache": "miss" },
  });
  const ttl = 15;
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  if (cacheable && !payload.catalogPartial && !payload.searchFallback) {
    await cache?.put(cacheKey, new Response(bytes, {
      status: cloned.status,
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}`,
        "X-Shopee-Expires": String(Date.now() + ttl * 1000) },
    })).catch(() => {});
  }
  return cloned;
}
