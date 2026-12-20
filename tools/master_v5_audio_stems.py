#!/usr/bin/env python3
"""Ironreef v5.0 — Bar-Aligned Equal-Power Seamless Music Stem Masterer.

Accepts 4 downloaded Google Flow audio files (explore, tension, combat, boss),
trims/crossfades each cleanly into a click-free 116 BPM bar-aligned loop
(8 bars = 16.5517s or 16 bars = 33.1034s, 2.0s equal-power sin/cos crossfade),
and masters via ffmpeg to 48 kHz stereo Ogg Vorbis (-24 LKFS / -2.0 dBTP).
Never writes .mp3 loops.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "audio"
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"

BPM = 116.0
SEC_PER_BAR = 4.0 * 60.0 / BPM  # 2.0689655s
SR = 48000
XFADE_SEC = 2.0

STEM_OUTPUTS = {
    "explore": "music_01_explore.ogg",
    "tension": "music_02_tension.ogg",
    "combat": "music_03_combat.ogg",
    "boss": "music_04_boss.ogg",
}


def decode_to_48k_stereo(src: Path, dst_wav: Path) -> None:
    cmd = [
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src),
        "-ar", str(SR), "-ac", "2", "-c:a", "pcm_f32le",
        str(dst_wav),
    ]
    subprocess.run(cmd, check=True, timeout=120)


def make_bar_aligned_loop(src_wav: Path, dst_wav: Path) -> dict:
    data, sr = sf.read(str(src_wav), dtype="float32", always_2d=True)
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    dur_in = len(data) / float(sr)

    xfade_n = int(round(XFADE_SEC * sr))
    bars_16 = int(round(16 * SEC_PER_BAR * sr))
    bars_8 = int(round(8 * SEC_PER_BAR * sr))
    bars_4 = int(round(4 * SEC_PER_BAR * sr))

    # Choose longest bar-aligned loop leaving headroom for the 2.0s equal-power tail crossfade
    if len(data) >= bars_16 + xfade_n:
        loop_n, bars = bars_16, 16
    elif len(data) >= bars_8 + xfade_n:
        loop_n, bars = bars_8, 8
    elif len(data) >= bars_4 + xfade_n:
        loop_n, bars = bars_4, 4
    else:
        xfade_n = min(xfade_n, max(1, len(data) // 6))
        loop_n = max(xfade_n * 2, len(data) - xfade_n)
        bars = round((loop_n / float(sr)) / SEC_PER_BAR, 2)

    # Skip quiet leading attack (up to 0.5s) only if extra slack remains
    start_off = 0
    if len(data) >= loop_n + xfade_n + int(0.5 * sr):
        mono_abs = np.max(np.abs(data[: int(0.5 * sr)]), axis=1)
        idx = np.flatnonzero(mono_abs > 0.005)
        if len(idx) > 0:
            start_off = int(idx[0])

    body = data[start_off : start_off + loop_n].copy()
    tail = data[start_off + loop_n : start_off + loop_n + xfade_n].copy()
    # Equal-power sine/cosine wrap-around crossfade into head of loop
    theta = np.linspace(0.0, math.pi * 0.5, xfade_n, dtype=np.float32)[:, None]
    body[:xfade_n] = body[:xfade_n] * np.sin(theta) + tail * np.cos(theta)

    sf.write(str(dst_wav), body, sr, subtype="PCM_24")
    return {"input_sec": round(dur_in, 3), "loop_sec": round(len(body) / float(sr), 4), "bars": bars, "xfade_sec": round(xfade_n / float(sr), 3)}


def master_stem(key: str, src_path: Path, tmp_dir: Path) -> dict:
    if not src_path.exists():
        raise FileNotFoundError(f"Missing input stem for {key}: {src_path}")
    in_wav = tmp_dir / f"{key}_48k.wav"
    loop_wav = tmp_dir / f"{key}_loop.wav"
    out_ogg = OUT_DIR / STEM_OUTPUTS[key]

    decode_to_48k_stereo(src_path, in_wav)
    loop_info = make_bar_aligned_loop(in_wav, loop_wav)

    cmd = [
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(loop_wav),
        "-ar", str(SR), "-ac", "2",
        "-af", "loudnorm=I=-24:TP=-2.0:LRA=8",
        "-c:a", "libvorbis", "-q:a", "5",
        str(out_ogg),
    ]
    subprocess.run(cmd, check=True, timeout=120)

    probe = subprocess.run(
        [FFPROBE, "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,sample_rate,channels,duration", "-of", "json", str(out_ogg)],
        check=True, capture_output=True, text=True, timeout=15,
    )
    st = json.loads(probe.stdout)["streams"][0]
    return {
        "key": key,
        "path": f"assets/audio/{STEM_OUTPUTS[key]}",
        "size_mb": round(out_ogg.stat().st_size / (1024 * 1024), 3),
        "codec": st.get("codec_name"),
        "sample_rate": int(st.get("sample_rate", 0)),
        "channels": int(st.get("channels", 0)),
        "duration_sec": round(float(st.get("duration", 0.0)), 3),
        **loop_info,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--explore", required=True)
    ap.add_argument("--tension", required=True)
    ap.add_argument("--combat", required=True)
    ap.add_argument("--boss", required=True)
    args = ap.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="ironreef_stems_"))
    results = []
    try:
        for key in ("explore", "tension", "combat", "boss"):
            results.append(master_stem(key, Path(getattr(args, key)).resolve(), tmp_dir))
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    print(json.dumps({"ok": True, "bpm": BPM, "stems": results}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
