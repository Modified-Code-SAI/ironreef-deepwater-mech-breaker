#!/usr/bin/env python3
"""Ironreef v5.0 — Local Kokoro-82M Neural Radio VO Generator & -24 LKFS Mastering Pipeline.

Uses locally cached Apache-2.0 Kokoro-82M (zero API key required, commercial-safe)
plus ffmpeg (-ar 48000 -ac 1 -af "highpass=f=120,loudnorm=I=-24:TP=-2.0:LRA=7" libvorbis q4)
to synthesize all radio transmission lines emitted by src/app/v2_radio_director.mjs.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "assets" / "audio" / "vo"
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"

# Exact keys emitted by src/app/v2_radio_director.mjs (key, voice_kind, spoken_text)
# voice_kind: "vane" -> af_bella (VALKYRIE-ACTUAL), "hadal" -> am_michael (HADAL INTERCEPT)
VO_LINES: list[tuple[str, str, str]] = [
    # Campaign stage scripts (Op 1..4)
    ("campaign_stage_op_1_sunlit_shelf_0", "vane", "Ping Q. Scan Beacon."),
    ("campaign_stage_op_1_sunlit_shelf_1", "vane", "Decrypt two vaults or S.O.S. logs."),
    ("campaign_stage_op_1_sunlit_shelf_2", "hadal", "Cartel Interceptor at Kelp."),
    ("campaign_stage_op_1_sunlit_shelf_3", "vane", "Dive-Bell Alpha extraction ready."),
    ("campaign_stage_op_2_dreadnought_purge_0", "vane", "Graveyard Purge. Scan S.O.S."),
    ("campaign_stage_op_2_dreadnought_purge_1", "hadal", "Reactor mined. Clear clusters."),
    ("campaign_stage_op_2_dreadnought_purge_2", "vane", "Kraken-Core surging. Break pylons."),
    ("campaign_stage_op_2_dreadnought_purge_3", "vane", "Dive-Bell Bravo extraction ready."),
    ("campaign_stage_op_3_charybdis_abyss_0", "vane", "Charybdis active. Descend two-fifty meters."),
    ("campaign_stage_op_3_charybdis_abyss_1", "hadal", "Vault breached. Ambush inbound."),
    ("campaign_stage_op_3_charybdis_abyss_2", "vane", "Charybdis awake. Break nodes."),
    ("campaign_stage_op_3_charybdis_abyss_3", "vane", "Dive-Bell Apex extraction unlocked."),
    ("campaign_stage_op_4_apex_boss_raid_0", "vane", "Hadal Showdown. Break Kraken."),
    ("campaign_stage_op_4_apex_boss_raid_1", "hadal", "Kraken down. Charybdis rising."),
    ("campaign_stage_op_4_apex_boss_raid_2", "vane", "Secure Hadal Relic now."),
    ("campaign_stage_op_4_apex_boss_raid_3", "vane", "Apex Dive-Bell extraction ready."),
    # Landmarks
    ("landmark_kelp_cathedral", "vane", "Kelp Cathedral Arch ahead."),
    ("landmark_dreadnought_reactor", "vane", "Dreadnought Reactor Bay breached."),
    ("landmark_caldera_ring", "vane", "Caldera Ring. Brine below."),
    # Kraken phases
    ("kraken_phase_1", "vane", "Kraken-Core awake. Break pylons."),
    ("kraken_phase_2", "vane", "Containment Grid. Dodge crimson."),
    ("kraken_phase_3", "hadal", "Core exposed. Burn it."),
    # Charybdis boss
    ("charybdis_contact", "vane", "Charybdis spotted. Break nodes."),
    ("charybdis_vortex", "vane", "Maelstrom pull! Mag-Lock now."),
    ("charybdis_node", "vane", "Carapace node shattered."),
    ("charybdis_phase_3", "vane", "Charybdis enraged. Finish core."),
    # Extraction & relics & overdrive
    ("extraction_panic_vane", "vane", "Winch hot. Hold thirty-five seconds."),
    ("extraction_panic_hadal", "hadal", "Winch detected. Packs converging."),
    ("extraction_done", "vane", "Salvage banked at one point two five X."),
    ("relic_hadal_5x", "hadal", "Five X Hadal Relic tracked."),
    ("relic_twilight_25x", "vane", "Two point five X Twilight Relic secured."),
    ("overdrive_surge", "vane", "Hyper-Cavitation Overdrive hot."),
    # Parry & hazards
    ("parry_first", "vane", "Hydro-Parry spiked stagger."),
    ("parry_streak_2", "vane", "Clean Counter-Pulse streak."),
    ("parry_streak_high", "hadal", "Three parries! Switch crimson."),
    ("warn_brine", "vane", "Brine hazard. Ascend now."),
    ("warn_thermocline", "vane", "Thermocline shear. Mag-Lock."),
    ("augment_ready_intro", "vane", "Field Augment draft ready."),
    ("cartel_escalation", "hadal", "Cartel interceptors inbound."),
    # SOS Beacons 1..8
    ("sos_beacon_1", "vane", "S.O.S. zero one: Valkyrie tether sheared."),
    ("sos_beacon_2", "hadal", "S.O.S. zero two: Cartel salvage claim."),
    ("sos_beacon_3", "vane", "S.O.S. zero three: Kelp acoustic shadow."),
    ("sos_beacon_4", "vane", "S.O.S. zero four: Kraken-Core rogue A.I."),
    ("sos_beacon_5", "hadal", "S.O.S. zero five: five X relics on rim."),
    ("sos_beacon_6", "vane", "S.O.S. zero six: thermocline shear ahead."),
    ("sos_beacon_7", "vane", "S.O.S. zero seven: Project Charybdis awake."),
    ("sos_beacon_8", "hadal", "S.O.S. zero eight: winch tracked, closing."),
]

VOICE_CONFIG = {
    "vane": ("af_bella", 1.04),
    "hadal": ("am_michael", 1.02),
}


def synthesize_all() -> dict:
    from kokoro import KPipeline

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pipe = KPipeline(lang_code="a")
    tmp_dir = Path(tempfile.mkdtemp(prefix="ironreef_vo_"))
    generated = []
    total_bytes = 0

    try:
        for key, kind, text in VO_LINES:
            voice, speed = VOICE_CONFIG[kind]
            out_ogg = OUT_DIR / f"{key}.ogg"
            raw_wav = tmp_dir / f"{key}.wav"

            chunks = []
            for _, _, audio in pipe(text, voice=voice, speed=speed):
                if audio is not None and len(audio) > 0:
                    chunks.append(np.asarray(audio, dtype=np.float32))
            if not chunks:
                raise RuntimeError(f"Kokoro returned empty audio for {key}: {text!r}")

            pcm = np.concatenate(chunks, axis=0)
            # Gentle 15ms fade-in/out to eliminate start/end clicks before loudnorm
            fade = min(len(pcm) // 4, int(24000 * 0.015))
            if fade > 0:
                pcm[:fade] *= np.linspace(0.0, 1.0, fade, dtype=np.float32)
                pcm[-fade:] *= np.linspace(1.0, 0.0, fade, dtype=np.float32)
            sf.write(str(raw_wav), pcm, 24000, subtype="PCM_16")

            cmd = [
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(raw_wav),
                "-ar", "48000", "-ac", "1",
                "-af", "highpass=f=120,loudnorm=I=-24:TP=-2.0:LRA=7",
                "-c:a", "libvorbis", "-q:a", "4",
                str(out_ogg),
            ]
            subprocess.run(cmd, check=True, timeout=60)

            probe = subprocess.run(
                [FFPROBE, "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name,sample_rate,duration", "-of", "json", str(out_ogg)],
                check=True, capture_output=True, text=True, timeout=15,
            )
            st = json.loads(probe.stdout)["streams"][0]
            sz = out_ogg.stat().st_size
            total_bytes += sz
            generated.append({
                "key": key,
                "voice": voice,
                "path": f"assets/audio/vo/{key}.ogg",
                "codec": st.get("codec_name"),
                "sample_rate": int(st.get("sample_rate", 0)),
                "duration_sec": round(float(st.get("duration", 0.0)), 3),
                "size_bytes": sz,
            })
            print(f"  [VO] {key}.ogg ({voice}, {generated[-1]['duration_sec']}s, {sz/1024:.1f} KB)", flush=True)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    summary = {
        "ok": True,
        "engine": "kokoro-82m",
        "license": "Apache-2.0",
        "count": len(generated),
        "total_bytes": total_bytes,
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "clips": generated,
    }
    print("\n=== V5_VO_SUMMARY ===")
    print(json.dumps({k: v for k, v in summary.items() if k != "clips"}, indent=2))
    return summary


if __name__ == "__main__":
    raise SystemExit(0 if synthesize_all()["ok"] else 1)
