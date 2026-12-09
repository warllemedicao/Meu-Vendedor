import assert from "node:assert/strict";
import test from "node:test";
import { driveMultipart, maxDriveVideoBytes, readDriveVideo, sendDriveVideo } from "../supabase/functions/editor-drive/upload.ts";

const video = new Uint8Array([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]);

test("Drive multipart preserves the original bytes and the reserved file ID", async () => {
  const mp4 = await readDriveVideo(new Request("https://example.invalid", { method: "POST", body: video }));
  const id = "reserved-file-id";
  const name = "historia-1234abcd.mp4";
  const { body, contentType } = driveMultipart(id, name, mp4);
  const boundary = contentType.split("boundary=")[1];
  const payload = Buffer.from(await body.arrayBuffer());
  assert.ok(payload.includes(Buffer.from(video)));
  assert.ok(payload.includes(JSON.stringify({ id, name, mimeType: "video/mp4", appProperties: { source: "story-editor" } })));
  assert.ok(payload.subarray(-boundary.length - 8).equals(Buffer.from("\r\n--" + boundary + "--\r\n")));
});

test("Drive upload rejects a non-MP4 and caps a streamed body", async () => {
  const build = body => new Request("https://example.invalid", { method: "POST", body, duplex: "half" });
  await assert.rejects(readDriveVideo(build(new Uint8Array(16))), { reason: "invalid_video" });
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(maxDriveVideoBytes + 1)); },
    cancel() { cancelled = true; },
  });
  await assert.rejects(readDriveVideo(build(body)), { status: 413 });
  assert.equal(cancelled, true);
});

test("larger videos use a server-side resumable session and never forward auth to its URL", async () => {
  const fullVideo = new Blob([new Uint8Array(5_000_001)], { type: "video/mp4" });
  const calls = [];
  const send = async (url, options) => {
    calls.push([String(url), options]);
    return options.method === "POST"
      ? new Response(null, { headers: { Location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=test" } })
      : Response.json({ id: "reserved-file-id" });
  };
  const response = await sendDriveVideo("Bearer test", "reserved-file-id", "historia-1234abcd.mp4", fullVideo, send);
  assert.equal((await response.json()).id, "reserved-file-id");
  assert.match(calls[0][0], /uploadType=resumable/);
  assert.equal(calls[1][1].method, "PUT");
  assert.equal(calls[1][1].body, fullVideo);
  assert.equal(calls[1][1].headers.Authorization, undefined);
  assert.equal(calls[1][1].headers["Content-Range"], "bytes 0-5000000/5000001");
});
