import { isShopeeReviewer, reviewRestriction } from "../_shared/shopee-review.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { importSyncedProductImage } from "../video-generation/_shared/product-image.ts";
import { VideoJobError } from "../video-generation/_shared/service.ts";
import { IntegrationError } from "../marketplace/_shared/shopee.ts";
import { readLimitedObject } from "../marketplace/_shared/http.ts";
import { normalizeProductFacts } from "./_shared/product-facts.ts";
import { analyzeCampaignImage } from "./_shared/content.ts";
import { analyzeFlowProduct } from "./_shared/flow-analysis.ts";
import { FlowRateLimitError } from "./_shared/flow-provedores.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const storage = db.storage.from("mv-video-assets");
const app = "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const busy = new Map<string, number>();
Deno.serve(async request => {
  const origin = request.headers.get("origin");
  const headers = { "Access-Control-Allow-Origin": origin === "http://localhost:3000" ? origin : app, "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info", "Access-Control-Allow-Methods": "POST,OPTIONS", "Cache-Control": "no-store", Vary: "Origin" };
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (origin && ![app, "http://localhost:3000"].includes(origin)) return reply({ error: { message: "Origem não permitida." } }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ error: { message: "Use POST." } }, 405);
  let owner: string | undefined; let locked = false;
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    const auth = token ? await db.auth.getUser(token) : null;
    const user = auth?.error ? null : auth?.data.user;
    if (!user) return reply({ error: { message: "Entre na conta para analisar a foto do produto." } }, 401);
    if (isShopeeReviewer(user.id)) return reply({ error: reviewRestriction }, 403);
    owner = user.id;
    if ((busy.get(owner) ?? 0) > Date.now()) return reply({ error: { message: "Aguarde a análise em andamento antes de enviar outra." } }, 429);
    busy.set(owner, Date.now() + 90000); locked = true;
    const body = await readLimitedObject(request, 12000);
    if (![6, 7, 8, 10].includes(Number(body.seconds)) || typeof body.notes !== "string" || body.notes.length > 1500) return reply({ error: { message: "Revise duração e detalhes do produto." } }, 400);
    let title = typeof body.title === "string" ? body.title.slice(0, 500) : "";
    let path = body.imagePath;
    const isOwnPhoto = (value: unknown): value is string =>
      typeof value === "string" && new RegExp(`^${owner}/inputs/[A-Za-z0-9._-]+\\.(jpg|jpeg|png|webp)$`).test(value);
    const additionalPaths = body.additionalImagePaths ?? [];
    if (!Array.isArray(additionalPaths) || additionalPaths.length > 2 || !additionalPaths.every(isOwnPhoto)) {
      return reply({ error: { message: "Selecione até duas fotos adicionais da sua conta." } }, 400);
    }
    const productId = body.productId;
    let product: { platform_id: string; image_url: string | null; title: string } | null = null;
    if (productId) {
      if (typeof productId !== "string" || !/^[a-f0-9-]{36}$/i.test(productId)) return reply({ error: { message: "Produto inválido." } }, 400);
      const result = await db.from("mv_products").select("platform_id,image_url,title").eq("id", productId).eq("user_id", owner).maybeSingle();
      product = result.data;
      if (result.error || !product) return reply({ error: { message: "Produto não encontrado nesta conta." } }, 404);
      title = product.title;
    }
    if (!title.trim()) return reply({ error: { message: "Selecione o produto para analisar." } }, 400);
    if (!path && product && typeof productId === "string") {
      const imported = await importSyncedProductImage(owner, productId, {
        findProduct: async () => ({ platformId: product!.platform_id, imageUrl: product!.image_url }),
        existing: async path => { const { data } = await storage.download(path); return data && data.size <= 10 * 1024 * 1024 ? new Uint8Array(await data.arrayBuffer()) : null; },
        upload: async (path, bytes, mime) => { const { error } = await storage.upload(path, bytes, { contentType: mime, upsert: false }); if (error) throw error; },
      }); path = imported.path;
    }
    if (!isOwnPhoto(path)) return reply({ error: { message: "Envie a foto do produto para a área privada da sua conta." } }, 400);
    const primary = await readPhoto(path, 10 * 1024 * 1024);
    const additional = await Promise.all([...new Set<string>(additionalPaths)].filter(item => item !== path).map(item => readPhoto(item, 2 * 1024 * 1024)));
    for (const [id, until] of busy) if (until < Date.now()) busy.delete(id);
    const providers = { gemini: Deno.env.get("PROD_CAMPANHA_GEMINI_API_KEY"), openrouter: Deno.env.get("OPENROUTER_API_KEY"), groq: Deno.env.get("GROQ_API_KEY") };
    const attempts: { host: string; status?: number; error?: string }[] = [];
    const trackedFetch: typeof fetch = async (url, options) => {
      const host = new URL(String(url)).hostname;
      try {
        const response = await fetch(url, options);
        attempts.push({ host, status: response.status });
        return response;
      } catch (error) {
        attempts.push({ host, error: error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "transport" });
        throw error;
      }
    };
    let content;
    try {
      if (product?.platform_id === "shopee" && Number(body.seconds) === 10 && body.flowAnalysis === true) {
        const context = body.productContext && typeof body.productContext === "object" ? body.productContext as Record<string, unknown> : {};
        const bounded = (value: unknown, limit: number) => typeof value === "string" ? value.slice(0, limit) : undefined;
        const { facts, conflicts } = normalizeProductFacts(context);
        content = await analyzeFlowProduct(title, primary, {
          mode: context.presentation === "presenter" ? "presenter" : "voiceover",
          presenterName: bounded(context.presenterName, 100),
          presenterIdentity: bounded(context.presenterIdentity, 600),
          presenterVoice: bounded(context.presenterVoice, 200),
        }, { writer: providers.groq, director: providers.gemini }, trackedFetch, { fatos: facts, conflitos: conflicts }, additional);
      } else content = await analyzeCampaignImage({ title, notes: body.notes, seconds: Number(body.seconds), ...primary, additional }, providers, trackedFetch);
    } catch (error) {
      console.warn(JSON.stringify({ event: "campaign_vision_unavailable", attempts, imageCount: 1 + additional.length }));
      const code = error instanceof Error ? error.message : "";
      if (error instanceof FlowRateLimitError) {
        const wait = error.retryAfter < 60 ? `${error.retryAfter} s` : `${Math.ceil(error.retryAfter / 60)} min`;
        return Response.json({ error: { message: `O provedor ${error.provider} atingiu o limite de requisições. Aguarde ${wait} antes de tentar novamente.` } },
          { status: 429, headers: { ...headers, "Retry-After": String(error.retryAfter), "Access-Control-Expose-Headers": "Retry-After" } });
      }
      if (code === "flow_speech_length" || code === "flow_speech_integrity") return reply({ error: { message: "A IA retornou uma fala ou direção incompatível. Confira ou escreva o roteiro manualmente." } }, 422);
      return reply({ error: { message: "As APIs de IA não conseguiram criar o roteiro inicial. Tente novamente ou escreva sua fala manualmente." } }, 503);
    }
    console.info(JSON.stringify({ event: "campaign_vision_ready", provider: content.provider, analyzer: "flowPrompt" in content ? "flow-two-stage" : "standard", imageCount: 1 + additional.length }));
    return reply({ ...content, imagePath: path });
  } catch (error) {
    if (error instanceof VideoJobError || error instanceof IntegrationError) return reply({ error: { message: error.message } }, error.status);
    return reply({ error: { message: "Não foi possível analisar a foto agora. Tente novamente ou revise o roteiro manualmente." } }, 503);
  } finally { if (locked && owner) busy.delete(owner); }
});

async function readPhoto(path: string, maxBytes: number) {
  const { data: image, error } = await storage.download(path);
  if (error || !image || image.size > maxBytes || image.size < 16) throw new VideoJobError(422, "invalid_reference", "Não foi possível carregar a foto privada do produto.");
  const bytes = new Uint8Array(await image.arrayBuffer());
  const mime = bytes[0] === 255 && bytes[1] === 216 ? "image/jpeg" : [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b) ? "image/png" : new TextDecoder().decode(bytes.slice(0,4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8,12)) === "WEBP" ? "image/webp" : null;
  if (!mime) throw new VideoJobError(422, "invalid_reference", "Use uma foto JPEG, PNG ou WebP válida.");
  return { bytes, mime };
}
