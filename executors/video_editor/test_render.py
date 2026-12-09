import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path

from render import AudioClip, VideoClip, probe, render


class RenderTest(unittest.TestCase):
    def test_render_transitions_and_detached_audio(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            sources = []
            for color, frequency in [("red", 440), ("blue", 880)]:
                source = root / f"{color}.mp4"
                subprocess.run([
                    "ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color={color}:s=320x240:r=30:d=2",
                    "-f", "lavfi", "-i", f"sine=frequency={frequency}:duration=2",
                    "-c:v", "libx264", "-c:a", "aac", str(source),
                ], check=True)
                sources.append(source)
            original = [hashlib.sha256(path.read_bytes()).hexdigest() for path in sources]
            for transition in ("cut", "dissolve", "fade", "slide"):
                with self.subTest(transition=transition):
                    overlap = 0 if transition == "cut" else .5
                    output = root / f"rendered-{transition}.mp4"
                    updates = []
                    render([
                        VideoClip(sources[0], .4, 1.4, volume=0),
                        VideoClip(sources[1], .2, 1.2, fit="cover", transition=transition, overlap=overlap),
                    ], [AudioClip(sources[0], .2, .9, .1, fade_in=.1, fade_out=.1)], output, progress=updates.append)
                    metadata = probe(output)
                    self.assertAlmostEqual(float(metadata["format"]["duration"]), 2 - overlap, delta=.07)
                    video, audio = metadata["streams"]
                    self.assertEqual((video["codec_name"], video["width"], video["height"]), ("h264", 720, 1280))
                    self.assertEqual(audio["codec_name"], "aac")
                    self.assertEqual(updates[-1], 1)
                    subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(output), "-f", "null", "-"], check=True)
            output = root / "high-resolution.mp4"
            render([VideoClip(sources[0], .3, .8)], [], output, height=1920)
            high_res = probe(output)["streams"][0]
            self.assertEqual((high_res["width"], high_res["height"]), (1080, 1920))
            with self.assertRaises(FileExistsError):
                render([VideoClip(sources[0], 0, 1)], [], output)
            self.assertEqual(original, [hashlib.sha256(path.read_bytes()).hexdigest() for path in sources])
            with self.assertRaises(ValueError):
                render([VideoClip(sources[0], 0, 1)], [], sources[0])


if __name__ == "__main__":
    unittest.main()
