"""Orchestrate Training A -> B without generating or selecting an older video.

Timings are measured from the verified Generate click recorded by app.py.
No browser/session/profile mutations occur here. Readiness is delegated to the
trained generation watcher, which compares newly observed media to the baseline.
"""
import asyncio
import time

CHECK_OFFSETS_SECONDS = (90, 120, *(130 + 10 * i for i in range(10)))
assert CHECK_OFFSETS_SECONDS == (90, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220)

SAFE_REASONS = frozenset({
    "still_processing", "gallery_not_visible", "project_not_visible",
    "preview_not_openable", "editor_not_ready", "editor_confirmed",
    "flow_try_again", "generation_expired", "generation_not_registered",
})


async def monitor_generated_video(job, *, started_at, is_current, check_ready,
                                  download_new_video, clock=time.monotonic,
                                  sleep=asyncio.sleep):
    """Execute exactly twelve checks or stop as soon as the new video is ready.

    A recorded readiness result must be TRUE before Training B is invoked.
    Errors leave the download button untouched and never resubmit Generate.
    """
    try:
        for attempt, offset in enumerate(CHECK_OFFSETS_SECONDS, start=1):
            await sleep(max(0, started_at + offset - clock()))
            if not is_current():
                return
            job.update({"status": "checking", "attempt": attempt,
                        "elapsedSeconds": offset, "reason": "checking"})
            try:
                result = await check_ready()
            except Exception:
                job.update({"status": "failed", "reason": "readiness_probe_failed"})
                return
            if not is_current():
                return
            if result.get("failed") is True:
                job.update({"status": "failed", "reason": "flow_try_again"})
                return
            if result.get("ready") is True and result.get("reason") == "editor_confirmed":
                job.update({"status": "downloading", "reason": "editor_confirmed"})
                try:
                    downloaded = await download_new_video()
                except Exception:
                    job.update({"status": "failed", "reason": "download_failed"})
                    return
                if not is_current():
                    return
                if downloaded.get("downloaded") and downloaded.get("concluded") and not downloaded.get("failed"):
                    job.update({"status": "completed", "reason": "mp4_received_by_browser",
                                "bytes": downloaded.get("bytes", 0)})
                else:
                    job.update({"status": "failed", "reason": "download_failed"})
                return
            reason = result.get("reason")
            job.update({"status": "waiting", "reason": reason if reason in SAFE_REASONS else "still_processing"})
        if is_current():
            job.update({"status": "not_found", "reason": "check_limit_reached"})
    except asyncio.CancelledError:
        if is_current():
            job.update({"status": "cancelled", "reason": "cancelled"})
        raise
