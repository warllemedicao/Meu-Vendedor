import assert from "node:assert/strict";
import test from "node:test";
import {
  detachAudio, endAt, makeClip, readTimeline, renderableVideo, splitClip,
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
