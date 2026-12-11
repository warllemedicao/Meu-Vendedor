type ShopeeProductFactsProps = {
  price: string;
  sales: string;
  shipping?: string;
  commission?: string;
};

export function ShopeeProductFacts({ price, sales, shipping = "Indisponível", commission = "Indisponível" }: ShopeeProductFactsProps) {
  const facts = [["Preço", price], ["Vendas", sales], ["Frete", shipping], ["Comissão estimada", commission]];
  return <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
    {facts.map(([label, value]) =>
      <div key={label} className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 break-words font-medium">{value}</dd></div>
    )}
  </dl>;
}
