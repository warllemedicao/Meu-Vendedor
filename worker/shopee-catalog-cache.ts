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
  const user = await auth.json() as { id?: string };
  if (!user.id) return Response.json({ error: { code: "unauthorized", message: "Sessão inválida." } }, { status: 401 });
  const scope = JSON.stringify({
    userId: user.id,
    connectionId: typeof body.connectionId === "string" ? body.connectionId : null,
    keyword: typeof body.keyword === "string" ? body.keyword.slice(0, 120) : "",
    sort: body.sort,
    category: body.category,
    filters: { singlePhoto: body.singlePhoto, description: body.description, technical: body.technical },
    cursor: body.cursor ?? null,
    page: body.page ?? 1,
  });
  const syntheticUrl = `https://cache.local/shopee/catalog/${await sha256(scope)}`;
  const cache = (caches as unknown as { default: Cache }).default;
  const cached = await cache.match(new Request(syntheticUrl, { method: "GET" }));
  if (cached) {
    const response = new Response(cached.body, cached);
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
  await cache.put(new Request(syntheticUrl, { method: "GET" }), new Response(bytes, {
    status: cloned.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "s-maxage=300, private" },
  }));
  return cloned;
}
