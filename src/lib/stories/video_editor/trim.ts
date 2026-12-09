export type ClipTrim = { start: number; end: number };

export function sanitizeTrim(value: unknown): ClipTrim | null {
  if (!value || typeof value !== "object" || !("start" in value) || !("end" in value)) return null;
  const { start, end } = value;
  if (typeof start !== "number" || typeof end !== "number" ||
      !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < .099) return null;
  return { start, end };
}

export function playbackRange(duration: number, trim?: ClipTrim): ClipTrim {
  if (!trim) return { start: 0, end: duration };
  const end = Math.min(trim.end, duration);
  return end - trim.start >= .099 ? { start: trim.start, end } : { start: 0, end: duration };
}
