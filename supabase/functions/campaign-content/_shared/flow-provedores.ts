export type FlowImage = { bytes: Uint8Array; mime: string };
let blockedUntil = 0;
export class FlowRateLimitError extends Error {
  readonly retryAfter: number;
  readonly provider: "Groq" | "Gemini";
  constructor(retryAfter: number, provider: "Groq" | "Gemini" = "Groq") {
    super("flow_rate_limit");
    this.retryAfter = retryAfter;
    this.provider = provider;
  }
}
export function imagePart(image: FlowImage) {
  let binary = "";
  for (let i = 0; i < image.bytes.length; i += 8192) binary += String.fromCharCode(...image.bytes.subarray(i, i + 8192));
  return { type: "image_url", image_url: { url: "data:" + image.mime + ";base64," + btoa(binary) } };
}
export async function requestFlowText(instruction: string, data: Record<string, unknown>, images: FlowImage[], key: string | undefined, maxTokens: number, fetcher: typeof fetch) {
  if (!key) throw new Error("flow_provider_missing");
  const remaining = blockedUntil - Date.now();
  if (remaining > 0) throw new FlowRateLimitError(Math.ceil(remaining / 1000));
  const response = await fetcher("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "qwen/qwen3.8-27b", temperature: 0.6, reasoning_effort: "none", max_completion_tokens: maxTokens, messages: [{ role: "system", content: instruction }, { role: "user", content: [{ type: "text", text: JSON.stringify(data) }, ...images.map(imagePart)] }] })
  });
  if (response.status === 429) {
    const retry = Number(response.headers.get("retry-after") || 60);
    const seconds = Math.max(1, Number.isFinite(retry) ? Math.ceil(retry) : 60);
    blockedUntil = Date.now() + seconds * 1000;
    await response.body?.cancel();
    throw new FlowRateLimitError(seconds);
  }
  if (!response.ok) { await response.body?.cancel(); throw new Error("flow_provider_error"); }
  const result = await response.json() as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] } | null;
  const choice = result?.choices?.[0];
  if (choice?.finish_reason !== "stop" || typeof choice.message?.content !== "string" || !choice.message.content.trim()) throw new Error("flow_invalid_response");
  return choice.message.content.trim();
}

export async function requestFlowDirection(instruction: string, data: Record<string, unknown>, images: FlowImage[], key: string | undefined, fetcher: typeof fetch) {
  if (!key) throw new Error("flow_provider_missing");
  const parts = images.map(image => ({
    inlineData: { mimeType: image.mime, data: imagePart(image).image_url.url.split(",")[1] },
  }));
  const response = await fetcher("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instruction }] },
      contents: [{ role: "user", parts: [{ text: JSON.stringify(data) }, ...parts] }],
      generationConfig: { temperature: 0.6, maxOutputTokens: 600, thinkingConfig: { thinkingLevel: "minimal" } },
    }),
  });
  if (response.status === 429) {
    const retry = Number(response.headers.get("retry-after") || 60);
    await response.body?.cancel();
    throw new FlowRateLimitError(Math.max(1, Number.isFinite(retry) ? Math.ceil(retry) : 60), "Gemini");
  }
  if (!response.ok) { await response.body?.cancel(); throw new Error("flow_provider_error"); }
  const result = await response.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | null;
  const candidate = result?.candidates?.[0];
  const prompt = candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text ?? "").join("").trim();
  if (candidate?.finishReason !== "STOP" || !prompt) throw new Error("flow_invalid_response");
  return prompt;
}
