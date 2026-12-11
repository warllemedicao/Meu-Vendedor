type ShopeeProductFactsProps = {
  price: string;
  sales: string;
  shipping?: string;
  commission?: string;
  emphasized?: boolean;
};

export function ShopeeProductFacts({ price, sales, shipping = "Indisponível", commission = "Indisponível", emphasized = false }: ShopeeProductFactsProps) {
  const facts = [["Preço", price], ["Vendas", sales], ["Frete", shipping], ["Comissão estimada", commission]];
  return <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
    {facts.map(([label, value], index) =>
      <div key={label} className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className={`mt-0.5 break-words font-medium ${emphasized && index === 0 ? "text-[#b93620] dark:text-[#ff927b]" : ""}`}>{value}</dd></div>
    )}
  </dl>;
}
