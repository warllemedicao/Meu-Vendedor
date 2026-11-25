"""Contract checks for the layout-independent HIST_FLOW Generate fallback.

The Playwright page is mocked: these tests never click the live Flow service
or consume generation credits.
"""
import importlib.util
import pathlib
import unittest
from unittest.mock import AsyncMock

MODULE = pathlib.Path(__file__).resolve().parents[1] / "story_generate_locator.py"
spec = importlib.util.spec_from_file_location("story_generate_locator_tested", MODULE)
locator_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(locator_module)


class FakeControl:
    def __init__(self):
        self.calls = []
    async def click(self, **kwargs):
        self.calls.append(kwargs)


class FakeButtons:
    def __init__(self, controls):
        self.controls = controls
    def nth(self, index):
        return self.controls[index]


class FakeBody:
    def __init__(self, evidence):
        self.evidence = evidence
    async def evaluate(self, script, **kwargs):
        # The selector must be independent of the prompt's length and
        # absolute screen coordinates.
        assert "p.bottom" not in script
        assert "r.bottom-p.bottom" not in script
        assert "window.innerWidth" not in script
        return self.evidence


class FakeFrame:
    def __init__(self, evidence, controls=None):
        self.evidence = evidence
        self.controls = controls or [FakeControl()]
    def locator(self, selector):
        if selector == "body":
            return FakeBody(self.evidence)
        assert selector == "button,[role='button']"
        return FakeButtons(self.controls)


class FakePage:
    def __init__(self, frames):
        self.frames = frames


class GenerateLocatorTest(unittest.IsolatedAsyncioTestCase):
    async def test_unique_semantic_arrow_clicked_once(self):
        control = FakeControl()
        page = FakePage([FakeFrame({"indices": [0], "prompts": 1,
            "gears": 1, "reason": "ok", "strategy": "semantic_composer"}, [control])])
        events = []
        async def red_click(*args):
            events.append("click_generate")
        result = await locator_module.click_story_generate_fallback(
            page, events.append, red_click)
        self.assertTrue(result)
        self.assertEqual(control.calls, [{"trial": True, "timeout": 3500},
                                         {"timeout": 3500}])
        self.assertIn("click_generate", events)
        self.assertIn("story_generate_click_dispatched", events)

    async def test_existing_prompt_locator_is_reused_for_long_text(self):
        class ExistingPrompt:
            def __init__(self): self.calls = []
            async def evaluate(self, script):
                self.calls.append(script)
        prompt = ExistingPrompt()
        control = FakeControl()
        page = FakePage([FakeFrame({"indices": [0], "prompts": 1,
            "gears": 1, "reason": "ok", "strategy": "same_toolbar"}, [control])])
        await locator_module.click_story_generate_fallback(
            page, lambda _: None, AsyncMock(), prompt_control=prompt)
        self.assertEqual(len(prompt.calls), 2)
        self.assertIn("setAttribute", prompt.calls[0])
        self.assertIn("removeAttribute", prompt.calls[1])
        self.assertEqual(len(control.calls), 2)

    async def test_no_unique_arrow_never_clicks(self):
        control = FakeControl()
        page = FakePage([FakeFrame({"indices": [], "prompts": 1,
            "gears": 1, "reason": "toolbar_ambiguous", "strategy": "same_toolbar"}, [control])])
        events = []
        async def red_click(*args):
            self.fail("Must never click an ambiguous button")
        with self.assertRaisesRegex(RuntimeError, "flow_generate_button_unverified"):
            await locator_module.click_story_generate_fallback(page, events.append, red_click)
        self.assertEqual(control.calls, [])
        self.assertIn("story_generate_target_not_unique", events)

    async def test_candidates_across_frames_must_be_unique(self):
        a, b = FakeControl(), FakeControl()
        evidence = {"indices": [0], "prompts": 1, "gears": 1,
                    "reason": "ok", "strategy": "same_toolbar"}
        page = FakePage([FakeFrame(evidence, [a]), FakeFrame(evidence, [b])])
        events = []
        with self.assertRaisesRegex(RuntimeError, "flow_generate_button_unverified"):
            await locator_module.click_story_generate_fallback(
                page, events.append, AsyncMock())
        self.assertEqual(a.calls + b.calls, [])


if __name__ == "__main__":
    unittest.main()
