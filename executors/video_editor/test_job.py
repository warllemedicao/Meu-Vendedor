"""Exercise the worker protocol with real media and a controlled HTTP transport."""
import hashlib
import importlib
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from render import probe


class ModalStub:
    class Image:
        @classmethod
        def debian_slim(cls, **_):
            return cls()

        def apt_install(self, *_):
            return self

        def pip_install(self, *_):
            return self

        def add_local_file(self, *_):
            return self

    class Secret:
        @staticmethod
        def from_name(_name):
            return object()

    class App:
        def __init__(self, _name):
            pass

        def function(self, **_):
            return lambda f: f

    @staticmethod
    def fastapi_endpoint(**_):
        return lambda f: f


class WorkerTest(unittest.TestCase):
    def test_worker_downloads_three_sources_and_uploads_actual_mp4(self):
        try:
            import fastapi  # noqa: F401
            import httpx
        except ImportError:
            self.skipTest("FastAPI and HTTPX are required for the worker protocol test.")
        with tempfile.TemporaryDirectory() as directory:
            files = {}
            for index, color in enumerate(("red", "blue", "green"), start=1):
                key = f"00000000-0000-4000-8000-{index:012d}"
                path = Path(directory) / (color + ".mp4")
                ffmpeg = [
                    "ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color={color}:s=160x240:d=2:r=30",
                    "-f", "lavfi", "-i", f"sine=frequency={index * 220}:duration=2",
                    "-c:v", "libx264", "-c:a", "aac", str(path),
                ]
                subprocess.run(ffmpeg, check=True)
                files[key] = path.read_bytes()
            expected = {key: hashlib.sha256(raw).hexdigest() for key, raw in files.items()}
            downloaded = []
            output = bytearray()
            statuses = []
            total = 0
            def respond(request):
                nonlocal total
                self.assertEqual(request.headers["Authorization"], "Bearer " + "c" * 64)
                self.assertEqual(str(request.url), "https://test.supabase.co/functions/v1/editor-drive")
                action = request.headers["X-Editor-Worker"]
                if action in ("media", "scene_media"):
                    asset = request.headers["X-Editor-Asset"]
                    downloaded.append(asset)
                    return httpx.Response(200, content=files[asset])
                if action == "progress":
                    statuses.append(json.loads(request.content)["status"])
                    return httpx.Response(200, json={"ok": True})
                if action == "start_upload":
                    total = json.loads(request.content)["bytes"]
                    return httpx.Response(200, json={"offset": 0, "done": False})
                if action == "chunk":
                    self.assertEqual(int(request.headers["X-Editor-Offset"]), len(output))
                    output.extend(request.content)
                    return httpx.Response(200, json={"offset": len(output), "done": len(output) == total})
                return httpx.Response(400)

            make_client = httpx.Client
            keys = list(files)
            rows = []
            for asset, position, transition in zip(keys, (0, .8, 1.7), ("cut", "dissolve", "cut")):
                rows.append({"assetId": asset, "lane": "video", "position": position, "start": .2, "end": 1.4,
                             "fit": "cover", "transition": transition, "volume": .4, "scale": .8, "x": .12, "y": -.12})
            rows[0]["volume"] = 0
            rows.append({**rows[0], "lane": "audio", "position": .25, "volume": .6, "end": 1.7})
            render_module = importlib.import_module("render")
            load = {"modal": ModalStub, "story_editor_render": render_module}
            with patch.dict("sys.modules", load), patch.dict(os.environ, {"STORY_EDITOR_CALLBACK_ORIGIN": "https://test.supabase.co"}):
                worker = importlib.import_module("modal_app")
                with patch.object(httpx, "Client", side_effect=lambda **options: make_client(
                    **options, transport=httpx.MockTransport(respond),
                )):
                    worker.process({"callback": "https://test.supabase.co/functions/v1/editor-drive", "token": "c" * 64,
                                    "jobId": "aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa", "resolution": 720, "clips": rows})
            result = Path(directory) / "response.mp4"
            result.write_bytes(output)
            meta = probe(result)
            self.assertEqual(downloaded, keys)
            self.assertEqual((meta["streams"][0]["codec_name"], meta["streams"][1]["codec_name"]), ("h264", "aac"))
            self.assertAlmostEqual(float(meta["format"]["duration"]), 2.9, delta=.07)
            self.assertEqual(statuses[-1], "done")
            self.assertEqual(expected, {key: hashlib.sha256(raw).hexdigest() for key, raw in files.items()})

            # Automatic mode resolves the privately authorized scene IDs directly,
            # not the Drive editor library, and preserves every audible boundary.
            downloaded.clear()
            statuses.clear()
            output.clear()
            with patch.dict("sys.modules", load), patch.dict(os.environ, {"STORY_EDITOR_CALLBACK_ORIGIN": "https://test.supabase.co"}):
                with patch.object(httpx, "Client", side_effect=lambda **options: make_client(
                    **options, transport=httpx.MockTransport(respond),
                )):
                    worker.process({"callback": "https://test.supabase.co/functions/v1/editor-drive", "token": "c" * 64,
                                    "jobId": "bbbbbbbb-0000-4000-8000-bbbbbbbbbbbb", "resolution": 720,
                                    "autoScenes": True, "clips": [{"assetId": key, "lane": "video"} for key in keys]})
            result.write_bytes(output)
            self.assertEqual(downloaded, keys)
            self.assertEqual(statuses[-1], "done")
            self.assertAlmostEqual(float(probe(result)["format"]["duration"]), 6, delta=.08)
            subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(result), "-f", "null", "-"], check=True)

