"""Exclusive automatic Products Flow admission, job output and recovery.

No selector or training changes; the ordinary executor remains the only generator.
"""
import asyncio
import os
import re
import secrets
import shutil
import tempfile
import time
from pathlib import Path
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

JOB = re.compile(r"^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$")

def install(app, robot):
    root = Path(robot.PROFILE_ROOT) / "automatic-products"
    marker = root / "reservation"
    admission = asyncio.Lock()
    in_flight = 0

    def owner():
        try:
            value = marker.read_text().strip()
        except FileNotFoundError:
            return None
        if not JOB.fullmatch(value):
            raise HTTPException(503, "automatic_reservation_invalid")
        return value

    def job(request):
        robot.authorize(request)
        value = request.headers.get("x-mv-auto-job", "")
        if not JOB.fullmatch(value):
            raise HTTPException(400, "automatic_job_invalid")
        return value

    async def persist():
        callback = getattr(robot, "persist_automatic_volume", None)
        if callback is not None:
            await callback()

    def output_path(value):
        return root / (value + ".mp4")

    def validate_mp4(path):
        try:
            size = path.stat().st_size
            with path.open("rb") as handle:
                valid = handle.read(12)[4:8] == b"ftyp"
            if 16 <= size <= robot.MAX_MANUAL_VIDEO_BYTES and valid:
                return size
        except OSError:
            pass
        return 0

    @app.middleware("http")
    async def protect(request: Request, call_next):
        nonlocal in_flight
        path = request.url.path
        if not path.startswith("/session/") or path in (
            "/session/status", "/session/video/file", "/session/automatic/claim", "/session/automatic/reservation",
            "/session/automatic/release", "/session/automatic/ticket", "/session/automatic/delete",
        ):
            return await call_next(request)
        async with admission:
            current = owner()
            supplied = request.headers.get("x-mv-auto-job")
            if (current and current != supplied) or (supplied and current != supplied):
                return JSONResponse({"detail": "automatic_browser_busy"}, status_code=409)
            in_flight += 1
        try:
            return await call_next(request)
        finally:
            async with admission:
                in_flight -= 1

    @app.get("/session/automatic/reservation")
    async def reservation(request: Request):
        job(request)
        async with admission:
            return {"owner": owner(), "running": robot.chrome_running(), "busy": bool(in_flight or robot.active_viewers)}

    @app.post("/session/automatic/claim")
    async def claim(request: Request):
        value = job(request)
        async with admission:
            current = owner()
            if current == value:
                return {"status": "reserved"}
            if current or in_flight or robot.chrome_running() or robot.active_viewers:
                return {"status": "busy"}
            root.mkdir(mode=0o700, parents=True, exist_ok=True)
            # O_EXCL is also safe against a concurrent process on the same volume.
            try:
                with marker.open("x") as handle:
                    handle.write(value)
                    handle.flush()
                    os.fsync(handle.fileno())
            except FileExistsError:
                return {"status": "busy"}
            await persist()
            robot.view_tickets.clear()
            # A previous manual generation must never satisfy this job's monitor.
            robot.generation_watch.update({"active": False, "ready": False, "failed": False, "baseline": [], "projectUrl": "", "newFirstObserved": False})
            return {"status": "reserved"}

    @app.post("/session/automatic/release")
    async def release(request: Request):
        value = job(request)
        payload = await request.json()
        require_output = payload.get("requireOutput") is True
        async with admission:
            current = owner()
            if require_output and not validate_mp4(output_path(value)):
                raise HTTPException(409, "automatic_video_not_confirmed")
            if not current:
                return {"status": "released"}
            if current != value or in_flight:
                raise HTTPException(409, "automatic_browser_busy")
            async with robot.lock:
                await robot.stop_browser()
                # Commit the job's result and profile only after Chrome has stopped.
                await persist()
                marker.unlink(missing_ok=True)
                await persist()
            return {"status": "released"}

    @app.post("/session/automatic/download")
    async def download(request: Request):
        value = job(request)
        if owner() != value:
            raise HTTPException(409, "automatic_browser_busy")
        target = output_path(value)
        size = validate_mp4(target)
        if size:
            return {"status": "download_completed", "outputId": value, "bytes": size}
        result = await robot.train_flow_download(request)
        video = result.get("video", {})
        selected = [item for item in robot.finished_mp4_files() if item["id"] == video.get("id")]
        if len(selected) != 1:
            raise HTTPException(409, "automatic_video_not_confirmed")
        tmp = target.with_suffix(".partial")
        try:
            shutil.copyfile(selected[0]["path"], tmp)
            if validate_mp4(tmp) != selected[0]["bytes"]:
                raise HTTPException(409, "automatic_video_not_confirmed")
            os.replace(tmp, target)
            # This file was identified by the automatic download, not a manual selection.
            # Keep only the verified job-owned MP4 to avoid accumulating two copies.
            try:
                Path(selected[0]["path"]).unlink()
            except OSError:
                print("mv_automatic_source_cleanup_failed", flush=True)  # Preserve the verified output.
            return {"status": "download_completed", "outputId": value, "bytes": selected[0]["bytes"]}
        finally:
            tmp.unlink(missing_ok=True)

    @app.post("/session/automatic/ticket")
    async def ticket(request: Request):
        value = job(request)
        async with admission:
            target = output_path(value)
            size = validate_mp4(target)
            if not size:
                raise HTTPException(404, "automatic_video_not_found")
            data = await request.json()
            origin = data.get("appOrigin")
            if origin != "https://meu-vendedor.httpsgithubcomwarllemedicaosunshine-budget-guidegit.workers.dev":
                raise HTTPException(400, "invalid_origin")
            with tempfile.NamedTemporaryFile(prefix="mv-auto-", suffix=".mp4", delete=False) as tmp:
                with target.open("rb") as source:
                    shutil.copyfileobj(source, tmp)
                path = tmp.name
            token = secrets.token_urlsafe(32)
            for old, info in list(robot.video_download_tickets.items()):
                if info["expires"] < time.time():
                    robot.video_download_tickets.pop(old, None)
                    Path(info["path"]).unlink(missing_ok=True)
            robot.video_download_tickets[token] = {"path": path, "origin": origin, "expires": time.time()+180, "automaticJob": value}
            return {"ticket": token, "bytes": size}

    @app.post("/session/automatic/delete")
    async def delete_output(request: Request):
        value = job(request)
        if (await request.json()).get("confirm") is not True:
            raise HTTPException(400, "confirmation_required")
        async with admission:
            # The volume also contains the browser profile. Never commit while Chrome is active.
            if owner() or in_flight or robot.chrome_running() or robot.active_viewers:
                raise HTTPException(409, "automatic_browser_busy")
            target = output_path(value)
            for old, info in list(robot.video_download_tickets.items()):
                if info.get("automaticJob") == value:
                    robot.video_download_tickets.pop(old, None)
                    Path(info["path"]).unlink(missing_ok=True)
            target.unlink(missing_ok=True)
            await persist()
            return {"status": "deleted", "outputId": value}

    return owner
