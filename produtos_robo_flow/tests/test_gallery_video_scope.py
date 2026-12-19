"""Regression: actual Flow video tile also has a duplicate in the agent panel."""
import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from flow_video_download import gallery_thumbnail_fingerprints, _open_completed_video

# All images use tiny local data URLs. The synthetic project cannot access
# Google, cost credits, or modify a real Flow session.
VIDEO_SRC = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
IMAGE_SRC = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7#reference"
ORIGIN = "https://flow.google.com"
PROJECT = ORIGIN + "/project/test-product"
EDITOR = PROJECT + "/edit/test-video"
STYLE = """<style>
body{margin:0}
flow-grid-tile-container,flow-video-tile,flow-image-tile,flow-a2ui-video-option{display:block}
img{display:block;width:140px;height:250px;cursor:pointer}
</style>"""

def tile(src, left, kind, click=""):
    return f'<flow-grid-tile-container style="position:absolute;left:{left}px;top:132px"><{kind}><img src="{src}" {click}></{kind}></flow-grid-tile-container>'

def fixture(video=True, duplicate=True, second_video=False):
    html = STYLE + tile(IMAGE_SRC, 405, "flow-image-tile")
    if video:
        html += tile(VIDEO_SRC, 248, "flow-video-tile",
                     "onclick=\"window.picked='gallery';history.pushState({},'', '/project/test-product/edit/test-video')\"")
    if second_video:
        html += tile(VIDEO_SRC, 650, "flow-video-tile", "onclick=\"window.picked='wrong'\"")
    if duplicate:
        html += f'<flow-agent-panel><flow-a2ui-video-option style="position:absolute;left:816px;top:90px"><img src="{VIDEO_SRC}" onclick="window.picked=\'chat\'"></flow-a2ui-video-option></flow-agent-panel>'
    return html

@unittest.skipUnless(os.getenv("MV_RUN_BROWSER_FIXTURES") == "1", "requires Playwright Chromium")
class GalleryScopeDOMTests(unittest.IsolatedAsyncioTestCase):
    async def test_actual_gallery_video_not_duplicate_chat_or_reference(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page(viewport={"width": 1120, "height": 800})
                await page.route(ORIGIN + "/**", lambda route: route.fulfill(status=200, content_type="text/html", body=fixture()))
                await page.goto(PROJECT)
                keys = await gallery_thumbnail_fingerprints(page)
                self.assertEqual(len(keys), 1)
                diagnostic = {}
                async def show(*args, **kwargs):
                    pass
                await _open_completed_video(page, lambda *_: None, show, diagnostic, expected_fingerprint=keys[0])
                self.assertEqual(page.url, EDITOR)
                self.assertEqual(await page.evaluate("window.picked"), "gallery")
                self.assertEqual(diagnostic["videoCandidates"], 1)
                # No true video tile yet: the reference and sidebar preview
                # must never become new gallery candidates.
                await page.set_content(fixture(video=False))
                self.assertEqual(await gallery_thumbnail_fingerprints(page), [])
            finally:
                await browser.close()

    async def test_two_real_video_tiles_same_fingerprint_are_ambiguous(self):
        from playwright.async_api import async_playwright
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page(viewport={"width":1120,"height":800})
                await page.route(ORIGIN + "/**", lambda route: route.fulfill(status=200, content_type="text/html", body=fixture(second_video=True)))
                await page.goto(PROJECT)
                keys = await gallery_thumbnail_fingerprints(page)
                self.assertEqual(len(keys),2)
                self.assertEqual(len(set(keys)),1)
                diagnostic={}
                async def show(*args, **kwargs):
                    pass
                with self.assertRaisesRegex(RuntimeError,"flow_video_not_unique"):
                    await _open_completed_video(page,lambda *_:None,show,diagnostic,expected_fingerprint=keys[0])
                self.assertEqual(diagnostic["reason"],"new_gallery_candidate_ambiguous")
                self.assertIsNone(await page.evaluate("window.picked || null"))
            finally:
                await browser.close()

if __name__ == "__main__":
    unittest.main()
