const encoder = new TextEncoder();
const hex = (value: ArrayBuffer) => Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, "0")).join("");
export const sha256 = async (bytes: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest("SHA-256", bytes));

async function hmac(key: BufferSource, text: string) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", imported, encoder.encode(text));
}

export async function gzipJson(data: unknown) {
  const stream = new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function r2() {
  const endpoint = new URL(Deno.env.get("SHOPEE_R2_ENDPOINT") ?? "");
  const account = Deno.env.get("SHOPEE_R2_ACCOUNT_ID");
  const bucket = Deno.env.get("SHOPEE_R2_BUCKET_NAME");
  const accessKey = Deno.env.get("SHOPEE_R2_ACCESS_KEY_ID");
  const secret = Deno.env.get("SHOPEE_R2_SECRET_ACCESS_KEY");
  if (!account || !bucket || !accessKey || !secret || endpoint.protocol !== "https:" ||
      endpoint.username || endpoint.password || !endpoint.hostname.startsWith(account + ".") ||
      !endpoint.hostname.endsWith(".r2.cloudflarestorage.com")) throw new Error("catalog_r2_configuration");

  async function request(method: "PUT" | "GET" | "DELETE", key: string, body?: Uint8Array<ArrayBuffer>) {
    const path = "/" + [bucket!, ...key.split("/")].map(encodeURIComponent).join("/");
    const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const day = stamp.slice(0, 8);
    const scope = `${day}/auto/s3/aws4_request`;
    const hash = await sha256(body ?? new Uint8Array());
    const headers = new Headers({ "x-amz-content-sha256": hash, "x-amz-date": stamp });
    if (method === "PUT") headers.set("x-amz-storage-class", "STANDARD");
    const signed = new Headers(headers);
    signed.set("host", endpoint.host);
    const entries = [...signed.entries()].sort(([a], [b]) => a.localeCompare(b));
    const signedHeaders = entries.map(([name]) => name).join(";");
    const canonicalHeaders = entries.map(([name, value]) => `${name}:${value}\n`).join("");
    const canonical = [method, path, "", canonicalHeaders, signedHeaders, hash].join("\n");
    const toSign = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(encoder.encode(canonical))].join("\n");
    const dateKey = await hmac(encoder.encode("AWS4" + secret), day);
    const regionKey = await hmac(dateKey, "auto");
    const serviceKey = await hmac(regionKey, "s3");
    const signingKey = await hmac(serviceKey, "aws4_request");
    const signature = hex(await hmac(signingKey, toSign));
    headers.set("authorization", `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`);
    return fetch(new URL(path, endpoint), { method, headers, body, signal: AbortSignal.timeout(6000), redirect: "error" });
  }

  return {
    async store(key: string, bytes: Uint8Array<ArrayBuffer>) {
      const digest = await sha256(bytes);
      const written = await request("PUT", key, bytes);
      if (!written.ok) throw new Error("catalog_r2_write_failed");
      const stored = await request("GET", key);
      if (!stored.ok || await sha256(new Uint8Array(await stored.arrayBuffer())) !== digest) throw new Error("catalog_r2_integrity_failed");
      return digest;
    },
    async load(key: string, expectedDigest?: string) {
      const response = await request("GET", key);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("catalog_r2_read_failed");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (expectedDigest && await sha256(bytes) !== expectedDigest) throw new Error("catalog_r2_integrity_failed");
      const payload = key.endsWith(".json.gz")
        ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())
        : bytes;
      return JSON.parse(new TextDecoder().decode(payload)) as unknown;
    },
    async remove(key: string) {
      if (!(await request("DELETE", key)).ok) throw new Error("catalog_r2_delete_failed");
    },
  };
}
