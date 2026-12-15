"""Read-only tests for Chrome profile discovery in the persistent Modal volume."""
import ast
import json
import re
import tempfile
import unittest
from pathlib import Path


def load_readers(profile_root):
    source = Path(__file__).resolve().parents[1] / "app.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    names = {"_chrome_inner_profiles", "read_flow_accounts",
             "selected_chrome_directory", "selected_chrome_profile"}
    nodes = [item for item in tree.body
             if isinstance(item, ast.FunctionDef) and item.name in names]
    module = ast.fix_missing_locations(ast.Module(body=nodes, type_ignores=[]))
    namespace = {"ACCOUNT_INDEX": profile_root / "flow-account-profiles.json",
                 "PROFILE_ROOT": profile_root,
                 "PROFILE": str(profile_root / "chrome-official"),
                 "Path": Path, "re": re}
    exec(compile(module, str(source), "exec"), namespace)
    return namespace


def add_inner_profile(root, outer, directory, label):
    folder = root / "flow-accounts" / outer
    folder.mkdir(parents=True, exist_ok=True)
    (folder / directory).mkdir(exist_ok=True)
    state = folder / "Local State"
    metadata = json.loads(state.read_text()) if state.exists() else {"profile": {"info_cache": {}}}
    metadata["profile"]["info_cache"][directory] = {"name": label}
    state.write_text(json.dumps(metadata), encoding="utf-8")
    return folder


class FlowProfileDiscoveryTests(unittest.TestCase):
    def test_lists_all_chrome_picker_profiles_from_one_container(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            outer = "account-9b8a143aef9639f4"
            for directory, name in [("Default", "Your Chrome"),
                                    ("Profile 1", "warllem"),
                                    ("Profile 7", "warllem leitor voz")]:
                add_inner_profile(base, outer, directory, name)
            api = load_readers(base)
            data = api["read_flow_accounts"]()
            labels = [a["label"] for a in data["accounts"]]
            self.assertTrue(any("Your Chrome" in x for x in labels))
            self.assertTrue(any("warllem leitor voz" in x for x in labels))
            self.assertEqual(len(api["_chrome_inner_profiles"]()), 3)
            self.assertFalse((base / "flow-account-profiles.json").exists())

    def test_selected_inner_profile_uses_parent_user_data_dir_and_profile_directory(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            outer = "account-9b8a143aef9639f4"
            folder = add_inner_profile(base, outer, "Profile 7", "warllem leitor voz")
            api = load_readers(base)
            selected = next(a["id"] for a in api["read_flow_accounts"]()["accounts"]
                            if "warllem leitor voz" in a["label"])
            (base / "flow-account-profiles.json").write_text(json.dumps({
                "accounts": [{"id": "primary", "label": "Conta principal"},
                             {"id": selected, "label": "warllem leitor voz"}],
                "selected": selected}), encoding="utf-8")
            self.assertEqual(api["selected_chrome_profile"](), str(folder))
            self.assertEqual(api["selected_chrome_directory"](), "Profile 7")
            self.assertEqual(api["read_flow_accounts"]()["selected"], selected)

    def test_ignores_unknown_missing_or_malformed_profile_entries(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            outer = "account-0123456789abcdef"
            folder = add_inner_profile(base, outer, "Default", "Correct")
            state = folder / "Local State"
            state.write_text(json.dumps({"profile": {"info_cache": {
                "Default": {"name": "Correct"},
                "Profile 8": {"name": "Missing directory"},
                "../escape": {"name": "Bad key"},
            }}}))
            api = load_readers(base)
            self.assertEqual(len(api["_chrome_inner_profiles"]()), 1)
            state.write_text("{malformed")
            self.assertEqual(api["_chrome_inner_profiles"](), {})
            self.assertEqual(api["read_flow_accounts"]()["selected"], "primary")

    def test_preserves_registered_selection_and_labels(self):
        with tempfile.TemporaryDirectory() as root:
            base = Path(root)
            outer = "account-9b8a143aef9639f4"
            add_inner_profile(base, outer, "Profile 1", "One")
            old = "account-0123456789abcdef"
            (base / "flow-account-profiles.json").write_text(json.dumps({
                "accounts": [{"id": "primary", "label": "Conta principal"},
                             {"id": old, "label": "Conta registrada"}],
                "selected": old}), encoding="utf-8")
            data = load_readers(base)["read_flow_accounts"]()
            self.assertEqual(data["selected"], old)
            self.assertEqual(data["accounts"][1]["label"], "Conta registrada")
            self.assertTrue(any("One" in a["label"] for a in data["accounts"]))


if __name__ == "__main__":
    unittest.main()
