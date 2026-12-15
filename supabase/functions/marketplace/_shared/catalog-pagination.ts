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
  return btoa(JSON.stringify({ providerPage: cursor.providerPage, catalogAfter: cursor.catalogAfter })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeCatalogCursor(value: unknown): PaginatedCursor | null {
  if (typeof value !== "string" || value.length > 4096) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const cursor = JSON.parse(atob(padded)) as Partial<PaginatedCursor>;
    if (!Number.isSafeInteger(cursor.providerPage) || Number(cursor.providerPage) < 1) return null;
    if (cursor.catalogAfter !== undefined && cursor.catalogAfter !== null &&
        (typeof cursor.catalogAfter !== "string" || !/^\d{1,20}:\d{1,20}$/.test(cursor.catalogAfter))) return null;
    return { providerPage: cursor.providerPage as number, catalogAfter: cursor.catalogAfter,
      withheld: [] };
  } catch {
    return null;
  }
}

export function appendUniqueCatalogRows<T extends { external_id: string }>(
  buffer: T[], seen: Set<string>, rows: readonly T[], eligible: (row: T) => boolean = () => true,
) {
  for (const row of rows) {
    if (!eligible(row) || seen.has(row.external_id)) continue;
    seen.add(row.external_id);
    buffer.push(row);
  }
}

export function takeCatalogWindow<T>(buffer: T[], pageSize: number) {
  return buffer.splice(0, pageSize);
}

export function paginateCatalog<T extends { external_id: string }>(
  source: readonly T[],
  cursor: PaginatedCursor,
  pageSize = 40,
  providerHasMore = false,
) {
  const seen = new Set<string>();
  const products: T[] = [];
  appendUniqueCatalogRows(products, seen, cursor.withheld as unknown as T[]);
  appendUniqueCatalogRows(products, seen, source);
  const page = takeCatalogWindow(products, pageSize);
  const remaining = products.map(row => ({ ...row })) as Array<Record<string, unknown> & { external_id: string }>;
  return {
    products: page,
    cursor: { ...cursor, withheld: remaining },
    hasNextPage: providerHasMore || remaining.length > 0,
  } satisfies PaginatedPage<T>;
}
