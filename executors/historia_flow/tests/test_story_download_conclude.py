"""Isolated Training B: confirm the visible right edge of Flow's finish button."""
import asyncio
import importlib.util
import pathlib
import unittest

FILE = pathlib.Path(__file__).resolve().parents[1] / "story_download_training_b_selector.py"
spec = importlib.util.spec_from_file_location("story_download_training_b_selector_tested", FILE)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class FakeButton:
    def __init__(self):
        self.positions = []
    async def evaluate(self, script, position):
        return True
    async def is_visible(self):
        return True
    async def is_enabled(self):
        return True
    async def bounding_box(self):
        return {"x": 850, "y": 40, "width": 76, "height": 36}
    async def click(self, *, position, trial=False, timeout=0):
        self.positions.append((position, trial))


class FakeLocators:
    def __init__(self, button, indices):
        self.button = button
        self.indices = indices
    async def evaluate(self, js, timeout):
        assert "concluir|finish|done" in js
        assert "r.left<vw*.65" in js
        assert "r.top>Math.min(210,vh*.30)" in js
        return self.indices
    def nth(self, index):
        assert index == 0
        return self.button


class FakeFrame:
    def __init__(self, button, indices=(0,)):
        self.button = button
        self.indices = indices
    def locator(self, query):
        if query == "body":
            return FakeLocators(self.button, self.indices)
        assert query == "button, [role='button']"
        return FakeLocators(self.button, self.indices)


class FakePage:
    def __init__(self, button, indices=(0,)):
        self.frames = [FakeFrame(button, indices)]
        self.waited = False
    async def wait_for_url(self, pattern, timeout):
        assert pattern.search("https://flow.google.com/project/1234")
        self.waited = True


class TrainingBConclude(unittest.TestCase):
    def test_six_second_settle_after_720p_before_search(self):
        source = FILE.read_text(encoding="utf-8")
        click = source.index("await options.first.click(timeout=3500)")
        settle = source.index("await asyncio.sleep(6.0)", click)
        confirm = source.index("await _conclude_editor_after_mp4(", settle)
        self.assertLess(click, settle)
        self.assertLess(settle, confirm)

    def test_clicks_exposed_right_edge_only(self):
        async def run():
            button = FakeButton()
            page = FakePage(button)
            seen = []
            async def mark(page, target, stage, position):
                seen.append((stage, position))
            diagnostic = {}
            await mod._conclude_editor_after_mp4(page, mark, diagnostic)
            self.assertTrue(page.waited)
            self.assertTrue(diagnostic["editorConcluded"])
            self.assertEqual(len(button.positions), 2)
            self.assertTrue(button.positions[0][1])
            self.assertFalse(button.positions[1][1])
            self.assertAlmostEqual(button.positions[1][0]["x"], 76 - 6)
            self.assertAlmostEqual(button.positions[1][0]["y"], 36 * .48)
            self.assertEqual(seen[0][0], "click_video_conclude")
        asyncio.run(run())

    def test_thumbnail_rejected_by_header_filter(self):
        async def run():
            button = FakeButton()
            page = FakePage(button, indices=())
            async def mark(*args, **kwargs):
                raise AssertionError("must not highlight")
            with self.assertRaisesRegex(RuntimeError, "flow_video_finish_control_not_unique"):
                await mod._conclude_editor_after_mp4(page, mark, {})
            self.assertEqual(button.positions, [])
        asyncio.run(run())

    def test_missing_button_stops_without_click(self):
        async def run():
            page = FakePage(FakeButton())
            page.frames = []
            async def mark(*args, **kwargs):
                raise AssertionError("must not highlight")
            with self.assertRaisesRegex(RuntimeError, "flow_video_finish_control_not_unique"):
                await mod._conclude_editor_after_mp4(page, mark, {})
        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
