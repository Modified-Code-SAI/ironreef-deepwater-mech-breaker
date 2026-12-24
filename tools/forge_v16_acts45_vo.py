#!/usr/bin/env python3
"""Ironreef v16.0: Synthesize 12 Acts IV-V Mastered 48kHz OGG Voice-Over Clips
for Chief Tarek Orlov, Director Evelyn Cross, Signal Ghost NYX-7, Handler Mara Vane,
Dr. Mireille Sato & Rook Kestrel via local Apache-2.0 Kokoro-82M + ffmpeg (-16 LUFS / -2.0 dBTP).
"""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path
import numpy as np
import soundfile as sf
from kokoro import KPipeline

ROOT = Path(__file__).resolve().parent.parent
VO_DIR = ROOT / "assets" / "audio" / "vo_v8"
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"

VOICE_MAP = {
    "vane": ("af_bella", 1.02, "highpass=f=140,lowpass=f=3800,loudnorm=I=-16:TP=-2.0:LRA=7"),
    "sato": ("af_sarah", 1.00, "highpass=f=140,lowpass=f=3800,loudnorm=I=-16:TP=-2.0:LRA=7"),
    "kestrel": ("am_michael", 0.98, "highpass=f=120,lowpass=f=3600,loudnorm=I=-16:TP=-2.0:LRA=7"),
    "orlov": ("am_adam", 0.94, "highpass=f=110,lowpass=f=3400,loudnorm=I=-16:TP=-2.0:LRA=7"),
    "cross": ("af_nicole", 0.98, "highpass=f=160,lowpass=f=4000,loudnorm=I=-16:TP=-2.0:LRA=7"),
    "nyx7": ("af_sky", 0.96, "highpass=f=220,lowpass=f=4200,aecho=0.8:0.7:18:0.25,loudnorm=I=-16:TP=-2.0:LRA=7"),
}

V15_VO_LINES = [
    ("v15_log_ch7_tether", "orlov", "Look at the fracture grain on that orbital clamp, diver. Thermal plasma shear at three thousand four hundred Kelvin, not storm fatigue. Somebody cut Carrier Nine loose on purpose."),
    ("v15_log_ch8_sato", "sato", "The sea pens along Midnight Chasm are pulsing in exact eighteen hertz intervals. They are echoing a crystalline harmonic signal coming from a kilometer further down."),
    ("v15_log_ch9_cross", "cross", "Diver, this is Director Evelyn Cross. You are entering restricted salvage airspace. Forward all telemetry directly to Pelagic Command and hold at Station Abyss Four."),
    ("v15_log_ch10_nyx", "nyx7", "Archival matrix restored. Hello, living pilot. Carrier Nine did not sink by accident. Director Cross ordered the tether severed when we discovered what sleeps at eighteen hundred meters."),
    ("v15_log_ch11_kestrel", "kestrel", "Still breathing down here? Good. Cross hired me to clean up Carrier Nine, then tried to bury my crew with it. If you want the truth, meet me past the Foundry."),
    ("v15_log_ch12_vane", "vane", "Cross just froze our surface supply manifest, so Orlov hotwired the deep Dive Bell relays manually. You have green lights all the way into the Abyssal Trench."),
    ("v15_log_ch13_orlov", "orlov", "Their clandestine Foundry is minting pressure forged sovereign alloys straight from the trench mineral vents. Bring me every shard you salvage and I will build you a god slayer."),
    ("v15_log_ch14_sato", "sato", "The hydrothermal chimneys are not volcanic. They are mineral rich bio calcified conduits feeding an entire abyssal ecosystem. Charybdis was guarding the threshold."),
    ("v15_log_ch15_nyx", "nyx7", "Forty years before Carrier Nine, the Pre Collapse Survey Ark reached sixteen hundred fifty five meters. They chose not to weaponize the Singularity Core. They left harmonic shield ciphers for worthy successors."),
    ("v15_log_ch16_kestrel", "kestrel", "Hah... you actually cracked my Sovereign Dread Frame. Not bad for a shelf diver. Go finish what Carrier Nine started. The Vault is yours."),
    ("v15_log_ch17_cross", "cross", "Our sensors just registered the Singularity Vault harmonic across the entire basin. Whatever decision you just locked into the core, the ocean belongs to you now."),
    ("v15_log_ch18_vane", "vane", "Beacon verified at eighteen hundred thirty five meters! Every Dive Bell on the shelf is ringing in salute. Rest up at Dry Dock, or drop straight into the Endless Abyssal Rift."),
]

def main() -> None:
    VO_DIR.mkdir(parents=True, exist_ok=True)
    pipe = KPipeline(lang_code="a")
    tmp = Path(tempfile.mkdtemp(prefix="ironreef_v16_vo_"))
    total_bytes = 0
    count = 0
    try:
        for key, spk, text in V15_VO_LINES:
            voice, speed, af = VOICE_MAP[spk]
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
                 "-ar", "48000", "-ac", "1", "-af", af, "-c:a", "libvorbis", "-q:a", "3", str(out_ogg)],
                check=True, timeout=60,
            )
            total_bytes += out_ogg.stat().st_size
            count += 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"ok": count == len(V15_VO_LINES), "count": count, "total_mb": round(total_bytes / (1024 * 1024), 3)}, indent=2))

if __name__ == "__main__":
    main()
