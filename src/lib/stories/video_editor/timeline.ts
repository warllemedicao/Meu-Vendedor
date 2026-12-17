export type Transition = "cut" | "dissolve" | "fade" | "slide";
export type Lane = "video" | "audio";
export type TimelineClip = {
  id: string;
  assetId: string;
  lane: Lane;
  position: number;
  start: number;
  end: number;
  volume: number;
  fit: "contain" | "cover";
  scale: number;
  x: number;
  y: number;
  transition: Transition;
  transitionDuration: number;
};

export type Timeline = { version: 2; clips: TimelineClip[] };
export const emptyTimeline: Timeline = { version: 2, clips: [] };
export const minClip = 0.1;
export const snap = (time: number) => Math.round(time * 30) / 30;
export const length = (clip: TimelineClip) => snap(clip.end - clip.start);
export const endAt = (clip: TimelineClip) => snap(clip.position + length(clip));
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
const frame = 1 / 30;

export function previewTime(cursor: number, duration: number) {
  return cursor >= duration ? Math.max(0, duration - frame) : cursor;
}

export function cursorAfterClipEdit(before: TimelineClip, after: TimelineClip, cursor: number) {
  const sourceTime = cursor >= before.position && cursor < endAt(before)
    ? before.start + cursor - before.position
    : after.start;
  return after.position + clamp(sourceTime - after.start, 0, Math.max(0, length(after) - frame));
}

export const transitions: Transition[] = ["cut", "dissolve", "fade", "slide"];

export function readTimeline(input: unknown): Timeline | undefined {
  if (!input || typeof input !== "object") return;
  const record = input as Timeline;
  if (record.version !== 2 || !Array.isArray(record.clips)) return;
  const ids = new Set<string>();
  return { version: 2, clips: record.clips.slice(0, 120).filter(clip => {
    if (!clip || typeof clip.id !== "string" || ids.has(clip.id) || typeof clip.assetId !== "string" ||
        !["video", "audio"].includes(clip.lane) || !transitions.includes(clip.transition) ||
        !["contain", "cover"].includes(clip.fit) ||
        ![clip.position, clip.start, clip.end, clip.volume, clip.scale, clip.x, clip.y, clip.transitionDuration].every(Number.isFinite) ||
        clip.position < 0 || clip.start < 0 || length(clip) < minClip || endAt(clip) > 1800 ||
        clip.volume < 0 || clip.volume > 4 || clip.scale < .25 || clip.scale > 4 ||
        Math.abs(clip.x) > 1 || Math.abs(clip.y) > 1 || clip.transitionDuration < 0 || clip.transitionDuration > 10) return false;
    ids.add(clip.id);
    return true;
  }) };
}

export function makeClip(assetId: string, lane: Lane, duration: number, position: number): TimelineClip {
  return { id: crypto.randomUUID(), assetId, lane, position: snap(position), start: 0,
    end: duration, volume: 1, fit: "contain", scale: 1, x: 0, y: 0, transition: "cut", transitionDuration: 0 };
}

export function splitClip(clip: TimelineClip, cursor: number): [TimelineClip, TimelineClip] | null {
  const split = snap(cursor - clip.position);
  if (split < minClip || length(clip) - split < minClip) return null;
  const cut = snap(clip.start + split);
  return [{ ...clip, end: cut }, {
    ...clip, id: crypto.randomUUID(), position: snap(cursor), start: cut, transition: "cut", transitionDuration: 0,
  }];
}

export function detachAudio(clip: TimelineClip): [TimelineClip, TimelineClip] {
  return [{ ...clip, volume: 0 }, {
    ...clip, id: crypto.randomUUID(), lane: "audio", transition: "cut", transitionDuration: 0,
  }];
}

export function sortLane(clips: TimelineClip[], lane: Lane) {
  return clips.filter(clip => clip.lane === lane).sort((a, b) => a.position - b.position);
}

export function renderableVideo(clips: TimelineClip[]) {
  const list = sortLane(clips, "video");
  return list.every((clip, index) => {
    if (!index) return clip.transition === "cut";
    const previous = list[index - 1];
    const overlap = snap(endAt(previous) - clip.position);
    return (overlap > 0 || clip.transition === "cut") &&
      overlap < Math.min(length(previous), length(clip)) &&
      (clip.transition === "cut" || Math.abs(overlap - clip.transitionDuration) < 1 / 30);
  });
}

/** Reflow sequential video tracks without modifying source cuts or audio lanes. */
export function reflowVideo(clips: TimelineClip[], ordered = sortLane(clips, "video")): TimelineClip[] {
  let previous: TimelineClip | undefined;
  const next = ordered.map(clip => {
    const limit = previous ? Math.min(length(previous), length(clip)) - minClip : 0;
    const overlap = previous && clip.transition !== "cut" && limit >= minClip
      ? snap(clamp(clip.transitionDuration, minClip, limit)) : 0;
    const result: TimelineClip = { ...clip, position: previous ? snap(endAt(previous) - overlap) : 0,
      transition: overlap ? clip.transition : "cut", transitionDuration: overlap };
    previous = result;
    return result;
  });
  return [...next, ...clips.filter(clip => clip.lane !== "video")];
}

/** Adjust only the selected boundary and shift following clips by the same delta. */
export function placeVideoTransition(clips: TimelineClip[], selectedId: string, transition: Transition, seconds: number): TimelineClip[] {
  const ordered = sortLane(clips, "video");
  const index = ordered.findIndex(clip => clip.id === selectedId);
  if (index <= 0) return clips;
  const previous = ordered[index - 1], selected = ordered[index];
  const limit = Math.min(length(previous), length(selected)) - minClip;
  const overlap = transition !== "cut" && limit >= minClip ? snap(clamp(seconds, minClip, limit)) : 0;
  const position = snap(endAt(previous) - overlap);
  const delta = position - selected.position;
  const following = new Set(ordered.slice(index + 1).map(clip => clip.id));
  return clips.map(clip => clip.id === selectedId
    ? { ...clip, position, transition: overlap ? transition : "cut", transitionDuration: overlap }
    : following.has(clip.id) ? { ...clip, position: snap(clip.position + delta) } : clip);
}
