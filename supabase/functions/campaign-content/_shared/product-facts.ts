// Contexto fornecido pelo catálogo/usuário: evidência declarada, não certificação.
export type ProductFact = { id: string; source: "seller" | "catalog" | "user"; field: string; value: string };
export type ProductFacts = { facts: ProductFact[]; conflicts: string[]; presentation: "presenter" | "voiceover" };
const clean = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function normalizeProductFacts(input: unknown): ProductFacts {
  const data = record(input);
  const facts: ProductFact[] = [];
  const add = (source: ProductFact["source"], field: string, value: unknown, max: number) => {
    const text = clean(value, max);
    if (text && !facts.some(f => f.source === source && f.field === field && f.value === text)) facts.push({ id: "F" + (facts.length + 1), source, field, value: text });
  };
  const list = (value: unknown, max: number) => Array.isArray(value) ? value.slice(0, max) : [];
  for (const value of list(data.specifications, 12)) add("seller", "specification", value, 180);
  for (const value of list(data.variations, 12)) add("seller", "advertised_variant_not_selected", value, 100);
  add("seller", "description", data.description, 1800);
  add("catalog", "display_price_not_verified_live", data.price, 100);
  for (const value of list(data.categories, 3)) add("catalog", "category", value, 100);
  add("user", "notes", data.notes, 600);
  const conflicts = data.conflictingVoltage === true ? ["Tensão conflitante: não anunciar tensão nem demonstrar ligação elétrica."] : [];
  return { facts, conflicts, presentation: data.presentation === "presenter" ? "presenter" : "voiceover" };
}
