"""Regression tests for the isolated Histórias robot's trained Flow selectors.

Run with: python -m unittest discover -s executors/robo_historia_flow/tests
No browser, credentials or external services are required.
"""
import ast
from pathlib import Path
import re
import unittest

SOURCE = Path(__file__).resolve().parents[1] / "browser.py"


class TrainedSelectorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tree = ast.parse(SOURCE.read_text(encoding="utf-8"))

    def _regexes(self):
        for node in ast.walk(self.tree):
            if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
                continue
            if node.func.attr != "compile" or not node.args:
                continue
            pattern = node.args[0]
            if isinstance(pattern, ast.Constant) and isinstance(pattern.value, str):
                yield pattern.value

    def test_upload_matches_trained_portuguese_control(self):
        patterns = list(self._regexes())
        self.assertTrue(any(re.search(p, "Fazer upload", re.I) for p in patterns))
        self.assertTrue(any(re.search(p, "Fazer upload…", re.I) for p in patterns))
        self.assertTrue(any(re.search(p, "Upload", re.I) for p in patterns))

    def test_consent_matches_exact_button_only(self):
        patterns = [p for p in self._regexes() if "Concordo" in p]
        self.assertEqual(len(patterns), 1)
        self.assertIsNotNone(re.fullmatch(patterns[0], "Concordo", re.I))
        self.assertIsNone(re.fullmatch(patterns[0], "Não concordo", re.I))

    def test_single_rpc_route(self):
        routes = [
            node for node in ast.walk(self.tree)
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
            and node.name == "rpc"
        ]
        self.assertEqual(len(routes), 1)


if __name__ == "__main__":
    unittest.main()
