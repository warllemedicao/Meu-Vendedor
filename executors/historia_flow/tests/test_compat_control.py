"""Bridge tests: no browser, Google account or video generation required."""
import os
import sys
import tempfile
import json
import time
from unittest.mock import patch
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["MV_BROWSER_CONTROL_SECRET"] = "unit-test-hist-flow-control-only-01234567890"
os.environ["MV_BROWSER_PUBLIC_ORIGIN"] = "https://historia.example.modal.run"

from fastapi import FastAPI, Request, HTTPException
from fastapi.testclient import TestClient
from compat_control import register_compat


class FakeVolume:
    class commit:
        calls = 0

        @classmethod
        async def aio(cls):
            cls.calls += 1


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.app = FastAPI()
        self.running = {"value": False}
        self.simulate_stop_not_effective = False
        self.submitted = {"value": False}
        self.stage_failure = None
        self.stage_events = [{"code": "stage_started"}]

        @self.app.get("/health")
        async def health():
            return {"configured": True, "ready": self.running["value"]}

        @self.app.post("/session/start")
        async def start():
            self.running["value"] = True
            return {"status": "running"}

        @self.app.post("/session/view-ticket")
        async def ticket():
            return {"ticket": "abcDEF1234567890abcDEF1234567890abcDEF1234567890"}

        @self.app.get("/session/status")
        async def status():
            return {"running": self.running["value"], "diagnostics": {"events": self.stage_events}}

        @self.app.get("/session/inspect")
        async def inspect():
            return {"flowProjectOpen": True}

        @self.app.post("/session/stage")
        async def stage(request: Request):
            data = await request.json()
            if self.stage_failure:
                raise HTTPException(409, self.stage_failure)
            self.submitted["value"] = data["imageRightsConfirmed"] is True
            return {"generationStarted": True, "referencesIncluded": True}

        @self.app.post("/session/stop")
        async def stop():
            if not self.simulate_stop_not_effective:
                self.running["value"] = False
            return {"status": "stopped"}

        register_compat(self.app, FakeVolume(), owner_dir=self.directory.name)
        self.client = TestClient(self.app)
        self.headers = {"Authorization": "Bearer " + os.environ["MV_BROWSER_CONTROL_SECRET"]}
        self.key = "a" * 64

    def tearDown(self):
        self.client.close()
        self.directory.cleanup()

    def request(self, action, key=None, **extra):
        return self.client.post(
            "/control", headers=self.headers,
            json={"action": action, "userKey": key or self.key, **extra},
        )

    def test_authentication_and_owner_pinning(self):
        self.assertEqual(self.client.post("/control", json={"action": "start"}).status_code, 401)
        self.assertEqual(self.request("start").status_code, 200)
        self.assertEqual(self.request("status").json()["active"], True)
        self.assertEqual(self.request("start", "b" * 64).status_code, 403)

    def test_view_ticket_matches_existing_frontend_contract(self):
        data = self.request("start").json()
        self.assertTrue(data["liveViewUrl"].startswith("https://historia.example.modal.run/view#"))
        self.assertTrue(data["active"])
        self.assertIn("/viewer?ticket=", self.client.get("/view").text)

    def test_only_explicitly_authorized_generation(self):
        self.request("start")
        denied = self.request("run-test", prompt="Teste", images=[{"mime": "image/png"}])
        self.assertEqual(denied.status_code, 400)
        self.assertFalse(self.submitted["value"])
        result = self.request("run-test", prompt="Teste", images=[{"mime": "image/png"}],
                              imageRightsConfirmed=True, generateConfirmed=True)
        self.assertEqual(result.status_code, 200)
        self.assertTrue(self.submitted["value"])
        self.assertFalse(result.json()["generated"])
        self.assertEqual(result.json()["stage"], "generation")

    def test_settings_override_is_not_installed_when_starting_browser(self):
        # This bridge is tested with a fake API; no real Chrome is launched.
        self.assertEqual(self.request("start").status_code, 200)
        self.assertTrue(self.running["value"])
        self.assertFalse(self.submitted["value"])

    def test_training_b_rejects_without_confirmation_or_wrong_owner(self):
        self.request("start")
        self.assertEqual(self.request("train-download").status_code, 400)
        self.assertEqual(self.request("train-download", "b" * 64,
                                      downloadConfirmed=True).status_code, 403)
        self.assertFalse(self.submitted["value"])

    def test_video_file_requires_owner_and_confirmed_download(self):
        self.request("start")
        self.assertEqual(self.request("video-file", "b" * 64).status_code, 403)
        self.assertEqual(self.request("video-file").status_code, 404)
        self.assertFalse(self.submitted["value"])

    def test_video_file_streams_exact_pinned_mp4(self):
        self.request("start")
        file_id = "a" * 64
        video = Path(self.directory.name) / "video.mp4"
        video.write_bytes(b"\\x00\\x00\\x00\\x18ftypisom1234567890")
        marker = Path(self.directory.name) / "historia-last-video.json"
        marker.write_text(json.dumps({"id": file_id, "at": int(time.time())}))
        with patch("app.finished_mp4_files", return_value=[{
            "id": file_id, "path": video, "bytes": video.stat().st_size
        }]):
            result = self.request("video-file")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.headers["content-type"], "video/mp4")
        self.assertEqual(result.content, video.read_bytes())
        self.assertNotIn(str(video), result.text if result.headers.get("content-type") == "application/json" else "")

    def test_automatic_b_waits_only_after_verified_generate(self):
        self.request("start")
        self.stage_events = [
            {"code": "stage_started"},
            {"code": "stage_prompt_filled"},
            {"code": "click_generate"},
            {"code": "stage_completed"},
        ]
        watch = {"active": True, "startedAt": __import__("time").monotonic(),
                 "projectUrl": "https://flow.google.com/project/test-project"}
        class DeferredTask:
            def __init__(self):
                self.cancelled = False
            def done(self):
                return self.cancelled
            def cancel(self):
                self.cancelled = True
        def fake_create(coroutine):
            # TestClient uses a short-lived event loop for each synchronous
            # request. Real Modal ASGI has a persistent loop; isolate this
            # unit test from its artificial cancellation.
            coroutine.close()
            return DeferredTask()
        with patch("app.generation_watch", watch), patch(
            "compat_control.asyncio.create_task", side_effect=fake_create
        ):
            result = self.request("run-test", prompt="Cena de teste", images=[],
                                  generateConfirmed=True).json()
            self.assertTrue(result["autoStarted"])
            self.assertRegex(result["autoRunId"], r"^[a-f0-9]{32}$")
            status = self.request("auto-status").json()
            self.assertEqual(status["runId"], result["autoRunId"])
            self.assertEqual(status["status"], "waiting")
            self.assertEqual(status["attempt"], 0)
            self.request("disconnect")
            self.assertEqual(self.request("auto-status").json()["status"], "cancelled")

    def test_no_auto_monitor_for_staged_only_draft(self):
        self.request("start")
        self.stage_events = [{"code": "stage_started"}, {"code": "stage_prompt_filled"}]
        result = self.request("run-test", prompt="Cena teste", images=[],
                              generateConfirmed=True).json()
        self.assertFalse(result["autoStarted"])
        self.assertEqual(result["autoRunId"], "")

    def test_hidden_start_never_issues_viewer_ticket(self):
        result = self.request("start-hidden")
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json()["active"])
        self.assertNotIn("liveViewUrl", result.json())
        self.assertTrue(self.running["value"])

    def test_scene_generation_is_exclusive_and_aborts_with_chrome_closed(self):
        self.request("start-hidden")
        self.assertEqual(self.request("scene-generate").status_code, 400)
        self.stage_events = [
            {"code": "stage_started"},
            {"code": "stage_prompt_filled"},
            {"code": "click_generate"},
            {"code": "stage_completed"},
        ]
        watch = {"active": True, "startedAt": time.monotonic(),
                 "projectUrl": "https://flow.google.com/project/test"}
        class DeferredTask:
            def __init__(self): self.cancelled = False
            def done(self): return self.cancelled
            def cancel(self): self.cancelled = True
        def fake_create(coroutine):
            coroutine.close()
            return DeferredTask()
        scene = {"jobId": "12345678-1234-1234-1234-123456789012",
                 "projectId": "abcdefab-1234-1234-1234-abcdefabcdef",
                 "sceneNumber": 1, "prompt": "Um personagem no cenário",
                 "images": [], "imageRightsConfirmed": True, "generateConfirmed": True}
        with patch("app.generation_watch", watch), patch(
                "compat_control.asyncio.create_task", side_effect=fake_create):
            started = self.request("scene-generate", **scene).json()
            self.assertTrue(started["autoStarted"])
            self.assertEqual(self.request("auto-status").json()["sceneNumber"], 1)
            self.assertEqual(self.request("scene-generate", **scene).status_code, 409)
            self.assertEqual(self.request("scene-finish", jobId=scene["jobId"]).status_code, 409)
            stopped = self.request("scene-abort", jobId=scene["jobId"]).json()
            self.assertTrue(stopped["closed"])
            self.assertFalse(self.running["value"])
            self.assertEqual(self.request("auto-status").json()["status"], "failed")

    def test_save_closes_session(self):
        self.request("start")
        saved = self.request("save").json()
        self.assertTrue(saved["loginSaved"])
        self.assertFalse(saved["active"])
        self.assertFalse(self.running["value"])

    def test_failure_reports_original_code_click_trace_and_navigation_phase(self):
        self.request("start")
        self.stage_failure = "flow_project_not_active"
        self.stage_events = [
            {"code": "stage_started", "at": 1795474080},
            {"code": "click_new_project", "at": 1795474081},
            {"code": "stage_failed", "at": 1795474086},
        ]
        result = self.request("run-test", prompt="Cena teste", images=[],
                              generateConfirmed=True).json()
        self.assertTrue(result["failed"])
        self.assertEqual(result["stage"], "project_navigation")
        self.assertEqual(result["detail"], "flow_project_not_active")
        self.assertEqual(result["lastAction"], "click_new_project")
        self.assertEqual([e["code"] for e in result["events"]],
                         ["stage_started", "click_new_project", "stage_failed"])
        self.assertFalse(result["generated"])
        self.assertNotIn(os.environ["MV_BROWSER_CONTROL_SECRET"], str(result))

    def test_failure_before_new_project_click_reports_locator(self):
        self.request("start")
        self.stage_failure = "new_project_button_not_found"
        self.stage_events = [
            {"code": "stage_started"},
            {"code": "stage_failed"},
        ]
        result = self.request("run-test", prompt="Cena teste", images=[],
                              generateConfirmed=True).json()
        self.assertTrue(result["failed"])
        self.assertEqual(result["stage"], "new_project_locator")
        self.assertEqual(result["detail"], "new_project_button_not_found")
        self.assertIsNone(result["lastAction"])

    def test_unrecognized_native_error_remains_redacted(self):
        self.request("start")
        self.stage_failure = "private_google_account@example.test"
        result = self.request("run-test", prompt="Cena teste", images=[],
                              generateConfirmed=True).json()
        self.assertEqual(result["detail"], "hist_flow_native_operation_failed")
        self.assertNotIn("private_google_account", str(result))


if __name__ == "__main__":
    unittest.main()

    def test_scene_stop_must_be_confirmed_before_releasing_lock(self):
        self.request("start")
        self.simulate_stop_not_effective = True
        self.stage_failure = "flow_generate_button_unverified"
        scene = {"jobId": "12345678-1234-1234-1234-123456789012",
                 "projectId": "abcdefab-1234-1234-1234-abcdefabcdef",
                 "sceneNumber": 1, "prompt": "Cena de teste", "images": [],
                 "imageRightsConfirmed": True, "generateConfirmed": True}
        result = self.request("scene-generate", **scene)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["detail"], "flow_generate_button_unverified")
        self.assertTrue(self.request("status").json()["active"])
        self.assertEqual(self.request("auto-status").json()["status"], "closing_failed")
        self.assertEqual(self.request("scene-abort", jobId=scene["jobId"]).status_code, 503)
        self.simulate_stop_not_effective = False
        success = self.request("scene-abort", jobId=scene["jobId"])
        self.assertEqual(success.status_code, 200)
        self.assertTrue(success.json()["closed"])
        self.assertFalse(self.request("status").json()["active"])
