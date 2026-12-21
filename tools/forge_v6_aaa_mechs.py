#!/usr/bin/env python3
"""Ironreef v6.0 — Serialized AAA Playable Mech Foundry Orchestrator.

Runs the full /aaa-game v18.0 Hybrid Precision Modular Pipeline for the 3 playable Diver-Mechs:
  1. Single-GPU mutex (C:\\GameDev\\.locks\\gpu.lock) + ComfyUI POST /free eviction.
  2. Split 4-view unarmed symmetrical turnarounds (layout=front_left_back_right, border_ratio=0.15).
  3. 4-seed MIT TRELLIS v1 Silhouette-IoU Tournament (seeds=[42, 137, 232, 327], steps=36).
  4. v6_chassis_precision_bake.py (zero Voxel Remesh, X-bisect symmetry, 2-stage decimate,
     42-deg sharp==UV seam lock, Cycles 2x cage 4K->2K bake, +Y-forward BVHTree + macro callout,
     RNM 3D+2D normals, 6-class semantic Material-ID ORM & curvature wear).
  5. v6_mech_hard_surface_kit.py (machined Blender 5.2 weapons/visors/floodlights/thrusters/wings,
     unified 3-material SkinnedMesh, Voxel-Proxy LBS<=4 + 1.0 rigid hardware, 11 slotted NLA clips,
     exact bone-parented muzzle sockets, UCX_, Dual Clay/Wire + 6-Panel + Bust Portrait QA).
  6. audit_mech_rigidity.py (all 11 clips, < 0.50% deform, <= 0.015m socket drift).
  7. 2K KTX2 (UASTC Normal/ORM + ETC1S/UASTC Albedo/Emissive) + Meshopt compression
     (with automatic verified lossless-PNG normal fallback if KTX2 + Meshopt conflicts).
  8. validate_blender_manifest.py --strict-textures + .lineage.json sidecar + manifest/state sync.

ZERO Tencent Hunyuan3D provenance. ZERO .blend files in workspace.
"""

from __future__ import annotations

import argparse
import hashlib
import io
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
TURNAROUND_V6_DIR = ROOT / "assets" / "references" / "turnarounds_v6"
MODELS_DIR = ROOT / "assets" / "models"
QA_DIR = ROOT / ".agents" / "qa_captures"
SPLITS_ROOT = ROOT / ".agents" / "turnaround_splits_v6"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_v6_aaa_mechs"

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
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
CHASSIS_BAKER = ROOT / "tools" / "v6_chassis_precision_bake.py"
KITBASH_RIG = ROOT / "tools" / "v6_mech_hard_surface_kit.py"
RIGIDITY_AUDIT = ROOT / "tools" / "audit_mech_rigidity.py"

MECH_SPECS: dict[str, dict] = {
    "mech_pelagic_breaker": {
        "height_m": 4.80,
        "chassis_faces": 18000,
        "detail_preset": "cast_grain",
        "yaw_deg": 0.0,
        "max_mb": 4.6,
    },
    "mech_hadal_goliath": {
        "height_m": 5.20,
        "chassis_faces": 15500,
        "detail_preset": "cast_grain",
        "yaw_deg": 0.0,
        "max_mb": 4.6,
    },
    "mech_siren_specter": {
        "height_m": 4.50,
        "chassis_faces": 18000,
        "detail_preset": "carbon_weave",
        "yaw_deg": 0.0,
        "max_mb": 4.6,
    },
}


def run_step(cmd: list[str], label: str, timeout: int = 900, env: dict | None = None) -> str:
    print(f"  [{label}]", flush=True)
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, timeout=timeout, env=env)
    if res.returncode != 0:
        raise RuntimeError(f"{label} failed (exit {res.returncode}):\nSTDOUT:\n{res.stdout[-2000:]}\nSTDERR:\n{res.stderr[-2000:]}")
    return res.stdout


def parse_glb_meta(glb_path: Path) -> dict:
    raw = glb_path.read_bytes()
    jlen, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    exts = set(gltf.get("extensionsUsed") or [])
    nodes = [n.get("name", "") for n in gltf.get("nodes") or []]
    return {
        "size_mb": round(len(raw) / (1024 * 1024), 3),
        "meshopt": "EXT_meshopt_compression" in exts,
        "ktx2": "KHR_texture_basisu" in exts,
        "skins": len(gltf.get("skins") or []),
        "animations": len(gltf.get("animations") or []),
        "has_muzzles": all(s in nodes for s in ("muzzle_primary", "muzzle_secondary", "muzzle_harpoon")),
        "has_ucx": any(n.lower().startswith("ucx_") for n in nodes),
    }


def score_yup_iou_in_blender(raw_glb: Path, views_vit: dict[str, str], yaw_deg: float) -> float:
    code = (
        "import bpy, json, math, sys; "
        f"sys.path.insert(0, r'{ROOT / 'tools'}'); "
        "from v6_chassis_precision_bake import evaluate_yup_4view_silhouette_iou; "
        "from mathutils import Euler; "
        "bpy.ops.wm.read_factory_settings(use_empty=True); "
        f"bpy.ops.import_scene.gltf(filepath=r'{raw_glb}'); "
        "ms=[o for o in bpy.context.scene.objects if o.type=='MESH']; "
        "bpy.ops.object.select_all(action='DESELECT'); "
        "[m.select_set(True) for m in ms]; bpy.context.view_layer.objects.active=ms[0]; "
        "len(ms)>1 and bpy.ops.object.join(); "
        "ob=bpy.context.view_layer.objects.active; ob.rotation_mode='XYZ'; "
        f"bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); "
        f"ob.rotation_euler=Euler((0,0,math.radians({yaw_deg})),'XYZ'); "
        "bpy.ops.object.transform_apply(location=False, rotation=True, scale=False); "
        f"print('__V6_IOU__' + json.dumps(evaluate_yup_4view_silhouette_iou({json.dumps(views_vit)}, panel_res=192)))"
    )
    res = subprocess.run([str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-expr", code], capture_output=True, text=True, timeout=180)
    for ln in reversed(res.stdout.splitlines()):
        if "__V6_IOU__" in ln:
            return float(json.loads(ln.split("__V6_IOU__")[1]).get("mean_silhouette_iou", 0.0))
    return 0.0


def reencode_fallback_png_jpg(src_glb: Path, dst_glb: Path, color_size: int = 2048, nrm_orm_size: int = 1024) -> None:
    from PIL import Image

    raw = src_glb.read_bytes()
    jlen, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    blen, _ = struct.unpack_from("<II", raw, b_off)
    old_bin = raw[b_off + 8 : b_off + 8 + blen]
    images = gltf.get("images") or []
    textures = gltf.get("textures") or []
    bvs = gltf.get("bufferViews") or []

    lossless_idxs: set[int] = set()
    for mat in gltf.get("materials") or []:
        for key in ("normalTexture", "occlusionTexture", "emissiveTexture"):
            ref = mat.get(key)
            if isinstance(ref, dict) and ref.get("index") is not None:
                src = textures[ref["index"]].get("source")
                if src is not None:
                    lossless_idxs.add(int(src))
        mr = (mat.get("pbrMetallicRoughness") or {}).get("metallicRoughnessTexture")
        if isinstance(mr, dict) and mr.get("index") is not None:
            src = textures[mr["index"]].get("source")
            if src is not None:
                lossless_idxs.add(int(src))

    img_bv_map = {int(im["bufferView"]): ii for ii, im in enumerate(images) if "bufferView" in im}
    new_bin = bytearray()
    for bvi, bv in enumerate(bvs):
        bo, bl = int(bv.get("byteOffset", 0)), int(bv["byteLength"])
        chunk = old_bin[bo : bo + bl]
        if bvi in img_bv_map:
            ii = img_bv_map[bvi]
            im = Image.open(io.BytesIO(chunk))
            is_lossless = (ii in lossless_idxs) or any(k in str(images[ii].get("name", "")).lower() for k in ("normal", "orm", "emissive"))
            cap = nrm_orm_size if is_lossless else color_size
            if max(im.size) > cap:
                im = im.resize((cap, cap), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            if is_lossless:
                im.save(buf, format="PNG", optimize=True, compress_level=9)
                images[ii]["mimeType"] = "image/png"
            else:
                im.convert("RGB").save(buf, format="JPEG", quality=92, optimize=True)
                images[ii]["mimeType"] = "image/jpeg"
            chunk = buf.getvalue()
        while len(new_bin) % 4:
            new_bin.append(0)
        bv["byteOffset"], bv["byteLength"] = len(new_bin), len(chunk)
        new_bin.extend(chunk)
    while len(new_bin) % 4:
        new_bin.append(0)
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4:
        jb += b" "
    with open(dst_glb, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(new_bin)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942) + new_bin)


def downscale_nrm_orm_png_only(src_glb: Path, dst_glb: Path, nrm_orm_size: int = 1024) -> None:
    """Downscales only lossless Normal/ORM/Occlusion textures > nrm_orm_size to PNG while keeping Albedo/Emissive at 2K PNG."""
    from PIL import Image

    raw = src_glb.read_bytes()
    jlen, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    blen, _ = struct.unpack_from("<II", raw, b_off)
    old_bin = raw[b_off + 8 : b_off + 8 + blen]
    images = gltf.get("images") or []
    textures = gltf.get("textures") or []
    bvs = gltf.get("bufferViews") or []

    nrm_orm_idxs: set[int] = set()
    for mat in gltf.get("materials") or []:
        for key in ("normalTexture", "occlusionTexture"):
            ref = mat.get(key)
            if isinstance(ref, dict) and ref.get("index") is not None:
                src = textures[ref["index"]].get("source")
                if src is not None:
                    nrm_orm_idxs.add(int(src))
        mr = (mat.get("pbrMetallicRoughness") or {}).get("metallicRoughnessTexture")
        if isinstance(mr, dict) and mr.get("index") is not None:
            src = textures[mr["index"]].get("source")
            if src is not None:
                nrm_orm_idxs.add(int(src))

    img_bv_map = {int(im["bufferView"]): ii for ii, im in enumerate(images) if "bufferView" in im}
    new_bin = bytearray()
    for bvi, bv in enumerate(bvs):
        bo, bl = int(bv.get("byteOffset", 0)), int(bv["byteLength"])
        chunk = old_bin[bo : bo + bl]
        if bvi in img_bv_map:
            ii = img_bv_map[bvi]
            if ii in nrm_orm_idxs:
                im = Image.open(io.BytesIO(chunk))
                if max(im.size) > nrm_orm_size:
                    im = im.resize((nrm_orm_size, nrm_orm_size), Image.Resampling.LANCZOS)
                    buf = io.BytesIO()
                    im.save(buf, format="PNG", optimize=True, compress_level=9)
                    chunk = buf.getvalue()
                    images[ii]["mimeType"] = "image/png"
        while len(new_bin) % 4:
            new_bin.append(0)
        bv["byteOffset"], bv["byteLength"] = len(new_bin), len(chunk)
        new_bin.extend(chunk)
    while len(new_bin) % 4:
        new_bin.append(0)
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4:
        jb += b" "
    with open(dst_glb, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(new_bin)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942) + new_bin)


def _run_ktx2_meshopt_pass(in_glb: Path, tmp_out: Path, stage: Path, tag: str, env_ktx: dict) -> tuple[str, dict]:
    tmp_k1 = stage / f"{tmp_out.stem}_{tag}_k1.glb"
    tmp_k2 = stage / f"{tmp_out.stem}_{tag}_k2.glb"
    try:
        run_step([
            GLTF_TRANSFORM_BIN, "uastc", str(in_glb), str(tmp_k1),
            "--slots", "{normalTexture,occlusionTexture,metallicRoughnessTexture}",
            "--level", "2", "--zstd", "18",
        ], f"ktx2-uastc-nrm-orm-{tag}", timeout=240, env=env_ktx)
        run_step([
            GLTF_TRANSFORM_BIN, "etc1s", str(tmp_k1), str(tmp_k2),
            "--slots", "{baseColorTexture,emissiveTexture}",
            "--quality", "224",
        ], f"ktx2-etc1s-albedo-em-{tag}", timeout=240, env=env_ktx)
        pack_mode = f"ktx2_uastc_etc1s_gltfpack_meshopt_{tag}"
        try:
            run_step([GLTFPACK_BIN, "-i", str(tmp_k2), "-o", str(tmp_out), "-cc", "-kn", "-km", "-ke", "-ac"], f"gltfpack-meshopt-on-ktx2-{tag}", timeout=180, env=env_ktx)
            meta = parse_glb_meta(tmp_out)
            if not (meta["ktx2"] and meta["meshopt"] and meta["skins"] == 1 and meta["animations"] == 11 and meta["has_muzzles"] and meta["has_ucx"]):
                raise RuntimeError(f"gltfpack dropped extension/contract: {meta}")
        except Exception as exc:
            print(f"  [PACK-WARN] gltfpack-on-ktx2 ({tag}) fell back to gltf-transform meshopt: {exc}", flush=True)
            run_step([GLTF_TRANSFORM_BIN, "meshopt", str(tmp_k2), str(tmp_out), "--level", "high"], f"gltf-transform-meshopt-{tag}", timeout=180, env=env_ktx)
            meta = parse_glb_meta(tmp_out)
            if not (meta["ktx2"] and meta["meshopt"] and meta["skins"] == 1 and meta["animations"] == 11 and meta["has_muzzles"] and meta["has_ucx"]):
                raise RuntimeError(f"gltf-transform meshopt contract mismatch ({tag}): {meta}")
            pack_mode = f"ktx2_uastc_etc1s_gt_meshopt_{tag}"
        return pack_mode, meta
    finally:
        for f in (tmp_k1, tmp_k2):
            f.unlink(missing_ok=True)


def compress_glb_ktx2_meshopt(src_glb: Path, dst_glb: Path, stage: Path, max_mb: float = 4.2) -> str:
    env_ktx = {**os.environ, "PATH": str(KTX_BIN_DIR) + os.pathsep + os.environ.get("PATH", "")}
    tmp_out = stage / f"{dst_glb.stem}_packed.glb"
    tmp_1k = stage / f"{dst_glb.stem}_1k_nrm.glb"
    try:
        # Tier-A: Full 2K Chassis + 1K Hardware KTX2 (UASTC Normal/ORM + ETC1S q224 Albedo/Emissive) + Meshopt
        pack_mode, meta = _run_ktx2_meshopt_pass(src_glb, tmp_out, stage, "2k", env_ktx)
        if meta["size_mb"] <= max_mb:
            dst_glb.parent.mkdir(parents=True, exist_ok=True)
            os.replace(tmp_out, dst_glb)
            return pack_mode

        # Tier-B: Downscale only lossless Normal/ORM > 1024 to 1K PNG (keeping Albedo/Emissive at crisp 2K!) then KTX2 + Meshopt
        print(f"  [PACK-WARN] Tier-A KTX2 size {meta['size_mb']} MB > {max_mb} MB; trying Tier-B (1K NRM/ORM + 2K Albedo KTX2)", flush=True)
        downscale_nrm_orm_png_only(src_glb, tmp_1k, nrm_orm_size=1024)
        pack_mode_b, meta_b = _run_ktx2_meshopt_pass(tmp_1k, tmp_out, stage, "1knrm_2kalb", env_ktx)
        if meta_b["size_mb"] <= max_mb:
            dst_glb.parent.mkdir(parents=True, exist_ok=True)
            os.replace(tmp_out, dst_glb)
            return pack_mode_b
        print(f"  [PACK-WARN] Tier-B KTX2 size {meta_b['size_mb']} MB > {max_mb} MB; falling back to JPEG2K+PNG1K", flush=True)
    except Exception as exc:
        print(f"  [PACK-WARN] KTX2 pipeline failed ({exc}); using verified JPEG2K+PNG1K+Meshopt fallback", flush=True)
    finally:
        tmp_1k.unlink(missing_ok=True)

    # Verified lossless-normal fallback
    tmp_re = stage / f"{dst_glb.stem}_reenc.glb"
    reencode_fallback_png_jpg(src_glb, tmp_re, color_size=2048, nrm_orm_size=1024)
    run_step([GLTFPACK_BIN, "-i", str(tmp_re), "-o", str(tmp_out), "-cc", "-kn", "-km", "-ke", "-ac"], "fallback-gltfpack-meshopt", timeout=180)
    tmp_re.unlink(missing_ok=True)
    os.replace(tmp_out, dst_glb)
    return "fallback_jpg2048_png1024_meshopt"


def update_manifest_and_state(asset_id: str, metrics: dict, pack_mode: str, views_keys: list[str], lineage_meta: dict) -> None:
    mf_path = ROOT / "assets" / "manifest.json"
    if mf_path.exists():
        mf = json.loads(mf_path.read_text(encoding="utf-8"))
        for entry in mf.get("glb_assets", []):
            if entry.get("id") == asset_id:
                dims = metrics["dimensions_m"]
                entry["dimensions_m"] = {
                    "width": dims["width_x"],
                    "height": dims["height_y"],
                    "depth": dims["depth_z"],
                }
                entry["size_mb"] = round(metrics["size_bytes"] / (1024 * 1024), 3)
                entry["triangles"] = metrics["triangles"]
                entry["meshopt"] = bool(metrics.get("meshopt"))
                entry["ktx2"] = bool(metrics.get("ktx2"))
                entry["draco"] = False
                entry["double_sided"] = False
                entry["license"] = "MIT"
                entry["generator"] = "microsoft/TRELLIS-image-large+blender52-precision-v6"
                entry["pack_mode"] = pack_mode
                break
        mf_path.write_text(json.dumps(mf, indent=2) + "\n", encoding="utf-8", newline="\n")

    st_path = ROOT / "studio" / "persistent_state.json"
    if st_path.exists():
        st = json.loads(st_path.read_text(encoding="utf-8"))
        prov = [p for p in st.get("asset_provenance", []) if p.get("asset_id") != asset_id]
        prov.append({
            "asset_id": asset_id,
            "generator": "trellis_mit+blender52_precision_v6",
            "views_used": views_keys,
            "license": "MIT",
            "textured": True,
            "rigged": True,
            "winning_seed": lineage_meta.get("winning_seed"),
            "silhouette_iou": lineage_meta.get("chassis_iou"),
            "pack_mode": pack_mode,
        })
        st["asset_provenance"] = prov
        st_path.write_text(json.dumps(st, indent=2) + "\n", encoding="utf-8", newline="\n")


def forge_one(asset_id: str, tournament_seeds: int = 4, steps: int = 36, reuse_raw_seed: int | None = None, reuse_chassis: bool = False, yaw_override: float | None = None) -> dict:
    spec = MECH_SPECS[asset_id]
    sheet = TURNAROUND_V6_DIR / f"{asset_id}_chassis_sheet.png"
    macro = TURNAROUND_V6_DIR / f"{asset_id}_front_macro_callout.png"
    if not sheet.exists():
        raise FileNotFoundError(f"Missing unarmed v6 sheet: {sheet}")

    split_dir = SPLITS_ROOT / asset_id
    stage = TEMP_ROOT / asset_id
    stage.mkdir(parents=True, exist_ok=True)
    tmp_raw = stage / f"{asset_id}_winning_raw.glb"
    tmp_chassis = stage / f"{asset_id}_chassis_baked.glb"
    tmp_rigged = stage / f"{asset_id}_rigged_prepack.glb"
    out_glb = MODELS_DIR / f"{asset_id}.glb"
    clay_png = QA_DIR / f"{asset_id}_clay_turntable.png"
    clay_wire_png = QA_DIR / f"{asset_id}_clay_wire_grid_qa.png"
    contact_png = QA_DIR / f"{asset_id}_qa_contact_sheet.png"
    portrait_base = stage / f"{asset_id}_portrait_base.png"
    yaw = spec["yaw_deg"] if yaw_override is None else float(yaw_override)

    print(f"\n=== [V6 AAA MECH] {asset_id} (height={spec['height_m']}m, seeds={tournament_seeds}, steps={steps}, yaw={yaw}) ===", flush=True)
    split_m = split_turnaround_sheet(sheet, split_dir, layout="front_left_back_right", panels_count=4, border_ratio=0.15)
    print(f"  [SPLIT] layout={split_m['detected_layout']} spread={split_m['vertical_height_spread_pct']}% mirror_r={split_m['mirrored_right_from_left']}", flush=True)
    views_vit = split_m["views"]
    views_uv = split_m["views_dilated_uv"]

    tournament_log = []
    winning_seed = 42
    chassis_telemetry = {}
    kit_telemetry = {}
    rigidity_report = {}

    with acquire_single_gpu_mutex(Path(r"C:\GameDev\.locks\gpu.lock")):
        evict_comfyui_if_awake()

        if not reuse_chassis:
            if reuse_raw_seed is not None and tmp_raw.exists():
                winning_seed = reuse_raw_seed
                print(f"  [CACHE] Reusing winning raw shape {tmp_raw} (seed={winning_seed})", flush=True)
            else:
                seeds = [42 + i * 95 for i in range(max(1, tournament_seeds))]
                best_iou, best_cand = -1.0, None
                for s_val in seeds:
                    cand_p = stage / f"cand_{s_val}.glb"
                    run_step([
                        str(TRELLIS_PY), "-c", TRELLIS_MULTI_IMAGE_SUBPROCESS_CODE,
                        str(TRELLIS_REPO), json.dumps(views_vit), str(cand_p),
                        str(steps), "0", "auto", str(s_val),
                    ], f"trellis-seed-{s_val}", timeout=900)
                    iou_s = score_yup_iou_in_blender(cand_p, views_vit, yaw) if len(seeds) > 1 else 1.0
                    tournament_log.append({"seed": s_val, "silhouette_iou": iou_s})
                    print(f"    -> seed {s_val} ortho 4-view IoU = {iou_s:.4f}", flush=True)
                    if iou_s > best_iou:
                        if best_cand and best_cand.exists():
                            best_cand.unlink(missing_ok=True)
                        best_iou, best_cand, winning_seed = iou_s, cand_p, s_val
                    else:
                        cand_p.unlink(missing_ok=True)
                if best_cand and best_cand.exists():
                    shutil.move(str(best_cand), str(tmp_raw))
                print(f"  [WINNER] seed={winning_seed} IoU={best_iou:.4f}", flush=True)

            bake_cmd = [
                str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
                "--python", str(CHASSIS_BAKER), "--",
                "--input", str(tmp_raw),
                "--views-json", json.dumps(views_uv),
                "--output", str(tmp_chassis),
                "--target-faces", str(spec["chassis_faces"]),
                "--tex-size", "2048",
                "--target-height-m", str(spec["height_m"]),
                "--yaw-deg", str(yaw),
                "--asset-id", asset_id,
                "--detail-normal-preset", spec["detail_preset"],
                "--symmetry-mode", "x",
            ]
            if macro.exists():
                bake_cmd.extend(["--macro-plate", str(macro)])
            bake_out = run_step(bake_cmd, "v6-chassis-precision-bake-2x-cage", timeout=900)
            for ln in reversed(bake_out.splitlines()):
                if ln.strip().startswith('{"ok":'):
                    chassis_telemetry = json.loads(ln)
                    break
            print(f"  [CHASSIS] iou={chassis_telemetry.get('silhouette_iou')} macro={chassis_telemetry.get('macro_plate_used')} macro_reg={chassis_telemetry.get('macro_registration')} sym={chassis_telemetry.get('symmetry')}", flush=True)
        else:
            print(f"  [CACHE] Reusing baked chassis {tmp_chassis}", flush=True)
            prev_lin = QA_DIR / f"{asset_id}.lineage.json"
            if prev_lin.exists():
                try:
                    pl = json.loads(prev_lin.read_text(encoding="utf-8"))
                    winning_seed = pl.get("winning_seed", winning_seed)
                    tournament_log = pl.get("tournament_candidates", [])
                    if isinstance(pl.get("chassis_telemetry"), dict):
                        chassis_telemetry = pl["chassis_telemetry"]
                except Exception:
                    pass

        # Machined hard-surface kitbash + unified 3-material SkinnedMesh + Hybrid Rigging + 11 Clips + Dual QA + Portrait
        kit_out = run_step([
            str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
            "--python", str(KITBASH_RIG), "--",
            "--chassis", str(tmp_chassis),
            "--output", str(tmp_rigged),
            "--asset-id", asset_id,
            "--clay-out", str(clay_png),
            "--clay-wire-out", str(clay_wire_png),
            "--contact-sheet-out", str(contact_png),
            "--portrait-out", str(portrait_base),
        ], "v6-hard-surface-kitbash+rig+qa", timeout=900)
        for ln in reversed(kit_out.splitlines()):
            if ln.strip().startswith('{"ok":'):
                kit_telemetry = json.loads(ln)
                break
        print(f"  [KITBASH] tris={kit_telemetry.get('triangles')} mats={kit_telemetry.get('materials')} clips={kit_telemetry.get('clips')} maxInf={kit_telemetry.get('max_deform_influences')}", flush=True)

        # Pre-pack Blender 5.2 rigidity & 11-clip muzzle socket audit
        audit_out = run_step([
            str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
            "--python", str(RIGIDITY_AUDIT), "--",
            "--only", asset_id,
            "--input-glb", str(tmp_rigged),
        ], "audit-mech-rigidity-11clips", timeout=300)
        if "=== AUDIT_MECH_RIGIDITY_JSON ===" in audit_out:
            j_str = audit_out.split("=== AUDIT_MECH_RIGIDITY_JSON ===")[1].split("[PASS]")[0].strip()
            rigidity_report = json.loads(j_str).get(asset_id, {})
            print(f"  [RIGIDITY] deform={rigidity_report.get('overall_max_deform_pct')}% drift={rigidity_report.get('socket_max_drift_m')} aim_muzzles={rigidity_report.get('muzzles_gltf_aim')}", flush=True)

    # 2K KTX2 + Meshopt pack (with verified PNG1K+JPG2K fallback)
    pack_mode = compress_glb_ktx2_meshopt(tmp_rigged, out_glb, stage, max_mb=spec["max_mb"])
    val_out = run_step([sys.executable, str(VALIDATOR), "--glb", str(out_glb), "--strict-textures"], "validate-glb-strict", timeout=60)
    metrics = json.loads(val_out)
    metrics["size_mb"] = round(metrics["size_bytes"] / (1024 * 1024), 3)
    print(f"  [FINAL] {out_glb.name} size={metrics['size_mb']}MB tris={metrics['triangles']} meshopt={metrics['meshopt']} ktx2={metrics['ktx2']} pack={pack_mode}", flush=True)

    if metrics.get("jpeg_normals_detected"):
        raise RuntimeError(f"{asset_id}: JPEG normal detected!")
    if not metrics.get("meshopt"):
        raise RuntimeError(f"{asset_id}: EXT_meshopt_compression missing!")
    if metrics.get("skins", 0) != 1 or metrics.get("animations", 0) != 11:
        raise RuntimeError(f"{asset_id}: invalid skin/anim count ({metrics.get('skins')}/{metrics.get('animations')})")

    lineage = {
        "schema_version": "18.0.0",
        "asset_id": asset_id,
        "glb_path": str(out_glb),
        "created_at_epoch": int(time.time()),
        "backend": "trellis_mit+blender52_precision_v6",
        "license_mode": "commercial_public",
        "winning_seed": winning_seed,
        "tournament_candidates": tournament_log,
        "view_sha256_16": {k: hashlib.sha256(Path(p).read_bytes()).hexdigest()[:16] for k, p in views_vit.items()},
        "chassis_iou": chassis_telemetry.get("silhouette_iou"),
        "chassis_telemetry": chassis_telemetry,
        "kitbash_telemetry": kit_telemetry,
        "rigidity_report": rigidity_report,
        "pack_mode": pack_mode,
        "final_metrics": metrics,
        "portrait_base_path": str(portrait_base),
    }
    lineage_p = QA_DIR / f"{asset_id}.lineage.json"
    lineage_p.write_text(json.dumps(lineage, indent=2) + "\n", encoding="utf-8", newline="\n")
    update_manifest_and_state(asset_id, metrics, pack_mode, list(views_vit.keys()), lineage)
    return lineage


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default="mech_pelagic_breaker,mech_hadal_goliath,mech_siren_specter")
    ap.add_argument("--tournament-seeds", type=int, default=4)
    ap.add_argument("--steps", type=int, default=36)
    ap.add_argument("--reuse-raw-seed", type=int, default=None)
    ap.add_argument("--reuse-chassis", action="store_true")
    ap.add_argument("--yaw-override", type=float, default=None)
    args = ap.parse_args()

    ids = [x.strip() for x in args.assets.split(",") if x.strip()]
    results = []
    for aid in ids:
        results.append(forge_one(aid, tournament_seeds=args.tournament_seeds, steps=args.steps, reuse_raw_seed=args.reuse_raw_seed, reuse_chassis=args.reuse_chassis, yaw_override=args.yaw_override))
    print("\n=== V6_AAA_MECHS_SUMMARY ===")
    print(json.dumps([{
        "asset_id": r["asset_id"],
        "size_mb": r["final_metrics"]["size_mb"],
        "triangles": r["final_metrics"]["triangles"],
        "ktx2": r["final_metrics"]["ktx2"],
        "meshopt": r["final_metrics"]["meshopt"],
        "pack_mode": r["pack_mode"],
        "winning_seed": r["winning_seed"],
        "chassis_iou": r["chassis_iou"],
        "max_deform_pct": r["rigidity_report"].get("overall_max_deform_pct"),
        "aim_muzzles": r["rigidity_report"].get("muzzles_gltf_aim"),
    } for r in results], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
