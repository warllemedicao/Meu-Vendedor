import sys
import tempfile
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from profile_cleanup import clean_profile

class ProfileCleanupTests(unittest.TestCase):
    def test_clears_only_selected_history_and_cache(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            profile=root/"Profile 2"
            profile.mkdir()
            other=root/"Default"
            other.mkdir()
            (other/"History").write_text("other")
            (root/"Local State").write_text('{"profile":{"last_used":"Profile 2"}}')
            for name in ("History","History-wal","Visited Links","Cookies","Login Data","Preferences","Bookmarks"):
                (profile/name).write_text("data")
            for name in ("Cache","Sessions","Network","Local Storage","Session Storage","IndexedDB"):
                (profile/name).mkdir()
                (profile/name/"data").write_text("data")
            (root/"video.mp4").write_bytes(b"mp4")
            self.assertTrue(clean_profile(root))
            for name in ("History","History-wal","Visited Links","Cache","Sessions"):
                self.assertFalse((profile/name).exists(),name)
            for name in ("Cookies","Login Data","Preferences","Bookmarks","Network","Local Storage","Session Storage","IndexedDB"):
                self.assertTrue((profile/name).exists(),name)
            self.assertTrue((other/"History").exists())
            self.assertTrue((root/"video.mp4").exists())
    def test_invalid_profile_directory_is_not_cleaned(self):
        with tempfile.TemporaryDirectory() as temp:
            self.assertFalse(clean_profile(temp,"../"))
