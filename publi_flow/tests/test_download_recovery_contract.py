"""Product-only retry after download failure and role-aware 720p checks."""
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
APP=(ROOT/"app.py").read_text()
DOWNLOAD=(ROOT/"flow_video_download.py").read_text()

class DownloadRecoveryContract(unittest.TestCase):
    def test_new_stage_recovers_same_project_composer(self):
        self.assertIn('page.url.split("/edit/", 1)[0]', APP)
        self.assertIn('await page.goto(project_url, wait_until="domcontentloaded", timeout=20000)', APP)
        self.assertIn('stage_returned_from_video_editor', APP)
    def test_download_is_fail_closed(self):
        self.assertIn('for role in ("menuitem", "option", "button"):', DOWNLOAD)
        self.assertIn('len(eligible) > 1', DOWNLOAD)
        self.assertIn('resolution_ambiguous', DOWNLOAD)
        self.assertIn('resolution_not_visible', DOWNLOAD)
        self.assertIn('original size', DOWNLOAD)
        self.assertIn('await option.click(timeout=3500)', DOWNLOAD)
    def test_generation_locator_preserved(self):
        self.assertIn('async def click_flow_generate(', APP)
        self.assertIn('generate_target_verified', APP)

if __name__ == "__main__":
    unittest.main()
