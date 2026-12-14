export type PaginatedCursor = {
  providerPage: number;
  catalogAfter?: string | null;
  withheld: Array<Record<string, unknown> & { external_id: string }>;
};

export type PaginatedPage<T extends { external_id: string }> = {
  products: T[];
  cursor: PaginatedCursor;
  hasNextPage: boolean;
};

export function encodeCatalogCursor(cursor: PaginatedCursor) {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeCatalogCursor(value: unknown): PaginatedCursor | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const cursor = JSON.parse(atob(padded)) as Partial<PaginatedCursor>;
    if (!Number.isSafeInteger(cursor.providerPage) || Number(cursor.providerPage) < 1 ||
        !Array.isArray(cursor.withheld) || cursor.withheld.length > 40 ||
        cursor.withheld.some(row => typeof row !== "object" || row === null || typeof (row as Record<string, unknown>).external_id !== "string")) return null;
    if (cursor.catalogAfter !== undefined && cursor.catalogAfter !== null &&
        (typeof cursor.catalogAfter !== "string" || !/^\d{1,20}:\d{1,20}$/.test(cursor.catalogAfter))) return null;
    return { providerPage: cursor.providerPage as number, catalogAfter: cursor.catalogAfter,
      withheld: cursor.withheld as Array<Record<string, unknown> & { external_id: string }> };
  } catch {
    return null;
  }
}

export function paginateCatalog<T extends { external_id: string }>(
  source: readonly T[],
  cursor: PaginatedCursor,
  pageSize = 40,
  providerHasMore = false,
) {
  const withheld = new Map(cursor.withheld.map(row => [row.external_id, row as unknown as T]));
  const seen = new Set<string>();
  const products: T[] = [];
  for (const row of cursor.withheld) {
    const preserved = withheld.get(row.external_id);
    if (preserved && !seen.has(row.external_id)) { products.push(preserved); seen.add(row.external_id); }
  }
  for (const row of source) {
    if (!seen.has(row.external_id)) { seen.add(row.external_id); products.push(row); }
  }
  const page = products.slice(0, pageSize);
  const remaining = products.slice(pageSize).map(row => ({ ...row })) as Array<Record<string, unknown> & { external_id: string }>;
  return {
    products: page,
    cursor: { ...cursor, withheld: remaining },
    hasNextPage: providerHasMore || remaining.length > 0,
  } satisfies PaginatedPage<T>;
}
