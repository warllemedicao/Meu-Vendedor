"""Treinamento B isolado: baixar um video concluido da biblioteca sem gerar outro."""
# Deploy: Concluir exige texto exato e posição no cabeçalho superior direito após 6s de espera.

import json
import os
import pathlib
import time
from fastapi import HTTPException
from playwright.async_api import async_playwright

ALLOWED = frozenset({
    "flow_video_project_not_unique", "flow_video_download_control_not_unique",
    "flow_video_download_not_started", "flow_video_not_unique",
    "flow_video_editor_not_open", "flow_native_download_behavior_unverified",
    "flow_video_finish_control_not_unique", "flow_video_finish_not_confirmed",
})


def safe_diagnostic(diag):
    """Expose fixed labels and bounded button geometry, never DOM or URLs."""
    stages = {"initializing", "start", "project_check", "find_video_preview", "click_video_preview", "wait_for_editor", "editor_check", "editor_open", "find_download_button", "find_720p", "wait_for_mp4", "mp4_confirmed", "find_conclude_button", "click_conclude", "concluded", "completed"}
    reasons = {"started", "verified", "mp4_not_confirmed", "download_complete", "conclude_button_not_verified", "conclude_pending", "finish_target_covered", "editor_did_not_close", "editor_closed", "mp4_and_editor_confirmed", "download_timeout", "resolution_not_verified"}
    result = {"stage": diag.get("stage") if diag.get("stage") in stages else "unknown", "reason": diag.get("reason") if diag.get("reason") in reasons else "unknown"}
    for key in ("concludeX", "concludeY", "concludeCandidates"):
        value = diag.get(key)
        if type(value) is int and 0 <= value <= 10000:
            result[key] = value
    for key in ("resolutionClicked", "clickTrialPassed", "clickDispatched", "targetVerified", "editorConcluded"):
        result[key] = diag.get(key) is True
    return result

async def train_existing_library_video():
    import app as browser_service
    if not browser_service.chrome_running():
        raise HTTPException(409, "browser_not_running")
    diagnostic = {"stage": "initializing"}
    async with browser_service.lock:
        try:
            from story_download_training_b_selector import download_existing_video
            async with async_playwright() as pw:
                browser = await pw.chromium.connect_over_cdp(
                    "http://127.0.0.1:9222", timeout=10000
                )
                try:
                    await browser_service.restore_native_download_behavior(
                        browser, stage="training_b_existing_video"
                    )
                    pages = [
                        p for ctx in browser.contexts for p in ctx.pages
                        if not p.is_closed() and
                        p.url.startswith("https://flow.google.com/project/")
                    ]
                    if len(pages) != 1:
                        raise RuntimeError("flow_video_project_not_unique")
                    before = {f["id"] for f in browser_service.finished_mp4_files()}
                    result = await download_existing_video(
                        pages[0], before, browser_service.finished_mp4_files,
                        browser_service.record_event,
                        browser_service.show_red_click, diagnostic
                    )
                    # Keep only the opaque HMAC identity. Never expose the
                    # local filesystem path, Chrome profile or downloaded name.
                    marker = pathlib.Path("/data/browser/historia-last-video.json")
                    marker.parent.mkdir(parents=True, exist_ok=True)
                    fd = os.open(str(marker), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                    with os.fdopen(fd, "w", encoding="ascii") as handle:
                        json.dump({"id": result["id"], "at": int(time.time())}, handle)
                    return {"downloaded": True, "concluded": True, "failed": False,
                            "videoAvailable": True,
                            "bytes": result["bytes"], "diagnostic": safe_diagnostic(diagnostic)}
                finally:
                    await browser.close()  # Detach CDP; leave Chrome running.
        except Exception as exc:
            code = str(exc) if str(exc) in ALLOWED else "flow_video_download_failed"
            info = safe_diagnostic(diagnostic)
            print("mv_story_download_b " + json.dumps({
                "error": code, "diagnostic": info,
            }), flush=True)
            # Controlled failure response: preserves the stage and coordinates
            # through the Modal bridge and Supabase instead of generic HTTP 409.
            # A failure never claims the editor was closed.
            return {"downloaded": False, "concluded": False, "failed": True,
                    "error": code, "diagnostic": info}
