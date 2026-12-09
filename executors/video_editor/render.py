"""Render a story montage from local media files resolved by the caller."""

import json
import math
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


def render(
    clips: list[VideoClip],
    audio: list[AudioClip],
    output: Path,
    height: int = 1280,
    progress: Callable[[float], None] = lambda _: None,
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
        chain.append(f"adelay={round(position * 1000)}:all=1")
        filters.append(f"[{index}:a:0]" + ",".join(chain) + f"[{label}]")
        sound_labels.append(f"[{label}]")

    total = 0.0
    video_label = "v0"
    for index, clip in enumerate(clips):
        info = validate_source(clip.path, clip.start, clip.end, "video")
        length = math.ceil((clip.end - clip.start) * 30 - 1e-6) / 30
        overlap = round(clip.overlap * 30) / 30 if math.isfinite(clip.overlap) else -1
        valid_transition = (
            (clip.transition == "cut" and overlap == 0)
            or (index > 0 and clip.transition in transition_types
                and finite_between(overlap, 1 / 30, min(durations[-1], length) - 1 / 30))
        )
        if not valid_transition or clip.fit not in ("contain", "cover") or not finite_between(clip.volume, 0, 4):
            raise ValueError("Invalid framing, transition or volume")
        position = total - overlap
        args.extend(["-i", str(clip.path.resolve())])
        if clip.fit == "cover":
            framing = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"
        else:
            framing = f"scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2"
        filters.append(
            f"[{index}:v:0]trim=start={clip.start:.6f}:end={clip.end:.6f},setpts=PTS-STARTPTS,"
            f"fps=30,{framing},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.1,"
            f"trim=duration={length:.6f},settb=1/30[v{index}]"
        )
        if index:
            previous = video_label
            video_label = f"merge{index}"
            if overlap:
                transition = transition_types[clip.transition]
                filters.append(
                    f"[{previous}][v{index}]xfade=transition={transition}:duration={overlap:.6f}:"
                    f"offset={position:.6f},settb=1/30[{video_label}]"
                )
            else:
                filters.append(f"[{previous}][v{index}]concat=n=2:v=1:a=0,settb=1/30[{video_label}]")
        if clip.volume and any(stream["codec_type"] == "audio" for stream in info["streams"]):
            outgoing = 0
            if index + 1 < len(clips) and math.isfinite(clips[index + 1].overlap):
                outgoing = max(0, round(clips[index + 1].overlap * 30) / 30)
            add_audio(index, clip.start, length, position, clip.volume, overlap, outgoing)
        durations.append(length)
        total = position + length

    if total > 1800:
        raise ValueError("Montage exceeds 30 minutes")
    for index, clip in enumerate(audio, len(clips)):
        validate_source(clip.path, clip.start, clip.end, "audio")
        if not finite_between(clip.position, 0, total) or clip.position + clip.end - clip.start > total + .02:
            raise ValueError("Audio extends beyond the montage")
        args.extend(["-i", str(clip.path.resolve())])
        add_audio(index, clip.start, clip.end - clip.start, clip.position, clip.volume, clip.fade_in, clip.fade_out)

    if sound_labels:
        filters.append("".join(sound_labels) + f"amix=inputs={len(sound_labels)}:normalize=0,apad[audio]")
    else:
        filters.append("anullsrc=r=48000:cl=stereo[audio]")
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
