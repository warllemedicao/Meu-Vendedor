"""Bilingual selectors for product Flow. The original Portuguese labels remain supported."""
import unittest
from pathlib import Path

SOURCE = (Path(__file__).resolve().parents[1] / "app.py").read_text()

class FlowLocaleContract(unittest.TestCase):
    def test_upload_accepts_current_label_in_portuguese(self):
        self.assertIn("carregar m[ií]dia", SOURCE)
        self.assertIn("Adicionar m[ií]dia", SOURCE)
        self.assertIn("adicionar m[ií]dia|add media", SOURCE)
        self.assertIn('get_by_role("menuitem"', SOURCE)
        self.assertIn("Fazer upload", SOURCE)

    def test_rights_dialog_and_confirmation_bilingual(self):
        self.assertIn("Rights to use this image", SOURCE)
        self.assertIn("Image usage rights", SOURCE)
        self.assertIn("Direitos de uso desta imagem", SOURCE)
        self.assertIn("I agree|Agree", SOURCE)
        self.assertIn("Concordo", SOURCE)

    def test_always_choice_bilingual_with_verification(self):
        self.assertIn("(?:Sempre|Always)", SOURCE)
        self.assertIn("['sempre','always']", SOURCE)
        self.assertIn("flow_settings_always_unverified", SOURCE)

    def test_nested_video_defaults_and_back_arrows(self):
        self.assertIn("Video defaults", SOURCE)
        self.assertIn("Padrões de vídeo", SOURCE)
        self.assertIn("settings_always_verified", SOURCE)
        self.assertIn("settings_video_defaults_opened", SOURCE)
        self.assertIn("settings_video_ratio_9_16_applied", SOURCE)
        self.assertIn("settings_back_verified", SOURCE)
        self.assertIn("settings_returned_to_composer", SOURCE)
        self.assertIn("flow_settings_always_unverified", SOURCE)
        self.assertIn("settings_returned_to_composer", SOURCE)

    def test_preserves_confirmed_generation_and_ref_selection(self):
        self.assertIn("if generate_authorized and settings_applied:", SOURCE)
        self.assertIn("flow_upload_references(page, images, prompt_control)", SOURCE)

if __name__ == "__main__":
    unittest.main()
