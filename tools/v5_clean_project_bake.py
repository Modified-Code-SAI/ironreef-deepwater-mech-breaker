#!/usr/bin/env python3
"""Ironreef v5.1 — Clean Watertight Remesh, +Y-Forward BVHTree UV Projector & Concept-True PBR Baker.

Replaces the legacy pre-rotation projection + silver-foil clamping + double-decimation flow:
1. Applies target yaw_deg BEFORE projection so meshes already face Blender +Y (glTF -Z).
2. Prunes negative-volume internal bubbles & loose floating debris islands via bmesh BFS.
3. Runs watertight Voxel Remesh to seal armpit/chest cavities & eliminate non-manifold slivers.
4. Runs SINGLE-PASS DECIMATE COLLAPSE to target_faces + clean EDGE_SPLIT smooth shading.
5. Projects 4 unswapped orthographic views (front/back/left/right) with exact +Y-forward UV mapping
   and BVHTree raycast occlusion using dot(N,V)^5 weighting (tau=0.28, gamma=5.0).
6. Bakes saturated concept-true Albedo ([24..238], NO silver-foil clamp!), calibrated ORM
   (organic=0.0 metallic; hard_surface painted armor=0.08, bare gunmetal trim=0.68),
   crisp tangent-space micro-normals (strength=3.2), and vivid Emissive maps (Strength=2.8).
7. Sets material.use_backface_culling=True so glTF exports doubleSided=false.
"""

from __future__ import annotations

import argparse
from collections import deque
import json
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))
from compat_pil import Image  # noqa: E402


def parse_cli_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--views-json", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--target-faces", type=int, default=16000)
    ap.add_argument("--tex-size", type=int, default=2048)
    ap.add_argument("--profile", choices=["hard_surface", "organic"], default="hard_surface")
    ap.add_argument("--yaw-deg", type=float, default=0.0)
    ap.add_argument("--asset-id", default="")
    return ap.parse_args(argv)


def prune_connected_islands(obj: bpy.types.Object, min_ratio: float = 0.03) -> dict:
    """Deletes negative-volume internal bubbles and tiny detached floating debris islands."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    visited: set[int] = set()
    comps: list[tuple[list[bmesh.types.BMFace], float]] = []

    for f in bm.faces:
        if f.index in visited:
            continue
        q = deque([f])
        visited.add(f.index)
        comp_faces: list[bmesh.types.BMFace] = []
        sv = 0.0
        while q:
            cur = q.popleft()
            comp_faces.append(cur)
            verts = cur.verts
            if len(verts) >= 3:
                v0 = verts[0].co
                for k in range(1, len(verts) - 1):
                    sv += v0.dot(verts[k].co.cross(verts[k + 1].co)) / 6.0
            for e in cur.edges:
                for lf in e.link_faces:
                    if lf.index not in visited:
                        visited.add(lf.index)
                        q.append(lf)
        comps.append((comp_faces, sv))

    if not comps:
        bm.free()
        return {"before": 0, "kept": 0, "removed_faces": 0}

    largest = max(len(c[0]) for c in comps)
    min_faces = max(16, int(largest * min_ratio))
    to_delete: list[bmesh.types.BMFace] = []
    kept = 0
    for c_faces, sv in comps:
        if len(c_faces) == largest:
            kept += 1
            continue
        # Delete internal negative-volume bubbles and tiny floating debris shards
        if sv <= 0.0 or len(c_faces) < min_faces:
            to_delete.extend(c_faces)
        else:
            kept += 1

    if to_delete:
        bmesh.ops.delete(bm, geom=to_delete, context="FACES")
        loose_verts = [v for v in bm.verts if not v.link_faces]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    return {"before": len(comps), "kept": kept, "removed_faces": len(to_delete)}


def clean_remesh_and_unwrap(obj: bpy.types.Object, *, target_faces: int, profile: str, yaw_deg: float, asset_id: str) -> dict:
    # 1. Apply transforms and align forward to Blender +Y (glTF -Z) BEFORE UV projection
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if abs(yaw_deg) > 1e-4:
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # 2. Pre-remesh island pruning (removes siren_angler orb, goliath shards, negative bubbles)
    min_ratio = 0.025 if asset_id == "prop_coral_outcrop" else 0.03
    prune1 = prune_connected_islands(obj, min_ratio=min_ratio)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    # Seal hollow thin-walled shell interiors & eye sockets with solid inner cores before Voxel Remesh
    CORE_SEAL_ASSETS = {
        "prop_dive_bell",
        "prop_magnetic_sea_mine",
        "boss_kraken_core",
        "boss_charybdis_leviathan",
        "prop_hydrothermal_vent",
    }
    if asset_id in CORE_SEAL_ASSETS and obj.bound_box:
        from mathutils import Matrix
        corners = [Vector(c) for c in obj.bound_box]
        lo = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
        hi = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
        dx, dy, dz = max(hi.x - lo.x, 1e-4), max(hi.y - lo.y, 1e-4), max(hi.z - lo.z, 1e-4)
        cx, cy = (lo.x + hi.x) * 0.5, (lo.y + hi.y) * 0.5
        if asset_id == "prop_dive_bell":
            bmesh.ops.create_cone(
                bm, cap_ends=True, cap_tris=False, segments=32,
                radius1=0.34 * min(dx, dy), radius2=0.34 * min(dx, dy),
                depth=0.54 * dz,
                matrix=Matrix.Translation((cx, cy, lo.z + 0.46 * dz)),
            )
        elif asset_id == "prop_magnetic_sea_mine":
            bmesh.ops.create_uvsphere(
                bm, u_segments=24, v_segments=16,
                radius=0.34 * min(dx, dy, dz),
                matrix=Matrix.Translation((cx, cy, lo.z + 0.52 * dz)),
            )
        elif asset_id == "boss_kraken_core":
            bmesh.ops.create_uvsphere(
                bm, u_segments=28, v_segments=18,
                radius=1.0,
                matrix=Matrix.Translation((cx, cy, lo.z + 0.55 * dz)) @ Matrix.Diagonal((0.36 * dx, 0.30 * dy, 0.23 * dz, 1.0)),
            )
        elif asset_id == "boss_charybdis_leviathan":
            bmesh.ops.create_uvsphere(
                bm, u_segments=24, v_segments=16,
                radius=1.0,
                matrix=Matrix.Translation((cx, lo.y + 0.845 * dy, lo.z + 0.56 * dz)) @ Matrix.Diagonal((0.13 * dx, 0.095 * dy, 0.24 * dz, 1.0)),
            )
        elif asset_id == "prop_hydrothermal_vent":
            bmesh.ops.create_cone(
                bm, cap_ends=True, cap_tris=False, segments=24,
                radius1=0.32 * min(dx, dy), radius2=0.13 * min(dx, dy),
                depth=0.46 * dz,
                matrix=Matrix.Translation((cx, cy, lo.z + 0.26 * dz)),
            )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    # 3. Watertight Voxel Remesh across ALL 27 assets (seals micro-pinholes & multi-view creases),
    #    followed by a gentle Smooth pass to melt raw TRELLIS surface blisters & voxel stair-steps.
    max_dim = max(obj.dimensions.x, obj.dimensions.y, obj.dimensions.z, 1e-3)
    fine_prop = asset_id in {
        "prop_coral_outcrop", "prop_magnetic_sea_mine", "prop_unstable_reactor_core",
        "prop_dive_bell", "prop_salvage_beacon", "prop_harpoon_torpedo", "prop_acoustic_decoy",
        "prop_lift_bag_rig", "prop_salvage_canister", "prop_sunken_wreck",
    }
    is_char = asset_id.startswith(("mech_", "enemy_", "boss_"))
    voxel_div = 195.0 if (is_char or fine_prop) else 175.0
    rem = obj.modifiers.new("V5WatertightRemesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = max_dim / voxel_div
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)

    sm = obj.modifiers.new("V5SurfaceSmooth", "SMOOTH")
    sm.factor = 0.35
    sm.iterations = 2 if profile == "hard_surface" else 3
    bpy.ops.object.modifier_apply(modifier=sm.name)

    # 3b. Triangulate BEFORE single-pass decimation so target_faces matches exact triangle count
    #     (instead of decimation targeting quads which doubled triangle count after triangulating).
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    # 4. Single-pass DECIMATE COLLAPSE directly to exact target_faces triangles
    cur_tris = len(obj.data.polygons)
    if cur_tris > target_faces:
        dec = obj.modifiers.new("V5SingleDecimate", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.use_collapse_triangulate = True
        dec.ratio = max(0.02, min(1.0, float(target_faces) / max(1, cur_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # 5. Post-decimate weld, degenerate cleanup, tiny-shard prune, triangulate & consistent outward normals
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    prune2 = prune_connected_islands(obj, min_ratio=0.004)

    # Ensure strictly positive signed volume (outward normals)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    sv = 0.0
    for f in bm.faces:
        if len(f.verts) >= 3:
            v0 = f.verts[0].co
            for k in range(1, len(f.verts) - 1):
                sv += v0.dot(f.verts[k].co.cross(f.verts[k + 1].co)) / 6.0
    if sv < 0.0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    # 6. Crisp smooth shading; apply EDGE_SPLIT (64 deg) ONLY on hard_surface meshes
    #    (pure smooth normals on organic creatures eliminate faceted black shoulder/limb creases).
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()
    if profile == "hard_surface":
        es = obj.modifiers.new("V5EdgeSplit", "EDGE_SPLIT")
        es.use_edge_angle = True
        es.use_edge_sharp = False
        es.split_angle = math.radians(64.0)
        bpy.ops.object.modifier_apply(modifier=es.name)

    # 7. Smart UV Project (res/128 margin = 0.008 -> 16px @ 2K)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(62.0),
        island_margin=0.008,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    bpy.ops.object.mode_set(mode="OBJECT")
    return {
        "prune1": prune1,
        "prune2": prune2,
        "final_verts": len(obj.data.vertices),
        "final_faces": len(obj.data.polygons),
        "signed_vol": round(abs(sv), 6),
    }


def load_cropped_ortho(img_path: str) -> tuple[np.ndarray, np.ndarray]:
    rgba = np.asarray(Image.open(img_path).convert("RGBA"), dtype=np.float32)
    a01 = rgba[..., 3] / 255.0
    fg_y, fg_x = np.where(a01 > 0.08)
    crop = rgba[int(fg_y.min()) : int(fg_y.max()) + 1, int(fg_x.min()) : int(fg_x.max()) + 1, :] if len(fg_x) >= 16 else rgba
    return crop[..., :3], crop[..., 3] / 255.0


def bilinear_sample(rgb: np.ndarray, alpha: np.ndarray, tx: np.ndarray, ty: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    h, w = alpha.shape
    fx, fy = np.clip(tx, 0.0, 1.0) * (w - 1), np.clip(ty, 0.0, 1.0) * (h - 1)
    x0, y0 = np.floor(fx).astype(np.int32), np.floor(fy).astype(np.int32)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    wx, wy = (fx - x0)[..., None], (fy - y0)[..., None]
    col = (rgb[y0, x0] * (1.0 - wx) + rgb[y0, x1] * wx) * (1.0 - wy) + (rgb[y1, x0] * (1.0 - wx) + rgb[y1, x1] * wx) * wy
    wxf, wyf = wx[..., 0], wy[..., 0]
    al = (alpha[y0, x0] * (1.0 - wxf) + alpha[y0, x1] * wxf) * (1.0 - wyf) + (alpha[y1, x0] * (1.0 - wxf) + alpha[y1, x1] * wxf) * wyf
    return col, al


def grazing_weight(ndotv: np.ndarray, vis_c: np.ndarray, alpha_c: np.ndarray, tau: float = 0.28, gamma: float = 5.0) -> np.ndarray:
    clipped = np.where(ndotv > tau, (ndotv - tau) / max(1e-4, 1.0 - tau), 0.0)
    return (clipped ** gamma) * np.maximum(0.06, vis_c) * (alpha_c > 0.12)


def rasterize_uv_triangles(loop_pos: np.ndarray, loop_nrm: np.ndarray, loop_vis: np.ndarray, loop_uv: np.ndarray, tex_size: int):
    pos_grid = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    nrm_grid = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    vis_grid = np.ones((tex_size, tex_size, 4), dtype=np.float32)
    cov_mask = np.zeros((tex_size, tex_size), dtype=bool)
    px = loop_uv[..., 0] * (tex_size - 1)
    py = (1.0 - loop_uv[..., 1]) * (tex_size - 1)

    for i in range(loop_uv.shape[0]):
        x0, x1, x2 = float(px[i, 0]), float(px[i, 1]), float(px[i, 2])
        y0, y1, y2 = float(py[i, 0]), float(py[i, 1]), float(py[i, 2])
        min_x, max_x = max(0, int(np.floor(min(x0, x1, x2)))), min(tex_size - 1, int(np.ceil(max(x0, x1, x2))))
        min_y, max_y = max(0, int(np.floor(min(y0, y1, y2)))), min(tex_size - 1, int(np.ceil(max(y0, y1, y2))))
        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if max_x < min_x or max_y < min_y or abs(denom) < 1e-8:
            continue
        gx, gy = np.meshgrid(np.arange(min_x, max_x + 1, dtype=np.float32), np.arange(min_y, max_y + 1, dtype=np.float32))
        w0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) / denom
        w1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) / denom
        w2 = 1.0 - w0 - w1
        ins = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not np.any(ins):
            continue
        b0, b1, b2 = w0[ins][:, None], w1[ins][:, None], w2[ins][:, None]
        pos_grid[min_y : max_y + 1, min_x : max_x + 1][ins] = b0 * loop_pos[i, 0] + b1 * loop_pos[i, 1] + b2 * loop_pos[i, 2]
        ni = b0 * loop_nrm[i, 0] + b1 * loop_nrm[i, 1] + b2 * loop_nrm[i, 2]
        nrm_grid[min_y : max_y + 1, min_x : max_x + 1][ins] = ni / (np.linalg.norm(ni, axis=-1, keepdims=True) + 1e-6)
        vis_grid[min_y : max_y + 1, min_x : max_x + 1][ins] = b0 * loop_vis[i, 0] + b1 * loop_vis[i, 1] + b2 * loop_vis[i, 2]
        cov_mask[min_y : max_y + 1, min_x : max_x + 1][ins] = True
    return pos_grid, nrm_grid, vis_grid, cov_mask


def dilate_uv_islands(rgb_u8: np.ndarray, cov_mask: np.ndarray, iterations: int = 20) -> np.ndarray:
    out, valid = rgb_u8.copy(), cov_mask.copy()
    if not np.any(valid):
        return out
    for _ in range(iterations):
        if np.all(valid):
            break
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            sv = np.roll(np.roll(valid, dy, axis=0), dx, axis=1)
            sc = np.roll(np.roll(out, dy, axis=0), dx, axis=1)
            fill = (~valid) & sv
            if np.any(fill):
                out[fill] = sc[fill]
                valid = valid | fill
    if not np.all(valid):
        out[~valid] = np.median(out[cov_mask], axis=0).astype(np.uint8)
    return out


def boost_hsv_saturation(rgb_f32: np.ndarray, sat_mult: float = 1.14) -> np.ndarray:
    x = np.clip(rgb_f32 / 255.0, 0.0, 1.0)
    mx = np.max(x, axis=-1, keepdims=True)
    mn = np.min(x, axis=-1, keepdims=True)
    delta = mx - mn
    # Boost chroma distance from value peak while keeping luminance value faithful
    boosted = mx - (mx - x) * np.where(mx > 1e-4, np.minimum(sat_mult, mx / np.maximum(delta, 1e-4)), 1.0)
    return np.clip(boosted * 255.0, 0.0, 255.0)


NON_EMISSIVE_ASSETS = frozenset({
    "prop_coral_outcrop",
    "prop_sunken_wreck",
    "prop_basalt_arch",
    "prop_lift_bag_rig",
    "prop_destructible_coral_pillar",
    "prop_scatter_reef_boulder",
    "prop_scatter_coral_cluster",
    "prop_scatter_basalt_slab",
    "prop_scatter_sponge_rubble",
})

HERO_EMISSIVE_STRENGTH = {
    "boss_charybdis_leviathan": 1.90,
    "prop_unstable_reactor_core": 1.90,
    "prop_salvage_beacon": 1.90,
    "enemy_dredge_walker": 1.90,
}


def bake_concept_pbr_maps(rgb_u8: np.ndarray, out_prefix: Path, profile: str, asset_id: str = "") -> dict:
    w, h = rgb_u8.shape[1], rgb_u8.shape[0]
    raw_f = rgb_u8.astype(np.float32)
    sat_mult = 1.22 if asset_id == "mech_hadal_goliath" else 1.14
    sat_f = boost_hsv_saturation(raw_f, sat_mult)

    r01 = sat_f[..., 0] / 255.0
    g01 = sat_f[..., 1] / 255.0
    b01 = sat_f[..., 2] / 255.0
    mx01 = np.maximum(np.maximum(r01, g01), b01)
    mn01 = np.minimum(np.minimum(r01, g01), b01)
    s01 = (mx01 - mn01) / np.maximum(mx01, 1e-4)
    l01 = 0.2126 * r01 + 0.7152 * g01 + 0.0722 * b01

    # Concept-true per-asset palette grading BEFORE final PBR albedo clamp
    if asset_id == "mech_pelagic_breaker":
        cool_steel = (sat_f[..., 0] <= sat_f[..., 2] + 14.0) & (s01 < 0.32)
        sat_f[..., 0] = np.where(cool_steel, sat_f[..., 0] * 0.76, sat_f[..., 0])
        sat_f[..., 1] = np.where(cool_steel, sat_f[..., 1] * 0.89, sat_f[..., 1])
        sat_f[..., 2] = np.where(cool_steel, sat_f[..., 2] * 1.20, sat_f[..., 2])
    elif asset_id == "mech_hadal_goliath":
        non_white = s01 > 0.14
        sat_f[..., 0] = np.where(non_white, sat_f[..., 0] * 1.06, sat_f[..., 0])
        sat_f[..., 1] = np.where(non_white, sat_f[..., 1] * 0.96, sat_f[..., 1])
        sat_f[..., 2] = np.where(non_white, sat_f[..., 2] * 0.76, sat_f[..., 2])
    elif asset_id == "boss_charybdis_leviathan":
        glow_teal = (b01 > r01 * 1.15) & (g01 > 0.34) & (s01 > 0.24)
        body = ~glow_teal
        sat_f[..., 0] = np.where(body, sat_f[..., 0] * 0.56, 238.0)
        sat_f[..., 1] = np.where(body, sat_f[..., 1] * 0.64, 62.0)
        sat_f[..., 2] = np.where(body, sat_f[..., 2] * 0.76, 30.0)
    elif asset_id == "enemy_dredge_walker":
        warm_accent = (r01 > b01 * 1.22) & (s01 > 0.28)
        sat_f[..., 0] = np.where(warm_accent, sat_f[..., 0] * 1.26, sat_f[..., 0] * 0.78)
        sat_f[..., 1] = np.where(warm_accent, sat_f[..., 1] * 0.80, sat_f[..., 1] * 0.78)
        sat_f[..., 2] = np.where(warm_accent, sat_f[..., 2] * 0.44, sat_f[..., 2] * 0.78)
    elif asset_id == "prop_coral_outcrop":
        sat_f = sat_f * 0.88

    # Safe matte-friendly PBR albedo range [22..236]
    albedo_u8 = np.clip(sat_f, 22.0, 236.0).astype(np.uint8)

    alb_f = albedo_u8.astype(np.float32) / 255.0
    ar01, ag01, ab01 = alb_f[..., 0], alb_f[..., 1], alb_f[..., 2]
    lum = 0.2126 * ar01 + 0.7152 * ag01 + 0.0722 * ab01
    max_c = np.max(alb_f, axis=-1)
    min_c = np.min(alb_f, axis=-1)
    sat = (max_c - min_c) / np.maximum(max_c, 1e-4)

    # High-pass relief (w//28, contrast 2.2) -> crisp Sobel tangent normals (strength=2.2 * 2 = 4.4)
    rad_w, rad_h = max(1, w // 28), max(1, h // 28)
    low = np.asarray(
        Image.fromarray(np.clip(lum * 255.0, 0, 255).astype(np.uint8))
        .resize((rad_w, rad_h), Image.Resampling.BILINEAR)
        .resize((w, h), Image.Resampling.BILINEAR),
        dtype=np.float32,
    ) / 255.0
    height01 = np.clip(0.5 + (lum - low) * 2.2, 0.0, 1.0)
    gy, gx = np.gradient(height01.astype(np.float32))
    strength = 2.2 * 2.0
    nx, ny = -gx * strength, -gy * strength
    nz = np.ones_like(nx)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nrm_u8 = np.clip(np.stack([(nx / nlen) * 0.5 + 0.5, (ny / nlen) * 0.5 + 0.5, (nz / nlen) * 0.5 + 0.5], axis=-1) * 255.0, 0, 255).astype(np.uint8)

    # True industrial matte-satin ORM (R=AO, G=Roughness, B=Metallic) — zero liquid chrome!
    ao = np.clip(0.68 + 0.32 * height01, 0.30, 1.0)
    if profile == "organic":
        metallic = np.zeros_like(lum)
        rough = np.clip(0.80 + (0.5 - height01) * 0.16, 0.70, 0.94)
    else:
        bare_metal = (sat < 0.10) & (lum > 0.54) & (lum < 0.76)
        metallic = np.where(bare_metal, 0.36, 0.10).astype(np.float32)
        rough = np.where(
            bare_metal,
            np.clip(0.58 + (0.5 - height01) * 0.14, 0.52, 0.70),
            np.clip(0.72 + (0.5 - height01) * 0.16, 0.64, 0.88),
        )
    orm_u8 = np.clip(np.stack([ao, rough, metallic], axis=-1) * 255.0, 0, 255).astype(np.uint8)

    # Precision emissive extractor (0% on non-emissive rocks/coral/wreck; hard <= 2.2% cap everywhere else!)
    if asset_id in NON_EMISSIVE_ASSETS:
        mask = np.zeros_like(lum, dtype=np.float32)
        em_cov = 0.0
    elif asset_id == "mech_hadal_goliath":
        mask = (((lum > 0.86) & (max_c > 0.92) & (sat < 0.30)) | ((ab01 > ar01 * 1.15) & (ab01 > 0.62))).astype(np.float32)
        em_cov = float(np.mean(mask > 0.5))
        if em_cov > 0.012:
            thr = float(np.percentile(lum, 99.0))
            mask = ((lum >= thr) & (max_c > 0.84) & ((sat < 0.32) | (ab01 > ar01 * 1.10))).astype(np.float32)
            em_cov = float(np.mean(mask > 0.5))
    elif asset_id == "boss_charybdis_leviathan":
        mask = ((ar01 > 0.72) & (ar01 > ab01 * 2.2) & (ag01 < 0.45)).astype(np.float32)
        em_cov = float(np.mean(mask > 0.5))
        if em_cov > 0.022:
            thr = float(np.percentile(ar01 - ab01, 98.2))
            mask = (((ar01 - ab01) >= thr) & (ar01 > 0.72) & (ag01 < 0.45)).astype(np.float32)
            em_cov = float(np.mean(mask > 0.5))
    else:
        mask = (((lum > 0.86) & (max_c > 0.90)) | ((max_c > 0.88) & (sat > 0.58) & (lum > 0.62))).astype(np.float32)
        em_cov = float(np.mean(mask > 0.5))
        if em_cov > 0.022:
            thr = float(np.percentile(lum, 98.4))
            mask = ((lum >= thr) & (max_c > 0.76)).astype(np.float32)
            em_cov = float(np.mean(mask > 0.5))

    if em_cov > 0.0 and np.any(mask > 0):
        m_im = Image.fromarray((mask * 255.0).astype(np.uint8), mode="L")
        soft = m_im.resize((max(1, w // 6), max(1, h // 6)), Image.Resampling.BILINEAR).resize((w, h), Image.Resampling.BILINEAR)
        mask = np.maximum(mask, (np.asarray(soft, dtype=np.float32) / 255.0) * 0.45)
    em_u8 = np.clip(albedo_u8.astype(np.float32) * mask[..., None], 0.0, 255.0).astype(np.uint8)

    out_prefix.parent.mkdir(parents=True, exist_ok=True)
    alb_p = Path(f"{out_prefix}_albedo.png")
    nrm_p = Path(f"{out_prefix}_normal.png")
    orm_p = Path(f"{out_prefix}_orm.png")
    em_p = Path(f"{out_prefix}_emissive.png")
    Image.fromarray(albedo_u8, mode="RGB").save(alb_p, format="PNG")
    Image.fromarray(nrm_u8, mode="RGB").save(nrm_p, format="PNG")
    Image.fromarray(orm_u8, mode="RGB").save(orm_p, format="PNG")
    Image.fromarray(em_u8, mode="RGB").save(em_p, format="PNG")
    return {
        "albedo": str(alb_p),
        "normal": str(nrm_p),
        "orm": str(orm_p),
        "emissive": str(em_p),
        "emissive_coverage": round(em_cov, 5),
        "albedo_mean_rgb": [round(float(x), 1) for x in albedo_u8.mean(axis=(0, 1))],
        "orm_mean_rgb": [round(float(x) / 255.0, 3) for x in orm_u8.mean(axis=(0, 1))],
        "normal_p95_rg": [round(float(np.percentile(nrm_u8[..., 0], 95)), 1), round(float(np.percentile(nrm_u8[..., 1], 95)), 1)],
        "emissive_max_rgb": [int(em_u8[..., c].max()) for c in range(3)],
    }


def make_single_sided_pbr_material(name: str, maps: dict, asset_id: str = "") -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = True  # Exports glTF doubleSided: false!
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    def load_img(path_str: str, colorspace: str) -> bpy.types.Image:
        img = bpy.data.images.load(os.path.abspath(path_str), check_existing=True)
        img.colorspace_settings.name = colorspace
        return img

    t_alb = nt.nodes.new("ShaderNodeTexImage")
    t_alb.image = load_img(maps["albedo"], "sRGB")
    nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])

    t_nrm = nt.nodes.new("ShaderNodeTexImage")
    t_nrm.image = load_img(maps["normal"], "Non-Color")
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = 1.0
    nt.links.new(t_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    t_orm = nt.nodes.new("ShaderNodeTexImage")
    t_orm.image = load_img(maps["orm"], "Non-Color")
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    # glTF 2.0 Occlusion node group so ORM R channel packs properly into occlusionTexture
    grp_name = "glTF Material Output"
    if grp_name not in bpy.data.node_groups:
        ng = bpy.data.node_groups.new(grp_name, "ShaderNodeTree")
        ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    grp_node = nt.nodes.new("ShaderNodeGroup")
    grp_node.node_tree = bpy.data.node_groups[grp_name]
    nt.links.new(sep.outputs["Red"], grp_node.inputs["Occlusion"])

    if "Emission Color" in bsdf.inputs:
        if asset_id not in NON_EMISSIVE_ASSETS and maps.get("emissive_coverage", 0.0) > 0.0:
            t_em = nt.nodes.new("ShaderNodeTexImage")
            t_em.image = load_img(maps["emissive"], "sRGB")
            nt.links.new(t_em.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = HERO_EMISSIVE_STRENGTH.get(asset_id, 1.55)
        else:
            bsdf.inputs["Emission Strength"].default_value = 0.0
    return mat


def main() -> int:
    args = parse_cli_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.cycles.use_denoising = False

    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.input))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh objects in {args.input}")
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active

    topo = clean_remesh_and_unwrap(
        obj,
        target_faces=args.target_faces,
        profile=args.profile,
        yaw_deg=args.yaw_deg,
        asset_id=args.asset_id or Path(args.output).stem,
    )

    # Exact +Y-forward raycast occlusion along [front, back, left, right]
    md = obj.data
    bvh = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
    eps = max(5e-4, max(obj.dimensions) * 0.0025)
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
    lv = loop_v.reshape(nt, 3)

    loop_pos = v_co.reshape(nv, 3)[lv]
    loop_nrm = v_no.reshape(nv, 3)[lv]
    loop_vis = vert_vis[lv]
    loop_uv = uv_raw.reshape(nt, 3, 2)

    views = json.loads(args.views_json)
    f_rgb, f_a = load_cropped_ortho(views["front"])
    b_rgb, b_a = load_cropped_ortho(views["back"])
    l_rgb, l_a = load_cropped_ortho(views["left"])
    r_rgb, r_a = load_cropped_ortho(views["right"])

    pos_grid, nrm_grid, vis_grid, cov_mask = rasterize_uv_triangles(loop_pos, loop_nrm, loop_vis, loop_uv, args.tex_size)
    pts, nrms, vis = pos_grid[cov_mask], nrm_grid[cov_mask], vis_grid[cov_mask]
    all_v = loop_pos.reshape(-1, 3)
    bmin = all_v.min(axis=0)
    bmax = np.maximum(all_v.max(axis=0), bmin + 1e-5)
    span = bmax - bmin

    # Exact +Y-forward projection coordinates (front faces +Y, camera looks toward -Y):
    # - front (+Y): left of image is +X (bmax[0]), right is -X (bmin[0])
    # - back  (-Y): left of image is -X (bmin[0]), right is +X (bmax[0])
    # - left  (-X, facing image-left):  left of image is +Y (bmax[1]), right is -Y (bmin[1])
    # - right (+X, facing image-right): left of image is -Y (bmin[1]), right is +Y (bmax[1])
    vz = (bmax[2] - pts[:, 2]) / span[2]
    col_f, al_f = bilinear_sample(f_rgb, f_a, (bmax[0] - pts[:, 0]) / span[0], vz)
    col_b, al_b = bilinear_sample(b_rgb, b_a, (pts[:, 0] - bmin[0]) / span[0], vz)
    col_l, al_l = bilinear_sample(l_rgb, l_a, (bmax[1] - pts[:, 1]) / span[1], vz)
    col_r, al_r = bilinear_sample(r_rgb, r_a, (pts[:, 1] - bmin[1]) / span[1], vz)

    wf = grazing_weight(+nrms[:, 1], vis[:, 0], al_f)
    wb = grazing_weight(-nrms[:, 1], vis[:, 1], al_b)
    wl = grazing_weight(-nrms[:, 0], vis[:, 2], al_l)
    wr = grazing_weight(+nrms[:, 0], vis[:, 3], al_r)
    acc_col = col_f * wf[:, None] + col_b * wb[:, None] + col_l * wl[:, None] + col_r * wr[:, None]
    acc_w = wf + wb + wl + wr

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
            # Median foreground color from front view
            fg_px = f_rgb[f_a > 0.3]
            med = np.median(fg_px, axis=0) if len(fg_px) else np.array([96.0, 108.0, 120.0], dtype=np.float32)
            fb_col[still_empty] = med
            fb_sum[still_empty] = 1.0
        acc_col[low_w] = fb_col
        acc_w[low_w] = fb_sum

    atlas = np.zeros((args.tex_size, args.tex_size, 3), dtype=np.uint8)
    atlas[cov_mask] = np.clip(acc_col / acc_w[:, None], 0.0, 255.0).astype(np.uint8)
    dilated = dilate_uv_islands(atlas, cov_mask, iterations=20)

    out_glb = Path(args.output).resolve()
    aid = args.asset_id or Path(args.output).stem
    maps = bake_concept_pbr_maps(dilated, out_glb.with_suffix(""), args.profile, asset_id=aid)
    mat = make_single_sided_pbr_material(f"{out_glb.stem}_PBR", maps, asset_id=aid)
    md.materials.clear()
    md.materials.append(mat)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_extras=True,
    )
    print(json.dumps({"ok": True, "asset_id": args.asset_id, "topo": topo, "maps": maps}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
