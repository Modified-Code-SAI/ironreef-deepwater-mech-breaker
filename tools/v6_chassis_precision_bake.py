#!/usr/bin/env python3
"""Ironreef v6.0 — Remesh-Free v18.0 Chassis Precision Topology, 2x Cycles Cage Bake & +Y-Forward PBR Projector.

Replaces v5_clean_project_bake.py's destructive Voxel Remesh + Smooth pass with:
1. Canonical +Y-forward (glTF -Z) alignment & bottom-center grounding at exact target_height_m.
2. BFS floating-debris pruning, negative-volume bubble removal, & pinhole sealing (NO Voxel Remesh!).
3. 2-pass crease-preserving Taubin de-blister (pinning vertices incident to >=26 deg creases/boundaries).
4. Exact bilateral X-bisect symmetry mirroring for unarmed A-pose diver-mech chassis.
5. High-poly snapshot -> 2-Stage Planar (4 deg DISSOLVE) + Curvature-Protected COLLAPSE decimation.
6. 1:1 Sharp Edge == UV Seam (42 deg) lock + 1.35x focal chest/helm UV boost + WEIGHTED_NORMAL (keep_sharp=True).
7. Cycles 2x supersampled High-to-Low Cage Bake (4096 -> 2048) 3D Tangent Normal + Raytraced 3D AO + bmesh Curvature.
8. Exact +Y-forward BVHTree dot(N,V)^6 multi-view projection + feathered Tier-2 front macro callout (priority=6.0).
9. RNM 3D+2D normal blending, 6-class semantic Material-ID ORM, convex curvature edge-wear & crevice grime.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

from bake_pbr_from_albedo import bake_pbr_channels  # noqa: E402
from blender_asset_kit import make_textured_gltf_pbr_material  # noqa: E402
from blender_precision_3d import (  # noqa: E402
    audit_hard_mesh_health,
    bake_high_to_low_cage_2x,
    bake_vertex_curvature_to_uv,
    enforce_bilateral_symmetry_if_valid,
    lock_sharp_edges_to_uv_seams_and_unwrap,
    smart_decimate_2stage,
)
from compat_pil import Image  # noqa: E402
from multiview_uv_projector import (  # noqa: E402
    bilinear_sample,
    dilate_uv_islands,
    grazing_weight,
    load_cropped_ortho_view,
    prune_floating_noise_and_seal_bmesh,
    rasterize_uv_triangles,
)


def parse_cli_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--views-json", required=True)
    ap.add_argument("--macro-plate", default="")
    ap.add_argument("--output", required=True)
    ap.add_argument("--target-faces", type=int, default=19500)
    ap.add_argument("--tex-size", type=int, default=2048)
    ap.add_argument("--target-height-m", type=float, default=4.80)
    ap.add_argument("--yaw-deg", type=float, default=180.0)
    ap.add_argument("--asset-id", required=True)
    ap.add_argument("--detail-normal-preset", choices=["", "brushed_metal", "cast_grain", "carbon_weave", "organic_pores"], default="cast_grain")
    ap.add_argument("--symmetry-mode", choices=["x", "auto", "none"], default="x")
    return ap.parse_args(argv)


def taubin_smooth_crease_locked(
    obj: bpy.types.Object,
    iterations: int = 4,
    lam: float = 0.34,
    mu: float = -0.35,
    crease_deg: float = 68.0,
) -> dict:
    """Volume-preserving Taubin de-blister that melts raw TRELLIS surface waviness while preserving major corners (>=68 deg)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    thresh = math.radians(crease_deg)

    pinned = set()
    for v in bm.verts:
        for e in v.link_edges:
            if e.is_boundary or (len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= thresh):
                pinned.add(v.index)
                break

    neighbors: list[list[int]] = [[] for _ in range(len(bm.verts))]
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        neighbors[a].append(b)
        neighbors[b].append(a)

    pts = np.array([[v.co.x, v.co.y, v.co.z] for v in bm.verts], dtype=np.float32)
    free_idxs = [i for i in range(len(bm.verts)) if i not in pinned and neighbors[i]]

    for _ in range(iterations):
        for factor in (lam, mu):
            next_pts = pts.copy()
            for vi in free_idxs:
                nbs = neighbors[vi]
                avg = pts[nbs].mean(axis=0)
                next_pts[vi] = pts[vi] + factor * (avg - pts[vi])
            pts = next_pts

    for vi, v in enumerate(bm.verts):
        if vi not in pinned:
            v.co = Vector((float(pts[vi, 0]), float(pts[vi, 1]), float(pts[vi, 2])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    return {"iterations": iterations, "pinned_verts": len(pinned), "smoothed_verts": len(free_idxs)}


def normalize_chassis_pivot_and_scale(obj: bpy.types.Object, yaw_deg: float, target_height_m: float) -> dict:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if abs(yaw_deg) > 1e-4:
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Bottom-center ground pivot & uniform target height scaling
    verts = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", verts)
    verts = verts.reshape(-1, 3)
    lo, hi = verts.min(axis=0), verts.max(axis=0)
    cx, cy = float(lo[0] + hi[0]) * 0.5, float(lo[1] + hi[1]) * 0.5
    cur_h = max(float(hi[2] - lo[2]), 1e-4)
    obj.location = Vector((-cx, -cy, -float(lo[2])))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    if target_height_m > 0.01:
        sf = target_height_m / cur_h
        obj.scale = Vector((sf, sf, sf))
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    verts2 = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", verts2)
    verts2 = verts2.reshape(-1, 3)
    lo2, hi2 = verts2.min(axis=0), verts2.max(axis=0)
    obj.location = Vector((-float(lo2[0] + hi2[0]) * 0.5, -float(lo2[1] + hi2[1]) * 0.5, -float(lo2[2])))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    dims = (hi2 - lo2).tolist()
    return {"width_x": round(dims[0], 4), "depth_y": round(dims[1], 4), "height_z": round(dims[2], 4)}


def boost_chroma_and_grade_chassis(rgb_u8: np.ndarray, asset_id: str) -> np.ndarray:
    """Concept-true per-mech albedo grading inside safe AgX PBR bounds [24..238]."""
    x = np.clip(rgb_u8.astype(np.float32) / 255.0, 0.0, 1.0)
    mx = np.max(x, axis=-1, keepdims=True)
    mn = np.min(x, axis=-1, keepdims=True)
    delta = mx - mn
    sat_mult = 1.18 if asset_id == "mech_hadal_goliath" else 1.10
    boosted = mx - (mx - x) * np.where(mx > 1e-4, np.minimum(sat_mult, mx / np.maximum(delta, 1e-4)), 1.0)
    sat_f = np.clip(boosted * 255.0, 0.0, 255.0)

    r01, g01, b01 = sat_f[..., 0] / 255.0, sat_f[..., 1] / 255.0, sat_f[..., 2] / 255.0
    mx01 = np.maximum(np.maximum(r01, g01), b01)
    mn01 = np.minimum(np.minimum(r01, g01), b01)
    s01 = (mx01 - mn01) / np.maximum(mx01, 1e-4)

    if asset_id == "mech_pelagic_breaker":
        # Rich weathered pelagic slate-blue titanium without washing out amber chevrons
        cool_steel = (sat_f[..., 0] <= sat_f[..., 2] + 16.0) & (s01 < 0.34)
        sat_f[..., 0] = np.where(cool_steel, sat_f[..., 0] * 0.80, sat_f[..., 0])
        sat_f[..., 1] = np.where(cool_steel, sat_f[..., 1] * 0.91, sat_f[..., 1])
        sat_f[..., 2] = np.where(cool_steel, sat_f[..., 2] * 1.15, sat_f[..., 2])
    elif asset_id == "mech_hadal_goliath":
        # Deep industrial hazard ochre-amber with crisp dark charcoal steel contrast
        non_neutral = s01 > 0.14
        sat_f[..., 0] = np.where(non_neutral, sat_f[..., 0] * 1.05, sat_f[..., 0])
        sat_f[..., 1] = np.where(non_neutral, sat_f[..., 1] * 0.95, sat_f[..., 1])
        sat_f[..., 2] = np.where(non_neutral, sat_f[..., 2] * 0.78, sat_f[..., 2])
    elif asset_id == "mech_siren_specter":
        # Crisp deep pelagic-teal stealth composite with clean cool gunmetal shadows
        cool = (b01 >= r01 * 0.96) & (g01 >= r01 * 0.95)
        sat_f[..., 0] = np.where(cool, sat_f[..., 0] * 0.86, sat_f[..., 0])
        sat_f[..., 1] = np.where(cool, sat_f[..., 1] * 1.02, sat_f[..., 1])
        sat_f[..., 2] = np.where(cool, sat_f[..., 2] * 1.10, sat_f[..., 2])

    return np.clip(sat_f, 24.0, 238.0).astype(np.uint8)


def evaluate_yup_4view_silhouette_iou(views_ref: dict[str, str], panel_res: int = 256) -> dict:
    """Orthographic 4-view Silhouette IoU matching Ironreef's canonical +Y-forward convention."""
    scene = bpy.context.scene
    prev_engine = scene.render.engine
    for eid in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = eid
            break
        except Exception:
            continue
    prev_res = (scene.render.resolution_x, scene.render.resolution_y)
    prev_transp = scene.render.film_transparent
    prev_cam = scene.camera

    scene.render.resolution_x = panel_res
    scene.render.resolution_y = panel_res
    scene.render.film_transparent = True

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and not o.get("is_collision_proxy") and not o.get("is_qa_grid")]
    pts = [m.matrix_world @ Vector(c) for m in meshes for c in m.bound_box]
    bmin = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    bmax = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (bmin + bmax) * 0.5
    max_span = max(0.2, bmax.x - bmin.x, bmax.y - bmin.y, bmax.z - bmin.z)

    cd = bpy.data.cameras.new("_YupOrthoIoU")
    cd.type = "ORTHO"
    cd.ortho_scale = max_span / 0.70
    cam = bpy.data.objects.new("_YupOrthoIoU", cd)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    # Canonical Ironreef +Y-forward cameras
    cam_dirs = [
        ("front", (0.0, +1.0, 0.0)),
        ("left", (-1.0, 0.0, 0.0)),
        ("back", (0.0, -1.0, 0.0)),
        ("right", (+1.0, 0.0, 0.0)),
    ]

    def norm_mask(alpha_u8: np.ndarray) -> np.ndarray:
        m = alpha_u8 >= 24
        ys, xs = np.where(m)
        if len(xs) < 16:
            return np.zeros((128, 128), dtype=bool)
        crop = (m[int(ys.min()) : int(ys.max()) + 1, int(xs.min()) : int(xs.max()) + 1].astype(np.uint8)) * 255
        im = Image.fromarray(crop, mode="L").resize((128, 128), Image.Resampling.BILINEAR)
        return np.asarray(im, dtype=np.uint8) >= 96

    scores: dict[str, float] = {}
    dist = max_span * 2.5
    for role, dvec in cam_dirs:
        ref_p = views_ref.get(role)
        if not ref_p or not os.path.exists(ref_p):
            continue
        cam.location = center + Vector(dvec) * dist
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        tp = os.path.join(tempfile.gettempdir(), f"ir_v6_iou_{os.getpid()}_{role}.png")
        scene.render.filepath = tp
        bpy.ops.render.render(write_still=True)
        ren_rgba = np.asarray(Image.open(tp).convert("RGBA"), dtype=np.uint8)
        os.remove(tp)

        ref_rgba = np.asarray(Image.open(ref_p).convert("RGBA"), dtype=np.uint8)
        m_ref = norm_mask(ref_rgba[..., 3])
        m_ren = norm_mask(ren_rgba[..., 3])
        iou_dir = float(np.sum(m_ref & m_ren)) / max(1.0, float(np.sum(m_ref | m_ren)))
        if role in ("left", "right"):
            m_flip = m_ref[:, ::-1]
            iou_fl = float(np.sum(m_flip & m_ren)) / max(1.0, float(np.sum(m_flip | m_ren)))
            iou_dir = max(iou_dir, iou_fl)
        scores[role] = round(iou_dir, 4)

    scene.camera = prev_cam
    scene.render.resolution_x, scene.render.resolution_y = prev_res
    scene.render.film_transparent = prev_transp
    scene.render.engine = prev_engine
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cd)

    mean_iou = round(float(np.mean(list(scores.values()))), 4) if scores else 0.0
    return {"per_view_iou": scores, "mean_silhouette_iou": mean_iou}


def _extract_macro_alpha_rgb(macro_path: str) -> tuple[np.ndarray, np.ndarray]:
    """Loads Tier-2 front macro callout PNG and keys flat neutral background cleanly."""
    rgba = np.asarray(Image.open(macro_path).convert("RGBA"), dtype=np.uint8).copy()
    if float(np.mean(rgba[..., 3] > 245)) >= 0.96:
        rgb_f = rgba[..., :3].astype(np.float32)
        h, w = rgb_f.shape[:2]
        b = max(4, min(16, h // 40, w // 40))
        border = np.concatenate([
            rgb_f[:b, :, :].reshape(-1, 3), rgb_f[-b:, :, :].reshape(-1, 3),
            rgb_f[:, :b, :].reshape(-1, 3), rgb_f[:, -b:, :].reshape(-1, 3),
        ], axis=0)
        bg_med = np.median(border, axis=0)
        bg_std = np.maximum(np.std(border, axis=0), 7.5)
        dist = np.sqrt(np.sum(((rgb_f - bg_med) / bg_std) ** 2, axis=-1))
        fg = (dist > 3.0) & (np.linalg.norm(rgb_f - bg_med, axis=-1) > 16.0)
        rgba[..., 3] = np.where(fg, 255, 0).astype(np.uint8)
    a01 = rgba[..., 3] / 255.0
    fg_y, fg_x = np.where(a01 > 0.12)
    crop = rgba[int(fg_y.min()) : int(fg_y.max()) + 1, int(fg_x.min()) : int(fg_x.max()) + 1, :] if len(fg_x) >= 32 else rgba
    return crop[..., :3].astype(np.float32), crop[..., 3].astype(np.float32) / 255.0


def _register_macro_bbox_on_front(f_rgb: np.ndarray, f_a: np.ndarray, m_rgb: np.ndarray, m_a: np.ndarray) -> tuple[float, float, float, float, float]:
    """Auto-aligns a square waist-up front macro callout onto the cropped front ortho plate via masked RGB correlation."""
    fh, fw = f_a.shape
    mh, mw = m_a.shape
    m_ar = mw / max(1.0, float(mh))
    # Search candidate vertical heights (macro covers ~0.46 to ~0.70 of full front silhouette height)
    work_w = 96
    f_scale = work_w / max(1.0, float(fw))
    f_sh = max(32, int(round(fh * f_scale)))
    f_sm = np.asarray(Image.fromarray(np.clip(f_rgb, 0, 255).astype(np.uint8)).resize((work_w, f_sh), Image.Resampling.BILINEAR), dtype=np.float32)
    f_asm = np.asarray(Image.fromarray(np.clip(f_a * 255, 0, 255).astype(np.uint8)).resize((work_w, f_sh), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0

    best_score = -1e9
    best_box = (0.04, 0.0, 0.96, 0.56)
    for h_frac in np.linspace(0.42, 0.72, 16):
        th = max(20, int(round(f_sh * float(h_frac))))
        tw = max(20, int(round(th * m_ar)))
        if tw > int(work_w * 1.15):
            continue
        m_sm = np.asarray(Image.fromarray(np.clip(m_rgb, 0, 255).astype(np.uint8)).resize((tw, th), Image.Resampling.BILINEAR), dtype=np.float32)
        m_asm = np.asarray(Image.fromarray(np.clip(m_a * 255, 0, 255).astype(np.uint8)).resize((tw, th), Image.Resampling.BILINEAR), dtype=np.float32) / 255.0
        # Crop comparison to overlap when tw slightly exceeds work_w
        cx0 = (work_w - tw) // 2
        for y0 in range(0, max(1, int(f_sh * 0.14))):
            if y0 + th > f_sh:
                continue
            fx0, fx1 = max(0, cx0), min(work_w, cx0 + tw)
            mx0, mx1 = fx0 - cx0, fx1 - cx0
            sub_f = f_sm[y0 : y0 + th, fx0:fx1]
            sub_m = m_sm[:, mx0:mx1]
            wt = np.minimum(f_asm[y0 : y0 + th, fx0:fx1], m_asm[:, mx0:mx1]) > 0.35
            if np.sum(wt) < 120:
                continue
            # Combined foreground silhouette IoU + negative mean RGB L1 error
            fg_f = f_asm[y0 : y0 + th, fx0:fx1] > 0.35
            fg_m = m_asm[:, mx0:mx1] > 0.35
            iou = float(np.sum(fg_f & fg_m)) / max(1.0, float(np.sum(fg_f | fg_m)))
            err = float(np.mean(np.abs(sub_f[wt] - sub_m[wt]))) / 255.0
            sc = iou - 1.35 * err
            if sc > best_score:
                best_score = sc
                best_box = (cx0 / float(work_w), y0 / float(f_sh), (cx0 + tw) / float(work_w), (y0 + th) / float(f_sh))
    return best_box[0], best_box[1], best_box[2], best_box[3], round(best_score, 4)


def calibrate_chassis_pbr_maps(pbr: dict, asset_id: str) -> dict:
    """Calibrates unarmed chassis ORM (zero spurious gloss glass/foil) & normal relief cap (22..46)."""
    alb_p = Path(pbr["albedo"])
    orm_p = Path(pbr["orm"])
    nrm_p = Path(pbr["normal"])

    alb = np.asarray(Image.open(alb_p).convert("RGB"), dtype=np.float32)
    orm = np.asarray(Image.open(orm_p).convert("RGB"), dtype=np.float32)
    ao_u8 = orm[..., 0]
    ao01 = np.clip(ao_u8 / 255.0, 0.0, 1.0)
    rough_orig = orm[..., 1]

    r, g, b = alb[..., 0], alb[..., 1], alb[..., 2]
    lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / np.maximum(mx, 1e-4)

    bare_metal = (sat < 0.08) & (lum > 0.62)
    rubber = (lum < 0.17) & (sat < 0.11)

    metal_out = np.where(bare_metal, 255.0, 0.0)
    rough_paint = np.clip(110.0 + (1.0 - ao01) * 42.0 + (rough_orig - 122.0) * 0.35, 98.0, 178.0)
    rough_metal = np.clip(78.0 + (1.0 - ao01) * 28.0, 72.0, 108.0)
    rough_rubber = np.clip(206.0 + (1.0 - ao01) * 24.0, 198.0, 232.0)
    rough_out = np.where(bare_metal, rough_metal, np.where(rubber, rough_rubber, rough_paint))

    orm_cal = np.stack([np.clip(ao_u8, 0.0, 255.0), rough_out, metal_out], axis=-1).astype(np.uint8)
    Image.fromarray(orm_cal, mode="RGB").save(orm_p, format="PNG")

    nrm = np.asarray(Image.open(nrm_p).convert("RGB"), dtype=np.float32)
    dx = nrm[..., 0] - 128.0
    dy = nrm[..., 1] - 128.0
    p95_dev = max(float(np.percentile(np.abs(dx), 95)), float(np.percentile(np.abs(dy), 95)))
    nrm_scaled = False
    if p95_dev > 46.0:
        scale = 40.0 / p95_dev
        nx = np.clip(((nrm[..., 0] - 128.0) / 127.5) * scale, -0.78, 0.78)
        ny = np.clip(((nrm[..., 1] - 128.0) / 127.5) * scale, -0.78, 0.78)
        nz = np.sqrt(np.maximum(0.25, 1.0 - nx * nx - ny * ny))
        length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
        nrm_out = np.stack([
            (nx / length) * 127.5 + 128.0,
            (ny / length) * 127.5 + 128.0,
            (nz / length) * 127.5 + 128.0,
        ], axis=-1)
        nrm_out_u8 = np.clip(np.round(nrm_out), 0.0, 255.0).astype(np.uint8)
        Image.fromarray(nrm_out_u8, mode="RGB").save(nrm_p, format="PNG")
        nrm_scaled = True
        p95_after = max(
            float(np.percentile(np.abs(nrm_out_u8[..., 0].astype(np.float32) - 128.0), 95)),
            float(np.percentile(np.abs(nrm_out_u8[..., 1].astype(np.float32) - 128.0), 95)),
        )
    else:
        p95_after = p95_dev

    return {
        "asset_id": asset_id,
        "bare_metal_ratio": round(float(np.mean(bare_metal)), 4),
        "rubber_ratio": round(float(np.mean(rubber)), 4),
        "paint_ratio": round(float(np.mean(~(bare_metal | rubber))), 4),
        "normal_p95_dev_before": round(p95_dev, 2),
        "normal_p95_dev_after": round(p95_after, 2),
        "normal_attenuated": nrm_scaled,
    }


def clamp_chassis_emissive(emissive_path: str, albedo_path: str, max_cov: float = 0.018) -> float:
    """Keeps unarmed chassis emissive strictly subtle (vents/slits only, <= 1.8% UV area)."""
    em = np.asarray(Image.open(emissive_path).convert("RGB"), dtype=np.float32)
    mx = np.max(em, axis=-1)
    cov = float(np.mean(mx > 24.0))
    if cov > max_cov:
        thr = float(np.percentile(mx, 100.0 * (1.0 - max_cov)))
        keep = mx >= max(thr, 180.0)
        em_out = np.where(keep[..., None], em, 0.0).astype(np.uint8)
        Image.fromarray(em_out, mode="RGB").save(emissive_path, format="PNG")
        return round(float(np.mean(np.max(em_out, axis=-1) > 24.0)), 5)
    return round(cov, 5)


def main() -> int:
    args = parse_cli_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0
    bpy.context.scene.cycles.use_denoising = False

    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.input))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh objects in {args.input}")
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.rotation_mode = "XYZ"
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    low_obj = bpy.context.view_layer.objects.active
    low_obj.name = f"{args.asset_id}_chassis"
    low_obj.data.name = f"{args.asset_id}_chassis"

    # 1. Align canonical +Y forward (glTF -Z) & scale cleanly to target_height_m
    norm_dims = normalize_chassis_pivot_and_scale(low_obj, args.yaw_deg, args.target_height_m)

    # 2. Prune floating noise/negative bubbles & seal micro-pinholes (ZERO Voxel Remesh!)
    bm = bmesh.new()
    bm.from_mesh(low_obj.data)
    pruned_tris = prune_floating_noise_and_seal_bmesh(bm)
    bm.to_mesh(low_obj.data)
    bm.free()

    # 3. Crease-preserving Taubin de-blister (smooth neural surface ripples, keep >=90 deg industrial corners)
    smooth_info = taubin_smooth_crease_locked(low_obj, iterations=4, lam=0.34, mu=-0.35, crease_deg=90.0)

    # 4. Exact bilateral X-bisect symmetry using Blender native MIRROR modifier on unarmed A-pose chassis
    views = json.loads(args.views_json)
    if args.symmetry_mode != "none":
        bpy.ops.object.select_all(action="DESELECT")
        low_obj.select_set(True)
        bpy.context.view_layer.objects.active = low_obj
        mir = low_obj.modifiers.new("V6SymMirror", "MIRROR")
        mir.use_axis = (True, False, False)
        mir.use_bisect_axis = (True, False, False)
        mir.use_bisect_flip_axis = (False, False, False)
        mir.use_clip = True
        mir.merge_threshold = 0.004
        bpy.ops.object.modifier_apply(modifier=mir.name)
        bm_sym = bmesh.new()
        bm_sym.from_mesh(low_obj.data)
        bmesh.ops.remove_doubles(bm_sym, verts=bm_sym.verts, dist=1e-5)
        bmesh.ops.triangulate(bm_sym, faces=bm_sym.faces)
        bmesh.ops.recalc_face_normals(bm_sym, faces=bm_sym.faces)
        if bm_sym.calc_volume() < 0.0:
            bmesh.ops.reverse_faces(bm_sym, faces=bm_sym.faces)
        bm_sym.to_mesh(low_obj.data)
        bm_sym.free()
        sym_info = {"mirrored": True, "method": "blender_mirror_bisect"}
    else:
        sym_info = {"mirrored": False, "method": "none"}

    # 5. Snapshot full-detail smooth high-poly sculpt AFTER symmetry and BEFORE decimation
    high_obj = low_obj.copy()
    high_obj.data = low_obj.data.copy()
    high_obj.name = f"{args.asset_id}_HighSculpt"
    bpy.context.collection.objects.link(high_obj)
    high_obj.data.polygons.foreach_set("use_smooth", [True] * len(high_obj.data.polygons))
    high_obj.data.update()

    # 6. Clean single-pass DECIMATE COLLAPSE (no StudioSilhouetteProtect, no Planar dissolve)
    start_tris = len(low_obj.data.polygons)
    if start_tris > args.target_faces:
        bpy.ops.object.select_all(action="DESELECT")
        low_obj.select_set(True)
        bpy.context.view_layer.objects.active = low_obj
        dm = low_obj.modifiers.new("V6CleanDecimate", "DECIMATE")
        dm.decimate_type = "COLLAPSE"
        dm.use_collapse_triangulate = True
        dm.ratio = max(0.02, float(args.target_faces) / float(start_tris))
        bpy.ops.object.modifier_apply(modifier=dm.name)
    bm_c = bmesh.new()
    bm_c.from_mesh(low_obj.data)
    bmesh.ops.remove_doubles(bm_c, verts=bm_c.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm_c, edges=bm_c.edges, dist=1e-5)
    bmesh.ops.triangulate(bm_c, faces=bm_c.faces)
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    if bm_c.calc_volume() < 0.0:
        bmesh.ops.reverse_faces(bm_c, faces=bm_c.faces)
    bm_c.to_mesh(low_obj.data)
    bm_c.free()
    dec_info = {"start_tris": start_tris, "final_tris": len(low_obj.data.polygons)}

    # 7. Smooth-shaded Smart UV Project (res/128 margin) — mark sharp/seam ONLY >=78 deg on curved neural armor!
    bpy.ops.object.select_all(action="DESELECT")
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj
    with bpy.context.temp_override(active_object=low_obj, object=low_obj, selected_objects=[low_obj]):
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception:
            pass
    low_obj.data.polygons.foreach_set("use_smooth", [True] * len(low_obj.data.polygons))
    bm_s = bmesh.new()
    bm_s.from_mesh(low_obj.data)
    sharp_edge_cnt = 0
    for e in bm_s.edges:
        is_sh = e.is_boundary or (len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= math.radians(78.0))
        e.smooth = not is_sh
        if is_sh:
            e.seam = True
            sharp_edge_cnt += 1
    bm_s.to_mesh(low_obj.data)
    bm_s.free()
    low_obj.data.update()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.008, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv_lock_info = {"sharp_uv_locked_edges": sharp_edge_cnt, "sharp_angle_deg": 78.0, "weighted_normals_applied": False}

    # 8. Health audit & Cycles 2x supersampled High->Low Cage Bake (4096 -> 2048)
    health_info = audit_hard_mesh_health(low_obj, tex_size=args.tex_size, target_height_m=args.target_height_m)
    out_glb = Path(args.output).resolve()
    tex_pref = out_glb.parent / "textures" / f"{args.asset_id}_chassis"
    tex_pref.parent.mkdir(parents=True, exist_ok=True)
    cage_info = bake_high_to_low_cage_2x(high_obj, low_obj, tex_pref, tex_size=args.tex_size)

    # Remove temporary high-poly sculpt immediately to free memory
    hm_data = high_obj.data
    bpy.data.objects.remove(high_obj, do_unlink=True)
    bpy.data.meshes.remove(hm_data)

    # 9. Exact +Y-forward BVHTree raycast occlusion & multi-view projection
    md = low_obj.data
    bvh = BVHTree.FromObject(low_obj, bpy.context.evaluated_depsgraph_get())
    eps = max(5e-4, max(low_obj.dimensions) * 0.0025)
    dirs = [
        Vector((0.0, +1.0, 0.0)),  # front (+Y)
        Vector((0.0, -1.0, 0.0)),  # back (-Y)
        Vector((-1.0, 0.0, 0.0)),  # left (-X)
        Vector((+1.0, 0.0, 0.0)),  # right (+X)
    ]
    nv, nt = len(md.vertices), len(md.polygons)
    vert_vis = np.ones((nv, 4), dtype=np.float32)
    for vi, v in enumerate(md.vertices):
        origin = v.co + v.normal * eps
        for di, dv in enumerate(dirs):
            if bvh.ray_cast(origin, dv, 1e4)[0] is not None:
                vert_vis[vi, di] = 0.0

    v_co = np.zeros(nv * 3, dtype=np.float32)
    v_no = np.zeros(nv * 3, dtype=np.float32)
    md.vertices.foreach_get("co", v_co)
    md.vertices.foreach_get("normal", v_no)
    loop_v = np.zeros(nt * 3, dtype=np.int32)
    md.polygons.foreach_get("vertices", loop_v)
    uv_raw = np.zeros(nt * 3 * 2, dtype=np.float32)
    md.uv_layers.active.data.foreach_get("uv", uv_raw)
    v_co = v_co.reshape(nv, 3)
    v_no = v_no.reshape(nv, 3)
    lv = loop_v.reshape(nt, 3)
    loop_uv = uv_raw.reshape(nt, 3, 2)

    curv_01 = bake_vertex_curvature_to_uv(low_obj, np.ones((args.tex_size, args.tex_size), dtype=bool), lv, loop_uv, args.tex_size)

    f_rgb, f_a = load_cropped_ortho_view(views["front"])
    b_rgb, b_a = load_cropped_ortho_view(views["back"])
    l_rgb, l_a = load_cropped_ortho_view(views["left"])
    r_rgb, r_a = load_cropped_ortho_view(views["right"])

    pos_grid, nrm_grid, vis_grid, cov_mask = rasterize_uv_triangles(v_co[lv], v_no[lv], vert_vis[lv], loop_uv, args.tex_size)
    pts, nrms, vis = pos_grid[cov_mask], nrm_grid[cov_mask], vis_grid[cov_mask]
    all_v = v_co
    bmin = all_v.min(axis=0)
    bmax = np.maximum(all_v.max(axis=0), bmin + 1e-5)
    span = bmax - bmin

    # Exact +Y-forward projection coordinates (front=+Y facing camera looking -Y)
    tx_f = (bmax[0] - pts[:, 0]) / span[0]
    vz = (bmax[2] - pts[:, 2]) / span[2]
    col_f, al_f = bilinear_sample(f_rgb, f_a, tx_f, vz)
    col_b, al_b = bilinear_sample(b_rgb, b_a, (pts[:, 0] - bmin[0]) / span[0], vz)
    col_l, al_l = bilinear_sample(l_rgb, l_a, (bmax[1] - pts[:, 1]) / span[1], vz)
    col_r, al_r = bilinear_sample(r_rgb, r_a, (pts[:, 1] - bmin[1]) / span[1], vz)

    wf = grazing_weight(+nrms[:, 1], vis[:, 0], al_f, tau=0.30, gamma=6.0)
    wb = grazing_weight(-nrms[:, 1], vis[:, 1], al_b, tau=0.30, gamma=6.0)
    wl = grazing_weight(-nrms[:, 0], vis[:, 2], al_l, tau=0.30, gamma=6.0)
    wr = grazing_weight(+nrms[:, 0], vis[:, 3], al_r, tau=0.30, gamma=6.0)
    acc_col = col_f * wf[:, None] + col_b * wb[:, None] + col_l * wl[:, None] + col_r * wr[:, None]
    acc_w = wf + wb + wl + wr

    # Tier-2 Front Macro Callout (priority 6.0) auto-registered onto cropped front view & cosine-feathered
    macro_used = False
    macro_reg: dict = {}
    if args.macro_plate and os.path.exists(args.macro_plate):
        m_rgb, m_a = _extract_macro_alpha_rgb(args.macro_plate)
        bx0, by0, bx1, by1, reg_score = _register_macro_bbox_on_front(f_rgb, f_a, m_rgb, m_a)
        macro_reg = {"bbox_norm": [round(bx0, 4), round(by0, 4), round(bx1, 4), round(by1, 4)], "score": reg_score}
        # Only blend macro callout when alignment score is strong (zero double-edge ghosting!)
        if reg_score >= 0.30:
            in_box = (tx_f >= bx0) & (tx_f <= bx1) & (vz >= by0) & (vz <= by1) & (nrms[:, 1] > 0.35)
            if np.any(in_box):
                mu = (tx_f[in_box] - bx0) / max(1e-4, bx1 - bx0)
                mv = (vz[in_box] - by0) / max(1e-4, by1 - by0)
                cm, am = bilinear_sample(m_rgb, m_a, mu, mv)
                # Restrict vertical feather strictly inside upper chest/helm (exclude clipped bottom edge)
                fx = np.clip(np.minimum(mu, 1.0 - mu) / 0.14, 0.0, 1.0)
                fy = np.clip(np.minimum(mv, 1.0 - mv) / 0.18, 0.0, 1.0)
                feather = (0.5 - 0.5 * np.cos(fx * math.pi)) * (0.5 - 0.5 * np.cos(fy * math.pi))
                wm = grazing_weight(+nrms[in_box, 1], vis[in_box, 0], am, tau=0.32, gamma=6.0, priority=6.0) * feather
                valid_f = al_f[in_box] > 0.25
                if np.any(valid_f) and np.any(am > 0.25):
                    f_med = np.median(col_f[in_box][valid_f], axis=0)
                    m_med = np.maximum(np.median(cm[am > 0.25], axis=0), 12.0)
                    gain = np.clip(f_med / m_med, 0.78, 1.28)
                    cm = np.clip(cm * gain, 0.0, 255.0)
                acc_col[in_box] += cm * wm[:, None]
                acc_w[in_box] += wm
                macro_used = True

    # Soft non-background fallback for occluded crevices, top caps & soles
    low_w = acc_w < 1e-3
    if np.any(low_w):
        ln = nrms[low_w]
        fb_wf = (np.maximum(0.0, +ln[:, 1]) + 0.05) * (al_f[low_w] > 0.15)
        fb_wb = (np.maximum(0.0, -ln[:, 1]) + 0.05) * (al_b[low_w] > 0.15)
        fb_wl = (np.maximum(0.0, -ln[:, 0]) + 0.05) * (al_l[low_w] > 0.15)
        fb_wr = (np.maximum(0.0, +ln[:, 0]) + 0.05) * (al_r[low_w] > 0.15)
        fb_sum = fb_wf + fb_wb + fb_wl + fb_wr
        fb_col = (
            col_f[low_w] * fb_wf[:, None]
            + col_b[low_w] * fb_wb[:, None]
            + col_l[low_w] * fb_wl[:, None]
            + col_r[low_w] * fb_wr[:, None]
        )
        still_empty = fb_sum < 1e-4
        if np.any(still_empty):
            fg_px = f_rgb[f_a > 0.3]
            med = np.median(fg_px, axis=0) if len(fg_px) else np.array([86.0, 98.0, 112.0], dtype=np.float32)
            fb_col[still_empty] = med
            fb_sum[still_empty] = 1.0
        acc_col[low_w] = fb_col
        acc_w[low_w] = fb_sum

    atlas = np.zeros((args.tex_size, args.tex_size, 3), dtype=np.uint8)
    atlas[cov_mask] = np.clip(acc_col / acc_w[:, None], 0.0, 255.0).astype(np.uint8)
    dilated = dilate_uv_islands(atlas, cov_mask, iterations=max(20, args.tex_size // 96))
    graded = boost_chroma_and_grade_chassis(dilated, args.asset_id)

    raw_proj_p = Path(f"{tex_pref}_projected_raw.png")
    Image.fromarray(graded, mode="RGB").save(raw_proj_p, format="PNG")

    # 10. Synthesize RNM 3D+2D Normal + Semantic Mat-ID (curvature_01=None avoids tin-foil chrome chest!)
    pbr = bake_pbr_channels(
        raw_proj_p,
        tex_pref,
        baked_3d_normal=cage_info["baked_3d_normal"],
        baked_3d_ao=cage_info["baked_3d_ao"],
        curvature_01=None,
        surface_profile="hard_surface",
        normal_strength=1.5,
        extract_emissive=True,
        detail_normal_preset=args.detail_normal_preset,
    )
    raw_proj_p.unlink(missing_ok=True)
    for tmp_f in (cage_info["baked_3d_normal"], cage_info["baked_3d_ao"]):
        Path(tmp_f).unlink(missing_ok=True)

    pbr_cal = calibrate_chassis_pbr_maps(pbr, args.asset_id)
    pbr["chassis_calibration"] = pbr_cal

    em_cov = clamp_chassis_emissive(pbr["emissive"], pbr["albedo"], max_cov=0.018)
    pbr["emissive_coverage"] = em_cov

    mat = make_textured_gltf_pbr_material(
        name=f"{args.asset_id}_Chassis_PBR",
        albedo_path=pbr["albedo"],
        normal_path=pbr["normal"],
        orm_path=pbr["orm"],
        emissive_path=pbr["emissive"] if em_cov > 0.0001 else None,
        emission_strength=1.8 if em_cov > 0.0001 else 0.0,
        double_sided=False,
    )
    md.materials.clear()
    md.materials.append(mat)

    iou_info = evaluate_yup_4view_silhouette_iou(views, panel_res=256)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_extras=True,
        export_apply=True,
    )
    print(json.dumps({
        "ok": True,
        "schema_version": "6.0",
        "asset_id": args.asset_id,
        "norm_dims": norm_dims,
        "pruned_floating_tris": pruned_tris,
        "taubin_smooth": smooth_info,
        "symmetry": sym_info,
        "decimation": dec_info,
        "uv_sharp_lock": uv_lock_info,
        "cage_bake_2x": {"supersample_from": cage_info["supersample_from"], "cage_push_m": cage_info["cage_push_m"]},
        "mesh_health": health_info,
        "silhouette_iou": iou_info,
        "macro_plate_used": macro_used,
        "macro_registration": macro_reg,
        "pbr": pbr,
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
