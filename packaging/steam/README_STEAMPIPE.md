# SteamPipe & Steam Cloud Packaging Guide (Ironreef v5.0)

Ready-to-use Valve SteamPipe packaging templates for when **Ironreef: Deepwater Mech-Breaker** transitions from public GitHub Pages demo to commercial Steam / Steam Deck release.

## Pre-Upload Checklist
1. Build production bundle: `npm ci --ignore-scripts` -> `npm test` -> `npm run build`.
2. Verify zero legacy Hunyuan3D assets and zero `.blend` files (`validate_blender_manifest.py --workspace . --license-mode commercial_public`).
3. Wrap `dist/` with your desktop shell (Tauri v2 or Electron hardened build) into `dist/` or update `ContentRoot` in `app_build.vdf` / `depot_win64.vdf`.
4. Replace placeholder `AppID` `"0"` and `DepotID` `"1"` with your real Steamworks IDs.
5. **Steam Auto-Cloud Rule (Critical for Steam Deck):**
   Configure Auto-Cloud to sync **only** `{64BitSteamID}` save/profile progression (`ironreef_profile_v5.json` + `.bak`). **Never** sync `video_settings.ini` or local graphics/resolution preferences so 4K desktop configs never crash a `1280x800` Steam Deck boot.
6. Upload to `staging-qa` first:
   ```powershell
   steamcmd +login <builder_account> +run_app_build packaging\steam\app_build.vdf +quit
   ```
   Verify all 4 Steam Deck Verified pillars (`1280x800`, `>= 12px` text, full gamepad nav + OSK, zero mouse launcher) before promoting `staging-qa` -> `cert-rc` -> `default`.
