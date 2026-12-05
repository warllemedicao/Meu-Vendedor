"""Visual-only plus recognition must never dispatch a click."""
import unittest
from io import BytesIO
from PIL import Image, ImageDraw
from visual_plus import find_plus_centers


def screenshot(plus_points=()):
    image = Image.new("RGB", (240, 140), (30, 31, 33))
    painter = ImageDraw.Draw(image)
    for x, y in plus_points:
        painter.ellipse((x-12, y-12, x+12, y+12), fill=(38, 39, 41))
        painter.line((x-4,y,x+4,y), fill=(119,120,122), width=2)
        painter.line((x,y-4,x,y+4), fill=(119,120,122), width=2)
    output = BytesIO()
    image.save(output, "PNG")
    return output.getvalue()


class VisualPlusTests(unittest.TestCase):
    def test_plus_in_composer_region(self):
        centers = find_plus_centers(screenshot([(70,105)]), (45,85,125,125))
        self.assertEqual(len(centers), 1)
        self.assertLess(abs(centers[0][0]-70), 4)
        self.assertLess(abs(centers[0][1]-105), 4)

    def test_plus_outside_composer_ignored(self):
        self.assertEqual(find_plus_centers(screenshot([(180,50)]), (45,85,125,125)), [])

    def test_multiple_plus_icons_cannot_be_treated_as_unique(self):
        self.assertEqual(len(find_plus_centers(
            screenshot([(70,105),(110,105)]), (40,80,150,130))), 2)

    def test_no_plus_is_no_match(self):
        self.assertEqual(find_plus_centers(screenshot(), (45,85,125,125)), [])


if __name__ == "__main__":
    unittest.main()
