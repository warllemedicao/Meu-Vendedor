"""Startup readiness tests without a real display or Modal credentials."""
import ast
import asyncio
import socket
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

SOURCE = (Path(__file__).resolve().parents[1] / "modal_app.py").read_text()
tree = ast.parse(SOURCE)
node = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "wait_for_display")
ns = {"asyncio": asyncio, "socket": socket}
exec(compile(ast.Module(body=[node], type_ignores=[]), "<display>", "exec"), ns)
wait_for_display = ns["wait_for_display"]

class DisplayReadinessTests(unittest.IsolatedAsyncioTestCase):
    async def test_retries_until_socket_ready(self):
        process = Mock()
        process.poll.return_value = None
        with patch("socket.socket") as factory:
            client = factory.return_value.__enter__.return_value
            client.connect.side_effect = [OSError("not ready"), None]
            await wait_for_display(process)
            self.assertEqual(client.connect.call_count, 2)

    async def test_exited_display_fails_before_browser(self):
        process = Mock()
        process.poll.return_value = 1
        with self.assertRaisesRegex(RuntimeError, "display_process_exited"):
            await wait_for_display(process)

    async def test_timeout_is_bounded(self):
        process = Mock()
        process.poll.return_value = None
        with patch("socket.socket") as factory:
            factory.return_value.__enter__.return_value.connect.side_effect = OSError()
            with self.assertRaisesRegex(RuntimeError, "display_start_timeout"):
                await wait_for_display(process, timeout=0)

    def test_scale_to_zero_and_startup_order(self):
        self.assertIn("min_containers=0", SOURCE)
        self.assertIn("scaledown_window=300", SOURCE)
        self.assertLess(SOURCE.index("await wait_for_display(process)"), SOURCE.index("async with browser_service.lifespan"))
