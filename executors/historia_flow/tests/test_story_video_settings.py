"""Pure unit verification of the new settings order; no Google Flow, Chrome or credits."""
import asyncio
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import story_video_settings as settings


class Button:
    def __init__(self, name, steps):
        self.name = name
        self.steps = steps

    async def click(self, timeout=None):
        self.steps.append(self.name)


class Page:
    frames = [SimpleNamespace(get_by_text=lambda pattern: None)]

    async def wait_for_timeout(self, ms):
        return None


class SettingsOrderTests(unittest.TestCase):
    def test_clicks_nunca_before_video_defaults_and_returns_twice(self):
        async def verify():
            steps = []
            frame = SimpleNamespace()
            title = object()
            never = Button("nunca", steps)
            always = Button("sempre", steps)
            video_row = Button("video_defaults", steps)
            ratio = Button("9:16", steps)
            other = Button("16:9", steps)
            show = AsyncMock()
            state_checks = AsyncMock(return_value=True)

            async def heading(page, pattern, *, attempts=24):
                # Simulate the live UI: first find the Agent title after click,
                # then video title, then Agent title after the first Back.
                if not steps:
                    raise RuntimeError("flow_settings_panel_not_found")
                return frame, title

            async def open_settings(*args):
                steps.append("open_settings")

            async def option(scope, label):
                return {"Nunca": never, "Sempre": always,
                        "9:16": ratio, "16:9": other}[label]

            async def defaults(frame):
                return video_row

            async def back(*args):
                steps.append("back")

            def record(code):
                steps.append(code)

            fake_app = SimpleNamespace(record_event=record, show_red_click=show)
            with patch.dict(sys.modules, {"app": fake_app}), \
                    patch.object(settings, "_heading", side_effect=heading), \
                    patch.object(settings, "_open_agent_settings", side_effect=open_settings), \
                    patch.object(settings, "_option", side_effect=option), \
                    patch.object(settings, "_video_defaults_row", side_effect=defaults), \
                    patch.object(settings, "_video_option_scope", new=AsyncMock(return_value=frame)), \
                    patch.object(settings, "_confirmed_selected", state_checks), \
                    patch.object(settings, "_click_back", side_effect=back), \
                    patch.object(settings, "_visible_items", new=AsyncMock(return_value=[])):
                result = await settings.configure_story_video_settings(Page(), object())

            self.assertTrue(result)
            required = ["open_settings", "nunca", "story_video_never_clicked",
                        "story_video_never_verified", "video_defaults",
                        "story_video_tab_opened", "9:16",
                        "story_video_ratio_clicked", "story_video_ratio_verified", "back",
                        "story_video_back_to_agent", "back",
                        "story_video_back_to_composer"]
            self.assertEqual(steps, required)
            self.assertNotIn("sempre", steps)
            self.assertNotIn("16:9", steps)
            self.assertEqual(state_checks.await_count, 2)

        asyncio.run(verify())


if __name__ == "__main__":
    unittest.main()
