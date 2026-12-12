import { shopeeCategories, type ShopeeCategory } from "./shopee-categories.ts";
import { BROWSE_QUERY, IntegrationError, normalizeProduct, shopeeRequest, type ShopeeBrowseQuery, type ShopeeCredentials, type SyncedProduct } from "./shopee.ts";

type Position = [page: number, offset: number] | null;
const providerLimit = 60;
const pageLimit = 60;
const offerFields = BROWSE_QUERY.match(/nodes\{([^{}]+)\}/)![1];

export function rankedOptions(body: Record<string, unknown>, page: number) {
  const category = body.category;
  if (typeof category !== "string" || !Object.hasOwn(shopeeCategories, category)) {
    throw new IntegrationError("invalid_query", "Selecione uma categoria válida da Shopee.", 400);
  }
  const ids: readonly number[] = shopeeCategories[category as ShopeeCategory];
  const categories = ids.length ? ids : [null];
  const cursor = body.cursor;
  if (cursor === undefined && page === 1) {
    return { categories, positions: categories.map(() => [1, 0] as Position) };
  }
  if (!Array.isArray(cursor) || cursor.length !== categories.length || cursor.every(value => value === null) ||
      cursor.some(value => value !== null && (!Array.isArray(value) || value.length !== 2 ||
        !Number.isInteger(value[0]) || value[0] < 1 || value[0] > 2147483647 ||
        !Number.isInteger(value[1]) || value[1] < 0 || value[1] >= providerLimit))) {
    throw new IntegrationError("invalid_query", "A paginação da Shopee expirou. Atualize a busca.", 400);
  }
  return { categories, positions: cursor as Position[] };
}

function compareRank(left: SyncedProduct, right: SyncedProduct, sort: ShopeeBrowseQuery["sort"]) {
  if (sort === "price") return (left.price_min ?? Infinity) - (right.price_min ?? Infinity);
  if (sort === "commission") return (right.commission_rate ?? -1) - (left.commission_rate ?? -1);
  const a = BigInt(left.sales ?? "0"), b = BigInt(right.sales ?? "0");
  return a === b ? 0 : a > b ? -1 : 1;
}

export async function fetchRankedShopeePage(
  credentials: ShopeeCredentials,
  query: ShopeeBrowseQuery,
  { categories, positions }: ReturnType<typeof rankedOptions>,
  fetcher: typeof fetch = fetch,
) {
  const sort = query.sort === "price" ? 4 : query.sort === "commission" ? 5 : 2;
  const fields = categories.flatMap((category, index) => {
    const position = positions[index];
    if (!position) return [];
    const filter = category === null ? "" : `productCatId:${category},`;
    return [`r${index}:productOfferV2(${filter}keyword:$keyword,sortType:${sort},page:${position[0]},limit:${providerLimit}){nodes{${offerFields}}pageInfo{hasNextPage}}`];
  });
  const request = (keyword: string) => shopeeRequest(credentials, `query RankedProducts($keyword:String){${fields.join(" ")}}`, { keyword }, fetcher);
  let searchFallback = Boolean(query.keyword && query.fallback);
  let data: Record<string, unknown>;
  try {
    data = await request(searchFallback ? "" : query.keyword);
  } catch (error) {
    if (searchFallback || !query.keyword || !(error instanceof IntegrationError) || error.code !== "provider_system_error") throw error;
    // The broader search starts at the top of its own ranking.
    if (query.page > 1) return { products: [], nextCursor: null, searchFallback: true };
    data = await request("");
    searchFallback = true;
  }

  const streams = positions.flatMap((position, index) => {
    if (!position) return [];
    const result = data[`r${index}`] as { nodes?: unknown[]; pageInfo?: { hasNextPage?: boolean } } | undefined;
    if (!Array.isArray(result?.nodes) || result.nodes.length > providerLimit || typeof result.pageInfo?.hasNextPage !== "boolean") {
      throw new IntegrationError("invalid_response", "A Shopee retornou uma página de produtos inválida.");
    }
    const offers = result.nodes.map(normalizeProduct).sort((a, b) => compareRank(a, b, query.sort));
    return [{ index, page: position[0], offset: position[1], offers, hasNext: result.pageInfo.hasNextPage }];
  });
  const products: SyncedProduct[] = [];
  const max = Date.now();
  while (products.length < pageLimit) {
    // If a stream has another page, its next offer may outrank the other streams' heads.
    if (streams.some(stream => stream.offset >= stream.offers.length && stream.hasNext)) break;
    const head = streams.filter(stream => stream.offset < stream.offers.length)
      .sort((a, b) => compareRank(a.offers[a.offset], b.offers[b.offset], query.sort))[0];
    if (!head) break;
    const product = head.offers[head.offset++];
    if (!product.offer_ends_at || Date.parse(product.offer_ends_at) > max) products.push(product);
  }

  const next = positions.map((_, index): Position => {
    const stream = streams.find(stream => stream.index === index);
    if (!stream) return null;
    if (stream.offset < stream.offers.length) return [stream.page, stream.offset];
    return stream.hasNext && stream.page < 2147483647 ? [stream.page + 1, 0] : null;
  });
  return { products: [...new Map(products.map(product => [product.external_id, product])).values()],
    nextCursor: next.some(Boolean) ? next : null, searchFallback };
}
