"""Compatibility-only HTTP control layer. Never modify the trained app.py routines."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import shutil
import stat
import time
import uuid
from pathlib import Path
from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, FileResponse
import httpx


# Fixed error codes from the unmodified trained controller. Do not expose arbitrary
# exception messages or page content through the browser / Edge interface.
SAFE_NATIVE_ERRORS = frozenset({
    "no_context", "flow_page_not_active", "new_project_button_not_found",
    "flow_project_not_active", "prompt_field_not_unique",
    "flow_upload_action_not_found", "flow_upload_incomplete",
    "flow_add_elements_not_found", "flow_add_elements_ambiguous",
    "flow_image_rights_unresolved", "flow_reference_selection_unavailable",
    "flow_reference_include_unavailable",
    "flow_reference_library_closed_before_second",
    "flow_reference_count_unsupported", "flow_settings_button_not_found",
    "flow_settings_button_ambiguous", "flow_settings_panel_not_found",
    "flow_settings_option_not_found", "flow_settings_model_unverified",
    "flow_settings_save_not_found", "flow_settings_save_unverified",
    "flow_settings_never_not_found", "flow_settings_never_unverified",
    "flow_settings_missing_confirmation", "flow_settings_missing_image_ratio",
    "flow_settings_missing_image_count", "flow_settings_missing_video_ratio",
    "flow_settings_missing_video_count", "flow_settings_missing_image_model",
    "flow_generate_button_unverified", "flow_interaction_failed",
    "browser_not_running", "invalid_draft",
    "image_rights_confirmation_required",
    "flow_video_project_not_unique", "flow_video_download_control_not_unique",
    "flow_video_download_not_started", "flow_video_not_unique",
    "flow_video_editor_not_open", "flow_native_download_behavior_unverified",
    "flow_video_download_failed",
})


def recent_stage_events(status):
    """Read-only, bounded evidence after the latest stage start; no DOM or secrets."""
    all_events = (status.get("diagnostics") or {}).get("events", [])
    if not isinstance(all_events, list):
        return []
    events = [
        {"code": item["code"], **({"at": item["at"]} if isinstance(item.get("at"), int) else {})}
        for item in all_events[-20:]
        if isinstance(item, dict)
        and isinstance(item.get("code"), str)
        and re.fullmatch(r"[a-z][a-z0-9_]{2,63}", item["code"])
    ]
    latest_start = next((i for i in range(len(events) - 1, -1, -1)
                         if events[i]["code"] == "stage_started"), None)
    return events[latest_start:] if latest_start is not None else events


def stage_diagnostic(code, events):
    names = [event["code"] for event in events]
    if code == "new_project_button_not_found":
        return "new_project_locator"
    if code == "flow_project_not_active":
        return "project_navigation"
    if code == "prompt_field_not_unique":
        return "prompt_locator"
    if code == "flow_page_not_active":
        return "flow_tab"
    if "stage_prompt_filled" in names:
        if "click_generate" in names:
            return "generation"
        if "click_settings" in names:
            return "settings"
        return "references_or_settings"
    if "click_prompt" in names:
        return "prompt"
    if "click_new_project" in names:
        return "project_navigation"
    return "project_discovery"


def register_compat(api, profile_volume, owner_dir=None):
    """Register the legacy Histórias control contract without altering trained routes."""
    owner_path = Path(owner_dir or "/data/browser") / "historia-owner.sha256"
    # One private in-process job per authenticated owner; no video URLs exposed.
    auto_job = {"status": "idle", "attempt": 0, "reason": "not_started"}
    auto_task = None

    def auto_snapshot():
        return {key: auto_job[key] for key in
                ("runId", "jobId", "projectId", "sceneNumber", "status", "attempt", "elapsedSeconds", "reason", "bytes")
                if key in auto_job}

    @api.post("/session/video/train-existing")
    async def train_existing(request: Request):
        control_secret = os.environ.get("MV_BROWSER_CONTROL_SECRET", "")
        if len(control_secret) < 32 or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + control_secret
        ):
            raise HTTPException(401, "unauthorized")
        from story_download_training_b import train_existing_library_video
        return await train_existing_library_video()

    secret = os.environ.get("MV_BROWSER_CONTROL_SECRET", "")
    origin = os.environ.get("MV_BROWSER_PUBLIC_ORIGIN", "").rstrip("/")

    selector_patch_lock = asyncio.Lock()

    async def native(method, path, payload=None, *, caller_mode="run-test"):
        headers = {"Authorization": "Bearer " + secret}
        # Only during Stage A and its readiness checks, temporarily reuse the
        # proven B gallery locator. Never edit the original trained modules.
        patch_selectors = path in ("/session/stage", "/session/video/generated-ready")
        if patch_selectors:
            await selector_patch_lock.acquire()
        original_settings = None
        original_generate_click = None
        trained = None
        original_selectors = {}
        selector_module = None
        try:
            if patch_selectors:
                import flow_video_download as selector_module
                from story_download_training_b_selector import (
                    gallery_thumbnail_fingerprints, _open_completed_video,
                    _locate_editor_download,
                )
                replacements = {
                    "gallery_thumbnail_fingerprints": gallery_thumbnail_fingerprints,
                }
                if path == "/session/video/generated-ready":
                    replacements.update({
                        "_open_completed_video": _open_completed_video,
                        "_locate_editor_download": _locate_editor_download,
                    })
                for name, new_fn in replacements.items():
                    original_selectors[name] = getattr(selector_module, name)
                    setattr(selector_module, name, new_fn)

            # Preserve the established Histórias-only agent settings override.
            # It is restored even when the native controller throws an error.
            import sys
            trained = sys.modules.get("app") if path == "/session/stage" else None
            if trained is not None and hasattr(trained, "configure_flow_agent"):
                from story_video_settings import configure_story_video_settings, VIDEO_EVENTS
                original_settings = trained.configure_flow_agent
                trained.DIAGNOSTIC_CODES = trained.DIAGNOSTIC_CODES | VIDEO_EVENTS
                trained.configure_flow_agent = configure_story_video_settings
            if trained is not None:
                # Observe the SAME trained click in both callers, without introducing
                # any extra delay before Generate.
                original_generate_click = trained.click_flow_generate
                async def observed_generate(*args, **kwargs):
                    # Only numeric viewport metrics and tab count are logged;
                    # never capture prompts, images, URLs, cookies or HTML.
                    try:
                        page = args[0] if args else kwargs.get("page")
                        if page is not None:
                            viewport = await page.evaluate("""() => ({
                                width: window.innerWidth, height: window.innerHeight,
                                dpr: window.devicePixelRatio,
                                scale: window.visualViewport?.scale ?? null,
                                visible: document.visibilityState === 'visible'
                            })""")
                            if isinstance(viewport, dict):
                                metrics = {
                                    "mode": caller_mode,
                                    "width": viewport.get("width"),
                                    "height": viewport.get("height"),
                                    "dpr": viewport.get("dpr"),
                                    "scale": viewport.get("scale"),
                                    "visible": viewport.get("visible"),
                                    "tabs": len(page.context.pages),
                                }
                                print("mv_flow_generate_viewport " + json.dumps(metrics), flush=True)
                    except Exception:
                        print("mv_flow_generate_viewport_unavailable", flush=True)
                    try:
                        return await original_generate_click(*args, **kwargs)
                    except RuntimeError as exc:
                        if str(exc) != "flow_generate_button_unverified":
                            raise
                        # The original prompt-bottom geometry fails when long
                        # text expands the composer. Use a unique same-composer
                        # DOM target, never a fixed X/Y or blind click.
                        from story_generate_locator import click_story_generate_fallback
                        page = args[0] if args else kwargs.get("page")
                        prompt_control = args[1] if len(args) > 1 else kwargs.get("prompt_control")
                        return await click_story_generate_fallback(
                            page, trained.record_event, trained.show_red_click,
                            prompt_control=prompt_control
                        )
                trained.click_flow_generate = observed_generate

            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=api),
                base_url="http://localhost",
                timeout=105,
            ) as client:
                response = await client.request(method, path, headers=headers, json=payload)
        finally:
            if original_settings is not None:
                trained.configure_flow_agent = original_settings
            if original_generate_click is not None:
                trained.click_flow_generate = original_generate_click
            if selector_module is not None:
                for name, prior in original_selectors.items():
                    setattr(selector_module, name, prior)
            if patch_selectors:
                selector_patch_lock.release()
        if response.status_code >= 400:
            # Return only fixed codes produced by the original trained controller.
            # Never return page content, prompts or credentials.
            code = "hist_flow_native_operation_failed"
            try:
                candidate = response.json().get("detail")
                if isinstance(candidate, str) and candidate in SAFE_NATIVE_ERRORS:
                    code = candidate
            except (ValueError, AttributeError, TypeError):
                pass
            raise HTTPException(409 if response.status_code < 500 else 503, code)
        return response.json()


    async def close_scene_chrome(*, cleanup_download=False):
        # Stop the dedicated Chrome while keeping the Google account profile.
        await native("POST", "/session/stop")
        # A successful stop response alone does not prove the remote session
        # is closed; never free a job lock before confirming status.
        stopped = await native("GET", "/session/status")
        if stopped.get("running") is not False:
            raise HTTPException(503, "browser_close_failed")
        if cleanup_download:
            # Delete only the exact last downloaded MP4 after permanent upload.
            marker = owner_path.parent / "historia-last-video.json"
            try:
                import app as browser_service
                if marker.is_file() and not marker.is_symlink():
                    record = json.loads(marker.read_text("ascii"))
                    matches = [p for p in browser_service.finished_mp4_files()
                               if p["id"] == record.get("id")]
                    if len(matches) == 1:
                        file = matches[0]["path"]
                        root = Path(browser_service.DOWNLOAD_DIR).resolve()
                        if file.is_file() and not file.is_symlink() and root in file.resolve().parents:
                            file.unlink()
                    marker.unlink(missing_ok=True)
            except (OSError, ValueError, KeyError, TypeError):
                pass
        # Optional non-auth cache removal, only after process is stopped.
        try:
            import app as browser_service
            profile = Path(browser_service.selected_chrome_profile()).resolve()
            for sub in ("Default/Cache", "Default/Code Cache", "Default/GPUCache", "ShaderCache"):
                folder = profile.joinpath(sub)
                if folder.is_dir() and not folder.is_symlink() and profile in folder.resolve().parents:
                    shutil.rmtree(folder)
        except (OSError, ValueError, AttributeError):
            pass

    @api.post("/control")
    async def story_control(request: Request):
        nonlocal auto_job, auto_task
        if len(secret) < 32 or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + secret
        ):
            raise HTTPException(401, "unauthorized")
        raw = await request.body()
        if len(raw) > 4_100_000:
            raise HTTPException(413, "payload_too_large")
        try:
            body = json.loads(raw)
        except (ValueError, TypeError):
            raise HTTPException(400, "invalid_request") from None
        if not isinstance(body, dict):
            raise HTTPException(400, "invalid_request")
        action, key = body.get("action"), body.get("userKey")
        if action not in ("start", "start-hidden", "status", "disconnect", "verify", "health", "save", "run-test", "scene-generate", "scene-finish", "scene-abort", "train-download", "video-file", "auto-status"):
            raise HTTPException(400, "invalid_action")
        if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{64}", key):
            raise HTTPException(400, "invalid_user_key")
        digest = hashlib.sha256(key.encode("ascii")).hexdigest()

        # Personal browser: persist one owner, never allow another user to see
        # the shared native Chrome profile. Pinning uses an exclusive file create.
        if not owner_path.exists():
            if action not in ("start", "start-hidden"):
                return {"active": False, "ready": action == "health", "generationReady": False}
            owner_path.parent.mkdir(parents=True, exist_ok=True)
            try:
                fd = os.open(str(owner_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "w", encoding="ascii") as file:
                    file.write(digest)
                await profile_volume.commit.aio()
            except FileExistsError:
                pass
        saved = owner_path.read_text(encoding="ascii").strip()
        if not hmac.compare_digest(saved, digest):
            raise HTTPException(403, "hist_flow_owner_mismatch")

        if action == "auto-status":
            return auto_snapshot()
        if action == "health":
            result = await native("GET", "/health")
            return {"ready": bool(result.get("configured")), "generationReady": bool(result.get("ready"))}
        if action == "status":
            result = await native("GET", "/session/status")
            return {"active": bool(result.get("running"))}
        if action in ("start", "start-hidden"):
            # Starting or reopening the same Chrome is harmless even when a
            # scene job is active or an old monitor state remains in memory.
            # Only scene-generate must enforce the exclusive generation lock.
            await native("POST", "/session/start", {"purpose": "flow"})
            if action == "start-hidden":
                return {"active": True}

            ticket = await native("POST", "/session/view-ticket")
            token = ticket.get("ticket")
            if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
                raise HTTPException(503, "view_ticket_unavailable")
            return {"active": True, "liveViewUrl": origin + "/view#" + token}
        if action in ("disconnect", "save"):
            if auto_task is not None and not auto_task.done():
                auto_task.cancel()
                auto_job.update({"status": "cancelled", "reason": "browser_closed"})
            await native("POST", "/session/stop")
            if action == "save":
                return {"active": False, "loginSaved": True, "cookieCount": 0}
            return {"active": False}
        if action in ("scene-finish", "scene-abort"):
            job_id = body.get("jobId")
            if not isinstance(job_id, str) or not re.fullmatch(
                r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", job_id):
                raise HTTPException(400, "invalid_scene_job")
            if auto_job.get("jobId") != job_id:
                raise HTTPException(409, "scene_job_mismatch")
            if action == "scene-finish" and auto_job.get("status") != "completed":
                raise HTTPException(409, "scene_video_not_ready")
            if action == "scene-abort" and auto_task is not None and not auto_task.done():
                auto_task.cancel()
            try:
                await close_scene_chrome(cleanup_download=action == "scene-finish")
            except Exception:
                auto_job.update({"status": "closing_failed", "reason": "browser_close_failed"})
                raise HTTPException(503, "browser_close_failed") from None
            auto_job.update({"status": "stored" if action == "scene-finish" else "failed",
                             "reason": "stored" if action == "scene-finish" else "browser_closed"})
            return {"active": False, "closed": True}
        if action == "verify":
            status = await native("GET", "/session/status")
            if not status.get("running"):
                return {"active": False}
            result = await native("GET", "/session/inspect")
            return {"active": True, "observed": {
                "editor": bool(result.get("flowProjectOpen")),
                "loginRequired": False,
                "credits": None,
            }}
        if action == "video-file":
            # Same single-user pinning as /control and no public file path.
            # Transfer only the MP4 ID explicitly confirmed by Training B.
            import time
            import stat
            import app as browser_service
            marker = owner_path.parent / "historia-last-video.json"
            try:
                if marker.is_symlink() or not marker.is_file():
                    raise ValueError("no_marker")
                record = json.loads(marker.read_text(encoding="ascii"))
                file_id = record.get("id")
                when = record.get("at")
                if not isinstance(file_id, str) or not re.fullmatch(r"[0-9a-f]{64}", file_id):
                    raise ValueError("invalid_id")
                if type(when) is not int or not (0 <= time.time() - when <= 86400):
                    raise ValueError("expired_marker")
                matches = [entry for entry in browser_service.finished_mp4_files()
                           if entry["id"] == file_id]
                if len(matches) != 1:
                    raise ValueError("mp4_not_found")
                target = matches[0]["path"]
                metadata = target.lstat()
                if not stat.S_ISREG(metadata.st_mode) or target.is_symlink():
                    raise ValueError("unsafe_file")
                return FileResponse(
                    path=str(target), media_type="video/mp4",
                    filename="historia-flow.mp4", content_disposition_type="attachment",
                    headers={"Cache-Control": "private, no-store",
                             "X-Content-Type-Options": "nosniff"})
            except (OSError, ValueError, TypeError, KeyError, json.JSONDecodeError):
                raise HTTPException(404, "flow_video_file_unavailable") from None
        if action == "train-download":
            if body.get("downloadConfirmed") is not True:
                raise HTTPException(400, "download_confirmation_required")
            return await native("POST", "/session/video/train-existing", {})
        if action in ("run-test", "scene-generate"):
            scene_mode = action == "scene-generate"
            scene_meta = None
            if scene_mode:
                job_id, project_id, scene_number = (body.get("jobId"), body.get("projectId"), body.get("sceneNumber"))
                if (not isinstance(job_id, str) or not isinstance(project_id, str)
                        or not all(re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", v) for v in (job_id, project_id))
                        or type(scene_number) is not int or not 1 <= scene_number <= 12):
                    raise HTTPException(400, "invalid_scene_context")
                scene_meta = {"jobId": job_id, "projectId": project_id, "sceneNumber": scene_number}
            if auto_job.get("status") in ("staging", "waiting", "checking", "downloading", "completed", "closing_failed"):
                raise HTTPException(409, "scene_generation_active")
            if body.get("generateConfirmed") is not True:
                raise HTTPException(400, "generation_confirmation_required")
            images = body.get("images", [])
            if not isinstance(images, list) or len(images) > 3:
                raise HTTPException(400, "invalid_images")
            if images and body.get("imageRightsConfirmed") is not True:
                raise HTTPException(400, "image_rights_confirmation_required")
            if scene_mode:
                auto_job = {**scene_meta, "status": "staging", "attempt": 0, "reason": "preparing"}
            try:
                staged = await native("POST", "/session/stage", {
                    "prompt": body.get("prompt"),
                    "images": images,
                    "imageRightsConfirmed": body.get("imageRightsConfirmed"),
                    "configureSettings": True,
                }, caller_mode=action)
                failure_code = None
            except HTTPException as exc:
                # Important: the trained controller stores click events on failure.
                # We previously threw away the trace by returning HTTP 409 first.
                staged = {}
                failure_code = str(exc.detail) if str(exc.detail) in SAFE_NATIVE_ERRORS else "hist_flow_native_operation_failed"
            try:
                status = await native("GET", "/session/status")
            except HTTPException:
                status = {}
            events = recent_stage_events(status)
            last_action = next((e["code"] for e in reversed(events)
                                if e["code"].startswith("click_")
                                or e["code"] == "stage_prompt_filled"), None)
            if failure_code is not None:
                if scene_mode:
                    try:
                        await close_scene_chrome()
                    except Exception:
                        auto_job.update({"status": "closing_failed", "reason": "browser_close_failed"})
                    else:
                        auto_job.update({"status": "failed", "reason": failure_code})
                return {
                    "stage": stage_diagnostic(failure_code, events),
                    "generated": False, "failed": True,
                    "detail": failure_code, "events": events,
                    "lastAction": last_action,
                }
            submitted = staged.get("generationStarted") is True
            auto_started = False
            run_id = ""
            # Start only when the original Generate click was dispatched.
            # Do not turn staged-only drafts into download jobs.
            if submitted and last_action == "click_generate":
                import app as browser_service
                watch = browser_service.generation_watch
                started_at = watch.get("startedAt")
                if (watch.get("active") is True and
                        isinstance(started_at, (float, int)) and
                        started_at > 0 and
                        isinstance(watch.get("projectUrl"), str) and
                        watch["projectUrl"].startswith("https://flow.google.com/project/")):
                    from story_auto_chain import monitor_generated_video
                    if auto_task is not None and not auto_task.done():
                        auto_task.cancel()
                    run_id = uuid.uuid4().hex
                    auto_job = {**(scene_meta or {}), "runId": run_id, "status": "waiting",
                                "attempt": 0, "elapsedSeconds": 0,
                                "reason": "waiting_first_check"}

                    def is_current():
                        return auto_job.get("runId") == run_id

                    async def check_ready():
                        return await native("GET", "/session/video/generated-ready")

                    async def download_new_video():
                        return await native("POST", "/session/video/train-existing", {})

                    async def run_monitor_and_cleanup():
                        try:
                            await monitor_generated_video(
                                auto_job, started_at=started_at, is_current=is_current,
                                check_ready=check_ready, download_new_video=download_new_video)
                        finally:
                            if is_current() and scene_mode and auto_job.get("status") in (
                                    "failed", "not_found", "cancelled"):
                                try:
                                    await close_scene_chrome()
                                except Exception:
                                    auto_job.update({"status": "closing_failed", "reason": "browser_close_failed"})
                    auto_task = asyncio.create_task(run_monitor_and_cleanup())
                    auto_started = True
            if scene_mode and not auto_started and failure_code is None:
                try:
                    await close_scene_chrome()
                except Exception:
                    auto_job.update({"status": "closing_failed", "reason": "browser_close_failed"})
                else:
                    auto_job.update({"status": "failed", "reason": "generation_not_confirmed"})
            return {
                "autoStarted": auto_started, "autoRunId": run_id,
                "stage": "generation" if submitted else "references",
                "generated": False,
                "failed": False,
                "detail": "flow_generation_submitted_not_verified" if submitted else "flow_draft_staged_without_confirmed_generation",
                "lastAction": last_action,
                "events": events,
            }
        raise HTTPException(400, "invalid_action")

    @api.get("/view", response_class=HTMLResponse)
    async def legacy_view():
        # The original native /viewer uses a one-time server-generated ticket.
        return HTMLResponse("""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <meta name="referrer" content="no-referrer"></head><body>
        <p>Redirecionando para a tela privada…</p>
        <script>
        const token=location.hash.slice(1);
        history.replaceState(null,"",location.pathname);
        if (/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
            location.replace("/viewer?ticket="+encodeURIComponent(token));
        } else document.body.textContent="Acesso não autorizado";
        </script></body></html>""", headers={"Cache-Control": "no-store"})
