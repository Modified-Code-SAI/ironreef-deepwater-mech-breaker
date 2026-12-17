#!/usr/bin/env python3
"""Ironreef: Deepwater Mech-Breaker — Blender 5.2 Neural 3D Roster Forge.

Processes raw Hunyuan3D-2 / Hunyuan3D-2mv textured `.glb` meshes from `%TEMP%\\ironreef_forge\\raw\\`
into game-ready, Draco-compressed, rigged, animated, socketed `.glb` assets under `assets/models/`
plus untextured 4-angle studio gray-clay QA turntables under `.agents/qa_captures/`.

Usage:
  C:\\GameDev\\apps\\blender\\blender.exe -b --python tools/forge_3d_roster.py -- [--only id1,id2] [--raw-dir path] [--skip-clay]

NEVER saves `.blend` files inside the workspace.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import struct
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

# Import studio helpers from aaa-game skill kit
KIT_DIR = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(KIT_DIR) not in sys.path:
    sys.path.insert(0, str(KIT_DIR))

import blender_asset_kit as kit  # noqa: E402

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
QA_DIR = PROJECT_ROOT / ".agents" / "qa_captures"
DEFAULT_RAW_DIR = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_forge" / "raw"

FPS = 24
START_FRAME = 0

# Exact specification table for all 8 owned models.
# Coordinate convention:
#   Blender: +Z up, +Y forward (which exports to glTF +Y up, -Z forward!).
#   Hunyuan3D-2 raw GLBs import into Blender facing -Y (or rotated); `yaw_deg` aligns front to +Y.
ASSETS: dict[str, dict] = {
    "mech_pelagic_breaker": {
        "rig_type": "biped_mech",
        "scale_mode": "height",
        "target_size": 4.8,
        "target_tris": 15000,
        "min_zx": 0.66,
        "yaw_deg": 180.0,
        "metallic_bias": 0.62,
        "roughness_bias": 0.38,
        "emissive_mode": "cyan_visor",
        "is_character": True,
        "add_team_band": True,
    },
    "mech_hadal_goliath": {
        "rig_type": "biped_mech",
        "scale_mode": "height",
        "target_size": 5.2,
        "target_tris": 15000,
        "min_zx": 0.68,
        "yaw_deg": 180.0,
        "metallic_bias": 0.58,
        "roughness_bias": 0.42,
        "emissive_mode": "amber_core",
        "is_character": True,
        "add_team_band": True,
    },
    "mech_siren_specter": {
        "rig_type": "biped_mech",
        "scale_mode": "height",
        "target_size": 4.5,
        "target_tris": 15000,
        "min_zx": 0.66,
        "yaw_deg": 180.0,
        "metallic_bias": 0.66,
        "roughness_bias": 0.34,
        "emissive_mode": "cyan_visor",
        "is_character": True,
        "add_team_band": True,
    },
    "enemy_manta_drone": {
        "rig_type": "manta",
        "scale_mode": "height",
        "target_size": 2.2,
        "max_width": 5.8,
        "target_tris": 12000,
        "min_zx": 0.68,
        "yaw_deg": 180.0,
        "metallic_bias": 0.60,
        "roughness_bias": 0.36,
        "emissive_mode": "cyan_visor",
        "is_character": True,
        "add_team_band": True,
    },
    "enemy_dredge_walker": {
        "rig_type": "quadruped_crab",
        "scale_mode": "height",
        "target_size": 3.6,
        "target_tris": 14000,
        "min_zx": 0.68,
        "yaw_deg": 180.0,
        "metallic_bias": 0.56,
        "roughness_bias": 0.44,
        "emissive_mode": "amber_core",
        "is_character": True,
        "add_team_band": True,
    },
    "enemy_siren_angler": {
        "rig_type": "biped_angler",
        "scale_mode": "height",
        "target_size": 3.2,
        "target_tris": 14000,
        "min_zx": 0.66,
        "yaw_deg": 180.0,
        "metallic_bias": 0.46,
        "roughness_bias": 0.40,
        "emissive_mode": "cyan_visor",
        "is_character": True,
        "add_team_band": True,
    },
    "boss_charybdis_leviathan": {
        "rig_type": "serpent",
        "scale_mode": "length_y",
        "target_size": 22.0,
        "target_tris": 18000,
        "min_zx": 0.68,
        "yaw_deg": 90.0,
        "metallic_bias": 0.52,
        "roughness_bias": 0.38,
        "emissive_mode": "both",
        "is_character": True,
        "add_team_band": True,
    },
    "prop_harpoon_torpedo": {
        "rig_type": None,
        "scale_mode": "length_y",
        "target_size": 2.4,
        "target_tris": 8500,
        "min_zx": 0.0,
        "yaw_deg": -90.0,
        "metallic_bias": 0.72,
        "roughness_bias": 0.30,
        "emissive_mode": "cyan_visor",
        "is_character": False,
        "add_team_band": False,
    },
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="forge_3d_roster.py")
    p.add_argument("--only", help="comma-separated subset of asset ids")
    p.add_argument("--raw-dir", default=str(DEFAULT_RAW_DIR))
    p.add_argument("--skip-clay", action="store_true")
    p.add_argument("--inspect-raw", action="store_true", help="only print raw bounding boxes and exit")
    p.add_argument("--yaw-override", help="comma-separated id:deg pairs e.g. boss_charybdis_leviathan:-90")
    args = p.parse_args(argv)
    if args.only:
        ids = [x.strip() for x in args.only.split(",") if x.strip()]
        unknown = [x for x in ids if x not in ASSETS]
        if unknown:
            raise SystemExit(f"Unknown asset ids: {unknown}")
        args.ids = ids
    else:
        args.ids = list(ASSETS.keys())
    args.yaw_map = {}
    if args.yaw_override:
        for pair in args.yaw_override.split(","):
            if ":" in pair:
                k, v = pair.split(":", 1)
                args.yaw_map[k.strip()] = float(v.strip())
    return args


def get_mesh_bounds(obj) -> tuple[Vector, Vector]:
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def clean_and_normalize_mesh(
    raw_glb: Path,
    asset_id: str,
    spec: dict,
    yaw_deg: float,
) -> bpy.types.Object:
    """Import raw Hunyuan3D GLB, join, weld, align front to Blender +Y (glTF -Z),
    scale to exact metric dimensions, enforce Z/X volumetric depth, ground min_z = 0,
    and cleanly decimate to target_tris while preserving UVs and textures.
    """
    bpy.ops.import_scene.gltf(filepath=str(raw_glb.resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No MESH objects in {raw_glb}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    for extra in [o for o in list(bpy.context.scene.objects) if o.type != "MESH"]:
        bpy.data.objects.remove(extra, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()

    obj = bpy.context.view_layer.objects.active
    obj.name = f"{asset_id}_mesh"
    obj.data.name = f"{asset_id}_mesh"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Weld tiny duplicates & fix normals
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    # Align front cleanly to Blender +Y (which exports to glTF -Z forward!).
    # MUST switch rotation_mode from glTF's QUATERNION to XYZ before assigning rotation_euler!
    obj.rotation_mode = "XYZ"
    if abs(yaw_deg) > 1e-3:
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Metric scaling
    lo, hi = get_mesh_bounds(obj)
    sz = hi - lo
    if spec["scale_mode"] == "length_y":
        cur = max(sz.y, 1e-4)
    else:
        cur = max(sz.z, 1e-4)
    scale_f = float(spec["target_size"]) / cur
    obj.scale = (scale_f, scale_f, scale_f)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Optional max_width cap (e.g. wide manta wingspan vs 2.2m height)
    max_w = float(spec.get("max_width", 0.0))
    if max_w > 0.0:
        lo, hi = get_mesh_bounds(obj)
        sz = hi - lo
        if sz.x > max_w:
            fx = max_w / sz.x
            obj.scale = (fx, fx, 1.0)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Enforce volumetric Z/X ratio (Blender Y / X = glTF Z / X)
    lo, hi = get_mesh_bounds(obj)
    sz = hi - lo
    min_zx = float(spec.get("min_zx", 0.0))
    if min_zx > 0.0 and sz.x > 1e-4:
        cur_zx = sz.y / sz.x
        if cur_zx < min_zx:
            boost_y = min_zx / max(cur_zx, 0.1)
            if boost_y <= 1.55:
                obj.scale = (1.0, boost_y, 1.0)
                bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            else:
                target_factor = math.sqrt(boost_y)
                obj.scale = (1.0 / target_factor, target_factor, 1.0)
                bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Re-lock exact target_size along primary axis after Z/X enforcement (e.g. exact 22.0m Leviathan length!)
    lo, hi = get_mesh_bounds(obj)
    sz = hi - lo
    cur_after = max(sz.y if spec["scale_mode"] == "length_y" else sz.z, 1e-4)
    if abs(cur_after - float(spec["target_size"])) / float(spec["target_size"]) > 0.01:
        re_s = float(spec["target_size"]) / cur_after
        obj.scale = (re_s, re_s, re_s)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Center X/Y and ground bottom_center pivot at Z = 0.0
    lo, hi = get_mesh_bounds(obj)
    cx = 0.5 * (lo.x + hi.x)
    cy = 0.5 * (lo.y + hi.y)
    min_z = lo.z
    for v in obj.data.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= min_z
    obj.data.update()

    # Clean decimation to target triangle budget while keeping UVs intact
    obj.data.calc_loop_triangles()
    cur_tris = len(obj.data.loop_triangles)
    target_tris = int(spec["target_tris"])
    if cur_tris > target_tris:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        dec = obj.modifiers.new(name="RosterDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.06, float(target_tris) / float(cur_tris))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Recalculate normals & re-ground exact bottom_center pivot (min_z == 0.0) after decimation
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    lo2, hi2 = get_mesh_bounds(obj)
    cx2 = 0.5 * (lo2.x + hi2.x)
    cy2 = 0.5 * (lo2.y + hi2.y)
    min_z2 = lo2.z
    for v in obj.data.vertices:
        v.co.x -= cx2
        v.co.y -= cy2
        v.co.z -= min_z2
    obj.data.update()

    for poly in obj.data.polygons:
        poly.use_smooth = True

    # Ensure UV layer exists
    if not obj.data.uv_layers:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")

    return obj


def enhance_pbr_textures_1k(obj: bpy.types.Object, asset_id: str, spec: dict) -> None:
    """Resizes packed albedo textures cleanly to 1024x1024, synthesizes crisp 1K ORM
    (Ambient Occlusion / Roughness / Metallic) and Emissive maps for glowing cyan visors
    and molten orange reactor vents, and packs all images into the Blender scene for glTF export.
    """
    if not obj.data.materials:
        mat = kit.make_pbr_material(f"{asset_id}_PBR", "#2B3D52", metallic=0.55, roughness=0.4)
        obj.data.materials.append(mat)

    for mat in obj.data.materials:
        if mat is None or not mat.use_nodes:
            continue
        nt = mat.node_tree
        nodes = nt.nodes
        links = nt.links
        bsdf = nodes.get("Principled BSDF")
        if bsdf is None:
            continue

        # Find base color image node
        alb_node = None
        for nd in nodes:
            if nd.type == "TEX_IMAGE" and nd.image is not None:
                alb_node = nd
                break

        if alb_node is None:
            continue

        img = alb_node.image
        # Resize to crisp 1024x1024 if larger or non-1024
        w, h = img.size[0], img.size[1]
        if w != 1024 or h != 1024:
            img.scale(1024, 1024)
        img.pack()

        w, h = img.size[0], img.size[1]
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        rgba = buf.reshape(h, w, 4)
        rgb = rgba[:, :, :3]

        # Compute luminance and color masks in sRGB/linear proxy
        r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

        # 1. Synthesize 1K ORM map (R=AO, G=Roughness, B=Metallic)
        ao = np.clip(0.55 + 0.65 * np.sqrt(np.clip(luma, 0.0, 1.0)), 0.35, 1.0)
        rough_base = float(spec.get("roughness_bias", 0.38))
        metal_base = float(spec.get("metallic_bias", 0.55))
        # Dark crevices -> rougher & less metallic; bright metallic hull plates -> crisper specular
        rough = np.clip(rough_base + 0.32 * (1.0 - luma) - 0.10 * np.abs(b - r), 0.18, 0.88)
        metal = np.clip(metal_base * np.clip((luma - 0.06) / 0.35, 0.15, 1.0), 0.08, 0.88)

        orm_rgba = np.ones((h, w, 4), dtype=np.float32)
        orm_rgba[:, :, 0] = ao
        orm_rgba[:, :, 1] = rough
        orm_rgba[:, :, 2] = metal

        orm_img = bpy.data.images.new(f"{asset_id}_orm", width=w, height=h, alpha=False)
        orm_img.colorspace_settings.name = "Non-Color"
        orm_img.pixels.foreach_set(orm_rgba.ravel())
        orm_img.pack()

        orm_node = nodes.new("ShaderNodeTexImage")
        orm_node.image = orm_img
        orm_node.location = (-600, -180)
        sep = nodes.new("ShaderNodeSeparateColor")
        sep.location = (-320, -180)
        links.new(orm_node.outputs["Color"], sep.inputs["Color"])
        links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

        gltf_group = bpy.data.node_groups.get("glTF Settings")
        if gltf_group is None:
            gltf_group = bpy.data.node_groups.new("glTF Settings", "ShaderNodeTree")
            gltf_group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        occ_node = nodes.new("ShaderNodeGroup")
        occ_node.node_tree = gltf_group
        occ_node.location = (80, -240)
        links.new(sep.outputs["Red"], occ_node.inputs["Occlusion"])

        # 2. Synthesize 1K Emissive map for glowing cyan visors / bioluminescent fins / molten orange vents
        em_mode = spec.get("emissive_mode", "cyan_visor")
        em_mask = np.zeros((h, w), dtype=np.float32)
        if em_mode in ("cyan_visor", "both"):
            # Bright saturated cyan/aqua pixels
            cyan_m = np.clip((b - r - 0.12) * 3.5, 0.0, 1.0) * np.clip((g - r - 0.06) * 3.5, 0.0, 1.0) * np.clip((b + g - 0.55) * 2.2, 0.0, 1.0)
            em_mask = np.maximum(em_mask, cyan_m)
        if em_mode in ("amber_core", "both"):
            # Bright fiery orange/amber core vents & energy shields
            amber_m = np.clip((r - b - 0.25) * 3.0, 0.0, 1.0) * np.clip((r - 0.52) * 3.2, 0.0, 1.0) * np.clip((g - 0.14) * 2.5, 0.0, 1.0)
            em_mask = np.maximum(em_mask, amber_m)

        if float(em_mask.max()) > 0.25:
            em_rgba = np.ones((h, w, 4), dtype=np.float32)
            em_rgba[:, :, 0] = np.clip(r * em_mask * 1.35, 0.0, 1.0)
            em_rgba[:, :, 1] = np.clip(g * em_mask * 1.35, 0.0, 1.0)
            em_rgba[:, :, 2] = np.clip(b * em_mask * 1.35, 0.0, 1.0)
            em_img = bpy.data.images.new(f"{asset_id}_emissive", width=w, height=h, alpha=False)
            em_img.colorspace_settings.name = "sRGB"
            em_img.pixels.foreach_set(em_rgba.ravel())
            em_img.pack()

            em_node = nodes.new("ShaderNodeTexImage")
            em_node.image = em_img
            em_node.location = (-600, -480)
            if "Emission Color" in bsdf.inputs:
                links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = 2.2


def _add_bone(ebones, name: str, head, tail, parent=None, connect: bool = False):
    b = ebones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if (b.tail - b.head).length < 0.02:
        b.tail = b.head + Vector((0.0, 0.0, 0.05))
    if parent is not None:
        b.parent = parent
        b.use_connect = connect
    return b


def build_skeleton_and_skin(obj: bpy.types.Object, asset_id: str, rig_type: str) -> tuple[bpy.types.Object, dict[str, Matrix]]:
    """Creates an anatomically matched articulated skeleton and assigns deterministic smooth
    distance-weighted skinning strictly capped at <= 4 bone weights per vertex (unit normalized).
    """
    lo, hi = get_mesh_bounds(obj)
    w = max(hi.x - lo.x, 0.2)
    d = max(hi.y - lo.y, 0.2)
    h = max(hi.z - lo.z, 0.2)
    hw, hd = w * 0.5, d * 0.5

    arm_data = bpy.data.armatures.new(f"{asset_id}_Armature")
    arm_obj = bpy.data.objects.new(f"{asset_id}_Rig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    # Store bone segment metadata for clean anatomical skinning: (head, tail, radius_scale, region_tag)
    bone_defs: dict[str, tuple[Vector, Vector, float, str]] = {}

    def reg(name, head, tail, parent=None, connect=False, rscale=1.0, tag="core"):
        b = _add_bone(eb, name, head, tail, parent=parent, connect=connect)
        bone_defs[name] = (Vector(head), Vector(tail), rscale, tag)
        return b

    if rig_type in ("biped_mech", "biped_angler"):
        pelvis = reg("pelvis", (0, 0, h * 0.44), (0, 0, h * 0.54), rscale=1.25, tag="core")
        s1 = reg("spine_01", (0, 0, h * 0.54), (0, 0, h * 0.68), pelvis, True, rscale=1.35, tag="core")
        s2 = reg("spine_02", (0, 0, h * 0.68), (0, 0, h * 0.80), s1, True, rscale=1.35, tag="core")
        neck = reg("neck", (0, 0, h * 0.80), (0, 0, h * 0.86), s2, True, rscale=0.85, tag="head")
        head = reg("head", (0, 0, h * 0.86), (0, 0, h * 0.98), neck, True, rscale=1.15, tag="head")
        if rig_type == "biped_angler":
            l1 = reg("lure_01", (0, hd * 0.25, h * 0.94), (0, hd * 0.72, h * 1.00), head, False, rscale=0.65, tag="head")
            reg("lure_02", (0, hd * 0.72, h * 1.00), (0, hd * 0.95, h * 0.88), l1, True, rscale=0.60, tag="head")

        # Left (-X in glTF? Wait: facing +Y in Blender => character's LEFT is -X, RIGHT is +X!)
        # Wait: when facing +Y with +Z up: cross(+Y, +Z) = +X (character's RIGHT), -X = character's LEFT!
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            sh_x = sx * hw * 0.46
            el_x = sx * hw * 0.70
            wr_x = sx * hw * 0.82
            ha_x = sx * hw * 0.90
            arm_tag = f"arm{side}"
            leg_tag = f"leg{side}"
            clav = reg(f"clavicle{side}", (sx * hw * 0.14, 0, h * 0.76), (sh_x, 0, h * 0.75), s2, False, rscale=0.9, tag=arm_tag)
            ua = reg(f"upperarm{side}", (sh_x, 0, h * 0.75), (el_x, 0, h * 0.58), clav, True, rscale=1.0, tag=arm_tag)
            fa = reg(f"forearm{side}", (el_x, 0, h * 0.58), (wr_x, hd * 0.08, h * 0.43), ua, True, rscale=1.05, tag=arm_tag)
            reg(f"hand{side}", (wr_x, hd * 0.08, h * 0.43), (ha_x, hd * 0.14, h * 0.34), fa, True, rscale=1.0, tag=arm_tag)

            hip_x = sx * hw * 0.22
            th = reg(f"thigh{side}", (hip_x, 0, h * 0.43), (hip_x * 1.08, 0, h * 0.24), pelvis, False, rscale=1.1, tag=leg_tag)
            sh = reg(f"shin{side}", (hip_x * 1.08, 0, h * 0.24), (hip_x * 1.08, -hd * 0.04, h * 0.07), th, True, rscale=1.1, tag=leg_tag)
            reg(f"foot{side}", (hip_x * 1.08, -hd * 0.04, h * 0.07), (hip_x * 1.08, hd * 0.28, h * 0.02), sh, True, rscale=1.0, tag=leg_tag)

    elif rig_type == "manta":
        pelvis = reg("pelvis", (0, -hd * 0.10, h * 0.45), (0, hd * 0.30, h * 0.45), rscale=1.4, tag="core")
        reg("head", (0, hd * 0.30, h * 0.45), (0, hd * 0.92, h * 0.42), pelvis, True, rscale=1.2, tag="core")
        t1 = reg("tail_01", (0, -hd * 0.10, h * 0.45), (0, -hd * 0.58, h * 0.44), pelvis, False, rscale=0.95, tag="tail")
        reg("tail_02", (0, -hd * 0.58, h * 0.44), (0, -hd * 0.98, h * 0.42), t1, True, rscale=0.85, tag="tail")
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            w1 = reg(f"wing_inner{side}", (sx * hw * 0.18, 0, h * 0.45), (sx * hw * 0.58, -hd * 0.04, h * 0.48), pelvis, False, rscale=1.2, tag=f"wing{side}")
            reg(f"wing_tip{side}", (sx * hw * 0.58, -hd * 0.04, h * 0.48), (sx * hw * 0.98, -hd * 0.10, h * 0.58), w1, True, rscale=1.1, tag=f"wing{side}")
            reg(f"fin{side}", (sx * hw * 0.16, -hd * 0.05, h * 0.55), (sx * hw * 0.22, -hd * 0.15, h * 0.95), pelvis, False, rscale=0.8, tag=f"wing{side}")

    elif rig_type == "quadruped_crab":
        pelvis = reg("pelvis", (0, -hd * 0.10, h * 0.56), (0, hd * 0.25, h * 0.58), rscale=1.6, tag="core")
        reg("head", (0, hd * 0.25, h * 0.58), (0, hd * 0.72, h * 0.52), pelvis, True, rscale=1.3, tag="core")
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            reg(f"shield{side}", (sx * hw * 0.30, hd * 0.42, h * 0.48), (sx * hw * 0.48, hd * 0.85, h * 0.42), pelvis, False, rscale=1.0, tag=f"shield{side}")
            for fb, fy in (("front", hd * 0.28), ("rear", -hd * 0.32)):
                u = reg(f"leg_{fb}_upper{side}", (sx * hw * 0.42, fy, h * 0.52), (sx * hw * 0.82, fy * 1.1, h * 0.34), pelvis, False, rscale=1.0, tag=f"leg_{fb}{side}")
                reg(f"leg_{fb}_lower{side}", (sx * hw * 0.82, fy * 1.1, h * 0.34), (sx * hw * 0.92, fy * 1.15, h * 0.04), u, True, rscale=1.0, tag=f"leg_{fb}{side}")

    elif rig_type == "serpent":
        # 8-segment spine from head (+Y) to tail (-Y)
        pelvis = reg("pelvis", (0, hd * 0.12, h * 0.52), (0, hd * 0.45, h * 0.54), rscale=1.5, tag="seg_mid")
        neck = reg("neck", (0, hd * 0.45, h * 0.54), (0, hd * 0.72, h * 0.56), pelvis, True, rscale=1.3, tag="seg_head")
        head = reg("head", (0, hd * 0.72, h * 0.56), (0, hd * 0.98, h * 0.54), neck, True, rscale=1.25, tag="seg_head")
        reg("jaw", (0, hd * 0.74, h * 0.48), (0, hd * 0.96, h * 0.40), head, False, rscale=0.85, tag="seg_head")
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            reg(f"pectoral{side}", (sx * hw * 0.22, hd * 0.48, h * 0.44), (sx * hw * 0.78, hd * 0.30, h * 0.36), neck, False, rscale=0.9, tag=f"fin{side}")

        prev = pelvis
        n_segs = 6
        y_start = hd * 0.12
        y_end = -hd * 0.98
        for i in range(1, n_segs + 1):
            t0 = (i - 1) / n_segs
            t1 = i / n_segs
            y0 = y_start + (y_end - y_start) * t0
            y1 = y_start + (y_end - y_start) * t1
            prev = reg(f"tail_0{i}", (0, y0, h * 0.50), (0, y1, h * 0.48), prev, (i > 1), rscale=1.25, tag="tail")

    bpy.ops.object.mode_set(mode="OBJECT")

    # Record bone rest 3x3 matrices in armature space for roll-independent animation conjugation
    rest_mats: dict[str, Matrix] = {}
    for bone in arm_data.bones:
        rest_mats[bone.name] = bone.matrix_local.to_3x3()

    # Deterministic smooth segment-distance skinning strictly capped at <= 4 weights per vertex
    obj.vertex_groups.clear()
    vgroups = {bname: obj.vertex_groups.new(name=bname) for bname in bone_defs}

    # Precompute numpy arrays of bone heads & tails for fast vectorized skinning
    bnames = list(bone_defs.keys())
    heads = np.array([bone_defs[n][0] for n in bnames], dtype=np.float32)  # (B, 3)
    tails = np.array([bone_defs[n][1] for n in bnames], dtype=np.float32)  # (B, 3)
    rscales = np.array([bone_defs[n][2] for n in bnames], dtype=np.float32)  # (B,)
    tags = [bone_defs[n][3] for n in bnames]
    segs = tails - heads  # (B, 3)
    seg_len2 = np.maximum(np.sum(segs * segs, axis=1), 1e-6)  # (B,)

    # Extract vertex positions
    n_verts = len(obj.data.vertices)
    vpos = np.empty(n_verts * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_verts, 3)

    # Compute point-to-segment distance matrix (V, B)
    # Process in chunks to keep memory tiny
    sigma = max(0.08, 0.14 * max(w, d, h))
    inv_2sig2 = 1.0 / (2.0 * sigma * sigma)

    # Precompute side flags for anti-bleed gating (left limbs never pull right limbs)
    is_left_bone = np.array([n.endswith(".L") for n in bnames], dtype=bool)
    is_right_bone = np.array([n.endswith(".R") for n in bnames], dtype=bool)
    is_arm_bone = np.array([t.startswith("arm") for t in tags], dtype=bool)
    is_leg_bone = np.array([t.startswith("leg") for t in tags], dtype=bool)

    chunk = 4096
    top_indices = np.zeros((n_verts, 4), dtype=np.int32)
    top_weights = np.zeros((n_verts, 4), dtype=np.float32)

    for s in range(0, n_verts, chunk):
        e = min(n_verts, s + chunk)
        p = vpos[s:e]  # (C, 3)
        diff = p[:, None, :] - heads[None, :, :]  # (C, B, 3)
        t_proj = np.clip(np.sum(diff * segs[None, :, :], axis=2) / seg_len2[None, :], 0.0, 1.0)
        closest = heads[None, :, :] + t_proj[:, :, None] * segs[None, :, :]
        dist2 = np.sum((p[:, None, :] - closest) ** 2, axis=2)  # (C, B)
        # Scale effective distance by 1/rscale so torso/pelvis have wider influence
        eff_dist2 = dist2 / (rscales[None, :] ** 2)
        weights = np.exp(-eff_dist2 * inv_2sig2)

        # Anti-bleed anatomical gating:
        # Left vertices (x < -0.04*w) suppress right-only bones, and vice versa
        vx = p[:, 0]
        vz = p[:, 2]
        if np.any(is_left_bone):
            mask_r = vx > 0.05 * w
            if np.any(mask_r):
                weights[np.ix_(mask_r, is_left_bone)] *= 0.01
        if np.any(is_right_bone):
            mask_l = vx < -0.05 * w
            if np.any(mask_l):
                weights[np.ix_(mask_l, is_right_bone)] *= 0.01
        if rig_type in ("biped_mech", "biped_angler"):
            mask_low = vz < h * 0.30
            if np.any(mask_low) and np.any(is_arm_bone):
                weights[np.ix_(mask_low, is_arm_bone)] *= 0.05
            mask_high = vz > h * 0.56
            if np.any(mask_high) and np.any(is_leg_bone):
                weights[np.ix_(mask_high, is_leg_bone)] *= 0.02

        # Keep strictly top-4 weights per vertex and normalize to sum = 1.0
        k = min(4, len(bnames))
        part = np.argpartition(-weights, k - 1, axis=1)[:, :k]
        row_idx = np.arange(e - s)[:, None]
        w_top = weights[row_idx, part]
        # Zero tiny weights below 2% of max to keep deformation super crisp
        w_max = np.maximum(w_top.max(axis=1, keepdims=True), 1e-12)
        w_top = np.where(w_top >= w_max * 0.04, w_top, 0.0)
        w_sum = np.maximum(w_top.sum(axis=1, keepdims=True), 1e-12)
        w_top /= w_sum

        top_indices[s:e, :k] = part
        top_weights[s:e, :k] = w_top

    # Assign into Blender vertex groups
    for vi in range(n_verts):
        for j in range(4):
            wt = float(top_weights[vi, j])
            if wt > 1e-4:
                bname = bnames[int(top_indices[vi, j])]
                vgroups[bname].add([vi], wt, "REPLACE")

    obj.parent = arm_obj
    arm_mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    return arm_obj, rest_mats


# ---------------------------------------------------------------------------
# Procedural Underwater Animation Library (9 clips, frame 0 start, Blender 5.2 slotted NLA)
# ---------------------------------------------------------------------------
def _ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def _bump(t: float, s: float, p: float, e: float) -> float:
    if t <= s or t >= e:
        return 0.0
    return _ease((t - s) / (p - s)) if t < p else 1.0 - _ease((t - p) / (e - p))


def sample_clip_pose(rig_type: str, clip_name: str, t: float, height: float) -> tuple[dict[str, tuple[float, float, float]], Vector]:
    """Returns ({bone_name: (rx_deg, ry_deg, rz_deg)}, pelvis_offset_m) in armature space (+Y fwd, +Z up)."""
    p = 2.0 * math.pi * t
    s, c = math.sin(p), math.cos(p)
    pose: dict[str, tuple[float, float, float]] = {}
    off = Vector((0.0, 0.0, 0.0))
    amp = max(0.03, height * 0.025)

    if rig_type in ("biped_mech", "biped_angler"):
        if clip_name == "idle":
            pose = {
                "pelvis": (1.5 * s, 0.0, 1.5 * c),
                "spine_01": (2.0 * s, 0.0, 0.0),
                "spine_02": (2.5 * s, 0.0, 1.5 * s),
                "head": (-2.0 * s, 0.0, 4.0 * s),
                "upperarm.L": (4.0 * s, 4.0, 0.0),
                "upperarm.R": (4.0 * c, -4.0, 0.0),
                "forearm.L": (10.0 + 3.0 * s, 0.0, 0.0),
                "forearm.R": (10.0 + 3.0 * c, 0.0, 0.0),
                "thigh.L": (-4.0 * s, 0.0, 0.0),
                "thigh.R": (4.0 * s, 0.0, 0.0),
                "lure_01": (6.0 * s, 8.0 * c, 0.0),
                "lure_02": (10.0 * c, -8.0 * s, 0.0),
            }
            off = Vector((0.0, 0.0, amp * 0.8 * s))
        elif clip_name == "move":
            # Underwater thruster cruise + alternating leg/arm swim-stride
            pose = {
                "pelvis": (-14.0, 2.5 * s, 4.0 * s),
                "spine_01": (-6.0, 0.0, -3.0 * s),
                "spine_02": (-4.0, 0.0, -4.0 * s),
                "head": (14.0, 0.0, 2.0 * s),
                "upperarm.L": (-18.0 * s - 8.0, 8.0, 0.0),
                "upperarm.R": (18.0 * s - 8.0, -8.0, 0.0),
                "forearm.L": (18.0 + 8.0 * c, 0.0, 0.0),
                "forearm.R": (18.0 - 8.0 * c, 0.0, 0.0),
                "thigh.L": (22.0 * s - 8.0, 0.0, 0.0),
                "shin.L": (-24.0 * max(0.0, c) - 10.0, 0.0, 0.0),
                "thigh.R": (-22.0 * s - 8.0, 0.0, 0.0),
                "shin.R": (-24.0 * max(0.0, -c) - 10.0, 0.0, 0.0),
                "lure_01": (-12.0 + 8.0 * s, 0.0, 12.0 * c),
            }
            off = Vector((0.0, 0.0, amp * 0.7 * math.sin(2.0 * p)))
        elif clip_name == "boost":
            pose = {
                "pelvis": (-28.0, 1.5 * s, 0.0),
                "spine_01": (-10.0, 0.0, 0.0),
                "spine_02": (-6.0, 0.0, 0.0),
                "head": (24.0, 0.0, 0.0),
                "upperarm.L": (-32.0 + 4.0 * s, 14.0, 0.0),
                "upperarm.R": (-32.0 - 4.0 * s, -14.0, 0.0),
                "forearm.L": (14.0, 0.0, 0.0),
                "forearm.R": (14.0, 0.0, 0.0),
                "thigh.L": (-20.0 + 5.0 * s, 0.0, 0.0),
                "shin.L": (-16.0, 0.0, 0.0),
                "thigh.R": (-20.0 - 5.0 * s, 0.0, 0.0),
                "shin.R": (-16.0, 0.0, 0.0),
            }
            off = Vector((0.0, amp * 0.6, amp * 0.3 * s))
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose = {
                "pelvis": (-12.0, sgn * 22.0 + 2.0 * s, sgn * 8.0),
                "spine_01": (-4.0, sgn * 6.0, sgn * 5.0),
                "head": (10.0, -sgn * 12.0, -sgn * 6.0),
                "upperarm.L": (-12.0, 12.0 + sgn * 8.0, 0.0),
                "upperarm.R": (-12.0, -12.0 + sgn * 8.0, 0.0),
                "thigh.L": (-12.0 + 4.0 * s, sgn * 5.0, 0.0),
                "thigh.R": (-12.0 - 4.0 * s, sgn * 5.0, 0.0),
            }
            off = Vector((-sgn * amp * 1.2, 0.0, amp * 0.4 * s))
        elif clip_name == "attack_primary":
            recoil = _bump(t, 0.08, 0.28, 0.85)
            pose = {
                "pelvis": (-4.0, 0.0, -10.0 * recoil),
                "spine_02": (-6.0 * recoil, 0.0, -14.0 * recoil),
                "head": (4.0 * recoil, 0.0, 10.0 * recoil),
                "upperarm.R": (58.0 - 16.0 * recoil, -6.0, 0.0),
                "forearm.R": (22.0 + 12.0 * recoil, 0.0, 0.0),
                "upperarm.L": (18.0, 8.0, 0.0),
                "forearm.L": (24.0, 0.0, 0.0),
            }
            off = Vector((0.0, -amp * 1.1 * recoil, 0.0))
        elif clip_name == "harpoon_cast":
            wind = _bump(t, 0.0, 0.30, 0.52)
            fire = _bump(t, 0.36, 0.58, 0.96)
            pose = {
                "pelvis": (-6.0 * fire, 0.0, 14.0 * wind - 18.0 * fire),
                "spine_02": (8.0 * wind - 10.0 * fire, 0.0, 16.0 * wind - 22.0 * fire),
                "upperarm.L": (-25.0 * wind + 76.0 * fire, 12.0 * wind, 0.0),
                "forearm.L": (30.0 * wind + 14.0 * fire, 0.0, 0.0),
                "upperarm.R": (10.0 * wind - 18.0 * fire, -10.0, 0.0),
            }
            off = Vector((0.0, -amp * 0.8 * wind + amp * 1.6 * fire, 0.0))
        elif clip_name == "hit_stagger":
            hit = _bump(t, 0.0, 0.28, 0.95)
            pose = {
                "pelvis": (18.0 * hit, 8.0 * hit, -10.0 * hit),
                "spine_01": (16.0 * hit, 6.0 * hit, 0.0),
                "spine_02": (14.0 * hit, 0.0, -12.0 * hit),
                "head": (22.0 * hit, -8.0 * hit, 0.0),
                "upperarm.L": (-28.0 * hit, 24.0 * hit, 0.0),
                "upperarm.R": (-28.0 * hit, -24.0 * hit, 0.0),
            }
            off = Vector((0.0, -amp * 1.8 * hit, -amp * 0.6 * hit))
        elif clip_name == "ko":
            fall = _ease(t)
            pose = {
                "pelvis": (58.0 * fall, 14.0 * fall, 12.0 * fall),
                "spine_01": (18.0 * fall, 0.0, 0.0),
                "head": (26.0 * fall, 10.0 * fall, 0.0),
                "upperarm.L": (-36.0 * fall, 32.0 * fall, 0.0),
                "upperarm.R": (-28.0 * fall, -38.0 * fall, 0.0),
                "thigh.L": (24.0 * fall, 0.0, 0.0),
                "thigh.R": (16.0 * fall, 0.0, 0.0),
            }
            off = Vector((0.0, -amp * 2.5 * fall, -height * 0.24 * fall))

    elif rig_type == "manta":
        flap = 22.0 * s
        flap_tip = 28.0 * math.sin(p - 0.6)
        if clip_name == "idle":
            pose = {
                "pelvis": (2.0 * s, 0.0, 2.0 * c),
                "wing_inner.L": (0.0, -14.0 * s, 0.0),
                "wing_tip.L": (0.0, -18.0 * math.sin(p - 0.5), 0.0),
                "wing_inner.R": (0.0, 14.0 * s, 0.0),
                "wing_tip.R": (0.0, 18.0 * math.sin(p - 0.5), 0.0),
                "tail_01": (5.0 * s, 0.0, 10.0 * c),
                "tail_02": (8.0 * c, 0.0, 16.0 * s),
            }
            off = Vector((0.0, 0.0, amp * s))
        elif clip_name in ("move", "boost"):
            m = 1.4 if clip_name == "boost" else 1.0
            pose = {
                "pelvis": (-6.0 * m, 0.0, 3.0 * s),
                "wing_inner.L": (0.0, -flap * m, 0.0),
                "wing_tip.L": (0.0, -flap_tip * m, 0.0),
                "wing_inner.R": (0.0, flap * m, 0.0),
                "wing_tip.R": (0.0, flap_tip * m, 0.0),
                "tail_01": (8.0 * s, 0.0, 14.0 * c),
                "tail_02": (12.0 * c, 0.0, 22.0 * s),
            }
            off = Vector((0.0, 0.0, amp * 1.2 * s))
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose = {
                "pelvis": (-4.0, sgn * 32.0, sgn * 10.0),
                "wing_inner.L": (0.0, -12.0 * s, 0.0),
                "wing_inner.R": (0.0, 12.0 * s, 0.0),
                "tail_01": (0.0, 0.0, -sgn * 18.0),
            }
        elif clip_name in ("attack_primary", "harpoon_cast"):
            b = _bump(t, 0.1, 0.35, 0.9)
            pose = {
                "pelvis": (-12.0 * b, 0.0, 0.0),
                "head": (-10.0 * b, 0.0, 0.0),
                "wing_inner.L": (0.0, 22.0 * b, -14.0 * b),
                "wing_inner.R": (0.0, -22.0 * b, 14.0 * b),
            }
            off = Vector((0.0, amp * 1.8 * b, 0.0))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.3, 0.95)
            pose = {
                "pelvis": (18.0 * b, 24.0 * b, -14.0 * b),
                "wing_inner.L": (0.0, -28.0 * b, 0.0),
                "wing_inner.R": (0.0, 28.0 * b, 0.0),
            }
        elif clip_name == "ko":
            f = _ease(t)
            pose = {
                "pelvis": (35.0 * f, 65.0 * f, 20.0 * f),
                "wing_inner.L": (0.0, -35.0 * f, 0.0),
                "wing_inner.R": (0.0, 35.0 * f, 0.0),
            }
            off = Vector((0.0, 0.0, -height * 0.22 * f))

    elif rig_type == "quadruped_crab":
        if clip_name == "idle":
            pose = {
                "pelvis": (2.0 * s, 0.0, 2.0 * c),
                "shield.L": (0.0, 0.0, 6.0 * s),
                "shield.R": (0.0, 0.0, -6.0 * s),
            }
            off = Vector((0.0, 0.0, amp * 0.7 * s))
        elif clip_name in ("move", "boost", "bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else (-1.0 if clip_name == "bank_r" else 0.0)
            pose = {
                "pelvis": (-4.0, sgn * 12.0, 3.0 * s),
                "leg_front_upper.L": (0.0, 14.0 * max(0.0, s), 18.0 * c),
                "leg_front_lower.L": (0.0, -18.0 * max(0.0, s), 0.0),
                "leg_rear_upper.R": (0.0, -14.0 * max(0.0, s), -18.0 * c),
                "leg_rear_lower.R": (0.0, 18.0 * max(0.0, s), 0.0),
                "leg_front_upper.R": (0.0, -14.0 * max(0.0, -s), -18.0 * c),
                "leg_front_lower.R": (0.0, 18.0 * max(0.0, -s), 0.0),
                "leg_rear_upper.L": (0.0, 14.0 * max(0.0, -s), 18.0 * c),
                "leg_rear_lower.L": (0.0, -18.0 * max(0.0, -s), 0.0),
            }
            off = Vector((0.0, 0.0, amp * 0.5 * abs(s)))
        elif clip_name in ("attack_primary", "harpoon_cast"):
            b = _bump(t, 0.1, 0.35, 0.9)
            pose = {
                "pelvis": (-10.0 * b, 0.0, 0.0),
                "shield.L": (0.0, 0.0, -28.0 * b),
                "shield.R": (0.0, 0.0, 28.0 * b),
            }
            off = Vector((0.0, amp * 1.4 * b, 0.0))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.3, 0.95)
            pose = {
                "pelvis": (16.0 * b, 10.0 * b, 0.0),
                "shield.L": (0.0, 0.0, 34.0 * b),
                "shield.R": (0.0, 0.0, -34.0 * b),
            }
        elif clip_name == "ko":
            f = _ease(t)
            pose = {
                "pelvis": (22.0 * f, 28.0 * f, 0.0),
                "leg_front_upper.L": (0.0, 28.0 * f, 0.0),
                "leg_front_upper.R": (0.0, -28.0 * f, 0.0),
            }
            off = Vector((0.0, 0.0, -height * 0.18 * f))

    elif rig_type == "serpent":
        # Undulating S-wave down all 6 tail segments + jaw/fins!
        wave_amp = 10.0 if clip_name == "idle" else (18.0 if clip_name in ("move", "boost") else 14.0)
        pose = {
            "pelvis": (2.0 * s, 0.0, 6.0 * s),
            "neck": (3.0 * c, 0.0, -8.0 * s),
            "head": (-2.0 * c, 0.0, -6.0 * s),
            "jaw": (12.0 + 10.0 * max(0.0, s), 0.0, 0.0),
            "pectoral.L": (0.0, -14.0 * s, 8.0 * c),
            "pectoral.R": (0.0, 14.0 * s, -8.0 * c),
        }
        for i in range(1, 7):
            ph = p - i * 0.65
            pose[f"tail_0{i}"] = (3.0 * math.sin(ph), 0.0, wave_amp * math.sin(ph))
        if clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose["pelvis"] = (0.0, sgn * 18.0, sgn * 12.0)
            for i in range(1, 7):
                pose[f"tail_0{i}"] = (0.0, 0.0, sgn * 12.0)
        elif clip_name in ("attack_primary", "harpoon_cast"):
            b = _bump(t, 0.1, 0.4, 0.9)
            pose["head"] = (-16.0 * b, 0.0, 0.0)
            pose["jaw"] = (42.0 * b, 0.0, 0.0)
            off = Vector((0.0, height * 0.12 * b, 0.0))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.3, 0.95)
            pose["pelvis"] = (14.0 * b, 18.0 * b, -14.0 * b)
            pose["jaw"] = (28.0 * b, 0.0, 0.0)
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (18.0 * f, 75.0 * f, 0.0)
            pose["jaw"] = (32.0 * f, 0.0, 0.0)
            off = Vector((0.0, 0.0, -height * 0.15 * f))

    return pose, off


CLIPS_SPEC: list[tuple[str, int, bool]] = [
    ("idle", 48, True),
    ("move", 24, True),
    ("boost", 24, True),
    ("bank_l", 24, True),
    ("bank_r", 24, True),
    ("attack_primary", 20, False),
    ("harpoon_cast", 28, False),
    ("hit_stagger", 20, False),
    ("ko", 30, False),
]


def bake_all_nla_clips(arm_obj: bpy.types.Object, rest_mats: dict[str, Matrix], rig_type: str, height: float) -> list[str]:
    """Bakes all 9 required Blender 5.2 slotted NLA animation clips starting at frame 0."""
    bpy.context.scene.render.fps = FPS
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    X = Vector((1.0, 0.0, 0.0))
    Y = Vector((0.0, 1.0, 0.0))
    Z = Vector((0.0, 0.0, 1.0))

    baked_names: list[str] = []
    for clip_name, length, loop in CLIPS_SPEC:
        action = bpy.data.actions.new(name=clip_name)
        action.use_fake_user = True
        arm_obj.animation_data.action = action
        # Blender 5.2 Slotted Action API
        if hasattr(action, "slots") and hasattr(arm_obj.animation_data, "action_slot"):
            try:
                slot = action.slots[0] if len(action.slots) > 0 else action.slots.new(id_type="OBJECT", name=arm_obj.name)
                arm_obj.animation_data.action_slot = slot
            except Exception:
                pass

        if loop:
            schedule = [(START_FRAME + i, i / float(length)) for i in range(length + 1)]
        else:
            schedule = [(START_FRAME + i, i / float(max(1, length - 1))) for i in range(length)]

        # Sample every 2nd frame (+ endpoints) so glTF tracks stay crisp & lightweight
        sampled = [item for idx, item in enumerate(schedule) if idx == 0 or idx == len(schedule) - 1 or idx % 2 == 0]

        for frame_idx, t in sampled:
            pose, offset = sample_clip_pose(rig_type, clip_name, t, height)
            for pb in arm_obj.pose.bones:
                pb.rotation_mode = "QUATERNION"
                rx, ry, rz = pose.get(pb.name, (0.0, 0.0, 0.0))
                q_world = Quaternion(Z, math.radians(rz)) @ Quaternion(Y, math.radians(ry)) @ Quaternion(X, math.radians(rx))
                m = rest_mats[pb.name]
                pb.rotation_quaternion = (m.inverted() @ q_world.to_matrix() @ m).to_quaternion()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_idx)
                if pb.name == "pelvis":
                    pb.location = m.inverted() @ offset
                    pb.keyframe_insert(data_path="location", frame=frame_idx)
                else:
                    pb.location = (0.0, 0.0, 0.0)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, START_FRAME, action)
        strip.name = clip_name
        arm_obj.animation_data.action = None
        baked_names.append(clip_name)

    # Reset pose to rest pose before export
    for pb in arm_obj.pose.bones:
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.location = (0.0, 0.0, 0.0)
    return baked_names


def attach_sockets_and_proxies(root_obj: bpy.types.Object, mesh_obj: bpy.types.Object, spec: dict) -> None:
    """Attaches named gameplay sockets (`grip`, `tip`, `crown`), a sleek fitted `team_band`
    mesh (for actors), and a hidden `UCX_` convex collision proxy (`build_convex_collision_proxy`).
    """
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    if spec["is_character"]:
        if spec["rig_type"] in ("biped_mech", "biped_angler"):
            grip_xyz = (w * 0.44, d * 0.28, h * 0.46)
            tip_xyz = (-w * 0.44, d * 0.36, h * 0.46)
        elif spec["rig_type"] == "serpent":
            grip_xyz = (0.0, hi.y * 0.92, h * 0.52)
            tip_xyz = (0.0, hi.y * 0.98, h * 0.50)
        else:
            grip_xyz = (w * 0.25, hi.y * 0.80, h * 0.48)
            tip_xyz = (0.0, hi.y * 0.95, h * 0.50)
    else:
        # Torpedo prop
        grip_xyz = (0.0, 0.0, h * 0.50)
        tip_xyz = (0.0, hi.y * 0.98, h * 0.50)

    def _add_socket(sname: str, loc: tuple[float, float, float]):
        emp = bpy.data.objects.new(sname, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.12
        emp.location = loc
        emp.parent = root_obj
        bpy.context.collection.objects.link(emp)

    _add_socket("grip", grip_xyz)
    _add_socket("tip", tip_xyz)
    _add_socket("crown", (0.0, 0.0, round(h * 0.85, 4)))

    # Sleek fitted team_band collar/beacon ring (neutral #C8CCD0 PBR for runtime team tinting)
    if spec.get("add_team_band", False):
        mat = bpy.data.materials.new(name="team_tint")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = kit.hex_to_linear_rgba("#C8CCD0")
            bsdf.inputs["Metallic"].default_value = 0.45
            bsdf.inputs["Roughness"].default_value = 0.50

        band_r = min(w, d) * 0.26
        band_z = h * (0.76 if spec["rig_type"] in ("biped_mech", "biped_angler") else 0.58)
        bpy.ops.mesh.primitive_torus_add(
            major_radius=max(0.18, band_r),
            minor_radius=max(0.035, band_r * 0.14),
            major_segments=24,
            minor_segments=8,
            location=(0.0, 0.0, band_z),
        )
        band = bpy.context.active_object
        band.name = "team_band"
        band.data.name = "team_band"
        band.data.materials.clear()
        band.data.materials.append(mat)
        band.parent = root_obj

    # Hidden UCX_ convex collision proxy
    proxy = kit.build_convex_collision_proxy(mesh_obj, target_tris=64, prefix="UCX_")
    proxy.data.name = proxy.name
    proxy.parent = root_obj


def export_roster_glb(out_path: Path, has_rig: bool) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path.resolve()),
        export_format="GLB",
        export_yup=True,
        export_apply=not has_rig,  # NEVER apply modifiers on skinned meshes or skins are stripped!
        export_skins=has_rig,
        export_all_influences=False,  # Enforces <= 4 bone weights per vertex in glTF!
        export_animations=has_rig,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=has_rig,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )


def render_clean_clay_turntable(glb_path: Path, out_png_path: Path, panel_size: int = 448) -> str:
    """Renders 4-angle untextured studio gray-clay QA turntable (Front, 3/4, Side, Back),
    hiding `UCX_` collision proxies and `team_band` rings so the true sculpted neural geometry
    is clearly audited without collision-hull occlusion!
    """
    kit.reset_clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))

    visual_meshes = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            low = o.name.lower()
            if low.startswith(("ucx_", "ubx_", "usp_", "ucp_")) or low == "team_band":
                o.hide_render = True
                o.hide_viewport = True
                bpy.data.objects.remove(o, do_unlink=True)
            else:
                visual_meshes.append(o)

    if not visual_meshes:
        raise RuntimeError(f"No visual MESH objects in {glb_path}")

    clay_mat = bpy.data.materials.new(name="StudioAuditGrayClay")
    clay_mat.use_nodes = True
    bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.38, 0.39, 0.42, 1.0)
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.46

    min_v = [float("inf")] * 3
    max_v = [float("-inf")] * 3
    for m in visual_meshes:
        m.data.materials.clear()
        m.data.materials.append(clay_mat)
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            for ax in range(3):
                min_v[ax] = min(min_v[ax], wc[ax])
                max_v[ax] = max(max_v[ax], wc[ax])

    center = Vector([(min_v[i] + max_v[i]) * 0.5 for i in range(3)])
    span = max(max_v[0] - min_v[0], max_v[1] - min_v[1], max_v[2] - min_v[2], 0.5)

    for lname, energy, rot in (
        ("KeyLight", 3.4, (math.radians(52), 0.0, math.radians(36))),
        ("FillLight", 1.35, (math.radians(65), 0.0, math.radians(-55))),
        ("RimLight", 2.8, (math.radians(118), 0.0, math.radians(160))),
    ):
        ld = bpy.data.lights.new(name=lname, type="SUN")
        ld.energy = energy
        lo = bpy.data.objects.new(name=lname, object_data=ld)
        lo.rotation_euler = rot
        bpy.context.collection.objects.link(lo)

    scene = bpy.context.scene
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES"):
        try:
            scene.render.engine = eng
            break
        except Exception:
            continue
    if scene.world is None:
        scene.world = bpy.data.worlds.new("ClayWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.05, 0.06, 1.0)

    cam_data = bpy.data.cameras.new("ClayAuditCam")
    cam_data.lens = 60.0
    cam_obj = bpy.data.objects.new("ClayAuditCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    target_empty = bpy.data.objects.new("ClayTarget", None)
    target_empty.location = center
    bpy.context.collection.objects.link(target_empty)
    track = cam_obj.constraints.new(type="TRACK_TO")
    track.target = target_empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"

    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size
    scene.render.image_settings.file_format = "PNG"

    tmp_dir = Path(tempfile.mkdtemp(prefix="ironreef_clay_"))
    dist = span * 1.85
    panel_paths = []
    # Character faces +Y in Blender (glTF -Z), so 0 deg places camera in front (+Y) looking at front!
    for idx, deg in enumerate((0.0, 38.0, 90.0, 180.0)):
        rad = math.radians(deg)
        cam_obj.location = (
            center.x + math.sin(rad) * dist,
            center.y + math.cos(rad) * dist,
            center.z + span * 0.14,
        )
        p_out = tmp_dir / f"clay_{idx}.png"
        scene.render.filepath = str(p_out)
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p_out)

    out_p = out_png_path.resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    # Stitch 4 panels horizontally (prefer PIL for exact sRGB copy, fallback to Blender image buffer)
    try:
        from PIL import Image
        sheet = Image.new("RGB", (panel_size * 4, panel_size), (14, 16, 20))
        for idx, pp in enumerate(panel_paths):
            with Image.open(pp) as im:
                sheet.paste(im.convert("RGB"), (idx * panel_size, 0))
        sheet.save(out_p)
    except ImportError:
        panels = []
        for pp in panel_paths:
            im = bpy.data.images.load(str(pp))
            arr = np.empty(panel_size * panel_size * 4, dtype=np.float32)
            im.pixels.foreach_get(arr)
            panels.append(arr.reshape(panel_size, panel_size, 4))
            bpy.data.images.remove(im)
        stitched = np.concatenate(panels, axis=1)
        out_im = bpy.data.images.new("ClaySheet", width=panel_size * 4, height=panel_size, alpha=False)
        out_im.pixels.foreach_set(stitched.ravel())
        out_im.filepath_raw = str(out_p)
        out_im.file_format = "PNG"
        out_im.save()
        bpy.data.images.remove(out_im)

    shutil.rmtree(tmp_dir, ignore_errors=True)
    return str(out_p)


def inspect_glb_quick(glb_path: Path) -> dict:
    data = glb_path.read_bytes()
    chunk_len, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20 : 20 + chunk_len].decode("utf-8"))
    exts = set(gltf.get("extensionsUsed") or [])
    accessors = gltf.get("accessors") or []
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    tris = 0
    prims = 0
    for mesh in gltf.get("meshes") or []:
        mname = str(mesh.get("name") or "").lower()
        if mname.startswith(("ucx_", "ubx_", "usp_", "ucp_")) or mname == "team_band":
            continue
        for pr in mesh.get("primitives") or []:
            prims += 1
            pos_i = (pr.get("attributes") or {}).get("POSITION")
            if pos_i is not None:
                acc = accessors[pos_i]
                for ax in range(3):
                    mins[ax] = min(mins[ax], float(acc["min"][ax]))
                    maxs[ax] = max(maxs[ax], float(acc["max"][ax]))
            idx_i = pr.get("indices")
            if idx_i is not None:
                tris += int(accessors[idx_i]["count"]) // 3
            elif pos_i is not None:
                tris += int(accessors[pos_i]["count"]) // 3
    w = round(maxs[0] - mins[0], 4)
    h = round(maxs[1] - mins[1], 4)
    d = round(maxs[2] - mins[2], 4)
    return {
        "file_mb": round(glb_path.stat().st_size / (1024 * 1024), 3),
        "draco": "KHR_draco_mesh_compression" in exts,
        "tris": tris,
        "primitives": prims,
        "width": w,
        "height": h,
        "depth": d,
        "min_y": round(mins[1], 4),
        "zx_ratio": round(d / max(w, 1e-4), 3),
        "skins": len(gltf.get("skins") or []),
        "animations": len(gltf.get("animations") or []),
        "images": len(gltf.get("images") or []),
        "textures": len(gltf.get("textures") or []),
    }


def main():
    args = parse_args()
    raw_dir = Path(args.raw_dir)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    QA_DIR.mkdir(parents=True, exist_ok=True)

    summary = {}
    for asset_id in args.ids:
        spec = ASSETS[asset_id]
        raw_glb = raw_dir / f"{asset_id}.glb"
        if not raw_glb.exists():
            print(f"[SKIP] Missing raw Hunyuan3D GLB: {raw_glb}")
            continue

        kit.reset_clean_scene()
        if args.inspect_raw:
            bpy.ops.import_scene.gltf(filepath=str(raw_glb.resolve()))
            meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
            for m in meshes:
                lo, hi = get_mesh_bounds(m)
                sz = hi - lo
                print(f"[RAW] {asset_id} mesh={m.name} size=({sz.x:.3f}, {sz.y:.3f}, {sz.z:.3f}) imgs={len(bpy.data.images)}")
            continue

        yaw_deg = args.yaw_map.get(asset_id, float(spec["yaw_deg"]))
        print(f"\n=== Forging {asset_id} (yaw={yaw_deg}deg) ===", flush=True)
        mesh_obj = clean_and_normalize_mesh(raw_glb, asset_id, spec, yaw_deg)
        enhance_pbr_textures_1k(mesh_obj, asset_id, spec)

        lo, hi = get_mesh_bounds(mesh_obj)
        height = hi.z - lo.z

        has_rig = spec["rig_type"] is not None
        if has_rig:
            arm_obj, rest_mats = build_skeleton_and_skin(mesh_obj, asset_id, spec["rig_type"])
            bake_all_nla_clips(arm_obj, rest_mats, spec["rig_type"], height)
            root_obj = arm_obj
        else:
            root_obj = mesh_obj

        attach_sockets_and_proxies(root_obj, mesh_obj, spec)

        out_glb = MODELS_DIR / f"{asset_id}.glb"
        export_roster_glb(out_glb, has_rig=has_rig)
        metrics = inspect_glb_quick(out_glb)
        summary[asset_id] = metrics
        print(f"[EXPORTED] {out_glb.name} -> {json.dumps(metrics)}", flush=True)

        if not args.skip_clay:
            clay_png = QA_DIR / f"{asset_id}_clay_turntable.png"
            render_clean_clay_turntable(out_glb, clay_png)
            print(f"[CLAY_QA] {clay_png}", flush=True)

    if summary:
        print("\n=== FORGE_3D_SUMMARY_JSON ===")
        print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
