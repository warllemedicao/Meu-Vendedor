export type FlowImage = { bytes: Uint8Array; mime: string };
let blockedUntil = 0;
export function imagePart(image: FlowImage) {
  let binary = "";
  for (let i = 0; i < image.bytes.length; i += 8192) binary += String.fromCharCode(...image.bytes.subarray(i, i + 8192));
  return { type: "image_url", image_url: { url: "data:" + image.mime + ";base64," + btoa(binary) } };
}
export async function requestFlowText(instruction: string, data: Record<string, unknown>, images: FlowImage[], key: string | undefined, maxTokens: number, fetcher: typeof fetch) {
  if (!key) throw new Error("flow_provider_missing");
  if (Date.now() < blockedUntil) throw new Error("flow_rate_limit");
  const response = await fetcher("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "qwen/qwen3.8-27b", temperature: 0.6, reasoning_effort: "none", max_completion_tokens: maxTokens, messages: [{ role: "system", content: instruction }, { role: "user", content: [{ type: "text", text: JSON.stringify(data) }, ...images.map(imagePart)] }] })
  });
  if (response.status === 429) {
    const retry = Number(response.headers.get("retry-after") || 60);
    blockedUntil = Date.now() + Math.max(1, Number.isFinite(retry) ? retry : 60) * 1000;
    await response.body?.cancel();
    throw new Error("flow_rate_limit");
  }
  if (!response.ok) { await response.body?.cancel(); throw new Error("flow_provider_error"); }
  const result = await response.json() as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] } | null;
  const choice = result?.choices?.[0];
  if (choice?.finish_reason !== "stop" || typeof choice.message?.content !== "string" || !choice.message.content.trim()) throw new Error("flow_invalid_response");
  return choice.message.content.trim();
}
