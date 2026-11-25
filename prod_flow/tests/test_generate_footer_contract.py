"""Product-only regression contract: long prompt send arrow in composer footer."""
import unittest
from pathlib import Path
APP=(Path(__file__).resolve().parents[1]/"app.py").read_text()
START=APP.index("async def click_flow_generate(")
END=APP.index("@app.post(\"/session/stage\")",START)
GENERATE=APP[START:END]

class ComposerGenerateTests(unittest.TestCase):
    def test_old_generator_unchanged_as_first_choice(self):
        self.assertIn("generate_discovery",GENERATE)
        self.assertLess(GENERATE.index("generate_discovery"),
                        GENERATE.index("generate_composer_fallback_started"))
    def test_long_prompt_uses_footer_and_plus(self):
        self.assertIn("generate_composer_fallback_result",GENERATE)
        self.assertIn("composer_footer_pair",GENERATE)
        self.assertIn("panel.contains(x.el)",GENERATE)
        self.assertIn("send.r.left-add.r.right>=55",GENERATE)
        self.assertIn("b.bottom-95",GENERATE)
        self.assertIn("unique.length===1",GENERATE)
    def test_ambiguous_targets_fail_closed(self):
        self.assertIn("ambiguous_footer",GENERATE)
        self.assertIn("flow_generate_button_unverified",GENERATE)
        self.assertIn("await target.click(trial=True",GENERATE)
        self.assertIn("await show_red_click(page, target",GENERATE)
    def test_credits_monitor_preserved(self):
        self.assertIn("if reference_count == 3:",GENERATE)
        self.assertIn("credit_prompt_verified_no_click",GENERATE)

if __name__=="__main__":
    unittest.main()
