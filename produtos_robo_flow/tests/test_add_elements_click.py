"""Exercise the trained add-elements click without launching Chrome."""
import ast
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock

tree = ast.parse((Path(__file__).resolve().parents[1] / "app.py").read_text())
node = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "click_add_elements_once")
ns = {}
exec(compile(ast.Module(body=[node], type_ignores=[]), "<click>", "exec"), ns)

class AddElementsClickTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.page = Mock()
        self.control = Mock()
        self.control.click = AsyncMock()
        ns["show_red_click"] = AsyncMock()

    async def test_wait_then_click_once(self):
        await ns["click_add_elements_once"](self.page, self.control)
        self.assertEqual(self.control.click.await_count, 2)
        self.assertEqual(self.control.click.await_args_list[0].kwargs, {"trial": True, "timeout": 8000})
        self.assertEqual(self.control.click.await_args_list[1].kwargs, {"timeout": 8000})

    async def test_preflight_failure_never_clicks(self):
        self.control.click.side_effect = TimeoutError()
        with self.assertRaisesRegex(RuntimeError, "flow_add_elements_not_found"):
            await ns["click_add_elements_once"](self.page, self.control)
        self.assertEqual(self.control.click.await_count, 1)
        ns["show_red_click"].assert_not_awaited()

    async def test_actual_click_failure_never_repeats(self):
        self.control.click.side_effect = [None, TimeoutError()]
        with self.assertRaisesRegex(RuntimeError, "flow_add_elements_not_found"):
            await ns["click_add_elements_once"](self.page, self.control)
        self.assertEqual(self.control.click.await_count, 2)
