"""Deterministic A -> B cadence and no-generation safety checks."""
import asyncio
import importlib.util
from pathlib import Path
import unittest

FILE = Path(__file__).resolve().parents[1] / "story_auto_chain.py"
spec = importlib.util.spec_from_file_location("story_auto_chain_tested", FILE)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class FakeTime:
    def __init__(self):
        self.now = 0
        self.waits = []
    def monotonic(self):
        return self.now
    async def sleep(self, delay):
        assert delay >= 0
        self.now += delay
        self.waits.append(self.now)


class ScheduleTests(unittest.TestCase):
    def test_exact_90_120_then_ten_tens_without_download(self):
        async def run():
            timer = FakeTime()
            checks = []
            job = {}
            async def ready():
                checks.append(timer.now)
                return {"ready": False, "reason": "still_processing"}
            async def download():
                raise AssertionError("Never download an unverified video")
            await mod.monitor_generated_video(job, started_at=0,
                is_current=lambda: True, check_ready=ready,
                download_new_video=download, clock=timer.monotonic,
                sleep=timer.sleep)
            self.assertEqual(checks, [90, 120, 130, 140, 150, 160,
                                      170, 180, 190, 200, 210, 220])
            self.assertEqual(job["status"], "not_found")
            self.assertEqual(job["attempt"], 12)
        asyncio.run(run())

    def test_ready_stops_early_and_downloads_exactly_once(self):
        async def run():
            timer = FakeTime()
            calls = []
            job = {}
            async def ready():
                calls.append(("check", timer.now))
                return {"ready": timer.now == 130,
                        "reason": "editor_confirmed" if timer.now == 130 else "still_processing"}
            async def download():
                calls.append(("download", timer.now))
                return {"downloaded": True, "concluded": True, "bytes": 3200000}
            await mod.monitor_generated_video(job, started_at=0,
                is_current=lambda: True, check_ready=ready,
                download_new_video=download, clock=timer.monotonic,
                sleep=timer.sleep)
            self.assertEqual(calls, [
                ("check", 90), ("check", 120), ("check", 130),
                ("download", 130)])
            self.assertEqual(job["status"], "completed")
            self.assertEqual(job["bytes"], 3200000)
        asyncio.run(run())

    def test_flow_retry_aborts_without_download(self):
        async def run():
            timer = FakeTime()
            job = {}
            async def ready():
                return {"failed": True, "reason": "flow_try_again"}
            async def download():
                raise AssertionError("Never download after generation failure")
            await mod.monitor_generated_video(job, started_at=0,
                is_current=lambda: True, check_ready=ready,
                download_new_video=download, clock=timer.monotonic,
                sleep=timer.sleep)
            self.assertEqual(job["status"], "failed")
            self.assertEqual(job["attempt"], 1)
        asyncio.run(run())

    def test_owner_replacement_prevents_old_download(self):
        async def run():
            timer = FakeTime()
            job = {}
            await mod.monitor_generated_video(job, started_at=0,
                is_current=lambda: False, check_ready=self.fail,
                download_new_video=self.fail, clock=timer.monotonic,
                sleep=timer.sleep)
            self.assertNotIn("status", job)
        asyncio.run(run())

    async def fail(self):
        raise AssertionError("Expired job must never act")


if __name__ == "__main__":
    unittest.main()
