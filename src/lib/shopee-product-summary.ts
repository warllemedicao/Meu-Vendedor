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
