import json
import pathlib
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
FOLDER = ROOT / "executors" / "historia_flow"

class Fidelity(unittest.TestCase):
    def test_source_blobs_unchanged(self):
        manifest = json.loads((FOLDER / "PARIDADE.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["sourceRef"], "8e661568685358f4ec25d91eaa645119407076e2")
        for relative, expected in manifest["files"].items():
            path = FOLDER / relative
            with self.subTest(path=relative):
                self.assertTrue(path.is_file())
                actual = subprocess.check_output(["git", "hash-object", str(path)], text=True).strip()
                self.assertEqual(actual, expected)
    def test_isolated_infrastructure(self):
        source = (FOLDER / "modal_app.py").read_text(encoding="utf-8")
        self.assertIn('modal.App("meu-vendedor-historia-flow")', source)
        self.assertIn('modal.Secret.from_name("mv-historia-flow-control")', source)
        self.assertIn('modal.Volume.from_name("mv-historia-flow-profile"', source)
        for forbidden in ("meu-vendedor-private-browser", "mv-private-browser-profile", "mv-private-browser-control", "meu-vendedor-flow", "mv-flow-control"):
            self.assertNotIn(forbidden, source)
    def test_trained_reference_modules(self):
        for name in ("single_image.py", "two_images.py", "three_images.py"):
            path=FOLDER/"flow_references"/name
            self.assertTrue(path.is_file(), name)
        controller=(FOLDER/"app.py").read_text(encoding="utf-8")
        for module in ("flow_references.single_image", "flow_references.two_images", "flow_references.three_images"):
            self.assertIn(module, controller)

if __name__ == "__main__": unittest.main()
