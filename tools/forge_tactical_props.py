#!/usr/bin/env python3
"""Ironreef: Deepwater Mech-Breaker — Headless Blender 5.2 Tactical Prop Forge.

Normalizes raw Hunyuan3D-2 textured `.glb` meshes from `%TEMP%\\ironreef_tactical_forge\\raw\\`
into game-ready, Draco-compressed glTF 2.0 `.glb` props under `assets/models/`:
  - prop_lift_bag_rig.glb
  - prop_magnetic_sea_mine.glb
  - prop_salvage_canister.glb
  - prop_acoustic_decoy.glb
  - prop_salvage_beacon.glb (upgraded weathered industrial Black-Box Vault)

Bakes gentle raytraced vertex crevice AO (`COLOR_0`), builds hidden `UCX_` collision
proxies, exports Draco `.glb` with embedded PBR maps, and renders 4-angle gray-clay
turntable QA proofs under `.agents/qa_captures/`. NEVER writes `.blend` files.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

import bpy

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
TOOLS_DIR = Path(__file__).resolve().parent
for p in (SKILL_SCRIPTS, TOOLS_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import blender_asset_kit as kit  # noqa: E402
import forge_world_assets as world_forge  # noqa: E402

kit.bpy = bpy

PROJECT_ROOT = TOOLS_DIR.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
QA_CAPTURES_DIR = PROJECT_ROOT / ".agents" / "qa_captures"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_tactical_forge"
DEFAULT_RAW_DIR = TEMP_ROOT / "raw"

TACTICAL_PROP_SPECS: dict[str, dict] = {
    "prop_lift_bag_rig": {
        "dims": (2.2, 3.6, 2.2),
        "target_tris": 7200,
        "tex_size": 1024,
        "roughness_bias": 0.56,
        "metallic_bias": 0.28,
        "emissive_mode": "cyan_anemone",
        "emissive_strength": 2.6,
        "align_axis": "none",
        "yaw_deg": 0.0,
        "hero_collider": "single",
        "ao_distance": 0.55,
    },
    "prop_magnetic_sea_mine": {
        "dims": (2.4, 2.6, 2.4),
        "target_tris": 7400,
        "tex_size": 1024,
        "roughness_bias": 0.54,
        "metallic_bias": 0.62,
        "emissive_mode": "magma_only",
        "emissive_strength": 3.4,
        "align_axis": "none",
        "yaw_deg": 0.0,
        "hero_collider": "single",
        "ao_distance": 0.48,
    },
    "prop_salvage_canister": {
        "dims": (1.25, 1.85, 1.25),
        "target_tris": 5800,
        "tex_size": 512,
        "roughness_bias": 0.44,
        "metallic_bias": 0.65,
        "emissive_mode": "magma_only",
        "emissive_strength": 3.0,
        "align_axis": "none",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.35,
    },
    "prop_acoustic_decoy": {
        "dims": (1.35, 2.35, 1.35),
        "target_tris": 5600,
        "tex_size": 512,
        "roughness_bias": 0.42,
        "metallic_bias": 0.68,
        "emissive_mode": "cyan_reactor",
        "emissive_strength": 3.2,
        "align_axis": "none",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.35,
    },
    "prop_salvage_beacon": {
        "dims": (2.6, 2.5, 2.6),
        "target_tris": 8800,
        "tex_size": 1024,
        "roughness_bias": 0.56,
        "metallic_bias": 0.52,
        "emissive_mode": "cyan_reactor",
        "emissive_strength": 3.5,
        "align_axis": "none",
        "yaw_deg": 0.0,
        "hero_collider": "single",
        "ao_distance": 0.55,
    },
}


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Ironreef Tactical Prop Blender Forge")
    parser.add_argument("--raw-dir", default=str(DEFAULT_RAW_DIR))
    parser.add_argument("--only", default="")
    parser.add_argument("--skip-clay", action="store_true")
    return parser.parse_args(argv)


def main():
    args = parse_args()
    raw_dir = Path(args.raw_dir)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    QA_CAPTURES_DIR.mkdir(parents=True, exist_ok=True)

    ids = [s.strip() for s in args.only.split(",") if s.strip()] if args.only else list(TACTICAL_PROP_SPECS.keys())
    summary = {}

    for asset_id in ids:
        spec = TACTICAL_PROP_SPECS.get(asset_id)
        if not spec:
            print(f"[SKIP] Unknown prop id: {asset_id}", flush=True)
            continue
        raw_glb = raw_dir / f"{asset_id}.glb"
        if not raw_glb.exists():
            print(f"[SKIP] Missing raw GLB: {raw_glb}", flush=True)
            continue

        out_glb = MODELS_DIR / f"{asset_id}.glb"
        kit.reset_clean_scene()
        print(f"\n=== Forging neural tactical prop {asset_id} (dims={spec['dims']}, tris={spec['target_tris']}) ===", flush=True)
        mesh_obj = world_forge.clean_and_normalize_neural_mesh(raw_glb, asset_id, spec)
        world_forge.enhance_world_pbr_textures(mesh_obj, asset_id, spec)
        ao_info = world_forge.bake_gentle_vertex_crevice_ao(
            mesh_obj, ao_rays=14, ao_distance=float(spec["ao_distance"]), min_shade=0.70
        )
        world_forge.attach_ucx_colliders(mesh_obj, asset_id, spec.get("hero_collider", "none"))
        world_forge.export_world_glb(out_glb, image_format="AUTO")

        metrics = world_forge.inspect_glb_metrics(out_glb)
        metrics["ao_bake"] = ao_info

        if not args.skip_clay:
            clay_png = QA_CAPTURES_DIR / f"{asset_id}_clay_turntable.png"
            kit.render_clay_turntable_qa(str(out_glb.resolve()), str(clay_png))
            metrics["clay_turntable"] = str(clay_png)
            prev_png = QA_CAPTURES_DIR / f"{asset_id}_textured_4view.png"
            world_forge.render_4view_textured_preview(out_glb, prev_png, panel_size=384)
            metrics["textured_preview"] = str(prev_png)

        summary[asset_id] = metrics
        print(f"[EXPORTED] {out_glb.name} -> {json.dumps(metrics)}", flush=True)

    summary_path = TEMP_ROOT / "tactical_forge_summary.json"
    summary_path.parent.mkdir(parents=True, exist_ok=True)
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("\n=== TACTICAL_FORGE_SUMMARY_JSON ===")
    print(json.dumps(summary, indent=2), flush=True)


if __name__ == "__main__":
    main()
