import test from "node:test";
import assert from "node:assert/strict";
import { selectFlowProductReferences, selectProductPhotos } from "../src/lib/product-campaign-photos.ts";

test("uploaded references deduplicate by content, preserve order and reject excess or invalid images", async () => {
  const image = (bytes, name) => new File([bytes], name + ".png", { type: "image/png" });
  const front = image("front", "front");
  const side = image("side", "side");
  assert.deepEqual(await selectProductPhotos([front, image("front", "copy"), side], 2), [front, side]);
  await assert.rejects(selectProductPhotos([front, side], 1), /até 1 fotos/);
  await assert.rejects(selectProductPhotos([new File(["text"], "text.txt")], 2), /JPEG, PNG ou WebP/);
});
test("Flow reserves a reference for the presenter and keeps the one-image workflow", () => {
  assert.deepEqual(selectFlowProductReferences("front", []), ["front"]);
  assert.deepEqual(selectFlowProductReferences("front", ["side", "back", "box"]), ["front", "side", "back"]);
  assert.deepEqual(selectFlowProductReferences("front", ["side", "back"], "presenter"), ["front", "presenter", "side"]);
});
