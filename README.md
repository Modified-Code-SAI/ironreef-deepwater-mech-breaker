# IRONREEF: Deepwater Mech-Breaker (v3.0 Abyssal Descent)

**IRONREEF** is an underwater 6-DOF armored diver-mech extraction-action game built on Three.js (WebGL2/WebGPU), deterministic 60 Hz hydrodynamic physics, **25 neural-sculpted Draco `.glb` assets** (`80.65 MB` / `<= 100 MB` Desktop-First budget), reactive Beer-Lambert & Desktop-First High-Fidelity depth optics, a **6-stem procedural underwater audio studio**, and **hardened serverless WebRTC / TURN / BroadcastChannel multiplayer** with 150ms rewind lag compensation, mid-dive drop-in sync, and host failover.

Play live on GitHub Pages: **[https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/](https://modified-code-sai.github.io/ironreef-deepwater-mech-breaker/)**

---

## v3.0 Abyssal Descent Highlights (9.21/10 Studio Director QA)

- **Tiered Deep-Dive Extraction & Physical Dive-Bell Gates (`prop_dive_bell.glb`):** Push deeper across three stepped abyssal shelves (**Shelf I · Sunlit Coral Shelf** `0..-125m`, **Shelf II · Dreadnought Drop-Off** `-125..-285m`, **Shelf III · Hadal Caldera** `-285..-540m`). At seabed-anchored **Dive-Bell Extraction Gates** (`~-112m / -265m / -410m`), cast a 1–4P squad vote to either **Bank** (`28s` pressurized ascent holdout banking unbanked cargo at `1.25× / 1.45× / 1.65×` and purifying Cursed Relics) or **Descend** (`+35%` hull & capacitor repair, immediate 3-card **Field Augment** draft, escalated shelf & relic multipliers, and mutated Depth-Tier Elite defenders).
- **Cursed `1×–6×` Relics & Risk-Reward Combat Synergies:** Carry high-multiplier relics (**Shallow Core `1.0×` → Twilight Relic `2.5×` → Abyssal Heart `4.0×` → Hadal Singularity `6.0×`**) that emit an escalating acoustic heat beacon (`+25%..55%`), capacitor drag (`-8%..15%`), and Elite aggro (`+18%..62%`) while converting Curse Stacks into bonus **Resonance bursts on Counter-Pulse Parry** and **Capacitor/Overdrive siphon on Harpoon Breach Rip kills**.
- **Bathysphere Glass-Blade Command Dock & Title Quick-Room Strip:** Live-3D Sunlit Coral-Canyon & Dry-Dock showcase paired with a chamfered obsidian Glass-Blade left dock (`DEPLOY DIVE`, inline 6-Operation Briefing Card with prev/next cycling & best rank, `MECH BAY` with paginated 16-entry Black-Box Codex at `0px` overflow, `ONLINE ROOM`, `OPTIONS`, `TRAINING DIVE`, and an integrated **Quick-Room Strip** with 4-char code, `[CO-OP]`/`[2V2]` pills, and 1-click `[HOST/COPY]` invite links). Responsive `390×844` mobile portrait docks along the bottom safe zone with zero hero mech overlap.
- **Stepped Abyssal Trench Basin & Organic Flora Colonies:** Terraced shelf bathymetry (`sampleTrenchShelfTier`) with cross-shelf sonar-beacon sightline shafts, organic clustered deep-trench flora & pulsing jellyfish colonies, seabed-conformed Toxic Brine Pools, and zero flat `RingGeometry` ground discs (replaced by soft-edge Fresnel volumetric fields & diegetic stagger sparks).
- **Desktop-First High-Fidelity Optics & Calibrated PBR:** `2048×2048` stabilized desktop sun shadows, enriched Beer-Lambert volumetric god-rays & `3200K` tungsten floodlight dust shafts, and micro-wear PBR roughness/normal calibration (`168 FPS`, `8.0 ms` p95 at `1280×720`; `10.93 MB` boot transfer `< 12 MB`; `242K` tris `<= 250K` on mobile `390×844`).
- **6-Stem Hydrophone Audio Studio & Tactile Dry-Cockpit UI Foley:** Adds the **6th adaptive music stem** (*Deep-Shelf Pressure Ostinato* — D-Phrygian pulsing arpeggio & brass dyad swell bridging Twilight wrecks, Dive-Bell holdouts, and Hadal bosses), Wet Exterior Dive-Bell hydraulic lock + Cursed Relic sub-harmonic resonance hum + Gold Parryable vs. Crimson Unblockable Elite telegraph chirps, and ultra-crisp Dry Cockpit Glass-Blade UI foley.
- **Acoustic Pack-Tactics AI & Depth-Tier Elite Mutators:** Mutated elites (`Overcharged Capacitor` gold-parryable, `Brine Carapace` crimson-unblockable `+25%` DR, `Sonar Jammer` crimson-unblockable lock-on disruptor) coordinate flanking Manta arcs, Shield-Tender triage tethers, and acoustic-heat ambushes on Dive-Bells & Cursed Relic carriers, while AI wingmen escort cursed carriers, honor 4-way Quick-Pings, and rally/vote at Dive-Bells.
- **Core-6 Streamlined Kinetic HUD (`6.1%` coverage, `17` words, `0` emojis):** Compact Core-6 SVG Ability Dock (`LMB/RMB/Q/E/X/V` + contextual `MAG`/`RIP` badges), Shelf & Cursed Relic pill (`SHELF I/II/III` + `1.0X..6.0X` + `[F] BANK/DESCEND`), center SVG lock-on diamond with stagger/parry/overdrive arcs, and zero-overlap mobile portrait touch controls.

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
| Harpoon Anchor / Contextual Breach Rip / Slam | `RMB` (Hold to Reel, `R` Release) | `LT` |
| Counter-Pulse Hydro-Parry | `X` / `MB4` | `LB + RB` |
| Seabed Mag-Lock Anchor (Toggle / Contextual) | `Z` (or fire stationary near seabed) | `L3` |
| Overdrive Surge | `V` | `R3` |
| Quick-Ping Tactical Wheel | `G` / `MMB` | D-Pad |
| Field Augment Draft Pick | `1` / `2` / `3` | D-Pad / Click |
| Active Sonar / Decoy | `Q` | `LB` |
| Ordnance / Shock-Pulse | `E` | `RB` |
| Dive-Bell (`Tap` Auto / `Hold 0.4s` Descend / `B` Bank) & Vault / SOS / Reboot | `F` / `B` | `X` |
| Shoulder Floodlights / Mood Cycle / Pause | `L` / `T` / `Esc` | — |

Mobile portrait (`390×844`) automatically hides the desktop keyboard skill dock and enables a sleek translucent 2-row zero-overlap touch cluster (`0 px²` overlap) with centered portrait framing.

---

## Hardened Serverless Online Multiplayer

Host or join straight from the Title **Quick-Room Strip** or **ONLINE ROOM** with a 4-character Room Code or 1-click **Invite Link** (`?room=CODE&mode=...&op=...`) supporting **1–4P Co-op PvE**, **2v2 PvPvE**, and **4P Apex Boss Raid**:
- **Multi-STUN + Pluggable TURN Relay:** Built-in Google/Cloudflare/STUNProtocol ICE servers plus configurable custom TURN relay (via URL `?turn=...`, Online Room drawer, or `localStorage`) and live ICE Status Pill (`LOCAL TAB` | `DIRECT P2P` | `RELAYED TURN`).
- **Full v3.0 Mid-Dive Drop-In & Catch-Up Sync:** Joining `?room=CODE` mid-dive syncs Dive-Bell gate states, active Bank/Descend holdout progress, 2–4P squad votes, Cursed Relic ownership & stacks, shelf multipliers, Depth-Tier Elite mutators, Field Augments, SOS Beacons, Quick-Pings, and boss phases.
- **150ms Rewind Lag Compensation & Host Failover:** 10-tick host rewind ring buffer plus automatic graceful (`beforeunload`/`pagehide`) and `7.5s` timeout host promotion preserving full v3.0 match state (`0.005m` verified 2-tab position sync).

---

## Running Locally & Full 4-Gate Verification

Serve the workspace over any static HTTP server (ES modules require HTTP/HTTPS, not `file://`):

```bash
npx http-server -p 4173
# Open http://localhost:4173
```

Run the deterministic unit test suite (**164/164** passing tests):

```bash
node --test tests/*.test.mjs
```

Run the full v3.0 4-gate adversarial QA suite (Gate 1 Static/Manifest/All-Dir RingGeo + Gate 2 100v100 Balance & Restart + Gate 3 Desktop/Mobile/Fresh LookDev/30-FPS Video/Reference Parity + Gate 4 Live 2-Tab Multiplayer Sync & Failover):

```bash
node tools/qa_v3_full_suite.mjs --all
```

---

## Project Architecture

- `src/sim/` — Pure zero-DOM deterministic 60 Hz simulation (`constants.mjs`, `world_gen.mjs`, `physics.mjs`, `combat.mjs`, `enemies.mjs`, `sim_step.mjs`, `prng.mjs`, `v2_augments.mjs`, `v2_parry_combos.mjs`, `v2_landmarks_hazards.mjs`, `v2_boss_kraken.mjs`, `v3_tiered_extraction.mjs`, `v3_cursed_relics.mjs`, `v3_pack_ai.mjs`).
- `src/app/` — Modular browser orchestration (`asset_loader.mjs`, `input_controller.mjs`, `camera_controller.mjs`, `visual_sync.mjs`, `lookdev_stage.mjs`, `qa_bridge.mjs`, `v2_radio_director.mjs`, `v3_integration.mjs`).
- `src/rendering/` — Beer-Lambert optics, Desktop-First High-Fidelity tier & PBR calibration, Voronoi caustics, SDF active sonar, seabed-conformed Brine-Pool Halocline shader, Thermocline Shear ribbons, reactive bioluminescence, and soft-Fresnel combat VFX (`underwater_shader.mjs`, `ocean_vfx.mjs`, `v2_biolum_hazards.mjs`, `v3_desktop_optics.mjs`, `v3_combat_vfx_polish.mjs`).
- `src/world/` — 512m Floating Origin, 4-ring Quadtree Web Worker terrain streamer, Live-3D Sunlit Coral-Canyon Title Showcase Stage, physical Dive-Bell Trench Shelf visuals, organic flora colonies, Hero Landmarks, and schooling fauna (`ocean_chunk_manager.mjs`, `ocean_chunk_worker.mjs`, `ocean_flora_kit.mjs`, `v2_hero_landmarks.mjs`, `v3_title_stage.mjs`, `v3_trench_shelves.mjs`).
- `src/audio/` — 6-stem Web Audio procedural hydrophone studio with biome beds, depth-LPF sweep, 3D HRTF sonar echoes, priority impact ducking, Deep-Shelf Pressure Ostinato, Dive-Bell/Curse/Telegraph wet foley, and crisp Dry Cockpit Glass-Blade UI foley (`underwater_audio.mjs`, `v2_acoustic_ecology.mjs`, `v3_hydro_six_stem.mjs`).
- `src/net/` — Hardened serverless WebRTC / TURN / BroadcastChannel netcode with 150ms rewind lag-comp, v3 Dive-Bell/Cursed-Relic/Elite sync, Title Quick-Room invite links, mid-dive catch-up, and host migration (`room_netcode.mjs`, `v2_lag_comp_ice.mjs`, `v3_divebell_sync.mjs`).
- `src/ui/` — Bathysphere Glass-Blade Command Dock, Quick-Room Strip, Core-6 corner HUD (`6.1%` coverage, `0` emojis), Shelf & Cursed Relic rail, Field Augment draft, Quick-Ping wheel, 60s Reef Onboarding, Colorblind/Comfort suite, and zero-overlap mobile touch overlay (`ironreef_ui.mjs`, `v2_tactical_overlays.mjs`, `v2_onboarding_tour.mjs`, `v3_menu_styles.mjs`, `v3_menu_dock.mjs`, `v3_hud_reticle.mjs`).
- `assets/` — 25 Draco-compressed `.glb` models (including `prop_dive_bell.glb`), 15 PBR seabed/hull textures, 3 curved vista backdrops, 10 botanical/fauna sprites, 4 painted portraits, and 6 reference plates (`80.65 MB` total / `<= 100 MB` budget).
