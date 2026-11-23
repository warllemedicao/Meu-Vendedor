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

    def test_download_only_uses_completed_video_controls(self):
        downloader = next(node for node in self.tree.body
                          if isinstance(node, ast.AsyncFunctionDef)
                          and node.name == "download_completed_flow_video")
        calls = [node.func.attr for node in ast.walk(downloader)
                 if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)]
        self.assertIn("expect_download", calls)
        self.assertNotIn("click_generate_arrow", ast.unparse(downloader))
        self.assertNotIn("observe_generation_confirmation", ast.unparse(downloader))
        self.assertIn("720p", ast.unparse(downloader))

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

    def test_generation_requires_verified_image_references(self):
        run = next(node for node in ast.walk(self.tree)
                   if isinstance(node, ast.AsyncFunctionDef)
                   and node.name == "run_trained_flow")
        statements = run.body
        # The guard must be present before the settings and generation calls.
        guard = [node for node in ast.walk(run)
                 if isinstance(node, ast.If)
                 and isinstance(node.test, ast.Compare)
                 and any(isinstance(op, ast.IsNot) for op in node.test.ops)
                 and "references" in ast.unparse(node.test)
                 and "verified" in ast.unparse(node.test)]
        self.assertTrue(guard, "missing image reference verification guard")
        clicks = [node for node in ast.walk(run)
                  if isinstance(node, ast.Call)
                  and isinstance(node.func, ast.Name)
                  and node.func.id == "click_generate_arrow"]
        self.assertEqual(len(clicks), 1)
        self.assertLess(guard[0].lineno, clicks[0].lineno)

    def test_submission_is_not_reported_as_completed_generation(self):
        run = next(node for node in ast.walk(self.tree)
                   if isinstance(node, ast.AsyncFunctionDef)
                   and node.name == "run_trained_flow")
        source = ast.unparse(run)
        self.assertIn("flow_credit_approval_required", source)
        self.assertIn("flow_generation_error_visible", source)
        self.assertIn("flow_generation_submitted_not_verified", source)
        self.assertIn("'submitted': True", source)
        self.assertNotIn("'generated': True", source)

    def test_single_rpc_route(self):
        routes = [
            node for node in ast.walk(self.tree)
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
            and node.name == "rpc"
        ]
        self.assertEqual(len(routes), 1)


if __name__ == "__main__":
    unittest.main()
