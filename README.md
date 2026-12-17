# IRONREEF: Deepwater Mech-Breaker (v2.0 Abyssal Overhaul)

**IRONREEF** is an underwater 6-DOF armored diver-mech extraction-action game built on Three.js (WebGL2/WebGPU), deterministic 60 Hz hydrodynamic physics, **24 neural-sculpted Draco `.glb` assets**, reactive Beer-Lambert & bioluminescent depth optics, a **5-stem procedural underwater audio ecology**, and **hardened serverless WebRTC / TURN / BroadcastChannel multiplayer** with 150ms rewind lag compensation and mid-dive drop-in sync.

Play live on GitHub Pages: **[https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/](https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/)**

---

## v2.0 Abyssal Overhaul Highlights

- **Deep-Dive Risk-Reward Extraction:** 12 mid-dive **Field Augments** (pick-1-of-3 seeded tactical draft cards across `Common` / `Abyssal` / `Relic` rarities), **Depth-Tier Relics** (`1×` Shallow Core → `2.5×` Twilight Relic → `5×` Hadal Artifact), escalating threat curves, and `1.25×` Surface Lift-Bag holdout extraction.
- **Colossal Hero Landmarks & Dynamic Ocean Hazards:** Navigate the **Sunken Kelp Cathedral Arch** (`-55m..-120m`), **Breached Dreadnought Reactor Bay** (`-145m..-255m`), and **Hadopelagic Caldera Ring** (`-320m..-520m`); ride or anchor against **12–20 m/s Thermocline Shear Currents**, skim **Toxic Brine Pools** (`18 DPS` corrosive basins with shimmering halocline shaders & `5×` rim relics), and scan **8 physical Wreck SOS Beacons** to unlock the **16-entry Black-Box Codex**.
- **Counter-Pulse Parry, Physics Harpoon Combos, Overdrive Surge & Mag-Lock:** Deflect gold-telegraphed beams, rams, and leech drains with a `242ms` **Counter-Pulse Hydro-Parry** (`X` / `MB4`, `+55` Resonance burst, `+22` Capacitor refund, `75ms` hit-stop); whip enemies into mines/walls or tow unstable reactor canisters via **Harpoon Combos**; anchor to seabed/wrecks with **Seabed Mag-Lock** (`Z` / `L3`, `85%` current/vortex resistance & `-45%` recoil bloom); and unleash frame-unique **Overdrive Surges** (`V` / `R3`).
- **Expanded Neural 3D Enemy Roster & 2nd Apex Boss:**
  - **AEGIS KRAKEN-CORE** (`boss_kraken_core.glb`) — 3-phase Dredge-Carrier AI War-Machine featuring 3 breakable Thermal Cooling Pylons, rotating crimson unblockable Containment Laser Grid, radial Magnetic Sea-Mine volleys, and Reactor Overload Rush with `2.2×` Exposed Core kills.
  - **Leech-Swarmer** (`enemy_leech_swarmer.glb`) — Fast capacitor-draining pack hunter shattered instantly by Counter-Pulse Parry.
  - **Shield-Tender Drone** (`enemy_shield_tender.glb`) — Projects a `+40%` damage-reduction tether beam onto elites and bosses (broken by focus fire or EMP).
- **Zero-Interruption Diegetic Radio & 5-Stem Acoustic Ecology:** Organic `VALKYRIE-ACTUAL` & `HADAL INTERCEPT` non-blocking radio dispatches, biome hydrophone beds (snapping-shrimp coral crackle, dreadnought bulkhead groans, trench infrasound swells), crush-stress rivet-pops, and a **5th adaptive music stem** (*Extraction Panic / Relic Resonance*).
- **Tactical UI/UX, 60s Reef Onboarding & Accessibility Suite:** Live skippable **60-Second Reef Onboarding** (`TRAINING DIVE`), **4-Way Quick-Ping Radial Wheel** (`G` / `MMB` / D-Pad: *Attack / Relic / Regroup / Extract* commanding AI wingmen & syncing online), **Colorblind Palette Presets** (Deuteranopia / Protanopia / Tritanopia + redundant shapes), Motion Blur / Fog Relief / FOV / Shake / Subtitles / HUD Scale (`85%–115%`), paginated **16-entry Codex** (`0px` overflow at `720p`), and zero-overlap `390×844` 12-button mobile portrait touch controls.
- **Performance & Streaming Engineering:** Strictly **`< 12.0 MB` critical boot transfer** (`11.38 MB` measured) with depth-proximity lazy biome streaming, `79.67 MB` total `assets/` (`<= 85 MB`), and an **87.8% active triangle LOD cut** (`3.01M → 366K` desktop at `170+ FPS` / `8.7 ms` p95, `200K` mobile `390×844`).

---

## Expedition Operations (6 Playable Modes)

1. **OP 01 · REEF RECLAMATION** (`-16m` to `-140m` Sunlit Coral Shelf & Kelp Cathedral) — Crack black-box vaults, collect depth relics, and extract `1,800` salvage.
2. **OP 02 · GRAVEYARD PURGE** (`-145m` to `-265m` Dreadnought Wrecks & Basalt Canyons) — Clear chained Magnetic Sea-Mines, ride canyon slipstreams, and bank `2,600` salvage.
3. **OP 03 · PROJECT CHARYBDIS** (`-320m` to `-540m` Hadal Hydrothermal Trench) — Survive crush pressure & Toxic Brine Pools, shatter Charybdis Leviathan's weak nodes across 3 phases, and bank `3,200` salvage.
4. **OP 04 · 4P APEX BOSS RAID** (`op_4_apex_boss_raid`) — Co-op dual-boss gauntlet requiring kills on BOTH **AEGIS KRAKEN-CORE** and **Charybdis Leviathan**.
5. **ENDLESS · ABYSSAL SURGE** — Uncapped high-score deepwater extraction with escalating threat tiers every `1,500` salvage and persistent personal best tracking.
6. **2v2 · SYNDICATE CLASH (PvPvE)** — Pelagic Union (Alpha) vs. Hadal Cartel (Bravo) race to `2,500` salvage with contestable vaults, acoustic pings, and rival mech ambushes.

### 3 Diver-Mech Frames, 6 Signature Modules & 4 Liveries
- **PELAGIC-01 BREAKER** (Vanguard Skirmisher) — Twin Cavitation Autocannon, Breach Harpoon, Homing Torpedoes, *Hyper-Cavitation Barrage* Overdrive.
- **GOLIATH-04 DREADNOUGHT** (Abyssal Juggernaut) — Thermal Plasma Cutter, Tow-Harpoon, Depth-Charge Mortar, 360° Shock-Pulse, *Aegis Reactor Shield* Overdrive.
- **SPECTER-07 HUNTER** (Stealth Recon) — Rail Flechette, EMP Torpedo, Acoustic Decoy, *Abyssal Phase-Shift Overclock* Overdrive.

---

## Controls

| Action | Keyboard / Mouse | Gamepad |
|---|---|---|
| Surge / Strafe | `W A S D` | Left Stick |
| Ascend / Dive | `Space` / `Ctrl` (`C`) | `Y` / `B` |
| Hydro-Boost & Hydro-Graze | `Shift` | `A` |
| Aim / Look | Mouse (Opt-In Pointer Lock in Access) | Right Stick |
| Primary Weapon | `LMB` (`J`) | `RT` |
| Harpoon Anchor / Breach Rip / Slam | `RMB` (Hold to Reel, `R` Slingshot Release) | `LT` |
| Counter-Pulse Hydro-Parry | `X` / `MB4` | `LB + RB` |
| Seabed Mag-Lock Anchor | `Z` | `L3` |
| Overdrive Surge | `V` | `R3` |
| Quick-Ping Tactical Wheel | `G` / `MMB` | D-Pad |
| Field Augment Draft Pick | `1` / `2` / `3` | D-Pad / Click |
| Active Sonar / Decoy | `Q` | `LB` |
| Ordnance / Shock-Pulse | `E` | `RB` |
| Vault Crack / Lift-Bag / SOS Scan / Ally Reboot | `F` | `X` |
| Shoulder Floodlights / Mood Cycle / Pause | `L` / `T` / `Esc` | — |

Mobile portrait (`390×844`) automatically enables responsive dual-stick + 12-button (`48×48px`) zero-overlap touch controls (`UP/DN`, `Q/E`, `PRY/PNG/LCK/OVR`, `HRP/FIR/ACT/BST`).

---

## Hardened Serverless Online Multiplayer

Open **ONLINE ROOM** to host a 4-character Room Code (`HOST & COPY`) or copy a 1-click **Invite Link** (`?room=CODE&mode=...&op=...`) supporting **1–4P Co-op PvE**, **2v2 PvPvE**, and **4P Apex Boss Raid**:
- **Multi-STUN + Pluggable TURN Relay:** Built-in Google/Cloudflare/STUNProtocol ICE servers plus configurable custom TURN relay (via URL `?turn=...`, Online Room drawer, or `localStorage`) and live ICE Transport Status Pill (`LOCAL TAB` | `DIRECT P2P` | `RELAYED TURN`).
- **Mid-Dive Drop-In & Catch-Up Sync:** Joining `?room=CODE` mid-dive automatically syncs salvage, Depth Relics, Field Augments, SOS Beacons, Quick-Pings, and boss phases/pylons.
- **150ms Rewind Lag Compensation & Host Failover:** 10-tick host rewind ring buffer for hits/parries plus automatic graceful (`beforeunload`/`pagehide`) and `7.5s` timeout host promotion preserving full match state.

---

## Running Locally & Full 4-Gate Verification

Serve the workspace over any static HTTP server (ES modules require HTTP/HTTPS, not `file://`):

```bash
npx http-server -p 4173
# Open http://localhost:4173
```

Run the deterministic unit test suite (`132/132` tests):

```bash
node --test tests/*.test.mjs
```

Run the full v2.0 4-gate adversarial QA suite (Static/Manifest + 100-Episode Balance Bots + Live Chromium Boot/Perf/Mobile/30-FPS Video + Live 2-Tab Multiplayer Sync & Failover):

```bash
node tools/qa_v2_full_suite.mjs --all
```

---

## Project Architecture

- `src/sim/` — Pure zero-DOM deterministic 60 Hz simulation (`constants.mjs`, `world_gen.mjs`, `physics.mjs`, `combat.mjs`, `enemies.mjs`, `sim_step.mjs`, `prng.mjs`, `v2_augments.mjs`, `v2_parry_combos.mjs`, `v2_landmarks_hazards.mjs`, `v2_boss_kraken.mjs`).
- `src/app/` — Modular browser orchestration (`asset_loader.mjs`, `input_controller.mjs`, `camera_controller.mjs`, `visual_sync.mjs`, `lookdev_stage.mjs`, `qa_bridge.mjs`, `v2_radio_director.mjs`).
- `src/rendering/` — Beer-Lambert optics, Voronoi caustics, SDF active sonar, Brine-Pool Halocline shader, Thermocline Shear ribbons, reactive bioluminescence, volumetric floodlights, and pooled VFX (`underwater_shader.mjs`, `ocean_vfx.mjs`, `v2_biolum_hazards.mjs`).
- `src/world/` — 512m Floating Origin, 4-ring Quadtree Web Worker terrain streamer with desktop/mobile LOD profiles, Hero Landmarks, botanical flora, schooling reef fish, and pulsing jellyfish (`ocean_chunk_manager.mjs`, `ocean_chunk_worker.mjs`, `ocean_flora_kit.mjs`, `v2_hero_landmarks.mjs`).
- `src/audio/` — Web Audio procedural acoustic ecology with biome hydrophone beds, depth-LPF sweep, 3D HRTF sonar echoes, priority impact ducking, and 5-stem adaptive score (`underwater_audio.mjs`, `v2_acoustic_ecology.mjs`).
- `src/net/` — Hardened serverless WebRTC / TURN / BroadcastChannel netcode with 150ms rewind lag-comp, mid-dive catch-up, and host migration (`room_netcode.mjs`, `v2_lag_comp_ice.mjs`).
- `src/ui/` — Asymmetric tactical left-blade menus, ≤18% corner HUD, diegetic reticle rings, Field Augment draft, Quick-Ping wheel, 60s Reef Onboarding, Colorblind/Comfort suite, and zero-overlap mobile touch overlay (`ironreef_ui.mjs`, `v2_tactical_overlays.mjs`, `v2_onboarding_tour.mjs`).
- `assets/` — 24 Draco-compressed `.glb` models, 15 PBR seabed/hull textures, 3 curved vista backdrops, 10 botanical/fauna sprites, 4 painted portraits, and 6 reference plates (`79.67 MB` total).
