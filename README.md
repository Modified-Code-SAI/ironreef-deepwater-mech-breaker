# IRONREEF: Deepwater Mech-Breaker (v5.4.1)

**IRONREEF** is an underwater 6-DOF armored diver-mech extraction-action game built on **Vite `8.4.4`**, **Three.js `0.187.0`** (WebGL2/WebGPU with AgX tone mapping), deterministic 60 Hz zero-DOM hydrodynamic simulation, **27 MIT Microsoft TRELLIS Meshopt single-sided `.glb` assets** (`35.26 MB` total, lossless PNG normal/ORM/emissive maps, `10` rigged actors with `11` Slotted Actions), **51 Ogg Vorbis audio files** (`3.195 MB`: 4 adaptive `116 BPM` D-minor Google Flow Lyria-4 stems + 47 Apache-2.0 Kokoro-82M neural radio VO clips at `-24 LKFS / -2.0 dBTP`), responsive 4-viewport HUD with Day-1 i18n/RTL, CRC32 atomic saves, and binary netcode with mid-dive drop-in sync and host failover.

Play live on GitHub Pages (play-only public demo): **[https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/](https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/)**

---

## v5.4.1 Commercial AAA Highlights

- **100% MIT-Clean 3D Asset Roster (`27` GLBs, `35.26 MB`):** Every player mech, enemy, boss, world landmark, interactable (`prop_destructible_coral_pillar`, `prop_unstable_reactor_core`), and scatter cluster is synthesized via MIT Microsoft TRELLIS, manifold-cleaned and inner-core sealed in headless Blender 5.2.4 LTS, baked with calibrated **matte-satin PBR** (`ORM roughness 0.71–0.80`, `metalness 0.00–0.11`), precision lossless PNG emissive maps (`0%` on coral/rocks/wreck, `<= 0.4%` on Goliath/Breaker), lossless PNG normal maps, `doubleSided: false`, and `EXT_meshopt_compression`. Zero third-party non-MIT 3D models and zero `.blend` files in the repository.
- **Adaptive Soundtrack & Neural Radio Voiceover (`51` `.ogg` files, `3.195 MB`):** 4 bar-aligned `116 BPM` D-minor stereo instrumental stems (`music_01_explore.ogg` .. `music_04_boss.ogg`) plus 47 `380–3400 Hz` bandpass-mastered mono radio VO clips (`assets/audio/vo/*.ogg`) served at `-24 LKFS / -2.0 dBTP` (zero `.mp3`).
- **v5 Gameplay Systems:** Zero-DOM deterministic simulation core (`src/sim/v5_*.mjs`), 6-operation campaign & PvPvE ladder, tiered **Dive-Bell Extraction Gates** (`Shelf I / II / III`), **Cursed `1×–6×` Relics**, augment synergies, mid-dive dynamic events, interactive prologue tutorial, rebindable controls, and 3 playable diver-mech frames (**Pelagic-01 Breaker**, **Goliath-04 Dreadnought**, **Specter-07 Hunter**).
- **4-Viewport Responsive HUD & Day-1 i18n/RTL:** Self-hosted `@fontsource/orbitron` & `@fontsource/chakra-petch` typography (zero CDN fonts), clean `1280×720` desktop, `1280×800` Steam Deck, `390×844` mobile portrait touch cluster, and `5120×1440` 32:9 ultrawide clamped & centered `2560px` safezone (`#hud-safezone`), plus `en-US` and `pseudo` RTL verification bundles (`7.2%` HUD coverage, `20` words, `0` emojis, `0` overlaps).
- **Binary Netcode, Atomic Saves & Hardened CI:** Compact binary delta snapshots (`server/ironreef-room-worker.mjs` + WebRTC / TURN / `BroadcastChannel` local-tab fallback, `0.0005m` verified 2-tab sync & live host failover), CRC32-checksummed atomic `localStorage` saves (`ironreef_profile_v1` with JSON export/import), `public/_headers`, `public/.nojekyll`, and 40-char SHA-pinned `.github/workflows/deploy-pages.yml` (`npm ci --ignore-scripts` + `.blend` guard).

---

## Expedition Operations (6 Playable Modes)

1. **OP 01 · REEF RECLAMATION** (`-16m..-140m` Sunlit Coral Shelf & Kelp Cathedral) — Crack black-box vaults, collect depth relics, and extract `1,800` salvage.
2. **OP 02 · GRAVEYARD PURGE** (`-145m..-265m` Dreadnought Wrecks & Basalt Canyons) — Clear chained Magnetic Sea-Mines and bank `2,600` salvage.
3. **OP 03 · PROJECT CHARYBDIS** (`-320m..-540m` Hadal Hydrothermal Trench) — Shatter Charybdis Leviathan's weak nodes across 3 phases and bank `3,200` salvage.
4. **OP 04 · 4P APEX BOSS RAID** — Co-op dual-boss gauntlet requiring kills on both **Aegis Kraken-Core** and **Charybdis Leviathan**.
5. **ENDLESS · ABYSSAL SURGE** — Uncapped extraction escalating every `1,500` salvage with persistent personal best tracking.
6. **2v2 · SYNDICATE CLASH (PvPvE)** — Alpha vs. Bravo race to `2,500` salvage with contestable vaults and rival ambushes.

---

## Controls

| Action | Keyboard / Mouse | Gamepad |
|---|---|---|
| Surge / Strafe | `W A S D` | Left Stick |
| Ascend / Dive | `Space` / `Ctrl` (`C`) | `Y` / `B` |
| Hydro-Boost & Hydro-Graze | `Shift` | `A` |
| Aim / Look | Mouse | Right Stick |
| Primary Weapon | `LMB` (`J`) | `RT` |
| Harpoon Anchor / Breach Rip | `RMB` (Hold to Reel, `R` Release) | `LT` |
| Counter-Pulse Hydro-Parry | `X` / `MB4` | `LB + RB` |
| Seabed Mag-Lock Anchor | `Z` | `L3` |
| Overdrive Surge | `V` | `R3` |
| Quick-Ping Tactical Wheel | `G` / `MMB` | D-Pad |
| Active Sonar / Ordnance | `Q` / `E` | `LB` / `RB` |
| Dive-Bell / Vault / SOS / Reboot | `F` / `B` | `X` |
| Floodlights / Mood / Pause | `L` / `T` / `Esc` | — |

All keybinds are customizable under `OPTIONS`.

---

## Development, Build & 5-Gate Verification

```bash
npm install
npm run build                    # Vite 8.4.4 production bundle -> dist/
npm test                         # 275/275 deterministic unit tests
node tools/qa_v5_full_suite.mjs  # Full 5-gate QA (hygiene, 100-bot balance, 4-viewport Chromium, 2-tab netcode, 6-plate parity)
```

Verify 3D manifest hygiene against the `50 MB` repository cap:

```bash
python path/to/validate_blender_manifest.py --workspace . --max-repo-glb-mb 50.0
```

---

## License & Commercial IP Notice

**All Rights Reserved — Play-Only Public Demo.** See [LICENSE](LICENSE) for usage terms (friends may play the public GitHub Pages demo; redistribution, modification, and commercial use are reserved by the author for future private/commercial release). Third-party runtime library licenses, decoders, fonts, and asset provenance are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [studio/steam_ai_disclosure.md](studio/steam_ai_disclosure.md).
