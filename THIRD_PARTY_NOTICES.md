# Third-Party Notices & License Inventory

This file documents all third-party libraries, fonts, decoders, and authoring tools used by **Ironreef: Deepwater Mech-Breaker (v5.4.1)**. All bundled runtime components use permissive open-source licenses compatible with both public repositories and global commercial distribution.

## Bundled Runtime Dependencies

### Three.js (`0.187.0`) — MIT License
- **Source:** https://github.com/mrdoob/three.js
- **Copyright:** (c) 2010–2026 Three.js authors
- **License:** MIT License (https://opensource.org/licenses/MIT)
- **Usage:** WebGPU/WebGL2 rendering, TSL shaders, glTF/Draco/Meshopt/KTX2 loaders, math & scene graph.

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
- **Notice:** Bundled unmodified for client-side glTF geometry decompression.

### meshoptimizer Decoder (`public/decoders/meshopt_decoder.module.js`) — MIT License
- **Source:** https://github.com/zeux/meshoptimizer (vendored from `three@0.187.0`)
- **Copyright:** (c) 2016–2026 Arseny Kapoulkine
- **License:** MIT License (https://opensource.org/licenses/MIT)

### Khronos Basis Universal / KTX2 Transcoder (`public/decoders/basis/`) — Apache License 2.0
- **Source:** https://github.com/BinomialLLC/basis_universal (vendored from `three@0.187.0`)
- **License:** Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0)
- **Notice:** Bundled unmodified for client-side GPU texture transcoding (ETC1S / UASTC).

## Build & Tooling Dependencies (Dev Only)

### Vite (`8.4.4`) — MIT License
- **Source:** https://github.com/vitejs/vite
- **License:** MIT License (https://opensource.org/licenses/MIT)

## Asset Generation & Authoring Pipeline (v5.4.1 Commercial Target)

### Microsoft TRELLIS (`trellis_mit`) — MIT License
- **Source:** https://github.com/microsoft/TRELLIS
- **License:** MIT License (unrestricted global commercial & public repository safe)
- **Usage:** Complete 27-GLB base geometry synthesis from multi-view concept sheets (`35.26 MB` Meshopt-compressed `.glb` assets with lossless PNG normal, ORM, and emissive maps; single-sided `doubleSided: false`; 0 legacy third-party non-MIT 3D models).

### Kokoro-82M (`hexgrad/Kokoro-82M`) — Apache License 2.0
- **Source:** https://huggingface.co/hexgrad/Kokoro-82M
- **License:** Apache-2.0 (unrestricted global commercial & public repository safe)
- **Usage:** Offline neural synthesis for 47 radio transmission voiceover clips under `assets/audio/vo/*.ogg` (`-24 LKFS / -2.0 dBTP`, 48 kHz mono Ogg Vorbis).

### Google Flow Music (Lyria 4) — Adaptive 4-Stem Soundtrack
- **Usage:** Offline generation of 4 instrumental `116 BPM` D minor deep-sea adaptive stems (`assets/audio/music_01_explore.ogg` .. `music_04_boss.ogg`), trimmed/crossfaded to bar-aligned seamless 48 kHz stereo Ogg Vorbis loops (`-24 LKFS / -2.0 dBTP`). See `studio/steam_ai_disclosure.md`.

### Blender 5.2 LTS — GPL-3.0 Authoring Application
- **Source:** https://www.blender.org
- **Usage:** Offline authoring tool only (no Blender code is linked or shipped). Exported `.glb` meshes, baked PBR textures, rigs, and animations belong solely to the creator.
