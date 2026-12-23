# Third-Party Notices & License Inventory

This file documents all third-party libraries, fonts, decoders, and authoring tools used by **Ironreef: Deepwater Mech-Breaker (v7.0.0 — Desktop Web Browser Edition)**. All bundled runtime components use permissive open-source licenses compatible with both public repositories and global commercial distribution.

## Bundled Runtime Dependencies

### Three.js (`0.187.0`) — MIT License
- **Source:** https://github.com/mrdoob/three.js
- **Copyright:** (c) 2010–2026 Three.js authors
- **License:** MIT License (https://opensource.org/licenses/MIT)
- **Usage:** WebGL2 rendering (`AgXToneMapping`), single-import `'three'` scene graph, glTF/Meshopt/KTX2/Draco loaders, and post-processing.

### Orbitron Font (`@fontsource/orbitron@5.3.1`) — SIL Open Font License 1.1
- **Source:** https://github.com/fontsource/fontsource / Google Fonts Orbitron
- **License:** SIL OFL-1.1 (https://openfontlicense.org)
- **Usage:** Self-hosted display typography (`600`, `700`, `800`, `900` weights).

### Chakra Petch Font (`@fontsource/chakra-petch@5.3.1`) — SIL Open Font License 1.1
- **Source:** https://github.com/fontsource/fontsource / Google Fonts Chakra Petch
- **License:** SIL OFL-1.1 (https://openfontlicense.org)
- **Usage:** Self-hosted tabular UI & telemetry typography (`500`, `600`, `700` weights).

### Google Draco glTF Decoder (`public/decoders/draco/`) — Apache License 2.0
- **Source:** https://github.com/google/draco (vendored from `three@0.187.0`)
- **License:** Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0)
- **Notice:** Bundled unmodified for fallback client-side glTF geometry decompression compatibility.

### meshoptimizer Decoder (`public/decoders/meshopt_decoder.module.js`) — MIT License
- **Source:** https://github.com/zeux/meshoptimizer (vendored from `three@0.187.0`)
- **Copyright:** (c) 2016–2026 Arseny Kapoulkine
- **License:** MIT License (https://opensource.org/licenses/MIT)
- **Usage:** Primary client-side glTF Meshopt geometry decompression across all 27 `.glb` assets.

### Khronos Basis Universal / KTX2 Transcoder (`public/decoders/basis/`) — Apache License 2.0
- **Source:** https://github.com/BinomialLLC/basis_universal (vendored from `three@0.187.0`)
- **License:** Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0)
- **Notice:** Bundled unmodified for client-side GPU texture transcoding (UASTC normal/ORM + ETC1S/UASTC albedo/emissive).

## Build & Tooling Dependencies (Dev Only)

### Vite (`8.4.4`) — MIT License
- **Source:** https://github.com/vitejs/vite
- **License:** MIT License (https://opensource.org/licenses/MIT)

## Asset Generation & Authoring Pipeline (v7.0.0 Commercial Public Target)

All runtime provenance and per-asset disclosures are maintained in [studio/ai_provenance_ledger.json](studio/ai_provenance_ledger.json) and [studio/sbom.spdx.json](studio/sbom.spdx.json). Zero runtime generative API calls execute in the shipped web app.

### Microsoft TRELLIS (`trellis_mit`) — MIT License
- **Source:** https://github.com/microsoft/TRELLIS
- **License:** MIT License (unrestricted global commercial & public repository safe)
- **Usage:** Complete 27-GLB geometry synthesis from multi-view concept sheets and precision Blender 5.2 CAD builders (`57.30 MB` total, 100% KTX2+Meshopt Profile B `.glb` assets, `doubleSided: false`, 0 unweighted vertices, 0 non-MIT/banned 3D models).

### Kokoro-82M (`hexgrad/Kokoro-82M`) — Apache License 2.0
- **Source:** https://huggingface.co/hexgrad/Kokoro-82M
- **License:** Apache-2.0 (unrestricted global commercial & public repository safe)
- **Usage:** Offline neural synthesis for 47 radio transmission voiceover clips under `assets/audio/vo/*.ogg` (`-24 LUFS`, 48 kHz mono Ogg Vorbis).

### Google Flow Music (Lyria 4) — Adaptive 4-Stem Soundtrack
- **Usage:** Offline generation of 4 instrumental `116 BPM` D minor deep-sea adaptive stems (`assets/audio/music_01_explore.ogg` .. `music_04_boss.ogg`), trimmed/crossfaded to bar-aligned seamless 48 kHz stereo Ogg Vorbis loops (`-22.4` to `-23.7 LUFS`).
- **Release Scope:** Cleared for free desktop web release; archive generation receipts privately prior to any future paid storefront monetization.

### Original Procedural Foley & Combat SFX Bank (`assets/audio/sfx/*.ogg`)
- **License:** All Rights Reserved — Ironreef Original IP (offline Python/NumPy/DSP synthesis via `tools/forge_v7_sfx_bank.py`).
- **Usage:** 34 mastered 48 kHz Ogg Vorbis combat, mechanical, underwater acoustics, UI, and dive-intro SFX (`0.215 MB` total). Together with 4 stems + 47 VO clips, the shipped audio bank comprises **85 `.ogg` assets**.

### Blender 5.2 LTS — GPL-3.0 Authoring Application
- **Source:** https://www.blender.org
- **Usage:** Offline authoring tool only (no Blender code is linked or shipped). Exported `.glb` meshes, baked PBR textures, rigs, and animations belong solely to the creator.

## v8.0 "Abyssal Odyssey" Additional Asset Bank (Package retains `"7.0.0"` per V7-02)

### v8.0 Layered SFX Bank (`assets/audio/sfx_v8/*.ogg`)
- **License:** All Rights Reserved — Ironreef Original IP (offline Python/NumPy/DSP synthesis via `tools/forge_v8_audio_suite.py`).
- **Usage:** 23 mastered 48 kHz Ogg Vorbis 4-layer dry-cockpit, wet sub-bass, cavitation fizz, torpedo ignition, steam-vent, seabed footstep, hydro-launch, whale call, and UI deck SFX (`0.126 MB` total). Legacy `assets/audio/sfx/` remains byte-identical.

### v8.0 3-Character Story Voiceovers (`assets/audio/vo_v8/*.ogg`) — Kokoro-82M (Apache-2.0)
- **Usage:** 26 offline neural VO clips (`1.38 MB`, `-16 LUFS`, 48 kHz mono Ogg Vorbis) for Handler Mara Vane (`af_bella`), Dr. Mireille Sato (`af_sarah`), and Captain Rook Kestrel (`am_michael`).

### v8.0 Exploration Music Stem (`assets/audio/music_05_odyssey_explore.ogg`)
- **Usage:** 1 seamless 16-bar `116 BPM` D minor exploration music loop (`33.10s`, `0.109 MB`, synthesized offline via `tools/forge_v8_audio_suite.py`).

### v8.0 Character Bust Portraits (`assets/portraits/char_*.png`)
- **Usage:** 3 cohesive `256×256` lossless PNG character portraits (`char_vane.png`, `char_sato.png`, `char_kestrel.png`) generated offline during Stage-2/Phase-6 production (Nano Banana image-generator). Zero runtime generative calls.

## v9.0 "Abyssal Odyssey — Director's Cut" AntiMeshy Reef Foundry (Package retains `"7.0.0"` per V7-02)

### TripoSG (`VAST-AI-Research/TripoSG`) — MIT License
- **Source:** https://github.com/VAST-AI-Research/TripoSG
- **License:** MIT License (unrestricted global commercial & public repository safe; `commercial_safe_lock=1` enforced during local AntiMeshy generation)
- **Usage:** Offline geometry synthesis for 4 upgraded matte organic reef assets (`prop_coral_outcrop.glb`, `prop_scatter_coral_cluster.glb`, `prop_scatter_reef_boulder.glb`, `prop_scatter_sponge_rubble.glb`), finalized with `doubleSided: false`, dielectric roughness clamping, and Profile B KTX2+Meshopt compression (`tools/finalize_v9_reef_glbs.mjs`).

### Marigold-IID (`prs-eth/marigold-iid`) — CreativeML Open RAIL++-M License
- **Source:** https://huggingface.co/prs-eth/marigold-iid-appearance-v1-1
- **License:** CreativeML Open RAIL++-M (commercial-use permitted subject to standard responsible-AI use restrictions; zero model weights bundled in shipped app)
- **Usage:** Offline intrinsic albedo/roughness/metallic PBR decomposition during local AntiMeshy texture baking for the 4 v9.0 reef props listed above. All per-asset provenance, hashes, and export licenses are recorded in [studio/ai_provenance_ledger.json](studio/ai_provenance_ledger.json).
