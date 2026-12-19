"""Product-only preflight and safe generation attribution regressions."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import app as robot

class ProjectPreflightTests(unittest.IsolatedAsyncioTestCase):
    async def test_existing_chrome_runs_safe_editor_preflight(self):
        with patch.object(robot, "chrome_running", return_value=True), \
             patch.object(robot, "record_event"), \
             patch.object(robot, "prepare_flow_project_locked", new=AsyncMock(return_value={"ready":True,"stage":"flow_control_ready"})) as prepare:
            self.assertEqual(await robot.start_browser_locked(), {"status":"already_running","ready":True,"stage":"flow_control_ready"})
            prepare.assert_awaited_once()

    async def test_existing_chrome_login_never_navigates(self):
        with patch.object(robot, "chrome_running", return_value=True), patch.object(robot, "record_event"), \
             patch.object(robot, "prepare_flow_project_locked", new=AsyncMock()) as prepare:
            self.assertEqual(await robot.start_browser_locked(True), {"status":"already_running"})
            prepare.assert_not_awaited()

    async def test_active_generation_never_navigates(self):
        with patch.dict(robot.generation_watch, {"active":True}), patch.object(robot, "async_playwright") as connect:
            self.assertEqual((await robot.prepare_flow_project_locked())["stage"], "flow_generation_already_active")
            connect.assert_not_called()

    async def test_explicit_projects_button_then_verified_create_navigation(self):
        class Control:
            def __init__(self, on_click):
                self.on_click = on_click
                self.clicks = 0
            async def get_attribute(self, _): return None
            async def evaluate(self, _): return False
            async def click(self, **kwargs):
                if not kwargs.get("trial"):
                    self.clicks += 1
                    self.on_click()
        page = SimpleNamespace(url="https://flow.google.com/",is_closed=lambda:False,
            bring_to_front=AsyncMock(),frames=[])
        page.get_by_text=lambda *_:SimpleNamespace(count=AsyncMock(return_value=0))
        page.get_by_role=lambda *_ ,**__:SimpleNamespace(count=AsyncMock(return_value=0))
        tab=Control(lambda:setattr(page,"url","https://flow.google.com/projects"))
        create=Control(lambda:setattr(page,"url","https://flow.google.com/project/test"))
        async def locate(p,purpose):
            if purpose=="projects_tab" and p.url.endswith(".com/"):return tab,"role"
            if purpose=="new_project" and p.url.endswith("/projects"):return create,"role"
            return None,None
        browser=SimpleNamespace(contexts=[SimpleNamespace(pages=[page])])
        with patch.object(robot,"resolve_flow_control",side_effect=locate), \
             patch.object(robot,"resolve_project_navigation",new=AsyncMock(return_value=(None,None))), \
             patch.object(robot,"show_red_click",new=AsyncMock()),patch.object(robot,"record_event"):
            self.assertIs(await robot.ensure_flow_project(browser,locate_seconds=1,navigation_seconds=1),page)
        self.assertEqual((tab.clicks,create.clicks),(1,1))

    def test_generation_watch_registered_before_dispatch(self):
        s=Path(robot.__file__).read_text()
        click=s[s.index("async def click_flow_generate"):s.index('@app.post("/session/stage")')]
        self.assertLess(click.index("before_dispatch()"),click.index("await target.click(timeout=3500)"))
        self.assertIn("beforeDispatch",s)
        self.assertIn("expected_fingerprint=new_fingerprint",s)
