import { shopeeCategories, type ShopeeCategory } from "./shopee-categories.ts";
import { BROWSE_QUERY, IntegrationError, normalizeProduct, shopeeRequest, type ShopeeBrowseQuery, type ShopeeCredentials } from "./shopee.ts";

const providerLimit = 20;

export function discoveryOptions(body: Record<string, unknown>, page: number) {
  const category = body.category;
  if (typeof category !== "string" || !Object.hasOwn(shopeeCategories, category)) {
    throw new IntegrationError("invalid_query", "Selecione uma categoria válida da Shopee.", 400);
  }
  const categoryIds: readonly number[] = shopeeCategories[category as ShopeeCategory];
  const next = body.nextMatchIds;
  if (next !== undefined && (page === 1 || !Array.isArray(next) ||
    next.length > categoryIds.length || next.some(id => !categoryIds.includes(id)))) {
    throw new IntegrationError("invalid_query", "A página de categorias da Shopee é inválida.", 400);
  }
  return {
    categoryIds,
    matchIds: next === undefined ? categoryIds : categoryIds.filter(id => (next as number[]).includes(id)),
    recommended: body.sort === "recommended",
  };
}

function unsupportedOptions(error: unknown) {
  return error instanceof IntegrationError && ["provider_system_error", "provider_rejected"].includes(error.code);
}

export function matchesShopeeName(title: string, keyword: string) {
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
  const name = normalize(title);
  return normalize(keyword).split(/\s+/).every(word => name.includes(word));
}

export async function fetchDiscoveryPage(
  credentials: ShopeeCredentials,
  query: ShopeeBrowseQuery,
  { categoryIds, matchIds, recommended }: ReturnType<typeof discoveryOptions>,
  fetcher: typeof fetch = fetch,
) {
  async function read(matchId?: number) {
    const listArgs = matchId !== undefined ? `listType:3,matchId:${matchId},` : query.keyword ? "" : "listType:2,";
    const sortType = recommended ? undefined : query.sort === "price" ? 4 : query.sort === "commission" ? 5 : 2;
    // The Brazilian Open API returns system error 10000 for some 20-item
    // keyword searches that succeed with 10. Keep the same limit on every page.
    const limit = query.keyword ? 10 : providerLimit;

    async function request(keyword?: string, sort?: number) {
      const declarations = ["$page:Int", "$limit:Int"];
      const args = ["page:$page", "limit:$limit"];
      const variables: Record<string, unknown> = { page: query.page, limit };
      if (keyword) {
        declarations.push("$keyword:String");
        args.push("keyword:$keyword");
        variables.keyword = keyword;
      }
      if (sort !== undefined) {
        declarations.push("$sortType:Int");
        args.push("sortType:$sortType");
        variables.sortType = sort;
      }
      const fields = BROWSE_QUERY.slice(BROWSE_QUERY.indexOf("{nodes{"));
      const source = `query Browse(${declarations.join(",")}){productOfferV2(${listArgs}${args.join(",")})${fields}`;
      const data = await shopeeRequest(credentials, source, variables, fetcher);
      const result = data.productOfferV2 as { nodes?: unknown[]; pageInfo?: { hasNextPage?: boolean } } | undefined;
      if (!Array.isArray(result?.nodes) || result.nodes.length > limit || typeof result.pageInfo?.hasNextPage !== "boolean") {
        throw new IntegrationError("invalid_response", "A Shopee retornou uma página de produtos inválida.");
      }
      const products = result.nodes.map(normalizeProduct)
        .filter(product => matchId === undefined || !query.keyword || matchesShopeeName(product.title, query.keyword));
      return { products, hasNextPage: result.pageInfo.hasNextPage, matchId };
    }

    try {
      return { ...await request(query.keyword, sortType), searchFallback: false };
    } catch (error) {
      if (!unsupportedOptions(error)) throw error;
      if (sortType !== undefined) {
        try {
          return { ...await request(query.keyword), searchFallback: false };
        } catch (keywordError) {
          if (!unsupportedOptions(keywordError) || !query.keyword || matchId === undefined) throw keywordError;
        }
      } else if (query.keyword) {
        try { return { ...await request(query.keyword, 2), searchFallback: false }; }
        catch (keywordError) {
          if (!unsupportedOptions(keywordError) || matchId === undefined) throw keywordError;
        }
      } else throw error;
      return { ...await request(), searchFallback: true };
    }
  }

  const sources = categoryIds.length ? matchIds : [undefined];
  const pages = [];
  // Bound concurrency and avoid requesting later provider pages ahead of the user's scroll.
  for (let start = 0; start < sources.length; start += 3) {
    pages.push(...await Promise.all(sources.slice(start, start + 3).map(read)));
  }
  const products = pages.flatMap(page => page.products)
    .filter(product => !product.offer_ends_at || Date.parse(product.offer_ends_at) > Date.now());
  return {
    products: [...new Map(products.map(product => [product.external_id, product])).values()],
    page: query.page,
    hasNextPage: pages.some(page => page.hasNextPage),
    nextMatchIds: pages.flatMap(page => page.hasNextPage && page.matchId !== undefined ? [page.matchId] : []),
    searchFallback: pages.some(page => page.searchFallback),
  };
}
