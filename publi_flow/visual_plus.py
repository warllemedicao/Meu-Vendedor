"""Pure visual detection of compact plus icons in the Flow screenshot.

Returns pixel centers only. The caller must independently confirm a single
DOM control inside the prompt's composer before dispatching any click.
"""
from io import BytesIO
from PIL import Image


def find_plus_centers(png: bytes, region: tuple[int, int, int, int], threshold: float = 18.0):
    image = Image.open(BytesIO(png)).convert("L")
    left, top, right, bottom = region
    left, top = max(8, int(left)), max(8, int(top))
    right, bottom = min(image.width - 8, int(right)), min(image.height - 8, int(bottom))
    if right <= left or bottom <= top:
        return []
    pixels = image.load()
    matches = []
    for y in range(top, bottom):
        for x in range(left, right):
            h = sum(pixels[x + dx, y] for dx in (-3, -2, -1, 0, 1, 2, 3)) / 7
            h_background = sum(pixels[x + dx, y + 6] + pixels[x + dx, y - 6]
                               for dx in (-3, -2, -1, 0, 1, 2, 3)) / 14
            v = sum(pixels[x, y + dy] for dy in (-3, -2, -1, 0, 1, 2, 3)) / 7
            v_background = sum(pixels[x + 6, y + dy] + pixels[x - 6, y + dy]
                               for dy in (-3, -2, -1, 0, 1, 2, 3)) / 14
            strength = min(h - h_background, v - v_background)
            if strength >= threshold:
                matches.append((strength, x, y))
    matches.sort(reverse=True)
    result = []
    for strength, x, y in matches:
        if any(abs(x - other_x) < 9 and abs(y - other_y) < 9
               for other_x, other_y in result):
            continue
        result.append((x, y))
        if len(result) >= 8:
            break
    return result
