"""Product Flow: verify white circular send arrow with long, overflowing prompts."""
import unittest
from pathlib import Path
APP=(Path(__file__).resolve().parents[1]/"app.py").read_text()
START=APP.index("async def click_flow_generate(")
END=APP.index("@app.post(\"/session/stage\")",START)
GENERATE=APP[START:END]

class ComposerGenerateTests(unittest.TestCase):
    def test_old_short_prompt_strategy_remains_first(self):
        self.assertIn("generate_discovery",GENERATE)
        self.assertLess(GENERATE.index("generate_discovery"),
                        GENERATE.index("generate_composer_fallback_started"))
    def test_long_prompt_locates_white_circle_in_visible_footer(self):
        self.assertIn("composer_white_arrow",GENERATE)
        self.assertIn("H-180",GENERATE)
        self.assertIn("W*.52",GENERATE)
        self.assertIn("luminance(x.el)",GENERATE)
        self.assertIn("document.elementFromPoint(chosen.cx,chosen.cy)",GENERATE)
        self.assertIn("footerPeers",GENERATE)
    def test_fail_closed_and_preserve_trial(self):
        self.assertIn("footer_not_unique",GENERATE)
        self.assertIn("footer_not_verified",GENERATE)
        self.assertIn("footer_obstructed",GENERATE)
        self.assertIn("flow_generate_button_unverified",GENERATE)
        self.assertIn("await target.click(trial=True",GENERATE)
        self.assertIn("await show_red_click(page, target",GENERATE)
    def test_credit_recovery_covers_all_reference_counts(self):
        self.assertIn("credit_recovery_task = asyncio.create_task(recover_credit_options(data, prompt, images))", APP)
        self.assertIn("if not generation_watch.get(\"active\")", APP)
        self.assertNotIn("if reference_count == 3:", GENERATE)

if __name__=="__main__":
    unittest.main()
