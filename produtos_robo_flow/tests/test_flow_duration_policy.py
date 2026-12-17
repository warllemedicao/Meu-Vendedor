import unittest
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_duration import DURATION_INSTRUCTION, generation_prompt, duration_mode

class DurationPolicyTests(unittest.TestCase):
    def test_prompt_preserves_dialogue_and_is_idempotent(self):
        original = 'Presenter: "Eu uso esse produto todos os dias."'
        combined = generation_prompt(original)
        self.assertTrue(combined.startswith(original + "\n\n"))
        self.assertTrue(combined.endswith(DURATION_INSTRUCTION))
        self.assertEqual(generation_prompt(combined), combined)
    def test_no_truncation(self):
        with self.assertRaisesRegex(ValueError, 'invalid_prompt'):
            generation_prompt("a" * 12000)
    def test_control_priority(self):
        self.assertEqual(duration_mode(1, 0), "option")
        self.assertEqual(duration_mode(0, 1), "menu")
        self.assertEqual(duration_mode(0, 0), "prompt")
    def test_ambiguity_is_not_absence(self):
        for options, menus in [(2, 0), (0, 2)]:
            with self.assertRaisesRegex(RuntimeError, "flow_settings_duration_ambiguous"):
                duration_mode(options, menus)

if __name__ == "__main__":
    unittest.main()
