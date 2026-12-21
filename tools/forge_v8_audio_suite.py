#!/usr/bin/env python3
"""Ironreef v8.0 "Abyssal Odyssey" — Clean-Room Audio Forge:
1) 4-Layer Underwater Weapon/Movement/World SFX Bank (assets/audio/sfx_v8/, 48kHz OGG, <= -2.0 dBTP)
2) 5th Seamless Exploration Music Stem (assets/audio/music_05_odyssey_explore.ogg, 116 BPM, -24 LKFS)
3) 3-Character Full-Sentence Campaign & POI VO (assets/audio/vo_v8/, local Apache-2.0 Kokoro-82M)
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "assets" / "audio" / "sfx_v8"
VO_DIR = ROOT / "assets" / "audio" / "vo_v8"
MUSIC_OUT = ROOT / "assets" / "audio" / "music_05_odyssey_explore.ogg"
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"


def _t(dur: float) -> np.ndarray:
    return np.arange(int(round(dur * SR)), dtype=np.float32) / float(SR)


def _bp_fft(x: np.ndarray, lo_hz: float, hi_hz: float) -> np.ndarray:
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), d=1.0 / SR)
    mask = ((freqs >= lo_hz) & (freqs <= hi_hz)).astype(np.float32)
    return np.fft.irfft(spec * mask, n=len(x)).astype(np.float32)


def _modal(t: np.ndarray, freqs, decays, amps) -> np.ndarray:
    y = np.zeros_like(t)
    for f, d, a in zip(freqs, decays, amps):
        y += a * np.sin(2.0 * math.pi * f * t) * np.exp(-t / max(0.003, d))
    return y


def _norm_peak(x: np.ndarray, peak_db: float = -2.2) -> np.ndarray:
    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
    mx = float(np.max(np.abs(x))) if len(x) else 1.0
    if mx > 1e-6:
        x = x * ((10.0 ** (peak_db / 20.0)) / mx)
    fi = min(len(x) // 8, 96)
    fo = min(len(x) // 6, 320)
    if fi > 1:
        x[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    if fo > 1:
        x[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
    return np.clip(x, -0.95, 0.95).astype(np.float32)


def _encode_ogg(pcm: np.ndarray, out_path: Path, q: str = "4", af: str | None = None, sr_in: int = SR):
    tmp_wav = out_path.with_suffix(".tmp.wav")
    clipped = np.clip(pcm, -0.99, 0.99)
    with wave.open(str(tmp_wav), "wb") as wf:
        wf.setnchannels(1 if pcm.ndim == 1 else pcm.shape[1])
        wf.setsampwidth(2)
        wf.setframerate(sr_in)
        wf.writeframes((clipped * 32767.0).astype(np.int16).tobytes())
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_wav), "-ar", "48000"]
    if af:
        cmd += ["-af", af]
    cmd += ["-c:a", "libvorbis", "-q:a", q, str(out_path)]
    try:
        subprocess.run(cmd, check=True, timeout=90)
    finally:
        tmp_wav.unlink(missing_ok=True)


def forge_sfx_v8() -> dict:
    SFX_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(8008)
    bank: dict[str, np.ndarray] = {}

    # 1. Dry Cockpit Mechanical Breech/Servo Transients
    for i, mul in enumerate((1.0, 1.05, 0.95)):
        t = _t(0.11)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        bank[f"cockpit_autocannon_{i}"] = _norm_peak(
            _modal(t, [840 * mul, 1720 * mul, 3250 * mul], [0.018, 0.012, 0.008], [0.65, 0.55, 0.35])
            + _bp_fft(nz, 1800, 6400) * np.exp(-t * 95.0) * 0.55
        )
    for i, mul in enumerate((1.0, 0.92)):
        t = _t(0.24)
        whine = np.sin(2.0 * math.pi * (420 * mul + 980 * np.exp(-t * 14.0)) * t) * np.exp(-t * 11.0)
        clack = _modal(t, [620 * mul, 1480 * mul], [0.03, 0.018], [0.5, 0.35])
        bank[f"cockpit_plasma_{i}"] = _norm_peak(whine * 0.65 + clack * 0.6)
    for i, mul in enumerate((1.0, 1.08)):
        t = _t(0.14)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        ping = np.sin(2.0 * math.pi * (2400 * mul * np.exp(-t * 12.0) + 640) * t) * np.exp(-t * 28.0)
        bank[f"cockpit_rail_{i}"] = _norm_peak(ping * 0.72 + _bp_fft(nz, 2200, 9000) * np.exp(-t * 65.0) * 0.55)
    t = _t(0.32)
    bank["cockpit_torpedo_eject"] = _norm_peak(
        _modal(t, [190, 440, 1280], [0.08, 0.06, 0.03], [0.75, 0.5, 0.32])
        + np.sin(2.0 * math.pi * (280 + 180 * t) * t) * np.exp(-t * 8.0) * 0.45
    )

    # 2. Wet Sub-Bass Hydro-Thump & Cavitation Fizz + Torpedo Ignition
    t = _t(0.38)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["wet_sub_thump"] = _norm_peak(np.sin(2.0 * math.pi * (118 * np.exp(-t * 14.0) + 36) * t) * np.exp(-t * 11.0))
    t = _t(0.34)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["cavitation_fizz"] = _norm_peak(
        _bp_fft(nz, 1400, 5800) * np.exp(-t * 9.5) * 0.75
        + _modal(t, [2950, 4120], [0.04, 0.03], [0.22, 0.16]) * (0.5 + 0.5 * np.sin(2 * math.pi * 16 * t))
    )
    t = _t(0.75)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["torpedo_ignite"] = _norm_peak(
        np.sin(2.0 * math.pi * (150 * np.exp(-t * 4.5) + 48) * t) * np.exp(-t * 4.0) * 0.78
        + _bp_fft(nz, 220, 2600) * (np.sin(np.clip(t / 0.75, 0, 1) * math.pi) ** 0.7) * 0.85
    )

    # 3. [R] Thermal Steam-Vent Flush & Heavy Seafloor Footsteps & Hydro-Launch
    t = _t(0.68)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    env = np.clip(t / 0.05, 0, 1) * np.exp(-t * 3.1)
    bank["steam_vent_flush"] = _norm_peak(
        _bp_fft(nz, 900, 6800) * env * 0.92
        + _bp_fft(nz, 180, 700) * env * 0.42
        + _modal(t, [580, 1190], [0.16, 0.1], [0.28, 0.18])
    )
    for i, mul in enumerate((1.0, 0.93, 1.07)):
        t = _t(0.32)
        nz = rng.standard_normal(len(t)).astype(np.float32)
        thud = np.sin(2.0 * math.pi * (92 * mul * np.exp(-t * 16.0) + 34) * t) * np.exp(-t * 15.0)
        sand = _bp_fft(nz, 380, 2400) * np.exp(-t * 18.0) * 0.48
        servo = _modal(t, [340 * mul, 710 * mul], [0.07, 0.05], [0.24, 0.16])
        bank[f"footstep_sand_{i}"] = _norm_peak(thud * 0.9 + sand + servo)
    t = _t(0.58)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["hydro_launch_surge"] = _norm_peak(
        np.sin(2.0 * math.pi * (68 + 140 * t) * t) * np.exp(-t * 4.5) * 0.72
        + _bp_fft(nz, 240, 2800) * np.sin(np.clip(t / 0.58, 0, 1) * math.pi) * 0.85
    )

    # 4. Distant Abyssal Whale Calls & Surface Wave Lap & Glass Command Deck UI
    for i, base_f in enumerate((62.0, 78.0)):
        t = _t(2.6)
        f_env = base_f * (1.0 + 0.18 * np.sin(2 * math.pi * 0.35 * t) - 0.14 * (t / 2.6))
        phase = 2.0 * math.pi * np.cumsum(f_env) / SR
        env = np.sin(np.clip(t / 2.6, 0, 1) * math.pi) ** 1.6
        bank[f"whale_distant_call_{i}"] = _norm_peak((np.sin(phase) * 0.75 + np.sin(phase * 2.0) * 0.25) * env, -4.0)
    t = _t(1.4)
    nz = rng.standard_normal(len(t)).astype(np.float32)
    bank["surface_wave_lap"] = _norm_peak(_bp_fft(nz, 180, 1800) * (np.sin(np.clip(t / 1.4, 0, 1) * math.pi) ** 1.8), -5.0)
    t = _t(0.22)
    bank["ui_deck_open"] = _norm_peak(_modal(t, [440, 660, 1320], [0.09, 0.11, 0.08], [0.4, 0.32, 0.22]), -6.0)
    t = _t(0.16)
    bank["ui_deck_close"] = _norm_peak(_modal(t, [520, 340], [0.06, 0.08], [0.42, 0.34]), -6.0)
    t = _t(0.32)
    bank["ui_map_ping"] = _norm_peak(_modal(t, [980, 1470], [0.16, 0.14], [0.45, 0.3]), -5.0)
    t = _t(0.65)
    bank["ui_fast_travel"] = _norm_peak(
        np.sin(2.0 * math.pi * (180 + 460 * t) * t) * np.exp(-t * 4.2) * 0.55
        + _modal(t, [520, 1040, 1560], [0.24, 0.18, 0.14], [0.35, 0.28, 0.2]),
        -4.5,
    )

    total_bytes = 0
    for name, pcm in bank.items():
        out = SFX_DIR / f"{name}.ogg"
        _encode_ogg(pcm, out, q="4")
        total_bytes += out.stat().st_size
    manifest = {"version": "8.0.0", "count": len(bank), "total_mb": round(total_bytes / (1024 * 1024), 3), "keys": sorted(bank.keys())}
    (SFX_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[SFX_V8] Forged {len(bank)} OGG files ({manifest['total_mb']} MB)")
    return manifest


def forge_music_odyssey_stem() -> dict:
    # Exact 16-bar seamless loop at 116 BPM in D-Dorian (warm pelagic wonder theme)
    bpm = 116.0
    sec_per_bar = (60.0 / bpm) * 4.0
    bars = 16
    dur = bars * sec_per_bar
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float32) / float(SR)

    # D-Dorian chord pads: Dm9 -> G13 -> Cmaj7 -> Am9 (4 bars each)
    chords = [
        [146.83, 174.61, 220.00, 261.63, 329.63],
        [196.00, 246.94, 293.66, 329.63, 392.00],
        [130.81, 164.81, 196.00, 246.94, 293.66],
        [110.00, 130.81, 164.81, 196.00, 246.94],
    ]
    mix = np.zeros(n, dtype=np.float32)
    bar_s = int(round(sec_per_bar * SR))
    for ci, freqs in enumerate(chords):
        s0 = ci * 4 * bar_s
        s1 = min(n, (ci + 1) * 4 * bar_s)
        lt = np.arange(s1 - s0, dtype=np.float32) / float(SR)
        env = np.sin(np.clip(lt / ((s1 - s0) / SR), 0, 1) * math.pi) ** 0.42
        pad = sum(np.sin(2 * math.pi * f * lt) * (0.20 / len(freqs)) for f in freqs)
        # Warm underwater sub-bass root pulse
        sub = np.sin(2 * math.pi * (freqs[0] * 0.5) * lt) * (0.20 + 0.10 * np.sin(2 * math.pi * (bpm / 60.0) * 0.5 * lt))
        mix[s0:s1] += (pad * env + sub) * 0.72

    # Gentle pelagic harp/marimba arpeggio (eighth notes across all 16 bars)
    eighth = (60.0 / bpm) * 0.5
    arp_notes = [293.66, 349.23, 440.00, 523.25, 587.33, 523.25, 440.00, 392.00]
    total_8ths = int(round(dur / eighth))
    for k in range(total_8ths):
        f = arp_notes[(k + (k // 16)) % len(arp_notes)]
        s0 = int(round(k * eighth * SR))
        ln = min(n - s0, int(0.85 * SR))
        if ln <= 10:
            continue
        lt = np.arange(ln, dtype=np.float32) / float(SR)
        pluck = (np.sin(2 * math.pi * f * lt) + 0.25 * np.sin(4 * math.pi * f * lt)) * np.exp(-lt * 4.6) * 0.14
        mix[s0 : s0 + ln] += pluck

    # Crossfade last 0.08s onto start for zero-click loop seam
    xf = int(0.08 * SR)
    ramp = np.linspace(0.0, 1.0, xf, dtype=np.float32)
    mix[:xf] = mix[:xf] * ramp + mix[-xf:] * (1.0 - ramp)
    mix = _norm_peak(mix, -4.0)
    _encode_ogg(mix, MUSIC_OUT, q="4", af="lowpass=f=4800,loudnorm=I=-24:TP=-2.0:LRA=9")
    mb = round(MUSIC_OUT.stat().st_size / (1024 * 1024), 3)
    print(f"[MUSIC_V8] Forged {MUSIC_OUT.name} ({dur:.2f}s, {mb} MB)")
    return {"path": str(MUSIC_OUT.name), "dur_sec": round(dur, 2), "size_mb": mb}


VO_V8_LINES = [
    ("v8_m1_intro", "vane", "Welcome back to the shelf, diver. Carrier Nine went dark seventy-two hours ago. Ping active sonar to pick up Doctor Sato's relay at Outpost Solis."),
    ("v8_m1_solis", "sato", "If anyone hears this, the orbital tether did not snap from weather. Follow the snapped power cables into the kelp cathedral."),
    ("v8_m2_intro", "vane", "Those severed amber cables run straight into the Giant Kelp Forest. Keep your eyes wide for Hadal Cartel ambushers."),
    ("v8_m2_drones", "kestrel", "Turn around, Pelagic dog. Carrier Nine belongs to the Hadal Cartel now, and we are not leaving witnesses."),
    ("v8_m2_win", "vane", "Clean takedown! Uploading the Thermal Plasma Lance blueprint and boosting your pressure hull rating to two hundred eighty meters."),
    ("v8_m3_intro", "vane", "Your upgraded hull can safely handle the Dreadnought Graveyard now. Reach Carrier Nine's bow and trace Doctor Sato's distress ping."),
    ("v8_m3_biolab", "sato", "I am alive inside Station Abyss Four deeper down. Carrier Nine's defense A.I. Kraken Core sealed the bay to contain what woke in the trench."),
    ("v8_m4_intro", "vane", "Kraken Core has the thermal blast doors locked tight. Breach the reactor bay and shatter all three cooling pylons."),
    ("v8_m4_win", "sato", "Containment is down! I am transmitting the Rail Flechette blueprint and a Tier Three Hadal hull patch rated for four hundred sixty meters."),
    ("v8_m5_intro", "sato", "Use Anchor Brace against the canyon thermoclines. Once you reach Abyss Four, I will show you what Project Charybdis really is."),
    ("v8_m5_oasis", "kestrel", "Too late, Pelagic diver! Our acoustic lures already pulled the trench leviathan straight into the caldera."),
    ("v8_m6_intro", "vane", "This is the final dive. Bring Charybdis down, break Kestrel's snare, and bring Doctor Sato safely back to the surface."),
    ("v8_m6_win", "sato", "The acoustic lure is dead and the trench is settling. Escape pod ascending now. Thank you for coming down for me."),
    ("v8_poi_dock", "vane", "Pelagic Dry-Dock staging bay is pressurized and synced to the Coral Shelf relay grid."),
    ("v8_poi_solis", "sato", "Three minutes before Carrier Nine fell silent, the seabed seismometers spiked along the kelp ridge."),
    ("v8_poi_cavern", "vane", "Dense limestone arches refract sonar echoes and shelter untouched Pelagic survey canisters."),
    ("v8_poi_pod1", "vane", "Emergency cargo jettisoned from Carrier Nine. Titanium plating shows surgical plasma cuts."),
    ("v8_poi_kelp", "kestrel", "Pelagic scavengers are already under the arch. Hold the ridge and strip the tether array."),
    ("v8_poi_drones", "sato", "Kestrel jammed our autonomous scouts with custom E.M.P. charges to clear the drop-off."),
    ("v8_poi_bow", "sato", "I sealed the Bio-Lab behind bulkhead four to stop Kestrel from reaching the geothermal vault below."),
    ("v8_poi_biolab", "sato", "You made it through the hull. Take the E.M.P. Shock Mine blueprint and shut down Kraken Core."),
    ("v8_poi_reactor", "kestrel", "You cracked the defense grid for us, diver. Appreciate the assist. The basalt gates are ours now."),
    ("v8_poi_abyss4", "sato", "Charybdis is not just wildlife. Geothermal seepage fused our old trench rig straight into its carapace."),
    ("v8_poi_brine", "vane", "Corrosive brine pools drag unbraced frames under, but intact carrier telemetry sits along the rim."),
    ("v8_poi_smoker", "vane", "Skirt the outer thermal halo to recharge your capacitor and bleed hull stress before descending."),
    ("v8_poi_caldera", "kestrel", "Hear that roar echoing up the trench? That beast is worth more than every dreadnought on this shelf."),
]

VOICE_MAP = {"vane": ("af_bella", 1.02), "sato": ("af_sarah", 1.00), "kestrel": ("am_michael", 0.98)}


def forge_vo_v8() -> dict:
    VO_DIR.mkdir(parents=True, exist_ok=True)
    try:
        from kokoro import KPipeline
        import soundfile as sf
    except Exception as exc:
        print(f"[VO_V8] WARNING: Kokoro import failed ({exc}); skipping VO.")
        return {"ok": False, "error": str(exc), "count": 0}

    pipe = KPipeline(lang_code="a")
    tmp = Path(tempfile.mkdtemp(prefix="ironreef_v8_vo_"))
    total_bytes = 0
    count = 0
    try:
        for key, spk, text in VO_V8_LINES:
            voice, speed = VOICE_MAP[spk]
            chunks = []
            for _, _, audio in pipe(text, voice=voice, speed=speed):
                if audio is not None and len(audio) > 0:
                    chunks.append(np.asarray(audio, dtype=np.float32))
            if not chunks:
                continue
            pcm = np.concatenate(chunks, axis=0)
            fade = min(len(pcm) // 4, int(24000 * 0.015))
            if fade > 0:
                pcm[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
                pcm[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
            raw_wav = tmp / f"{key}.wav"
            out_ogg = VO_DIR / f"{key}.ogg"
            sf.write(str(raw_wav), pcm, 24000, subtype="PCM_16")
            subprocess.run(
                [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav),
                 "-ar", "48000", "-ac", "1",
                 "-af", "highpass=f=140,lowpass=f=3800,loudnorm=I=-16:TP=-2.0:LRA=7",
                 "-c:a", "libvorbis", "-q:a", "3", str(out_ogg)],
                check=True, timeout=60,
            )
            total_bytes += out_ogg.stat().st_size
            count += 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    mb = round(total_bytes / (1024 * 1024), 3)
    print(f"[VO_V8] Synthesized {count}/{len(VO_V8_LINES)} clips ({mb} MB)")
    return {"ok": True, "count": count, "total_mb": mb}


if __name__ == "__main__":
    s = forge_sfx_v8()
    m = forge_music_odyssey_stem()
    v = forge_vo_v8()
    print(json.dumps({"sfx": s["count"], "music": m, "vo": v}, indent=2))
