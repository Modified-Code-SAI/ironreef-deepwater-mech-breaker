#!/usr/bin/env python3
"""Ironreef v16.0 "Abyssal Explorer" — Clean-Room Audio & Kokoro-82M VO Forge.

1) Eliminates shoreline footstep "tinging" and weapon-hit "tingy/pongy" artifacts by
   replacing brick-wall FFT masks and ringing bell partials with zero-padded smooth
   cosine-skirt filters, soft-saturated sub-thumps, and turbulent cavitation tails.
2) Re-forges assets/audio/sfx_v8/ footsteps (6 sand, 3 rock, 3 steel), impact layers
   (hit_heavy_0..2, hit_crit_heavy, hit_organic_0..2), and v16 explorer foley
   (mining_beam_pulse, ore_shatter_0..1, dive_bell_ascent, heal_repair_chime).
3) Re-forges assets/audio/sfx/ hit_armor_{0,1,2}.ogg, hit_crit.ogg, footstep_mech_{0,1}.ogg
   and refreshes sfx_bank_manifest.json (34 entries, 48 kHz, <= 3.5 MB).
4) Synthesizes 10 Kokoro-82M narration clips in assets/audio/vo_v16/ on CPU ONLY
   (CUDA_VISIBLE_DEVICES="" so GPU remains 100% free for AntiMeshy), 48 kHz mono OGG
   mastered to -16 LUFS / -2.0 dBTP.
"""
from __future__ import annotations

import os

# Force CPU execution BEFORE importing torch/kokoro so GPU stays free for AntiMeshy.
os.environ["CUDA_VISIBLE_DEVICES"] = ""

import json
import math
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
ROOT = Path(__file__).resolve().parent.parent
SFX_V8_DIR = ROOT / "assets" / "audio" / "sfx_v8"
SFX_V7_DIR = ROOT / "assets" / "audio" / "sfx"
VO_V16_DIR = ROOT / "assets" / "audio" / "vo_v16"
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"


def _t(dur: float) -> np.ndarray:
    return np.arange(int(round(dur * SR)), dtype=np.float32) / float(SR)


def _next_pow2(n: int) -> int:
    return 1 << max(1, (n - 1).bit_length())


def _smooth_bp(
    x: np.ndarray,
    lo_hz: float,
    hi_hz: float,
    skirt_lo: float = 0.40,
    skirt_hi: float = 0.45,
) -> np.ndarray:
    """Zero-padded raised-cosine bandpass filter (zero brick-wall ringing)."""
    n = len(x)
    if n == 0:
        return x.astype(np.float32)
    nfft = _next_pow2(n * 2)
    spec = np.fft.rfft(x.astype(np.float64), n=nfft)
    freqs = np.fft.rfftfreq(nfft, d=1.0 / SR)

    mask = np.ones_like(freqs, dtype=np.float64)
    if lo_hz > 1.0:
        lo_start = max(1.0, lo_hz * (1.0 - skirt_lo))
        lo_end = max(lo_start + 1.0, lo_hz * (1.0 + skirt_lo * 0.35))
        u = np.clip((freqs - lo_start) / (lo_end - lo_start), 0.0, 1.0)
        mask *= 0.5 * (1.0 - np.cos(math.pi * u))
    if hi_hz < SR * 0.49:
        hi_start = max(10.0, hi_hz * (1.0 - skirt_hi * 0.25))
        hi_end = min(SR * 0.499, max(hi_start + 1.0, hi_hz * (1.0 + skirt_hi)))
        u = np.clip((freqs - hi_start) / (hi_end - hi_start), 0.0, 1.0)
        mask *= 0.5 * (1.0 + np.cos(math.pi * u))

    out = np.fft.irfft(spec * mask, n=nfft)[:n]
    return out.astype(np.float32)


def _smooth_lp(x: np.ndarray, hi_hz: float, skirt: float = 0.45) -> np.ndarray:
    return _smooth_bp(x, 0.0, hi_hz, skirt_lo=0.0, skirt_hi=skirt)


def _colored_noise(rng: np.random.Generator, n: int, exponent: float = 0.55) -> np.ndarray:
    """Smooth 1/f^exponent colored noise with unit RMS."""
    nfft = _next_pow2(n * 2)
    white = rng.standard_normal(nfft)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(nfft, d=1.0 / SR)
    safe_f = np.maximum(freqs, 12.0)
    shape = np.where(freqs > 12.0, (safe_f / 240.0) ** (-exponent), (12.0 / 240.0) ** (-exponent))
    shape[0] = 0.0
    y = np.fft.irfft(spec * shape, n=nfft)[:n].astype(np.float32)
    rms = float(np.sqrt(np.mean(y * y))) if n > 0 else 1.0
    return (y / max(1e-6, rms)).astype(np.float32)


def _sub_punch(
    t: np.ndarray,
    f_start: float,
    f_end: float,
    pitch_rate: float,
    decay_sec: float,
    sat: float = 1.65,
    attack_sec: float = 0.0025,
) -> np.ndarray:
    """Soft-saturated pitch-dropped hydro-pressure thump (zero ringing tail)."""
    f_inst = f_end + (f_start - f_end) * np.exp(-t * pitch_rate)
    phase = 2.0 * math.pi * np.cumsum(f_inst) / float(SR)
    atk = np.clip(t / max(1e-4, attack_sec), 0.0, 1.0)
    env = atk * np.exp(-t / max(0.005, decay_sec))
    raw = np.sin(phase) * env
    if sat > 0.01:
        raw = np.tanh(raw * sat) / math.tanh(sat)
    return raw.astype(np.float32)


def _soft_sat(x: np.ndarray, drive: float = 1.4) -> np.ndarray:
    return (np.tanh(x * drive) / math.tanh(drive)).astype(np.float32)


def _norm_peak(x: np.ndarray, peak_db: float = -2.3) -> np.ndarray:
    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)
    fi = min(len(x) // 10, 72)
    fo = min(len(x) // 6, 360)
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 1:
        x[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    mx = float(np.max(np.abs(x))) if len(x) else 1.0
    if mx > 1e-6:
        x = x * ((10.0 ** (peak_db / 20.0)) / mx)
    return np.clip(x, -0.79, 0.79).astype(np.float32)


def _encode_ogg(pcm: np.ndarray, out_path: Path, q: str = "5", af: str | None = None) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_wav = out_path.with_suffix(".tmp.wav")
    clipped = np.clip(pcm, -0.99, 0.99)
    with wave.open(str(tmp_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((clipped * 32767.0).astype("<i2").tobytes())
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_wav), "-ar", str(SR), "-ac", "1"]
    if af:
        cmd += ["-af", af]
    cmd += ["-c:a", "libvorbis", "-q:a", q, str(out_path)]
    try:
        subprocess.run(cmd, check=True, timeout=90)
    finally:
        tmp_wav.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# Footstep Synthesis (ZERO ringing pure-sine bell partials, smooth skirts)
# ---------------------------------------------------------------------------

def _synth_footstep_sand(rng: np.random.Generator, variant_idx: int) -> np.ndarray:
    t = _t(0.28)
    pitch_jit = [1.00, 0.93, 1.06, 0.96, 1.04, 0.90][variant_idx % 6]
    # 1. Deep damped hydro-pressure mass thump (42-95 Hz, fast 55 ms decay)
    thump = _sub_punch(t, 88.0 * pitch_jit, 42.0, pitch_rate=24.0, decay_sec=0.052, sat=1.8)
    # 2. Granular wet sand/silt crunch & squish (180-1150 Hz + gentle 1200-2200 Hz micro-grains)
    silt_nz = _colored_noise(rng, len(t), exponent=0.72)
    grit_nz = _colored_noise(rng, len(t), exponent=0.35)
    squish_shift = 0.008 + 0.004 * (variant_idx % 3)
    silt_env = np.clip((t - 0.002) / 0.008, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.002) / 0.068)
    grit_env = np.clip((t - squish_shift) / 0.005, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - squish_shift) / 0.048)
    # Micro-grain amplitude modulation (purely stochastic envelope, no tonal sine)
    grain_mod = 0.55 + 0.45 * np.clip(_smooth_bp(_colored_noise(rng, len(t), 0.1), 35.0, 160.0), -1.0, 1.0)
    silt = _smooth_bp(silt_nz, 180.0, 1150.0) * silt_env * grain_mod
    gravel = _smooth_bp(grit_nz, 1200.0, 2200.0) * grit_env * grain_mod
    # 3. Subtle damped hydraulic knee-settle puff (filtered noise 110-380 Hz, zero sine ringing)
    puff_nz = _colored_noise(rng, len(t), exponent=0.80)
    puff_env = np.clip(t / 0.014, 0.0, 1.0) * np.exp(-t / 0.075)
    puff = _smooth_bp(puff_nz, 110.0, 380.0) * puff_env
    return _norm_peak(thump * 0.88 + silt * 0.44 + gravel * 0.20 + puff * 0.26, -2.5)


def _synth_footstep_rock(rng: np.random.Generator, variant_idx: int) -> np.ndarray:
    t = _t(0.26)
    pitch_jit = [1.00, 0.94, 1.07][variant_idx % 3]
    # Heavier basalt impact thud + crisp grit crunch
    thump = _sub_punch(t, 108.0 * pitch_jit, 38.0, pitch_rate=28.0, decay_sec=0.048, sat=2.0)
    mid_knock = _smooth_bp(_colored_noise(rng, len(t), 0.65), 140.0, 480.0) * np.exp(-t / 0.032)
    grit = _smooth_bp(_colored_noise(rng, len(t), 0.30), 420.0, 2350.0) * np.exp(-t / 0.042)
    puff = _smooth_bp(_colored_noise(rng, len(t), 0.78), 110.0, 350.0) * np.clip(t / 0.01, 0.0, 1.0) * np.exp(-t / 0.068)
    return _norm_peak(thump * 0.92 + mid_knock * 0.55 + grit * 0.36 + puff * 0.22, -2.4)


def _synth_footstep_steel(rng: np.random.Generator, variant_idx: int) -> np.ndarray:
    t = _t(0.28)
    pitch_jit = [1.00, 0.95, 1.05][variant_idx % 3]
    # Muffled submerged hull-plate thud: low damped resonance 115-260 Hz with thick water damping (never a tinny bell!)
    thump = _sub_punch(t, 96.0 * pitch_jit, 40.0, pitch_rate=26.0, decay_sec=0.055, sat=1.9)
    hull_body = _smooth_bp(_colored_noise(rng, len(t), 0.75), 115.0, 260.0) * np.exp(-t / 0.045)
    plate_snap = _smooth_bp(_colored_noise(rng, len(t), 0.45), 260.0, 820.0) * np.exp(-t / 0.022)
    water_damp = _smooth_bp(_colored_noise(rng, len(t), 0.85), 95.0, 340.0) * np.clip(t / 0.012, 0.0, 1.0) * np.exp(-t / 0.072)
    mix = _smooth_lp(thump * 0.90 + hull_body * 0.72 + plate_snap * 0.34 + water_damp * 0.24, 1350.0)
    return _norm_peak(mix, -2.4)


# ---------------------------------------------------------------------------
# Weapon Impact Synthesis (ZERO ringing bell partials / Pong sweeps)
# ---------------------------------------------------------------------------

def _synth_impact_armor(rng: np.random.Generator, variant_idx: int, heavy: bool = False) -> np.ndarray:
    t = _t(0.28 if not heavy else 0.34)
    p = [1.00, 0.92, 1.08][variant_idx % 3]
    # Layer 1 Transient (0-28 ms): punchy broadband impact crack + damped hydro-snap
    nz1 = _colored_noise(rng, len(t), exponent=0.28)
    crack_env = np.clip(t / 0.0015, 0.0, 1.0) * np.exp(-t / 0.014)
    crack = _smooth_bp(nz1, 520.0 * p, 3100.0) * crack_env
    # Layer 2 Body (15-140 ms): visceral chest-thumping sub-punch (55-185 Hz pitch-dropped + soft overdrive warmth)
    body = _sub_punch(
        t,
        (165.0 if heavy else 148.0) * p,
        52.0 if heavy else 58.0,
        pitch_rate=22.0 if heavy else 26.0,
        decay_sec=0.078 if heavy else 0.062,
        sat=2.1 if heavy else 1.85,
        attack_sec=0.002,
    )
    low_hull = _smooth_bp(_colored_noise(rng, len(t), 0.75), 95.0, 340.0) * np.exp(-t / 0.055)
    # Layer 3 Tail (80-260 ms): turbulent underwater cavitation bubble collapse & muffled hull thud
    nz3 = _colored_noise(rng, len(t), exponent=0.68)
    tail_env = np.clip((t - 0.018) / 0.028, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.018) / (0.11 if heavy else 0.085))
    bub_mod = 0.60 + 0.40 * np.clip(_smooth_bp(_colored_noise(rng, len(t), 0.2), 28.0, 140.0), -1.0, 1.0)
    tail = _smooth_bp(nz3, 140.0, 920.0) * tail_env * bub_mod
    mix = _soft_sat(crack * 0.58 + body * 0.96 + low_hull * 0.44 + tail * 0.42, 1.35)
    return _norm_peak(mix, -2.2)


def _synth_impact_crit(rng: np.random.Generator, heavy: bool = False) -> np.ndarray:
    t = _t(0.36 if heavy else 0.32)
    # Layer 1 Transient: authoritative pressure-breach crack + tight damped tungsten snap
    nz1 = _colored_noise(rng, len(t), exponent=0.20)
    snap = _smooth_bp(nz1, 850.0, 3600.0) * np.clip(t / 0.0012, 0.0, 1.0) * np.exp(-t / 0.018)
    # Tightly damped low-harmonic tungsten breach punch (no high tinny bell!)
    breach_punch = _sub_punch(t, 280.0, 92.0, pitch_rate=34.0, decay_sec=0.036, sat=2.2, attack_sec=0.0015)
    # Layer 2 Body: deep chest-thumping pressure shock
    sub_body = _sub_punch(t, 175.0 if heavy else 155.0, 46.0, pitch_rate=18.0, decay_sec=0.095, sat=2.0, attack_sec=0.002)
    # Layer 3 Tail: cavitation collapse rush
    tail_nz = _colored_noise(rng, len(t), exponent=0.62)
    tail_env = np.clip((t - 0.022) / 0.025, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.022) / 0.115)
    tail = _smooth_bp(tail_nz, 160.0, 1350.0) * tail_env
    mix = _soft_sat(snap * 0.65 + breach_punch * 0.58 + sub_body * 0.98 + tail * 0.45, 1.45)
    return _norm_peak(mix, -2.1)


def _synth_impact_organic(rng: np.random.Generator, variant_idx: int) -> np.ndarray:
    t = _t(0.30)
    p = [1.00, 0.94, 1.06][variant_idx % 3]
    # Deep fleshy/chitinous hydro-thud + wet tissue squish + cavitation collapse
    body = _sub_punch(t, 132.0 * p, 44.0, pitch_rate=22.0, decay_sec=0.072, sat=1.75)
    squish_nz = _colored_noise(rng, len(t), exponent=0.58)
    squish = _smooth_bp(squish_nz, 220.0, 1150.0) * np.clip(t / 0.004, 0.0, 1.0) * np.exp(-t / 0.048)
    chitin_snap = _smooth_bp(_colored_noise(rng, len(t), 0.35), 700.0, 2200.0) * np.exp(-t / 0.015)
    tail = _smooth_bp(_colored_noise(rng, len(t), 0.72), 120.0, 680.0) * np.clip((t - 0.02) / 0.02, 0.0, 1.0) * np.exp(-t / 0.095)
    mix = _smooth_lp(body * 0.95 + squish * 0.52 + chitin_snap * 0.30 + tail * 0.38, 2800.0)
    return _norm_peak(mix, -2.3)


# ---------------------------------------------------------------------------
# New Explorer Foley (Mining, Ore Shatter, Dive Bell Ascent, Heal Chime)
# ---------------------------------------------------------------------------

def _synth_mining_pulse(rng: np.random.Generator) -> np.ndarray:
    t = _t(0.34)
    # Focused cutter pulse: warm sub-hum + ionized hydro-hiss + crisp mineral tick
    env = np.sin(np.clip(t / 0.34, 0.0, 1.0) * math.pi) ** 0.75
    hum = _sub_punch(t, 138.0, 88.0, pitch_rate=6.0, decay_sec=0.22, sat=1.5) * env
    hiss = _smooth_bp(_colored_noise(rng, len(t), 0.42), 550.0, 2400.0) * env
    tick = _smooth_bp(_colored_noise(rng, len(t), 0.22), 1400.0, 3400.0) * np.exp(-t / 0.022)
    return _norm_peak(hum * 0.65 + hiss * 0.52 + tick * 0.42, -2.6)


def _synth_ore_shatter(rng: np.random.Generator, variant_idx: int) -> np.ndarray:
    t = _t(0.42)
    p = 1.0 if variant_idx == 0 else 1.08
    # Crystalline crack + tasteful short crystal shimmer + wet gravel/mineral burst
    crack = _smooth_bp(_colored_noise(rng, len(t), 0.22), 1100.0, 4200.0) * np.exp(-t / 0.018)
    thump = _sub_punch(t, 135.0 * p, 48.0, pitch_rate=24.0, decay_sec=0.055, sat=1.7)
    # Short damped crystalline partials (fast 60-95 ms decay, subtle under the crack/gravel)
    shimmer = np.zeros_like(t)
    for idx, (f, d, a) in enumerate(zip([987.77 * p, 1480.0 * p, 2217.5 * p], [0.085, 0.070, 0.055], [0.22, 0.16, 0.12])):
        delay = idx * 0.014
        lt = np.maximum(0.0, t - delay)
        active = (t >= delay).astype(np.float32)
        shimmer += a * active * np.sin(2.0 * math.pi * f * lt) * np.exp(-lt / d)
    # Scattered mineral gravel burst
    gravel = np.zeros_like(t)
    for k in range(5):
        t0 = 0.025 + k * 0.036 + float(rng.uniform(0.0, 0.012))
        lt = np.maximum(0.0, t - t0)
        g_nz = _smooth_bp(_colored_noise(rng, len(t), 0.3), 750.0, 2900.0)
        gravel += (t >= t0).astype(np.float32) * g_nz * np.exp(-lt / 0.026) * (0.28 - k * 0.03)
    return _norm_peak(thump * 0.72 + crack * 0.70 + shimmer * 0.50 + gravel * 0.55, -2.3)


def _synth_dive_bell_ascent(rng: np.random.Generator) -> np.ndarray:
    t = _t(1.15)
    # 1. Pressurized hydraulic lock clunk (0..0.14s)
    lock_thump = _sub_punch(t, 115.0, 38.0, pitch_rate=20.0, decay_sec=0.075, sat=2.0)
    air_seal = _smooth_bp(_colored_noise(rng, len(t), 0.45), 620.0, 2600.0) * np.exp(-t / 0.09)
    # 2. Heavy winch chain cadence (0.12..0.85s)
    winch = np.zeros_like(t)
    for k in range(7):
        t0 = 0.11 + k * 0.105
        lt = np.maximum(0.0, t - t0)
        clack = _smooth_bp(_colored_noise(rng, len(t), 0.48), 280.0, 1250.0)
        winch += (t >= t0).astype(np.float32) * clack * np.exp(-lt / 0.028) * 0.38
    # 3. Rising ballast bubble rush & pressure swell
    rise_env = np.clip((t - 0.08) / 0.25, 0.0, 1.0) * np.exp(-np.maximum(0.0, t - 0.55) / 0.35)
    swell_f = 54.0 + 38.0 * np.clip(t / 1.15, 0.0, 1.0)
    swell = np.sin(2.0 * math.pi * np.cumsum(swell_f) / SR) * rise_env * 0.45
    bubbles = _smooth_bp(_colored_noise(rng, len(t), 0.52), 220.0, 1550.0) * rise_env * 0.55
    return _norm_peak(lock_thump * 0.85 + air_seal * 0.42 + winch + swell + bubbles, -2.3)


def _synth_heal_repair_chime(rng: np.random.Generator) -> np.ndarray:
    t = _t(0.52)
    # Warm pneumatic seal puff + reassuring low-mid harmonic repair pulse
    puff = _smooth_bp(_colored_noise(rng, len(t), 0.55), 260.0, 1200.0) * np.clip(t / 0.02, 0.0, 1.0) * np.exp(-t / 0.085)
    pulse_env = np.clip(t / 0.025, 0.0, 1.0) * np.exp(-t / 0.18)
    chord = (
        0.48 * np.sin(2.0 * math.pi * 220.0 * t)
        + 0.34 * np.sin(2.0 * math.pi * 329.63 * t)
        + 0.24 * np.sin(2.0 * math.pi * 440.0 * t)
    ) * pulse_env
    warm_chord = _smooth_lp(chord, 1150.0)
    return _norm_peak(puff * 0.45 + warm_chord * 0.85, -2.5)


# ---------------------------------------------------------------------------
# Builders for sfx_v8, sfx (v7), and vo_v16
# ---------------------------------------------------------------------------

def forge_sfx_v8_updates() -> dict:
    SFX_V8_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1601)
    updated: dict[str, np.ndarray] = {}

    for i in range(6):
        updated[f"footstep_sand_{i}"] = _synth_footstep_sand(rng, i)
    for i in range(3):
        updated[f"footstep_rock_{i}"] = _synth_footstep_rock(rng, i)
        updated[f"footstep_steel_{i}"] = _synth_footstep_steel(rng, i)
        updated[f"hit_heavy_{i}"] = _synth_impact_armor(rng, i, heavy=True)
        updated[f"hit_organic_{i}"] = _synth_impact_organic(rng, i)
    updated["hit_crit_heavy"] = _synth_impact_crit(rng, heavy=True)
    updated["mining_beam_pulse"] = _synth_mining_pulse(rng)
    updated["ore_shatter_0"] = _synth_ore_shatter(rng, 0)
    updated["ore_shatter_1"] = _synth_ore_shatter(rng, 1)
    updated["dive_bell_ascent"] = _synth_dive_bell_ascent(rng)
    updated["heal_repair_chime"] = _synth_heal_repair_chime(rng)

    for name, pcm in updated.items():
        _encode_ogg(pcm, SFX_V8_DIR / f"{name}.ogg", q="5")

    all_oggs = sorted(p for p in SFX_V8_DIR.glob("*.ogg"))
    total_bytes = sum(p.stat().st_size for p in all_oggs)
    manifest = {
        "version": "16.0.0",
        "count": len(all_oggs),
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "keys": [p.stem for p in all_oggs],
    }
    (SFX_V8_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[SFX_V8] Forged/updated {len(updated)} v16 OGGs; total bank: {manifest['count']} files ({manifest['total_mb']} MB)")
    return {"updated_keys": sorted(updated.keys()), **manifest}


def forge_sfx_v7_updates() -> dict:
    SFX_V7_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1607)
    targets: dict[str, np.ndarray] = {}

    for i in range(3):
        targets[f"hit_armor_{i}"] = _synth_impact_armor(rng, i, heavy=False)
    targets["hit_crit"] = _synth_impact_crit(rng, heavy=False)
    targets["footstep_mech_0"] = _synth_footstep_sand(rng, 0)
    targets["footstep_mech_1"] = _synth_footstep_rock(rng, 1)

    for name, pcm in targets.items():
        _encode_ogg(pcm, SFX_V7_DIR / f"{name}.ogg", q="5")

    mf_path = SFX_V7_DIR / "sfx_bank_manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    total_bytes = 0
    for entry in mf["entries"]:
        p = ROOT / entry["path"]
        sz = p.stat().st_size
        entry["size_bytes"] = sz
        if p.stem in targets:
            entry["generator"] = "ironreef_clean_room_dsp_v16"
        total_bytes += sz
    mf["count"] = len(mf["entries"])
    mf["total_mb"] = round(total_bytes / (1024 * 1024), 3)
    mf_path.write_text(json.dumps(mf, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"[SFX_V7] Re-forged {len(targets)} OGGs; manifest: {mf['count']} entries ({mf['total_mb']} MB)")
    return {"updated_keys": sorted(targets.keys()), "count": mf["count"], "total_mb": mf["total_mb"]}


VO_V16_LINES = [
    ("prologue_01", "vane", "Seventy-two hours ago, our flagship survey vessel Carrier Nine vanished beyond the Coral Shelf drop-off. Its orbital tether snapped cleanly at two hundred meters."),
    ("prologue_02", "sato", "The currents down here hide more than wreckage. Beneath the kelp ridges lie ancient volcanic caves, rare crystalline veins, and things far older than our charts."),
    ("prologue_03", "vane", "Beyond three hundred meters, sunlight dies completely. Trust your floodlights, pulse active sonar, and upgrade your bathys-frame before descending into the abyssal dark."),
    ("prologue_04", "vane", "Dry-Dock staging bay is pressurized. Scavenge, harvest rare minerals, watch the deep giants drift by, and uncover what waits at the bottom of Ironreef."),
    ("biome_coral_shelf", "vane", "Sunlit Coral Shelf. Clear waters, shallow limestone grottos, and Coral Quartz outcrops. Ideal ground to test your rig and gather starter ore."),
    ("biome_kelp_forest", "sato", "Giant Kelp Forest. Watch the canopy shadows—massive filter-whales drift through this canyon. Leave them in peace and they will pass harmlessly."),
    ("biome_sunken_wreck", "vane", "Dreadnought Graveyard. Carrier Nine's shattered hull lies ahead. Expect tighter visibility, hostile salvage drones, and rich titanium veins."),
    ("biome_basalt_canyon", "sato", "Basalt Canyon and Midnight Chasm. Sunlight fades to pitch black here. Engage shoulder floodlights and rely on active sonar through the caves."),
    ("biome_abyssal_trench", "sato", "Abyssal Trench. Extreme pressure, hydrothermal cobalt fissures, and deeply alien bioluminescent drifters. Respect the dark."),
    ("biome_hadal_void", "vane", "Hadopelagic Void. Nearly two kilometers down. Only sovereign pressure hulls survive this floor—and colossal things still move beyond your beam."),
]

VO_SPEAKER_MAP = {
    "vane": ("af_bella", 1.01, "highpass=f=135,lowpass=f=4100,loudnorm=I=-16:TP=-2.5:LRA=7,alimiter=limit=0.76:attack=2:release=40:level=false"),
    "sato": ("af_sarah", 1.00, "highpass=f=135,lowpass=f=4100,loudnorm=I=-16:TP=-2.5:LRA=7,alimiter=limit=0.76:attack=2:release=40:level=false"),
}


def forge_vo_v16() -> dict:
    VO_V16_DIR.mkdir(parents=True, exist_ok=True)
    import soundfile as sf
    from kokoro import KPipeline

    # Force CPU device explicitly
    pipe = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M", device="cpu")
    tmp = Path(tempfile.mkdtemp(prefix="ironreef_v16_explorer_vo_"))
    total_bytes = 0
    clips = []
    try:
        for key, spk, text in VO_V16_LINES:
            voice, speed, af = VO_SPEAKER_MAP[spk]
            chunks = []
            for _, _, audio in pipe(text, voice=voice, speed=speed):
                if audio is not None and len(audio) > 0:
                    chunks.append(np.asarray(audio, dtype=np.float32))
            if not chunks:
                raise RuntimeError(f"Kokoro returned empty audio for {key}")
            pcm = np.concatenate(chunks, axis=0)
            fade = min(len(pcm) // 4, int(24000 * 0.015))
            if fade > 0:
                pcm[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
                pcm[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
            raw_wav = tmp / f"{key}.wav"
            out_ogg = VO_V16_DIR / f"{key}.ogg"
            sf.write(str(raw_wav), pcm, 24000, subtype="PCM_16")
            subprocess.run(
                [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav),
                 "-ar", "48000", "-ac", "1", "-af", af, "-c:a", "libvorbis", "-q:a", "4", str(out_ogg)],
                check=True, timeout=60,
            )
            sz = out_ogg.stat().st_size
            total_bytes += sz
            clips.append({"key": key, "speaker": spk, "size_bytes": sz})
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    mb = round(total_bytes / (1024 * 1024), 3)
    print(f"[VO_V16] Synthesized {len(clips)}/{len(VO_V16_LINES)} CPU Kokoro clips ({mb} MB)")
    return {"ok": len(clips) == len(VO_V16_LINES), "count": len(clips), "total_mb": mb, "clips": clips}


def verify_all_oggs() -> dict:
    """Decode-verify every modified/new OGG with ffprobe and peak-level check via ffmpeg astats."""
    targets = (
        list(SFX_V8_DIR.glob("*.ogg"))
        + [SFX_V7_DIR / f"{k}.ogg" for k in ("hit_armor_0", "hit_armor_1", "hit_armor_2", "hit_crit", "footstep_mech_0", "footstep_mech_1")]
        + list(VO_V16_DIR.glob("*.ogg"))
    )
    max_peak_db = -120.0
    worst_file = ""
    failures = []
    for p in sorted(targets):
        pr = subprocess.run(
            [FFPROBE, "-v", "error", "-select_streams", "a:0",
             "-show_entries", "stream=sample_rate,channels,codec_name:format=duration",
             "-of", "json", str(p)],
            capture_output=True, text=True, timeout=15,
        )
        if pr.returncode != 0:
            failures.append(f"ffprobe failed on {p.name}: {pr.stderr.strip()}")
            continue
        info = json.loads(pr.stdout)
        st = (info.get("streams") or [{}])[0]
        dur = float((info.get("format") or {}).get("duration") or 0.0)
        if int(st.get("sample_rate") or 0) != 48000 or int(st.get("channels") or 0) != 1 or dur <= 0.01:
            failures.append(f"bad stream on {p.name}: {st} dur={dur}")
            continue
        ar = subprocess.run(
            [FFMPEG, "-hide_banner", "-nostats", "-i", str(p),
             "-af", "astats=metadata=1:reset=0", "-f", "null", "-"],
            capture_output=True, text=True, timeout=20,
        )
        peak_db = -99.0
        for line in ar.stderr.splitlines():
            if "Peak level dB:" in line:
                try:
                    peak_db = float(line.split("Peak level dB:")[-1].strip())
                except ValueError:
                    pass
        if peak_db > max_peak_db:
            max_peak_db = peak_db
            worst_file = str(p.relative_to(ROOT))
        if peak_db > -1.5:
            failures.append(f"peak ceiling exceeded on {p.name}: {peak_db:.2f} dB > -1.5 dB")
    return {
        "verified_count": len(targets),
        "max_peak_db": round(max_peak_db, 2),
        "peak_file": worst_file,
        "failures": failures,
    }


def main() -> int:
    s8 = forge_sfx_v8_updates()
    s7 = forge_sfx_v7_updates()
    vo = forge_vo_v16()
    ver = verify_all_oggs()
    print(json.dumps({"sfx_v8": s8, "sfx_v7": s7, "vo_v16": vo, "verify": ver}, indent=2))
    if ver["failures"] or not vo["ok"] or s7["total_mb"] > 3.5:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
