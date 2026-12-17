# IRONREEF: Deepwater Mech-Breaker

**IRONREEF** is an underwater 6-DOF armored diver-mech extraction-action game built on Three.js (WebGL2/WebGPU), deterministic 60 Hz hydrodynamic physics, 21 neural-sculpted Draco `.glb` assets, procedural Beer-Lambert depth optics, 4-stem adaptive underwater audio, and serverless WebRTC / BroadcastChannel multiplayer.

---

## Core Gameplay & Full-Game Content

### 5 Playable Expedition Operations
1. **OP 01 · REEF RECLAMATION** (`-16m` to `-140m` Sunlit Coral Shelf & Kelp Forest) — Crack submerged Aegis black-box vaults, hold Surface Lift-Bag extraction zones, and bank `2,200` salvage.
2. **OP 02 · DREADNOUGHT GRAVEYARD** (`-145m` to `-265m` Sunken Warship Wrecks & Basalt Canyons) — Clear chained Magnetic Sea-Mines, ride 16 m/s canyon slipstreams, defeat armored Dredge-Walkers, and extract `2,800` salvage.
3. **OP 03 · CHARYBDIS ABYSS** (`-320m` to `-540m` Hydrothermal Trench) — Dive under lethal crush-depth pressure, shatter Charybdis Leviathan's bioluminescent weak nodes across 3 boss phases, anchor harpoons during its Phase-2 Maelstrom Vortex, and claim `3,200` salvage + Leviathan kill.
4. **ENDLESS · ABYSSAL SURGE** — Uncapped high-score deepwater extraction with escalating threat tiers every `1,500` salvage banked and persistent personal best tracking.
5. **2v2 · SYNDICATE CLASH (PvPvE)** — Pelagic Union (Alpha) vs. Hadal Cartel (Bravo) race to `2,500` salvage with contestable vaults, acoustic pings, and rival mech ambushes.

### 3 Playable Diver-Mech Frames, 6 Signature Modules & 4 Liveries
- **PELAGIC-01 BREAKER** (Vanguard Skirmisher) — Twin Cavitation Autocannon, Breach Harpoon, Homing Torpedoes. Modules: *Cavitation Overclock* | *Breach Siphon Rig*.
- **GOLIATH-04 DREADNOUGHT** (Abyssal Juggernaut) — Plasma Lance, Depth Mortar, 360° Shock-Pulse. Modules: *Thermal Slag Cores* | *Aegis Bulwark Plating*.
- **SPECTER-07 HUNTER** (Stealth Recon) — Rail Flechette, EMP Torpedo, Acoustic Decoy. Modules: *Phase Decoy Capacitor* | *Hunter Rail Capacitor*.
- **Live Mech Liveries** — *Pelagic Cobalt*, *Abyssal Obsidian*, *Hadal Crimson*, and *Imperial Gold* (auto-unlocked on OP 03 Victory or purchasable with Salvage).
- **Persistent Progression** — 3 four-tier upgrade tracks (*Pressure Hull*, *Cavitation Jets*, *Resonance Winch*), 3 selectable Expedition Contracts, Pilot Ranks I–X, Graded Post-Match Debrief (`S / A / B / C`), and an 8-entry decryptable Black-Box Codex.

---

## Controls

| Action | Keyboard / Mouse | Gamepad |
|---|---|---|
| Surge / Strafe | `W A S D` | Left Stick |
| Ascend / Dive | `Space` / `Ctrl` (`C`) | `Y` / `B` |
| Hydro-Boost & Hydro-Graze | `Shift` | `A` |
| Aim / Look | Mouse (Opt-In Pointer Lock in Access) | Right Stick |
| Primary Weapon | `LMB` (`J`) | `RT` |
| Harpoon Anchor / Breach Rip | `RMB` (Hold to Reel, `R` Slingshot Release) | `LT` |
| Active Sonar / Decoy | `Q` | `LB` |
| Ordnance / Shock-Pulse | `E` | `RB` |
| Vault Crack / Lift-Bag / Ally Reboot | `F` | `X` |
| Shoulder Floodlights | `L` | — |
| Cycle Ocean Lighting Mood | `T` | — |
| Pause / Options / Controls | `Esc` | — |

Mobile portrait (`390×844`) automatically enables responsive dual-stick + 6-button touch controls.

---

## Online Multiplayer (Zero Backend Required)

Open **ONLINE ROOM** to host a 4-character Room Code (`HOST & COPY`) or copy a 1-click **Invite Link** (`?room=CODE&mode=...&op=...`). Clients connect via dual-channel WebRTC DataChannels (PeerJS) with seamless same-origin `BroadcastChannel` local multi-tab play, 20 Hz snapshots, 100 ms Cubic Hermite / Quaternion Slerp interpolation, AI wingman fill, and automatic host migration on disconnect.

---

## Running Locally & Verification

Serve the project root over any static HTTP server (ES modules require HTTP/HTTPS, not `file://`):

```bash
npx http-server -p 4173
# Open http://localhost:4173
```

Run the full deterministic simulation, balance, netcode, and UI verification suite:

```bash
node --test tests/*.test.mjs
```

---

## Project Architecture

- `src/sim/` — Pure zero-DOM deterministic 60 Hz simulation (`constants.mjs`, `world_gen.mjs`, `physics.mjs`, `combat.mjs`, `enemies.mjs`, `sim_step.mjs`, `prng.mjs`).
- `src/app/` — Modular browser integration (`asset_loader.mjs`, `input_controller.mjs`, `camera_controller.mjs`, `visual_sync.mjs`, `lookdev_stage.mjs`, `qa_bridge.mjs`).
- `src/rendering/` — Beer-Lambert underwater optics, Voronoi caustics, SDF active sonar, volumetric god rays, refraction shockwaves, velocity sparks, dorsal thruster plumes, and pooled tactical VFX (`underwater_shader.mjs`, `ocean_vfx.mjs`).
- `src/world/` — 512m Floating Origin manager, 4-ring Quadtree Web Worker terrain streamer, multi-biome PBR splatting, botanical flora, schooling reef fish, and pulsing jellyfish.
- `src/audio/` — Web Audio procedural studio with depth-coupled lowpass sweep, 3D HRTF sonar echoes, priority impact ducking, and 4-stem adaptive deep-ocean score.
- `src/net/` — Serverless WebRTC / BroadcastChannel room netcode with host migration.
- `src/ui/` — Asymmetric tactical left-blade menus, ≤18% coverage corner HUD, dynamic crosshair/hitmarkers, pooled floating damage numbers, and responsive touch controls.
- `assets/` — 21 Draco-compressed `.glb` models, 15 PBR seabed/hull textures, 3 curved vista backdrops, 10 botanical/fauna sprites, 4 painted portraits, and 6 reference plates.
