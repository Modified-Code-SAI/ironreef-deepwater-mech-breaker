#!/usr/bin/env python3
"""Ironreef v7.0 — Precision Blender 5.2 Hard-Surface CAD, Creature Kitbash, Rigging & 5-Gate QA.

Builds sharp, beveled, zero-blob AAA models matching the frozen v6 playable diver-mechs:
  - boss_charybdis_leviathan: Creature QuadriFlow body + glossy eyes + fangs + 3 glowing armor weakpoint nodes + spine rig
  - enemy_dredge_walker: Pure CAD beveled crab-walker carapace + hydraulic legs + mortar barrels + plasma pincers + hex shields
  - prop_sunken_wreck: Pure CAD 36m colossal naval dreadnought bow + dual turrets + bridge + mast + crane + glowing hull breach

Strict Blender 5.2 LTS & 3d-forge rules:
  - Armature Object named 'root', Preserve Volume = OFF, <=4 normalized influences, ZERO unweighted verts.
  - 11 Blender 5.2 Slotted Actions (action_slot = action.slots[0]) starting at frame 0.
  - Direct Separate Color -> Principled BSDF ORM wiring (ZERO ColorRamp/MapRange).
  - GLB exported BEFORE clay/wireframe QA renders!
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

TOOLS_DIR = Path(__file__).resolve().parent
SKILL_SCRIPTS = Path(r"C:\Users\austi\.agents\skills\design-game\scripts")
for p in (TOOLS_DIR, SKILL_SCRIPTS):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from compat_pil import Image  # noqa: E402
try:
    from PIL import ImageDraw  # noqa: E402
except Exception:
    ImageDraw = None
from v5_blender_rig_lib import (  # noqa: E402
    CLIPS_SPEC,
    FPS,
    START_FRAME,
    _add_bone,
    build_convex_ucx_proxy,
    build_skeleton_and_skin,
    get_mesh_bounds,
    sample_pose,
)

# ---------------------------------------------------------------------------
# Hard-Surface bmesh Modeling Helpers (Sharp==UV-Seam 42 deg, Clean Bevels)
# ---------------------------------------------------------------------------

def _apply_sharp_bevel_normals(obj: bpy.types.Object, sharp_deg: float = 42.0) -> None:
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()
    thresh = math.radians(sharp_deg)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for e in bm.edges:
        sh = e.is_boundary or (len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= thresh)
        e.smooth = not sh
        if sh:
            e.seam = True
    bm.to_mesh(obj.data)
    bm.free()


def _tag_obj(ob: bpy.types.Object, bone: str, mat_key: str, smooth_deg: float = 42.0) -> bpy.types.Object:
    ob["v7_bone"] = bone
    ob["v7_mat"] = mat_key
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    _apply_sharp_bevel_normals(ob, sharp_deg=smooth_deg)
    return ob


def _bbox(name: str, size: tuple[float, float, float], loc: tuple[float, float, float], rot_deg: tuple[float, float, float] = (0, 0, 0), bevel: float = 0.04, segs: int = 2, bone: str = "pelvis", mat: str = "chassis") -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=tuple(math.radians(a) for a in rot_deg))
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 1e-4:
        bv = ob.modifiers.new("Bv", "BEVEL")
        bv.width = min(bevel, min(size) * 0.28)
        bv.segments = segs
        bv.limit_method = "ANGLE"
        bv.angle_limit = math.radians(28.0)
        bpy.ops.object.modifier_apply(modifier=bv.name)
    return _tag_obj(ob, bone, mat)


def _cyl(name: str, r1: float, depth: float, loc: tuple[float, float, float], rot_deg: tuple[float, float, float] = (0, 0, 0), verts: int = 20, r2: float | None = None, bevel: float = 0.02, bone: str = "pelvis", mat: str = "hardware") -> bpy.types.Object:
    rot = tuple(math.radians(a) for a in rot_deg)
    if r2 is None or abs(r2 - r1) < 1e-4:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r1, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 1e-4:
        bv = ob.modifiers.new("Bv", "BEVEL")
        bv.width = min(bevel, min(r1, r2 if r2 is not None else r1) * 0.28, depth * 0.22)
        bv.segments = 1
        bv.limit_method = "ANGLE"
        bv.angle_limit = math.radians(32.0)
        bpy.ops.object.modifier_apply(modifier=bv.name)
    return _tag_obj(ob, bone, mat)


def _tube(name: str, r_out: float, r_in: float, depth: float, loc: tuple[float, float, float], rot_deg: tuple[float, float, float] = (0, 0, 0), segs: int = 20, bone: str = "pelvis", mat: str = "hardware") -> bpy.types.Object:
    bm = bmesh.new()
    h = depth * 0.5
    rings = []
    for rad, z in ((r_out, -h), (r_out, h), (r_in, h), (r_in, -h)):
        rings.append([bm.verts.new((rad * math.cos(2 * math.pi * i / segs), rad * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
    for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
        ra, rb = rings[a], rings[b]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((ra[i], ra[ni], rb[ni], rb[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    md = bpy.data.meshes.new(name)
    bm.to_mesh(md)
    bm.free()
    ob = bpy.data.objects.new(name, md)
    ob.location = Vector(loc)
    ob.rotation_mode = "XYZ"
    ob.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
    bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return _tag_obj(ob, bone, mat)


def _sphere(name: str, radius: float, loc: tuple[float, float, float], segs: int = 20, rings: int = 12, scale: tuple[float, float, float] = (1, 1, 1), bone: str = "head", mat: str = "optic") -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return _tag_obj(ob, bone, mat, smooth_deg=85.0)


def _pipe(name: str, pts: list[tuple[float, float, float]], r: float, bone: str = "pelvis", mat: str = "hardware") -> bpy.types.Object:
    cd = bpy.data.curves.new(f"{name}_c", type="CURVE")
    cd.dimensions = "3D"
    cd.bevel_depth = r
    cd.bevel_resolution = 3
    cd.use_fill_caps = True
    sp = cd.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (p[0], p[1], p[2], 1.0)
    co = bpy.data.objects.new(f"{name}_o", cd)
    bpy.context.collection.objects.link(co)
    bpy.ops.object.select_all(action="DESELECT")
    co.select_set(True)
    bpy.context.view_layer.objects.active = co
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.active_object
    ob.name = name
    bpy.data.curves.remove(cd)
    return _tag_obj(ob, bone, mat, smooth_deg=60.0)


def _extrude_poly(name: str, xy_pts: list[tuple[float, float]], z0: float, z1: float, bevel: float = 0.04, bone: str = "pelvis", mat: str = "chassis") -> bpy.types.Object:
    bm = bmesh.new()
    bot = [bm.verts.new((x, y, z0)) for x, y in xy_pts]
    top = [bm.verts.new((x, y, z1)) for x, y in xy_pts]
    bm.faces.new(bot[::-1])
    bm.faces.new(top)
    n = len(xy_pts)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    md = bpy.data.meshes.new(name)
    bm.to_mesh(md)
    bm.free()
    ob = bpy.data.objects.new(name, md)
    bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    if bevel > 1e-4:
        bv = ob.modifiers.new("Bv", "BEVEL")
        bv.width = bevel
        bv.segments = 2
        bv.limit_method = "ANGLE"
        bv.angle_limit = math.radians(28.0)
        bpy.ops.object.modifier_apply(modifier=bv.name)
    return _tag_obj(ob, bone, mat)


# ---------------------------------------------------------------------------
# Procedural Tileable PBR Materials (Direct Separate Color -> Principled BSDF!)
# ---------------------------------------------------------------------------

def _hash_noise(h: int, w: int, scale: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    gh, gw = max(2, h // scale), max(2, w // scale)
    grid = rng.random((gh, gw), dtype=np.float32)
    im = Image.fromarray((grid * 255).astype(np.uint8), mode="L").resize((w, h), Image.Resampling.BILINEAR)
    return np.asarray(im, dtype=np.float32) / 255.0


def _height_to_normal(ht: np.ndarray, strength: float = 2.4) -> np.ndarray:
    dx = (np.roll(ht, -1, axis=1) - np.roll(ht, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(ht, -1, axis=0) - np.roll(ht, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -dx, dy, np.ones_like(ht)
    inv = 1.0 / np.sqrt(np.maximum(1e-6, nx * nx + ny * ny + nz * nz))
    return np.stack([
        np.clip(np.round((nx * inv * 0.5 + 0.5) * 255), 0, 255),
        np.clip(np.round((ny * inv * 0.5 + 0.5) * 255), 0, 255),
        np.clip(np.round((nz * inv * 0.5 + 0.5) * 255), 0, 255),
    ], axis=-1).astype(np.uint8)


def _wire_pbr_mat(name: str, alb_p: Path, nrm_p: Path, orm_p: Path, em_p: Path | None = None, em_strength: float = 0.0, metallic_def: float = 0.0, rough_def: float = 0.65) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    def _img(p: Path, cs: str):
        im = bpy.data.images.load(str(p.resolve()), check_existing=True)
        im.colorspace_settings.name = cs
        im.pack()
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = im
        return n

    tex_alb = _img(alb_p, "sRGB")
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    tex_nrm = _img(nrm_p, "Non-Color")
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = 0.95
    nt.links.new(tex_nrm.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    # Direct Separate Color -> Principled BSDF (ZERO ColorRamp / MapRange!)
    tex_orm = _img(orm_p, "Non-Color")
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    try:
        g_out = nt.nodes.new("ShaderNodeGroup")
        if "glTF Material Output" not in bpy.data.node_groups:
            ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
            ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        g_out.node_tree = bpy.data.node_groups["glTF Material Output"]
        nt.links.new(sep.outputs["Red"], g_out.inputs["Occlusion"])
    except Exception:
        pass

    if em_p and em_strength > 0:
        tex_em = _img(em_p, "sRGB")
        nt.links.new(tex_em.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = em_strength
    return mat


def make_naval_steel_pbr(tex_dir: Path, name: str, base_rgb: tuple[int, int, int], rust_rgb: tuple[int, int, int], size: int = 1024, metallic: float = 0.25, rough_lo: float = 0.42, rough_hi: float = 0.78, hazard_stripe: bool = False, seed: int = 101, verdigris: bool = False, corrosion_heavy: bool = False) -> bpy.types.Material:
    tex_dir.mkdir(parents=True, exist_ok=True)
    # Broad weathered armor plates with low-frequency tonal variation (zero noisy camo speckles!)
    n_macro = _hash_noise(size, size, 128, seed)
    n_mid = _hash_noise(size, size, 48, seed + 17)
    n_fine = _hash_noise(size, size, 12, seed + 37)
    ht = n_macro * 0.52 + n_mid * 0.34 + n_fine * 0.14

    yy, xx = np.mgrid[0:size, 0:size]
    pw, ph = max(32, size // 2), max(32, size // 4)
    # Offset running-bond naval hull plates
    row = yy // ph
    x_off = (xx + (row % 2) * (pw // 2)) % pw
    y_off = yy % ph
    sw = 4 if corrosion_heavy else 3
    seam = ((x_off < sw) | (y_off < sw)).astype(np.float32)
    # Subtle per-plate value shift (real riveted steel sheets!)
    plate_id = ((row * 31 + ((xx + (row % 2) * (pw // 2)) // pw) * 17) % 11) / 11.0 - 0.5
    # Crisp corner rivet line along horizontal plate seams
    rivet = (((y_off > 6) & (y_off < 11)) & ((x_off % 32 > 13) & (x_off % 32 < 19))).astype(np.float32)
    if corrosion_heavy:
        # Extra pitting & vertical corrosion grooves on derelict submerged hull plating
        pit = np.maximum(0.0, n_fine - 0.62) * 0.45
        ht = np.clip(0.5 + plate_id * 0.11 + ht * 0.34 - seam * 0.62 + rivet * 0.24 - pit, 0.0, 1.0)
    else:
        ht = np.clip(0.5 + plate_id * 0.08 + ht * 0.28 - seam * 0.48 + rivet * 0.16, 0.0, 1.0)

    # Directional vertical rust drip beneath horizontal seams (strong streaks for corroded wreck!)
    drip_n = _hash_noise(size, size, 24 if not corrosion_heavy else 18, seed + 71)
    under_seam = np.exp(-y_off.astype(np.float32) / max(10.0, ph * (0.46 if corrosion_heavy else 0.24)))
    if corrosion_heavy:
        streak_x = _hash_noise(size, size, 12, seed + 93)
        streak_col = np.mean(streak_x[: max(8, size // 6), :], axis=0, keepdims=True)
        streak_band = np.clip((streak_col - 0.42) * 2.8, 0.0, 1.0)
        rust_m = np.clip(under_seam * (0.45 + 0.85 * streak_band) * np.maximum(0.0, drip_n - 0.28) * 1.9 + seam * 0.46 + np.maximum(0.0, n_mid - 0.60) * 0.85, 0.0, 0.78)
    else:
        rust_m = np.clip(under_seam * np.maximum(0.0, drip_n - 0.46) * 1.45 + seam * 0.20, 0.0, 0.44)

    base = np.array(base_rgb, dtype=np.float32)
    rust = np.array(rust_rgb, dtype=np.float32)
    alb = base[None, None, :] * (0.94 + plate_id[..., None] * (0.085 if corrosion_heavy else 0.045) + (n_macro - 0.5)[..., None] * (0.24 if corrosion_heavy else 0.14) + (n_fine - 0.5)[..., None] * 0.05)
    alb = alb * (1.0 - rust_m[..., None]) + rust[None, None, :] * rust_m[..., None]
    if verdigris:
        v_lo = 0.44 if corrosion_heavy else 0.58
        v_cap = 0.50 if corrosion_heavy else 0.28
        v_m = np.clip((n_macro - v_lo) * (1.45 if corrosion_heavy else 1.15), 0.0, v_cap) * (1.0 - rust_m * 0.45)
        v_col = np.array([42.0, 86.0, 74.0], dtype=np.float32) if corrosion_heavy else np.array([66.0, 114.0, 108.0], dtype=np.float32)
        alb = alb * (1.0 - v_m[..., None]) + v_col[None, None, :] * v_m[..., None]
    if hazard_stripe:
        band = (yy > int(size * 0.86)) & (yy < int(size * 0.96))
        diag = (((xx + yy) // 24) % 2 == 0)
        alb[band & diag] = np.array([218.0, 152.0, 34.0], dtype=np.float32)
        alb[band & (~diag)] = np.array([38.0, 40.0, 44.0], dtype=np.float32)
    alb_lo = 28.0 if corrosion_heavy else 44.0
    alb = np.clip(alb * (1.0 - seam[..., None] * (0.38 if corrosion_heavy else 0.24)), alb_lo, 224.0).astype(np.uint8)

    ao = np.clip(255.0 - seam * (138.0 if corrosion_heavy else 110.0) - rust_m * 52.0, 104.0, 255.0).astype(np.uint8)
    rough = np.clip((rough_lo + (rough_hi - rough_lo) * (0.50 * rust_m + 0.50 * n_mid)) * 255.0, 76.0, 238.0).astype(np.uint8)
    metal = np.clip((metallic * (1.0 - rust_m * 0.95)) * 255.0, 0.0, 255.0).astype(np.uint8)
    orm = np.stack([ao, rough, metal], axis=-1)
    nrm = _height_to_normal(ht, strength=3.8 if corrosion_heavy else 2.6)

    ap, np_p, op = tex_dir / f"{name}_alb.png", tex_dir / f"{name}_nrm.png", tex_dir / f"{name}_orm.png"
    Image.fromarray(alb, "RGB").save(ap, "PNG")
    Image.fromarray(nrm, "RGB").save(np_p, "PNG")
    Image.fromarray(orm, "RGB").save(op, "PNG")
    return _wire_pbr_mat(name, ap, np_p, op)


def make_emissive_pbr(tex_dir: Path, name: str, rgb: tuple[int, int, int], strength: float = 2.6, roughness: float = 0.14) -> bpy.types.Material:
    tex_dir.mkdir(parents=True, exist_ok=True)
    sz = 128
    alb = np.full((sz, sz, 3), rgb, dtype=np.uint8)
    nrm = np.full((sz, sz, 3), (128, 128, 255), dtype=np.uint8)
    orm = np.full((sz, sz, 3), (240, int(roughness * 255), 0), dtype=np.uint8)
    ap, np_p, op, ep = tex_dir / f"{name}_alb.png", tex_dir / f"{name}_nrm.png", tex_dir / f"{name}_orm.png", tex_dir / f"{name}_em.png"
    Image.fromarray(alb, "RGB").save(ap, "PNG")
    Image.fromarray(nrm, "RGB").save(np_p, "PNG")
    Image.fromarray(orm, "RGB").save(op, "PNG")
    Image.fromarray(alb, "RGB").save(ep, "PNG")
    return _wire_pbr_mat(name, ap, np_p, op, ep, em_strength=strength)


def make_optic_glass_pbr(tex_dir: Path, name: str, rgb: tuple[int, int, int] = (245, 165, 42)) -> bpy.types.Material:
    return make_emissive_pbr(tex_dir, name, rgb, strength=1.8, roughness=0.08)


def _auto_box_uv(obj: bpy.types.Object, tile_m: float = 3.2) -> None:
    """Fast cubic world-space box projection for uniform texel density on hard-surface CAD."""
    md = obj.data
    if not md.uv_layers:
        md.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(md)
    uv_l = bm.loops.layers.uv.active
    inv = 1.0 / max(tile_m, 0.25)
    for f in bm.faces:
        ax, ay, az = abs(f.normal.x), abs(f.normal.y), abs(f.normal.z)
        for lp in f.loops:
            c = lp.vert.co
            if az >= ax and az >= ay:
                lp[uv_l].uv = (c.x * inv, c.y * inv)
            elif ax >= ay:
                lp[uv_l].uv = (c.y * inv, c.z * inv)
            else:
                lp[uv_l].uv = (c.x * inv, c.z * inv)
    bm.to_mesh(md)
    bm.free()


def _join_with_mats_and_bones(parts: list[bpy.types.Object], mat_map: dict[str, bpy.types.Material], asset_name: str, tile_m: float = 3.2) -> tuple[bpy.types.Object, list[str]]:
    """Assigns material slots, cubic box UVs, records exact v7_bone per vertex, then joins cleanly."""
    all_bones: list[str] = []
    for p in parts:
        _auto_box_uv(p, tile_m=tile_m)
        mk = str(p.get("v7_mat", "chassis"))
        mat = mat_map.get(mk) or next(iter(mat_map.values()))
        p.data.materials.clear()
        p.data.materials.append(mat)
        # Ensure sharp weighted normals
        if len(p.data.polygons) > 0:
            wn = p.modifiers.new("WN", "WEIGHTED_NORMAL")
            wn.mode, wn.keep_sharp, wn.weight = "FACE_AREA", True, 50
            bpy.ops.object.select_all(action="DESELECT")
            p.select_set(True)
            bpy.context.view_layer.objects.active = p
            try:
                bpy.ops.object.modifier_apply(modifier=wn.name)
            except Exception:
                pass
        bn = str(p.get("v7_bone", "pelvis"))
        all_bones.extend([bn] * len(p.data.vertices))

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = asset_name
    ob.data.name = asset_name
    return ob, all_bones


# ---------------------------------------------------------------------------
# PILOT 1 — boss_charybdis_leviathan (22 m Cyber-Organic Serpent Enhancement)
# ---------------------------------------------------------------------------

def build_charybdis_pilot(body_glb: Path, tex_dir: Path) -> tuple[bpy.types.Object, bpy.types.Object, dict[str, tuple[str, tuple[float, float, float]]]]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.ops.import_scene.gltf(filepath=str(body_glb.resolve()))
    body = max([o for o in bpy.context.scene.objects if o.type == "MESH"], key=lambda o: len(o.data.polygons))
    body.name = "boss_charybdis_leviathan_body"
    lo, hi = get_mesh_bounds(body)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z
    # Ensure head sits at +Y for canonical glTF -Z forward
    head_y_hi = hi.y
    head_z = lo.z + h * 0.54

    m_armor = make_naval_steel_pbr(tex_dir, "charybdis_armor_plate", (54, 62, 74), (92, 52, 34), size=512, metallic=0.68, rough_lo=0.28, rough_hi=0.56, seed=303)
    m_fang = make_naval_steel_pbr(tex_dir, "charybdis_fang_steel", (196, 198, 190), (140, 128, 110), size=256, metallic=0.88, rough_lo=0.18, rough_hi=0.34, seed=304)
    m_eye = make_optic_glass_pbr(tex_dir, "charybdis_EyeCornea_PBR", (255, 112, 32))
    m_node = make_emissive_pbr(tex_dir, "charybdis_EmissiveCore_PBR", (36, 224, 248), strength=3.2)
    m_hot = make_emissive_pbr(tex_dir, "charybdis_WeakNode_PBR", (255, 86, 48), strength=3.4)
    mat_map = {"armor": m_armor, "fang": m_fang, "eye": m_eye, "core": m_node, "weak": m_hot}

    # Precision BVHTree-raycast-seated creature enhancements (ZERO floating fangs/brow boxes/slabs!)
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body, deps)
    parts: list[bpy.types.Object] = []

    def _ray_hit(origin: tuple[float, float, float], direction: tuple[float, float, float], max_d: float = 20.0):
        loc, nrm, _, _ = bvh.ray_cast(Vector(origin), Vector(direction).normalized(), max_d)
        return loc, nrm

    # 1. Baked multi-view turnaround ALREADY paints crisp fierce glowing eyes in skull sockets;
    #    skip extra protruding eye spheres that perch on brow ridges!
    # 2. Inner-jaw fangs strictly inside upper/lower palate (zero underside protrusions or specks)
    for fy_frac in (0.055,):
        fy = head_y_hi - d * fy_frac
        for fx in (0.18, 0.30):
            for sx in (-1.0, 1.0):
                up_loc, _ = _ray_hit((sx * fx, fy, head_z - 0.12), (0.0, 0.0, 1.0), 1.4)
                if up_loc is not None and lo.z + h * 0.42 < up_loc.z < hi.z * 0.78:
                    parts.append(_cyl(f"fang_u_{sx}_{fx}", 0.045, 0.22, (up_loc.x, up_loc.y, up_loc.z - 0.04), (176, 0, 0), verts=8, r2=0.008, bevel=0.0, bone="head", mat="fang"))

    # 3. 3 Sculpted Low-Profile Armored Reactor Weak-Point Nodes sunk deep into dorsal spine via BVHTree!
    node_sockets: dict[str, tuple[str, tuple[float, float, float]]] = {}
    for ni, (y_frac, bn, sc) in enumerate(((0.24, "pelvis", 1.02), (0.43, "tail_01", 0.90), (0.61, "tail_03", 0.76))):
        py = head_y_hi - d * y_frac
        hit_loc, hit_nrm = _ray_hit((0.0, py, hi.z + 3.0), (0.0, 0.0, -1.0), h * 2.0 + 4.0)
        if hit_loc is None:
            hit_loc = Vector((0.0, py, lo.z + h * 0.70))
            hit_nrm = Vector((0.0, 0.0, 1.0))
        # Tilt gently toward actual dorsal slope and sink collar base deeply inside carapace!
        tilt_x = math.degrees(math.atan2(-hit_nrm.y, max(0.35, hit_nrm.z))) * 0.65
        seat_z = hit_loc.z - 0.28 * sc
        collar_pos = (0.0, hit_loc.y, seat_z)
        core_pos = (0.0, hit_loc.y, seat_z + 0.16 * sc)
        parts.append(_tube(f"weak_collar_{ni}", 0.60 * sc, 0.34 * sc, 0.56 * sc, collar_pos, (tilt_x, 0, 0), segs=12, bone=bn, mat="armor"))
        parts.append(_sphere(f"weak_core_{ni}", 0.36 * sc, core_pos, segs=16, rings=10, scale=(1.0, 1.0, 0.48), bone=bn, mat="weak"))
        node_sockets[f"node_{ni}"] = (bn, (0.0, hit_loc.y, seat_z + 0.24 * sc))

    kit_obj, kit_bones = _join_with_mats_and_bones(parts, mat_map, "charybdis_kit", tile_m=2.2)

    # Build serpentine root armature
    arm_data = bpy.data.armatures.new("boss_charybdis_leviathan_Armature")
    arm_obj = bpy.data.objects.new("root", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    pelvis = _add_bone(eb, "pelvis", (0, d * 0.12, h * 0.52), (0, d * 0.42, h * 0.54))
    neck = _add_bone(eb, "neck", (0, d * 0.42, h * 0.54), (0, d * 0.68, h * 0.56), pelvis, True)
    head = _add_bone(eb, "head", (0, d * 0.68, h * 0.56), (0, d * 0.96, h * 0.54), neck, True)
    _add_bone(eb, "jaw", (0, d * 0.72, h * 0.46), (0, d * 0.95, h * 0.36), head, False)
    for side, sx in ((".L", -1.0), (".R", 1.0)):
        _add_bone(eb, f"pectoral{side}", (sx * w * 0.16, d * 0.44, h * 0.44), (sx * w * 0.48, d * 0.28, h * 0.36), neck, False)
    prev = pelvis
    for i in range(1, 7):
        y0 = d * 0.12 + (-d * 0.48 - d * 0.12) * ((i - 1) / 6.0)
        y1 = d * 0.12 + (-d * 0.48 - d * 0.12) * (i / 6.0)
        prev = _add_bone(eb, f"tail_0{i}", (0, y0, h * 0.50), (0, y1, h * 0.48), prev, i > 1)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Join body + precision kit preserving material slots & exact rigid 1.0 kit weights
    n_body_v = len(body.data.vertices)
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    kit_obj.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = "boss_charybdis_leviathan"
    mesh_obj.data.name = "boss_charybdis_leviathan"

    # Compute smooth LBS4 weights for body vertices + strict 1.0 rigid weights for kit vertices (ZERO unweighted!)
    bnames = [b.name for b in arm_data.bones]
    bmap = {n: i for i, n in enumerate(bnames)}
    heads = np.array([list(b.head_local) for b in arm_data.bones], dtype=np.float32)
    tails = np.array([list(b.tail_local) for b in arm_data.bones], dtype=np.float32)
    segs = tails - heads
    slen2 = np.maximum(np.sum(segs * segs, axis=1), 1e-6)
    n_all = len(mesh_obj.data.vertices)
    vpos = np.empty(n_all * 3, dtype=np.float32)
    mesh_obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_all, 3)

    mesh_obj.vertex_groups.clear()
    vgs = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in bnames}
    sigma = max(0.35, d * 0.11)
    inv_2s2 = 1.0 / (2.0 * sigma * sigma)

    for vi in range(n_all):
        if vi >= n_body_v:
            bn = kit_bones[vi - n_body_v] if (vi - n_body_v) < len(kit_bones) else "pelvis"
            vgs[bn if bn in vgs else "pelvis"].add([vi], 1.0, "REPLACE")
            continue
        p = vpos[vi]
        diff = p[None, :] - heads
        t_p = np.clip(np.sum(diff * segs, axis=1) / slen2, 0.0, 1.0)
        closest = heads + t_p[:, None] * segs
        d2 = np.sum((p[None, :] - closest) ** 2, axis=1)
        wt = np.exp(-d2 * inv_2s2)
        if p[0] > 0.35:
            wt[bmap["pectoral.L"]] *= 0.02
        if p[0] < -0.35:
            wt[bmap["pectoral.R"]] *= 0.02
        top4 = np.argpartition(-wt, 3)[:4]
        wv = wt[top4]
        if wv.sum() <= 1e-8:
            nearest = int(np.argmin(d2))
            vgs[bnames[nearest]].add([vi], 1.0, "REPLACE")
        else:
            wv = np.where(wv >= wv.max() * 0.08, wv, 0.0)
            wv /= max(float(wv.sum()), 1e-8)
            for bi, ww in zip(top4, wv):
                if ww > 1e-4:
                    vgs[bnames[int(bi)]].add([vi], float(ww), "REPLACE")

    # Double-check ZERO unweighted vertices (fixes prior Gate 1 failure!)
    for vi, v in enumerate(mesh_obj.data.vertices):
        if sum(g.weight for g in v.groups) <= 1e-4:
            nearest = int(np.argmin(np.sum((heads - vpos[vi][None, :]) ** 2, axis=1)))
            vgs[bnames[nearest]].add([vi], 1.0, "REPLACE")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_deform_preserve_volume = False
    return arm_obj, mesh_obj, node_sockets


def build_dredge_walker_hybrid(body_glb: Path, tex_dir: Path) -> tuple[bpy.types.Object, bpy.types.Object, dict[str, tuple[str, tuple[float, float, float]]]]:
    """v7 Hybrid Precision enemy_dredge_walker: TRELLIS v1 + BVHTree blue-steel carapace + crisp Blender CAD optics/mortars/rig."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.ops.import_scene.gltf(filepath=str(body_glb.resolve()))
    body = max([o for o in bpy.context.scene.objects if o.type == "MESH"], key=lambda o: len(o.data.polygons))
    body.name = "enemy_dredge_walker_body"
    lo, hi = get_mesh_bounds(body)
    body.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = get_mesh_bounds(body)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    m_hw = make_naval_steel_pbr(tex_dir, "dredge_hw_steel", (54, 60, 68), (92, 58, 38), size=512, metallic=0.86, rough_lo=0.22, rough_hi=0.44, seed=209)
    m_visor = make_optic_glass_pbr(tex_dir, "dredge_OpticGlass_PBR", (255, 168, 44))
    m_cyan = make_emissive_pbr(tex_dir, "dredge_EmissiveCore_PBR", (34, 211, 238), strength=2.6)
    mat_map = {"hardware": m_hw, "optic": m_visor, "cyan": m_cyan}

    # BVHTree-raycast-seated hardware & optics (ZERO floating rings or gaps!)
    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    parts: list[bpy.types.Object] = []

    # Crisp glowing recessed amber eye visor bar flush on real front carapace armor (+Y)
    v_hit, _, _, _ = bvh.ray_cast(Vector((0.0, hi.y + 1.5, h * 0.64)), Vector((0.0, -1.0, 0.0)), d * 2.0)
    visor_y = (v_hit.y - 0.03) if v_hit is not None else (hi.y * 0.62)
    parts.append(_bbox("visor_eye_bar", (w * 0.15, 0.12, h * 0.032), (0.0, visor_y, h * 0.64), bevel=0.012, bone="head", mat="optic"))

    # Subtle rear cyan diagnostic light bar seated on real rear hull (-Y)
    r_hit, _, _, _ = bvh.ray_cast(Vector((0.0, lo.y - 1.5, h * 0.72)), Vector((0.0, 1.0, 0.0)), d * 2.0)
    rear_y = (r_hit.y + 0.03) if r_hit is not None else (lo.y * 0.54)
    parts.append(_bbox("rear_diag_bar", (w * 0.11, 0.10, h * 0.028), (0.0, rear_y, h * 0.72), bevel=0.01, bone="pelvis", mat="cyan"))

    # Find actual rear dorsal mortar chimney peaks via raycast grid so crowns seat deep & flush!
    muzzle_pts: dict[str, tuple[str, tuple[float, float, float]]] = {}
    for side_key, sx in (("primary", 1.0), ("secondary", -1.0)):
        best_p = Vector((sx * w * 0.18, lo.y * 0.42, h * 0.88))
        for ix in range(6):
            gx = sx * w * (0.10 + ix * 0.036)
            for iy in range(8):
                gy = lo.y * (0.18 + iy * 0.085)
                loc, _, _, _ = bvh.ray_cast(Vector((gx, gy, h + 1.5)), Vector((0.0, 0.0, -1.0)), h + 2.0)
                if loc is not None and loc.z > best_p.z:
                    best_p = loc.copy()
        # Sink collar slightly into chimney peak so zero underside gap is visible from side/front
        parts.append(_tube(f"mortar_crown_{sx}", 0.18, 0.11, 0.30, (best_p.x, best_p.y, best_p.z - 0.12), (-18, sx * -5, 0), segs=18, bone="pelvis", mat="hardware"))
        muzzle_pts[f"muzzle_{side_key}"] = ("pelvis", (best_p.x, best_p.y, best_p.z + 0.04))

    kit_obj, kit_bones = _join_with_mats_and_bones(parts, mat_map, "dredge_kit", tile_m=1.6)
    n_body_v = len(body.data.vertices)
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    kit_obj.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    mesh_obj = bpy.context.view_layer.objects.active
    mesh_obj.name = "enemy_dredge_walker"
    mesh_obj.data.name = "enemy_dredge_walker"

    hw, hd = w * 0.5, d * 0.5
    arm_data = bpy.data.armatures.new("enemy_dredge_walker_Armature")
    arm_obj = bpy.data.objects.new("root", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    pelvis = _add_bone(eb, "pelvis", (0, -hd * 0.10, h * 0.56), (0, hd * 0.25, h * 0.58))
    _add_bone(eb, "head", (0, hd * 0.25, h * 0.58), (0, hd * 0.72, h * 0.52), pelvis, True)
    for side, sx in ((".L", -1.0), (".R", 1.0)):
        _add_bone(eb, f"shield{side}", (sx * hw * 0.30, hd * 0.42, h * 0.48), (sx * hw * 0.48, hd * 0.85, h * 0.42), pelvis, False)
        for fb, fy in (("front", hd * 0.28), ("rear", -hd * 0.32)):
            u = _add_bone(eb, f"leg_{fb}_upper{side}", (sx * hw * 0.42, fy, h * 0.52), (sx * hw * 0.82, fy * 1.1, h * 0.34), pelvis, False)
            _add_bone(eb, f"leg_{fb}_lower{side}", (sx * hw * 0.82, fy * 1.1, h * 0.34), (sx * hw * 0.92, fy * 1.15, h * 0.04), u, True)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Rigid nearest-bone weighting (ZERO organic rubber bending, ZERO unweighted vertices!)
    bnames = [b.name for b in arm_data.bones]
    heads = np.array([list(b.head_local) for b in arm_data.bones], dtype=np.float32)
    tails = np.array([list(b.tail_local) for b in arm_data.bones], dtype=np.float32)
    segs = tails - heads
    slen2 = np.maximum(np.sum(segs * segs, axis=1), 1e-6)
    n_all = len(mesh_obj.data.vertices)
    vpos = np.empty(n_all * 3, dtype=np.float32)
    mesh_obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_all, 3)

    mesh_obj.vertex_groups.clear()
    vgs = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in bnames}
    for vi in range(n_all):
        if vi >= n_body_v:
            bn = kit_bones[vi - n_body_v] if (vi - n_body_v) < len(kit_bones) else "pelvis"
            vgs[bn if bn in vgs else "pelvis"].add([vi], 1.0, "REPLACE")
            continue
        p = vpos[vi]
        # Carapace above 48% height stays rigidly on pelvis/head so armor never bends!
        if p[2] >= h * 0.46:
            vgs["pelvis"].add([vi], 1.0, "REPLACE")
        else:
            diff = p[None, :] - heads
            t_p = np.clip(np.sum(diff * segs, axis=1) / slen2, 0.0, 1.0)
            closest = heads + t_p[:, None] * segs
            d2 = np.sum((p[None, :] - closest) ** 2, axis=1)
            # Enforce left/right separation
            for bi, bn in enumerate(bnames):
                if bn.endswith(".L") and p[0] > 0.15:
                    d2[bi] += 100.0
                if bn.endswith(".R") and p[0] < -0.15:
                    d2[bi] += 100.0
            nearest = int(np.argmin(d2))
            vgs[bnames[nearest]].add([vi], 1.0, "REPLACE")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_deform_preserve_volume = False
    return arm_obj, mesh_obj, muzzle_pts


# ---------------------------------------------------------------------------
# PILOT 2 (Fallback Pure CAD) — enemy_dredge_walker
# ---------------------------------------------------------------------------

def build_dredge_walker_cad(tex_dir: Path) -> tuple[bpy.types.Object, bpy.types.Object, dict[str, tuple[str, tuple[float, float, float]]]]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"

    m_hull = make_naval_steel_pbr(tex_dir, "dredge_Chassis_PBR", (54, 78, 98), (118, 60, 32), size=1024, metallic=0.38, rough_lo=0.44, rough_hi=0.76, hazard_stripe=False, seed=201, verdigris=True)
    m_hw = make_naval_steel_pbr(tex_dir, "dredge_Hardware_PBR", (52, 56, 62), (82, 56, 38), size=512, metallic=0.86, rough_lo=0.22, rough_hi=0.44, seed=202)
    m_teal = make_naval_steel_pbr(tex_dir, "dredge_Accent_PBR", (42, 108, 114), (84, 58, 42), size=512, metallic=0.45, rough_lo=0.36, rough_hi=0.62, seed=203)
    m_visor = make_optic_glass_pbr(tex_dir, "dredge_OpticGlass_PBR", (255, 168, 44))
    m_cyan = make_emissive_pbr(tex_dir, "dredge_EmissiveCore_PBR", (34, 211, 238), strength=2.6)
    m_shield = make_emissive_pbr(tex_dir, "dredge_PlasmaShield_PBR", (245, 168, 44), strength=1.15, roughness=0.14)
    mat_map = {"chassis": m_hull, "hardware": m_hw, "teal": m_teal, "optic": m_visor, "cyan": m_cyan, "shield": m_shield}

    parts: list[bpy.types.Object] = []
    # Main Armored Octagonal Turtle-Crab Carapace
    oct_pts = [(-1.35, -0.95), (1.35, -0.95), (1.92, -0.25), (1.62, 0.92), (0.86, 1.48), (-0.86, 1.48), (-1.62, 0.92), (-1.92, -0.25)]
    parts.append(_extrude_poly("carapace_core", oct_pts, 1.68, 2.74, bevel=0.14, bone="pelvis", mat="chassis"))
    # Sloped upper dome crown + bolted armor cheek plates
    top_pts = [(-0.98, -0.78), (0.98, -0.78), (1.36, -0.18), (1.14, 0.68), (0.58, 1.04), (-0.58, 1.04), (-1.14, 0.68), (-1.36, -0.18)]
    parts.append(_extrude_poly("carapace_crown", top_pts, 2.66, 3.16, bevel=0.12, bone="pelvis", mat="chassis"))
    parts.append(_bbox("brow_plate", (1.82, 0.95, 0.34), (0, 1.05, 2.62), (24, 0, 0), bevel=0.05, bone="pelvis", mat="chassis"))
    parts.append(_bbox("chin_guard", (1.94, 0.68, 0.36), (0, 1.24, 1.92), (-28, 0, 0), bevel=0.04, bone="pelvis", mat="chassis"))
    # Recessed visor slit + bright amber eye core bar
    parts.append(_bbox("visor_recess", (1.12, 0.28, 0.24), (0, 1.38, 2.34), (0, 0, 0), bevel=0.02, bone="head", mat="hardware"))
    parts.append(_bbox("visor_glow", (0.86, 0.14, 0.12), (0, 1.48, 2.34), (0, 0, 0), bevel=0.02, bone="head", mat="optic"))
    # Shoulder flares & dorsal cyan diagnostic vents
    for sx in (-1.0, 1.0):
        parts.append(_bbox(f"pauldron_{sx}", (0.76, 1.56, 0.42), (sx * 1.58, 0.12, 2.48), (0, sx * 28, 0), bevel=0.06, bone="pelvis", mat="chassis"))
        parts.append(_bbox(f"vent_box_{sx}", (0.42, 0.56, 0.38), (sx * 1.10, -0.96, 2.34), (-14, 0, 0), bevel=0.04, bone="pelvis", mat="hardware"))
    for ix in range(-2, 3):
        parts.append(_bbox(f"diag_led_{ix}", (0.09, 0.28, 0.08), (ix * 0.17, -0.78, 3.16), (0, 0, 0), bevel=0.01, bone="pelvis", mat="cyan"))

    # Twin Dorsal Perforated Mortar Tubes (hollow bores!)
    for sx in (-1.0, 1.0):
        parts.append(_bbox(f"mortar_mount_{sx}", (0.56, 0.62, 0.56), (sx * 0.72, -0.68, 2.98), (0, 0, 0), bevel=0.04, bone="pelvis", mat="hardware"))
        parts.append(_tube(f"mortar_tube_{sx}", 0.24, 0.15, 1.18, (sx * 0.72, -0.98, 3.42), (-26, sx * -8, 0), segs=18, bone="pelvis", mat="hardware"))
        parts.append(_tube(f"mortar_collar_{sx}", 0.29, 0.22, 0.18, (sx * 0.72, -1.20, 3.84), (-26, sx * -8, 0), segs=18, bone="pelvis", mat="chassis"))
        parts.append(_pipe(f"exhaust_hose_{sx}", [(sx * 0.72, -1.08, 2.45), (sx * 0.98, -1.34, 2.28), (sx * 1.18, -0.95, 2.08)], 0.09, bone="pelvis", mat="hardware"))

    # Lower Pelvic Turret Ring
    parts.append(_cyl("pelvis_ring", 0.98, 0.68, (0, 0.0, 1.42), verts=20, bevel=0.05, bone="pelvis", mat="hardware"))
    parts.append(_bbox("pelvis_plate", (1.28, 0.98, 0.42), (0, 0.18, 1.38), bevel=0.05, bone="pelvis", mat="chassis"))

    # Twin Front Articulated Pincer Arms + Amber Hex Shield Emitters
    for side, sx in ((".L", -1.0), (".R", 1.0)):
        bn = f"shield{side}"
        parts.append(_cyl(f"pincer_hub_{side}", 0.24, 0.34, (sx * 0.88, 1.12, 1.42), (0, 90, 0), verts=14, bone=bn, mat="hardware"))
        parts.append(_bbox(f"pincer_arm_{side}", (0.28, 1.08, 0.26), (sx * 0.98, 1.56, 1.36), (0, 0, sx * -14), bevel=0.03, bone=bn, mat="chassis"))
        parts.append(_bbox(f"claw_a_{side}", (0.14, 0.76, 0.20), (sx * 0.92, 2.18, 1.46), (18, 0, sx * -20), bevel=0.02, bone=bn, mat="hardware"))
        parts.append(_bbox(f"claw_b_{side}", (0.14, 0.68, 0.16), (sx * 0.92, 2.14, 1.24), (-22, 0, sx * -20), bevel=0.02, bone=bn, mat="hardware"))
        # Subtle glowing plasma shield guard rail
        parts.append(_bbox(f"shield_emitter_{side}", (0.14, 0.18, 0.92), (sx * 1.16, 1.88, 1.98), (12, sx * 12, sx * -18), bevel=0.02, bone=bn, mat="hardware"))
        parts.append(_bbox(f"shield_trim_{side}", (0.06, 0.56, 1.04), (sx * 1.20, 2.02, 2.02), (10, sx * 12, sx * -18), bevel=0.01, bone=bn, mat="shield"))

    # 4 Articulated Heavy Hydraulic Crab Legs Grounded Cleanly at Z = 0.0
    leg_cfg = [
        ("front", ".L", -1.0, 0.68, 1.15),
        ("front", ".R", 1.0, 0.68, 1.15),
        ("rear", ".L", -1.0, -0.74, -1.18),
        ("rear", ".R", 1.0, -0.74, -1.18),
    ]
    for fb, side, sx, hy, fy in leg_cfg:
        bu, bl = f"leg_{fb}_upper{side}", f"leg_{fb}_lower{side}"
        p_hip = Vector((sx * 0.98, hy * 0.85, 1.46))
        p_knee = Vector((sx * 2.02, fy * 0.92, 1.62))
        p_foot = Vector((sx * 2.14, fy * 1.02, 0.18))
        # Hip yoke + upper armor femur + teal hydraulic actuator
        parts.append(_cyl(f"hip_{fb}{side}", 0.28, 0.42, tuple(p_hip), (90, 0, 0), verts=14, bone=bu, mat="hardware"))
        mid_u = (p_hip + p_knee) * 0.5
        ang_u = math.degrees(math.atan2(p_knee.y - p_hip.y, p_knee.x - p_hip.x))
        parts.append(_bbox(f"femur_{fb}{side}", ((p_knee - p_hip).length, 0.44, 0.36), tuple(mid_u), (0, -8, ang_u), bevel=0.05, bone=bu, mat="chassis"))
        parts.append(_cyl(f"piston_{fb}{side}", 0.11, (p_knee - p_hip).length * 0.82, tuple(mid_u + Vector((0, 0, -0.22))), (0, 82, ang_u), verts=12, bone=bu, mat="teal"))
        # Knee drum + heavy armored tibia
        parts.append(_cyl(f"knee_{fb}{side}", 0.26, 0.46, tuple(p_knee), (90, 0, 0), verts=14, bone=bl, mat="hardware"))
        mid_l = (p_knee + p_foot) * 0.5
        parts.append(_bbox(f"tibia_{fb}{side}", (0.44, 0.48, 1.42), tuple(mid_l), (0, sx * -5, 0), bevel=0.05, bone=bl, mat="chassis"))
        parts.append(_cyl(f"ankle_rod_{fb}{side}", 0.10, 1.12, tuple(mid_l + Vector((sx * -0.24, 0, -0.05))), (0, sx * -8, 0), verts=10, bone=bl, mat="hardware"))
        # Grounded 3-toe ballast foot (bottom strictly at Z=0.0)
        parts.append(_bbox(f"foot_pad_{fb}{side}", (0.72, 0.72, 0.18), (p_foot.x, p_foot.y, 0.09), bevel=0.03, bone=bl, mat="hardware"))
        for tang in (-38, 0, 38):
            rad = math.radians(tang + (0 if fb == "front" else 180))
            parts.append(_bbox(f"toe_{fb}{side}_{tang}", (0.24, 0.46, 0.16), (p_foot.x + math.sin(rad) * 0.34, p_foot.y + math.cos(rad) * 0.34, 0.08), (0, 0, -math.degrees(rad)), bevel=0.02, bone=bl, mat="chassis"))

    mesh_obj, bone_per_vert = _join_with_mats_and_bones(parts, mat_map, "enemy_dredge_walker", tile_m=2.0)
    lo, hi = get_mesh_bounds(mesh_obj)
    # Zero Zmin cleanly at 0.0
    mesh_obj.location = Vector((0, 0, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    arm_data = bpy.data.armatures.new("enemy_dredge_walker_Armature")
    arm_obj = bpy.data.objects.new("root", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    pelvis = _add_bone(eb, "pelvis", (0, -0.2, h * 0.48), (0, 0.4, h * 0.56))
    _add_bone(eb, "head", (0, 0.4, h * 0.56), (0, 1.4, h * 0.56), pelvis, True)
    for side, sx in ((".L", -1.0), (".R", 1.0)):
        _add_bone(eb, f"shield{side}", (sx * 0.9, 1.0, 1.4), (sx * 1.1, 2.0, 1.8), pelvis, False)
        for fb, fy in (("front", 0.95), ("rear", -0.95)):
            u = _add_bone(eb, f"leg_{fb}_upper{side}", (sx * 0.98, fy * 0.72, 1.46), (sx * 2.02, fy, 1.62), pelvis, False)
            _add_bone(eb, f"leg_{fb}_lower{side}", (sx * 2.02, fy, 1.62), (sx * 2.14, fy * 1.1, 0.08), u, True)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Strict 1.0 rigid single-bone weights (ZERO organic bending on steel, ZERO unweighted!)
    mesh_obj.vertex_groups.clear()
    vgs = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in arm_data.bones}
    for vi, bn in enumerate(bone_per_vert):
        vgs[bn if bn in vgs else "pelvis"].add([vi], 1.0, "REPLACE")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_deform_preserve_volume = False
    return arm_obj, mesh_obj, {"muzzle_primary": ("pelvis", (0.72, -1.25, 3.88)), "muzzle_secondary": ("pelvis", (-0.72, -1.25, 3.88))}


# ---------------------------------------------------------------------------
# PILOT 3 — prop_sunken_wreck (36 m Colossal Sunken Naval Dreadnought Bow)
# ---------------------------------------------------------------------------

def build_sunken_wreck_cad(tex_dir: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"

    # Rich weathered naval battleship steel plate maps (corrosion, rust drips, biofilm & crisp weld relief!)
    m_hull = make_naval_steel_pbr(tex_dir, "dreadnought_Hull_PBR", (58, 74, 84), (132, 58, 28), size=1024, metallic=0.22, rough_lo=0.58, rough_hi=0.88, seed=401, verdigris=True, corrosion_heavy=True)
    m_deck = make_naval_steel_pbr(tex_dir, "dreadnought_Deck_PBR", (48, 58, 62), (108, 52, 26), size=512, metallic=0.14, rough_lo=0.64, rough_hi=0.92, seed=402, verdigris=True, corrosion_heavy=True)
    m_hw = make_naval_steel_pbr(tex_dir, "dreadnought_Hardware_PBR", (46, 52, 58), (112, 56, 28), size=512, metallic=0.62, rough_lo=0.38, rough_hi=0.72, seed=403, verdigris=True, corrosion_heavy=True)
    m_coral = make_naval_steel_pbr(tex_dir, "dreadnought_Encrust_PBR", (94, 112, 96), (118, 86, 62), size=512, metallic=0.0, rough_lo=0.78, rough_hi=0.94, seed=409, verdigris=True, corrosion_heavy=True)
    m_win = make_emissive_pbr(tex_dir, "dreadnought_Emissive_PBR", (48, 214, 232), strength=1.65, roughness=0.14)
    m_warn = make_emissive_pbr(tex_dir, "dreadnought_Beacon_PBR", (255, 146, 38), strength=2.4, roughness=0.14)
    mat_map = {"chassis": m_hull, "deck": m_deck, "hardware": m_hw, "encrust": m_coral, "cyan": m_win, "amber": m_warn}

    parts: list[bpy.types.Object] = []

    # 1. Sculpted 36m Flared Armored Naval Bow Hull (y = -18 aft fracture .. +18 razor bow!)
    sections = [
        (-18.0, 5.4, 5.8, 0.0, 6.2),
        (-12.0, 5.5, 5.9, 0.0, 6.4),
        (-5.0, 5.4, 5.8, 0.0, 6.7),
        (2.0, 4.9, 5.4, 0.0, 7.1),
        (8.0, 3.6, 4.5, 0.2, 7.6),
        (13.0, 1.9, 3.0, 0.6, 8.1),
        (18.0, 0.14, 0.48, 1.8, 8.8),
    ]
    bm = bmesh.new()
    rings = []
    for y, wb, wt, z0, z1 in sections:
        zm = z0 + (z1 - z0) * 0.48
        wm = wb * 0.72 + wt * 0.28
        pts = [(-wt, y, z1), (-wm, y, zm), (-wb * 0.62, y, z0), (wb * 0.62, y, z0), (wm, y, zm), (wt, y, z1)]
        rings.append([bm.verts.new(p) for p in pts])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(6):
            nk = (k + 1) % 6
            bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    md = bpy.data.meshes.new("dreadnought_hull_main")
    bm.to_mesh(md)
    bm.free()
    hull_ob = bpy.data.objects.new("dreadnought_hull_main", md)
    bpy.context.collection.objects.link(hull_ob)
    parts.append(_tag_obj(hull_ob, "pelvis", "chassis", smooth_deg=42.0))

    # 2. Armor Belt Strakes, Bilge Keels, Porthole Rows & Bow Anchors
    for sx in (-1.0, 1.0):
        parts.append(_bbox(f"armor_belt_{sx}", (0.38, 22.0, 1.65), (sx * 5.60, -5.0, 4.4), (0, 0, 0), bevel=0.06, mat="hardware"))
        parts.append(_bbox(f"bilge_keel_{sx}", (0.62, 20.0, 0.42), (sx * 4.5, -5.0, 1.15), (0, sx * 24, 0), bevel=0.04, mat="hardware"))
        # Hanging bow anchor + hawsepipe housing
        parts.append(_cyl(f"hawse_{sx}", 0.56, 0.55, (sx * 2.55, 11.4, 5.85), (0, 78, sx * -32), verts=14, mat="hardware"))
        parts.append(_bbox(f"anchor_shank_{sx}", (0.28, 0.28, 2.35), (sx * 2.85, 11.4, 4.35), (6, 0, sx * -20), bevel=0.04, mat="hardware"))
        parts.append(_bbox(f"anchor_fluke_{sx}", (1.35, 0.34, 0.42), (sx * 2.95, 11.4, 3.25), (0, 0, sx * -20), bevel=0.05, mat="hardware"))
        # Row of armored side portholes
        for py in (-13.5, -10.5, -7.5, 4.5, 7.2):
            px_out = 5.42 if py < 2.0 else (4.68 if py < 6.0 else 3.92)
            parts.append(_cyl(f"port_rim_{sx}_{py}", 0.34, 0.22, (sx * px_out, py, 5.6), (0, 90, 0), verts=12, mat="hardware"))
            if py in (-10.5, 4.5):
                parts.append(_cyl(f"port_gl_{sx}_{py}", 0.22, 0.24, (sx * (px_out + 0.03), py, 5.6), (0, 90, 0), verts=12, mat="cyan"))

    # Exposed Jagged Bulkhead Beams at Aft Fracture (y = -18.0 -> -20.2, fully anchored!)
    for ix in range(-4, 5):
        parts.append(_bbox(f"aft_rib_{ix}", (0.34, 2.2 + (abs(ix) % 3) * 0.8, 0.42), (ix * 1.18, -18.2, 1.3 + (abs(ix) % 2) * 2.6), (0, 0, (ix % 3) * 4), bevel=0.03, mat="hardware"))
    for iz in (2.2, 4.2):
        parts.append(_bbox(f"aft_deck_slab_{iz}", (9.6, 2.4, 0.32), (0, -18.1, iz), bevel=0.04, mat="deck"))

    # 3. Jagged Torn Hull Breach with Recessed Cyan Emergency Reactor Glow & Bent Girders
    for sx in (-1.0, 1.0):
        parts.append(_bbox(f"breach_recess_{sx}", (0.48, 5.4, 2.55), (sx * 5.28, -2.5, 3.65), bevel=0.04, mat="hardware"))
        parts.append(_bbox(f"breach_glow_{sx}", (0.28, 3.8, 1.55), (sx * 5.40, -2.5, 3.65), bevel=0.04, mat="cyan"))
        for ry, tilt in ((-4.3, 14), (-3.0, -9), (-1.7, 11), (-0.4, -12)):
            parts.append(_bbox(f"breach_rib_{sx}_{ry}", (0.42, 0.26, 2.95), (sx * 5.56, ry, 3.65), (tilt, 0, 0), bevel=0.02, mat="hardware"))
        parts.append(_bbox(f"breach_flap_top_{sx}", (0.52, 5.6, 0.36), (sx * 5.62, -2.5, 4.82), (0, sx * 18, 0), bevel=0.03, mat="chassis"))
        parts.append(_bbox(f"breach_flap_bot_{sx}", (0.52, 5.2, 0.36), (sx * 5.62, -2.5, 2.48), (0, sx * -22, 0), bevel=0.03, mat="chassis"))

    # 4. Main Deck Plate, Gunwales, Deck Rail Stanchions, Bollards & Anchor Chains
    parts.append(_bbox("main_deck_plate", (10.4, 21.0, 0.36), (0, -7.2, 6.65), bevel=0.06, mat="deck"))
    for sx in (-1.0, 1.0):
        parts.append(_bbox(f"gunwale_{sx}", (0.42, 20.5, 0.95), (sx * 5.38, -7.2, 7.12), bevel=0.04, mat="chassis"))
        for cy in range(-15, 11, 5):
            parts.append(_cyl(f"bollard_{sx}_{cy}", 0.24, 0.65, (sx * 4.55, float(cy), 7.05), verts=10, mat="hardware"))
        parts.append(_pipe(f"chain_{sx}", [(sx * 2.2, 11.2, 7.8), (sx * 1.65, 8.6, 7.55), (sx * 1.15, 6.6, 7.35)], 0.14, mat="hardware"))
        # Deck top-rail line
        parts.append(_pipe(f"rail_{sx}", [(sx * 5.38, -16.5, 8.05), (sx * 5.38, -6.0, 8.05), (sx * 5.10, 2.0, 8.45), (sx * 3.8, 9.0, 8.95)], 0.06, mat="hardware"))

    # 5. Twin Armored Main-Battery Naval Turrets (FIXED UPWARD ELEVATION: rotX = -(90 - elev) tilts +Z toward +Y & +Z!)
    for tidx, (ty, tz, elev_deg) in enumerate(((4.2, 7.75, 22.0), (-1.2, 9.05, 15.0))):
        parts.append(_cyl(f"barbette_{tidx}", 2.35, 1.65, (0, ty, tz - 0.85), verts=18, bevel=0.06, mat="chassis"))
        parts.append(_bbox(f"turret_body_{tidx}", (4.4, 4.9, 1.95), (0, ty - 0.35, tz + 0.55), bevel=0.18, mat="chassis"))
        parts.append(_bbox(f"turret_face_{tidx}", (3.9, 1.4, 1.45), (0, ty + 2.05, tz + 0.35), (26, 0, 0), bevel=0.10, mat="hardware"))
        el_r = math.radians(elev_deg)
        b_len = 7.4
        b_rot_x = -(90.0 - elev_deg)  # tilts local +Z axis FORWARD (+Y) and UP (+Z)!
        for sx in (-1.0, 1.0):
            piv_y, piv_z = ty + 2.1, tz + 0.55
            mid_y = piv_y + math.cos(el_r) * (b_len * 0.5)
            mid_z = piv_z + math.sin(el_r) * (b_len * 0.5)
            parts.append(_tube(f"barrel_{tidx}_{sx}", 0.26, 0.14, b_len, (sx * 0.96, mid_y, mid_z), (b_rot_x, 0, 0), segs=16, mat="hardware"))
            parts.append(_cyl(f"blastbag_{tidx}_{sx}", 0.38, 1.25, (sx * 0.96, piv_y + math.cos(el_r) * 0.55, piv_z + math.sin(el_r) * 0.55), (b_rot_x, 0, 0), verts=12, mat="deck"))

    # 6. Multi-Tier Beveled Bridge Superstructure, Illuminated Portholes, Funnel & Radar Mast
    parts.append(_bbox("super_tier1", (7.8, 8.6, 2.85), (0, -8.8, 8.2), bevel=0.14, mat="chassis"))
    parts.append(_bbox("super_tier2", (6.2, 5.4, 2.25), (0, -7.8, 10.6), bevel=0.12, mat="chassis"))
    parts.append(_bbox("bridge_wings", (9.2, 2.2, 1.25), (0, -6.2, 11.45), bevel=0.08, mat="chassis"))
    parts.append(_bbox("bridge_windows", (5.4, 0.45, 0.65), (0, -5.05, 11.15), bevel=0.02, mat="cyan"))
    parts.append(_bbox("bridge_brow", (5.75, 0.72, 0.16), (0, -4.94, 11.54), (10, 0, 0), bevel=0.02, mat="hardware"))
    parts.append(_bbox("bridge_sill", (5.75, 0.62, 0.14), (0, -4.96, 10.76), bevel=0.02, mat="hardware"))
    for mx in (-1.95, -0.65, 0.65, 1.95):
        parts.append(_bbox(f"bridge_mullion_{mx}", (0.14, 0.56, 0.74), (mx, -5.02, 11.15), bevel=0.015, mat="hardware"))
    parts.append(_cyl("bridge_beacon_l", 0.24, 0.35, (-4.35, -6.2, 12.25), verts=10, mat="amber"))
    parts.append(_cyl("bridge_beacon_r", 0.24, 0.35, (4.35, -6.2, 12.25), verts=10, mat="amber"))
    # Funnel stack with exhaust rim
    parts.append(_cyl("funnel", 1.35, 3.8, (0, -11.4, 11.4), (-10, 0, 0), verts=16, r2=1.18, mat="chassis"))
    parts.append(_cyl("funnel_rim", 1.26, 0.42, (0, -11.72, 13.25), (-10, 0, 0), verts=16, mat="hardware"))
    # Armored Mast Tower + Radar Crossbar
    parts.append(_cyl("mast_main", 0.36, 5.4, (0, -7.8, 13.8), verts=12, r2=0.18, mat="hardware"))
    parts.append(_bbox("radar_yard", (4.6, 0.24, 0.24), (0, -7.8, 14.9), bevel=0.02, mat="hardware"))
    parts.append(_bbox("radar_dish", (2.4, 0.18, 0.62), (0, -7.6, 15.85), (0, 0, 18), bevel=0.02, mat="hardware"))

    # 7. Fully Connected Aft Salvage Derrick Crane Boom (pivoted directly on pedestal top!)
    c_piv = Vector((2.6, -15.2, 8.6))
    c_len = 7.4
    c_el = math.radians(38.0)
    c_tip = Vector((c_piv.x, c_piv.y - math.cos(c_el) * c_len, c_piv.z + math.sin(c_el) * c_len))
    c_mid = (c_piv + c_tip) * 0.5
    parts.append(_cyl("crane_ped", 0.66, 2.2, (c_piv.x, c_piv.y, 7.6), verts=14, mat="hardware"))
    parts.append(_bbox("crane_boom", (0.52, c_len, 0.52), tuple(c_mid), (-38.0, 0, 0), bevel=0.04, mat="hardware"))
    parts.append(_pipe("crane_stay", [(c_piv.x, c_piv.y + 0.2, c_piv.z + 1.8), tuple(c_tip)], 0.08, mat="hardware"))
    parts.append(_pipe("crane_cable", [tuple(c_tip), (c_tip.x, c_tip.y, c_tip.z - 4.4)], 0.08, mat="hardware"))
    parts.append(_cyl("crane_hook", 0.32, 0.55, (c_tip.x, c_tip.y, c_tip.z - 4.65), verts=10, mat="hardware"))

    # 8. Hull-Side Battle-Damage Ribs, Torn Plates, Deck Hatch Coamings, Cable Reels, Life-Rings & Barnacle/Coral Encrustation
    for sx in (-1.0, 1.0):
        # External vertical hull stiffening ribs breaking up flat side silhouettes
        for ry in (-15.0, -11.8, -8.6, -5.8, 1.4, 4.0, 6.8, 9.6):
            px_rib = 5.48 if ry < 1.0 else (5.06 if ry < 5.0 else (4.24 if ry < 8.0 else 3.36))
            parts.append(_bbox(f"hull_rib_{sx}_{ry}", (0.28, 0.36, 4.9), (sx * px_rib, ry, 3.65), (0, sx * -4, 0), bevel=0.03, mat="hardware"))
        # Jagged peeled armor blast plates flanking the hull breach
        parts.append(_bbox(f"torn_plate_a_{sx}", (0.26, 2.3, 1.8), (sx * 5.78, -5.1, 3.9), (8, sx * 22, sx * -16), bevel=0.02, mat="chassis"))
        parts.append(_bbox(f"torn_plate_b_{sx}", (0.24, 1.9, 1.5), (sx * 5.72, 0.5, 3.4), (-11, sx * -18, sx * 14), bevel=0.02, mat="chassis"))
        # Life-ring frames mounted on superstructure wings
        parts.append(_tube(f"lifering_{sx}", 0.52, 0.32, 0.22, (sx * 4.72, -6.2, 11.45), (0, 90, 0), segs=16, mat="amber"))
        # Waterline & lower bilge barnacle/coral encrustation clusters
        for ci, (cy, cz, sr) in enumerate(((-14.2, 1.1, 1.05), (-9.8, 0.9, 1.25), (-6.2, 1.4, 0.95), (-1.8, 0.85, 1.35), (2.6, 1.15, 1.10), (7.4, 1.35, 0.92), (11.6, 1.75, 0.78))):
            px_c = 4.95 if cy < 2.0 else (4.15 if cy < 8.0 else 2.55)
            parts.append(_sphere(f"barnacle_a_{sx}_{ci}", sr * 0.72, (sx * (px_c + 0.15), cy, cz), segs=10, rings=7, scale=(0.55, 1.25, 0.68), mat="encrust"))
            parts.append(_sphere(f"barnacle_b_{sx}_{ci}", sr * 0.52, (sx * (px_c + 0.25), cy + 0.95, cz + 0.45), segs=9, rings=6, scale=(0.52, 0.95, 0.75), mat="encrust"))
    # Deck hatch coamings & spare hawser cable reels on main deck
    for hx, hy in ((-2.8, 8.2), (2.8, 8.2), (-3.1, -13.4), (2.2, -13.0)):
        parts.append(_bbox(f"hatch_{hx}_{hy}", (1.55, 1.55, 0.48), (hx, hy, 7.0), bevel=0.05, mat="hardware"))
        parts.append(_cyl(f"hatch_wheel_{hx}_{hy}", 0.34, 0.14, (hx, hy, 7.34), verts=12, mat="amber"))
    for rx, ry in ((-3.8, -4.6), (3.8, 1.8)):
        parts.append(_cyl(f"reel_drum_{rx}_{ry}", 0.62, 1.05, (rx, ry, 7.45), (0, 90, 0), verts=16, mat="deck"))
        parts.append(_cyl(f"reel_fl_l_{rx}_{ry}", 0.92, 0.12, (rx - 0.55, ry, 7.45), (0, 90, 0), verts=16, mat="hardware"))
        parts.append(_cyl(f"reel_fl_r_{rx}_{ry}", 0.92, 0.12, (rx + 0.55, ry, 7.45), (0, 90, 0), verts=16, mat="hardware"))

    # 9. Stepped Broadside Armor Seam Strakes & Ragged Torn Aft Stern Framing
    for sx in (-1.0, 1.0):
        for sz_st, w_len, y_c, px_s in ((5.15, 22.0, -5.5, 5.56), (2.75, 19.5, -5.8, 5.18)):
            parts.append(_bbox(f"strake_{sx}_{sz_st}", (0.22, w_len, 0.28), (sx * px_s, y_c, sz_st), bevel=0.03, mat="chassis"))
        # Sloped bow armor patch plates breaking up planar prow
        parts.append(_bbox(f"bow_patch_{sx}", (0.24, 6.2, 2.2), (sx * 3.12, 10.6, 5.1), (0, 0, sx * -25), bevel=0.03, mat="hardware"))
    for si, (sx_t, sy_t, sz_t, rot_t, len_t) in enumerate((
        (-4.6, -18.8, 5.2, (8, -12, 18), 3.6), (-2.2, -19.2, 3.1, (-14, 6, -10), 4.2),
        (0.4, -19.0, 5.6, (10, 14, 12), 3.2), (2.6, -19.4, 2.4, (-8, -10, -16), 4.5),
        (4.5, -18.9, 4.4, (12, 8, -22), 3.4),
    )):
        parts.append(_bbox(f"stern_tear_{si}", (1.85, len_t, 0.28), (sx_t, sy_t, sz_t), rot_t, bevel=0.03, mat="chassis"))

    mesh_obj, _ = _join_with_mats_and_bones(parts, mat_map, "prop_sunken_wreck", tile_m=9.5)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return mesh_obj


# ---------------------------------------------------------------------------
# Precision CAD Hero Props (v7 S2-2 Remediation: Zero Crumpled/Faceted Meshes!)
# ---------------------------------------------------------------------------

def build_dive_bell_cad(tex_dir: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    m_hull = make_naval_steel_pbr(tex_dir, "divebell_Hull_PBR", (74, 96, 110), (126, 66, 36), size=1024, metallic=0.34, rough_lo=0.46, rough_hi=0.76, seed=511, verdigris=True)
    m_hw = make_naval_steel_pbr(tex_dir, "divebell_Hardware_PBR", (52, 58, 66), (104, 58, 32), size=512, metallic=0.78, rough_lo=0.28, rough_hi=0.52, seed=512)
    m_trim = make_naval_steel_pbr(tex_dir, "divebell_Trim_PBR", (196, 134, 34), (118, 66, 30), size=512, metallic=0.18, rough_lo=0.48, rough_hi=0.72, seed=513)
    m_glass = make_emissive_pbr(tex_dir, "divebell_Optic_PBR", (56, 224, 248), strength=2.2, roughness=0.08)
    m_warn = make_emissive_pbr(tex_dir, "divebell_Amber_PBR", (255, 162, 48), strength=2.0, roughness=0.14)
    mat_map = {"chassis": m_hull, "hardware": m_hw, "trim": m_trim, "cyan": m_glass, "amber": m_warn}

    parts: list[bpy.types.Object] = []
    # Smooth pressurized bathysphere main cylinder (z=1.55..5.65) + domed endcaps
    parts.append(_cyl("bell_body", 2.05, 4.10, (0, 0, 3.60), verts=36, bevel=0.05, mat="chassis"))
    parts.append(_sphere("bell_dome_top", 2.05, (0, 0, 5.62), segs=36, rings=16, scale=(1.0, 1.0, 0.72), mat="chassis"))
    parts.append(_sphere("bell_dome_bot", 2.05, (0, 0, 1.58), segs=36, rings=14, scale=(1.0, 1.0, 0.48), mat="chassis"))

    # Upper & lower machined bolted weld flanges + 16 hex bolts each + amber safety ring
    for fz, fmat in ((1.62, "hardware"), (3.55, "trim"), (5.58, "hardware")):
        parts.append(_cyl(f"flange_{fz}", 2.24, 0.28, (0, 0, fz), verts=36, bevel=0.04, mat=fmat))
        if fz != 3.55:
            for bi in range(16):
                a = 2.0 * math.pi * bi / 16.0
                parts.append(_cyl(f"bolt_{fz}_{bi}", 0.085, 0.16, (math.cos(a) * 2.15, math.sin(a) * 2.15, fz + (0.17 if fz > 3 else -0.17)), verts=6, mat="hardware"))

    # Recessed circular armored viewport frame (+Y front) + cyan glass + crossed guard bars
    parts.append(_tube("vp_collar", 0.96, 0.70, 0.46, (0, 2.04, 3.85), (90, 0, 0), segs=28, mat="hardware"))
    parts.append(_cyl("vp_trim", 1.02, 0.14, (0, 1.92, 3.85), (90, 0, 0), verts=28, mat="trim"))
    parts.append(_sphere("vp_glass", 0.71, (0, 2.06, 3.85), segs=24, rings=12, scale=(1.0, 0.34, 1.0), mat="cyan"))
    for ang in (0, 90):
        parts.append(_bbox(f"vp_bar_{ang}", (1.42, 0.09, 0.09), (0, 2.30, 3.85), (0, ang, 0), bevel=0.02, mat="hardware"))
    # Rear service hatch (-Y) + side portholes
    parts.append(_cyl("rear_hatch", 0.88, 0.28, (0, -2.04, 3.65), (90, 0, 0), verts=24, bevel=0.04, mat="hardware"))
    parts.append(_cyl("rear_wheel", 0.38, 0.10, (0, -2.24, 3.65), (90, 0, 0), verts=14, mat="trim"))
    for sx in (-1.0, 1.0):
        parts.append(_tube(f"side_port_{sx}", 0.50, 0.34, 0.32, (sx * 2.02, 0.45, 4.10), (0, 90, 0), segs=20, mat="hardware"))
        parts.append(_sphere(f"side_glass_{sx}", 0.35, (sx * 2.06, 0.45, 4.10), segs=18, rings=10, scale=(0.35, 1.0, 1.0), mat="cyan"))

    # Dual side pressurized O2/ballast cylinders + mounting straps + curved hydraulic hoses
    for sx in (-1.0, 1.0):
        parts.append(_cyl(f"tank_{sx}", 0.42, 2.75, (sx * 2.28, -0.58, 3.62), verts=24, bevel=0.05, mat="trim"))
        parts.append(_sphere(f"tank_cap_t_{sx}", 0.42, (sx * 2.28, -0.58, 4.99), segs=24, rings=10, scale=(1, 1, 0.65), mat="trim"))
        parts.append(_sphere(f"tank_cap_b_{sx}", 0.42, (sx * 2.28, -0.58, 2.25), segs=24, rings=10, scale=(1, 1, 0.65), mat="trim"))
        for sz in (2.85, 4.35):
            parts.append(_tube(f"tank_strap_{sx}_{sz}", 0.46, 0.40, 0.16, (sx * 2.28, -0.58, sz), segs=24, mat="hardware"))
        parts.append(_pipe(f"hose_{sx}", [(sx * 2.28, -0.58, 5.24), (sx * 2.18, -0.58, 5.68), (sx * 1.48, -0.45, 6.22)], 0.09, mat="hardware"))

    # 4 heavy gusseted landing legs + flanged footpads grounded at z = 0
    for i in range(4):
        ang = math.radians(45 + i * 90)
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(_bbox(f"leg_strut_{i}", (0.44, 0.48, 2.25), (ca * 2.08, sa * 2.08, 1.08), (sa * -14, ca * 14, 45 + i * 90), bevel=0.05, mat="hardware"))
        parts.append(_bbox(f"leg_gusset_{i}", (0.28, 0.72, 0.95), (ca * 1.72, sa * 1.72, 1.52), (0, 0, 45 + i * 90), bevel=0.03, mat="chassis"))
        parts.append(_cyl(f"footpad_{i}", 0.56, 0.22, (ca * 2.38, sa * 2.38, 0.11), verts=16, r2=0.44, bevel=0.03, mat="hardware"))

    # Top triangular steel hoist gantry + beacon lamps + forged lifting eye (~8.5m total height!)
    for i in range(4):
        ang = math.radians(45 + i * 90)
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(_pipe(f"gantry_arm_{i}", [(ca * 1.42, sa * 1.42, 6.22), (ca * 0.65, sa * 0.65, 7.12), (0, 0, 7.62)], 0.14, mat="hardware"))
    parts.append(_cyl("gantry_crown", 0.58, 0.42, (0, 0, 7.52), verts=20, bevel=0.04, mat="trim"))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.38, minor_radius=0.11, major_segments=28, minor_segments=14, location=(0, 0, 8.05), rotation=(math.radians(90), 0, 0))
    eye = bpy.context.active_object
    eye.name = "hoist_eye"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(_tag_obj(eye, "pelvis", "hardware", smooth_deg=70.0))
    for sx in (-1.0, 1.0):
        parts.append(_cyl(f"top_lamp_base_{sx}", 0.18, 0.24, (sx * 1.08, 0.0, 6.66), verts=14, mat="hardware"))
        parts.append(_sphere(f"top_lamp_{sx}", 0.16, (sx * 1.08, 0.0, 6.84), segs=16, rings=10, mat="amber"))

    mesh_obj, _ = _join_with_mats_and_bones(parts, mat_map, "prop_dive_bell", tile_m=3.4)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return mesh_obj


def build_magnetic_sea_mine_cad(tex_dir: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    m_iron = make_naval_steel_pbr(tex_dir, "mine_Iron_PBR", (46, 52, 58), (118, 56, 26), size=1024, metallic=0.38, rough_lo=0.50, rough_hi=0.78, seed=601, verdigris=True)
    m_band = make_naval_steel_pbr(tex_dir, "mine_Band_PBR", (214, 148, 36), (114, 64, 28), size=512, metallic=0.14, rough_lo=0.52, rough_hi=0.68, seed=602)
    m_hw = make_naval_steel_pbr(tex_dir, "mine_Hardware_PBR", (38, 42, 48), (94, 48, 24), size=512, metallic=0.68, rough_lo=0.36, rough_hi=0.62, seed=603)
    m_rub = make_naval_steel_pbr(tex_dir, "mine_Rubber_PBR", (28, 30, 34), (48, 42, 36), size=256, metallic=0.0, rough_lo=0.78, rough_hi=0.92, seed=604)
    m_red = make_emissive_pbr(tex_dir, "mine_Crimson_PBR", (255, 58, 72), strength=2.6, roughness=0.12)
    mat_map = {"chassis": m_iron, "band": m_band, "hardware": m_hw, "rubber": m_rub, "red": m_red}

    parts: list[bpy.types.Object] = []
    # Smooth 36x22 UV-sphere naval mine casing (zero faceting!)
    cz = 1.38
    parts.append(_sphere("mine_casing", 0.92, (0, 0, cz), segs=36, rings=22, mat="chassis"))
    # Clean machined matte-satin hazard amber equatorial bolted band
    parts.append(_cyl("mine_eq_band", 0.96, 0.28, (0, 0, cz), verts=36, bevel=0.03, mat="band"))
    for bi in range(16):
        a = 2.0 * math.pi * bi / 16.0
        parts.append(_cyl(f"eq_bolt_{bi}", 0.036, 0.07, (math.cos(a) * 0.965, math.sin(a) * 0.965, cz), (0, 90, math.degrees(a)), verts=6, mat="hardware"))

    # 14 beveled Hertzhoorn contact horns with rubber collar gaskets across 3 latitude rings
    horn_dirs: list[Vector] = []
    for i in range(6):
        a = i * (2 * math.pi / 6)
        horn_dirs.append(Vector((math.cos(a) * math.cos(0.46), math.sin(a) * math.cos(0.46), math.sin(0.46))))
    for i in range(6):
        a = (i + 0.5) * (2 * math.pi / 6)
        horn_dirs.append(Vector((math.cos(a) * math.cos(-0.46), math.sin(a) * math.cos(-0.46), math.sin(-0.46))))
    for i in range(2):
        a = i * math.pi + math.pi * 0.5
        horn_dirs.append(Vector((math.cos(a) * math.cos(1.06), math.sin(a) * math.cos(1.06), math.sin(1.06))))

    for hi_idx, d in enumerate(horn_dirs):
        dn = d.normalized()
        rot_e = Vector((0, 0, 1)).rotation_difference(dn).to_euler("XYZ")
        rot_d = tuple(math.degrees(x) for x in rot_e)
        p_gasket = Vector((0, 0, cz)) + dn * 0.90
        p_horn = Vector((0, 0, cz)) + dn * 1.12
        parts.append(_cyl(f"horn_gasket_{hi_idx}", 0.135, 0.09, tuple(p_gasket), rot_d, verts=16, bevel=0.015, mat="rubber"))
        parts.append(_cyl(f"horn_spike_{hi_idx}", 0.088, 0.36, tuple(p_horn), rot_d, verts=14, r2=0.044, bevel=0.014, mat="hardware"))

    # Lower mooring ballast collar + 4 gussets + forged shackle
    parts.append(_cyl("mooring_collar", 0.56, 0.34, (0, 0, 0.38), verts=28, r2=0.64, bevel=0.03, mat="hardware"))
    parts.append(_cyl("mooring_base", 0.68, 0.14, (0, 0, 0.19), verts=28, bevel=0.02, mat="chassis"))
    for i in range(4):
        a = math.radians(i * 90 + 45)
        parts.append(_bbox(f"collar_gus_{i}", (0.10, 0.24, 0.32), (math.cos(a) * 0.58, math.sin(a) * 0.58, 0.44), (0, 0, i * 90 + 45), bevel=0.015, mat="hardware"))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.14, minor_radius=0.038, major_segments=22, minor_segments=12, location=(0, 0, 0.12), rotation=(math.radians(90), 0, 0))
    sh = bpy.context.active_object
    sh.name = "mooring_shackle"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(_tag_obj(sh, "pelvis", "hardware", smooth_deg=70.0))

    # Top sensor cap + crimson LED beacon ring
    parts.append(_cyl("top_cap", 0.32, 0.22, (0, 0, 2.34), verts=24, r2=0.22, bevel=0.03, mat="hardware"))
    parts.append(_tube("top_led_ring", 0.19, 0.12, 0.09, (0, 0, 2.45), segs=24, mat="red"))
    parts.append(_cyl("top_fin", 0.07, 0.24, (0, 0, 2.53), verts=14, r2=0.04, bevel=0.01, mat="hardware"))

    mesh_obj, _ = _join_with_mats_and_bones(parts, mat_map, "prop_magnetic_sea_mine", tile_m=2.2)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return mesh_obj


def build_salvage_beacon_cad(tex_dir: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    m_hull = make_naval_steel_pbr(tex_dir, "beacon_Hull_PBR", (68, 86, 98), (118, 60, 28), size=1024, metallic=0.36, rough_lo=0.44, rough_hi=0.72, seed=701, verdigris=True)
    m_hw = make_naval_steel_pbr(tex_dir, "beacon_Hardware_PBR", (46, 52, 60), (96, 52, 26), size=512, metallic=0.74, rough_lo=0.30, rough_hi=0.56, seed=702)
    m_trim = make_naval_steel_pbr(tex_dir, "beacon_Trim_PBR", (212, 146, 36), (116, 66, 28), size=512, metallic=0.16, rough_lo=0.48, rough_hi=0.70, seed=703)
    m_cyan = make_emissive_pbr(tex_dir, "beacon_Fresnel_PBR", (72, 232, 255), strength=3.0, roughness=0.08)
    mat_map = {"chassis": m_hull, "hardware": m_hw, "trim": m_trim, "cyan": m_cyan}

    parts: list[bpy.types.Object] = []
    # Hexagonal chamfered anchor baseplate + 6 beveled mooring lugs + forged shackles
    parts.append(_cyl("base_hex", 0.92, 0.24, (0, 0, 0.12), verts=6, r2=0.80, bevel=0.035, mat="hardware"))
    parts.append(_cyl("base_plinth", 0.66, 0.18, (0, 0, 0.30), verts=24, bevel=0.025, mat="trim"))
    for i in range(6):
        a = i * math.pi / 3.0 + math.pi / 6.0
        parts.append(_bbox(f"lug_{i}", (0.18, 0.24, 0.18), (math.cos(a) * 0.78, math.sin(a) * 0.78, 0.14), (0, 0, math.degrees(a)), bevel=0.02, mat="hardware"))
        bpy.ops.mesh.primitive_torus_add(major_radius=0.095, minor_radius=0.024, major_segments=18, minor_segments=10, location=(math.cos(a) * 0.90, math.sin(a) * 0.90, 0.14), rotation=(math.radians(90), 0, a))
        sh = bpy.context.active_object
        sh.name = f"shackle_{i}"
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        parts.append(_tag_obj(sh, "pelvis", "hardware", smooth_deg=70.0))

    # Smooth 28-seg cylindrical pressure housing + 6 vertical stiffening ribs + bolted collar rings
    parts.append(_cyl("body_cyl", 0.56, 1.06, (0, 0, 0.90), verts=28, bevel=0.03, mat="chassis"))
    parts.append(_cyl("collar_bot", 0.63, 0.14, (0, 0, 0.44), verts=28, bevel=0.02, mat="hardware"))
    parts.append(_cyl("collar_top", 0.63, 0.16, (0, 0, 1.42), verts=28, bevel=0.025, mat="trim"))
    for i in range(6):
        a = i * math.pi / 3.0
        parts.append(_bbox(f"rib_{i}", (0.09, 0.16, 0.88), (math.cos(a) * 0.56, math.sin(a) * 0.56, 0.92), (0, 0, math.degrees(a) + 90), bevel=0.015, mat="hardware"))
        parts.append(_cyl(f"collar_bolt_{i}", 0.036, 0.08, (math.cos(a + 0.25) * 0.58, math.sin(a + 0.25) * 0.58, 1.52), verts=6, mat="hardware"))

    # Bolted telemetry control panel (+Y) + dual gauge bezels + armored conduit hoses
    parts.append(_bbox("panel_box", (0.46, 0.18, 0.48), (0, 0.58, 0.94), bevel=0.025, mat="hardware"))
    for gx in (-0.11, 0.11):
        parts.append(_cyl(f"gauge_rim_{gx}", 0.075, 0.06, (gx, 0.67, 1.02), (90, 0, 0), verts=16, mat="trim"))
        parts.append(_cyl(f"gauge_gl_{gx}", 0.052, 0.07, (gx, 0.68, 1.02), (90, 0, 0), verts=14, mat="cyan"))
    for sx in (-1.0, 1.0):
        parts.append(_pipe(f"conduit_{sx}", [(sx * 0.24, 0.56, 0.72), (sx * 0.48, 0.48, 0.62), (sx * 0.56, 0.34, 0.50)], 0.035, mat="hardware"))

    # Clean 6-strut cylindrical steel lamp cage + glowing cyan Fresnel strobe lens + top antenna
    parts.append(_sphere("dome_seat", 0.54, (0, 0, 1.50), segs=28, rings=10, scale=(1, 1, 0.32), mat="hardware"))
    parts.append(_cyl("lamp_lens", 0.22, 0.52, (0, 0, 1.84), verts=24, bevel=0.03, mat="cyan"))
    for rz in (1.64, 1.84, 2.04):
        parts.append(_tube(f"lens_ring_{rz}", 0.25, 0.21, 0.04, (0, 0, rz), segs=24, mat="hardware"))
    for i in range(6):
        a = i * math.pi / 3.0
        parts.append(_cyl(f"cage_strut_{i}", 0.034, 0.66, (math.cos(a) * 0.36, math.sin(a) * 0.36, 1.88), verts=10, mat="hardware"))
    for rz in (1.76, 2.18):
        parts.append(_tube(f"cage_ring_{rz}", 0.38, 0.32, 0.06, (0, 0, rz), segs=24, mat="hardware"))
    parts.append(_cyl("lamp_cap", 0.36, 0.14, (0, 0, 2.24), verts=24, r2=0.22, bevel=0.02, mat="hardware"))
    parts.append(_cyl("antenna", 0.028, 0.34, (0, 0, 2.44), verts=10, r2=0.012, mat="hardware"))

    mesh_obj, _ = _join_with_mats_and_bones(parts, mat_map, "prop_salvage_beacon", tile_m=2.0)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return mesh_obj


def build_unstable_reactor_core_cad(tex_dir: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    m_ti = make_naval_steel_pbr(tex_dir, "reactor_Ti_PBR", (56, 66, 76), (112, 58, 30), size=1024, metallic=0.52, rough_lo=0.38, rough_hi=0.66, seed=801)
    m_cu = make_naval_steel_pbr(tex_dir, "reactor_Copper_PBR", (176, 114, 58), (118, 72, 36), size=512, metallic=0.72, rough_lo=0.32, rough_hi=0.54, seed=802)
    m_trim = make_naval_steel_pbr(tex_dir, "reactor_Trim_PBR", (214, 146, 36), (120, 68, 28), size=512, metallic=0.18, rough_lo=0.46, rough_hi=0.68, seed=803)
    m_plasma = make_emissive_pbr(tex_dir, "reactor_Plasma_PBR", (255, 138, 36), strength=3.2, roughness=0.10)
    mat_map = {"chassis": m_ti, "copper": m_cu, "trim": m_trim, "plasma": m_plasma}

    parts: list[bpy.types.Object] = []
    # Heavy hexagonal chamfered bottom & top containment bulkheads + hazard amber bands + bolt rings
    parts.append(_cyl("base_hex", 0.86, 0.36, (0, 0, 0.18), verts=6, r2=0.78, bevel=0.04, mat="chassis"))
    parts.append(_cyl("base_amber", 0.72, 0.12, (0, 0, 0.41), verts=24, bevel=0.02, mat="trim"))
    parts.append(_cyl("top_amber", 0.72, 0.12, (0, 0, 1.85), verts=24, bevel=0.02, mat="trim"))
    parts.append(_cyl("top_hex", 0.78, 0.34, (0, 0, 2.08), verts=6, r2=0.64, bevel=0.04, mat="chassis"))
    for bi in range(12):
        a = 2.0 * math.pi * bi / 12.0
        parts.append(_cyl(f"bot_bolt_{bi}", 0.036, 0.07, (math.cos(a) * 0.72, math.sin(a) * 0.72, 0.38), verts=6, mat="chassis"))
        parts.append(_cyl(f"top_bolt_{bi}", 0.036, 0.07, (math.cos(a) * 0.50, math.sin(a) * 0.50, 2.24), verts=6, mat="chassis"))

    # Inner glowing cylindrical orange-amber plasma core wrapped by 3 copper induction coils
    parts.append(_cyl("plasma_core", 0.38, 1.38, (0, 0, 1.13), verts=28, mat="plasma"))
    for cz in (0.72, 1.13, 1.54):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.45, minor_radius=0.068, major_segments=28, minor_segments=14, location=(0, 0, cz))
        coil = bpy.context.active_object
        coil.name = f"induction_coil_{cz}"
        parts.append(_tag_obj(coil, "pelvis", "copper", smooth_deg=70.0))

    # 6 external beveled armor cage struts + 3 cooling manifold pipes
    for i in range(6):
        a = i * math.pi / 3.0
        parts.append(_bbox(f"cage_strut_{i}", (0.14, 0.16, 1.48), (math.cos(a) * 0.66, math.sin(a) * 0.66, 1.13), (0, 0, math.degrees(a) + 90), bevel=0.025, mat="chassis"))
        if i % 2 == 0:
            am = a + math.pi / 6.0
            parts.append(_pipe(f"manifold_{i}", [(math.cos(am) * 0.62, math.sin(am) * 0.62, 0.42), (math.cos(am) * 0.80, math.sin(am) * 0.80, 0.72), (math.cos(am) * 0.80, math.sin(am) * 0.80, 1.54), (math.cos(am) * 0.62, math.sin(am) * 0.62, 1.84)], 0.048, mat="copper"))

    # Heavy forged top hoist shackle ring (~2.65m total height)
    parts.append(_cyl("shackle_boss", 0.24, 0.18, (0, 0, 2.28), verts=16, bevel=0.02, mat="chassis"))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.22, minor_radius=0.062, major_segments=26, minor_segments=12, location=(0, 0, 2.48), rotation=(math.radians(90), 0, 0))
    ring = bpy.context.active_object
    ring.name = "top_hoist_ring"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(_tag_obj(ring, "pelvis", "chassis", smooth_deg=70.0))

    mesh_obj, _ = _join_with_mats_and_bones(parts, mat_map, "prop_unstable_reactor_core", tile_m=2.0)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return mesh_obj


def build_kraken_core_cad(tex_dir: Path) -> tuple[bpy.types.Object, bpy.types.Object, dict[str, tuple[str, tuple[float, float, float]]]]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    m_hull = make_naval_steel_pbr(tex_dir, "kraken_Hull_PBR", (44, 58, 70), (118, 56, 26), size=1024, metallic=0.46, rough_lo=0.42, rough_hi=0.72, seed=901, verdigris=True)
    m_hw = make_naval_steel_pbr(tex_dir, "kraken_Hardware_PBR", (34, 40, 48), (94, 50, 26), size=512, metallic=0.76, rough_lo=0.30, rough_hi=0.56, seed=902)
    m_cu = make_naval_steel_pbr(tex_dir, "kraken_Copper_PBR", (184, 118, 54), (112, 68, 32), size=512, metallic=0.68, rough_lo=0.34, rough_hi=0.56, seed=903)
    m_trim = make_naval_steel_pbr(tex_dir, "kraken_Trim_PBR", (212, 148, 36), (114, 66, 28), size=512, metallic=0.20, rough_lo=0.46, rough_hi=0.68, seed=904)
    m_core = make_emissive_pbr(tex_dir, "kraken_CoreAmber_PBR", (255, 168, 44), strength=3.0, roughness=0.08)
    m_cyan = make_emissive_pbr(tex_dir, "kraken_VentCyan_PBR", (54, 224, 255), strength=2.6, roughness=0.10)
    mat_map = {"chassis": m_hull, "hardware": m_hw, "copper": m_cu, "trim": m_trim, "amber": m_core, "cyan": m_cyan}

    parts: list[bpy.types.Object] = []
    cz = 6.6
    R = 3.45
    # Smooth 36x22 heavy armored bathysphere reactor hull + dorsal dome hatch
    parts.append(_sphere("kr_core_sphere", R, (0, 0, cz), segs=36, rings=22, bone="pelvis", mat="chassis"))
    parts.append(_cyl("kr_eq_band", R + 0.16, 0.92, (0, 0, cz), verts=36, bevel=0.08, bone="pelvis", mat="hardware"))
    parts.append(_cyl("kr_eq_trim_t", R + 0.21, 0.16, (0, 0, cz + 0.42), verts=36, bevel=0.03, bone="pelvis", mat="trim"))
    parts.append(_cyl("kr_eq_trim_b", R + 0.21, 0.16, (0, 0, cz - 0.42), verts=36, bevel=0.03, bone="pelvis", mat="trim"))
    for bi in range(20):
        a = 2.0 * math.pi * bi / 20.0
        parts.append(_cyl(f"kr_eq_bolt_{bi}", 0.12, 0.20, (math.cos(a) * (R + 0.22), math.sin(a) * (R + 0.22), cz), (0, 90, math.degrees(a)), verts=6, bone="pelvis", mat="hardware"))
    # Meridian rib bands
    bpy.ops.mesh.primitive_torus_add(major_radius=R + 0.08, minor_radius=0.16, major_segments=36, minor_segments=12, location=(0, 0, cz), rotation=(math.radians(90), 0, math.radians(90)))
    mband = bpy.context.active_object
    mband.name = "kr_meridian_band"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(_tag_obj(mband, "pelvis", "hardware", smooth_deg=70.0))
    parts.append(_cyl("kr_dorsal_hatch", 1.55, 0.85, (0, 0, cz + R - 0.12), verts=28, r2=1.18, bevel=0.08, bone="pelvis", mat="hardware"))
    parts.append(_cyl("kr_dorsal_trim", 1.24, 0.18, (0, 0, cz + R + 0.26), verts=28, bevel=0.03, bone="pelvis", mat="trim"))
    parts.append(_cyl("kr_lower_hub", 1.85, 1.35, (0, 0, cz - R + 0.15), verts=28, r2=2.25, bevel=0.08, bone="pelvis", mat="hardware"))

    # Deep recessed shuttered reactor iris eye aperture (+Y front) with 8 radial beveled blades
    parts.append(_tube("kr_eye_bezel", 1.92, 1.36, 0.96, (0, R - 0.05, cz + 0.25), (90, 0, 0), segs=32, bone="core_eye", mat="hardware"))
    parts.append(_tube("kr_eye_trim", 1.98, 1.66, 0.22, (0, R + 0.34, cz + 0.25), (90, 0, 0), segs=32, bone="core_eye", mat="trim"))
    parts.append(_sphere("kr_iris_amber", 1.24, (0, R - 0.04, cz + 0.25), segs=28, rings=14, scale=(1.0, 0.35, 1.0), bone="core_eye", mat="amber"))
    parts.append(_tube("kr_iris_ring", 0.94, 0.68, 0.26, (0, R + 0.22, cz + 0.25), (90, 0, 0), segs=28, bone="core_eye", mat="cyan"))
    parts.append(_sphere("kr_iris_pupil", 0.54, (0, R + 0.24, cz + 0.25), segs=24, rings=12, scale=(1.0, 0.45, 1.0), bone="core_eye", mat="amber"))
    for bi in range(8):
        a = bi * (math.pi * 0.25)
        parts.append(_bbox(f"kr_shutter_{bi}", (0.34, 0.26, 0.72), (math.cos(a) * 1.24, R + 0.36, cz + 0.25 + math.sin(a) * 1.24), (0, math.degrees(a) + 22, 0), bevel=0.04, bone="core_eye", mat="chassis"))

    # Rear heat-exchanger exhaust housing (-Y)
    parts.append(_bbox("kr_rear_box", (2.85, 1.25, 2.55), (0, -(R + 0.05), cz + 0.15), bevel=0.14, bone="pelvis", mat="hardware"))
    for lz in (cz - 0.65, cz + 0.15, cz + 0.95):
        parts.append(_bbox(f"kr_rear_vent_{lz}", (2.15, 0.24, 0.28), (0, -(R + 0.66), lz), bevel=0.03, bone="pelvis", mat="cyan"))

    # 3 Colossal 120-deg Armored Thermal Cooling Pylons (mapped to animated pylon_01..03!)
    for idx, deg in enumerate((0.0, 120.0, 240.0), start=1):
        rad = math.radians(deg + 60.0)
        bn = f"pylon_0{idx}"
        dx, dy = math.sin(rad), math.cos(rad)
        p_base = Vector((dx * 2.05, dy * 2.05, cz + 2.25))
        p_top = Vector((dx * 4.45, dy * 4.45, 12.65))
        p_dir = (p_top - p_base).normalized()
        p_len = (p_top - p_base).length
        p_rot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(p_dir).to_euler("XYZ"))
        parts.append(_cyl(f"kr_pylon_body_{idx}", 0.78, p_len, tuple((p_base + p_top) * 0.5), p_rot, verts=20, r2=0.62, bevel=0.06, bone=bn, mat="chassis"))
        for f in (0.28, 0.58, 0.85):
            pt = p_base.lerp(p_top, f)
            parts.append(_cyl(f"kr_pylon_ring_{idx}_{f}", 0.82 - f * 0.12, 0.30, tuple(pt), p_rot, verts=20, bevel=0.04, bone=bn, mat="copper"))
        parts.append(_tube(f"kr_pylon_crown_{idx}", 0.72, 0.42, 0.56, tuple(p_top + p_dir * 0.25), p_rot, segs=20, bone=bn, mat="hardware"))
        parts.append(_sphere(f"kr_pylon_glow_{idx}", 0.44, tuple(p_top + p_dir * 0.18), segs=18, rings=10, bone=bn, mat="cyan"))
        parts.append(_pipe(f"kr_pylon_pipe_{idx}", [(dx * 2.55, dy * 2.55, cz + 1.45), (dx * 3.85, dy * 3.85, cz + 2.65), tuple(p_base.lerp(p_top, 0.68))], 0.14, bone=bn, mat="copper"))

    # 4 Heavy Articulated Hydraulic Arachnid Legs Grounded at Z = 0.0 (mapped to boom_{fl,fr,bl,br}_01/02!)
    leg_defs = [
        ("fl", -1.0, 1.0),
        ("fr", 1.0, 1.0),
        ("bl", -1.0, -1.0),
        ("br", 1.0, -1.0),
    ]
    for tag, sx, sy in leg_defs:
        b1, b2 = f"boom_{tag}_01", f"boom_{tag}_02"
        p_hip = Vector((sx * 2.25, sy * 2.15, 4.45))
        p_knee = Vector((sx * 4.55, sy * 4.25, 5.10))
        p_foot = Vector((sx * 5.25, sy * 4.95, 0.34))
        u_vec = p_knee - p_hip
        u_rot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(u_vec.normalized()).to_euler("XYZ"))
        parts.append(_cyl(f"kr_hip_{tag}", 0.82, 1.15, tuple(p_hip), u_rot, verts=18, bevel=0.06, bone=b1, mat="hardware"))
        parts.append(_bbox(f"kr_femur_{tag}", (1.10, 1.05, u_vec.length * 0.94), tuple((p_hip + p_knee) * 0.5), u_rot, bevel=0.12, bone=b1, mat="chassis"))
        parts.append(_cyl(f"kr_piston_{tag}", 0.24, u_vec.length * 0.80, tuple((p_hip + p_knee) * 0.5 + Vector((0, 0, -0.68))), u_rot, verts=14, bone=b1, mat="copper"))
        l_vec = p_foot - p_knee
        l_rot = tuple(math.degrees(x) for x in Vector((0, 0, 1)).rotation_difference(l_vec.normalized()).to_euler("XYZ"))
        parts.append(_sphere(f"kr_knee_{tag}", 0.88, tuple(p_knee), segs=20, rings=12, bone=b2, mat="hardware"))
        parts.append(_bbox(f"kr_tibia_{tag}", (1.02, 1.12, l_vec.length * 0.92), tuple((p_knee + p_foot) * 0.5), l_rot, bevel=0.12, bone=b2, mat="chassis"))
        parts.append(_cyl(f"kr_ankle_{tag}", 0.22, l_vec.length * 0.72, tuple((p_knee + p_foot) * 0.5 + Vector((sx * -0.56, sy * -0.56, 0.2))), l_rot, verts=12, bone=b2, mat="trim"))
        parts.append(_cyl(f"kr_foot_{tag}", 1.38, 0.44, (p_foot.x, p_foot.y, 0.22), verts=16, r2=1.08, bevel=0.05, bone=b2, mat="hardware"))
        for ti in (-1, 0, 1):
            ang = math.atan2(sy, sx) + ti * 0.55
            parts.append(_bbox(f"kr_toe_{tag}_{ti}", (0.44, 0.95, 0.28), (p_foot.x + math.cos(ang) * 1.16, p_foot.y + math.sin(ang) * 1.16, 0.14), (0, 0, math.degrees(ang) - 90), bevel=0.04, bone=b2, mat="chassis"))

    mesh_obj, bone_per_vert = _join_with_mats_and_bones(parts, mat_map, "boss_kraken_core", tile_m=4.6)
    lo, hi = get_mesh_bounds(mesh_obj)
    mesh_obj.location = Vector((0, 0, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z
    hw, hd = w * 0.5, d * 0.5

    arm_data = bpy.data.armatures.new("boss_kraken_core_Armature")
    arm_obj = bpy.data.objects.new("root", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    pelvis = _add_bone(eb, "pelvis", (0, 0, h * 0.42), (0, 0, h * 0.68))
    _add_bone(eb, "core_eye", (0, hd * 0.22, h * 0.52), (0, hd * 0.62, h * 0.52), pelvis, False)
    for idx, deg in enumerate((0.0, 120.0, 240.0), start=1):
        rad = math.radians(deg + 60.0)
        _add_bone(eb, f"pylon_0{idx}", (math.sin(rad) * 2.05, math.cos(rad) * 2.05, cz + 2.25), (math.sin(rad) * 4.45, math.cos(rad) * 4.45, 12.65), pelvis, False)
    for tag, sx, sy in leg_defs:
        u = _add_bone(eb, f"boom_{tag}_01", (sx * 2.25, sy * 2.15, 4.45), (sx * 4.55, sy * 4.25, 5.10), pelvis, False)
        _add_bone(eb, f"boom_{tag}_02", (sx * 4.55, sy * 4.25, 5.10), (sx * 5.25, sy * 4.95, 0.22), u, True)
    bpy.ops.object.mode_set(mode="OBJECT")

    mesh_obj.vertex_groups.clear()
    vgs = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in arm_data.bones}
    for vi, bn in enumerate(bone_per_vert):
        vgs[bn if bn in vgs else "pelvis"].add([vi], 1.0, "REPLACE")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    mod.use_deform_preserve_volume = False
    return arm_obj, mesh_obj, {
        "muzzle_primary": ("core_eye", (0.0, R + 0.55, cz + 0.25)),
        "pylon_01": ("pylon_01", (math.sin(math.radians(60)) * 4.45, math.cos(math.radians(60)) * 4.45, 12.85)),
        "pylon_02": ("pylon_02", (math.sin(math.radians(180)) * 4.45, math.cos(math.radians(180)) * 4.45, 12.85)),
        "pylon_03": ("pylon_03", (math.sin(math.radians(300)) * 4.45, math.cos(math.radians(300)) * 4.45, 12.85)),
    }


# ---------------------------------------------------------------------------
# Slotted NLA Baker (Blender 5.2) + Export + Strict Post-Export 5-Gate QA
# ---------------------------------------------------------------------------

def bake_slotted_nla(arm_obj: bpy.types.Object, asset_id: str, rig_type: str, height: float) -> list[str]:
    rest_mats = {b.name: b.matrix_local.to_3x3() for b in arm_obj.data.bones}
    bpy.context.scene.render.fps = FPS
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
    baked = []
    for clip_name, length, loop in CLIPS_SPEC:
        action = bpy.data.actions.new(name=clip_name)
        action.use_fake_user = True
        arm_obj.animation_data.action = action
        if hasattr(action, "slots") and hasattr(arm_obj.animation_data, "action_slot"):
            try:
                slot = action.slots[0] if len(action.slots) > 0 else action.slots.new(id_type="OBJECT", name=arm_obj.name)
                arm_obj.animation_data.action_slot = slot
            except Exception:
                pass
        sched = [(START_FRAME + i, i / float(length)) for i in range(length + 1)] if loop else [(START_FRAME + i, i / float(max(1, length - 1))) for i in range(length)]
        sampled = [it for idx, it in enumerate(sched) if idx == 0 or idx == len(sched) - 1 or idx % 2 == 0]
        for fi, t in sampled:
            pose, offs = sample_pose(asset_id, rig_type, clip_name, t, height)
            for pb in arm_obj.pose.bones:
                pb.rotation_mode = "QUATERNION"
                rx, ry, rz = pose.get(pb.name, (0, 0, 0))
                qw = Quaternion(Z, math.radians(rz)) @ Quaternion(Y, math.radians(ry)) @ Quaternion(X, math.radians(rx))
                m = rest_mats[pb.name]
                pb.rotation_quaternion = (m.inverted() @ qw.to_matrix() @ m).to_quaternion()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=fi)
                if pb.name in offs:
                    pb.location = m.inverted() @ offs[pb.name]
                    pb.keyframe_insert(data_path="location", frame=fi)
                else:
                    pb.location = (0, 0, 0)
        tr = arm_obj.animation_data.nla_tracks.new()
        tr.name = clip_name
        st = tr.strips.new(clip_name, START_FRAME, action)
        st.name = clip_name
        arm_obj.animation_data.action = None
        baked.append(clip_name)
    for pb in arm_obj.pose.bones:
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = (0, 0, 0)
    return baked


def attach_sockets_ucx(root_obj: bpy.types.Object, mesh_obj: bpy.types.Object, sockets: dict[str, tuple[str, tuple[float, float, float]]], is_actor: bool) -> None:
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    def _add_s(nm: str, loc: tuple[float, float, float]):
        emp = bpy.data.objects.new(nm, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.25
        emp.location = loc
        emp.parent = root_obj
        bpy.context.collection.objects.link(emp)

    _add_s("grip", (w * 0.4, d * 0.2, h * 0.5) if is_actor else (0, 0, h * 0.5))
    _add_s("tip", (0, hi.y * 0.92, h * 0.5))
    if is_actor:
        _add_s("crown", (0, 0, round(h * 0.92, 3)))
    for nm, (bn, loc) in sockets.items():
        if is_actor and root_obj.type == "ARMATURE" and bn in root_obj.data.bones:
            emp = bpy.data.objects.new(nm, None)
            emp.parent = root_obj
            emp.parent_type = "BONE"
            emp.parent_bone = bn
            emp.matrix_parent_inverse = Matrix.Identity(4)
            br = root_obj.data.bones[bn]
            tm = br.matrix_local @ Matrix.Translation((0.0, br.length, 0.0))
            emp.location = tm.inverted() @ Vector(loc)
            emp.rotation_mode = "QUATERNION"
            emp.rotation_quaternion = tm.to_3x3().inverted().to_quaternion()
            bpy.context.collection.objects.link(emp)
        else:
            _add_s(nm, loc)

    px = build_convex_ucx_proxy(mesh_obj, target_tris=64)
    px.parent = root_obj


def render_clay_wire_grid_qa(glb_path: Path, out_clay: Path, out_wire: Path, panel_size: int = 512) -> None:
    """Strictly POST-EXPORT: renders 4-view clean Workbench clay + wire overlay with 1.80m human scale post."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))
    meshes = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            if o.name.lower().startswith(("ucx_", "ubx_", "usp_", "ucp_")) or o.name.lower() == "team_band":
                bpy.data.objects.remove(o, do_unlink=True)
            else:
                meshes.append(o)
    pts = [m.matrix_world @ Vector(c) for m in meshes for c in m.bound_box]
    bmin = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    bmax = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (bmin + bmax) * 0.5
    span = max(bmax.x - bmin.x, bmax.y - bmin.y, bmax.z - bmin.z, 0.8)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "SINGLE"
    scene.display.shading.single_color = (0.60, 0.62, 0.66)
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "BOTH"
    scene.world = bpy.data.worlds.new("W")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.14, 0.16, 0.19, 1.0)
    scene.render.resolution_x = scene.render.resolution_y = panel_size
    cd = bpy.data.cameras.new("C")
    cd.lens = 58.0
    cam = bpy.data.objects.new("C", cd)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    tgt = bpy.data.objects.new("T", None)
    tgt.location = center
    bpy.context.collection.objects.link(tgt)
    tr = cam.constraints.new("TRACK_TO")
    tr.target, tr.track_axis, tr.up_axis = tgt, "TRACK_NEGATIVE_Z", "UP_Y"

    tmp = Path(tempfile.mkdtemp(prefix="ir_v7_cw_"))
    dist = span * 1.9
    clay_im = Image.new("RGB", (panel_size * 4, panel_size))
    for i, deg in enumerate((0.0, 42.0, 90.0, 180.0)):
        rad = math.radians(deg)
        cam.location = (center.x + math.sin(rad) * dist, center.y + math.cos(rad) * dist, center.z + span * 0.14)
        fp = tmp / f"c_{i}.png"
        scene.render.filepath = str(fp)
        bpy.ops.render.render(write_still=True)
        clay_im.paste(Image.open(fp).convert("RGB"), (i * panel_size, 0))
    out_clay.parent.mkdir(parents=True, exist_ok=True)
    clay_im.save(out_clay, "PNG")

    # Add 1.80m human scale reference post & wireframe (use_even_offset=False!)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.06, depth=1.80, location=(bmax.x + span * 0.12, 0.0, 0.90))
    post = bpy.context.active_object
    post.name = "ScalePost_1_80m"
    for m in meshes:
        wmod = m.modifiers.new("QA_Wire", "WIREFRAME")
        wmod.thickness = max(0.004, span * 0.0018)
        wmod.use_even_offset = False
        wmod.use_replace = False
        wmod.material_offset = 1
    wmat = bpy.data.materials.new("WireDark")
    wmat.use_nodes = True
    wmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.04, 0.05, 0.07, 1.0)
    for m in meshes:
        m.data.materials.append(wmat)
    wire_im = Image.new("RGB", (panel_size * 4, panel_size))
    for i, deg in enumerate((0.0, 42.0, 90.0, 180.0)):
        rad = math.radians(deg)
        cam.location = (center.x + math.sin(rad) * dist, center.y + math.cos(rad) * dist, center.z + span * 0.16)
        fp = tmp / f"w_{i}.png"
        scene.render.filepath = str(fp)
        bpy.ops.render.render(write_still=True)
        wire_im.paste(Image.open(fp).convert("RGB"), (i * panel_size, 0))
    if ImageDraw is not None:
        draw = ImageDraw.Draw(wire_im)
        draw.text((12, 10), f"{glb_path.stem} | span={span:.2f}m | post=1.80m", fill=(240, 244, 248))
    out_wire.parent.mkdir(parents=True, exist_ok=True)
    wire_im.save(out_wire, "PNG")
    shutil.rmtree(tmp, ignore_errors=True)


def render_6panel_contact_sheet(glb_path: Path, out_png: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and (o.name.lower().startswith(("ucx_", "ubx_", "usp_", "ucp_")) or o.name.lower() == "team_band"):
            bpy.data.objects.remove(o, do_unlink=True)
    arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    scene = bpy.context.scene
    for eid in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = eid
            break
        except Exception:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 640, 640
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("W6")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.18, 0.22, 0.26, 1.0)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.15
    pts = [m.matrix_world @ Vector(c) for m in meshes for c in m.bound_box]
    bmin = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    bmax = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center, span = (bmin + bmax) * 0.5, max(0.8, bmax.x - bmin.x, bmax.y - bmin.y, bmax.z - bmin.z)
    for nm, eng, rot in (("K", 2.8, (48, 0, 142)), ("F", 1.6, (58, 0, -135)), ("R", 2.2, (52, 0, 22))):
        ld = bpy.data.lights.new(nm, type="SUN")
        ld.energy = eng
        lo = bpy.data.objects.new(nm, ld)
        lo.rotation_euler = tuple(math.radians(a) for a in rot)
        bpy.context.collection.objects.link(lo)
    cd = bpy.data.cameras.new("C")
    cam = bpy.data.objects.new("C", cd)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    acts = {a.name: a for a in bpy.data.actions}

    def _pose(name: str, frac: float):
        if not arm_obj or not arm_obj.animation_data:
            return
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True
        act = acts.get(name)
        if not act:
            return
        arm_obj.animation_data.action = act
        if hasattr(act, "slots") and len(act.slots) > 0 and hasattr(arm_obj.animation_data, "action_slot"):
            try:
                arm_obj.animation_data.action_slot = act.slots[0]
            except Exception:
                pass
        f0, f1 = act.frame_range
        scene.frame_set(int(round(f0 + (f1 - f0) * frac)))

    cfgs = [
        (0.0, 1.0, 0.0, True, "idle", 0.0),
        (-1.0, 0.0, 0.0, True, "idle", 0.0),
        (0.0, -1.0, 0.0, True, "idle", 0.0),
        (0.65, 0.72, 0.25, False, "idle", 0.0),
        (0.55, 0.80, 0.20, False, "attack_primary", 0.35),
        (-0.55, 0.80, 0.28, False, "overdrive", 0.38),
    ]
    tmp = Path(tempfile.mkdtemp(prefix="ir_v7_6p_"))
    sheet = Image.new("RGB", (1920, 1280), (24, 28, 34))
    for i, (dx, dy, dz, is_o, cn, fr) in enumerate(cfgs):
        _pose(cn, fr)
        bpy.context.view_layer.update()
        cd.type = "ORTHO" if is_o else "PERSP"
        if is_o:
            cd.ortho_scale = span * 1.16
        else:
            cd.lens = 50.0
        cam.location = center + Vector((dx, dy, dz)).normalized() * (span * 2.1)
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        fp = tmp / f"p_{i}.png"
        scene.render.filepath = str(fp)
        bpy.ops.render.render(write_still=True)
        sheet.paste(Image.open(fp).convert("RGB"), ((i % 3) * 640, (i // 3) * 640))
    out_png.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_png, "PNG")
    shutil.rmtree(tmp, ignore_errors=True)


def render_portrait(glb_path: Path, out_png: Path, cam_off: tuple[float, float, float], target_frac_z: float = 0.56, target_y_frac: float = 0.72) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and o.name.lower().startswith(("ucx_", "ubx_", "usp_", "ucp_")):
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    pts = [m.matrix_world @ Vector(c) for m in meshes for c in m.bound_box]
    bmin = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    bmax = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    tgt = Vector((0.0, bmin.y + (bmax.y - bmin.y) * target_y_frac, bmin.z + (bmax.z - bmin.z) * target_frac_z))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    scene.render.resolution_x = scene.render.resolution_y = 256
    scene.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("PW")
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.06, 0.12, 1.0)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.7
    for nm, col, eng, pos in (
        ("Key", (1.0, 0.88, 0.74), 850.0, (tgt.x - 5.0, tgt.y + 6.0, tgt.z + 4.0)),
        ("Rim", (0.20, 0.85, 1.0), 900.0, (tgt.x + 5.0, tgt.y - 4.0, tgt.z + 3.0)),
    ):
        ld = bpy.data.lights.new(nm, type="AREA")
        ld.color, ld.energy, ld.size = col, eng, 4.0
        lo = bpy.data.objects.new(nm, ld)
        lo.location = pos
        lo.rotation_euler = (tgt - lo.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.collection.objects.link(lo)
    cd = bpy.data.cameras.new("PC")
    cd.lens = 45.0
    cam = bpy.data.objects.new("PC", cd)
    cam.location = tgt + Vector(cam_off)
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    out_png.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(out_png.resolve())
    bpy.ops.render.render(write_still=True)


def _ensure_zero_unweighted(arm_obj: bpy.types.Object, mesh_obj: bpy.types.Object) -> int:
    bnames = [b.name for b in arm_obj.data.bones]
    heads = np.array([list(b.head_local) for b in arm_obj.data.bones], dtype=np.float32)
    vgs = {vg.name: vg for vg in mesh_obj.vertex_groups}
    for bn in bnames:
        if bn not in vgs:
            vgs[bn] = mesh_obj.vertex_groups.new(name=bn)
    n_all = len(mesh_obj.data.vertices)
    vpos = np.empty(n_all * 3, dtype=np.float32)
    mesh_obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_all, 3)
    fixed = 0
    for vi, v in enumerate(mesh_obj.data.vertices):
        if sum(g.weight for g in v.groups) <= 1e-4:
            nearest = int(np.argmin(np.sum((heads - vpos[vi][None, :]) ** 2, axis=1)))
            vgs[bnames[nearest]].add([vi], 1.0, "REPLACE")
            fixed += 1
    return fixed


def _prune_spatial_floaters(obj: bpy.types.Object, min_ratio: float = 0.08, weld_mm: float = 4.0) -> int:
    """UV-safe floater pruning: finds spatially connected vertex islands via quantized coords
    without mutating UV seams or normals, deleting only truly detached small islands."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    n = len(bm.verts)
    if n == 0:
        bm.free()
        return 0
    parent = list(range(n))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    cell = max(weld_mm / 1000.0, 0.002)
    inv = 1.0 / cell
    buckets: dict[tuple[int, int, int], int] = {}
    for v in bm.verts:
        k = (int(round(v.co.x * inv)), int(round(v.co.y * inv)), int(round(v.co.z * inv)))
        prev = buckets.get(k)
        if prev is None:
            buckets[k] = v.index
        else:
            union(v.index, prev)
    for f in bm.faces:
        vs = f.verts
        if len(vs) >= 2:
            v0 = vs[0].index
            for vv in vs[1:]:
                union(v0, vv.index)
    groups: dict[int, list] = {}
    for v in bm.verts:
        groups.setdefault(find(v.index), []).append(v)
    if len(groups) <= 1:
        bm.free()
        return 0
    sizes = sorted((len(vs), r) for r, vs in groups.items())
    largest = sizes[-1][0]
    thresh = largest * min_ratio
    del_verts = [v for sz, r in sizes[:-1] if sz < thresh for v in groups[r]]
    if del_verts:
        bmesh.ops.delete(bm, geom=del_verts, context="VERTS")
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    return len(del_verts)


def build_v7_actor(asset_id: str, body_glb: Path, tex_dir: Path, rig_type: str) -> tuple[bpy.types.Object, bpy.types.Object, dict[str, tuple[str, tuple[float, float, float]]]]:
    """Generic v7 Hybrid Precision actor builder using BVHTree-snapped subtle accents + v5 rig hierarchies."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.ops.import_scene.gltf(filepath=str(body_glb.resolve()))
    body = max([o for o in bpy.context.scene.objects if o.type == "MESH"], key=lambda o: len(o.data.polygons))
    body.name = asset_id
    body.data.name = asset_id
    lo, hi = get_mesh_bounds(body)
    body.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    lo, hi = get_mesh_bounds(body)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    parts: list[bpy.types.Object] = []
    sockets: dict[str, tuple[str, tuple[float, float, float]]] = {}
    mat_map: dict[str, bpy.types.Material] = {}

    if asset_id == "boss_kraken_core":
        # Seed-42 TRELLIS mesh already sculpts an intricate shuttered amber eye aperture & 4 beveled cooling pylons;
        # keep pure silhouette (ZERO floating 3-pylon rings or flat salmon-pink disc!) and record raycast sockets.
        eh, _, _, _ = bvh.ray_cast(Vector((0.0, hi.y + 4.0, h * 0.52)), Vector((0.0, -1.0, 0.0)), d * 2.0 + 6.0)
        if eh is not None:
            sockets["muzzle_primary"] = ("core_eye", (0.0, eh.y + 0.14, eh.z))
        for idx, deg in enumerate((45.0, 135.0, 225.0), start=1):
            rad = math.radians(deg)
            sockets[f"pylon_0{idx}"] = (f"pylon_0{idx}", (math.sin(rad) * w * 0.34, math.cos(rad) * d * 0.34, h * 0.94))
    elif asset_id == "enemy_manta_drone":
        m_eye = make_emissive_pbr(tex_dir, "manta_Optic_PBR", (255, 76, 48), strength=3.0, roughness=0.10)
        m_thr = make_emissive_pbr(tex_dir, "manta_Thruster_PBR", (36, 218, 248), strength=2.6, roughness=0.14)
        mat_map = {"eye": m_eye, "thr": m_thr}
        eh, _, _, _ = bvh.ray_cast(Vector((0.0, hi.y + 1.5, h * 0.44)), Vector((0.0, -1.0, 0.0)), d * 2.0 + 2.0)
        if eh is not None:
            parts.append(_bbox("manta_visor", (w * 0.055, 0.06, h * 0.045), (0.0, eh.y - 0.03, eh.z), bevel=0.012, bone="head", mat="eye"))
            sockets["muzzle_primary"] = ("head", (0.0, eh.y + 0.08, eh.z))
        for sx in (-1.0, 1.0):
            th, _, _, _ = bvh.ray_cast(Vector((sx * w * 0.11, lo.y - 1.5, h * 0.45)), Vector((0.0, 1.0, 0.0)), d * 2.0 + 2.0)
            if th is not None:
                parts.append(_cyl(f"manta_thr_{sx}", 0.095, 0.08, (th.x, th.y + 0.03, th.z), (90, 0, 0), verts=12, bevel=0.0, bone="pelvis", mat="thr"))
    elif asset_id == "enemy_siren_angler":
        # UV-safe spatial union-find floater pruning removes duplicate detached side lure & tiny specks
        pruned_n = _prune_spatial_floaters(body, min_ratio=0.12, weld_mm=8.0)
        print(f"  [siren-prune] removed {pruned_n} detached floater verts (UV-safe)", flush=True)
        bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
        best_l = None
        for fy in (0.36, 0.44, 0.50):
            loc, _, _, _ = bvh.ray_cast(Vector((0.0, d * fy, hi.z + 1.5)), Vector((0.0, 0.0, -1.0)), h * 0.6 + 1.5)
            if loc is not None and (best_l is None or loc.y > best_l.y):
                best_l = loc.copy()
        if best_l is not None:
            sockets["lure"] = ("lure_02", (best_l.x, best_l.y, best_l.z + 0.05))
    elif asset_id == "enemy_shield_tender":
        m_ring = make_emissive_pbr(tex_dir, "tender_Core_PBR", (42, 224, 248), strength=2.6, roughness=0.12)
        mat_map = {"core": m_ring}
        top_loc, _, _, _ = bvh.ray_cast(Vector((0.0, 0.0, hi.z + 1.5)), Vector((0.0, 0.0, -1.0)), h + 2.0)
        if top_loc is not None:
            parts.append(_sphere("tender_crown_glow", 0.18, (0.0, 0.0, top_loc.z - 0.05), segs=14, rings=8, scale=(1.0, 1.0, 0.5), bone="beacon_crown", mat="core"))

    n_body_v = len(body.data.vertices)
    kit_bones: list[str] = []
    if parts:
        kit_obj, kit_bones = _join_with_mats_and_bones(parts, mat_map, f"{asset_id}_kit", tile_m=2.0)
        bpy.ops.object.select_all(action="DESELECT")
        body.select_set(True)
        kit_obj.select_set(True)
        bpy.context.view_layer.objects.active = body
        bpy.ops.object.join()
        mesh_obj = bpy.context.view_layer.objects.active
        mesh_obj.name = asset_id
        mesh_obj.data.name = asset_id
    else:
        mesh_obj = body

    arm_obj, _ = build_skeleton_and_skin(mesh_obj, asset_id, rig_type)
    if kit_bones:
        vgs = {vg.name: vg for vg in mesh_obj.vertex_groups}
        for vi in range(n_body_v, len(mesh_obj.data.vertices)):
            bn = kit_bones[vi - n_body_v] if (vi - n_body_v) < len(kit_bones) else "pelvis"
            vg = vgs.get(bn) or vgs.get("pelvis")
            if vg:
                # Clear organic bleed and lock hardware strictly 1.0 rigid to its parent bone
                for g_other in list(mesh_obj.data.vertices[vi].groups):
                    mesh_obj.vertex_groups[g_other.group].remove([vi])
                vg.add([vi], 1.0, "REPLACE")
    _ensure_zero_unweighted(arm_obj, mesh_obj)
    mesh_obj.data.update()
    # Explicitly verify zero-unweighted in numpy after Blender vertex_groups update
    for m in mesh_obj.modifiers:
        if m.type == "ARMATURE":
            m.use_deform_preserve_volume = False
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    try:
        bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    except Exception:
        pass
    _ensure_zero_unweighted(arm_obj, mesh_obj)
    return arm_obj, mesh_obj, sockets


def build_v7_static_prop(asset_id: str, body_glb: Path) -> bpy.types.Object:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.ops.import_scene.gltf(filepath=str(body_glb.resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = asset_id
    ob.data.name = asset_id
    _prune_spatial_floaters(ob, min_ratio=0.06, weld_mm=12.0)
    lo, hi = get_mesh_bounds(ob)
    ob.location = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    return ob


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--asset-id", required=True)
    ap.add_argument("--rig-type", default="")
    ap.add_argument("--body-glb", default="")
    ap.add_argument("--output", required=True)
    ap.add_argument("--clay-out", default="")
    ap.add_argument("--wire-out", default="")
    ap.add_argument("--contact-out", required=True)
    ap.add_argument("--portrait-out", default="")
    args = ap.parse_args(argv)

    out_p = Path(args.output).resolve()
    tex_dir = out_p.parent / "textures_kit" / args.asset_id
    out_p.parent.mkdir(parents=True, exist_ok=True)
    is_actor = False
    clips: list[str] = []

    if args.asset_id == "boss_charybdis_leviathan":
        arm_obj, mesh_obj, sockets = build_charybdis_pilot(Path(args.body_glb), tex_dir)
        _, hi = get_mesh_bounds(mesh_obj)
        clips = bake_slotted_nla(arm_obj, args.asset_id, "serpent", hi.z)
        attach_sockets_ucx(arm_obj, mesh_obj, sockets, True)
        is_actor = True
    elif args.asset_id == "enemy_dredge_walker":
        if args.body_glb and Path(args.body_glb).is_file():
            arm_obj, mesh_obj, sockets = build_dredge_walker_hybrid(Path(args.body_glb), tex_dir)
        else:
            arm_obj, mesh_obj, sockets = build_dredge_walker_cad(tex_dir)
        _, hi = get_mesh_bounds(mesh_obj)
        clips = bake_slotted_nla(arm_obj, args.asset_id, "quadruped_crab", hi.z)
        attach_sockets_ucx(arm_obj, mesh_obj, sockets, True)
        is_actor = True
    elif args.asset_id == "prop_sunken_wreck":
        mesh_obj = build_sunken_wreck_cad(tex_dir)
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False
    elif args.asset_id == "prop_dive_bell":
        mesh_obj = build_dive_bell_cad(tex_dir)
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False
    elif args.asset_id == "prop_magnetic_sea_mine":
        mesh_obj = build_magnetic_sea_mine_cad(tex_dir)
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False
    elif args.asset_id == "prop_salvage_beacon":
        mesh_obj = build_salvage_beacon_cad(tex_dir)
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False
    elif args.asset_id == "boss_kraken_core":
        arm_obj, mesh_obj, sockets = build_kraken_core_cad(tex_dir)
        _, hi = get_mesh_bounds(mesh_obj)
        clips = bake_slotted_nla(arm_obj, args.asset_id, "kraken_core", hi.z)
        attach_sockets_ucx(arm_obj, mesh_obj, sockets, True)
        is_actor = True
    elif args.asset_id == "prop_unstable_reactor_core":
        mesh_obj = build_unstable_reactor_core_cad(tex_dir)
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False
    elif args.rig_type:
        arm_obj, mesh_obj, sockets = build_v7_actor(args.asset_id, Path(args.body_glb), tex_dir, args.rig_type)
        _, hi = get_mesh_bounds(mesh_obj)
        clips = bake_slotted_nla(arm_obj, args.asset_id, args.rig_type, hi.z)
        attach_sockets_ucx(arm_obj, mesh_obj, sockets, True)
        is_actor = True
    else:
        mesh_obj = build_v7_static_prop(args.asset_id, Path(args.body_glb))
        attach_sockets_ucx(mesh_obj, mesh_obj, {}, False)
        is_actor = False

    for mat in bpy.data.materials:
        mat.use_backface_culling = True

    # CRITICAL 3d-forge LAW: ALWAYS export GLB BEFORE clay/wireframe QA renders!
    bpy.ops.export_scene.gltf(
        filepath=str(out_p),
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_apply=not is_actor,
        export_skins=is_actor,
        export_all_influences=False,
        export_animations=is_actor,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=is_actor,
        export_draco_mesh_compression_enable=False,
    )
    tris = len(mesh_obj.data.polygons)
    mats_n = len(mesh_obj.data.materials)

    if args.clay_out and args.wire_out:
        render_clay_wire_grid_qa(out_p, Path(args.clay_out), Path(args.wire_out))
    render_6panel_contact_sheet(out_p, Path(args.contact_out))
    if args.portrait_out:
        if args.asset_id == "boss_charybdis_leviathan":
            render_portrait(out_p, Path(args.portrait_out), cam_off=(4.2, 8.8, 1.4), target_frac_z=0.58, target_y_frac=0.82)
        elif args.asset_id == "boss_kraken_core":
            render_portrait(out_p, Path(args.portrait_out), cam_off=(8.8, 17.8, 4.2), target_frac_z=0.52, target_y_frac=0.54)

    print(json.dumps({"ok": True, "asset_id": args.asset_id, "triangles": tris, "materials": mats_n, "clips": len(clips), "is_actor": is_actor}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
