export const maxDriveVideoBytes = 50_000_000;
export const driveFileId = /^[A-Za-z0-9_-]{10,160}$/;
export const driveVideoName = /^historia-[a-f0-9]{8}\.mp4$/i;

export class VideoUploadError extends Error {
  readonly status: number;
  readonly reason: string;

  constructor(status: number, reason: string) {
    super(reason);
    this.status = status;
    this.reason = reason;
  }
}

export async function readDriveVideo(request: Request) {
  if (!request.body) throw new VideoUploadError(400, "invalid_video");
  const reader = request.body.getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxDriveVideoBytes) {
        await reader.cancel();
        throw new VideoUploadError(413, "video_too_large");
      }
      parts.push(value.slice().buffer);
    }
  } finally {
    reader.releaseLock();
  }
  const video = new Blob(parts, { type: "video/mp4" });
  const header = new Uint8Array(await video.slice(0, 12).arrayBuffer());
  if (size < 16 || String.fromCharCode(...header.subarray(4, 8)) !== "ftyp") {
    throw new VideoUploadError(400, "invalid_video");
  }
  return video;
}

export function driveMultipart(id: string, name: string, video: Blob) {
  const boundary = "drive_" + crypto.randomUUID();
  const metadata = JSON.stringify({ id, name, mimeType: "video/mp4", appProperties: { source: "story-editor" } });
  return {
    contentType: "multipart/related; boundary=" + boundary,
    body: new Blob([
      "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",
      metadata,
      "\r\n--" + boundary + "\r\nContent-Type: video/mp4\r\n\r\n",
      video,
      "\r\n--" + boundary + "--\r\n",
    ]),
  };
}

export async function sendDriveVideo(authorization: string, id: string, name: string, video: Blob, send = fetch) {
  const endpoint = "https://www.googleapis.com/upload/drive/v3/files?fields=id&uploadType=";
  const redirect = "error" as const;
  if (video.size <= 5_000_000) {
    const { contentType, body } = driveMultipart(id, name, video);
    return send(endpoint + "multipart", {
      method: "POST", headers: { Authorization: authorization, "Content-Type": contentType },
      body, redirect, signal: AbortSignal.timeout(90000),
    });
  }

  const session = await send(endpoint + "resumable", {
    method: "POST", headers: {
      Authorization: authorization,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(video.size),
    },
    body: JSON.stringify({ id, name, mimeType: "video/mp4", appProperties: { source: "story-editor" } }),
    redirect, signal: AbortSignal.timeout(15000),
  });
  if (!session.ok) return session;

  const location = new URL(session.headers.get("location") ?? "about:blank");
  if (!["https://www.googleapis.com", "https://content.googleapis.com"].includes(location.origin) ||
      location.pathname !== "/upload/drive/v3/files" || location.username || location.password ||
      !location.searchParams.get("upload_id")) throw new Error("Invalid Google Drive upload location");
  return send(location, {
    method: "PUT", headers: { "Content-Type": "video/mp4", "Content-Range": "bytes 0-" + (video.size - 1) + "/" + video.size },
    body: video, redirect, signal: AbortSignal.timeout(90000),
  });
}
