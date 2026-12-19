"""Product-only preflight and safe generation attribution regressions."""
import sys
import re
import os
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


class ProjectNavigationNamesTests(unittest.TestCase):
    def test_material_icon_accessible_names(self):
        for name in ("folder Projetos", "folder_open Projects", "Meus projetos", "All projects"):
            self.assertIsNotNone(re.fullmatch(robot.PROJECT_LIST_NAME, name, re.I))
        for name in ("add Novo projeto", "Create new project", "add_circle Criar novo projeto"):
            self.assertIsNotNone(re.fullmatch(robot.PROJECT_CREATE_NAME, name, re.I))
        for name in ("Quick Flows", "Projetos antigos", "New project tutorial", "add", "arrow_forward"):
            self.assertIsNone(re.fullmatch(robot.PROJECT_CREATE_NAME, name, re.I))
            self.assertIsNone(re.fullmatch(robot.PROJECT_LIST_NAME, name, re.I))


@unittest.skipUnless(os.getenv("MV_RUN_BROWSER_FIXTURES") == "1", "requires installed Playwright Chromium")
class ProjectNavigationDOMTests(unittest.IsolatedAsyncioTestCase):
    async def test_semantic_tab_and_card_without_selecting_old_project(self):
        # Captured home layout shape: two tabs, an unnamed composer and a
        # create card next to previously generated projects. Synthetic names
        # deliberately include icon ligatures to exercise accessible names.
        html = """<button role="tab">Quick Flows</button>
          <button role="tab"><span>folder_open</span> Projetos</button>
          <div><button>add</button><div role="textbox" contenteditable="true"></div>
          <button disabled>arrow_forward</button></div>
          <div><button><span>add</span> Novo projeto</button>
          <a href="/project/old">Novo projeto</a>
          <a href="/project/old2">Projetos</a></div>"""
        async with robot.async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                async def fixture(route):
                    await route.fulfill(content_type="text/html", body=html)
                await page.route("https://flow.google.com/**", fixture)
                await page.goto("https://flow.google.com/")
                tab, _ = await robot.resolve_flow_control(page, "projects_tab")
                create, _ = await robot.resolve_flow_control(page, "new_project")
                self.assertEqual(" ".join((await tab.inner_text()).split()), "folder_open Projetos")
                self.assertEqual(" ".join((await create.inner_text()).split()), "add Novo projeto")
                await page.get_by_role("button", name="add Novo projeto").evaluate("el => el.remove()")
                self.assertEqual(await robot.resolve_flow_control(page, "new_project"), (None,None))
                self.assertEqual(await robot.resolve_flow_control(page, "prompt"), (None,None))
            finally:
                await browser.close()


# Actual captured layout after the previous run closed the agent panel:
# the floating creative-agent card exposes "Descreva seu objetivo" and an
# explicit "Usar o painel lateral" button, instead of the trained composer.
FLOATING = """
<flow-creative-agent-prompt-box style="display:block">
  <flow-agent-response-header style="display:block">
    <button aria-label="Usar o painel lateral" onclick="openPanel()">right_panel_open Usar o painel lateral</button>
  </flow-agent-response-header>
  <div role="textbox" aria-label="Descreva seu objetivo" contenteditable="true" style="width:350px;height:40px"></div>
</flow-creative-agent-prompt-box>
"""
SIDE_PANEL = """
<flow-agent-panel style="display:block">
  <div role="textbox" aria-label="O que você quer criar?" contenteditable="true" style="width:350px;height:40px"></div>
</flow-agent-panel>
"""
SCRIPT = """
<button aria-label="Usar o painel lateral" onclick="window.wrong=true">right_panel_open Usar o painel lateral</button>
<button onclick="window.generated=true" aria-label="Gerar">arrow_forward</button>
<script>
window.clicked=0;
function openPanel(){
  window.clicked++;
  setTimeout(()=>{
    document.querySelector('flow-creative-agent-prompt-box').outerHTML = %s;
  }, 220);
}
</script>
""" % repr(SIDE_PANEL)

@unittest.skipUnless(os.getenv("MV_RUN_BROWSER_FIXTURES") == "1", "requires installed Playwright Chromium")
class AgentComposerDOMTests(unittest.IsolatedAsyncioTestCase):
    async def open_fixture(self, page, html):
        await page.route("https://flow.google.com/**", lambda route: route.fulfill(content_type="text/html", body=html))
        await page.goto("https://flow.google.com/project/test-project")

    async def test_real_closed_agent_panel_restored_once_then_waits_for_hydration(self):
        async with robot.async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await self.open_fixture(page, FLOATING + SCRIPT)
                self.assertEqual(await robot.resolve_flow_control(page,"prompt"), (None,None))
                self.assertIsNotNone(await robot.find_closed_flow_agent_panel(page))
                self.assertEqual(await page.evaluate("window.clicked"),0)
                with patch.object(robot, "record_event") as events:
                    prompt, stage = await robot.ensure_flow_composer(page, timeout_seconds=5)
                    self.assertEqual(stage,"flow_control_ready")
                    self.assertIsNotNone(prompt)
                    self.assertEqual(await prompt.get_attribute("aria-label"),"O que você quer criar?")
                    self.assertIn("flow_agent_sidebar_opened",[x.args[0] for x in events.call_args_list])
                self.assertEqual(await page.evaluate("window.clicked"),1)
                self.assertFalse(await page.evaluate("!!window.wrong || !!window.generated"))
                # Reusing project or staging again when the panel is open
                # must not close/reopen it or fill the user's prompt.
                await prompt.fill("rascunho existente")
                again, stage = await robot.ensure_flow_composer(page, timeout_seconds=2)
                self.assertEqual(stage,"flow_control_ready")
                self.assertEqual(await again.inner_text(),"rascunho existente")
                self.assertEqual(await page.evaluate("window.clicked"),1)
            finally:
                await browser.close()

    async def test_ambiguous_or_disabled_toggle_and_generic_editor_never_clicked(self):
        async with robot.async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await self.open_fixture(page, FLOATING + FLOATING + SCRIPT)
                self.assertIsNone(await robot.find_closed_flow_agent_panel(page))
                self.assertEqual(await robot.ensure_flow_composer(page,timeout_seconds=0.8),(None,"flow_control_not_ready"))
                self.assertEqual(await page.evaluate("window.clicked"),0)
                await page.set_content(FLOATING.replace("<button aria-label=", "<button disabled aria-label=") + SCRIPT)
                self.assertIsNone(await robot.find_closed_flow_agent_panel(page))
                self.assertEqual(await robot.ensure_flow_composer(page,timeout_seconds=0.8),(None,"flow_control_not_ready"))
                self.assertFalse(await page.evaluate("!!window.wrong || !!window.generated"))
                await page.set_content('<input aria-label="Texto editável"><button aria-label="Usar o painel lateral" onclick="window.wrong=true">right_panel_open</button>')
                self.assertEqual(await robot.ensure_flow_composer(page,timeout_seconds=0.8),(None,"flow_control_not_ready"))
                self.assertFalse(await page.evaluate("!!window.wrong"))
            finally:
                await browser.close()

    async def test_uncertain_panel_transition_is_not_repeated(self):
        async with robot.async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await self.open_fixture(page,FLOATING + "<script>window.clicked=0;function openPanel(){window.clicked++}</script>")
                self.assertEqual(await robot.ensure_flow_composer(page,timeout_seconds=1.6),(None,"flow_agent_panel_unverified"))
                self.assertEqual(await page.evaluate("window.clicked"),1)
            finally:
                await browser.close()
