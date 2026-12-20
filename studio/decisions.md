# Ironreef v5.0 — Architectural & Studio Decisions Log (`decisions.md`)

Chronological "Why X, NOT Y" decision record anchored to disk so context compaction never loses engineering rationale.

## 2026-12-19 — Commercial & Legal Baseline
- **Decision:** Replace all 25 legacy Hunyuan3D `.glb` assets with **MIT Microsoft TRELLIS (`run_multi_image`) + Blender 5.2.4 LTS `BVHTree` `dot(N,V)^6` 2K PBR+Emissive** across 3 waves (`commercial_public` mode).
  - **Why NOT keep Hunyuan3D:** Tencent Hunyuan3D community license excludes commercial distribution in the EU, UK, and South Korea, enforces a 1M MAU cap, and fails commercial public-repo provenance checks. Additionally, boss clay turntables (`boss_kraken_core`, `boss_charybdis_leviathan`) exhibited melted single-view geometry.
- **Decision:** Add an **All Rights Reserved (Play-Only Source-Available)** `LICENSE` + `THIRD_PARTY_NOTICES.md` while the repository stays public on GitHub Pages for friends.
  - **Why NOT MIT-license Ironreef itself:** User plans to potentially flip the repo private and sell Ironreef commercially later; reserving original IP rights prevents strangers from legally cloning and monetizing the game today while keeping third-party licenses transparent.
- **Decision:** Pin exact **`three@0.187.0`**, **`vite@8.4.4`**, and self-hosted `@fontsource/orbitron` + `@fontsource/chakra-petch` (`5.3.1`), vendoring Draco/Basis/Meshopt decoders under `public/decoders/`.
  - **Why NOT keep CDN `<script type="importmap">` (`three@0.170.0`) & Google Fonts links:** Eliminates runtime external CDN/privacy dependencies, unlocks WebGPU/TSL + `AgXToneMapping` + `RenderPipeline` MRT bloom, guarantees reproducible `npm ci --ignore-scripts` builds, and keeps offline Steam builds 100% self-contained.
- **Decision:** Keep `video_settings.ini` explicitly **outside Steam Auto-Cloud** in `packaging/steam/` templates.
  - **Why NOT sync display settings in Auto-Cloud:** Syncing 4K desktop resolution/graphics presets to a `1280x800` Steam Deck causes first-boot crashes and illegible scaling.
- **Decision:** Retain zero-cost WebRTC P2P (`?room=XXXX` invite links) + BroadcastChannel local fast-path for public GitHub Pages now, while adding a zero-GC binary `ArrayBuffer`/`DataView` wire codec and a turnkey Cloudflare Workers + Durable Objects (`partyserver`) commercial relay stub (`server/ironreef-room-worker.mjs`).
  - **Why NOT Hathora or hosted `partykit.io`:** Both shut down in 2026 (Hathora May 5, 2026; hosted `partykit.io` Oct 23, 2026). Open-source `partyserver` with WebSocket Hibernation cuts 100 idle lobbies to `~$20.65/mo`.
- **Decision:** Use Paid `GEMINI_API_KEY` (`v1beta`) for `lyria-4` 4-stem adaptive `.ogg`/`.wav` music, `gemini-3.8-flash-tts` acted voiceover, and 4K Nano Banana 3/2.1 turnarounds (user confirmed A1).
  - **Why NOT `.mp3` loops:** MP3 frame padding injects audible click seams at loop boundaries.
- **Decision:** Pin all `.github/workflows/deploy-pages.yml` actions to **full 40-char commit SHAs** and run `npm ci --ignore-scripts` + unit tests + `.blend` ban + `vite build` before Pages deploy.
  - **Why NOT `@v4`/`@v5` floating tags:** Protects CI from supply-chain tag-move hijacks (`Shai-Hulud` class attacks).
