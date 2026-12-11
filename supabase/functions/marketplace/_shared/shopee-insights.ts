import { IntegrationError, safeHttps, shopeeRequest, shopeeUrl, type ShopeeCredentials } from "./shopee.ts";

const offersQuery = `query Offers($page:Int!){shopeeOfferV2(page:$page,limit:20,sortType:1){
  nodes{offerName imageUrl offerLink commissionRate periodStartTime periodEndTime}pageInfo{hasNextPage}
}}`;
type Page<T> = { nodes?: T[]; pageInfo?: { hasNextPage?: boolean; scrollId?: string } };
type RawOffer = Record<string, unknown>;
const seconds = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) < 253402300799 ? Number(value) : null;
const amount = (value: unknown) => typeof value === "string" && /^\d{1,11}(?:\.\d{1,8})?$/.test(value)
  ? Math.round(Number(value) * 100) : null;

export async function fetchOffers(credentials: ShopeeCredentials, body: Record<string, unknown>, fetcher: typeof fetch = fetch, now = Date.now()) {
  const page = body.page ?? 1;
  if (!Number.isInteger(page) || Number(page) < 1 || Number(page) > 2147483647) throw new IntegrationError("invalid_page", "Página inválida.", 400);
  const data = await shopeeRequest(credentials, offersQuery, { page }, fetcher);
  const result = data.shopeeOfferV2 as Page<RawOffer> | undefined;
  if (!Array.isArray(result?.nodes) || typeof result.pageInfo?.hasNextPage !== "boolean") throw new IntegrationError("invalid_response", "Ofertas indisponíveis agora.");
  const offers = result.nodes.flatMap(offer => {
    const link = shopeeUrl(offer?.offerLink);
    const end = seconds(offer?.periodEndTime);
    if (!link || typeof offer?.offerName !== "string" || !offer.offerName.trim() || (end && end * 1000 <= now)) return [];
    const rate = offer.commissionRate;
    return [{ name: offer.offerName.slice(0, 500), link, image: safeHttps(offer.imageUrl),
      rate: typeof rate === "string" && /^\d+(?:\.\d+)?$/.test(rate) && Number(rate) <= 1 ? Number(rate) : null,
      start: seconds(offer.periodStartTime), end }];
  });
  return { offers, hasNextPage: result.pageInfo.hasNextPage };
}

const zone = "America/Sao_Paulo";
const dateOnly = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
const monthDay = /^\d{4}-\d{2}-\d{2}$/;
const dailyMilliseconds = 86_400_000;

export function reportPeriod(body: Record<string, unknown>, now = Date.now()) {
  const { from, to } = body;
  const today = dateOnly.format(now);
  if (typeof from !== "string" || typeof to !== "string" || !monthDay.test(from) || !monthDay.test(to) || to > today) {
    throw new IntegrationError("invalid_period", "Escolha datas válidas até hoje.", 400);
  }
  const start = Date.parse(from + "T00:00:00-03:00");
  const finish = Date.parse(to + "T00:00:00-03:00");
  if (!Number.isFinite(start) || !Number.isFinite(finish) || dateOnly.format(start) !== from ||
      dateOnly.format(finish) !== to || finish < start || finish - start >= 31 * dailyMilliseconds) {
    throw new IntegrationError("invalid_period", "Escolha um período de até 31 dias.", 400);
  }
  return { start: Math.floor(start / 1000), end: Math.floor(Math.min(finish + dailyMilliseconds - 1, now) / 1000) };
}

type Item = { shopId?: unknown; itemId?: unknown; modelId?: unknown; actualAmount?: unknown; itemTotalCommission?: unknown; fraudStatus?: unknown; displayItemStatus?: unknown };
type Order = { orderId?: unknown; orderStatus?: unknown; items?: Item[] };
type Conversion = { conversionId?: unknown; purchaseTime?: unknown; netCommission?: unknown; orders?: Order[] };

export function summarizeConversions(rows: Conversion[], start: number, end: number, validated = false) {
  const orders = new Map<string, { order: Order; day: string }>();
  const conversions = new Map<string, number>();
  let missingValidatedAmount = false;
  for (const row of rows) {
    const purchased = seconds(row.purchaseTime);
    if (!purchased || purchased < start || purchased > end || !Array.isArray(row.orders)) continue;
    if (validated && row.orders.length && row.orders.every(order => order.orderStatus === "COMPLETED" &&
      Array.isArray(order.items) && order.items.every(item => item.fraudStatus !== "FRAUD"))) {
      const value = amount(row.netCommission);
      if (value === null || typeof row.conversionId !== "string") missingValidatedAmount = true;
      else conversions.set(row.conversionId, value);
    }
    const day = dateOnly.format(purchased * 1000);
    for (const order of row.orders) {
      if (typeof order.orderId !== "string" || !order.orderId) continue;
      const existing = orders.get(order.orderId);
      if (!existing || order.orderStatus === "CANCELLED" || (existing.order.orderStatus !== "CANCELLED" && order.orderStatus === "COMPLETED")) {
        orders.set(order.orderId, { order, day });
      }
    }
  }
  const daily = new Map<string, { day: string; confirmed: number; sales: number; estimated: number }>();
  let confirmed = 0, cancelled = 0, sales = 0, estimated = 0, salesKnown = true, commissionKnown = true;
  for (const { order, day } of orders.values()) {
    if (order.orderStatus === "CANCELLED") { cancelled++; continue; }
    if (order.orderStatus !== "COMPLETED" && order.orderStatus !== "PENDING") continue;
    const point = daily.get(day) ?? { day, confirmed: 0, sales: 0, estimated: 0 };
    daily.set(day, point);
    if (order.orderStatus === "COMPLETED") { confirmed++; point.confirmed++; }
    const items = new Map<string, Item>();
    if (!Array.isArray(order.items) || !order.items.length) {
      if (order.orderStatus === "COMPLETED") salesKnown = false;
      commissionKnown = false;
      continue;
    }
    for (const item of order.items) {
      if (item.fraudStatus === "FRAUD" || item.displayItemStatus === "CANCELLED") continue;
      const key = [item.shopId, item.itemId, item.modelId].join(":");
      const existing = items.get(key);
      if (existing && (existing.actualAmount !== item.actualAmount || existing.itemTotalCommission !== item.itemTotalCommission)) {
        if (order.orderStatus === "COMPLETED") salesKnown = false;
        commissionKnown = false;
      }
      items.set(key, item);
    }
    for (const item of items.values()) {
      if (order.orderStatus === "COMPLETED") {
        const value = amount(item.actualAmount);
        if (value === null) salesKnown = false;
        else { sales += value; point.sales += value; }
      }
      const value = amount(item.itemTotalCommission);
      if (value === null) commissionKnown = false;
      else { estimated += value; point.estimated += value; }
    }
  }
  return {
    orders: orders.size, confirmed, cancelled, sales: salesKnown ? sales : null, estimated: commissionKnown ? estimated : null,
    validated: validated && !missingValidatedAmount ? [...conversions.values()].reduce((sum, value) => sum + value, 0) : null,
    daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)).map(point => ({
      ...point, sales: salesKnown ? point.sales : null, estimated: commissionKnown ? point.estimated : null,
    })),
  };
}

const orderFields = `orders{orderId orderStatus items{shopId itemId modelId actualAmount itemTotalCommission fraudStatus displayItemStatus}}`;
const paging = "pageInfo{hasNextPage scrollId}";
export async function fetchPerformance(credentials: ShopeeCredentials, body: Record<string, unknown>, fetcher: typeof fetch = fetch) {
  const { start, end } = reportPeriod(body);
  const validationId = body.validationId;
  const validated = typeof validationId === "string" && /^[1-9]\d{0,18}$/.test(validationId) && BigInt(validationId) <= BigInt("9223372036854775807");
  if (validationId != null && !validated) throw new IntegrationError("invalid_validation_id", "Informe um código de validação da Shopee válido.", 400);
  const field = validated ? "validatedReport" : "conversionReport";
  const filter = validated ? `validationId:${validationId}` : `purchaseTimeStart:${start},purchaseTimeEnd:${end}`;
  const query = `query Report($cursor:String){${field}(${filter},limit:50,scrollId:$cursor){
    nodes{conversionId purchaseTime ${validated ? "netCommission" : ""} ${orderFields}} ${paging}
  }}`;
  const rows: Conversion[] = [];
  const seen = new Set<string>();
  let cursor = "";
  const budget = AbortSignal.timeout(21_000);
  const request: typeof fetch = (input, options) => fetcher(input, { ...options, signal: budget });
  for (let page = 0; page < 8; page++) {
    let result: Page<Conversion> | undefined;
    try { result = (await shopeeRequest(credentials, query, { cursor }, request))[field] as Page<Conversion> | undefined; }
    catch (error) {
      if (page === 0) throw error;
      break;
    }
    if (!Array.isArray(result?.nodes) || typeof result.pageInfo?.hasNextPage !== "boolean") throw new IntegrationError("invalid_response", "Relatório Shopee indisponível agora.");
    rows.push(...result.nodes);
    if (!result.pageInfo.hasNextPage) return { ...summarizeConversions(rows, start, end, validated), partial: false };
    if (!result.pageInfo.scrollId || seen.has(result.pageInfo.scrollId)) break;
    cursor = result.pageInfo.scrollId;
    seen.add(cursor);
  }
  return { ...summarizeConversions(rows, start, end, validated), partial: true };
}
