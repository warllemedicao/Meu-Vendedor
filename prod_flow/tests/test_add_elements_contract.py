"""Regression contract for the product-only compact Flow add-media control."""
import unittest
from pathlib import Path

APP = (Path(__file__).resolve().parents[1] / "app.py").read_text()

class AddElementsContract(unittest.TestCase):
    def test_named_control_remains_first(self):
        self.assertIn('adicionar elementos|add elements', APP)
        self.assertIn('add ingredients|adicionar ingredientes', APP)
        self.assertIn('get_by_role("button", name=add_name)', APP)
        self.assertIn('add_ingredients_named_resolved', APP)
        self.assertLess(APP.index('adicionar elementos|add elements'), APP.index('add_elements_icon_resolved'))

    def test_icon_fallback_bound_to_prompt_and_same_frame(self):
        self.assertIn('frame = await prompt_handle.owner_frame()', APP)
        self.assertIn('prompt_handle.evaluate(', APP)
        self.assertIn("panel.contains(el)", APP)
        self.assertIn("x < p.left - 45 || x > p.left + 100", APP)
        self.assertIn("y < p.bottom - 28 || y > p.bottom + 125", APP)
        self.assertIn("len(matches) == 1", APP)
        self.assertIn("add_elements_compact_candidates_", APP)

    def test_unlabelled_add_control_uses_hovered_tooltip(self):
        self.assertIn("add_ingredients_proximity_candidates_", APP)
        self.assertIn("await button.hover(timeout=1800)", APP)
        self.assertIn("Add ingredients|Adicionar ingredientes", APP)
        self.assertIn("seen_tooltip = True", APP)
        self.assertIn("add_ingredients_tooltip_verified_", APP)
        self.assertIn("len(matched) == 1", APP)

    def test_ambiguous_targets_fail_closed(self):
        self.assertIn('add_elements_icon_ambiguous', APP)
        self.assertIn('raise RuntimeError("flow_add_elements_ambiguous")', APP)

    def test_no_changes_to_generation_requirements(self):
        self.assertIn('if generate_authorized and settings_applied:', APP)
        self.assertIn('flow_upload_references(page, images, prompt_control)', APP)

    def test_visual_image_and_dom_confirmation(self):
        self.assertIn('from visual_plus import find_plus_centers', APP)
        self.assertIn('page.screenshot(full_page=False, scale="css")', APP)
        self.assertIn('document.elementFromPoint(pos.x, pos.y)', APP)
        self.assertIn('panel.contains(button)', APP)
        self.assertIn('add_elements_visual_verified_', APP)
        self.assertIn('len(verified) == 1', APP)

if __name__ == "__main__":
    unittest.main()
