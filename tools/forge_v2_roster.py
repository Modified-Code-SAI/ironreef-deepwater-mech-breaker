#!/usr/bin/env python3
"""Ironreef v2.0: Abyssal Overhaul — Blender 5.2 Neural 3D Asset Forge.

Processes raw Hunyuan3D-2 textured `.glb` meshes from `%TEMP%\\ironreef_forge_v2\\raw\\`
into game-ready, Draco-compressed, rigged, animated, socketed `.glb` assets under `assets/models/`
with 1K packed PBR maps + offline baked raytraced vertex AO/curvature (`COLOR_0`), hidden `UCX_`
convex colliders, >= 8 Blender 5.2 slotted NLA animations starting at frame 0, and untextured
4-angle studio gray-clay QA turntables under `.agents/qa_captures/`.

Assets owned:
  1. assets/models/enemy_leech_swarmer.glb  (~8,500 tris, <= 1.8 MB)
  2. assets/models/enemy_shield_tender.glb  (~10,500 tris, <= 2.2 MB)
  3. assets/models/boss_kraken_core.glb     (~20,000 tris, <= 3.0 MB)

Usage:
  C:\\GameDev\\apps\\blender\\blender.exe -b --python tools/forge_v2_roster.py -- [--only id1,id2] [--raw-dir path] [--yaw-override id:deg] [--skip-clay]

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

kit.bpy = bpy

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
QA_DIR = PROJECT_ROOT / ".agents" / "qa_captures"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_forge_v2"
DEFAULT_RAW_DIR = TEMP_ROOT / "raw"

FPS = 24
START_FRAME = 0

# Exact specification table for all 3 Ironreef v2.0 neural 3D assets.
# Coordinate convention:
#   Blender: +Z up, +Y forward (which exports cleanly to glTF +Y up, -Z forward!).
ASSETS_V2: dict[str, dict] = {
    "enemy_leech_swarmer": {
        "rig_type": "leech_swarmer",
        "scale_mode": "length_y",
        "target_size": 3.6,
        "max_width": 2.6,
        "target_tris": 8500,
        "min_tris": 6500,
        "max_tris": 14000,
        "max_mb": 1.8,
        "min_zx": 0.72,
        "yaw_deg": 90.0,
        "metallic_bias": 0.62,
        "roughness_bias": 0.36,
        "emissive_mode": "cyan_gold",
        "emissive_strength": 2.6,
        "ao_distance": 0.65,
        "is_character": True,
        "add_team_band": True,
    },
    "enemy_shield_tender": {
        "rig_type": "shield_tender",
        "scale_mode": "height",
        "target_size": 3.4,
        "max_width": 4.0,
        "target_tris": 10500,
        "min_tris": 6500,
        "max_tris": 16000,
        "max_mb": 2.2,
        "min_zx": 0.78,
        "yaw_deg": 180.0,
        "metallic_bias": 0.64,
        "roughness_bias": 0.38,
        "emissive_mode": "cyan_gold",
        "emissive_strength": 2.8,
        "ao_distance": 0.75,
        "is_character": True,
        "add_team_band": True,
    },
    "boss_kraken_core": {
        "rig_type": "kraken_core",
        "scale_mode": "height",
        "target_size": 13.5,
        "max_width": 16.5,
        "target_tris": 20000,
        "min_tris": 14000,
        "max_tris": 28000,
        "max_mb": 3.0,
        "min_zx": 0.72,
        "yaw_deg": 180.0,
        "metallic_bias": 0.66,
        "roughness_bias": 0.40,
        "emissive_mode": "amber_crimson",
        "emissive_strength": 3.2,
        "ao_distance": 1.50,
        "is_character": True,
        "add_team_band": True,
    },
}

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


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="forge_v2_roster.py")
    p.add_argument("--only", help="comma-separated subset of asset ids")
    p.add_argument("--raw-dir", default=str(DEFAULT_RAW_DIR))
    p.add_argument("--skip-clay", action="store_true")
    p.add_argument("--inspect-raw", action="store_true", help="print raw bounds and exit")
    p.add_argument("--yaw-override", help="comma-separated id:deg pairs e.g. boss_kraken_core:90")
    p.add_argument("--preview-dir", default=str(TEMP_ROOT / "previews"))
    args = p.parse_args(argv)
    if args.only:
        ids = [x.strip() for x in args.only.split(",") if x.strip()]
        unknown = [x for x in ids if x not in ASSETS_V2]
        if unknown:
            raise SystemExit(f"Unknown v2 asset ids: {unknown}")
        args.ids = ids
    else:
        args.ids = list(ASSETS_V2.keys())
    args.yaw_map = {}
    if args.yaw_override:
        for pair in args.yaw_override.split(","):
            if ":" in pair:
                k, v = pair.split(":", 1)
                args.yaw_map[k.strip()] = float(v.strip())
    return args


def get_mesh_bounds(obj: bpy.types.Object) -> tuple[Vector, Vector]:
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
    """Imports raw Hunyuan3D GLB, joins, welds, aligns front to Blender +Y (glTF -Z),
    scales to exact metric bounds, enforces Z/X volumetric depth, grounds min_z = 0,
    and cleanly decimates to target_tris while preserving UVs and textures.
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

    # Weld tiny duplicates, strip loose vertices, fix outward face normals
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

    # Align front cleanly to Blender +Y (exports to glTF -Z forward)
    obj.rotation_mode = "XYZ"
    if abs(yaw_deg) > 1e-3:
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Metric scaling
    lo, hi = get_mesh_bounds(obj)
    sz = hi - lo
    cur = max(sz.y if spec["scale_mode"] == "length_y" else sz.z, 1e-4)
    scale_f = float(spec["target_size"]) / cur
    obj.scale = (scale_f, scale_f, scale_f)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Optional max_width cap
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
                tf = math.sqrt(boost_y)
                obj.scale = (1.0 / tf, tf, 1.0)
                bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Re-lock primary target_size after Z/X enforcement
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
        dec.ratio = max(0.05, float(target_tris) / float(cur_tris))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Recalculate normals & re-ground exact bottom_center pivot after decimation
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

    if not obj.data.uv_layers:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")

    return obj


def _pack_image_encoded(
    img: bpy.types.Image,
    name: str,
    colorspace: str = "sRGB",
    use_jpeg: bool = False,
    jpeg_quality: int = 90,
) -> bpy.types.Image:
    """Encodes a Blender generated image cleanly as JPEG or PNG in a temp folder, reloads it
    as a FILE-backed image, and packs its exact encoded bytes into the Blender scene so
    `export_image_format='AUTO'` writes compact, valid glTF 2.0 `baseColorTexture` / ORM / Emissive."""
    tmp = Path(tempfile.mkdtemp(prefix="ironreef_v2_img_"))
    try:
        scene = bpy.context.scene
        prev_fmt = scene.render.image_settings.file_format
        prev_q = scene.render.image_settings.quality
        prev_cm = scene.render.image_settings.color_mode

        ext = ".jpg" if use_jpeg else ".png"
        out_f = tmp / f"{name}{ext}"
        scene.render.image_settings.file_format = "JPEG" if use_jpeg else "PNG"
        scene.render.image_settings.color_mode = "RGB"
        if use_jpeg:
            scene.render.image_settings.quality = jpeg_quality
        img.file_format = "JPEG" if use_jpeg else "PNG"
        img.filepath_raw = str(out_f)
        img.save()

        loaded = bpy.data.images.load(str(out_f), check_existing=False)
        loaded.name = name
        loaded.colorspace_settings.name = colorspace
        loaded.pack()

        bpy.data.images.remove(img)

        scene.render.image_settings.file_format = prev_fmt
        scene.render.image_settings.quality = prev_q
        scene.render.image_settings.color_mode = prev_cm
        return loaded
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def enhance_pbr_textures_1k(
    obj: bpy.types.Object,
    asset_id: str,
    spec: dict,
    albedo_size: int = 1024,
    orm_size: int = 1024,
    albedo_jpeg: bool = True,
    jpeg_quality: int = 90,
) -> None:
    """Packs crisp 1K Albedo + synthesized ORM (AO/Roughness/Metallic) + Emissive maps
    tailored for Ironreef v2.0 bio-mechanical chitin-steel, bronze/titanium, and weathered
    Aegis dreadnought titanium plating with glowing cyan/gold or amber/crimson emissives.
    """
    if not obj.data.materials:
        mat = kit.make_pbr_material(f"{asset_id}_PBR", "#2B3D52", metallic=0.60, roughness=0.38)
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

        alb_node = None
        for nd in nodes:
            if nd.type == "TEX_IMAGE" and nd.image is not None and not nd.image.name.endswith(("_orm", "_emissive")):
                alb_node = nd
                break
        if alb_node is None:
            continue

        orig_img = alb_node.image
        if orig_img.size[0] != albedo_size or orig_img.size[1] != albedo_size:
            orig_img.scale(albedo_size, albedo_size)

        w, h = orig_img.size[0], orig_img.size[1]
        buf = np.empty(w * h * 4, dtype=np.float32)
        orig_img.pixels.foreach_get(buf)
        rgba = buf.reshape(h, w, 4)
        rgb = rgba[:, :, :3]

        # Replace Hunyuan3D's raw packed 2K buffer with a fresh encoded 1K albedo image
        tmp_alb = bpy.data.images.new(f"{asset_id}_albedo_tmp", width=w, height=h, alpha=False)
        tmp_alb.colorspace_settings.name = "sRGB"
        tmp_alb.pixels.foreach_set(rgba.ravel())
        new_alb = _pack_image_encoded(
            tmp_alb,
            name=f"{asset_id}_albedo",
            colorspace="sRGB",
            use_jpeg=albedo_jpeg,
            jpeg_quality=jpeg_quality,
        )
        alb_node.image = new_alb
        if orig_img.users == 0:
            bpy.data.images.remove(orig_img)

        # Sample source pixels for ORM and Emissive at orm_size (1024 default, 512 fallback if over MB cap)
        if orm_size == w:
            rgb_o = rgb
        else:
            ys = np.linspace(0, h - 1, orm_size).astype(np.int32)
            xs = np.linspace(0, w - 1, orm_size).astype(np.int32)
            rgb_o = rgb[np.ix_(ys, xs)]

        r, g, b = rgb_o[:, :, 0], rgb_o[:, :, 1], rgb_o[:, :, 2]
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

        # 1. Synthesize crisp ORM map (R=AO, G=Roughness, B=Metallic)
        ao = np.clip(0.56 + 0.62 * np.sqrt(np.clip(luma, 0.0, 1.0)), 0.36, 1.0)
        rough_base = float(spec.get("roughness_bias", 0.38))
        metal_base = float(spec.get("metallic_bias", 0.62))
        rough = np.clip(rough_base + 0.30 * (1.0 - luma) - 0.08 * np.abs(b - r), 0.18, 0.88)
        metal = np.clip(metal_base * np.clip((luma - 0.05) / 0.34, 0.18, 1.0), 0.10, 0.88)

        # Gentle 6-bit quantization keeps visual gradients indistinguishable while making PNG ~50% smaller
        ao = np.round(ao * 63.0) / 63.0
        rough = np.round(rough * 63.0) / 63.0
        metal = np.round(metal * 63.0) / 63.0

        orm_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
        orm_rgba[:, :, 0] = ao
        orm_rgba[:, :, 1] = rough
        orm_rgba[:, :, 2] = metal

        # Clear any stale ORM / Emissive nodes if re-running budget pass (compare by name, never Python `is` on bpy wrappers!)
        alb_name = alb_node.name
        for nd in list(nodes):
            if nd.type in ("TEX_IMAGE", "SEPARATE_COLOR", "GROUP") and nd.name != alb_name:
                nodes.remove(nd)
        for inp_name in ("Base Color", "Roughness", "Metallic", "Emission Color"):
            inp = bsdf.inputs.get(inp_name)
            if inp:
                for lk in list(inp.links):
                    links.remove(lk)
        links.new(alb_node.outputs["Color"], bsdf.inputs["Base Color"])

        tmp_orm = bpy.data.images.new(f"{asset_id}_orm_tmp", width=orm_size, height=orm_size, alpha=False)
        tmp_orm.colorspace_settings.name = "Non-Color"
        tmp_orm.pixels.foreach_set(orm_rgba.ravel())
        orm_img = _pack_image_encoded(tmp_orm, name=f"{asset_id}_orm", colorspace="Non-Color", use_jpeg=False)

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

        # 2. Synthesize Emissive map for cyan/gold mandibles/emitters or amber/crimson reactor cores
        em_mode = spec.get("emissive_mode", "cyan_gold")
        em_mask = np.zeros((orm_size, orm_size), dtype=np.float32)
        if em_mode in ("cyan_gold", "both"):
            cyan_m = (
                np.clip((b - r - 0.10) * 3.8, 0.0, 1.0)
                * np.clip((g - r - 0.05) * 3.8, 0.0, 1.0)
                * np.clip((b + g - 0.52) * 2.4, 0.0, 1.0)
            )
            gold_m = (
                np.clip((r - b - 0.24) * 3.2, 0.0, 1.0)
                * np.clip((g - b - 0.14) * 3.2, 0.0, 1.0)
                * np.clip((r + g - 0.92) * 2.8, 0.0, 1.0)
            )
            em_mask = np.maximum(em_mask, np.maximum(cyan_m, gold_m * 0.9))
        if em_mode in ("amber_crimson", "both"):
            crimson_m = (
                np.clip((r - b - 0.24) * 3.4, 0.0, 1.0)
                * np.clip((r - g - 0.08) * 3.2, 0.0, 1.0)
                * np.clip((r - 0.44) * 3.2, 0.0, 1.0)
            )
            amber_m = (
                np.clip((r - b - 0.26) * 3.4, 0.0, 1.0)
                * np.clip((g - b - 0.10) * 3.0, 0.0, 1.0)
                * np.clip((r - 0.54) * 3.4, 0.0, 1.0)
            )
            em_mask = np.maximum(em_mask, np.maximum(crimson_m, amber_m))

        # Hard zero noise floor so dark hull regions compress cleanly in PNG
        em_mask = np.where(em_mask > 0.08, em_mask, 0.0)
        if float(em_mask.max()) > 0.20:
            em_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
            em_rgba[:, :, 0] = np.clip(r * em_mask * 1.45, 0.0, 1.0)
            em_rgba[:, :, 1] = np.clip(g * em_mask * 1.45, 0.0, 1.0)
            em_rgba[:, :, 2] = np.clip(b * em_mask * 1.45, 0.0, 1.0)
            tmp_em = bpy.data.images.new(f"{asset_id}_emissive_tmp", width=orm_size, height=orm_size, alpha=False)
            tmp_em.colorspace_settings.name = "sRGB"
            tmp_em.pixels.foreach_set(em_rgba.ravel())
            em_img = _pack_image_encoded(tmp_em, name=f"{asset_id}_emissive", colorspace="sRGB", use_jpeg=False)

            em_node = nodes.new("ShaderNodeTexImage")
            em_node.image = em_img
            em_node.location = (-600, -480)
            if "Emission Color" in bsdf.inputs:
                links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = float(spec.get("emissive_strength", 2.6))


def _add_bone(ebones, name: str, head, tail, parent=None, connect: bool = False):
    b = ebones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if (b.tail - b.head).length < 0.02:
        b.tail = b.head + Vector((0.0, 0.0, 0.06))
    if parent is not None:
        b.parent = parent
        b.use_connect = connect
    return b


def build_skeleton_and_skin(obj: bpy.types.Object, asset_id: str, rig_type: str) -> tuple[bpy.types.Object, dict[str, Matrix]]:
    """Builds bespoke articulated skeletons for Leech-Swarmer, Shield-Tender, and Kraken-Core
    with deterministic anti-bleed skinning strictly capped at <= 4 bone weights per vertex.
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

    bone_defs: dict[str, tuple[Vector, Vector, float, str]] = {}

    def reg(name, head, tail, parent=None, connect=False, rscale=1.0, tag="core"):
        b = _add_bone(eb, name, head, tail, parent=parent, connect=connect)
        bone_defs[name] = (Vector(head), Vector(tail), rscale, tag)
        return b

    if rig_type == "leech_swarmer":
        # Bio-mechanical lamprey/leech facing +Y: siphon mandibles at +Y, lateral fins +/-X, segmented tail -Y
        pelvis = reg("pelvis", (0.0, hd * 0.05, h * 0.50), (0.0, hd * 0.42, h * 0.52), rscale=1.45, tag="core")
        head = reg("head", (0.0, hd * 0.42, h * 0.52), (0.0, hd * 0.88, h * 0.50), pelvis, True, rscale=1.25, tag="head")
        reg("mandible.L", (-hw * 0.18, hd * 0.68, h * 0.48), (-hw * 0.34, hd * 0.98, h * 0.46), head, False, rscale=0.85, tag="left")
        reg("mandible.R", (hw * 0.18, hd * 0.68, h * 0.48), (hw * 0.34, hd * 0.98, h * 0.46), head, False, rscale=0.85, tag="right")
        reg("fin.L", (-hw * 0.24, hd * 0.22, h * 0.46), (-hw * 0.95, -hd * 0.05, h * 0.44), pelvis, False, rscale=1.05, tag="left")
        reg("fin.R", (hw * 0.24, hd * 0.22, h * 0.46), (hw * 0.95, -hd * 0.05, h * 0.44), pelvis, False, rscale=1.05, tag="right")
        t1 = reg("tail_01", (0.0, hd * 0.05, h * 0.50), (0.0, -hd * 0.32, h * 0.48), pelvis, False, rscale=1.20, tag="tail")
        t2 = reg("tail_02", (0.0, -hd * 0.32, h * 0.48), (0.0, -hd * 0.66, h * 0.47), t1, True, rscale=1.10, tag="tail")
        reg("tail_03", (0.0, -hd * 0.66, h * 0.47), (0.0, -hd * 0.98, h * 0.46), t2, True, rscale=1.00, tag="tail")

    elif rig_type == "shield_tender":
        # Armored pelagic jellyfish / saucer repair-shield drone: dome core + emitter ring + 4 tendrils
        pelvis = reg("pelvis", (0.0, 0.0, h * 0.56), (0.0, 0.0, h * 0.78), rscale=1.65, tag="dome")
        reg("beacon_crown", (0.0, 0.0, h * 0.78), (0.0, 0.0, h * 0.98), pelvis, True, rscale=1.10, tag="dome")
        reg("emitter_ring", (0.0, 0.0, h * 0.56), (0.0, 0.0, h * 0.38), pelvis, False, rscale=1.30, tag="core")
        quads = (
            ("fl", -1.0, 1.0),
            ("fr", 1.0, 1.0),
            ("bl", -1.0, -1.0),
            ("br", 1.0, -1.0),
        )
        for qname, sx, sy in quads:
            tx0, ty0 = sx * hw * 0.42, sy * hd * 0.42
            tx1, ty1 = sx * hw * 0.62, sy * hd * 0.62
            tx2, ty2 = sx * hw * 0.52, sy * hd * 0.52
            u = reg(f"tendril_{qname}_01", (tx0, ty0, h * 0.46), (tx1, ty1, h * 0.24), pelvis, False, rscale=0.95, tag=f"quad_{qname}")
            reg(f"tendril_{qname}_02", (tx1, ty1, h * 0.24), (tx2, ty2, h * 0.03), u, True, rscale=0.90, tag=f"quad_{qname}")

    elif rig_type == "kraken_core":
        # Colossal Aegis Dreadnought AI War-Machine: octagonal reactor core + 3 cooling pylons + 4 weapon booms
        pelvis = reg("pelvis", (0.0, 0.0, h * 0.42), (0.0, 0.0, h * 0.68), rscale=1.80, tag="chassis")
        reg("core_eye", (0.0, hd * 0.22, h * 0.56), (0.0, hd * 0.78, h * 0.56), pelvis, False, rscale=1.15, tag="front")
        # 3 radial protruding thermal cooling pylons around crown/shoulders (120 deg spacing)
        for idx, deg in enumerate((0.0, 120.0, 240.0), start=1):
            rad = math.radians(deg + 60.0)  # rear + left-front + right-front symmetry
            px0, py0 = math.sin(rad) * hw * 0.28, math.cos(rad) * hd * 0.28
            px1, py1 = math.sin(rad) * hw * 0.56, math.cos(rad) * hd * 0.56
            reg(f"pylon_0{idx}", (px0, py0, h * 0.72), (px1, py1, h * 0.98), pelvis, False, rscale=1.05, tag="pylon")
        # 4 heavy mechanical kraken-tentacle weapon booms extending outward/downward
        booms = (
            ("fl", -1.0, 1.0),
            ("fr", 1.0, 1.0),
            ("bl", -1.0, -1.0),
            ("br", 1.0, -1.0),
        )
        for btag, sx, sy in booms:
            bx0, by0 = sx * hw * 0.36, sy * hd * 0.34
            bx1, by1 = sx * hw * 0.76, sy * hd * 0.68
            bx2, by2 = sx * hw * 0.96, sy * hd * 0.86
            u = reg(f"boom_{btag}_01", (bx0, by0, h * 0.44), (bx1, by1, h * 0.26), pelvis, False, rscale=1.15, tag=f"quad_{btag}")
            reg(f"boom_{btag}_02", (bx1, by1, h * 0.26), (bx2, by2, h * 0.06), u, True, rscale=1.10, tag=f"quad_{btag}")

    bpy.ops.object.mode_set(mode="OBJECT")

    rest_mats: dict[str, Matrix] = {b.name: b.matrix_local.to_3x3() for b in arm_data.bones}

    # Deterministic smooth segment-distance skinning strictly capped at <= 4 weights/vertex
    obj.vertex_groups.clear()
    vgroups = {bname: obj.vertex_groups.new(name=bname) for bname in bone_defs}

    bnames = list(bone_defs.keys())
    heads = np.array([bone_defs[n][0] for n in bnames], dtype=np.float32)
    tails = np.array([bone_defs[n][1] for n in bnames], dtype=np.float32)
    rscales = np.array([bone_defs[n][2] for n in bnames], dtype=np.float32)
    tags = [bone_defs[n][3] for n in bnames]
    segs = tails - heads
    seg_len2 = np.maximum(np.sum(segs * segs, axis=1), 1e-6)

    n_verts = len(obj.data.vertices)
    vpos = np.empty(n_verts * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_verts, 3)

    sigma = max(0.08, 0.14 * max(w, d, h))
    inv_2sig2 = 1.0 / (2.0 * sigma * sigma)

    is_left = np.array([n.endswith(".L") or "_fl_" in n or "_bl_" in n for n in bnames], dtype=bool)
    is_right = np.array([n.endswith(".R") or "_fr_" in n or "_br_" in n for n in bnames], dtype=bool)
    is_front_q = np.array(["_fl_" in n or "_fr_" in n for n in bnames], dtype=bool)
    is_back_q = np.array(["_bl_" in n or "_br_" in n for n in bnames], dtype=bool)
    is_pylon = np.array([t == "pylon" for t in tags], dtype=bool)
    is_tendril_or_boom = np.array([t.startswith("quad_") for t in tags], dtype=bool)

    chunk = 4096
    top_indices = np.zeros((n_verts, 4), dtype=np.int32)
    top_weights = np.zeros((n_verts, 4), dtype=np.float32)

    for s in range(0, n_verts, chunk):
        e = min(n_verts, s + chunk)
        p = vpos[s:e]
        diff = p[:, None, :] - heads[None, :, :]
        t_proj = np.clip(np.sum(diff * segs[None, :, :], axis=2) / seg_len2[None, :], 0.0, 1.0)
        closest = heads[None, :, :] + t_proj[:, :, None] * segs[None, :, :]
        dist2 = np.sum((p[:, None, :] - closest) ** 2, axis=2)
        eff_dist2 = dist2 / (rscales[None, :] ** 2)
        weights = np.exp(-eff_dist2 * inv_2sig2)

        vx, vy, vz = p[:, 0], p[:, 1], p[:, 2]
        if np.any(is_left):
            mr = vx > 0.05 * w
            if np.any(mr):
                weights[np.ix_(mr, is_left)] *= 0.01
        if np.any(is_right):
            ml = vx < -0.05 * w
            if np.any(ml):
                weights[np.ix_(ml, is_right)] *= 0.01
        if np.any(is_front_q):
            mb = vy < -0.05 * d
            if np.any(mb):
                weights[np.ix_(mb, is_front_q)] *= 0.02
        if np.any(is_back_q):
            mf = vy > 0.05 * d
            if np.any(mf):
                weights[np.ix_(mf, is_back_q)] *= 0.02
        if np.any(is_pylon):
            m_low = vz < h * 0.58
            if np.any(m_low):
                weights[np.ix_(m_low, is_pylon)] *= 0.02
        if np.any(is_tendril_or_boom):
            m_high = vz > h * 0.65
            if np.any(m_high):
                weights[np.ix_(m_high, is_tendril_or_boom)] *= 0.03

        k = min(4, len(bnames))
        part = np.argpartition(-weights, k - 1, axis=1)[:, :k]
        row_idx = np.arange(e - s)[:, None]
        w_top = weights[row_idx, part]
        w_max = np.maximum(w_top.max(axis=1, keepdims=True), 1e-12)
        w_top = np.where(w_top >= w_max * 0.04, w_top, 0.0)
        w_sum = np.maximum(w_top.sum(axis=1, keepdims=True), 1e-12)
        w_top /= w_sum

        top_indices[s:e, :k] = part
        top_weights[s:e, :k] = w_top

    for vi in range(n_verts):
        for j in range(4):
            wt = float(top_weights[vi, j])
            if wt > 1e-4:
                vgroups[bnames[int(top_indices[vi, j])]].add([vi], wt, "REPLACE")

    obj.parent = arm_obj
    arm_mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    return arm_obj, rest_mats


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

    if rig_type == "leech_swarmer":
        wave = 12.0 if clip_name == "idle" else (24.0 if clip_name == "boost" else 18.0)
        pose = {
            "pelvis": (2.5 * s, 0.0, 7.0 * s),
            "head": (-3.0 * c, 0.0, -7.0 * s),
            "mandible.L": (0.0, 0.0, 8.0 + 6.0 * max(0.0, s)),
            "mandible.R": (0.0, 0.0, -(8.0 + 6.0 * max(0.0, s))),
            "fin.L": (0.0, -14.0 * s, 10.0 * c),
            "fin.R": (0.0, 14.0 * s, -10.0 * c),
            "tail_01": (3.0 * s, 0.0, wave * math.sin(p - 0.6)),
            "tail_02": (4.0 * c, 0.0, wave * 1.15 * math.sin(p - 1.3)),
            "tail_03": (5.0 * s, 0.0, wave * 1.30 * math.sin(p - 2.0)),
        }
        off = Vector((0.0, 0.0, amp * 0.8 * s))
        if clip_name == "boost":
            pose["pelvis"] = (-8.0, 0.0, 10.0 * s)
            pose["fin.L"] = (0.0, -24.0 * s, -18.0)
            pose["fin.R"] = (0.0, 24.0 * s, 18.0)
            off = Vector((0.0, amp * 1.1, amp * 0.5 * s))
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose["pelvis"] = (-4.0, sgn * 28.0, sgn * 12.0)
            pose["tail_01"] = (0.0, 0.0, sgn * 16.0)
            pose["tail_02"] = (0.0, 0.0, sgn * 20.0)
        elif clip_name in ("attack_primary", "harpoon_cast"):
            b = _bump(t, 0.08, 0.34, 0.90)
            pose["pelvis"] = (-10.0 * b, 0.0, 0.0)
            pose["head"] = (-8.0 * b, 0.0, 0.0)
            pose["mandible.L"] = (0.0, 0.0, 34.0 * b)
            pose["mandible.R"] = (0.0, 0.0, -34.0 * b)
            pose["fin.L"] = (0.0, 22.0 * b, -16.0 * b)
            pose["fin.R"] = (0.0, -22.0 * b, 16.0 * b)
            off = Vector((0.0, amp * 2.4 * b, 0.0))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.28, 0.95)
            pose["pelvis"] = (22.0 * b, 24.0 * b, -16.0 * b)
            pose["head"] = (18.0 * b, -14.0 * b, 0.0)
            pose["tail_01"] = (-16.0 * b, 0.0, 22.0 * b)
            off = Vector((0.0, -amp * 1.6 * b, 0.0))
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (28.0 * f, 110.0 * f, 18.0 * f)
            pose["mandible.L"] = (0.0, 0.0, 26.0 * f)
            pose["mandible.R"] = (0.0, 0.0, -26.0 * f)
            pose["tail_02"] = (-22.0 * f, 0.0, 24.0 * f)
            off = Vector((0.0, 0.0, -height * 0.22 * f))

    elif rig_type == "shield_tender":
        # Graceful saucer/jellyfish hover pulse + articulated stabilizer tendrils
        sway = 12.0 if clip_name == "idle" else 20.0
        pose = {
            "pelvis": (3.0 * s, 3.0 * c, 4.0 * s),
            "beacon_crown": (-2.0 * s, 0.0, 12.0 * s),
            "emitter_ring": (0.0, 0.0, 24.0 * s),
            "tendril_fl_01": (sway * s, -sway * c, 0.0),
            "tendril_fl_02": (sway * 1.2 * c, -sway * 0.8 * s, 0.0),
            "tendril_fr_01": (sway * c, sway * s, 0.0),
            "tendril_fr_02": (sway * 1.2 * s, sway * 0.8 * c, 0.0),
            "tendril_bl_01": (-sway * s, -sway * c, 0.0),
            "tendril_bl_02": (-sway * 1.2 * c, -sway * 0.8 * s, 0.0),
            "tendril_br_01": (-sway * c, sway * s, 0.0),
            "tendril_br_02": (-sway * 1.2 * s, sway * 0.8 * c, 0.0),
        }
        off = Vector((0.0, 0.0, amp * 1.2 * s))
        if clip_name in ("move", "boost"):
            tilt = -18.0 if clip_name == "boost" else -10.0
            pose["pelvis"] = (tilt, 3.0 * s, 0.0)
            for q in ("fl", "fr", "bl", "br"):
                pose[f"tendril_{q}_01"] = (18.0 + 8.0 * s, 0.0, 0.0)
                pose[f"tendril_{q}_02"] = (22.0 + 10.0 * c, 0.0, 0.0)
            off = Vector((0.0, amp * 0.6, amp * 0.9 * s))
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose["pelvis"] = (-6.0, sgn * 22.0, sgn * 8.0)
        elif clip_name in ("attack_primary", "harpoon_cast"):
            # Flare tendrils outward & surge central Aegis shield-repair emitter ring
            b = _bump(t, 0.08, 0.36, 0.92)
            pose["pelvis"] = (-6.0 * b, 0.0, 18.0 * b)
            pose["emitter_ring"] = (0.0, 0.0, 65.0 * b)
            pose["tendril_fl_01"] = (-26.0 * b, 24.0 * b, 0.0)
            pose["tendril_fr_01"] = (-26.0 * b, -24.0 * b, 0.0)
            pose["tendril_bl_01"] = (26.0 * b, 24.0 * b, 0.0)
            pose["tendril_br_01"] = (26.0 * b, -24.0 * b, 0.0)
            off = Vector((0.0, 0.0, amp * 1.8 * b))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.30, 0.95)
            pose["pelvis"] = (20.0 * b, 18.0 * b, -14.0 * b)
            for q in ("fl", "fr", "bl", "br"):
                pose[f"tendril_{q}_01"] = (24.0 * b, 0.0, 0.0)
            off = Vector((0.0, -amp * 1.4 * b, -amp * 0.8 * b))
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (48.0 * f, 62.0 * f, 20.0 * f)
            for q in ("fl", "fr", "bl", "br"):
                pose[f"tendril_{q}_01"] = (-32.0 * f, 0.0, 0.0)
            off = Vector((0.0, 0.0, -height * 0.24 * f))

    elif rig_type == "kraken_core":
        # Monumental Dreadnought AI War-Machine: heavy hydraulic thrum + 3 thermal pylons + 4 weapon booms
        sway = 8.0 if clip_name == "idle" else 14.0
        pose = {
            "pelvis": (1.8 * s, 1.5 * c, 3.0 * s),
            "core_eye": (-2.0 * s, 0.0, 6.0 * c),
            "pylon_01": (4.0 * s, 0.0, 0.0),
            "pylon_02": (-3.0 * c, 4.0 * s, 0.0),
            "pylon_03": (-3.0 * s, -4.0 * c, 0.0),
            "boom_fl_01": (sway * s, -sway * 0.7 * c, 6.0 * s),
            "boom_fl_02": (sway * 1.2 * c, -sway * s, 0.0),
            "boom_fr_01": (sway * c, sway * 0.7 * s, -6.0 * c),
            "boom_fr_02": (sway * 1.2 * s, sway * c, 0.0),
            "boom_bl_01": (-sway * s, -sway * 0.6 * c, -5.0 * s),
            "boom_bl_02": (-sway * 1.1 * c, -sway * 0.8 * s, 0.0),
            "boom_br_01": (-sway * c, sway * 0.6 * s, 5.0 * c),
            "boom_br_02": (-sway * 1.1 * s, sway * 0.8 * c, 0.0),
        }
        off = Vector((0.0, 0.0, amp * 0.65 * s))
        if clip_name in ("move", "boost"):
            tilt = -12.0 if clip_name == "boost" else -6.0
            pose["pelvis"] = (tilt, 2.0 * s, 4.0 * s)
            pose["boom_fl_01"] = (14.0 + 10.0 * s, 8.0 * c, -10.0)
            pose["boom_fr_01"] = (14.0 - 10.0 * s, -8.0 * c, 10.0)
            pose["boom_bl_01"] = (18.0 - 8.0 * s, 6.0 * c, 0.0)
            pose["boom_br_01"] = (18.0 + 8.0 * s, -6.0 * c, 0.0)
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose["pelvis"] = (-4.0, sgn * 14.0, sgn * 10.0)
        elif clip_name in ("attack_primary", "harpoon_cast"):
            # Containment laser grid sweep + pylon heat-vent flare + forward weapon boom strike
            b = _bump(t, 0.08, 0.36, 0.92)
            pose["pelvis"] = (-8.0 * b, 0.0, 16.0 * math.sin(p) * b)
            pose["core_eye"] = (-6.0 * b, 0.0, 0.0)
            pose["pylon_01"] = (-16.0 * b, 0.0, 0.0)
            pose["pylon_02"] = (14.0 * b, -14.0 * b, 0.0)
            pose["pylon_03"] = (14.0 * b, 14.0 * b, 0.0)
            pose["boom_fl_01"] = (-28.0 * b, 18.0 * b, -16.0 * b)
            pose["boom_fl_02"] = (-22.0 * b, 0.0, 0.0)
            pose["boom_fr_01"] = (-28.0 * b, -18.0 * b, 16.0 * b)
            pose["boom_fr_02"] = (-22.0 * b, 0.0, 0.0)
            off = Vector((0.0, amp * 1.4 * b, amp * 0.6 * b))
        elif clip_name == "hit_stagger":
            b = _bump(t, 0.0, 0.30, 0.95)
            pose["pelvis"] = (14.0 * b, 12.0 * b, -10.0 * b)
            pose["pylon_01"] = (18.0 * b, 0.0, 0.0)
            pose["pylon_02"] = (-14.0 * b, 14.0 * b, 0.0)
            pose["pylon_03"] = (-14.0 * b, -14.0 * b, 0.0)
            pose["boom_fl_01"] = (24.0 * b, -18.0 * b, 0.0)
            pose["boom_fr_01"] = (24.0 * b, 18.0 * b, 0.0)
            off = Vector((0.0, -amp * 1.5 * b, -amp * 0.7 * b))
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (28.0 * f, 32.0 * f, 12.0 * f)
            pose["pylon_01"] = (24.0 * f, 0.0, 0.0)
            pose["pylon_02"] = (-20.0 * f, 20.0 * f, 0.0)
            pose["pylon_03"] = (-20.0 * f, -20.0 * f, 0.0)
            for btag in ("fl", "fr", "bl", "br"):
                pose[f"boom_{btag}_01"] = (26.0 * f, 0.0, 0.0)
            off = Vector((0.0, 0.0, -height * 0.16 * f))

    return pose, off


def bake_all_nla_clips(arm_obj: bpy.types.Object, rest_mats: dict[str, Matrix], rig_type: str, height: float) -> list[str]:
    """Bakes all 9 Blender 5.2 slotted NLA animation clips starting at frame 0."""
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

    for pb in arm_obj.pose.bones:
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.location = (0.0, 0.0, 0.0)
    return baked_names


def attach_sockets_and_proxies(root_obj: bpy.types.Object, mesh_obj: bpy.types.Object, spec: dict) -> None:
    """Attaches gameplay sockets (`grip`, `tip`, `crown`), fitted `team_band`, and hidden `UCX_` convex collider."""
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z
    rt = spec["rig_type"]

    if rt == "leech_swarmer":
        grip_xyz = (0.0, hi.y * 0.85, h * 0.50)
        tip_xyz = (0.0, hi.y * 0.98, h * 0.50)
    elif rt == "shield_tender":
        grip_xyz = (0.0, 0.0, h * 0.42)
        tip_xyz = (0.0, hi.y * 0.85, h * 0.48)
    else:  # kraken_core
        grip_xyz = (0.0, hi.y * 0.72, h * 0.56)
        tip_xyz = (0.0, hi.y * 0.92, h * 0.56)

    def _add_socket(sname: str, loc: tuple[float, float, float]):
        emp = bpy.data.objects.new(sname, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.14
        emp.location = loc
        emp.parent = root_obj
        bpy.context.collection.objects.link(emp)

    _add_socket("grip", grip_xyz)
    _add_socket("tip", tip_xyz)
    _add_socket("crown", (0.0, 0.0, round(h * 0.85, 4)))

    if spec.get("add_team_band", False):
        mat = bpy.data.materials.new(name="team_tint")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = kit.hex_to_linear_rgba("#C8CCD0")
            bsdf.inputs["Metallic"].default_value = 0.45
            bsdf.inputs["Roughness"].default_value = 0.50

        band_r = min(w, d) * 0.24
        band_z = h * 0.62
        bpy.ops.mesh.primitive_torus_add(
            major_radius=max(0.18, band_r),
            minor_radius=max(0.035, band_r * 0.12),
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

    proxy = kit.build_convex_collision_proxy(mesh_obj, target_tris=64, prefix="UCX_")
    proxy.data.name = proxy.name
    proxy.parent = root_obj


def export_roster_glb(out_path: Path, has_rig: bool) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    kwargs = dict(
        filepath=str(out_path.resolve()),
        export_format="GLB",
        export_yup=True,
        export_apply=not has_rig,  # NEVER apply modifiers on skinned meshes or skins are stripped!
        export_skins=has_rig,
        export_all_influences=False,  # Strictly <= 4 bone weights per vertex
        export_animations=has_rig,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=has_rig,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="AUTO",
        export_jpeg_quality=90,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_vertex_color="ACTIVE")
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)


def _render_4angle_turntable(glb_path: Path, out_png_path: Path, clay_mode: bool, panel_size: int = 448) -> str:
    """Renders 4-angle turntable (Front 0 deg, 3/4 38 deg, Side 90 deg, Back 180 deg)
    with UCX_ collision proxies and team_band strictly hidden/removed."""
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

    if clay_mode:
        clay_mat = bpy.data.materials.new(name="StudioAuditGrayClay")
        clay_mat.use_nodes = True
        bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.38, 0.39, 0.42, 1.0)
            bsdf.inputs["Metallic"].default_value = 0.0
            bsdf.inputs["Roughness"].default_value = 0.46
        for m in visual_meshes:
            m.data.materials.clear()
            m.data.materials.append(clay_mat)

    min_v = [float("inf")] * 3
    max_v = [float("-inf")] * 3
    for m in visual_meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            for ax in range(3):
                min_v[ax] = min(min_v[ax], wc[ax])
                max_v[ax] = max(max_v[ax], wc[ax])

    center = Vector([(min_v[i] + max_v[i]) * 0.5 for i in range(3)])
    span = max(max_v[0] - min_v[0], max_v[1] - min_v[1], max_v[2] - min_v[2], 0.5)

    for lname, energy, rot in (
        ("KeyLight", 3.6 if clay_mode else 4.2, (math.radians(52), 0.0, math.radians(36))),
        ("FillLight", 1.4 if clay_mode else 1.8, (math.radians(65), 0.0, math.radians(-55))),
        ("RimLight", 2.8 if clay_mode else 3.0, (math.radians(118), 0.0, math.radians(160))),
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
        scene.world = bpy.data.worlds.new("AuditWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.05, 0.06, 1.0)

    cam_data = bpy.data.cameras.new("AuditCam")
    cam_data.lens = 60.0
    cam_obj = bpy.data.objects.new("AuditCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    target_empty = bpy.data.objects.new("AuditTarget", None)
    target_empty.location = center
    bpy.context.collection.objects.link(target_empty)
    track = cam_obj.constraints.new(type="TRACK_TO")
    track.target = target_empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"

    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size
    scene.render.image_settings.file_format = "PNG"

    tmp_dir = Path(tempfile.mkdtemp(prefix="ironreef_v2_turn_"))
    dist = span * 1.85
    panel_paths = []
    # Character faces +Y in Blender (glTF -Z), so 0 deg places camera in front (+Y) looking toward -Y
    for idx, deg in enumerate((0.0, 38.0, 90.0, 180.0)):
        rad = math.radians(deg)
        cam_obj.location = (
            center.x + math.sin(rad) * dist,
            center.y + math.cos(rad) * dist,
            center.z + span * 0.14,
        )
        p_out = tmp_dir / f"panel_{idx}.png"
        scene.render.filepath = str(p_out)
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p_out)

    out_p = out_png_path.resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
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
        out_im = bpy.data.images.new("TurnSheet", width=panel_size * 4, height=panel_size, alpha=False)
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
    bvs = gltf.get("bufferViews") or []
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    tris = 0
    prims = 0
    has_color0 = False
    for mesh in gltf.get("meshes") or []:
        mname = str(mesh.get("name") or "").lower()
        if mname.startswith(("ucx_", "ubx_", "usp_", "ucp_")) or mname == "team_band":
            continue
        for pr in mesh.get("primitives") or []:
            prims += 1
            attrs = pr.get("attributes") or {}
            if "COLOR_0" in attrs:
                has_color0 = True
            pos_i = attrs.get("POSITION")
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
    nodes = [str(n.get("name") or "") for n in gltf.get("nodes") or []]
    sockets_found = [s for s in ("grip", "tip", "crown") if s in nodes]
    has_ucx = any(n.lower().startswith("ucx_") for n in nodes)
    img_info = [
        {
            "name": im.get("name"),
            "mime": im.get("mimeType"),
            "kb": round(bvs[im["bufferView"]]["byteLength"] / 1024.0, 1) if "bufferView" in im else 0.0,
        }
        for im in gltf.get("images") or []
    ]
    has_base_tex = any(
        "baseColorTexture" in (m.get("pbrMetallicRoughness") or {}) for m in (gltf.get("materials") or [])
    )
    return {
        "file_mb": round(glb_path.stat().st_size / (1024.0 * 1024.0), 3),
        "draco": "KHR_draco_mesh_compression" in exts,
        "tris": tris,
        "primitives": prims,
        "has_color0": has_color0,
        "has_base_color_tex": has_base_tex,
        "width": w,
        "height": h,
        "depth": d,
        "min_y": round(mins[1], 4),
        "zx_ratio": round(d / max(w, 1e-4), 3),
        "skins": len(gltf.get("skins") or []),
        "animations": len(gltf.get("animations") or []),
        "animation_names": [str(a.get("name")) for a in gltf.get("animations") or []],
        "sockets": sockets_found,
        "has_ucx": has_ucx,
        "images": img_info,
    }


def main():
    args = parse_args()
    raw_dir = Path(args.raw_dir)
    preview_dir = Path(args.preview_dir)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    QA_DIR.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    summary = {}
    for asset_id in args.ids:
        spec = ASSETS_V2[asset_id]
        raw_glb = raw_dir / f"{asset_id}.glb"
        if not raw_glb.exists():
            print(f"[SKIP] Missing raw Hunyuan3D GLB: {raw_glb}", flush=True)
            continue

        kit.reset_clean_scene()
        if args.inspect_raw:
            bpy.ops.import_scene.gltf(filepath=str(raw_glb.resolve()))
            for m in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
                lo, hi = get_mesh_bounds(m)
                sz = hi - lo
                print(f"[RAW] {asset_id} mesh={m.name} size=({sz.x:.3f}, {sz.y:.3f}, {sz.z:.3f}) imgs={len(bpy.data.images)}")
            continue

        yaw_deg = args.yaw_map.get(asset_id, float(spec["yaw_deg"]))
        print(f"\n=== Forging v2.0 asset {asset_id} (yaw={yaw_deg}deg, target_tris={spec['target_tris']}, max_mb={spec['max_mb']}) ===", flush=True)
        mesh_obj = clean_and_normalize_mesh(raw_glb, asset_id, spec, yaw_deg)

        # Pack crisp 1K PBR textures (1K JPEG q=90 albedo + 1K quantized lossless PNG ORM + 1K PNG emissive)
        enhance_pbr_textures_1k(mesh_obj, asset_id, spec, albedo_size=1024, orm_size=1024, albedo_jpeg=True, jpeg_quality=90)

        # Offline raytraced vertex AO + convex armor edge-wear curvature baked to COLOR_0 (0.0ms runtime GPU cost)
        ao_info = kit.bake_vertex_ao_and_curvature(
            mesh_obj,
            ao_rays=16,
            ao_distance=float(spec["ao_distance"]),
            ao_strength=0.38,
            curvature_strength=0.18,
            attribute_name="Col",
            auto_wire_into_materials=False,
        )
        print(f"[AO_BAKE] {asset_id} -> {json.dumps(ao_info)}", flush=True)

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

        # Strict size-cap enforcement: if over max_mb, downscale ORM/emissive to 512 (keeping crisp 1K albedo)
        if metrics["file_mb"] > float(spec["max_mb"]):
            print(f"[BUDGET] {asset_id} was {metrics['file_mb']} MB > {spec['max_mb']} MB; re-packing ORM/emissive at 512 + JPEG q=86 albedo...", flush=True)
            enhance_pbr_textures_1k(mesh_obj, asset_id, spec, albedo_size=1024, orm_size=512, albedo_jpeg=True, jpeg_quality=86)
            export_roster_glb(out_glb, has_rig=has_rig)
            metrics = inspect_glb_quick(out_glb)

        if not metrics["has_base_color_tex"]:
            raise RuntimeError(f"[{asset_id}] Exported GLB is missing baseColorTexture!")
        metrics["ao_bake"] = ao_info
        summary[asset_id] = metrics
        print(f"[EXPORTED] {out_glb.name} -> {json.dumps(metrics)}", flush=True)

        if not args.skip_clay:
            clay_png = QA_DIR / f"{asset_id}_clay_turntable.png"
            _render_4angle_turntable(out_glb, clay_png, clay_mode=True, panel_size=448)
            print(f"[CLAY_QA] {clay_png}", flush=True)

            tex_png = preview_dir / f"{asset_id}_textured_turntable.png"
            _render_4angle_turntable(out_glb, tex_png, clay_mode=False, panel_size=384)
            print(f"[TEX_PREVIEW] {tex_png}", flush=True)

    if summary:
        summary_path = TEMP_ROOT / "forge_v2_summary.json"
        summary_path.parent.mkdir(parents=True, exist_ok=True)
        summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print("\n=== FORGE_V2_SUMMARY_JSON ===")
        print(json.dumps(summary, indent=2), flush=True)


if __name__ == "__main__":
    main()
