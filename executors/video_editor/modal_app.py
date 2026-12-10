"""Isolated on-demand FFmpeg renderer for the Histórias editor."""
import hmac
import json
import math
import os
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

import modal
from fastapi import Header, HTTPException

app = modal.App("mv-story-video-editor")
image = (modal.Image.debian_slim(python_version="3.12")
         .apt_install("ffmpeg")
         .pip_install("fastapi==0.115.14", "httpx==0.28.1")
         .add_local_file(Path(__file__).with_name("render.py"), "/root/story_editor_render.py"))
secret = modal.Secret.from_name("mv-story-video-editor")
UUID = re.compile(r"^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$", re.I)
TOKEN = re.compile(r"^[a-f0-9]{64}$")
CHUNK = 4 * 1024 * 1024


def validate_envelope(payload):
    parsed = urlsplit(payload["callback"])
    origin = os.environ["STORY_EDITOR_CALLBACK_ORIGIN"].rstrip("/")
    if (f"{parsed.scheme}://{parsed.netloc}" != origin or parsed.scheme != "https"
            or parsed.path != "/functions/v1/editor-drive" or parsed.query or parsed.fragment
            or not UUID.fullmatch(payload["jobId"]) or not TOKEN.fullmatch(payload["token"])):
        raise ValueError("Invalid job")
    clips = payload["clips"]
    if not isinstance(clips, list) or not 1 <= len(clips) <= 120 or payload["resolution"] not in (720, 1080):
        raise ValueError("Invalid timeline")
    for clip in clips:
        if not UUID.fullmatch(clip["assetId"]) or clip["lane"] not in ("video", "audio"):
            raise ValueError("Invalid clip")
        for key in ("position", "start", "end", "volume", "x", "y", "scale"):
            if type(clip[key]) not in (int, float) or not math.isfinite(clip[key]):
                raise ValueError("Invalid clip values")


@app.function(image=image, secrets=[secret], timeout=1800, cpu=4, memory=8192, scaledown_window=30, max_containers=2)
def process(payload):
    import httpx
    from story_editor_render import AudioClip, VideoClip, probe, render

    validate_envelope(payload)
    headers = {"Authorization": "Bearer " + payload["token"], "X-Editor-Job": payload["jobId"]}
    clips = payload["clips"]
    callback = payload["callback"]

    with httpx.Client(timeout=httpx.Timeout(120, connect=20), follow_redirects=False) as client:
        def call(action, body=None, part=None, extra=None):
            response = client.post(callback, headers={**headers, "X-Editor-Worker": action, **(extra or {})},
                                   json=body if part is None else None, content=part)
            response.raise_for_status()
            return response.json()

        last = -1.0

        def publish(progress):
            nonlocal last
            value = round(progress * 20) / 20
            if value > last:
                call("progress", {"status": "rendering", "progress": value * .85})
                last = value

        try:
            publish(0)
            with TemporaryDirectory(prefix="mv-story-editor-") as folder:
                directory = Path(folder)
                paths = {}
                total_bytes = 0
                for asset in dict.fromkeys(clip["assetId"] for clip in clips):
                    source = directory / asset
                    with client.stream("POST", callback, headers={**headers, "X-Editor-Worker": "media",
                                                                  "X-Editor-Asset": asset}) as response:
                        response.raise_for_status()
                        with source.open("xb") as file:
                            for piece in response.iter_bytes(1024 * 1024):
                                total_bytes += len(piece)
                                if total_bytes > 3_000_000_000:
                                    raise ValueError("Render media exceeds 3 GB")
                                file.write(piece)
                    paths[asset] = source
                video, audio = [], []
                for clip in sorted(clips, key=lambda item: item["position"]):
                    source = paths[clip["assetId"]]
                    if clip["lane"] == "video":
                        video.append(VideoClip(source, clip["start"], clip["end"], fit=clip["fit"],
                                               transition=clip["transition"], position=clip["position"],
                                               volume=clip["volume"], scale=clip["scale"], x=clip["x"], y=clip["y"]))
                    else:
                        audio.append(AudioClip(source, clip["start"], clip["end"], clip["position"], volume=clip["volume"]))
                output = directory / "montage.mp4"
                render(video, audio, output, height=1280 if payload["resolution"] == 720 else 1920, progress=publish)
                info = probe(output)
                kinds = {stream["codec_type"]: stream for stream in info["streams"]}
                if (kinds.get("video", {}).get("codec_name") != "h264"
                        or kinds.get("audio", {}).get("codec_name") != "aac"
                        or float(info["format"]["duration"]) <= 0):
                    raise RuntimeError("Invalid rendered file")
                total = output.stat().st_size
                state = call("start_upload", {"name": f"historia-{payload['jobId'][:8]}.mp4", "bytes": total})
                offset = state["offset"]
                call("progress", {"status": "uploading", "progress": .85})
                with output.open("rb") as file:
                    while not state["done"]:
                        file.seek(offset)
                        part = file.read(CHUNK)
                        for attempt in range(3):
                            try:
                                state = call("chunk", part=part, extra={"X-Editor-Offset": str(offset), "X-Editor-Size": str(len(part))})
                            except (httpx.HTTPError, json.JSONDecodeError):
                                state = call("upload_state", {})
                            if state["offset"] > offset or state["done"]:
                                break
                        else:
                            raise RuntimeError("Drive upload stalled")
                        offset = state["offset"]
                call("progress", {"status": "done", "progress": 1})
        except Exception:
            try:
                call("progress", {"status": "failed", "progress": 0})
            except Exception:
                pass
            # Avoid logging callback credentials or upload session URLs.
            raise RuntimeError("Story editor render failed") from None


def make_proxy(source, output):
    # Short GOPs improve random seeking; never modify the original.
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-i", str(source),
        "-map", "0:v:0", "-map", "0:a:0?", "-vf",
        "scale=w='min(854,iw)':h='min(854,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
        "-pix_fmt", "yuv420p", "-g", "15", "-keyint_min", "15",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", str(output),
    ], check=True, timeout=90)


def preview_proxy(payload):
    import httpx
    from fastapi.responses import Response
    parsed = urlsplit(payload["callback"])
    if (f"{parsed.scheme}://{parsed.netloc}" != os.environ["STORY_EDITOR_CALLBACK_ORIGIN"].rstrip("/")
            or parsed.scheme != "https" or parsed.path != "/functions/v1/editor-drive"
            or parsed.query or parsed.fragment or parsed.username or parsed.password
            or not UUID.fullmatch(payload["assetId"])
            or not UUID.fullmatch(payload["projectId"])
            or not UUID.fullmatch(payload["userId"])
            or not TOKEN.fullmatch(payload["signature"])
            or type(payload["expires"]) is not int):
        raise ValueError("Invalid proxy request")
    with TemporaryDirectory(prefix="mv-preview-") as folder:
        source = Path(folder) / "source"
        output = Path(folder) / "proxy.mp4"
        headers = {"Authorization": "Bearer " + payload["signature"],
                   "X-Editor-Worker": "proxy_media", "X-Editor-Asset": payload["assetId"],
                   "X-Editor-Project": payload["projectId"], "X-Editor-User": payload["userId"],
                   "X-Editor-Expires": str(payload["expires"])}
        with httpx.Client(timeout=httpx.Timeout(60, connect=15), follow_redirects=False) as client:
            with client.stream("POST", payload["callback"], headers=headers) as response:
                response.raise_for_status()
                total = 0
                with source.open("xb") as file:
                    for part in response.iter_bytes(1024 * 1024):
                        total += len(part)
                        if total > 250_000_000:
                            raise ValueError("Preview source too large")
                        file.write(part)
        make_proxy(source, output)
        if output.stat().st_size > 30_000_000:
            raise ValueError("Preview too large")
        return Response(output.read_bytes(), media_type="application/octet-stream")


@app.function(image=image, secrets=[secret], scaledown_window=30, timeout=150, cpu=2, memory=2048)
@modal.fastapi_endpoint(method="POST")
def start(payload: dict, authorization: str = Header(default="")):
    expected = "Bearer " + os.environ["STORY_EDITOR_RENDER_SECRET"]
    if not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401)
    if payload.get("mode") == "proxy":
        try:
            return preview_proxy(payload)
        except Exception:
            raise HTTPException(status_code=502, detail="Preview unavailable") from None
    try:
        validate_envelope(payload)
    except (KeyError, TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid render job") from None
    process.spawn(payload)
    return {"ok": True}
