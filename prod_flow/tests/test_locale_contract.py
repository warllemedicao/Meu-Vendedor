"""Bilingual selectors for product Flow. The original Portuguese labels remain supported."""
import unittest
from pathlib import Path

SOURCE = (Path(__file__).resolve().parents[1] / "app.py").read_text()

class FlowLocaleContract(unittest.TestCase):
    def test_upload_accepts_current_label_in_portuguese(self):
        self.assertIn("carregar m[ií]dia", SOURCE)
        self.assertIn('get_by_role("menuitem"', SOURCE)
        self.assertIn("Fazer upload", SOURCE)

    def test_rights_dialog_and_confirmation_bilingual(self):
        self.assertIn("Rights to use this image", SOURCE)
        self.assertIn("Image usage rights", SOURCE)
        self.assertIn("Direitos de uso desta imagem", SOURCE)
        self.assertIn("I agree|Agree", SOURCE)
        self.assertIn("Concordo", SOURCE)

    def test_never_choice_bilingual_with_verification(self):
        self.assertIn("(?:Nunca|Never)", SOURCE)
        self.assertIn("['nunca', 'never']", SOURCE)
        self.assertIn("flow_settings_never_unverified", SOURCE)

    def test_image_and_video_defaults_bilingual(self):
        self.assertIn("Image generation defaults", SOURCE)
        self.assertIn("Video generation defaults", SOURCE)
        self.assertIn("Padrão da geração de imagens", SOURCE)
        self.assertIn("Padrão para geração de vídeo", SOURCE)
        self.assertIn("sectionNames.some", SOURCE)
        self.assertIn("otherNames.some", SOURCE)
        self.assertIn("flow_settings_ambiguous_", SOURCE)

    def test_preserves_confirmed_generation_and_ref_selection(self):
        self.assertIn("if generate_authorized and settings_applied:", SOURCE)
        self.assertIn("flow_upload_references(page, images, prompt_control)", SOURCE)

if __name__ == "__main__":
    unittest.main()
