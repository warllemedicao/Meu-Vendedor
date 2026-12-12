import type { MarketplaceProduct } from "../types/marketplace";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const count = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const unavailable = "Indisponível";

export function shopeeProductSummary(product: MarketplaceProduct) {
  const { price_min, price_max, sales, commission_rate, commission_estimate } = product;
  const singlePrice = price_min ?? price_max;
  const price = price_min != null && price_max != null && Number(price_min) !== Number(price_max)
    ? `${currency.format(price_min)} – ${currency.format(price_max)}`
    : singlePrice != null ? currency.format(singlePrice) : unavailable;
  const commissionParts = [
    commission_rate == null ? null : percent.format(commission_rate),
    commission_estimate == null ? null : currency.format(commission_estimate),
  ].filter(Boolean);
  return {
    price,
    sales: sales == null ? unavailable : count.format(sales),
    shipping: unavailable,
    commission: commissionParts.join(" · ") || unavailable,
  };
}

export function shopeeOfferPresentation(product: MarketplaceProduct, original?: number, promotional?: number) {
  const valid = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
  const source = [product.price_min, product.price_max].filter(valid).sort((a,b)=>a-b);
  const current = source[0] ?? (valid(promotional) ? promotional : undefined);
  const upper = source.length > 1 && source[1] > source[0] ? source[1] : undefined;
  const previous = upper == null && valid(original) && valid(promotional) && current != null &&
    Math.abs(promotional - current) < 0.005 && original > current ? currency.format(original) : undefined;
  const commissionRate = valid(product.commission_rate) ? percent.format(product.commission_rate) : unavailable;
  const commissionEstimate = valid(product.commission_estimate) ? currency.format(product.commission_estimate) : undefined;
  // Uma coincidência aritmética não prova a base usada pela Shopee.
  return {
    current: current == null ? unavailable : currency.format(current),
    upper: upper == null ? undefined : currency.format(upper),
    previous, commissionRate, commissionEstimate,
  };
}
