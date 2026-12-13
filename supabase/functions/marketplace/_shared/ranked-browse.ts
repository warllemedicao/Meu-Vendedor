import { shopeeCategories, type ShopeeCategory } from "./shopee-categories.ts";
import { BROWSE_QUERY, IntegrationError, normalizeProduct, shopeeRequest, type ShopeeBrowseQuery, type ShopeeCredentials, type SyncedProduct } from "./shopee.ts";

const providerLimit = 20;
const providerPages = 6;

export function rankedOptions(body: Record<string, unknown>) {
  const category = body.category;
  if (typeof category !== "string" || !Object.hasOwn(shopeeCategories, category)) {
    throw new IntegrationError("invalid_query", "Selecione uma categoria válida da Shopee.", 400);
  }
  const categoryIds: readonly number[] = shopeeCategories[category as ShopeeCategory];
  return { categoryIds };
}

export function compareRank(left: SyncedProduct, right: SyncedProduct, sort: ShopeeBrowseQuery["sort"]) {
  if (sort === "price") return (left.price_min ?? Infinity) - (right.price_min ?? Infinity);
  if (sort === "commission") return (right.commission_rate ?? -1) - (left.commission_rate ?? -1);
  const a = BigInt(left.sales ?? "0"), b = BigInt(right.sales ?? "0");
  return a === b ? 0 : a > b ? -1 : 1;
}

function categoryQueryError(error: unknown) {
  return error instanceof IntegrationError && ["provider_system_error", "provider_rejected"].includes(error.code);
}

export async function fetchRankedShopeePage(
  credentials: ShopeeCredentials,
  query: ShopeeBrowseQuery,
  { categoryIds }: ReturnType<typeof rankedOptions>,
  fetcher: typeof fetch = fetch,
) {
  const sortType = query.sort === "price" ? 4 : query.sort === "commission" ? 5 : 2;
  const scope = new Set(categoryIds.map(String));
  let global = categoryIds.length !== 1;
  let searchFallback = Boolean(query.keyword && query.fallback);

  async function read(page: number) {
    const source = !global
      ? BROWSE_QUERY.replace("productOfferV2(", `productOfferV2(productCatId:${categoryIds[0]},`)
      : scope.size ? BROWSE_QUERY.replace("nodes{", "nodes{productCatIds ") : BROWSE_QUERY;
    const data = await shopeeRequest(credentials, source, {
      page, limit: providerLimit, keyword: searchFallback ? "" : query.keyword, sortType,
    }, fetcher);
    const result = data.productOfferV2 as { nodes?: Record<string, unknown>[]; pageInfo?: { hasNextPage?: boolean } } | undefined;
    if (!Array.isArray(result?.nodes) || result.nodes.length > providerLimit || typeof result.pageInfo?.hasNextPage !== "boolean") {
      throw new IntegrationError("invalid_response", "A Shopee retornou uma página de produtos inválida.");
    }
    const products = result.nodes
      .filter(row => !global || !scope.size || Array.isArray(row?.productCatIds) &&
        row.productCatIds.some(id => scope.has(String(id))))
      .map(normalizeProduct);
    return { products, hasNext: result.pageInfo.hasNextPage };
  }

  let first;
  try {
    try {
      first = await read(1);
    } catch (error) {
      // Preserve ranked pagination when a specific provider category rejects the query.
      if (global || !categoryQueryError(error)) throw error;
      global = true;
      first = await read(1);
    }
  } catch (error) {
    if (searchFallback || !query.keyword || !(error instanceof IntegrationError) || error.code !== "provider_system_error") throw error;
    searchFallback = true;
    first = await read(1);
  }

  const shards = [first.products];
  let hasNext = first.hasNext;
  // The API can return higher sales counts on a later provider page.
  // Freeze the retrieved set and sort it as a whole before displaying page slices.
  for (let start = 2; hasNext && start <= providerPages; start += 3) {
    const pages = Array.from({ length: Math.min(3, providerPages - start + 1) }, (_, index) => start + index);
    const batch = await Promise.allSettled(pages.map(read));
    for (const page of batch) {
      if (!hasNext) break;
      if (page.status === "rejected") { hasNext = false; break; }
      shards.push(page.value.products);
      hasNext = page.value.hasNext;
    }
  }
  const products = shards.flat().filter(product => !product.offer_ends_at || Date.parse(product.offer_ends_at) > Date.now());
  return { products: [...new Map(products.map(product => [product.external_id, product])).values()], searchFallback };
}
