"""Clean only disposable Chrome files after the selected browser has stopped."""
from pathlib import Path
import json
import re
import shutil

def selected_profile(root, directory=None):
    root = Path(root)
    if not directory:
        try:
            directory = json.loads((root / "Local State").read_text()).get("profile", {}).get("last_used")
        except (OSError, ValueError, AttributeError):
            pass
    directory = directory or "Default"
    if not re.fullmatch(r"Default|Profile [0-9]+", directory):
        return None
    profile = root / directory
    if root.is_symlink() or profile.is_symlink() or not profile.is_dir():
        return None
    return profile

def clean_profile(root, directory=None):
    profile = selected_profile(root, directory)
    if profile is None:
        return False
    ok = True
    # No cookies, login data, preferences, local/session storage, IndexedDB,
    # service workers, account files, bookmarks or downloaded media.
    for name in ("Cache", "Code Cache", "GPUCache", "Media Cache", "History",
                 "History-journal", "History-wal", "History-shm", "Visited Links",
                 "Sessions", "Current Session", "Current Tabs", "Last Session", "Last Tabs"):
        path = profile / name
        try:
            if path.is_symlink():
                path.unlink()
            elif path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)
        except OSError:
            ok = False
    return ok
