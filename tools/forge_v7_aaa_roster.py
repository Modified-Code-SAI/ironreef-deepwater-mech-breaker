#!/usr/bin/env python3
"""Ironreef v7.0 — Serialized AAA Non-Playable Roster Foundry (design-game / 3d-forge).

STRICT PLAYABLE MECH FREEZE:
  Asserts SHA-256 byte-equality of all 3 frozen v6 playable mechs & portraits before and after runs.
  Uses C:\\Users\\austi\\.agents\\skills\\design-game\\scripts exclusively.
  All CUDA / Blender work runs strictly serialized behind C:\\GameDev\\.locks\\gpu.lock.
  All raw intermediates stay in %TEMP%\\ironreef_v7_foundry\\ (zero .blend files in workspace).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "assets" / "models"
PORTRAITS_DIR = ROOT / "assets" / "portraits"
TURNAROUNDS_DIR = ROOT / "assets" / "references" / "turnarounds"
QA_DIR = ROOT / ".agents" / "qa_captures"
SPLITS_ROOT = ROOT / ".agents" / "turnaround_splits_v7"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_v7_foundry"

SKILL_SCRIPTS = Path(r"C:\Users\austi\.agents\skills\design-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

from gpu_3d_backends import TRELLIS_MULTI_IMAGE_SUBPROCESS_CODE, evict_comfyui_if_awake  # noqa: E402
from local_image_to_3d import acquire_single_gpu_mutex  # noqa: E402
from split_turnaround_views import split_turnaround_sheet  # noqa: E402

TRELLIS_REPO = Path(r"C:\GameDev\apps\trellis")
TRELLIS_PY = TRELLIS_REPO / ".venv" / "Scripts" / "python.exe"
BLENDER_EXE = Path(r"C:\GameDev\apps\blender\blender.exe")
KTX_BIN_DIR = Path(r"C:\GameDev\apps\ktx")
GLTFPACK_BIN = shutil.which("gltfpack") or r"C:\Users\austi\AppData\Roaming\npm\gltfpack.CMD"
GLTF_TRANSFORM_BIN = shutil.which("gltf-transform") or r"C:\Users\austi\AppData\Roaming\npm\gltf-transform.CMD"
VALIDATOR = SKILL_SCRIPTS / "validate_blender_manifest.py"
PRECISION_BAKER = ROOT / "tools" / "v7_precision_bake.py"
KIT_BUILDER = ROOT / "tools" / "v7_hard_surface_and_creature_kits.py"

FROZEN_SHA256 = {
    "assets/models/mech_pelagic_breaker.glb": "5B5C834EDA4E6E2D4D22A5CD0FD24894B4F83312F2A76A3539FC7D8B03488F0B",
    "assets/models/mech_hadal_goliath.glb": "C2BB6B7EAFD0F5DF893EDEE68EC04B8022DBF5B34F04C1CE2C78B05660301B98",
    "assets/models/mech_siren_specter.glb": "079745934297560B45BDDA39BA9AA9805F388C4B65FD6783DE4B6771C43D830A",
    "assets/portraits/mech_breaker.png": "806DC0D1B9C11F19D51E8E1B6E59CF023A22CD05EC0FCBAB773E10EC3BAA9018",
    "assets/portraits/mech_goliath.png": "7792E0691259F5BCB2B8295B264F5890AB0D473A2C2A650C536CE4AD7402562D",
    "assets/portraits/mech_specter.png": "8DA43BEAA1477049124BD93DE0CD7662A6185F1C731C9A37716A75E8F625DBED",
}

ROSTER_SPECS = {
    # Certified Pilots
    "boss_charybdis_leviathan": {"mode": "trellis_creature", "length_y_m": 22.0, "target_faces": 15500, "tex_size": 2048, "yaw_deg": 0.0, "max_mb": 4.8, "skins": 1, "anims": 11, "portrait": "boss_charybdis.png", "clay": True},
    "enemy_dredge_walker": {"mode": "cad_hard_surface", "max_mb": 4.2, "skins": 1, "anims": 11, "clay": True},
    "prop_sunken_wreck": {"mode": "cad_hard_surface", "max_mb": 4.2, "skins": 0, "anims": 0, "clay": True},
    # Wave 1 — Remaining 5 Rigged Actors
    "boss_kraken_core": {"mode": "cad_hard_surface", "max_mb": 4.5, "skins": 1, "anims": 11, "rig_type": "kraken_core", "portrait": "boss_kraken.png", "clay": True},
    "enemy_manta_drone": {"mode": "trellis_mech_hybrid", "height_m": 1.85, "max_width": 5.8, "target_faces": 13000, "tex_size": 1024, "yaw_deg": 180.0, "max_mb": 3.2, "skins": 1, "anims": 11, "rig_type": "manta", "symmetry": "x", "clay": True},
    "enemy_siren_angler": {"mode": "trellis_creature", "height_m": 3.2, "target_faces": 12000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 3.2, "skins": 1, "anims": 11, "rig_type": "biped_angler", "symmetry": "none", "clay": True},
    "enemy_leech_swarmer": {"mode": "trellis_creature", "length_y_m": 3.4, "max_width": 2.6, "target_faces": 9000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.8, "skins": 1, "anims": 11, "rig_type": "leech_swarmer", "symmetry": "none", "clay": True},
    "enemy_shield_tender": {"mode": "trellis_mech_hybrid", "height_m": 3.4, "max_width": 3.6, "target_faces": 13000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 3.2, "skins": 1, "anims": 11, "rig_type": "shield_tender", "symmetry": "x", "clay": True},
    # Wave 2 — 6 Hero Landmarks / Interactables
    "prop_dive_bell": {"mode": "cad_hard_surface", "max_mb": 2.8, "skins": 0, "anims": 0, "clay": True},
    "prop_basalt_arch": {"mode": "trellis_prop_organic", "dims_xyz": "18.0,8.4,14.0", "target_faces": 9500, "max_tris": 24000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.8, "skins": 0, "anims": 0, "clay": True},
    "prop_coral_outcrop": {"mode": "trellis_prop_organic", "dims_xyz": "8.6,7.6,5.5", "target_faces": 8000, "max_tris": 22000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.0, "skins": 0, "anims": 0, "clay": True},
    "prop_hydrothermal_vent": {"mode": "trellis_prop_organic", "dims_xyz": "8.3,7.8,11.5", "target_faces": 9500, "max_tris": 24000, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.8, "skins": 0, "anims": 0, "clay": True},
    "prop_salvage_beacon": {"mode": "cad_hard_surface", "max_mb": 2.2, "skins": 0, "anims": 0, "clay": False},
    "prop_magnetic_sea_mine": {"mode": "cad_hard_surface", "max_mb": 2.2, "skins": 0, "anims": 0, "clay": False},
    # Wave 3 — 10 Tactical & Scatter Props
    "prop_harpoon_torpedo": {"mode": "trellis_prop_hard", "length_y_m": 2.40, "target_faces": 7000, "max_tris": 9500, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 1.8, "skins": 0, "anims": 0, "clay": False},
    "prop_lift_bag_rig": {"mode": "trellis_prop_hard", "height_m": 3.70, "target_faces": 8000, "max_tris": 11200, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.0, "skins": 0, "anims": 0, "clay": False},
    "prop_salvage_canister": {"mode": "trellis_prop_hard", "height_m": 1.90, "target_faces": 6500, "max_tris": 9200, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 1.6, "skins": 0, "anims": 0, "clay": False},
    "prop_acoustic_decoy": {"mode": "trellis_prop_hard", "height_m": 2.35, "target_faces": 6500, "max_tris": 9200, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 1.6, "skins": 0, "anims": 0, "clay": False},
    "prop_destructible_coral_pillar": {"mode": "trellis_prop_organic", "height_m": 9.60, "target_faces": 5800, "max_tris": 14800, "tex_size": 1024, "yaw_deg": 0.0, "max_mb": 2.2, "skins": 0, "anims": 0, "clay": True},
    "prop_unstable_reactor_core": {"mode": "cad_hard_surface", "max_mb": 2.2, "skins": 0, "anims": 0, "clay": True},
    "prop_scatter_reef_boulder": {"mode": "trellis_prop_organic", "dims_xyz": "3.30,2.80,2.50", "target_faces": 3600, "max_tris": 9200, "tex_size": 512, "yaw_deg": 0.0, "max_mb": 1.1, "skins": 0, "anims": 0, "clay": False},
    "prop_scatter_coral_cluster": {"mode": "trellis_prop_organic", "dims_xyz": "2.60,2.48,2.15", "target_faces": 3600, "max_tris": 9200, "tex_size": 512, "yaw_deg": 0.0, "max_mb": 1.1, "skins": 0, "anims": 0, "clay": False},
    "prop_scatter_basalt_slab": {"mode": "trellis_prop_organic", "dims_xyz": "3.85,3.00,2.48", "target_faces": 3600, "max_tris": 9200, "tex_size": 512, "yaw_deg": 0.0, "max_mb": 1.1, "skins": 0, "anims": 0, "clay": False},
    "prop_scatter_sponge_rubble": {"mode": "trellis_prop_organic", "dims_xyz": "2.20,2.10,1.97", "target_faces": 3600, "max_tris": 9200, "tex_size": 512, "yaw_deg": 0.0, "max_mb": 1.1, "skins": 0, "anims": 0, "clay": False},
}

WAVES = {
    "wave1": ["boss_kraken_core", "enemy_manta_drone", "enemy_siren_angler", "enemy_leech_swarmer", "enemy_shield_tender"],
    "wave2": ["prop_dive_bell", "prop_basalt_arch", "prop_coral_outcrop", "prop_hydrothermal_vent", "prop_salvage_beacon", "prop_magnetic_sea_mine"],
    "wave3": ["prop_harpoon_torpedo", "prop_lift_bag_rig", "prop_salvage_canister", "prop_acoustic_decoy", "prop_destructible_coral_pillar", "prop_unstable_reactor_core", "prop_scatter_reef_boulder", "prop_scatter_coral_cluster", "prop_scatter_basalt_slab", "prop_scatter_sponge_rubble"],
}


def verify_frozen_mechs() -> None:
    for rel, expected in FROZEN_SHA256.items():
        p = ROOT / rel
        actual = hashlib.sha256(p.read_bytes()).hexdigest().upper()
        if actual != expected:
            raise RuntimeError(f"FROZEN PLAYABLE ASSET VIOLATION: {rel} expected {expected}, got {actual}!")


def run_step(cmd: list[str], label: str, timeout: int = 900, env: dict | None = None) -> str:
    print(f"  [{label}]", flush=True)
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, timeout=timeout, env=env)
    if res.returncode != 0:
        raise RuntimeError(f"{label} failed (exit {res.returncode}):\nSTDOUT:\n{res.stdout[-2500:]}\nSTDERR:\n{res.stderr[-2500:]}")
    return res.stdout


def parse_glb_meta(glb_path: Path) -> dict:
    raw = glb_path.read_bytes()
    jlen, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    exts = set(gltf.get("extensionsUsed") or [])
    return {
        "size_mb": round(len(raw) / (1024 * 1024), 3),
        "meshopt": "EXT_meshopt_compression" in exts,
        "ktx2": "KHR_texture_basisu" in exts,
        "skins": len(gltf.get("skins") or []),
        "animations": len(gltf.get("animations") or []),
    }


def atomic_replace_retry(src: Path, dst: Path, tries: int = 5) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    for i in range(tries):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if i == tries - 1:
                raise
            time.sleep(0.5 * (i + 1))


def pack_ktx2_meshopt(src_glb: Path, dst_glb: Path, stage: Path, exp_skins: int, exp_anims: int, max_mb: float) -> str:
    env_ktx = {**os.environ, "PATH": str(KTX_BIN_DIR) + os.pathsep + os.environ.get("PATH", "")}
    k0 = stage / f"{dst_glb.stem}_k0.glb"
    k1 = stage / f"{dst_glb.stem}_k1.glb"
    k2 = stage / f"{dst_glb.stem}_k2.glb"
    out_p = stage / f"{dst_glb.stem}_packed.glb"
    try:
        run_step([
            GLTF_TRANSFORM_BIN, "uastc", str(src_glb), str(k0),
            "--slots", "normalTexture",
            "--level", "2", "--zstd", "18", "--rdo", "--rdo-lambda", "0.75", "--resize", "1024",
        ], "ktx2-uastc-rdo-nrm", timeout=240, env=env_ktx)
        run_step([
            GLTF_TRANSFORM_BIN, "uastc", str(k0), str(k1),
            "--slots", "{occlusionTexture,metallicRoughnessTexture}",
            "--level", "2", "--zstd", "18", "--rdo", "--rdo-lambda", "1.25", "--resize", "1024",
        ], "ktx2-uastc-rdo-orm", timeout=240, env=env_ktx)
        run_step([
            GLTF_TRANSFORM_BIN, "etc1s", str(k1), str(k2),
            "--slots", "{baseColorTexture,emissiveTexture}",
            "--quality", "224",
        ], "ktx2-etc1s-albedo-em", timeout=240, env=env_ktx)
        pack_mode = "ktx2_uastc_etc1s_gltfpack_meshopt_1knrm_2kalb"
        attempts = [
            ("gltfpack-meshopt-cc", [GLTFPACK_BIN, "-i", str(k2), "-o", str(out_p), "-cc", "-kn", "-km", "-ke", "-ac"], "ktx2_uastc_etc1s_gltfpack_meshopt_1knrm_2kalb"),
            ("gt-meshopt-high", [GLTF_TRANSFORM_BIN, "meshopt", str(k2), str(out_p), "--level", "high"], "ktx2_uastc_etc1s_gt_meshopt_1knrm_2kalb"),
            ("gltfpack-meshopt-c", [GLTFPACK_BIN, "-i", str(k2), "-o", str(out_p), "-c", "-kn", "-km", "-ke", "-ac"], "ktx2_uastc_etc1s_gltfpack_c_1knrm_2kalb"),
        ]
        meta = None
        last_err = None
        for label, cmd, mode_name in attempts:
            try:
                run_step(cmd, label, timeout=180, env=env_ktx)
                meta = parse_glb_meta(out_p)
                if not (meta["ktx2"] and meta["meshopt"] and meta["skins"] == exp_skins and meta["animations"] == exp_anims):
                    raise RuntimeError(f"pack contract mismatch: {meta}")
                v_out = run_step([sys.executable, str(VALIDATOR), "--glb", str(out_p), "--strict-textures"], f"validate-{label}", timeout=60)
                v_meta = json.loads(v_out)
                if exp_skins > 0 and v_meta.get("unweighted_vertices", 0) != 0:
                    raise RuntimeError(f"validator buffer:1 overlap uw={v_meta.get('unweighted_vertices')}")
                pack_mode = mode_name
                last_err = None
                break
            except Exception as exc:
                last_err = exc
                print(f"  [PACK-RETRY] {label} -> {exc}", flush=True)
        if last_err is not None or meta is None:
            raise RuntimeError(f"All pack modes failed for {dst_glb.name}: {last_err}")
        if meta["size_mb"] > max_mb:
            print(f"  [PACK-WARN] {dst_glb.name} size {meta['size_mb']} MB > target {max_mb} MB (still valid)", flush=True)
        atomic_replace_retry(out_p, dst_glb)
        return pack_mode
    finally:
        for f in (k0, k1, k2):
            f.unlink(missing_ok=True)


def update_manifest_entry(asset_id: str, metrics: dict, pack_mode: str, generator: str) -> None:
    mf_path = ROOT / "assets" / "manifest.json"
    mf = json.loads(mf_path.read_text(encoding="utf-8"))
    for entry in mf.get("glb_assets", []):
        if entry.get("id") == asset_id:
            d = metrics["dimensions_m"]
            entry["dimensions_m"] = {"width": d["width_x"], "height": d["height_y"], "depth": d["depth_z"]}
            entry["size_mb"] = round(metrics["size_bytes"] / (1024 * 1024), 3)
            entry["triangles"] = metrics["triangles"]
            entry["ktx2"] = bool(metrics.get("ktx2"))
            entry["meshopt"] = bool(metrics.get("meshopt"))
            entry["draco"] = False
            entry["double_sided"] = False
            entry["license"] = "MIT"
            entry["generator"] = generator
            entry["pack_mode"] = pack_mode
            break
    mf_path.write_text(json.dumps(mf, indent=2) + "\n", encoding="utf-8", newline="\n")


def forge_asset(asset_id: str, seeds: int = 4, steps: int = 36, reuse_raw: bool = False) -> dict:
    if asset_id in ("mech_pelagic_breaker", "mech_hadal_goliath", "mech_siren_specter"):
        raise RuntimeError(f"REFUSED: {asset_id} is FROZEN!")
    spec = ROSTER_SPECS[asset_id]
    stage = TEMP_ROOT / asset_id
    stage.mkdir(parents=True, exist_ok=True)
    tmp_prepack = stage / f"{asset_id}_prepack.glb"
    out_glb = MODELS_DIR / f"{asset_id}.glb"
    clay_out = QA_DIR / f"{asset_id}_clay_turntable.png"
    wire_out = QA_DIR / f"{asset_id}_clay_wire_grid_qa.png"
    contact_out = QA_DIR / f"{asset_id}_qa_contact_sheet.png"
    portrait_file = spec.get("portrait")
    portrait_out = PORTRAITS_DIR / (portrait_file if isinstance(portrait_file, str) else "boss_charybdis.png") if portrait_file else None

    print(f"\n=== [V7 FOUNDRY] {asset_id} ({spec['mode']}) ===", flush=True)
    winning_seed = None
    with acquire_single_gpu_mutex(Path(r"C:\GameDev\.locks\gpu.lock")):
        evict_comfyui_if_awake()
        body_glb = Path("")
        generator = "blender52_cad_precision_v7"
        if spec["mode"].startswith("trellis_"):
            is_hard = spec["mode"] in ("trellis_mech_hybrid", "trellis_prop_hard")
            is_elongated = bool(spec.get("length_y_m"))
            sym_mode = spec.get("symmetry", "x" if (is_hard and spec["mode"] == "trellis_mech_hybrid") else "none")
            generator = "microsoft/TRELLIS-image-large+blender52-precision-v7"
            sheet = TURNAROUNDS_DIR / f"{asset_id}_sheet.png"
            split_m = split_turnaround_sheet(sheet, SPLITS_ROOT / asset_id, layout="front_left_back_right", panels_count=4, border_ratio=0.15)
            views_vit, views_uv = split_m["views"], split_m["views_dilated_uv"]
            raw_glb = stage / f"{asset_id}_raw.glb"
            if reuse_raw and raw_glb.exists():
                print(f"  [CACHE] Reusing raw TRELLIS mesh {raw_glb.name}", flush=True)
            else:
                seed_list = [42 + i * 95 for i in range(max(1, seeds))]
                best_score, best_p = -1e9, None
                for sv in seed_list:
                    cand = stage / f"cand_{sv}.glb"
                    run_step([
                        str(TRELLIS_PY), "-c", TRELLIS_MULTI_IMAGE_SUBPROCESS_CODE,
                        str(TRELLIS_REPO), json.dumps(views_vit), str(cand),
                        str(steps), "0", "auto", str(sv),
                    ], f"trellis-seed-{sv}", timeout=900)
                    raw_b = cand.read_bytes()
                    jl, _ = struct.unpack_from("<II", raw_b, 12)
                    g = json.loads(raw_b[20 : 20 + jl].decode("utf-8"))
                    pos_acc = g["accessors"][0]
                    mn, mx = pos_acc["min"], pos_acc["max"]
                    span = [mx[k] - mn[k] for k in range(3)]
                    if is_elongated:
                        elong = max(span[0], span[2]) / max(min(span[0], span[2]), 1e-4)
                        score = elong - abs(span[1] / max(max(span[0], span[2]), 1e-4) - 0.30) * 2.5 + min(pos_acc["count"] / 50000.0, 1.0) * 0.25
                    else:
                        score = min(pos_acc["count"] / 48000.0, 1.0) - abs(span[0] / max(span[1], 1e-4) - 1.05) * 0.25
                    print(f"    -> seed {sv}: verts={pos_acc['count']} span={[round(x,3) for x in span]} score={score:.3f}", flush=True)
                    if score > best_score:
                        if best_p and best_p.exists():
                            best_p.unlink(missing_ok=True)
                        best_score, best_p, winning_seed = score, cand, sv
                    else:
                        cand.unlink(missing_ok=True)
                atomic_replace_retry(best_p, raw_glb)
            body_glb = stage / f"{asset_id}_body_baked.glb"
            bake_cmd = [
                str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
                "--python", str(PRECISION_BAKER), "--",
                "--input", str(raw_glb),
                "--views-json", json.dumps(views_uv),
                "--output", str(body_glb),
                "--asset-id", asset_id,
                "--target-faces", str(spec["target_faces"]),
                "--tex-size", str(spec.get("tex_size", 1024)),
                "--yaw-deg", str(spec["yaw_deg"]),
                "--surface-mode", "hard_surface" if is_hard else "organic",
                "--symmetry-mode", sym_mode,
            ]
            if spec.get("length_y_m"):
                bake_cmd.extend(["--target-length-y-m", str(spec["length_y_m"])])
            if spec.get("height_m"):
                bake_cmd.extend(["--target-height-m", str(spec["height_m"])])
            if spec.get("max_width"):
                bake_cmd.extend(["--max-width", str(spec["max_width"])])
            if spec.get("dims_xyz"):
                bake_cmd.extend(["--dims-xyz", str(spec["dims_xyz"])])
            if spec.get("max_tris"):
                bake_cmd.extend(["--max-tris", str(spec["max_tris"])])
            run_step(bake_cmd, "v7-precision-bake", timeout=900)

        kit_cmd = [
            str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
            "--python", str(KIT_BUILDER), "--",
            "--asset-id", asset_id,
            "--output", str(tmp_prepack),
            "--contact-out", str(contact_out),
        ]
        if spec.get("clay", True):
            kit_cmd.extend(["--clay-out", str(clay_out), "--wire-out", str(wire_out)])
        if spec.get("rig_type"):
            kit_cmd.extend(["--rig-type", str(spec["rig_type"])])
        if str(body_glb):
            kit_cmd.extend(["--body-glb", str(body_glb)])
        if portrait_out:
            kit_cmd.extend(["--portrait-out", str(portrait_out)])
        run_step(kit_cmd, "v7-kit+rig+nla+qa", timeout=900)

    pre_out = run_step([sys.executable, str(VALIDATOR), "--glb", str(tmp_prepack)], "validate-prepack", timeout=60)
    pre_metrics = json.loads(pre_out)
    if spec["skins"] > 0 and (pre_metrics.get("unweighted_vertices", 0) != 0 or pre_metrics.get("max_influences", 0) > 4):
        raise RuntimeError(f"{asset_id} prepack invalid skinning: uw={pre_metrics.get('unweighted_vertices')}, max_inf={pre_metrics.get('max_influences')}")

    pack_mode = pack_ktx2_meshopt(tmp_prepack, out_glb, stage, spec["skins"], spec["anims"], spec["max_mb"])
    val_out = run_step([sys.executable, str(VALIDATOR), "--glb", str(out_glb), "--strict-textures"], "validate-glb-strict", timeout=60)
    metrics = json.loads(val_out)
    metrics["size_mb"] = round(metrics["size_bytes"] / (1024 * 1024), 3)
    if metrics.get("jpeg_normals_detected"):
        raise RuntimeError(f"{asset_id}: JPEG normal detected!")
    if metrics.get("unweighted_vertices", 0) != 0:
        raise RuntimeError(f"{asset_id}: unweighted_vertices={metrics.get('unweighted_vertices')}!")
    if not metrics.get("meshopt") or not metrics.get("ktx2"):
        raise RuntimeError(f"{asset_id}: missing KTX2/Meshopt ({metrics})")

    lineage = {
        "schema_version": "18.0.0",
        "asset_id": asset_id,
        "generator": generator,
        "license": "MIT",
        "winning_seed": winning_seed,
        "pack_mode": pack_mode,
        "metrics": metrics,
        "created_at_epoch": int(time.time()),
    }
    (QA_DIR / f"{asset_id}.lineage.json").write_text(json.dumps(lineage, indent=2) + "\n", encoding="utf-8", newline="\n")
    update_manifest_entry(asset_id, metrics, pack_mode, generator)
    print(f"  [DONE] {out_glb.name}: {metrics['size_mb']} MB, {metrics['triangles']} tris, skins={metrics['skins']}, anims={metrics['animations']}, uw={metrics.get('unweighted_vertices', 0)}", flush=True)
    return lineage


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default="")
    ap.add_argument("--wave", choices=["wave1", "wave2", "wave3", "all_remaining"], default="")
    ap.add_argument("--seeds", type=int, default=3)
    ap.add_argument("--steps", type=int, default=32)
    ap.add_argument("--reuse-raw", action="store_true")
    args = ap.parse_args()

    verify_frozen_mechs()
    if args.wave == "all_remaining":
        ids = WAVES["wave1"] + WAVES["wave2"] + WAVES["wave3"]
    elif args.wave:
        ids = WAVES[args.wave]
    elif args.assets:
        ids = [x.strip() for x in args.assets.split(",") if x.strip()]
    else:
        ids = ["enemy_dredge_walker", "prop_sunken_wreck", "boss_charybdis_leviathan"]
    out = [forge_asset(aid, seeds=args.seeds, steps=args.steps, reuse_raw=args.reuse_raw) for aid in ids]
    verify_frozen_mechs()
    print("\n=== V7_FOUNDRY_SUMMARY ===")
    print(json.dumps([{
        "id": r["asset_id"],
        "mb": r["metrics"]["size_mb"],
        "tris": r["metrics"]["triangles"],
        "ktx2": r["metrics"]["ktx2"],
        "meshopt": r["metrics"]["meshopt"],
        "uw": r["metrics"].get("unweighted_vertices", 0),
        "anims": r["metrics"]["animations"],
    } for r in out], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
