import assert from "node:assert/strict";
import test from "node:test";
import {
  cursorAfterClipEdit, detachAudio, endAt, makeClip, previewTime, readTimeline, renderableVideo, reflowVideo, placeVideoTransition, splitClip,
} from "../src/lib/stories/video_editor/timeline.ts";

test("split creates independent occurrences of the original and preserves source offsets", () => {
  const clip = { ...makeClip("asset", "video", 13, 5), start: 2, end: 12 };
  const [left, right] = splitClip(clip, 8);
  assert.equal(left.end, 5);
  assert.equal(endAt(left), 8);
  assert.equal(right.start, 5);
  assert.equal(right.position, 8);
  assert.equal(right.assetId, left.assetId);
  assert.notEqual(right.id, left.id);
  assert.equal(splitClip(clip, 5), null);
});

test("detached audio mutes its source clip and keeps an independent position", () => {
  const clip = { ...makeClip("asset", "video", 4, 2), volume: .7 };
  const [silent, sound] = detachAudio(clip);
  assert.equal(silent.volume, 0);
  assert.equal(sound.volume, .7);
  assert.equal(sound.lane, "audio");
  assert.equal(sound.position - 1, 1);
  assert.notEqual(sound.id, silent.id);
});

test("saved timelines keep duplicate assets and validate an overlap by duration", () => {
  const a = makeClip("same file", "video", 4, 0);
  const b = { ...makeClip("same file", "video", 3, 3.5), transition: "dissolve", transitionDuration: .5 };
  assert.equal(renderableVideo([a, b]), true);
  assert.equal(renderableVideo([a, { ...b, position: 4.5 }]), false);
  const saved = readTimeline(JSON.parse(JSON.stringify({ version: 2, clips: [a, b, b] })));
  assert.deepEqual(saved.clips, [a, b]);
});

test("moving a video right and left keeps the same source frame in the preview", () => {
  const source = { ...makeClip("asset", "video", 8, 2), start: 2 };
  const right = { ...source, position: 12 };
  const left = { ...source, position: 0 };
  const movedTime = cursorAfterClipEdit(source, right, 4);
  assert.equal(movedTime, 14);
  assert.equal(cursorAfterClipEdit(right, left, movedTime), 2);
  assert.equal(cursorAfterClipEdit(source, right, 0), right.position);
});

test("preview stays on a valid frame after trimming or reaching the end", () => {
  const clip = makeClip("asset", "video", 8, 0);
  const trimmed = { ...clip, start: 4, end: 6, position: 4 };
  assert.equal(cursorAfterClipEdit(clip, trimmed, 1), 4);
  const lastFrame = cursorAfterClipEdit(clip, trimmed, 7);
  assert.ok(lastFrame >= 5.9 && lastFrame < endAt(trimmed));
  assert.equal(previewTime(3, 6), 3);
  assert.equal(previewTime(6, 6), lastFrame);
  assert.equal(previewTime(0, 0), 0);
});

test("reflow closes all subsequent gaps and restores cuts without moving detached audio", () => {
  const a = makeClip("a", "video", 10, 0);
  const b = {...makeClip("b", "video", 10, 10), transition:"dissolve", transitionDuration:.5};
  const c = makeClip("c", "video", 10, 20);
  const sound = makeClip("audio", "audio", 2, 1);
  const result = reflowVideo([a,b,c,sound]);
  assert.deepEqual(result.map(clip=>clip.position), [0,9.5,19.5,1]);
  assert.ok(renderableVideo(result));
  assert.deepEqual(reflowVideo(result.map(clip=>clip.id===b.id?{...clip,transition:"cut"}:clip)).map(clip=>clip.position),[0,10,20,1]);
});

test("changing a transition shifts downstream clips while preserving intentional earlier gaps", () => {
  const a = makeClip("a", "video", 10, 2);
  const b = makeClip("b", "video", 10, 12);
  const c = makeClip("c", "video", 10, 22);
  const placed = placeVideoTransition([a,b,c],b.id,"dissolve",.5);
  assert.deepEqual(placed.map(clip=>clip.position),[2,11.5,21.5]);
  assert.deepEqual(placeVideoTransition(placed,b.id,"cut",0).map(clip=>clip.position),[2,12,22]);
});
