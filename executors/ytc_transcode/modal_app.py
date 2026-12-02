"""Isolated private MP4 normalizer for YouTube Create -> Meu Vendedor.

Deploy as a separate Modal app; do not change Google Flow or Android robots.
Requires a Modal Secret named mv-ytc-transcode with MV_YTC_TRANSCODE_SECRET.
"""
import hmac
import json
import os
import subprocess
import tempfile
from pathlib import Path

import modal

app = modal.App("meu-vendedor-ytc-transcode")
image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .pip_install("fastapi==0.115.12", "uvicorn==0.34.2")
)

MAX_BYTES = 100 * 1024 * 1024


@app.function(
    image=image,
    secrets=[modal.Secret.from_name("mv-ytc-transcode")],
    timeout=240,
    min_containers=0,
    max_containers=2,
    scaledown_window=60,
)
@modal.concurrent(max_inputs=2)
@modal.asgi_app()
def gateway():
    from fastapi import FastAPI, HTTPException, Request
    from fastapi.responses import Response

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.post("/normalize")
    async def normalize(request: Request):
        key = os.environ.get("MV_YTC_TRANSCODE_SECRET", "")
        supplied = request.headers.get("x-ytc-transcode-secret", "")
        if not key or not hmac.compare_digest(supplied, key):
            raise HTTPException(status_code=401, detail="unauthorized")
        if request.headers.get("content-type", "").split(";")[0].strip() != "video/mp4":
            raise HTTPException(status_code=415, detail="mp4_required")
        if int(request.headers.get("content-length") or "0") > MAX_BYTES:
            raise HTTPException(status_code=413, detail="file_too_large")
        body = await request.body()
        if len(body) < 12 or len(body) > MAX_BYTES or body[4:8] != b"ftyp":
            raise HTTPException(status_code=415, detail="invalid_mp4")
        with tempfile.TemporaryDirectory(prefix="mv-ytc-") as directory:
            source = Path(directory) / "source.mp4"
            output = Path(directory) / "compatible.mp4"
            source.write_bytes(body)
            inspect = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries",
                 "format=duration:stream=codec_type,codec_name,width,height",
                 "-of", "json", str(source)],
                capture_output=True, text=True, timeout=20, check=False,
            )
            if inspect.returncode != 0:
                raise HTTPException(status_code=422, detail="invalid_media")
            info = json.loads(inspect.stdout)
            streams = info.get("streams", [])
            videos = [x for x in streams if x.get("codec_type") == "video"]
            if len(videos) != 1 or not any(x.get("codec_type") == "audio" for x in streams):
                raise HTTPException(status_code=422, detail="video_and_audio_required")
            duration = float(info.get("format", {}).get("duration") or "0")
            if not 0 < duration <= 120:
                raise HTTPException(status_code=422, detail="invalid_duration")
            result = subprocess.run(
                ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-i", str(source),
                 "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264",
                 "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                 "-profile:v", "high", "-c:a", "aac", "-b:a", "160k",
                 "-movflags", "+faststart", str(output)],
                capture_output=True, timeout=210, check=False,
            )
            if result.returncode or not output.is_file() or not output.stat().st_size:
                raise HTTPException(status_code=502, detail="transcode_failed")
            verify = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries",
                 "stream=codec_type,codec_name", "-of", "json", str(output)],
                capture_output=True, text=True, timeout=20, check=False,
            )
            if verify.returncode != 0:
                raise HTTPException(status_code=502, detail="validation_failed")
            codecs = {x.get("codec_type"): x.get("codec_name") for x in json.loads(verify.stdout).get("streams", [])}
            if codecs.get("video") != "h264" or codecs.get("audio") != "aac":
                raise HTTPException(status_code=502, detail="unsupported_transcoded_codec")
            return Response(
                output.read_bytes(),
                media_type="video/mp4",
                headers={"Cache-Control": "no-store", "X-Video-Codecs": "h264,aac"},
            )

    return api
