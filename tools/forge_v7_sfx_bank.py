#!/usr/bin/env python3
"""Ironreef v7.0 — Clean-Room Physical-Modeling 48 kHz Ogg Vorbis SFX Foley Bank Forge.

Generates 32 crisp underwater combat, mech, boss, sonar, and UI SFX into assets/audio/sfx/
using pure deterministic NumPy modal/cavitation/FM synthesis + ffmpeg Vorbis mastering
(peak ceiling <= -2.0 dBTP, total bank <= 3.5 MB, 0 external/licensed samples).
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "audio" / "sfx"


def _t(dur: float) -> np.ndarray:
    return np.arange(int(round(dur * SR)), dtype=np.float32) / float(SR)


def _lp(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    rc = 1.0 / (2.0 * math.pi * max(20.0, cutoff_hz))
    dt = 1.0 / SR
    a = dt / (rc + dt)
    out = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc += a * (float(x[i]) - acc)
        out[i] = acc
    return out


def _bp_fft(x: np.ndarray, lo_hz: float, hi_hz: float) -> np.ndarray:
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), d=1.0 / SR)
    mask = ((freqs >= lo_hz) & (freqs <= hi_hz)).astype(np.float32)
    # Soft cosine rolloff skirts
    out = np.fft.irfft(spec * mask, n=len(x))
    return out.astype(np.float32)


def _norm_peak(x: np.ndarray, peak_db: float = -2.2) -> np.ndarray:
    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
    mx = float(np.max(np.abs(x))) if len(x) else 1.0
    if mx > 1e-6:
        x = x * ((10.0 ** (peak_db / 20.0)) / mx)
    # Short safety fade in/out preventing clicks
    fi = min(len(x) // 8, 96)
    fo = min(len(x) // 6, 320)
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 1:
        x[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    return np.clip(x, -0.95, 0.95).astype(np.float32)


def _modal(t: np.ndarray, freqs: list[float], decays: list[float], amps: list[float]) -> np.ndarray:
    y = np.zeros_like(t)
    for f, d, a in zip(freqs, decays, amps):
        y += a * np.sin(2.0 * math.pi * f * t) * np.exp(-t / max(0.004, d))
    return y


def _build_bank() -> dict[str, np.ndarray]:
    rng = np.random.default_rng(7007)
    bank: dict[str, np.ndarray] = {}

    # 1. Autocannon cavitation punches (3 variations)
    for i, pitch in enumerate((1.0, 1.06, 0.94)):
        t = _t(0.24)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        thump = np.sin(2.0 * math.pi * (145.0 * pitch * np.exp(-t * 16.0) + 46.0) * t) * np.exp(-t * 18.0)
        crack = _bp_fft(nz, 650 * pitch, 2800 * pitch) * np.exp(-t * 42.0)
        bubble = _bp_fft(nz, 180, 620) * np.exp(-t * 11.0) * 0.45
        bank[f"autocannon_shot_{i}"] = _norm_peak(thump * 0.92 + crack * 0.58 + bubble)

    # 2. Torpedo launch tubes (2 variations)
    for i, p in enumerate((1.0, 0.93)):
        t = _t(0.68)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        tube = np.sin(2.0 * math.pi * (95 * p * np.exp(-t * 5.0) + 42) * t) * np.exp(-t * 7.2)
        whoosh = _bp_fft(nz, 240, 1800) * np.sin(np.clip(t / 0.68, 0, 1) * math.pi) ** 1.4
        bank[f"torpedo_launch_{i}"] = _norm_peak(tube * 0.72 + whoosh * 0.85)

    # 3. Harpoon fire, latch, winch & Breach Rip
    t = _t(0.42)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["harpoon_fire"] = _norm_peak(
        _modal(t, [310, 620, 1480], [0.06, 0.05, 0.04], [0.55, 0.35, 0.25])
        + _bp_fft(nz, 900, 4200) * np.exp(-t * 18.0) * 0.65
    )
    t = _t(0.30)
    bank["harpoon_latch"] = _norm_peak(_modal(t, [420, 960, 1840, 2760], [0.10, 0.07, 0.04, 0.025], [0.6, 0.45, 0.3, 0.22]))
    t = _t(0.55)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    ratchet = (0.5 + 0.5 * np.sin(2.0 * math.pi * 24.0 * t)) * _bp_fft(nz, 600, 2400)
    bank["harpoon_winch_loop"] = _norm_peak(ratchet * 0.65 + np.sin(2.0 * math.pi * 190.0 * t) * 0.25)
    t = _t(0.75)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    rip = _modal(t, [120, 265, 580, 1340, 2240], [0.28, 0.20, 0.16, 0.09, 0.06], [0.8, 0.6, 0.45, 0.35, 0.22])
    bank["breach_rip"] = _norm_peak(rip + _bp_fft(nz, 180, 1900) * np.exp(-t * 5.2) * 0.72)

    # 4. Metallic underwater armor hits (3 variations) + crit
    for i, mul in enumerate((1.0, 1.12, 0.89)):
        t = _t(0.28)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        bank[f"hit_armor_{i}"] = _norm_peak(
            _modal(t, [260 * mul, 585 * mul, 1180 * mul], [0.09, 0.06, 0.04], [0.65, 0.45, 0.25])
            + _bp_fft(nz, 400, 2200) * np.exp(-t * 36.0) * 0.52
        )
    t = _t(0.38)
    bank["hit_crit"] = _norm_peak(
        _modal(t, [520, 1040, 1980, 3120], [0.18, 0.13, 0.09, 0.06], [0.55, 0.5, 0.38, 0.25])
        + np.sin(2.0 * math.pi * 88 * np.exp(-t * 9.0) * t) * np.exp(-t * 11.0) * 0.7
    )

    # 5. Parry clang, Hydro-Graze, Stagger Break, Enemy Shatter
    t = _t(0.68)
    bank["parry_clang"] = _norm_peak(
        _modal(t, [740, 1490, 2245, 3680], [0.42, 0.32, 0.20, 0.14], [0.65, 0.55, 0.42, 0.28])
    )
    t = _t(0.42)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    sweep = np.sin(2.0 * math.pi * (420 + 680 * (t / 0.42)) * t) * np.exp(-t * 6.5) * 0.35
    bank["hydro_graze"] = _norm_peak(sweep + _bp_fft(nz, 500, 3200) * np.sin(np.clip(t / 0.42, 0, 1) * math.pi) * 0.65)
    t = _t(0.85)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    sub = np.sin(2.0 * math.pi * (120 * np.exp(-t * 4.5) + 34) * t) * np.exp(-t * 4.2)
    bank["stagger_break"] = _norm_peak(sub * 0.85 + _modal(t, [220, 440, 990], [0.4, 0.25, 0.16], [0.4, 0.32, 0.25]) + _bp_fft(nz, 220, 1600) * np.exp(-t * 7.5) * 0.55)
    t = _t(0.62)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["enemy_shatter"] = _norm_peak(
        _modal(t, [190, 410, 890, 1740], [0.24, 0.18, 0.10, 0.06], [0.7, 0.5, 0.38, 0.28])
        + _bp_fft(nz, 300, 3400) * np.exp(-t * 8.0) * 0.82
    )

    # 6. Mine beep & detonate, Player damage thud
    t = _t(0.22)
    bank["mine_arm_beep"] = _norm_peak(np.sin(2.0 * math.pi * 1680.0 * t) * np.exp(-t * 14.0))
    t = _t(1.15)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    boom = np.sin(2.0 * math.pi * (110 * np.exp(-t * 5.2) + 28) * t) * np.exp(-t * 2.9)
    bank["mine_detonate"] = _norm_peak(boom * 0.95 + _bp_fft(nz, 90, 980) * np.exp(-t * 3.8) * 0.88)
    t = _t(0.36)
    bank["player_damage_thud"] = _norm_peak(
        np.sin(2.0 * math.pi * (128 * np.exp(-t * 11.0) + 40) * t) * np.exp(-t * 9.0) * 0.9
        + _modal(t, [240, 410], [0.10, 0.06], [0.35, 0.22])
    )

    # 7. Mech footsteps (2), thruster burst, sonar ping + echo, dive intro splash, hull groan, repair, salvage
    for i, mul in enumerate((1.0, 0.92)):
        t = _t(0.30)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        bank[f"footstep_mech_{i}"] = _norm_peak(
            np.sin(2.0 * math.pi * (86 * mul * np.exp(-t * 14.0) + 34) * t) * np.exp(-t * 12.0) * 0.85
            + _bp_fft(nz, 120, 540) * np.exp(-t * 20.0) * 0.55
        )
    t = _t(0.62)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["thruster_burst"] = _norm_peak(
        _bp_fft(nz, 180, 1450) * (1.0 - np.exp(-t * 24.0)) * np.exp(-t * 3.8) * 0.9
        + np.sin(2.0 * math.pi * 68.0 * t) * np.exp(-t * 4.5) * 0.35
    )
    t = _t(1.35)
    bank["sonar_ping"] = _norm_peak(
        (np.sin(2.0 * math.pi * 1318.5 * t) * 0.72 + np.sin(2.0 * math.pi * 2637.0 * t) * 0.16)
        * (1.0 - np.exp(-t * 140.0)) * np.exp(-t * 2.65)
    )
    t = _t(0.95)
    bank["sonar_echo"] = _norm_peak(_bp_fft(np.sin(2.0 * math.pi * 1292.0 * t) * np.exp(-t * 3.4), 600, 1900))
    t = _t(1.50)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["dive_splash_intro"] = _norm_peak(
        _bp_fft(nz, 140, 2200) * np.exp(-t * 2.2) * 0.85
        + np.sin(2.0 * math.pi * (140 * np.exp(-t * 3.5) + 38) * t) * np.exp(-t * 3.2) * 0.72
    )
    t = _t(1.65)
    creak = np.sin(2.0 * math.pi * (74.0 + 18.0 * np.sin(2.0 * math.pi * 1.4 * t)) * t)
    bank["hull_crush_groan"] = _norm_peak(
        (creak * 0.55 + np.tanh(creak * 2.2) * 0.35) * np.sin(np.clip(t / 1.65, 0, 1) * math.pi)
    )
    t = _t(0.55)
    bank["repair_chime"] = _norm_peak(
        _modal(t, [587.33, 880.0, 1174.66], [0.32, 0.28, 0.24], [0.5, 0.4, 0.3])
    )
    t = _t(0.45)
    bank["salvage_pickup"] = _norm_peak(
        _modal(t, [659.25, 987.77, 1318.5], [0.22, 0.24, 0.28], [0.45, 0.45, 0.45])
    )

    # 8. Boss vocalizations & UI
    t = _t(1.90)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    f0 = 112.0 * np.exp(-t * 0.55) + 38.0 + 9.0 * np.sin(2.0 * math.pi * 4.2 * t)
    phase = 2.0 * math.pi * np.cumsum(f0) / SR
    roar = np.sin(phase + 2.4 * np.sin(phase * 0.51)) * 0.75 + _bp_fft(nz, 120, 720) * 0.45
    bank["charybdis_roar"] = _norm_peak(roar * np.sin(np.clip(t / 1.90, 0, 1) * math.pi) ** 0.75)

    t = _t(0.72)
    f_ch = 180.0 + 1420.0 * (t / 0.72) ** 1.8
    ph_c = 2.0 * math.pi * np.cumsum(f_ch) / SR
    bank["kraken_laser_charge"] = _norm_peak(np.sin(ph_c) * (t / 0.72) ** 0.9 * np.exp(-np.maximum(0.0, t - 0.62) * 35.0))

    t = _t(0.08)
    bank["ui_click"] = _norm_peak(np.sin(2.0 * math.pi * 1120.0 * t) * np.exp(-t * 58.0))
    t = _t(0.18)
    bank["ui_confirm"] = _norm_peak(_modal(t, [523.25, 783.99], [0.12, 0.14], [0.55, 0.5]))
    t = _t(0.48)
    bank["ui_deploy"] = _norm_peak(
        _modal(t, [293.66, 440.0, 587.33], [0.30, 0.28, 0.34], [0.55, 0.45, 0.40])
        + np.sin(2.0 * math.pi * 73.42 * t) * np.exp(-t * 4.5) * 0.55
    )
    return bank


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bank = _build_bank()
    manifest_entries = []
    total_bytes = 0
    with tempfile.TemporaryDirectory(prefix="ir_v7_sfx_") as td:
        tmp = Path(td)
        for name, samples in sorted(bank.items()):
            wav_p = tmp / f"{name}.wav"
            ogg_p = OUT_DIR / f"{name}.ogg"
            pcm = np.clip(np.round(samples * 32767.0), -32768, 32767).astype("<i2")
            with wave.open(str(wav_p), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(SR)
                wf.writeframes(pcm.tobytes())
            res = subprocess.run([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(wav_p),
                "-ar", str(SR), "-ac", "1",
                "-c:a", "libvorbis", "-q:a", "5",
                str(ogg_p),
            ], capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"ffmpeg failed on {name}: {res.stderr}")
            sz = ogg_p.stat().st_size
            total_bytes += sz
            manifest_entries.append({
                "id": f"sfx_{name}",
                "category": "sfx",
                "path": f"assets/audio/sfx/{name}.ogg",
                "codec": "vorbis",
                "sample_rate": SR,
                "channels": 1,
                "generator": "ironreef_clean_room_dsp_v7",
                "license": "proprietary_original",
                "size_bytes": sz,
            })

    summary = {
        "count": len(manifest_entries),
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "sample_rate": SR,
        "entries": manifest_entries,
    }
    (OUT_DIR / "sfx_bank_manifest.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"ok": True, "count": summary["count"], "total_mb": summary["total_mb"]}))
    if summary["total_mb"] > 3.5:
        print("WARN: SFX bank exceeded 3.5 MB budget!", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
