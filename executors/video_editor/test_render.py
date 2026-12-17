import hashlib
import array
import math
import subprocess
import tempfile
import unittest
from pathlib import Path

from render import AudioClip, VideoClip, automatic_clips, probe, render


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


    def test_automatic_assembly_does_not_overlap_audible_scenes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = []
            for i, audio in enumerate(("anullsrc=r=48000:cl=stereo", "anullsrc=r=48000:cl=stereo", "sine=frequency=440:sample_rate=48000")):
                path = root / f"scene{i}.mp4"
                subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=blue:s=160x240:r=30",
                                "-f", "lavfi", "-i", audio, "-t", "2", "-c:v", "libx264", "-c:a", "aac", str(path)], check=True)
                files.append(path)
            clips = automatic_clips(files)
            self.assertEqual([c.transition for c in clips], ["cut", "dissolve", "cut"])
            self.assertAlmostEqual(clips[2].position, 3.8, delta=.04)
            output = root / "automatic.mp4"
            render(clips, [], output, normalize_audio=True)
            self.assertAlmostEqual(float(probe(output)["format"]["duration"]), 5.8, delta=.08)
            subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(output), "-f", "null", "-"], check=True)

    def test_timeline_positions_transform_gap_and_audio_tail(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            sources = []
            for color, hz in [("green", 440), ("yellow", 880), ("violet", 220)]:
                path = root / (color + ".mp4")
                subprocess.run([
                    "ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color={color}:s=192x108:r=30:d=2",
                    "-f", "lavfi", "-i", f"sine=frequency={hz}:duration=2", "-c:v", "libx264", "-c:a", "aac",
                    str(path),
                ], check=True)
                sources.append(path)
            originals = [hashlib.sha256(path.read_bytes()).digest() for path in sources]
            output = root / "positioned.mp4"
            render([
                VideoClip(sources[0], .2, 1.2, volume=0, position=.2, scale=.7, x=.12, y=-.15),
                VideoClip(sources[1], .1, 1.1, transition="slide", position=.8, volume=.4),
                VideoClip(sources[2], .1, 1.1, position=1.6),
            ], [AudioClip(sources[0], 0, 1.9, .1, volume=.4),
                AudioClip(sources[1], .1, .9, 2.1, volume=.6)], output)
            meta = probe(output)
            self.assertAlmostEqual(float(meta["format"]["duration"]), 2.9, delta=.07)
            self.assertEqual(meta["streams"][1]["codec_name"], "aac")
            pcm = subprocess.run([
                "ffmpeg", "-v", "error", "-i", str(output), "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-",
            ], capture_output=True, check=True).stdout
            samples = array.array("f")
            samples.frombytes(pcm)

            def rms_at(position, duration=.06):
                section = samples[round(position * 48000):round((position + duration) * 48000)]
                self.assertGreater(len(section), 0)
                return math.sqrt(sum(value * value for value in section) / len(section))

            self.assertLess(rms_at(.01), .004)
            self.assertGreater(rms_at(.22), .004)
            self.assertGreater(rms_at(2.71), .004)
            subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(output), "-f", "null", "-"], check=True)
            self.assertEqual(originals, [hashlib.sha256(path.read_bytes()).digest() for path in sources])


if __name__ == "__main__":
    unittest.main()
