import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { IntegrationError, validateCredentials, fetchShopeeSyncBatch, initialSyncCursor, type ShopeeCredentials, generateShopeeLink, fetchShopeePage, validateBrowseQuery } from "./_shared/shopee.ts";
import { fetchOffers, fetchPerformance, reportPeriod, summarizeConversions } from "./_shared/shopee-insights.ts";
import { readLimitedObject } from "./_shared/http.ts";
import { encryptionKey, encryptCredentials, decryptCredentials, secretMatches } from "./_shared/credentials.ts";
import { discoveryOptions, fetchDiscoveryPage, matchesShopeeName } from "./_shared/ranked-browse.ts";
import { approvedPhoto } from "../product-gallery/gallery.ts";
import { catalogOptions, matchesKnownPhotos, verifyCatalogOffers } from "./_shared/catalog-search.ts";
import { shopeeListingIdentity } from "./_shared/shopee.ts";
import { isShopeeReviewer, reviewRestriction, type ReviewConnection } from "../_shared/shopee-review.ts";
import { cardContents, discoverCatalog } from "../_shared/shopee-storage/reader.ts";
import { publicConnectionStatus } from "./_shared/status.ts";
import { decodeCatalogCursor, encodeCatalogCursor, paginateCatalog } from "./_shared/catalog-pagination.ts";

type Connection = { id:string;user_id:string;platform_id:string;status:"connected"|"error"|"disconnected";last_sync_at:string|null;last_error_code:string|null;sync_scope:string };
const appUrl = "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev";
const origins = new Set([appUrl,"http://localhost:3000"]);
const db = createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
function checked<T>(result:{data:T;error:unknown}):T {
  if(result.error)throw new IntegrationError("storage_error","Não foi possível salvar ou consultar os dados. Tente novamente.",500);
  return result.data;
}
async function getConnection(userId:string):Promise<Connection|null> {
  return checked(await db.from("mv_connections").select("id,user_id,platform_id,status,last_sync_at,last_error_code,sync_scope").eq("user_id",userId).eq("platform_id","shopee").maybeSingle()) as Connection|null;
}
async function connectionStatus(userId:string) {
  const connection=await getConnection(userId);
  if(!connection)return publicConnectionStatus(null,false);
  const secret=checked(await db.from("mv_connection_secrets").select("connection_id").eq("connection_id",connection.id).maybeSingle());
  return publicConnectionStatus(connection,Boolean(secret));
}
async function reviewConnection(userId: string) {
  const access = checked(await db.rpc("mv_shopee_review_context", { p_user_id: userId }).maybeSingle()) as ReviewConnection | null;
  return access;
}

async function consumeReviewQuota(userId: string, operation: "browse" | "offers" | "link") {
  if (!checked(await db.rpc("mv_shopee_review_consume", { p_user_id: userId, p_operation: operation }))) {
    throw new IntegrationError("review_quota", "O limite diário desta operação na conta de avaliação foi atingido.", 429);
  }
}

async function credentialsFor(connectionId:string,userId:string,key:CryptoKey) {
  const row=checked(await db.from("mv_connection_secrets").select("encrypted_value").eq("connection_id",connectionId).single());
  try{if(!row)throw new Error("missing_credentials");return validateCredentials(await decryptCredentials(row.encrypted_value,key,userId));}
  catch{throw new IntegrationError("credentials_unavailable","Reconecte a conta Shopee para atualizar suas credenciais.",409);}
}
async function cardContent(userId: string, connectionId: string, ids: string[], review?: ReviewConnection) {
  try {
    const access = review ?? (isShopeeReviewer(userId) ? await reviewConnection(userId) : undefined);
    if (isShopeeReviewer(userId) && access?.review_connection_id !== connectionId) return { byId: new Map<string, Awaited<ReturnType<typeof cardContents>>[number]>(), partial: false };
    const data = await cardContents(access?.source_connection_id ?? connectionId, ids);
    return { byId: new Map(data.map(row => [row.external_id, row])), partial: false };
  } catch {
    return { byId: new Map<string, Awaited<ReturnType<typeof cardContents>>[number]>(), partial: true };
  }
}
async function favoriteContent(userId: string, body: Record<string, unknown>) {
  const connection = await getConnection(userId);
  if (!connection || !Array.isArray(body.ids)) return { content: [] };
  const ids = body.ids.filter((id): id is string => typeof id === "string" && /^\d{1,20}:\d{1,20}$/.test(id)).slice(0, 1000);
  const { byId, partial } = await cardContent(userId, connection.id, ids);
  if (partial) throw new IntegrationError("storage_error", "Não foi possível buscar os detalhes dos favoritos.");
  return { content: [...byId.values()] };
}

const browseCache = new Map<string, { expires: number; pending: Promise<unknown> }>();
async function browse(userId: string, body: Record<string, unknown>, review?: ReviewConnection) {
  const options = catalogOptions(body);
  const query = validateBrowseQuery(options.priority || options.active && body.category !== undefined && body.sort === "recommended" ? { ...body, sort: "sales" } : body);
  const suppliedCursor = decodeCatalogCursor(body.cursor);
  if (body.cursor !== undefined && !suppliedCursor) throw new IntegrationError("invalid_query", "O cursor desta página é inválido.", 400);
  const exact = shopeeListingIdentity(query.keyword);
  const discovery = options.active && body.category !== undefined && !exact ? discoveryOptions(body, query.page) : null;
  const catalogAfter = discovery ? body.catalogAfter : undefined;
  if (catalogAfter !== undefined && catalogAfter !== null &&
      (typeof catalogAfter !== "string" || !/^\d{1,20}:\d{1,20}$/.test(catalogAfter))) {
    throw new IntegrationError("invalid_query", "A página do catálogo complementar é inválida.", 400);
  }
  const providerExhausted = discovery && query.page > 1 &&
    (body.providerExhausted === true || discovery.categoryIds.length > 0 && !discovery.matchIds.length);
  const connection = await getConnection(userId);
  if (!connection || review && connection.id !== review.review_connection_id) throw new IntegrationError("not_connected", "Conecte sua conta Shopee para consultar os produtos.", 409);
  const cacheKey = JSON.stringify([userId, connection.id, query, options, discovery, catalogAfter, providerExhausted, suppliedCursor, review?.source_connection_id]);
  const cached = browseCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.pending;
  const pending = (async () => {
    const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
    if (review) await consumeReviewQuota(userId, "browse");
    const credentials = await credentialsFor(review?.source_connection_id ?? connection.id, review?.source_user_id ?? userId, key);
    const catalogOnly = !discovery && options.filtered && options.photoMode !== "single" && !exact;
    const discoverySupplement = discovery && catalogAfter !== null;
    const discover = Boolean(discoverySupplement) || !discovery && options.active && !exact &&
      (catalogOnly || options.priority || Boolean(query.keyword)) &&
      (options.photoMode !== "single" || Boolean(query.keyword));
    let generalUnavailable = false;
    let nextMatchIds: number[] | undefined;
    const providerQuery = suppliedCursor ? { ...query, page: suppliedCursor.providerPage } : query;
    let general = catalogOnly || providerExhausted ? null : await (discovery
      ? fetchDiscoveryPage(credentials, providerQuery, discovery).then(result => {
        if (discovery.matchIds.length) nextMatchIds = result.nextMatchIds;
        return result;
      })
      : fetchShopeePage(credentials, providerQuery)).catch(error => {
      if (!discover || discovery && (!query.keyword || !(error instanceof IntegrationError) ||
        !["provider_system_error", "provider_rejected"].includes(error.code))) throw error;
      generalUnavailable = true;
      return null;
    });
    const providerSource = [...(suppliedCursor?.withheld ?? []), ...(general?.products ?? [])] as NonNullable<typeof general>["products"];
    let providerNext = suppliedCursor?.providerPage ?? providerQuery.page;
    let providerHasMore = Boolean(general?.hasNextPage);
    if (!discovery && general && providerSource.length < 40) {
      const seen = new Set(providerSource.map(row => row.external_id));
      for (let attempt = 0; attempt < 50 && providerSource.length < 40 && providerHasMore; attempt++) {
        providerNext++;
        const extra = await fetchShopeePage(credentials, { ...providerQuery, page: providerNext }).catch(() => {
          generalUnavailable = true;
          return null;
        });
        if (!extra) break;
        for (const row of extra.products) if (!seen.has(row.external_id)) { seen.add(row.external_id); providerSource.push(row); }
        providerHasMore = extra.hasNextPage;
      }
      general = { ...general, products: providerSource, hasNextPage: providerHasMore };
    }
    // Paint eligible official offers first. Supplemental verification stays
    // on the continuation, where it can still exclude duplicate identities.
    const earlyMetadata = discovery && query.page === 1 && !query.keyword &&
      !options.description && !options.technical && !options.priority && general?.products.length
      ? await cardContent(userId, connection.id, general.products.map(product => product.external_id), review)
      : null;
    const showNativeFirst = earlyMetadata && !earlyMetadata.partial && general?.products.some(product =>
      matchesKnownPhotos(options.photoMode, earlyMetadata.byId.get(product.external_id)?.images ??
        Number(Boolean(approvedPhoto(product.image_url)))));
    const candidatesPerPage = 40;
    let catalogNext = Boolean(showNativeFirst);
    let nextCatalogAfter: string | null | undefined = showNativeFirst ? "0:0" : discovery ? null : undefined;
    let catalogPartial = false;
    const indexedMatches = new Set<string>();
    let verified: Awaited<ReturnType<typeof verifyCatalogOffers>> = [];
    if (discover && !showNativeFirst) {
      try {
        const found = await discoverCatalog(review?.source_connection_id ?? connection.id, {
          term: query.keyword, categories: discovery?.categoryIds ?? [],
          photoMode: options.photoMode ?? (options.photos ? "multiple" : null),
          description: options.description, technical: options.technical,
          after: catalogAfter as string | null | undefined,
          offset: catalogAfter === undefined ? (query.page - 1) * candidatesPerPage : 0,
          limit: candidatesPerPage + 1,
        });
        catalogNext = found.length > candidatesPerPage;
        const seen = new Set(general?.products.map(product => product.external_id));
        const candidates = found.slice(0, candidatesPerPage);
        if (query.keyword) for (const product of candidates) indexedMatches.add(`${product.shop_id}:${product.item_id}`);
        verified = await verifyCatalogOffers(credentials, candidates
          .filter(product => !seen.has(`${product.shop_id}:${product.item_id}`)));
        if (discovery) {
          for (const product of verified) indexedMatches.add(product.external_id);
          const last = candidates.at(-1);
          if (catalogNext && last) nextCatalogAfter = `${last.shop_id}:${last.item_id}`;
        }
      } catch (error) {
        if (catalogOnly) {
          general = await fetchShopeePage(credentials, query);
        } else if (generalUnavailable && !providerExhausted) throw error;
        catalogPartial = true;
        console.warn(JSON.stringify({ event: "shopee_browse_catalog_partial", code: error instanceof IntegrationError ? error.code : "unexpected" }));
      }
    }
    const order = new Map((discovery ? [...(general?.products ?? []), ...verified] : [...verified, ...(general?.products ?? [])]).map(product => [product.external_id, product]));
    const offers = [...order.values()].filter(product =>
      !query.keyword || exact || matchesShopeeName(product.title, query.keyword));
    if (!discovery && discover && !options.priority) offers.sort((a,b) => {
      if (query.sort === "price") return (a.price_min ?? a.price_max ?? Infinity) - (b.price_min ?? b.price_max ?? Infinity);
      if (query.sort === "commission") return (b.commission_rate ?? -1) - (a.commission_rate ?? -1);
      const left=BigInt(a.sales ?? "0"), right=BigInt(b.sales ?? "0");
      return left === right ? 0 : left > right ? -1 : 1;
    });
    const syncedAt = new Date().toISOString();
    const metadata = earlyMetadata && !verified.length
      ? earlyMetadata : await cardContent(userId, connection.id, offers.map(row => row.external_id), review);
    catalogPartial ||= metadata.partial;
    const enriched = offers.map(row => {
      const content = metadata.byId.get(row.external_id);
      const knownImages = content?.images ?? Number(Boolean(approvedPhoto(row.image_url)));
      return { ...row, content: content ?? (options.photoMode ? {
        external_id: row.external_id, images: knownImages, additional: false, description: false,
        technical: false, original_price: null, promotional_price: null,
      } : undefined), from_catalog: indexedMatches.has(row.external_id) };
    });
    if (!discovery && options.priority) enriched.sort((a,b) => (b.content?.images ?? 0) - (a.content?.images ?? 0) ||
      Number(Boolean(b.content?.description)) - Number(Boolean(a.content?.description)));
    const canShowOfficialOffers = catalogPartial && !options.description && !options.technical;
    const filtered = enriched.filter(row => (canShowOfficialOffers || matchesKnownPhotos(options.photoMode, row.content?.images ?? 0) &&
      (options.photoMode || !options.photos || row.content?.additional)) &&
      (!options.description || row.content?.description) && (!options.technical || row.content?.technical));
    const eligibleIds = new Set(filtered.map(row => row.external_id));
    const eligible = filtered.filter(row => eligibleIds.has(row.external_id)).map(row => ({
      id: row.external_id,
      ...row,
      user_id: userId,
      connection_id: connection.id,
      platform_id: "shopee",
      synced_at: syncedAt,
      in_latest_sync: false,
      content: row.content,
      from_catalog: row.from_catalog,
    }));
    const visualPage = paginateCatalog(eligible, {
      providerPage: providerNext,
      catalogAfter: nextCatalogAfter,
      withheld: suppliedCursor?.withheld ?? [],
    }, 40, Boolean(general?.hasNextPage || catalogNext));
    const nextCursor = encodeCatalogCursor({ ...visualPage.cursor, providerPage: visualPage.cursor.providerPage });
    return { products: visualPage.products, page: query.page, hasNextPage: visualPage.hasNextPage,
      nextMatchIds: nextMatchIds ?? (discovery?.categoryIds.length ? [] : undefined),
      catalogAfter: visualPage.cursor.catalogAfter ?? nextCatalogAfter, nextCursor,
      providerExhausted: discovery ? !general?.hasNextPage : undefined,
      searchFallback: generalUnavailable || Boolean(general?.searchFallback), catalogPartial, fetchedAt: syncedAt };
  })();
  for (const [id, entry] of browseCache) if (entry.expires <= Date.now()) browseCache.delete(id);
  if (browseCache.size >= 256) browseCache.delete(browseCache.keys().next().value!);
  browseCache.set(cacheKey, { expires: Date.now() + 15000, pending });
  try { return await pending; } catch (error) { browseCache.delete(cacheKey); throw error; }
}
async function perform(action:string,userId:string,body:Record<string,unknown>, enrollFeed = false, review?: ReviewConnection) {
  const lockId=crypto.randomUUID();
  const acquired=checked(await db.rpc("mv_acquire_connector_lock",{p_user_id:userId,p_lock_id:lockId}));
  if(!acquired)throw new IntegrationError("operation_busy","Existe uma operação em andamento ou muito recente. Aguarde alguns segundos.",429);
  const started=new Date().toISOString();let connection:Connection|null=null;
  try {
    connection=await getConnection(userId);
    if(action==="disconnect") {
      if(connection)checked(await db.from("mv_connections").delete().eq("id",connection.id).eq("user_id",userId));
      return {disconnected:true,message:"Conexão e credenciais removidas do Meu Vendedor. A revogação da chave na Shopee é feita no portal oficial."};
    }
    const key=await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
    if (action === "open_product") {
      const externalId = typeof body.externalId === "string" ? body.externalId :
        typeof body.product === "object" && body.product && typeof (body.product as Record<string, unknown>).external_id === "string"
          ? (body.product as Record<string, unknown>).external_id as string : "";
      const shopItem = /^(\d{1,20}):(\d{1,20})$/.exec(externalId);
      if (!shopItem) {
        throw new IntegrationError("invalid_product", "Produto inválido.", 400);
      }
      const credentials = review
        ? await credentialsFor(review.source_connection_id, review.source_user_id, key)
        : await credentialsFor(connection!.id, userId, key);
      const keyword = `https://shopee.com.br/product/${shopItem[1]}/${shopItem[2]}`;
      const official = await fetchShopeePage(credentials, { page: 1, keyword, sort: "sales" });
      const product = official.products.find(row => row.external_id === externalId);
      if (!product) throw new IntegrationError("product_not_found", "Produto não encontrado na oferta atual da Shopee.", 404);
      const targetConnection = review?.review_connection_id ?? connection!.id;
      const row = checked(await db.from("mv_products").upsert({
        connection_id: targetConnection,
        user_id: userId,
        platform_id: "shopee",
        external_id: externalId,
        shop_id: shopItem[1],
        item_id: shopItem[2],
        title: product.title,
        shop_name: product.shop_name,
        image_url: product.image_url,
        product_url: product.product_url,
        price_min: product.price_min,
        price_max: product.price_max,
        commission_rate: product.commission_rate,
        commission_estimate: product.commission_estimate,
        sales: product.sales,
        rating: product.rating,
        discount_percent: product.discount_percent,
        offer_ends_at: product.offer_ends_at,
        synced_at: new Date().toISOString(),
        in_latest_sync: false,
      }, { onConflict: "connection_id,external_id" }).select("id").single());
      if (!row) throw new IntegrationError("storage_error", "Não foi possível preparar o produto.", 500);
      return { id: row.id };
    }
    if (action === "connect" || action === "sync") {
      const connecting = action === "connect";
      if (!connecting && !connection) throw new IntegrationError("not_connected", "Conecte sua conta Shopee antes de continuar.", 409);
      const credentials = connecting ? validateCredentials(body) : await credentialsFor(connection!.id, userId, key);
      const progress = connecting ? null : checked(await db.from("mv_shopee_catalog_progress")
        .select("next_page,page_size,page_signature").eq("connection_id", connection!.id).maybeSingle());
      const cursor = progress ? { page: progress.next_page, limit: progress.page_size, previous: progress.page_signature } : initialSyncCursor;
      const batch = await fetchShopeeSyncBatch(credentials, cursor, fetch, connecting ? 1 : 5);
      const connectionId = checked(await db.rpc("mv_save_shopee_catalog_batch", {
        p_user_id: userId, p_lock_id: lockId, p_products: batch.products,
        p_credentials: connecting ? await encryptCredentials(credentials, key, userId) : null,
        p_next_page: batch.cursor?.page ?? null, p_page_size: batch.cursor?.limit ?? null,
        p_page_signature: batch.cursor?.previous ?? null, p_started_at: started,
      }));
      if (enrollFeed) {
        const { error } = await db.from("mv_shopee_feed_sync").upsert({ connection_id: connectionId }, {
          onConflict: "connection_id", ignoreDuplicates: true,
        });
        if (error) console.warn("shopee_feed_enrollment_failed");
      }
      console.info(JSON.stringify({ event: "shopee_catalog_batch", page: cursor.page, pageSize: batch.pageSize,
        pages: batch.pages, distinct: batch.products.length, hasNextPage: Boolean(batch.cursor), repeated: batch.repeated, elapsedMs: Date.now() - Date.parse(started) }));
      return { connectionId, productsCount: batch.products.length, syncedAt: new Date().toISOString() };
    }
    if (!connection) throw new IntegrationError("not_connected", "Conecte sua conta Shopee antes de continuar.", 409);
    const credentials = await credentialsFor(review?.source_connection_id ?? connection.id, review?.source_user_id ?? userId, key);
    if(action==="generate_link") {
      if(typeof body.productId!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.productId))throw new IntegrationError("invalid_product","Selecione um produto válido.",400);
      const product=checked(await db.from("mv_products").select("id,title,product_url,offer_ends_at,synced_at,in_latest_sync").eq("id",body.productId).eq("connection_id",connection.id).eq("user_id",userId).maybeSingle());
      if(!product || review && connection.id !== review.review_connection_id)throw new IntegrationError("product_not_found","Produto não encontrado na sua conta.",404);
      if(Date.parse(product.synced_at)<Date.now()-3600000)throw new IntegrationError("stale_product","Atualize os produtos antes de gerar este link.",409);
      if(product.offer_ends_at && Date.parse(product.offer_ends_at)<=Date.now())throw new IntegrationError("offer_expired","Esta oferta expirou. Atualize a lista de produtos.",409);
      if (review) await consumeReviewQuota(userId, "link");
      const url=await generateShopeeLink(credentials,product.product_url);
      return checked(await db.rpc("mv_save_generated_link",{p_user_id:userId,p_lock_id:lockId,p_product_id:product.id,p_url:url}));
    }
    throw new IntegrationError("invalid_action","Operação inválida.",400);
  } catch(error) {
    if(connection && action==="sync") {
      const code=error instanceof IntegrationError?error.code:"internal_error";
      // Não guardar respostas brutas, credenciais ou dados pessoais em erros/logs.
      await db.from("mv_connections").update({last_error_code:code,...(code==="provider_rejected"?{status:"error"}:{})}).eq("id",connection.id).eq("user_id",userId);
      await db.from("mv_sync_runs").insert({connection_id:connection.id,user_id:userId,status:"failed",error_code:code,started_at:started});
    }
    throw error;
  } finally { await db.rpc("mv_release_connector_lock",{p_user_id:userId,p_lock_id:lockId}); }
}
Deno.serve(async(request:Request) => {
  const origin=request.headers.get("Origin");
  const cors={"Access-Control-Allow-Origin":origin&&origins.has(origin)?origin:appUrl,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"private, no-store","CDN-Cache-Control":"private, no-store"};
  const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:cors});
  if(origin && !origins.has(origin))return reply({error:{code:"origin_denied",message:"Origem não permitida."}},403);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(request.method!=="POST")return reply({error:{code:"method_not_allowed",message:"Use POST."}},405);
  try {
    if(await secretMatches(request.headers.get("x-mv-job-token"),Deno.env.get("MV_SYNC_JOB_TOKEN")??"")) {
      const removed = checked(await db.rpc("mv_shopee_trim_offer_cache"));
      return reply({ processed: 0, results: [], expiredOffersRemoved: removed });
    }
    const token=request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if(!token)throw new IntegrationError("unauthorized","Entre na sua conta do Meu Vendedor.",401);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error || !user)throw new IntegrationError("unauthorized","Sua sessão expirou. Entre novamente.",401);
    const body=await readLimitedObject(request);
    if(body.platform!=="shopee")throw new IntegrationError("not_implemented","Esta plataforma ainda depende de integração e liberação próprias.",400);
    if(!["connect","sync","disconnect","generate_link","open_product","browse_products","status","shopee_offers","shopee_performance","shopee_card_content"].includes(String(body.action)))throw new IntegrationError("invalid_action","Operação inválida.",400);
    if (isShopeeReviewer(user.id)) {
      if (["connect", "disconnect", "sync"].includes(String(body.action))) {
        throw new IntegrationError(reviewRestriction.code, reviewRestriction.message, 403);
      }
      if (body.action === "shopee_performance") {
        const { start, end } = reportPeriod(body);
        return reply({ ...summarizeConversions([], start, end), partial: false });
      }
      if (body.action === "shopee_card_content") return reply(await favoriteContent(user.id, body));
      const review = await reviewConnection(user.id);
      if (body.action === "status") {
        if (!review) return reply(publicConnectionStatus(null, false));
        return reply({
          ...publicConnectionStatus({ status: "connected", last_sync_at: null, last_error_code: null, sync_scope: "Avaliação Shopee" }, false),
          connectionId: review.review_connection_id,
        });
      }
      if (!review) throw new IntegrationError("review_not_configured", "A conexão Shopee desta avaliação ainda não foi habilitada.", 409);
      if (body.action === "browse_products") return reply(await browse(user.id, body, review));
      if (body.action === "open_product") return reply(await perform("open_product", user.id, body, false, review));
      if (body.action === "shopee_offers") {
        await consumeReviewQuota(user.id, "offers");
        const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
        const credentials = await credentialsFor(review.source_connection_id, review.source_user_id, key);
        return reply(await fetchOffers(credentials, body));
      }
      if (body.action === "generate_link") return reply(await perform("generate_link", user.id, body, false, review));
      throw new IntegrationError(reviewRestriction.code, reviewRestriction.message, 403);
    }
    if(body.action === "status") return reply(await connectionStatus(user.id));
    if(body.action === "shopee_card_content") return reply(await favoriteContent(user.id, body));
    if(body.action === "browse_products") return reply(await browse(user.id, body));
    if(body.action === "open_product") return reply(await perform("open_product",user.id,body,false));
    if (body.action === "shopee_offers" || body.action === "shopee_performance") {
      const connection = await getConnection(user.id);
      if (!connection) throw new IntegrationError("not_connected", "Conecte sua conta Shopee.", 409);
      const key = await encryptionKey(Deno.env.get("MV_CREDENTIAL_ENCRYPTION_KEY") ?? "");
      const credentials: ShopeeCredentials = await credentialsFor(connection.id, user.id, key);
      return reply(await (body.action === "shopee_offers" ? fetchOffers(credentials, body) : fetchPerformance(credentials, body)));
    }
    return reply(await perform(String(body.action),user.id,body,true));
  } catch(error) {
    if(error instanceof IntegrationError)return reply({error:{code:error.code,message:error.message}},error.status);
    const id=crypto.randomUUID();console.error(JSON.stringify({code:"internal_error",correlationId:id}));
    return reply({error:{code:"internal_error",message:"Não foi possível concluir a operação. Tente novamente.",correlationId:id}},500);
  }
});
