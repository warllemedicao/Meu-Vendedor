type Value = string | number | null;
export type Statement = { sql: string; args?: Value[] };
type WireValue = { type: string; value?: string | number };
type Result = { cols: { name: string }[]; rows: WireValue[][]; affected_row_count: number; rows_read?: number; rows_written?: number };
type Condition = { type: "ok" | "error"; step: number } | { type: "not"; cond: Condition } | { type: "and"; conds: Condition[] };
type Step = { stmt: ReturnType<typeof encode>; condition?: Condition };
type Reply = { results?: { type: string; response?: { result: Result | { step_results: (Result | null)[]; step_errors: unknown[] } } }[] };

function encode({ sql, args = [] }: Statement) {
  return { sql, args: args.map(value => value === null ? { type: "null" } : typeof value === "string"
    ? { type: "text", value } : Number.isSafeInteger(value) ? { type: "integer", value: String(value) } : { type: "float", value }), want_rows: true };
}

export function turso(timeout = 1800) {
  const endpoint = new URL((Deno.env.get("SHOPEE_TURSO_DATABASE_URL") ?? "").replace(/^libsql:/, "https:"));
  const token = Deno.env.get("SHOPEE_TURSO_AUTH_TOKEN");
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || !token) throw new Error("catalog_turso_configuration");
  async function send(request: object) {
    const response = await fetch(new URL("/v2/pipeline", endpoint), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [request, { type: "close" }] }), signal: AbortSignal.timeout(timeout), redirect: "error",
    });
    if (!response.ok) throw new Error("catalog_turso_unavailable");
    const { results } = await response.json() as Reply;
    if (results?.[0]?.type !== "ok" || !results[0].response) throw new Error("catalog_turso_statement_failed");
    return results[0].response.result;
  }

  return {
    async query<T>(sql: string, args?: Value[]) {
      const result = await send({ type: "execute", stmt: encode({ sql, args }) }) as Result;
      return {
        rows: result.rows.map(row => Object.fromEntries(row.map(({ type, value }, index) =>
          [result.cols[index].name, type === "integer" ? Number(value) : value ?? null])) as T),
        read: result.rows_read,
      };
    },
    async write(statements: Statement[]) {
      // Hrana executes the guarded batch on a single stream, including rollback on statement failure.
      const steps: Step[] = [{ stmt: encode({ sql: "BEGIN IMMEDIATE" }) }];
      for (const statement of [...statements, { sql: "COMMIT" }]) {
        steps.push({ stmt: encode(statement), condition: { type: "ok", step: steps.length - 1 } });
      }
      steps.push({ stmt: encode({ sql: "ROLLBACK" }), condition: { type: "and", conds: [
        { type: "ok", step: 0 }, { type: "not", cond: { type: "ok", step: steps.length - 1 } },
      ] } });
      const result = await send({ type: "batch", batch: { steps } }) as { step_results: (Result | null)[]; step_errors: unknown[] };
      if (result.step_errors.some(Boolean) || !result.step_results[steps.length - 2]) throw new Error("catalog_turso_transaction_failed");
      return result.step_results.slice(1, -2);
    },
  };
}
