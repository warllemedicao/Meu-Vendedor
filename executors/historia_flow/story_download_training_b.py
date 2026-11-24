"""Treinamento B isolado: baixar um video concluido da biblioteca sem gerar outro."""
# Deploy: usa seletor isolado no trecho visivel 'ncluir', a 6px da borda direita e 48% da altura.

import json
from fastapi import HTTPException
from playwright.async_api import async_playwright

ALLOWED = frozenset({
    "flow_video_project_not_unique", "flow_video_download_control_not_unique",
    "flow_video_download_not_started", "flow_video_not_unique",
    "flow_video_editor_not_open", "flow_native_download_behavior_unverified",
    "flow_video_finish_control_not_unique", "flow_video_finish_not_confirmed",
})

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
                    return {"downloaded": True, "concluded": True, "stage": "completed",
                            "bytes": result["bytes"]}
                finally:
                    await browser.close()  # Detach CDP; leave Chrome running.
        except Exception as exc:
            code = str(exc) if str(exc) in ALLOWED else "flow_video_download_failed"
            print("mv_story_download_b " + json.dumps({
                "stage": diagnostic.get("stage", "initializing"),
                "error": code,
                "videoCandidates": diagnostic.get("videoCandidates", 0),
                "toolbarCandidates": diagnostic.get("toolbarCandidates", 0),
                "resolutionCandidates": diagnostic.get("resolutionCandidates", 0)
            }), flush=True)
            raise HTTPException(409, code) from None
