#!/usr/bin/env python3
"""Ironreef v5.0 — Serialized MIT Microsoft TRELLIS + Blender 5.2.4 LTS + Meshopt Foundry Orchestrator.

Zero Tencent Hunyuan3D provenance. Zero modifications to C:\\GameDev\\apps\\trellis or skill scripts.
Acquires single-GPU mutex (C:\\GameDev\\.locks\\gpu.lock), splits 1x4 turnarounds with explicit
layout=front_left_back_right (never auto-mirroring asymmetric arms!), runs MIT TRELLIS v1
run_multi_image via an in-process PyTorch native SDPA xformers.ops shim (+ open3d/kaolin stubs),
bakes 2K BVHTree dot(N,V)^6 PBR/ORM/Emissive maps in headless Blender 5.2.4 LTS, rigs with
v5_blender_rig_lib.py, verifies player mech rigidity (< 0.50%), packs with gltfpack Meshopt (-cc),
and validates every exported GLB via validate_blender_manifest.py.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import textwrap
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TURNAROUND_DIR = ROOT / "assets" / "references" / "turnarounds"
MODELS_DIR = ROOT / "assets" / "models"
QA_DIR = ROOT / ".agents" / "qa_captures"
SPLITS_ROOT = ROOT / ".agents" / "turnaround_splits"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_v5_trellis"

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

from local_image_to_3d import acquire_single_gpu_mutex  # noqa: E402
from gpu_3d_backends import evict_comfyui_if_awake  # noqa: E402
from split_turnaround_views import split_turnaround_sheet  # noqa: E402

TRELLIS_REPO = Path(r"C:\GameDev\apps\trellis")
TRELLIS_PY = TRELLIS_REPO / ".venv" / "Scripts" / "python.exe"
BLENDER_EXE = Path(r"C:\GameDev\apps\blender\blender.exe")
BLENDER_KIT = SKILL_SCRIPTS / "blender_asset_kit.py"
CLEAN_BAKER = ROOT / "tools" / "v5_clean_project_bake.py"
VALIDATOR = SKILL_SCRIPTS / "validate_blender_manifest.py"
RIG_LIB = ROOT / "tools" / "v5_blender_rig_lib.py"
RIGIDITY_AUDIT = ROOT / "tools" / "audit_mech_rigidity.py"
GLTFPACK_BIN = shutil.which("gltfpack") or r"C:\Users\austi\AppData\Roaming\npm\gltfpack.CMD"

PLAYER_MECHS = frozenset({"mech_pelagic_breaker", "mech_hadal_goliath", "mech_siren_specter"})

# Master 27-asset catalog (100% MIT Microsoft TRELLIS provenance)
CATALOG: dict[str, dict] = {
    # Wave 1 — 10 Rigged Actors (target_faces matched to v5_blender_rig_lib.ASSET_SPECS target_tris)
    "mech_pelagic_breaker": {"wave": 1, "profile": "hard_surface", "target_faces": 18000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.8},
    "mech_hadal_goliath": {"wave": 1, "profile": "hard_surface", "target_faces": 18000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.8},
    "mech_siren_specter": {"wave": 1, "profile": "hard_surface", "target_faces": 18000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.8, "trellis_mode": "two_view_fb"},
    "boss_kraken_core": {"wave": 1, "profile": "hard_surface", "target_faces": 22000, "rigged": True, "yaw_deg": 180.0, "max_mb": 3.0, "trellis_mode": "single_front"},
    "boss_charybdis_leviathan": {"wave": 1, "profile": "organic", "target_faces": 22000, "rigged": True, "yaw_deg": 90.0, "max_mb": 3.2},
    "enemy_manta_drone": {"wave": 1, "profile": "hard_surface", "target_faces": 14000, "rigged": True, "yaw_deg": 0.0, "max_mb": 2.4},
    "enemy_dredge_walker": {"wave": 1, "profile": "hard_surface", "target_faces": 15000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.4},
    "enemy_siren_angler": {"wave": 1, "profile": "organic", "target_faces": 15000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.4, "trellis_mode": "two_view_fb"},
    "enemy_leech_swarmer": {"wave": 1, "profile": "organic", "target_faces": 10000, "rigged": True, "yaw_deg": 0.0, "max_mb": 1.8},
    "enemy_shield_tender": {"wave": 1, "profile": "hard_surface", "target_faces": 12000, "rigged": True, "yaw_deg": 180.0, "max_mb": 2.2},
    # Wave 2 — 6 Hero World Props
    "prop_dive_bell": {"wave": 2, "profile": "hard_surface", "target_faces": 16000, "rigged": False, "yaw_deg": 180.0, "max_mb": 2.6, "trellis_mode": "single_front"},
    "prop_sunken_wreck": {"wave": 2, "profile": "hard_surface", "target_faces": 20000, "rigged": False, "yaw_deg": 90.0, "max_mb": 2.8, "trellis_mode": "single_left"},
    "prop_basalt_arch": {"wave": 2, "profile": "organic", "target_faces": 16000, "rigged": False, "yaw_deg": 90.0, "max_mb": 2.4},
    "prop_hydrothermal_vent": {"wave": 2, "profile": "organic", "target_faces": 16000, "rigged": False, "yaw_deg": 180.0, "max_mb": 2.4},
    "prop_coral_outcrop": {"wave": 2, "profile": "organic", "target_faces": 14000, "rigged": False, "yaw_deg": 180.0, "max_mb": 2.2},
    "prop_salvage_beacon": {"wave": 2, "profile": "hard_surface", "target_faces": 10000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.8},
    # Wave 3 — 9 Tactical/Scatter Props + 2 New v5.0 Interactables
    "prop_harpoon_torpedo": {"wave": 3, "profile": "hard_surface", "target_faces": 8000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.4},
    "prop_lift_bag_rig": {"wave": 3, "profile": "hard_surface", "target_faces": 9000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.6},
    "prop_magnetic_sea_mine": {"wave": 3, "profile": "hard_surface", "target_faces": 9000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.6, "trellis_mode": "single_front"},
    "prop_salvage_canister": {"wave": 3, "profile": "hard_surface", "target_faces": 7000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.4},
    "prop_acoustic_decoy": {"wave": 3, "profile": "hard_surface", "target_faces": 7000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.4},
    "prop_scatter_reef_boulder": {"wave": 3, "profile": "organic", "target_faces": 6000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.2},
    "prop_scatter_coral_cluster": {"wave": 3, "profile": "organic", "target_faces": 6000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.2},
    "prop_scatter_basalt_slab": {"wave": 3, "profile": "organic", "target_faces": 6000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.2},
    "prop_scatter_sponge_rubble": {"wave": 3, "profile": "organic", "target_faces": 6000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.2},
    "prop_destructible_coral_pillar": {"wave": 3, "profile": "organic", "target_faces": 10000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.8},
    "prop_unstable_reactor_core": {"wave": 3, "profile": "hard_surface", "target_faces": 10000, "rigged": False, "yaw_deg": 180.0, "max_mb": 1.8, "trellis_mode": "single_front"},
}

# In-process PyTorch native SDPA shim for xformers.ops + minimal open3d/kaolin stubs
TRELLIS_SDPA_RUNNER = textwrap.dedent("""
    import inspect, json, os, struct, sys, types
    os.environ["SPCONV_ALGO"] = "native"
    os.environ["ATTN_BACKEND"] = "sdpa"
    os.environ["SPARSE_ATTN_BACKEND"] = "xformers"

    import torch
    import torch.nn.functional as F
    import numpy as np
    from PIL import Image

    # 1. Pure-PyTorch native SDPA shim replacing xformers.ops.memory_efficient_attention + BlockDiagonalMask
    class _BlockDiagonalMask:
        def __init__(self, q_seqlens, kv_seqlens):
            self.q_seqlens = list(q_seqlens)
            self.kv_seqlens = list(kv_seqlens)

        @classmethod
        def from_seqlens(cls, q_seqlen, kv_seqlen=None):
            return cls(q_seqlen, q_seqlen if kv_seqlen is None else kv_seqlen)

    def _sdpa_mea(q, k, v, attn_bias=None, **kwargs):
        # q, k, v: [B, L, H, C]
        if attn_bias is None or not hasattr(attn_bias, "q_seqlens"):
            qp = q.permute(0, 2, 1, 3).contiguous()
            kp = k.permute(0, 2, 1, 3).contiguous()
            vp = v.permute(0, 2, 1, 3).contiguous()
            out = F.scaled_dot_product_attention(qp, kp, vp)
            return out.permute(0, 2, 1, 3).contiguous()

        # Block-diagonal varlen attention over batch index 0
        outs = []
        qi, ki = 0, 0
        for ql, kl in zip(attn_bias.q_seqlens, attn_bias.kv_seqlens):
            if ql == 0:
                continue
            qs = q[:, qi : qi + ql].permute(0, 2, 1, 3).contiguous()
            ks = k[:, ki : ki + kl].permute(0, 2, 1, 3).contiguous()
            vs = v[:, ki : ki + kl].permute(0, 2, 1, 3).contiguous()
            os_blk = F.scaled_dot_product_attention(qs, ks, vs).permute(0, 2, 1, 3).contiguous()
            outs.append(os_blk)
            qi += ql
            ki += kl
        return torch.cat(outs, dim=1) if outs else q.new_empty(q.shape)

    xf_mod = types.ModuleType("xformers")
    xf_ops = types.ModuleType("xformers.ops")
    xf_fmha = types.ModuleType("xformers.ops.fmha")
    xf_fmha.BlockDiagonalMask = _BlockDiagonalMask
    xf_ops.fmha = xf_fmha
    xf_ops.memory_efficient_attention = _sdpa_mea
    xf_mod.ops = xf_ops
    sys.modules["xformers"] = xf_mod
    sys.modules["xformers.ops"] = xf_ops
    sys.modules["xformers.ops.fmha"] = xf_fmha

    # 2. Stub unused optional modules (open3d for text-to-3d hint, kaolin check_tensor assert, rasterizers)
    o3d = types.ModuleType("open3d")
    o3d.geometry = types.SimpleNamespace(TriangleMesh=object)
    sys.modules["open3d"] = o3d

    def _check_tensor(t, shape=None, throw=False):
        if not torch.is_tensor(t):
            if throw:
                raise AssertionError("Not a tensor")
            return False
        if shape is not None:
            if len(t.shape) != len(shape):
                return False
            for a, b in zip(t.shape, shape):
                if b is not None and a != b:
                    return False
        return True

    kal = types.ModuleType("kaolin")
    kal_u = types.ModuleType("kaolin.utils")
    kal_t = types.ModuleType("kaolin.utils.testing")
    kal_t.check_tensor = _check_tensor
    kal_u.testing = kal_t
    kal.utils = kal_u
    sys.modules["kaolin"] = kal
    sys.modules["kaolin.utils"] = kal_u
    sys.modules["kaolin.utils.testing"] = kal_t

    for opt_mod in ("nvdiffrast", "nvdiffrast.torch", "diff_gaussian_rasterization", "xatlas"):
        sys.modules.setdefault(opt_mod, types.ModuleType(opt_mod))

    repo_dir, view_json, out_glb, steps = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3], max(24, int(sys.argv[4]))
    trellis_mode = sys.argv[5] if len(sys.argv) > 5 else "multidiffusion"
    os.chdir(repo_dir)
    sys.path.insert(0, repo_dir)

    def load_dino_clean(p):
        arr = np.asarray(Image.open(p).convert("RGBA"), dtype=np.uint8).copy()
        arr[arr[..., 3] < 16] = 0
        a01 = arr[..., 3:4].astype(np.float32) / 255.0
        arr[..., :3] = np.clip(np.round(arr[..., :3].astype(np.float32) * a01), 0, 255).astype(np.uint8)
        return Image.fromarray(arr, mode="RGBA")

    from trellis.pipelines import TrellisImageTo3DPipeline
    pipe = TrellisImageTo3DPipeline.from_pretrained("microsoft/TRELLIS-image-large")
    pipe.cuda()

    ss_params = {"steps": steps, "cfg_strength": 7.5}
    sl_params = {"steps": steps, "cfg_strength": 3.0}
    outputs = None

    if trellis_mode in ("single_front", "single_left"):
        vkey = "left" if trellis_mode == "single_left" else "front"
        img_single = load_dino_clean(view_json[vkey])
        print(f"[TRELLIS] Running single-view pipe.run ({vkey}, steps={steps})...", flush=True)
        outputs = pipe.run(
            img_single,
            seed=42,
            formats=["mesh"],
            sparse_structure_sampler_params=ss_params,
            slat_sampler_params=sl_params,
        )
        print(f"[TRELLIS] Success mode={trellis_mode} verts={len(outputs['mesh'][0].vertices)} faces={len(outputs['mesh'][0].faces)}", flush=True)
    elif trellis_mode in ("two_view_fb", "two_view_fl"):
        keys_2 = ("front", "left") if trellis_mode == "two_view_fl" else ("front", "back")
        imgs = [load_dino_clean(view_json[k]) for k in keys_2 if k in view_json]
        sig = inspect.signature(pipe.run_multi_image)
        kw = {"seed": 42, "sparse_structure_sampler_params": ss_params, "slat_sampler_params": sl_params}
        if "formats" in sig.parameters:
            kw["formats"] = ["mesh"]
        if "mode" in sig.parameters:
            kw["mode"] = "stochastic"
        print(f"[TRELLIS] Running 2-view stochastic ({keys_2}, steps={steps})...", flush=True)
        outputs = pipe.run_multi_image(imgs, **kw)
        print(f"[TRELLIS] Success mode={trellis_mode} verts={len(outputs['mesh'][0].vertices)} faces={len(outputs['mesh'][0].faces)}", flush=True)
    else:
        ordered_keys = [k for k in ("front", "left", "back", "right") if k in view_json]
        imgs = [load_dino_clean(view_json[k]) for k in ordered_keys]
        sig = inspect.signature(pipe.run_multi_image)
        for m_try in ("multidiffusion", "stochastic"):
            try:
                kw = {"seed": 42, "sparse_structure_sampler_params": ss_params, "slat_sampler_params": sl_params}
                if "formats" in sig.parameters:
                    kw["formats"] = ["mesh"]
                if "mode" in sig.parameters:
                    kw["mode"] = m_try
                print(f"[TRELLIS] Running run_multi_image ({len(imgs)} views, mode={m_try}, steps={steps})...", flush=True)
                outputs = pipe.run_multi_image(imgs, **kw)
                if outputs and "mesh" in outputs and len(outputs["mesh"][0].vertices) > 64:
                    print(f"[TRELLIS] Success mode={m_try} verts={len(outputs['mesh'][0].vertices)} faces={len(outputs['mesh'][0].faces)}", flush=True)
                    break
            except Exception as exc:
                print(f"[TRELLIS] mode={m_try} failed: {exc}", flush=True)
                if m_try == "stochastic":
                    raise

    mesh = outputs["mesh"][0]
    v_zup = mesh.vertices.detach().cpu().numpy().astype(np.float32)
    v_yup = np.stack([v_zup[:, 0], v_zup[:, 2], -v_zup[:, 1]], axis=-1).astype(np.float32)
    faces = mesh.faces.detach().cpu().numpy().astype(np.uint32)
    v_bytes, f_bytes = v_yup.tobytes(), faces.tobytes()
    while len(v_bytes) % 4:
        v_bytes += b"\\x00"
    while len(f_bytes) % 4:
        f_bytes += b"\\x00"
    bin_blob = v_bytes + f_bytes
    gltf = {
        "asset": {"version": "2.0", "generator": "ironreef-v5-mit-trellis-sdpa"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
        "buffers": [{"byteLength": len(bin_blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(v_bytes), "target": 34962},
            {"buffer": 0, "byteOffset": len(v_bytes), "byteLength": len(f_bytes), "target": 34963},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": int(len(v_yup)), "type": "VEC3", "min": v_yup.min(0).tolist(), "max": v_yup.max(0).tolist()},
            {"bufferView": 1, "componentType": 5125, "count": int(faces.size), "type": "SCALAR"},
        ],
    }
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4:
        jb += b" "
    with open(out_glb, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_blob)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(bin_blob), 0x004E4942) + bin_blob)
""").strip()


def run_step(cmd: list[str], label: str, timeout: int = 900) -> str:
    print(f"  [{label}]", flush=True)
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, timeout=timeout)
    if res.returncode != 0:
        raise RuntimeError(f"{label} failed (exit {res.returncode}):\nSTDOUT:\n{res.stdout[-1800:]}\nSTDERR:\n{res.stderr[-1800:]}")
    return res.stdout


def _reencode_glb_textures(src_glb: Path, dst_glb: Path, color_size: int, nrm_orm_size: int) -> None:
    """Re-encodes embedded GLB images before gltfpack -cc:
    albedo/emissive -> JPEG q88 (core glTF 2.0, ~8x smaller than 2K PNG),
    normal & orm    -> lossless PNG at nrm_orm_size (ZERO JPEG normal maps!).
    """
    from PIL import Image

    raw = src_glb.read_bytes()
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    assert jtype == 0x4E4F534A
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    b_off = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, b_off)
    assert btype == 0x004E4942
    old_bin = raw[b_off + 8 : b_off + 8 + blen]

    images = gltf.get("images") or []
    textures = gltf.get("textures") or []
    bvs = gltf.get("bufferViews") or []

    # Identify which image indices are used for normalTexture / ORM / emissiveTexture (all lossless PNG!)
    lossless_img_idxs: set[int] = set()
    for mat in gltf.get("materials") or []:
        for key in ("normalTexture", "occlusionTexture", "emissiveTexture"):
            ref = mat.get(key)
            if isinstance(ref, dict) and ref.get("index") is not None:
                src = textures[ref["index"]].get("source")
                if src is not None:
                    lossless_img_idxs.add(int(src))
        mr = (mat.get("pbrMetallicRoughness") or {}).get("metallicRoughnessTexture")
        if isinstance(mr, dict) and mr.get("index") is not None:
            src = textures[mr["index"]].get("source")
            if src is not None:
                lossless_img_idxs.add(int(src))

    # Build fresh BIN blob replacing ONLY bufferViews referenced by images
    img_bv_map: dict[int, int] = {int(im["bufferView"]): ii for ii, im in enumerate(images) if "bufferView" in im}
    new_bin = bytearray()
    for bvi, bv in enumerate(bvs):
        bo = int(bv.get("byteOffset", 0))
        bl = int(bv["byteLength"])
        chunk = old_bin[bo : bo + bl]
        if bvi in img_bv_map:
            ii = img_bv_map[bvi]
            im_obj = Image.open(io.BytesIO(chunk))
            name_low = str(images[ii].get("name") or "").lower()
            is_lossless = (ii in lossless_img_idxs) or ("normal" in name_low) or ("orm" in name_low) or ("emissive" in name_low)
            cap = nrm_orm_size if is_lossless else color_size
            if max(im_obj.size) > cap:
                im_obj = im_obj.resize((cap, cap), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            if is_lossless:
                im_obj.save(buf, format="PNG", optimize=True, compress_level=9)
                images[ii]["mimeType"] = "image/png"
            else:
                im_obj.convert("RGB").save(buf, format="JPEG", quality=88, optimize=True)
                images[ii]["mimeType"] = "image/jpeg"
            chunk = buf.getvalue()
        while len(new_bin) % 4:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(chunk)
        new_bin.extend(chunk)
    while len(new_bin) % 4:
        new_bin.append(0)

    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4:
        jb += b" "
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    with open(dst_glb, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(new_bin)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942) + new_bin)


def pack_meshopt(src_glb: Path, dst_glb: Path, color_size: int = 1024, nrm_orm_size: int = 512) -> str:
    dst_glb.parent.mkdir(parents=True, exist_ok=True)
    tmp_re = src_glb.with_name(f"{src_glb.stem}_reenc.glb")
    tmp_out = dst_glb.with_name(f"{dst_glb.stem}.packtmp.glb")
    _reencode_glb_textures(src_glb, tmp_re, color_size=color_size, nrm_orm_size=nrm_orm_size)
    cmd = [GLTFPACK_BIN, "-i", str(tmp_re), "-o", str(tmp_out), "-cc", "-kn", "-km", "-ke", "-ac"]
    try:
        run_step(cmd, f"gltfpack-meshopt-c{color_size}-p{nrm_orm_size}", timeout=180)
        for attempt in range(5):
            try:
                os.replace(tmp_out, dst_glb)
                break
            except OSError:
                if attempt == 4:
                    raise
                time.sleep(0.4)
    finally:
        tmp_re.unlink(missing_ok=True)
        tmp_out.unlink(missing_ok=True)
    return f"meshopt_jpg{color_size}_png_nrm_orm{nrm_orm_size}"


def record_provenance(asset_id: str, views_used: list[str], rigged: bool) -> None:
    st_path = ROOT / "studio" / "persistent_state.json"
    if not st_path.exists():
        return
    st = json.loads(st_path.read_text(encoding="utf-8"))
    prov = [p for p in st.get("asset_provenance", []) if p.get("asset_id") != asset_id]
    prov.append({
        "asset_id": asset_id,
        "generator": "trellis_mit",
        "views_used": views_used,
        "license": "MIT",
        "textured": True,
        "rigged": rigged,
    })
    st["asset_provenance"] = prov
    payload = json.dumps(st, indent=2) + "\n"
    for attempt in range(4):
        try:
            tmp_p = st_path.with_suffix(".json.tmp")
            tmp_p.write_text(payload, encoding="utf-8", newline="\n")
            os.replace(tmp_p, st_path)
            return
        except OSError:
            if attempt == 3:
                return
            time.sleep(0.15)


def forge_one(asset_id: str, *, skip_trellis_if_cached: bool = False, reproject_from_raw: bool = False, yaw_override: float | None = None, keep_temp: bool = True) -> dict:
    spec = CATALOG[asset_id]
    sheet = TURNAROUND_DIR / f"{asset_id}_sheet.png"
    if not sheet.exists():
        raise FileNotFoundError(f"Missing turnaround sheet: {sheet}")

    split_dir = SPLITS_ROOT / asset_id
    stage = TEMP_ROOT / asset_id
    stage.mkdir(parents=True, exist_ok=True)
    tmp_raw = stage / f"{asset_id}_raw_shape.glb"
    tmp_trellis = stage / f"{asset_id}_trellis.glb"
    tmp_rigged = stage / f"{asset_id}_rigged.glb"
    out_glb = MODELS_DIR / f"{asset_id}.glb"
    clay_png = QA_DIR / f"{asset_id}_clay_turntable.png"
    yaw = spec["yaw_deg"] if yaw_override is None else float(yaw_override)

    print(f"\n=== [TRELLIS v5] {asset_id} (wave={spec['wave']}, profile={spec['profile']}, yaw={yaw}) ===", flush=True)
    split_m = split_turnaround_sheet(sheet, split_dir, layout="front_left_back_right", panels_count=4, border_ratio=0.15)
    print(f"  [SPLIT] layout={split_m['detected_layout']} mirrored_r={split_m['mirrored_right_from_left']} spread={split_m['vertical_height_spread_pct']}%", flush=True)
    views_vit = split_m["views"]
    views_uv = split_m["views_dilated_uv"]

    with acquire_single_gpu_mutex(Path(r"C:\GameDev\.locks\gpu.lock")):
        evict_comfyui_if_awake()
        if skip_trellis_if_cached and tmp_trellis.exists() and not reproject_from_raw:
            print(f"  [CACHE] Reusing {tmp_trellis}", flush=True)
        else:
            if not (reproject_from_raw and tmp_raw.exists()):
                t_mode = spec.get("trellis_mode", "multidiffusion")
                t_steps = "32" if t_mode != "multidiffusion" else "28"
                t_out = run_step([
                    str(TRELLIS_PY), "-c", TRELLIS_SDPA_RUNNER,
                    str(TRELLIS_REPO), json.dumps(views_vit), str(tmp_raw), t_steps, t_mode,
                ], f"trellis-sdpa-{t_mode}", timeout=900)
                for line in t_out.splitlines():
                    if "[TRELLIS]" in line:
                        print(f"  {line}", flush=True)
            else:
                print(f"  [CACHE] Reusing raw shape {tmp_raw}", flush=True)
            bake_out = run_step([
                str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
                "--python", str(CLEAN_BAKER), "--",
                "--input", str(tmp_raw),
                "--views-json", json.dumps(views_uv),
                "--output", str(tmp_trellis),
                "--target-faces", str(spec["target_faces"]),
                "--tex-size", "2048",
                "--profile", spec["profile"],
                "--yaw-deg", str(yaw),
                "--asset-id", asset_id,
            ], "blender-v51-clean-remesh+bake-2k", timeout=600)
            for line in bake_out.splitlines():
                if line.startswith('{"ok":'):
                    print(f"  [BAKE] {line}", flush=True)

        run_step([
            str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
            "--python", str(RIG_LIB), "--",
            "--input", str(tmp_trellis),
            "--output", str(tmp_rigged),
            "--asset-id", asset_id,
            "--clay-out", str(clay_png),
            "--yaw-deg", "0.0",
        ], "blender-rig+clay", timeout=600)

        if asset_id in PLAYER_MECHS:
            audit_out = run_step([
                str(BLENDER_EXE), "-b", "--factory-startup", "-Y", "--python-exit-code", "1",
                "--python", str(RIGIDITY_AUDIT), "--",
                "--only", asset_id,
                "--input-glb", str(tmp_rigged),
            ], "audit-mech-rigidity", timeout=300)
            if "=== AUDIT_MECH_RIGIDITY_JSON ===" in audit_out:
                print(audit_out[audit_out.index("=== AUDIT_MECH_RIGIDITY_JSON ==="):][-1200:], flush=True)

    color_cap = 512 if asset_id.startswith("prop_scatter_") else 1024
    nrm_orm_cap = 768 if asset_id in PLAYER_MECHS else 512
    pack_mode = pack_meshopt(tmp_rigged, out_glb, color_size=color_cap, nrm_orm_size=nrm_orm_cap)
    val_out = run_step([sys.executable, str(VALIDATOR), "--glb", str(out_glb)], "validate-glb", timeout=60)
    metrics = json.loads(val_out)
    metrics["asset_id"] = asset_id
    metrics["pack_mode"] = pack_mode
    metrics["size_mb"] = round(metrics["size_bytes"] / (1024 * 1024), 3)
    print(f"  [VALID] {json.dumps(metrics)}", flush=True)

    if metrics.get("jpeg_normals_detected"):
        raise RuntimeError(f"{asset_id}: JPEG normal map detected!")
    if not metrics.get("meshopt"):
        raise RuntimeError(f"{asset_id}: EXT_meshopt_compression missing!")
    if spec["rigged"] and (metrics.get("skins", 0) < 1 or metrics.get("animations", 0) < 8):
        raise RuntimeError(f"{asset_id}: rigged actor missing skins ({metrics.get('skins')}) or animations ({metrics.get('animations')})")

    record_provenance(asset_id, list(views_vit.keys()), bool(spec["rigged"]))
    if not keep_temp:
        shutil.rmtree(stage, ignore_errors=True)
    return metrics


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default="")
    ap.add_argument("--wave", type=int, choices=[1, 2, 3], default=0)
    ap.add_argument("--skip-trellis-if-cached", action="store_true")
    ap.add_argument("--reproject-from-raw", action="store_true")
    ap.add_argument("--yaw-override", type=float, default=None)
    ap.add_argument("--cleanup-temp", action="store_true")
    args = ap.parse_args()

    if args.assets:
        ids = [x.strip() for x in args.assets.split(",") if x.strip()]
    elif args.wave:
        ids = [k for k, v in CATALOG.items() if v["wave"] == args.wave]
    else:
        ap.error("Specify --assets id1,id2 or --wave 1|2|3")

    results = []
    for aid in ids:
        if aid not in CATALOG:
            raise ValueError(f"Unknown asset ID: {aid}")
        results.append(forge_one(aid, skip_trellis_if_cached=args.skip_trellis_if_cached, reproject_from_raw=args.reproject_from_raw, yaw_override=args.yaw_override, keep_temp=not args.cleanup_temp))
    print("\n=== V5_TRELLIS_SUMMARY ===")
    print(json.dumps(results, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
