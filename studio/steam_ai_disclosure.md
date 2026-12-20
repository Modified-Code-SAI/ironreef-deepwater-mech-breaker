# Steamworks AI Content Disclosure Draft — Ironreef: Deepwater Mech-Breaker (v5.4.1)

*Use this document as the factual reference when completing the Valve Steamworks Content Survey (AI-Generated Content section) prior to commercial launch.*

## Summary Classification
- **Pre-Generated AI Content:** **YES** (all generated offline during development, human-curated, edited/retopologized/rigged/mixed prior to packaging, and checked for commercial licensing).
- **Live-Generated Runtime AI Content:** **NO** (zero runtime LLM, image, audio, or generative API calls execute in the shipped game binary).

## Pre-Generated Asset Provenance Table

| Asset Category | Offline Tooling | Human Authorship & Post-Processing | License & Territory |
| :--- | :--- | :--- | :--- |
| **Concept Plates & Multi-View Turnaround Sheets** | Google Nano Banana 3 / 2.1 (Paid `v1beta` tier) | Art direction, style-prefix lock, 6-plate curation, Red-Box callout masking, cropping, alpha noise gating, and black premultiplication. | Paid commercial API output; creator rights retained. |
| **3D Models (v5.4.1 Commercial Target — 27 GLBs)** | Microsoft TRELLIS (`run` / `run_multi_image`, **MIT License**) | Multi-view/single-view reconstruction, Blender 5.2.4 LTS watertight manifold cleanup + `DECIMATE COLLAPSE` topology refinement, `BVHTree` `dot(N,V)^5` 2K matte-satin PBR/ORM baking, `root` armature rigging, Voxel-Proxy LBS `<= 4` weight painting, `11` verified authored Slotted Actions, Workbench clay turntable QA, Meshopt geometry compression + lossless PNG normal/ORM/emissive & JPEG albedo. | **MIT License** — unrestricted global commercial distribution (EU/UK/KR safe). |
| **Adaptive 4-Stem Soundtrack (`assets/audio/music_*.ogg`)** | Google Flow Music / `lyria-4` (Gemini Ultra session) | Key/tempo direction (`116 BPM`, D minor, instrumental), bar-aligned slicing, 2.0s equal-power sine/cosine seamless loop crossfade, depth-LPF dynamic mix integration, `-24 LKFS` / `-2.0 dBTP` Ogg Vorbis mastering. | Commercial-grade consumer Ultra export; verify final Google Flow commercial terms before Steam release. |
| **Character & Telemetry Voiceover (`assets/audio/vo/*.ogg`)** | Kokoro-82M (`hexgrad/Kokoro-82M`, **Apache-2.0**) | Original script writing (`VALKYRIE-ACTUAL`, `HADAL INTERCEPT`), voice casting (`af_bella`, `am_michael`), resampling to 48 kHz mono `.ogg`, `-24 LKFS` / `-2.0 dBTP` normalization, `380–3400 Hz` radio bandpass DSP, synced captions. | **Apache-2.0** — unrestricted global commercial distribution. |
| **Code, Simulation, Shaders, UI & Narrative** | Original authored source code | Complete deterministic 60 Hz sim, TSL/GLSL shaders, UI/HUD, i18n strings, campaign lore, and 5-gate verification suite. | All Rights Reserved (Ironreef original IP). |

## Verification Gate Before Commercial Submission
Before marking this disclosure final on Steamworks, confirm:
1. `validate_blender_manifest.py --workspace . --max-repo-glb-mb 50.0` passes with **27/27 MIT Microsoft TRELLIS Meshopt GLBs** (`35.26 MB` total, single-sided `doubleSided: false`, lossless PNG normal/ORM/emissive) and **0** non-MIT 3D models.
2. Confirm Google Flow Music (`lyria-4`) commercial export terms on the generating account before any commercial Steam sale and archive generation receipts/prompt logs privately outside the public repository.
