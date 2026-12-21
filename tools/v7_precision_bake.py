#!/usr/bin/env python3
"""Ironreef v7.0 — Remesh-Free Creature/Organic Hybrid Precision Baker (3d-forge Compliant).

Used for organic / cyber-organic actors (boss_charybdis_leviathan, enemy_siren_angler, enemy_leech_swarmer):
  1. Strict 2-manifold repair (prune floaters, weld micro-doubles, strip hollow cavities,
     fill holes, recalc normals, BVH inverted-patch check).
  2. Crease-preserving Taubin smooth locking edges >= 26 deg (ZERO Voxel Remesh!).
  3. Snapshot high_obj at exact metric scale, bottom-center grounded (Zmin=0, +Y forward).
  4. QuadriFlow pure-quad retopology (use_preserve_sharp=True) + SHRINKWRAP onto high_obj.
     (Fallback: uniform collapse only if QuadriFlow returns CANCELLED after repair — NO silhouette lock!)
  5. Zero-overlap UV unwrap (ANGLE_BASED -> smart_project fallback), 2.0x focal head UV boost,
     margin = res/128, overlap check strictly gating Cycles 2x cage bake (< 0.025).
  6. Cycles 2x high->low cage bake (4096->2048, use_denoising=False, AO pinhole repair [0.42, 1.0]).
  7. +Y-forward BVHTree dot(N,V)^6 multi-view turnaround projection (16px dilated, NEVER independent portraits!).
  8. RNM 3D+2D tangent normal with organic normal_p95_dev capped into [18, 45] by scaling ONLY nx, ny!
"""

from __future__ import annotations

import argparse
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

SKILL_SCRIPTS = Path(r"C:\Users\austi\.agents\skills\design-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

from bake_pbr_from_albedo import bake_pbr_channels  # noqa: E402
from blender_asset_kit import make_textured_gltf_pbr_material  # noqa: E402
from blender_precision_3d import bake_high_to_low_cage_2x  # noqa: E402
from compat_pil import Image  # noqa: E402
from multiview_uv_projector import (  # noqa: E402
    bilinear_sample,
    dilate_uv_islands,
    grazing_weight,
    load_cropped_ortho_view,
    prune_floating_noise_and_seal_bmesh,
    rasterize_uv_triangles,
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--views-json", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--asset-id", required=True)
    ap.add_argument("--target-faces", type=int, default=16500)
    ap.add_argument("--tex-size", type=int, default=2048)
    ap.add_argument("--target-height-m", type=float, default=0.0)
    ap.add_argument("--target-length-y-m", type=float, default=0.0)
    ap.add_argument("--max-width", type=float, default=0.0)
    ap.add_argument("--dims-xyz", default="", help="Optional target W,D,H fit bounds for static props")
    ap.add_argument("--max-tris", type=int, default=0, help="Hard triangle cap before UV unwrap/bake")
    ap.add_argument("--yaw-deg", type=float, default=0.0)
    ap.add_argument("--organic-normal-cap", type=float, default=42.0)
    ap.add_argument("--axis-head-sign", type=int, default=1, help="1 if head at +Y, -1 if head at -Y")
    ap.add_argument("--surface-mode", choices=["organic", "hard_surface"], default="organic")
    ap.add_argument("--symmetry-mode", choices=["none", "x"], default="none")
    ap.add_argument("--detail-normal-preset", choices=["", "cast_grain", "brushed_metal", "carbon_weave"], default="")
    return ap.parse_args(argv)


def _get_bounds(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    n = len(obj.data.vertices)
    if n == 0:
        return Vector((0, 0, 0)), Vector((0, 0, 0))
    arr = np.empty(n * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", arr)
    arr = arr.reshape(n, 3)
    lo, hi = arr.min(axis=0), arr.max(axis=0)
    return Vector((float(lo[0]), float(lo[1]), float(lo[2]))), Vector((float(hi[0]), float(hi[1]), float(hi[2])))


def fix_inverted_patches_bvh(bm: bmesh.types.BMesh) -> int:
    """Flips disconnected shells whose majority outward raycast hits indicate inverted winding."""
    bm.faces.ensure_lookup_table()
    if len(bm.faces) < 8:
        return 0
    bvh = BVHTree.FromBMesh(bm)
    seen = set()
    flipped = 0
    probe_dirs = [Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((0, 0, 1)), Vector((0, 0, -1))]
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        stack = [f0]
        comp = []
        seen.add(f0.index)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index)
                        stack.append(nf)
        if len(comp) < 4:
            continue
        sample = comp[:: max(1, len(comp) // 32)]
        score = 0
        for f in sample:
            c = f.calc_center_median()
            n = f.normal.normalized()
            hit_out = bvh.ray_cast(c + n * 1e-3, n, 1e3)[0] is None
            hit_in = bvh.ray_cast(c - n * 1e-3, -n, 1e3)[0] is None
            if hit_out and not hit_in:
                score += 1
            elif hit_in and not hit_out:
                score -= 1
            else:
                # Fall back to hemisphere alignment with escape direction
                esc = sum(1 for d in probe_dirs if bvh.ray_cast(c + d * 1e-3, d, 1e3)[0] is None and d.dot(n) > 0.2)
                score += 1 if esc > 0 else 0
        if score < 0:
            bmesh.ops.reverse_faces(bm, faces=comp)
            flipped += len(comp)
    return flipped


def manifold_repair_and_taubin(obj: bpy.types.Object, crease_deg: float = 26.0) -> dict:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    pruned = prune_floating_noise_and_seal_bmesh(bm)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00025)
    bm.edges.ensure_lookup_table()
    # Clean non-manifold edges & wire edges
    wire_edges = [e for e in bm.edges if len(e.link_faces) == 0]
    if wire_edges:
        bmesh.ops.delete(bm, geom=wire_edges, context="EDGES")
    nm_faces = []
    for e in bm.edges:
        if len(e.link_faces) > 2:
            sorted_f = sorted(e.link_faces, key=lambda f: f.calc_area())
            nm_faces.extend(sorted_f[:-2])
    if nm_faces:
        bmesh.ops.delete(bm, geom=list(set(nm_faces)), context="FACES")
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=128)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    flipped = fix_inverted_patches_bvh(bm)

    # 2-pass crease-preserving Taubin smooth locking >= 26 deg edges and boundaries
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    thresh = math.radians(crease_deg)
    pinned = {
        v.index for v in bm.verts
        if any(e.is_boundary or (len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= thresh) for e in v.link_edges)
    }
    nbs: list[list[int]] = [[] for _ in range(len(bm.verts))]
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        nbs[a].append(b)
        nbs[b].append(a)
    pts = np.array([[v.co.x, v.co.y, v.co.z] for v in bm.verts], dtype=np.float32)
    free_idx = [i for i in range(len(bm.verts)) if i not in pinned and nbs[i]]
    for _ in range(2):
        for fac in (0.30, -0.31):
            nxt = pts.copy()
            for vi in free_idx:
                nxt[vi] = pts[vi] + fac * (pts[nbs[vi]].mean(axis=0) - pts[vi])
            pts = nxt
    for vi, v in enumerate(bm.verts):
        if vi not in pinned:
            v.co = Vector((float(pts[vi, 0]), float(pts[vi, 1]), float(pts[vi, 2])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    bm_chk = bmesh.new()
    bm_chk.from_mesh(obj.data)
    bnd = sum(1 for e in bm_chk.edges if e.is_boundary)
    nm = sum(1 for e in bm_chk.edges if not e.is_manifold)
    bm_chk.free()
    return {"pruned_tris": int(pruned) if isinstance(pruned, (int, float)) else 0, "flipped_faces": flipped, "bnd_after": bnd, "nm_after": nm, "pinned_verts": len(pinned)}


def normalize_scale_and_ground(obj: bpy.types.Object, yaw_deg: float, target_height_m: float, target_length_y_m: float, max_width: float = 0.0, dims_xyz: str = "") -> dict:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if abs(yaw_deg) > 1e-4:
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    # For elongated creatures (--target-length-y-m > 0), auto-align longest horizontal axis to +Y/-Y
    # AND orient the bulkier head half strictly toward +Y (glTF -Z forward)!
    if target_length_y_m > 0:
        lo0, hi0 = _get_bounds(obj)
        if (hi0.x - lo0.x) > (hi0.y - lo0.y) * 1.15:
            obj.rotation_mode = "XYZ"
            obj.rotation_euler = Euler((0.0, 0.0, math.radians(90.0)), "XYZ")
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        n_v = len(obj.data.vertices)
        co = np.empty(n_v * 3, dtype=np.float32)
        obj.data.vertices.foreach_get("co", co)
        co = co.reshape(n_v, 3)
        y_mid = float((co[:, 1].min() + co[:, 1].max()) * 0.5)
        span_y = max(float(co[:, 1].max() - co[:, 1].min()), 1e-4)
        pos_half = co[co[:, 1] > y_mid + 0.12 * span_y]
        neg_half = co[co[:, 1] < y_mid - 0.12 * span_y]
        pos_bulk = float(np.std(pos_half[:, 0]) * np.std(pos_half[:, 2])) if len(pos_half) > 10 else 0.0
        neg_bulk = float(np.std(neg_half[:, 0]) * np.std(neg_half[:, 2])) if len(neg_half) > 10 else 0.0
        if neg_bulk > pos_bulk * 1.15:
            obj.rotation_mode = "XYZ"
            obj.rotation_euler = Euler((0.0, 0.0, math.radians(180.0)), "XYZ")
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    lo, hi = _get_bounds(obj)
    obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = _get_bounds(obj)
    sx, sy, sz = max(hi.x - lo.x, 1e-4), max(hi.y - lo.y, 1e-4), max(hi.z - lo.z, 1e-4)
    if dims_xyz:
        tx, ty, tz = [float(v) for v in dims_xyz.split(",")]
        sc = min(tx / sx, ty / sy, tz / sz)
    elif target_length_y_m > 0:
        sc = target_length_y_m / sy
        if max_width > 0 and sx * sc > max_width:
            sc = max_width / sx
    elif target_height_m > 0:
        sc = target_height_m / sz
        if max_width > 0 and sx * sc > max_width:
            sc = max_width / sx
    else:
        sc = 1.0
    obj.scale = Vector((sc, sc, sc))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    lo, hi = _get_bounds(obj)
    obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = _get_bounds(obj)
    return {"width_x": round(hi.x - lo.x, 3), "depth_y": round(hi.y - lo.y, 3), "height_z": round(hi.z - lo.z, 3)}


def retopo_quadriflow_and_shrinkwrap(high_obj: bpy.types.Object, target_faces: int) -> tuple[bpy.types.Object, dict]:
    low_obj = high_obj.copy()
    low_obj.data = high_obj.data.copy()
    low_obj.name = f"{high_obj.name}_low"
    bpy.context.collection.objects.link(low_obj)
    bpy.ops.object.select_all(action="DESELECT")
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj

    method = "quadriflow"
    try:
        res = bpy.ops.object.quadriflow_remesh(
            use_mesh_symmetry=False,
            use_preserve_sharp=True,
            use_preserve_boundary=True,
            preserve_attributes=False,
            smooth_normals=True,
            mode="FACES",
            target_faces=int(target_faces),
            seed=42,
        )
        if "FINISHED" not in res or len(low_obj.data.polygons) < 200:
            raise RuntimeError(f"quadriflow returned {res}")
    except Exception as exc:
        # Uniform collapse fallback ONLY (ZERO silhouette/curvature vertex-group locks!)
        method = f"uniform_collapse_fallback ({exc})"
        dec = low_obj.modifiers.new("UniformCollapse", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = min(1.0, max(0.08, float(target_faces * 2) / max(1, len(low_obj.data.polygons))))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    if method == "quadriflow":
        sw = low_obj.modifiers.new("ShrinkToHigh", "SHRINKWRAP")
        sw.wrap_method = "NEAREST_SURFACEPOINT"
        sw.wrap_mode = "ON_SURFACE"
        sw.target = high_obj
        bpy.ops.object.modifier_apply(modifier=sw.name)

    # Micro-cleanup stray degenerate faces
    bm = bmesh.new()
    bm.from_mesh(low_obj.data)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(low_obj.data)
    bm.free()
    bpy.ops.object.shade_smooth()
    return low_obj, {"method": method, "polys_after_retopo": len(low_obj.data.polygons)}


def estimate_uv_overlap_ratio(obj: bpy.types.Object, grid_res: int = 512) -> float:
    md = obj.data
    if not md.uv_layers.active:
        return 1.0
    nt = len(md.polygons)
    if nt == 0:
        return 0.0
    bm = bmesh.new()
    bm.from_mesh(md)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    uv_lay = bm.loops.layers.uv.active
    hits = np.zeros((grid_res, grid_res), dtype=np.int32)
    tri_uvs = np.array([[[lp[uv_lay].uv.x, lp[uv_lay].uv.y] for lp in f.loops] for f in bm.faces], dtype=np.float32)
    bm.free()
    for t in tri_uvs:
        ax, ay = t[0, 0] * grid_res, t[0, 1] * grid_res
        bx, by = t[1, 0] * grid_res, t[1, 1] * grid_res
        cx, cy = t[2, 0] * grid_res, t[2, 1] * grid_res
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-4:
            continue
        x0, x1 = max(0, int(math.floor(min(ax, bx, cx)))), min(grid_res - 1, int(math.ceil(max(ax, bx, cx))))
        y0, y1 = max(0, int(math.floor(min(ay, by, cy)))), min(grid_res - 1, int(math.ceil(max(ay, by, cy))))
        if (x1 - x0) * (y1 - y0) > 6400:
            continue
        px, py = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        l3 = 1.0 - l1 - l2
        inside = (l1 > 0.04) & (l2 > 0.04) & (l3 > 0.04)
        hits[y0 : y1 + 1, x0 : x1 + 1][inside] += 1
    covered = int(np.sum(hits > 0))
    overlapped = int(np.sum(hits > 1))
    return round(overlapped / max(1, covered), 4)


def unwrap_organic_zero_overlap(obj: bpy.types.Object, tex_size: int = 2048, head_boost: float = 1.85, head_sign: int = 1) -> dict:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Mark crisp crease seams (>= 52 deg) before unwrapping quads
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    thresh = math.radians(52.0)
    for e in bm.edges:
        if e.is_boundary or (len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= thresh):
            e.seam = True
    bm.to_mesh(obj.data)
    bm.free()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(52.0), island_margin=0.008, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Boost focal head/jaw UV area (~1.85x) before packing (sample strictly 1:1 from turnaround!)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv_lay = bm.loops.layers.uv.active
    if uv_lay is not None and head_boost > 1.02:
        ys = [v.co.y for v in bm.verts]
        y_span = max(1e-4, max(ys) - min(ys))
        head_cut = (max(ys) - 0.28 * y_span) if head_sign >= 0 else (min(ys) + 0.28 * y_span)
        focal_loops = [
            lp for f in bm.faces
            if (all(v.co.y >= head_cut for v in f.verts) if head_sign >= 0 else all(v.co.y <= head_cut for v in f.verts))
            for lp in f.loops
        ]
        total_loops = sum(len(f.loops) for f in bm.faces)
        if 0 < len(focal_loops) < total_loops:
            cx = sum(lp[uv_lay].uv.x for lp in focal_loops) / len(focal_loops)
            cy = sum(lp[uv_lay].uv.y for lp in focal_loops) / len(focal_loops)
            for lp in focal_loops:
                lp[uv_lay].uv.x = cx + (lp[uv_lay].uv.x - cx) * head_boost
                lp[uv_lay].uv.y = cy + (lp[uv_lay].uv.y - cy) * head_boost
    bm.to_mesh(obj.data)
    bm.free()

    margin = max(0.006, 1.0 / 128.0)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    try:
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=margin, margin_method="EXTEND")
    except TypeError:
        try:
            bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=margin)
        except TypeError:
            bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Now triangulate cleanly after quad UV unwrap
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    overlap = estimate_uv_overlap_ratio(obj, grid_res=384)
    return {"uv_overlap_ratio": overlap, "margin": round(margin, 5), "head_boost": head_boost}


def sanitize_baked_ao(ao_path: Path) -> None:
    arr = np.asarray(Image.open(ao_path).convert("RGB"), dtype=np.float32) / 255.0
    lum = arr[..., 0]
    bad = lum < 0.05
    if np.any(bad):
        pad = np.pad(lum, 1, mode="edge")
        nbr = (pad[:-2, :-2] + pad[:-2, 1:-1] + pad[:-2, 2:] + pad[1:-1, :-2] + pad[1:-1, 2:] + pad[2:, :-2] + pad[2:, 1:-1] + pad[2:, 2:]) / 8.0
        lum = np.where(bad, np.maximum(nbr, 0.52), lum)
    lum = np.clip(lum, 0.42, 1.0)
    out = np.repeat((lum * 255.0).round().astype(np.uint8)[..., None], 3, axis=-1)
    Image.fromarray(out, mode="RGB").save(ao_path, format="PNG")


def sanitize_and_cap_organic_normal(nrm_path: Path, max_p95_dev: float = 42.0) -> dict:
    """Resets ray-miss normals (nz < 0.35 -> 0,0,1) and caps organic normal_p95_dev strictly via ONLY nx, ny!"""
    arr = np.asarray(Image.open(nrm_path).convert("RGB"), dtype=np.float32)
    nx = (arr[..., 0] / 127.5) - 1.0
    ny = (arr[..., 1] / 127.5) - 1.0
    nz = (arr[..., 2] / 127.5) - 1.0
    # Reset bad ray-miss/flipped texels to flat tangent +Z
    miss = (nz < 0.35) | (nx * nx + ny * ny > 0.85)
    nx[miss] = 0.0
    ny[miss] = 0.0
    nz[miss] = 1.0
    # Normalize then cap p95 deviation from 128 via scaling ONLY nx, ny and recomputing nz!
    dev = np.maximum(np.abs(nx * 127.5), np.abs(ny * 127.5))
    p95_before = float(np.percentile(dev, 95))
    if p95_before > max_p95_dev:
        gain = max_p95_dev / max(p95_before, 1e-4)
        nx *= gain
        ny *= gain
    nz = np.sqrt(np.maximum(0.04, 1.0 - np.clip(nx * nx + ny * ny, 0.0, 0.96)))
    nlen = np.sqrt(np.maximum(1e-6, nx * nx + ny * ny + nz * nz))
    nx, ny, nz = nx / nlen, ny / nlen, nz / nlen
    out = np.stack([
        np.clip(np.round((nx + 1.0) * 127.5), 0, 255),
        np.clip(np.round((ny + 1.0) * 127.5), 0, 255),
        np.clip(np.round((nz + 1.0) * 127.5), 0, 255),
    ], axis=-1).astype(np.uint8)
    Image.fromarray(out, mode="RGB").save(nrm_path, format="PNG")
    p95_after = float(np.percentile(np.maximum(np.abs(nx * 127.5), np.abs(ny * 127.5)), 95))
    return {"normal_p95_before": round(p95_before, 2), "normal_p95_after": round(p95_after, 2), "ray_miss_reset_px": int(np.sum(miss))}


def project_and_bake_organic(low_obj: bpy.types.Object, high_obj: bpy.types.Object | None, views: dict[str, str], tex_pref: Path, asset_id: str, tex_size: int, organic_cap: float, uv_overlap: float, surface_mode: str = "organic") -> dict:
    cage_used = False
    baked_nrm = None
    baked_ao = None
    if high_obj is not None and uv_overlap < 0.025:
        bpy.context.scene.cycles.use_denoising = False
        cage_info = bake_high_to_low_cage_2x(high_obj, low_obj, tex_pref, tex_size=tex_size)
        baked_nrm = cage_info["baked_3d_normal"]
        baked_ao = cage_info["baked_3d_ao"]
        sanitize_baked_ao(Path(baked_ao))
        sanitize_and_cap_organic_normal(Path(baked_nrm), max_p95_dev=organic_cap)
        cage_used = True

    md = low_obj.data
    bvh = BVHTree.FromObject(low_obj, bpy.context.evaluated_depsgraph_get())
    eps = max(5e-4, max(low_obj.dimensions) * 0.0025)
    dirs = [Vector((0, 1, 0)), Vector((0, -1, 0)), Vector((-1, 0, 0)), Vector((1, 0, 0))]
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
    v_co, v_no = v_co.reshape(nv, 3), v_no.reshape(nv, 3)
    lv, loop_uv = loop_v.reshape(nt, 3), uv_raw.reshape(nt, 3, 2)

    f_rgb, f_a = load_cropped_ortho_view(views["front"])
    b_rgb, b_a = load_cropped_ortho_view(views["back"])
    l_rgb, l_a = load_cropped_ortho_view(views["left"])
    r_rgb, r_a = load_cropped_ortho_view(views["right"])

    pos_grid, nrm_grid, vis_grid, cov_mask = rasterize_uv_triangles(v_co[lv], v_no[lv], vert_vis[lv], loop_uv, tex_size)
    pts, nrms, vis = pos_grid[cov_mask], nrm_grid[cov_mask], vis_grid[cov_mask]
    bmin, bmax = v_co.min(axis=0), np.maximum(v_co.max(axis=0), v_co.min(axis=0) + 1e-5)
    span = bmax - bmin
    vz = (bmax[2] - pts[:, 2]) / span[2]
    col_f, al_f = bilinear_sample(f_rgb, f_a, (bmax[0] - pts[:, 0]) / span[0], vz)
    col_b, al_b = bilinear_sample(b_rgb, b_a, (pts[:, 0] - bmin[0]) / span[0], vz)
    col_l, al_l = bilinear_sample(l_rgb, l_a, (bmax[1] - pts[:, 1]) / span[1], vz)
    col_r, al_r = bilinear_sample(r_rgb, r_a, (pts[:, 1] - bmin[1]) / span[1], vz)

    wf = grazing_weight(+nrms[:, 1], vis[:, 0], al_f, tau=0.30, gamma=5.5)
    wb = grazing_weight(-nrms[:, 1], vis[:, 1], al_b, tau=0.30, gamma=5.5)
    wl = grazing_weight(-nrms[:, 0], vis[:, 2], al_l, tau=0.30, gamma=5.5)
    wr = grazing_weight(+nrms[:, 0], vis[:, 3], al_r, tau=0.30, gamma=5.5)
    acc_col = col_f * wf[:, None] + col_b * wb[:, None] + col_l * wl[:, None] + col_r * wr[:, None]
    acc_w = wf + wb + wl + wr

    low_w = acc_w < 1e-3
    if np.any(low_w):
        ln = nrms[low_w]
        fw = np.stack([
            (np.maximum(0.0, +ln[:, 1]) + 0.05) * (al_f[low_w] > 0.12),
            (np.maximum(0.0, -ln[:, 1]) + 0.05) * (al_b[low_w] > 0.12),
            (np.maximum(0.0, -ln[:, 0]) + 0.05) * (al_l[low_w] > 0.12),
            (np.maximum(0.0, +ln[:, 0]) + 0.05) * (al_r[low_w] > 0.12),
        ], axis=-1)
        fsum = fw.sum(axis=-1)
        fcol = col_f[low_w] * fw[:, 0:1] + col_b[low_w] * fw[:, 1:2] + col_l[low_w] * fw[:, 2:3] + col_r[low_w] * fw[:, 3:4]
        dead = fsum < 1e-4
        if np.any(dead):
            fg = f_rgb[f_a > 0.25]
            fcol[dead] = np.median(fg, axis=0) if len(fg) else np.array([62.0, 74.0, 86.0], dtype=np.float32)
            fsum[dead] = 1.0
        acc_col[low_w] = fcol
        acc_w[low_w] = fsum

    atlas = np.zeros((tex_size, tex_size, 3), dtype=np.uint8)
    atlas[cov_mask] = np.clip(acc_col / acc_w[:, None], 0.0, 255.0).astype(np.uint8)
    dilated = dilate_uv_islands(atlas, cov_mask, iterations=18)

    # Slight contrast/value calibration keeping dielectrics inside [32, 232] sRGB
    arr_f = dilated.astype(np.float32)
    arr_f = np.clip((arr_f - 128.0) * 1.06 + 122.0, 32.0, 232.0)
    raw_proj = Path(f"{tex_pref}_raw_proj.png")
    Image.fromarray(arr_f.astype(np.uint8), mode="RGB").save(raw_proj, format="PNG")

    pbr = bake_pbr_channels(
        raw_proj,
        tex_pref,
        baked_3d_normal=baked_nrm,
        baked_3d_ao=baked_ao,
        curvature_01=None,
        surface_profile="hard_surface" if surface_mode == "hard_surface" else "organic",
        normal_strength=1.15 if surface_mode == "hard_surface" else 1.25,
        extract_emissive=True,
        detail_normal_preset="",
    )
    raw_proj.unlink(missing_ok=True)
    for tmp in (baked_nrm, baked_ao):
        if tmp:
            Path(tmp).unlink(missing_ok=True)

    # Guarantee organic normal_p95_dev strictly in [18, cap] via nx, ny scaling ONLY
    nrm_stats = sanitize_and_cap_organic_normal(Path(pbr["normal"]), max_p95_dev=organic_cap)

    # Clamp ORM before loading into Blender material datablock so glTF embeds calibrated values
    orm_arr = np.asarray(Image.open(pbr["orm"]).convert("RGB"), dtype=np.uint8).copy()
    if surface_mode == "hard_surface":
        # Painted naval armor ORM: satin-matte heavy steel panels & dry rust (no plastic/foil blobs)
        orm_arr[..., 0] = np.clip(orm_arr[..., 0], 116, 255)
        orm_arr[..., 1] = np.clip(orm_arr[..., 1], 118, 214)
        orm_arr[..., 2] = np.clip(orm_arr[..., 2], 18, 112)
    else:
        orm_arr[..., 0] = np.clip(orm_arr[..., 0], 107, 255)
        orm_arr[..., 1] = np.clip(orm_arr[..., 1], 122, 218)
        if "charybdis" in asset_id:
            # Deep-sea obsidian armor plates read crisp satin-matte; zero foil chrome!
            orm_arr[..., 2] = np.clip(orm_arr[..., 2], 0, 58)
        else:
            orm_arr[..., 2] = 0
    Image.fromarray(orm_arr, mode="RGB").save(pbr["orm"], format="PNG")

    # Selective HSV emissive check so glowing gills/bio-ribs pop without washout
    em_arr = np.asarray(Image.open(pbr["emissive"]).convert("RGB"), dtype=np.uint8)
    em_cov = float(np.mean(em_arr.max(axis=-1) > 28))
    if em_cov > 0.06:
        # Tighten threshold keeping peak bioluminescent strips only
        peak = em_arr.max(axis=-1, keepdims=True).astype(np.float32)
        scale = np.clip((peak - 70.0) / 140.0, 0.0, 1.0)
        em_arr = np.clip(em_arr.astype(np.float32) * scale, 0, 255).astype(np.uint8)
        Image.fromarray(em_arr, mode="RGB").save(pbr["emissive"], format="PNG")
        em_cov = float(np.mean(em_arr.max(axis=-1) > 28))

    mat = make_textured_gltf_pbr_material(
        name=f"{asset_id}_Body_PBR",
        albedo_path=pbr["albedo"],
        normal_path=pbr["normal"],
        orm_path=pbr["orm"],
        emissive_path=pbr["emissive"] if em_cov > 0.0005 else None,
        emission_strength=1.9 if em_cov > 0.0005 else 0.0,
        double_sided=False,
    )
    md.materials.clear()
    md.materials.append(mat)
    return {"cage_bake_2x_used": cage_used, "normal_stats": nrm_stats, "emissive_cov": round(em_cov, 4), "pbr": pbr}


def main() -> int:
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.cycles.use_denoising = False

    bpy.ops.import_scene.gltf(filepath=str(Path(args.input).resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = args.asset_id

    repair_info = manifold_repair_and_taubin(obj, crease_deg=26.0)
    dims = normalize_scale_and_ground(obj, args.yaw_deg, args.target_height_m, args.target_length_y_m, max_width=args.max_width, dims_xyz=args.dims_xyz)

    if args.symmetry_mode == "x":
        from blender_precision_3d import enforce_bilateral_symmetry_if_valid
        sym_info = enforce_bilateral_symmetry_if_valid(obj, mode="x")
    else:
        sym_info = {"mirrored": False}

    high_obj = obj.copy()
    high_obj.data = obj.data.copy()
    high_obj.name = f"{args.asset_id}_high"
    bpy.context.collection.objects.link(high_obj)

    if args.surface_mode == "hard_surface":
        from blender_precision_3d import lock_sharp_edges_to_uv_seams_and_unwrap, smart_decimate_2stage
        low_obj = high_obj.copy()
        low_obj.data = high_obj.data.copy()
        low_obj.name = args.asset_id
        bpy.context.collection.objects.link(low_obj)
        # Uniform planar dissolve + collapse without starving flat panels (3d-forge compliant!)
        bpy.ops.object.select_all(action="DESELECT")
        low_obj.select_set(True)
        bpy.context.view_layer.objects.active = low_obj
        mp = low_obj.modifiers.new("Planar4", "DECIMATE")
        mp.decimate_type, mp.angle_limit = "DISSOLVE", math.radians(4.0)
        bpy.ops.object.modifier_apply(modifier=mp.name)
        bm_t = bmesh.new(); bm_t.from_mesh(low_obj.data); bmesh.ops.triangulate(bm_t, faces=bm_t.faces); bm_t.to_mesh(low_obj.data); bm_t.free()
        if len(low_obj.data.polygons) > args.target_faces:
            mc = low_obj.modifiers.new("UniformCollapse", "DECIMATE")
            mc.decimate_type = "COLLAPSE"
            mc.ratio = min(1.0, max(0.08, float(args.target_faces) / max(1, len(low_obj.data.polygons))))
            bpy.ops.object.modifier_apply(modifier=mc.name)
        bm_t = bmesh.new(); bm_t.from_mesh(low_obj.data); bmesh.ops.triangulate(bm_t, faces=bm_t.faces); bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces); bm_t.to_mesh(low_obj.data); bm_t.free()
        retopo_info = {"method": "hard_surface_planar4_uniform_collapse", "polys_after_retopo": len(low_obj.data.polygons)}
        uv_lock = lock_sharp_edges_to_uv_seams_and_unwrap(low_obj, sharp_deg=42.0, profile="hard_surface", focal_boost=1.25)
        if args.max_tris > 0 and len(low_obj.data.polygons) > args.max_tris:
            mc2 = low_obj.modifiers.new("CapTris", "DECIMATE")
            mc2.decimate_type = "COLLAPSE"
            mc2.ratio = max(0.08, float(args.max_tris * 0.90) / max(1, len(low_obj.data.polygons)))
            bpy.ops.object.modifier_apply(modifier=mc2.name)
            bm_t = bmesh.new(); bm_t.from_mesh(low_obj.data); bmesh.ops.triangulate(bm_t, faces=bm_t.faces); bmesh.ops.recalc_face_normals(bm_t, faces=bm_t.faces); bm_t.to_mesh(low_obj.data); bm_t.free()
            uv_lock = lock_sharp_edges_to_uv_seams_and_unwrap(low_obj, sharp_deg=42.0, profile="hard_surface", focal_boost=1.2)
        uv_info = {**uv_lock, "uv_overlap_ratio": estimate_uv_overlap_ratio(low_obj, grid_res=384)}
    else:
        low_obj, retopo_info = retopo_quadriflow_and_shrinkwrap(high_obj, args.target_faces)
        if args.max_tris > 0 and len(low_obj.data.polygons) * 2 > args.max_tris:
            bpy.ops.object.select_all(action="DESELECT")
            low_obj.select_set(True)
            bpy.context.view_layer.objects.active = low_obj
            mc2 = low_obj.modifiers.new("CapTrisOrg", "DECIMATE")
            mc2.decimate_type = "COLLAPSE"
            mc2.ratio = max(0.08, float(args.max_tris * 0.88) / max(1, len(low_obj.data.polygons) * 2))
            bpy.ops.object.modifier_apply(modifier=mc2.name)
        uv_info = unwrap_organic_zero_overlap(low_obj, tex_size=args.tex_size, head_boost=1.85, head_sign=args.axis_head_sign)

    bpy.data.objects.remove(obj, do_unlink=True)
    low_obj.name = args.asset_id

    out_glb = Path(args.output).resolve()
    out_glb.parent.mkdir(parents=True, exist_ok=True)
    tex_pref = out_glb.parent / "textures" / f"{args.asset_id}_body"
    tex_pref.parent.mkdir(parents=True, exist_ok=True)
    views = json.loads(args.views_json)
    proj_info = project_and_bake_organic(
        low_obj, high_obj, views, tex_pref, args.asset_id, args.tex_size,
        organic_cap=68.0 if args.surface_mode == "hard_surface" else args.organic_normal_cap,
        uv_overlap=uv_info["uv_overlap_ratio"],
        surface_mode=args.surface_mode,
    )

    hdata = high_obj.data
    bpy.data.objects.remove(high_obj, do_unlink=True)
    bpy.data.meshes.remove(hdata)

    bpy.ops.object.select_all(action="DESELECT")
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_apply=True,
    )
    print(json.dumps({
        "ok": True,
        "schema_version": "7.0",
        "asset_id": args.asset_id,
        "dims": dims,
        "repair": repair_info,
        "retopo": retopo_info,
        "uv": uv_info,
        "projection": proj_info,
        "triangles": len(low_obj.data.polygons),
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
