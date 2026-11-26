"""Read-only tests for account discovery in the persistent Modal profile volume."""
import ast
import json
import re
import tempfile
import unittest
from pathlib import Path


def load_reader(profile_root):
    source = Path(__file__).resolve().parents[1] / "app.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    node = next(item for item in tree.body if isinstance(item, ast.FunctionDef)
                and item.name == "read_flow_accounts")
    module = ast.fix_missing_locations(ast.Module(body=[node], type_ignores=[]))
    namespace = {"ACCOUNT_INDEX": profile_root / "flow-account-profiles.json",
                 "PROFILE_ROOT": profile_root, "Path": Path, "re": re}
    exec(compile(module, str(source), "exec"), namespace)
    return namespace["read_flow_accounts"]


class FlowProfileDiscoveryTests(unittest.TestCase):
    def test_scans_existing_local_state_without_index(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            key = "account-9b8a143aef9639f4"
            profile = base / "flow-accounts" / key
            profile.mkdir(parents=True)
            (profile / "Local State").write_text("do not parse me", encoding="utf-8")
            data = load_reader(base)()
            self.assertEqual([a["id"] for a in data["accounts"]], ["primary", key])
            self.assertEqual(data["selected"], "primary")
            self.assertFalse((base / "flow-account-profiles.json").exists())

    def test_keeps_registered_accounts_and_selected_profile(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            key = "account-9b8a143aef9639f4"
            other = "account-0123456789abcdef"
            (base / "flow-accounts" / other).mkdir(parents=True)
            (base / "flow-accounts" / other / "Local State").write_text("{}")
            (base / "flow-account-profiles.json").write_text(json.dumps({
                "accounts": [{"id": "primary", "label": "Conta principal"},
                             {"id": key, "label": "Conta registrada"}],
                "selected": key}), encoding="utf-8")
            data = load_reader(base)()
            self.assertEqual(data["selected"], key)
            self.assertEqual([a["id"] for a in data["accounts"]],
                             ["primary", key, other])
            self.assertEqual(data["accounts"][1]["label"], "Conta registrada")

    def test_ignores_incomplete_and_malformed_directories(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root) / "flow-accounts"
            (base / "account-0123456789abcdef").mkdir(parents=True)
            bad = base / "account-evil"
            bad.mkdir()
            (bad / "Local State").write_text("{}")
            self.assertEqual(len(load_reader(base.parent)()["accounts"]), 1)


if __name__ == "__main__":
    unittest.main()
