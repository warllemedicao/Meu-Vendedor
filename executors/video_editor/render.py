"""Render a story montage from local media files resolved by the caller."""

import json
import math
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable


@dataclass(frozen=True)
class VideoClip:
    path: Path
    start: float
    end: float
    fit: str = "contain"
    transition: str = "cut"
    overlap: float = 0
    volume: float = 1
    position: float | None = None
    scale: float = 1
    x: float = 0
    y: float = 0


@dataclass(frozen=True)
class AudioClip:
    path: Path
    start: float
    end: float
    position: float
    volume: float = 1
    fade_in: float = 0
    fade_out: float = 0


def probe(path: Path) -> dict:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path.resolve())],
        capture_output=True, text=True, check=True, timeout=30,
    )
    return json.loads(result.stdout)


def finite_between(value: float, lower: float, upper: float) -> bool:
    return math.isfinite(value) and lower <= value <= upper


def quiet_edge(path: Path, metadata: dict, duration: float, at_end: bool, window: float = .2) -> bool:
    """Fail closed: transition only where both boundary windows are quiet."""
    if not any(stream["codec_type"] == "audio" for stream in metadata["streams"]):
        return True
    start = max(0, duration - window) if at_end else 0
    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-ss", str(start), "-i", str(path),
         "-t", str(window), "-vn", "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True, text=True, timeout=30,
    )
    matches = re.findall(r"max_volume:\s*(-?(?:\d+(?:\.\d+)?|inf)) dB", result.stderr)
    return result.returncode == 0 and bool(matches) and float(matches[-1]) <= -38


def automatic_clips(paths: list[Path]) -> list[VideoClip]:
    if not 1 <= len(paths) <= 60:
        raise ValueError("Invalid automatic scene count")
    clips = []
    position = 0.
    previous_quiet = False
    for path in paths:
        metadata = probe(path)
        duration = math.floor(float(metadata["format"]["duration"]) * 30 + 1e-6) / 30
        if not finite_between(duration, .5, 120):
            raise ValueError("Invalid scene duration")
        if not any(s["codec_type"] == "video" for s in metadata["streams"]):
            raise ValueError("Scene video stream missing")
        # Do not overlap dialogue or other audible sounds. Prefer a clean cut.
        overlap = .2 if clips and previous_quiet and quiet_edge(path, metadata, duration, False) else 0
        position = round((position - overlap) * 30) / 30
        clips.append(VideoClip(path, 0, duration, transition="dissolve" if overlap else "cut",
                               position=position))
        previous_quiet = quiet_edge(path, metadata, duration, True)
        position += duration
    return clips


def render(
    clips: list[VideoClip],
    audio: list[AudioClip],
    output: Path,
    height: int = 1280,
    progress: Callable[[float], None] = lambda _: None,
    normalize_audio: bool = False,
) -> None:
    if not 1 <= len(clips) <= 60 or len(audio) > 60 or height not in (1280, 1920):
        raise ValueError("Invalid montage size")
    if any(clip.path.resolve() == output.resolve() for clip in [*clips, *audio]):
        raise ValueError("The output must be separate from the inputs")
    width = height * 9 // 16
    if output.exists():
        raise FileExistsError(output)
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-filter_complex_threads", "1"]
    filters = []
    sound_labels = []
    durations = []
    media = {}
    transition_types = {"dissolve": "fade", "fade": "fadeblack", "slide": "slideleft"}

    def validate_source(path: Path, start: float, end: float, stream_type: str) -> dict:
        if path not in media:
            media[path] = probe(path)
        metadata = media[path]
        source_duration = float(metadata["format"]["duration"])
        if not finite_between(start, 0, source_duration) or not finite_between(end, start + .1, source_duration + .02):
            raise ValueError("Invalid clip boundaries")
        if not any(stream["codec_type"] == stream_type for stream in metadata["streams"]):
            raise ValueError(f"The source has no {stream_type} stream")
        return metadata

    def add_audio(index: int, start: float, duration: float, position: float, volume: float,
                  fade_in: float = 0, fade_out: float = 0) -> None:
        if not finite_between(volume, 0, 4) or not finite_between(position, 0, 1800):
            raise ValueError("Invalid audio position or volume")
        if not finite_between(fade_in, 0, duration) or not finite_between(fade_out, 0, duration):
            raise ValueError("Invalid audio fade")
        label = f"a{index}"
        chain = [
            "aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo",
            f"atrim=start={start:.6f}:duration={duration:.6f}", "asetpts=PTS-STARTPTS",
            f"volume={volume:.6f}",
        ]
        if fade_in:
            chain.append(f"afade=t=in:d={fade_in:.6f}")
        if fade_out:
            chain.append(f"afade=t=out:st={duration - fade_out:.6f}:d={fade_out:.6f}")
        chain.extend([f"adelay={round(position * 1000)}:all=1", "asetpts=N/SR/TB"])
        filters.append(f"[{index}:a:0]" + ",".join(chain) + f"[{label}]")
        sound_labels.append(f"[{label}]")

    total = 0.0
    video_label = "v0"

    def append_black(label: str, duration: float, next_label: str) -> str:
        gap = f"gap{next_label}"
        filters.append(f"color=c=black:s={width}x{height}:r=30:d={duration:.6f},setsar=1,settb=1/30[{gap}]")
        if not label:
            return gap
        filters.append(f"[{label}][{gap}]concat=n=2:v=1:a=0,settb=1/30[{next_label}]")
        return next_label
    for index, clip in enumerate(clips):
        info = validate_source(clip.path, clip.start, clip.end, "video")
        length = math.ceil((clip.end - clip.start) * 30 - 1e-6) / 30
        overlap = round(clip.overlap * 30) / 30 if math.isfinite(clip.overlap) else -1
        if clip.position is not None:
            if not finite_between(clip.position, 0, 1800):
                raise ValueError("Invalid video position")
            position = round(clip.position * 30) / 30
            overlap = max(0, round((total - position) * 30) / 30)
        else:
            position = total - overlap
        gap = max(0, position - total)
        if gap:
            video_label = append_black(video_label if index else "", gap, f"black{index}")
        valid_transition = (
            (clip.transition == "cut" and (overlap == 0 or (index > 0 and overlap < min(durations[-1], length))))
            or (index > 0 and clip.transition in transition_types
                and finite_between(overlap, 1 / 30, min(durations[-1], length) - 1 / 30))
        )
        if not valid_transition or clip.fit not in ("contain", "cover") or not finite_between(clip.volume, 0, 4):
            raise ValueError("Invalid framing, transition or volume")
        if not finite_between(clip.scale, .25, 4) or not all(finite_between(value, -1, 1) for value in (clip.x, clip.y)):
            raise ValueError("Invalid framing transform")
        args.extend(["-i", str(clip.path.resolve())])
        if clip.fit == "cover":
            framing = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"
        else:
            framing = f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"
        framing += (
            f",scale={round(width * clip.scale / 2) * 2}:{round(height * clip.scale / 2) * 2},"
            f"pad=max(iw\\,{width * 3}):max(ih\\,{height * 3}):(ow-iw)/2:(oh-ih)/2,"
            f"crop={width}:{height}:(iw-ow)/2-{round(width * clip.x)}:(ih-oh)/2-{round(height * clip.y)}"
            if (clip.scale, clip.x, clip.y) != (1, 0, 0) else ""
        )
        filters.append(
            f"[{index}:v:0]trim=start={clip.start:.6f}:end={clip.end:.6f},setpts=PTS-STARTPTS,"
            f"fps=30,{framing},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.1,"
            f"trim=duration={length:.6f},settb=1/30[v{index}]"
        )
        if index or gap:
            previous = video_label
            video_label = f"merge{index}"
            if overlap:
                transition = "custom" if clip.transition == "cut" else transition_types[clip.transition]
                extra = ":expr=B" if transition == "custom" else ""
                filters.append(
                    f"[{previous}][v{index}]xfade=transition={transition}:duration={overlap:.6f}:"
                    f"offset={position:.6f}{extra},settb=1/30[{video_label}]"
                )
            else:
                filters.append(f"[{previous}][v{index}]concat=n=2:v=1:a=0,settb=1/30[{video_label}]")
        if clip.volume and any(stream["codec_type"] == "audio" for stream in info["streams"]):
            outgoing = 0
            if index + 1 < len(clips):
                following = clips[index + 1]
                if following.transition != "cut":
                    next_overlap = position + length - following.position if following.position is not None else following.overlap
                    if math.isfinite(next_overlap):
                        outgoing = max(0, round(next_overlap * 30) / 30)
            add_audio(index, clip.start, length, position, clip.volume, overlap if clip.transition != "cut" else 0, min(length, outgoing))
        durations.append(length)
        total = position + length

    audio_end = max((clip.position + clip.end - clip.start for clip in audio), default=0)
    if audio_end > total + .001:
        tail = math.ceil((audio_end - total) * 30) / 30
        video_label = append_black(video_label, tail, "tail")
        total += tail
    if total > 1800:
        raise ValueError("Montage exceeds 30 minutes")
    for index, clip in enumerate(audio, len(clips)):
        validate_source(clip.path, clip.start, clip.end, "audio")
        if not finite_between(clip.position, 0, total) or clip.position + clip.end - clip.start > total + .02:
            raise ValueError("Audio extends beyond the montage")
        args.extend(["-i", str(clip.path.resolve())])
        add_audio(index, clip.start, clip.end - clip.start, clip.position, clip.volume, clip.fade_in, clip.fade_out)

    if sound_labels:
        mix = "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000," if normalize_audio else ""
        filters.append("".join(sound_labels) + f"amix=inputs={len(sound_labels)}:normalize=0,{mix}apad,atrim=duration={total:.6f},asetpts=N/SR/TB[audio]")
    else:
        filters.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={total:.6f},asetpts=N/SR/TB[audio]")
    # Refuse existing destinations and remove only the temporary file created here.
    with TemporaryDirectory(prefix="video-editor-", dir=output.resolve().parent) as directory:
        temporary = Path(directory) / "montage.mp4"
        command = args + [
            "-filter_complex", ";".join(filters), "-map", f"[{video_label}]", "-map", "[audio]",
            "-t", f"{total:.6f}", "-c:v", "libx264", "-preset", "fast", "-crf", "19",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
            "-progress", "pipe:1", "-nostats", str(temporary),
        ]
        with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as process:
            try:
                for line in process.stdout:
                    if line.startswith("out_time_us="):
                        value = line.partition("=")[2].strip()
                        if value.lstrip("-").isdigit():
                            progress(max(0, min(.99, int(value) / 1_000_000 / total)))
                if process.wait():
                    raise RuntimeError("FFmpeg could not render this montage")
            finally:
                if process.poll() is None:
                    process.kill()
        output.resolve().hardlink_to(temporary)
    progress(1)
