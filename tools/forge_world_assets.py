#!/usr/bin/env python3
"""Ironreef: Deepwater Mech-Breaker — Headless Blender 5.2 Neural World Asset Forge.

Processes raw Hunyuan3D-2 textured `.glb` meshes from `%TEMP%\\ironreef_world_forge\\raw\\`
into game-ready, Draco-compressed glTF 2.0 `.glb` world landmarks and modular seabed scatter
assets under `assets/models/`, plus upgrades/weathers `prop_salvage_beacon.glb` with realistic
corroded marine steel and lower barnacle/sediment fouling.

Usage:
  & "C:\\GameDev\\apps\\blender\\blender.exe" -b --python tools/forge_world_assets.py -- [--only id1,id2] [--raw-dir path] [--yaw-override id:deg]

NEVER saves `.blend` files inside the workspace.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import shutil
import struct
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

import blender_asset_kit as kit  # noqa: E402

kit.bpy = bpy

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
TEX_DIR = PROJECT_ROOT / "assets" / "textures"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_world_forge"
DEFAULT_RAW_DIR = TEMP_ROOT / "raw"
DEFAULT_PREVIEWS_DIR = TEMP_ROOT / "previews"
LEGACY_ENV_PBR_DIR = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_env_pbr"

# Exact manifest specifications for all 8 Hunyuan3D neural world assets.
# Target dimensions are (width_X, height_Y, depth_Z) in glTF Y-up meters
# (which map to Blender X=width, Z=height, Y=depth).
NEURAL_WORLD_ASSETS: dict[str, dict] = {
    "prop_coral_outcrop": {
        "dims": (8.6, 5.2, 7.6),
        "target_tris": 17500,
        "tex_size": 1024,
        "roughness_bias": 0.78,
        "metallic_bias": 0.04,
        "emissive_mode": "cyan_anemone",
        "emissive_strength": 2.4,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "single",
        "ao_distance": 1.15,
    },
    "prop_sunken_wreck": {
        "dims": (11.0, 10.5, 24.0),
        "target_tris": 19500,
        "tex_size": 1024,
        "roughness_bias": 0.64,
        "metallic_bias": 0.42,
        "emissive_mode": "cyan_reactor",
        "emissive_strength": 3.4,
        "align_axis": "y",
        "yaw_deg": 0.0,
        "hero_collider": "single",
        "ao_distance": 1.85,
    },
    "prop_basalt_arch": {
        "dims": (18.0, 13.5, 8.2),
        "target_tris": 18000,
        "tex_size": 1024,
        "roughness_bias": 0.84,
        "metallic_bias": 0.05,
        "emissive_mode": "none",
        "emissive_strength": 0.0,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "arch",
        "ao_distance": 2.1,
    },
    "prop_hydrothermal_vent": {
        "dims": (8.2, 11.0, 7.8),
        "target_tris": 18000,
        "tex_size": 1024,
        "roughness_bias": 0.82,
        "metallic_bias": 0.08,
        "emissive_mode": "magma_only",
        "emissive_strength": 5.5,
        "align_axis": "none",
        "yaw_deg": 180.0,
        "hero_collider": "single",
        "ao_distance": 1.35,
    },
    "prop_scatter_reef_boulder": {
        "dims": (3.2, 2.1, 2.8),
        "target_tris": 5800,
        "tex_size": 512,
        "roughness_bias": 0.84,
        "metallic_bias": 0.04,
        "emissive_mode": "none",
        "emissive_strength": 0.0,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.55,
    },
    "prop_scatter_coral_cluster": {
        "dims": (2.6, 1.9, 2.4),
        "target_tris": 6200,
        "tex_size": 512,
        "roughness_bias": 0.78,
        "metallic_bias": 0.03,
        "emissive_mode": "none",
        "emissive_strength": 0.0,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.45,
    },
    "prop_scatter_basalt_slab": {
        "dims": (3.8, 2.4, 3.0),
        "target_tris": 5200,
        "tex_size": 512,
        "roughness_bias": 0.85,
        "metallic_bias": 0.05,
        "emissive_mode": "none",
        "emissive_strength": 0.0,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.60,
    },
    "prop_scatter_sponge_rubble": {
        "dims": (2.2, 1.8, 2.1),
        "target_tris": 6000,
        "tex_size": 512,
        "roughness_bias": 0.80,
        "metallic_bias": 0.03,
        "emissive_mode": "none",
        "emissive_strength": 0.0,
        "align_axis": "x",
        "yaw_deg": 0.0,
        "hero_collider": "none",
        "ao_distance": 0.42,
    },
}

ALL_ASSET_IDS = list(NEURAL_WORLD_ASSETS.keys()) + ["prop_salvage_beacon"]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="forge_world_assets.py")
    p.add_argument("--only", help="Comma-separated subset of asset ids")
    p.add_argument("--raw-dir", default=str(DEFAULT_RAW_DIR))
    p.add_argument("--previews-dir", default=str(DEFAULT_PREVIEWS_DIR))
    p.add_argument("--yaw-override", help="Comma-separated id:deg pairs e.g. prop_sunken_wreck:180")
    p.add_argument("--skip-previews", action="store_true")
    p.add_argument("--inspect-raw", action="store_true")
    p.add_argument("--composite-out", default="", help="Optional path for composite preview grid PNG")
    args = p.parse_args(argv)

    if args.only:
        ids = [x.strip() for x in args.only.split(",") if x.strip()]
        unknown = [x for x in ids if x not in ALL_ASSET_IDS]
        if unknown:
            raise SystemExit(f"Unknown asset ids: {unknown}")
        args.ids = ids
    else:
        args.ids = list(ALL_ASSET_IDS)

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


def compute_horizontal_pca_yaw(obj: bpy.types.Object, target_axis: str) -> float:
    """Computes horizontal rotation angle (radians around Z) aligning the mesh's longest
    XY principal axis with Blender +X ('x') or +Y ('y')."""
    if target_axis not in ("x", "y"):
        return 0.0
    n = len(obj.data.vertices)
    if n < 8:
        return 0.0
    coords = np.empty(n * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", coords)
    xy = coords.reshape(n, 3)[:, :2]
    xy_centered = xy - xy.mean(axis=0, keepdims=True)
    cov = np.cov(xy_centered.T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    # Only snap via PCA if horizontal footprint has meaningful elongation
    ratio = float(eigvals[1]) / max(float(eigvals[0]), 1e-6)
    if ratio < 1.12:
        return 0.0
    major = eigvecs[:, 1]  # unit vector of longest horizontal axis
    ang = math.atan2(float(major[1]), float(major[0]))
    if target_axis == "x":
        return -ang
    return (math.pi * 0.5) - ang


def clean_and_normalize_neural_mesh(
    raw_glb: Path,
    asset_id: str,
    spec: dict,
    yaw_override_deg: float | None = None,
) -> bpy.types.Object:
    """Import raw Hunyuan3D GLB, weld/clean topology, align principal axis & yaw,
    scale cleanly to exact manifest dimensions with bottom_center pivot (min_z == 0.0),
    and decimate to target triangle budget while keeping UV-mapped textures intact."""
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

    # Remove loose vertices, weld tiny duplicate seams, fix outward winding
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

    # Align orientation cleanly in XY plane before metric scaling
    obj.rotation_mode = "XYZ"
    pca_yaw = compute_horizontal_pca_yaw(obj, spec.get("align_axis", "none"))
    extra_yaw = math.radians(yaw_override_deg if yaw_override_deg is not None else float(spec.get("yaw_deg", 0.0)))
    total_yaw = pca_yaw + extra_yaw
    if abs(total_yaw) > 1e-4:
        obj.rotation_euler = Euler((0.0, 0.0, total_yaw), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Initial clean scale & ground to exact manifest dimensions (Blender X=W, Z=H, Y=D)
    target_w, target_h, target_d = spec["dims"]
    kit.ground_and_scale_to_manifest([obj], target_w, target_h, target_d)

    # Decimate cleanly to target triangle budget while preserving UVs
    obj.data.calc_loop_triangles()
    cur_tris = len(obj.data.loop_triangles)
    target_tris = int(spec["target_tris"])
    if cur_tris > target_tris:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        dec = obj.modifiers.new(name="WorldDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.04, float(target_tris) / float(cur_tris))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Recalc normals and re-lock exact manifest bounds & bottom_center pivot (min_z == 0.0000)
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    loose2 = [v for v in bm2.verts if not v.link_faces]
    if loose2:
        bmesh.ops.delete(bm2, geom=loose2, context="VERTS")
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    kit.ground_and_scale_to_manifest([obj], target_w, target_h, target_d)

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


def _pack_image_compact(img: bpy.types.Image, use_jpeg: bool = False, quality: int = 88) -> None:
    """Optionally encodes image into compact JPEG/PNG bytes and packs into Blender for tight GLB sizes."""
    tmp = Path(tempfile.mkdtemp(prefix="ir_pack_"))
    try:
        ext = ".jpg" if use_jpeg else ".png"
        out_f = tmp / f"{img.name}{ext}"
        scene = bpy.context.scene
        prev_fmt = scene.render.image_settings.file_format
        prev_q = scene.render.image_settings.quality
        prev_cm = scene.render.image_settings.color_mode
        scene.render.image_settings.file_format = "JPEG" if use_jpeg else "PNG"
        scene.render.image_settings.quality = quality
        scene.render.image_settings.color_mode = "RGB"
        img.save_render(str(out_f)) if False else None
        # Use direct img.save with file_format so no color-management double-gamma occurs!
        img.file_format = "JPEG" if use_jpeg else "PNG"
        img.filepath_raw = str(out_f)
        if use_jpeg:
            scene.render.image_settings.quality = quality
        img.save()
        img.reload()
        img.pack()
        scene.render.image_settings.file_format = prev_fmt
        scene.render.image_settings.quality = prev_q
        scene.render.image_settings.color_mode = prev_cm
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def enhance_world_pbr_textures(obj: bpy.types.Object, asset_id: str, spec: dict) -> None:
    """Resizes packed Hunyuan3D albedo to target resolution (1024 hero / 512 scatter),
    synthesizes packed ORM (AO/Roughness/Metallic) and optional Emissive maps for glowing
    cyan anemones/reactor fissures and 1800K hydrothermal magma crevices."""
    tex_size = int(spec["tex_size"])
    if not obj.data.materials:
        mat = kit.make_pbr_material(f"{asset_id}_PBR", "#45535C", metallic=0.08, roughness=0.78)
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
            if nd.type == "TEX_IMAGE" and nd.image is not None:
                alb_node = nd
                break
        if alb_node is None:
            continue

        img = alb_node.image
        if img.size[0] != tex_size or img.size[1] != tex_size:
            img.scale(tex_size, tex_size)

        w, h = img.size[0], img.size[1]
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        rgba = buf.reshape(h, w, 4)
        rgb = rgba[:, :, :3]

        # Replace Hunyuan3D's original 2K packed_file with a fresh tex_size image so glTF exports exact 1K/512!
        new_alb = bpy.data.images.new(f"{asset_id}_albedo", width=w, height=h, alpha=False)
        new_alb.colorspace_settings.name = "sRGB"
        new_alb.pixels.foreach_set(rgba.ravel())
        new_alb.pack()
        alb_node.image = new_alb
        old_img = img
        if old_img.users == 0:
            bpy.data.images.remove(old_img)
        r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

        # 1. Synthesize ORM map (R=AO, G=Roughness, B=Metallic) at half-res (512 hero / 256 scatter)
        #    so full-res 1K/512 lossless Albedo stays razor sharp while GLB stays strictly in 1.4-2.5 MB / 350-750 KB!
        orm_sz = max(256, w // 2)
        ys_o = np.linspace(0, h - 1, orm_sz).astype(np.int32)
        xs_o = np.linspace(0, w - 1, orm_sz).astype(np.int32)
        rgb_o = rgb[np.ix_(ys_o, xs_o)]
        r_o, g_o, b_o = rgb_o[:, :, 0], rgb_o[:, :, 1], rgb_o[:, :, 2]
        luma_o = 0.2126 * r_o + 0.7152 * g_o + 0.0722 * b_o

        ao = np.clip(0.58 + 0.56 * np.sqrt(np.clip(luma_o, 0.0, 1.0)), 0.40, 1.0)
        rough_base = float(spec.get("roughness_bias", 0.80))
        metal_base = float(spec.get("metallic_bias", 0.05))
        if metal_base > 0.25:
            rust_mask = np.clip((r_o - b_o - 0.08) * 3.0, 0.0, 1.0)
            rough = np.clip(rough_base + 0.24 * rust_mask + 0.16 * (1.0 - luma_o), 0.30, 0.94)
            metal = np.clip(metal_base * (1.0 - 0.65 * rust_mask) * np.clip(luma_o / 0.32, 0.25, 1.0), 0.06, 0.72)
        else:
            rough = np.clip(rough_base + 0.16 * (0.6 - luma_o), 0.52, 0.96)
            metal = np.clip(metal_base * np.clip(luma_o, 0.2, 1.0), 0.01, 0.14)

        orm_rgba = np.ones((orm_sz, orm_sz, 4), dtype=np.float32)
        orm_rgba[:, :, 0] = ao
        orm_rgba[:, :, 1] = rough
        orm_rgba[:, :, 2] = metal

        orm_img = bpy.data.images.new(f"{asset_id}_orm", width=orm_sz, height=orm_sz, alpha=False)
        orm_img.colorspace_settings.name = "Non-Color"
        orm_img.pixels.foreach_set(orm_rgba.ravel())
        orm_img.pack()

        # Remove any existing non-albedo links on Roughness/Metallic so our ORM drives them cleanly
        for inp_name in ("Roughness", "Metallic"):
            inp = bsdf.inputs.get(inp_name)
            if inp:
                for lk in list(inp.links):
                    links.remove(lk)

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

        # 2. Optional Emissive map for cyan reef anemones, cyan reactor fissure, or 1800K magma fissures
        em_mode = spec.get("emissive_mode", "none")
        em_mask = np.zeros((orm_sz, orm_sz), dtype=np.float32)
        if em_mode in ("cyan_anemone", "cyan_reactor"):
            cyan_m = (
                np.clip((b_o - r_o - 0.14) * 3.8, 0.0, 1.0)
                * np.clip((g_o - r_o - 0.08) * 3.8, 0.0, 1.0)
                * np.clip((b_o + g_o - 0.65) * 2.4, 0.0, 1.0)
            )
            em_mask = np.maximum(em_mask, cyan_m)
        if em_mode == "magma_only":
            # Strictly select saturated molten 1800K orange-red magma crevices (never beige/tan tube-worms!)
            magma_m = (
                np.clip((r_o - g_o - 0.16) * 4.5, 0.0, 1.0)
                * np.clip((r_o - b_o - 0.26) * 4.2, 0.0, 1.0)
                * np.clip((0.20 - b_o) * 6.0, 0.0, 1.0)
                * np.clip((r_o - 0.30) * 3.8, 0.0, 1.0)
            )
            em_mask = np.maximum(em_mask, magma_m)

        if em_mode != "none" and float(em_mask.max()) > 0.25:
            em_rgba = np.ones((orm_sz, orm_sz, 4), dtype=np.float32)
            if em_mode == "magma_only":
                # Rich 1800K molten orange-amber emission color
                em_rgba[:, :, 0] = np.clip(em_mask * 1.0, 0.0, 1.0)
                em_rgba[:, :, 1] = np.clip(em_mask * 0.40, 0.0, 1.0)
                em_rgba[:, :, 2] = np.clip(em_mask * 0.06, 0.0, 1.0)
            else:
                em_rgba[:, :, 0] = np.clip(r_o * em_mask * 1.4, 0.0, 1.0)
                em_rgba[:, :, 1] = np.clip(g_o * em_mask * 1.4, 0.0, 1.0)
                em_rgba[:, :, 2] = np.clip(b_o * em_mask * 1.4, 0.0, 1.0)
            em_img = bpy.data.images.new(f"{asset_id}_emissive", width=orm_sz, height=orm_sz, alpha=False)
            em_img.colorspace_settings.name = "sRGB"
            em_img.pixels.foreach_set(em_rgba.ravel())
            em_img.pack()

            em_node = nodes.new("ShaderNodeTexImage")
            em_node.image = em_img
            em_node.location = (-600, -480)
            if "Emission Color" in bsdf.inputs:
                links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = float(spec.get("emissive_strength", 2.6))


def bake_gentle_vertex_crevice_ao(
    mesh_obj: bpy.types.Object,
    ao_rays: int = 14,
    ao_distance: float = 1.0,
    min_shade: float = 0.68,
) -> dict:
    """Bakes gentle offline raytraced crevice AO into Blender 5.2 BYTE_COLOR corner attribute
    (`COLOR_0` in glTF) strictly clamped to `[min_shade, 1.0]` so crevices get grounded depth
    without crushing or breaking material base colors."""
    mesh = mesh_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    bvh = BVHTree.FromBMesh(bm, epsilon=1e-4)
    golden = math.pi * (3.0 - math.sqrt(5.0))
    local_dirs = []
    for i in range(max(4, ao_rays)):
        y = (i + 0.5) / max(4, ao_rays)
        r = math.sqrt(max(0.0, 1.0 - y * y))
        theta = golden * i
        local_dirs.append((math.cos(theta) * r, math.sin(theta) * r, y))

    min_z = min((v.co.z for v in bm.verts), default=0.0)
    max_z = max((v.co.z for v in bm.verts), default=1.0)
    span_z = max(1e-4, max_z - min_z)

    vert_shades: list[tuple[float, float, float, float]] = []
    ao_sum = 0.0
    for v in bm.verts:
        n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0.0, 0.0, 1.0))
        up_ref = Vector((1.0, 0.0, 0.0)) if abs(n.z) > 0.92 else Vector((0.0, 0.0, 1.0))
        t1 = n.cross(up_ref).normalized()
        t2 = n.cross(t1).normalized()
        origin = v.co + n * 0.005
        hits = 0.0
        for lx, ly, lz in local_dirs:
            ray_dir = (t1 * lx + t2 * ly + n * lz).normalized()
            hit_loc, _, _, hit_dist = bvh.ray_cast(origin, ray_dir, ao_distance)
            if hit_loc is not None and hit_dist is not None:
                hits += 1.0 - min(1.0, hit_dist / max(ao_distance, 1e-4))
        occ = min(1.0, hits / len(local_dirs))
        v_grad = 0.92 + 0.08 * ((v.co.z - min_z) / span_z)
        shade = max(min_shade, min(1.0, (1.0 - occ * (1.0 - min_shade)) * v_grad))
        vert_shades.append((shade, shade, shade, 1.0))
        ao_sum += shade
    bm.free()

    attr_name = "Col"
    existing = mesh.color_attributes.get(attr_name)
    if existing is not None:
        mesh.color_attributes.remove(existing)
    col_attr = mesh.color_attributes.new(name=attr_name, type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            col_attr.data[loop_idx].color = vert_shades[v_idx]
    mesh.color_attributes.active_color = col_attr
    mesh.color_attributes.render_color_index = 0
    return {"vertices_baked": len(vert_shades), "mean_shade": round(ao_sum / max(1, len(vert_shades)), 3)}


def _make_convex_hull_from_points(name: str, pts: list[Vector], target_tris: int = 48) -> bpy.types.Object | None:
    if len(pts) < 6:
        return None
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bm_verts = [bm.verts.new(p) for p in pts]
    bmesh.ops.convex_hull(bm, input=bm_verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    proxy = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(proxy)
    proxy.data.calc_loop_triangles()
    cur = len(proxy.data.loop_triangles)
    if cur > target_tris:
        bpy.ops.object.select_all(action="DESELECT")
        proxy.select_set(True)
        bpy.context.view_layer.objects.active = proxy
        dec = proxy.modifiers.new(name="ColliderDecimate", type="DECIMATE")
        dec.ratio = max(0.06, float(target_tris) / float(cur))
        bpy.ops.object.modifier_apply(modifier=dec.name)
    proxy.display_type = "WIRE"
    proxy.hide_render = True
    proxy["is_collision_proxy"] = True
    return proxy


def attach_ucx_colliders(mesh_obj: bpy.types.Object, asset_id: str, mode: str) -> list[bpy.types.Object]:
    """Attaches hidden UCX_ convex collision proxies on hero landmarks.
    For 'arch', creates 3 hulls (left abutment, right abutment, top lintel) so the arch opening stays open."""
    if mode == "none":
        return []
    proxies: list[bpy.types.Object] = []
    if mode == "arch":
        lo, hi = get_mesh_bounds(mesh_obj)
        w = hi.x - lo.x
        h = hi.z - lo.z
        pts_l = [v.co.copy() for v in mesh_obj.data.vertices if v.co.x < lo.x + w * 0.34]
        pts_r = [v.co.copy() for v in mesh_obj.data.vertices if v.co.x > hi.x - w * 0.34]
        pts_top = [v.co.copy() for v in mesh_obj.data.vertices if v.co.z > lo.z + h * 0.58]
        for idx, subset in enumerate((pts_l, pts_r, pts_top)):
            p = _make_convex_hull_from_points(f"UCX_{asset_id}_{idx:02d}", subset, target_tris=40)
            if p is not None:
                p.parent = mesh_obj
                proxies.append(p)
        return proxies

    pts_all = [v.co.copy() for v in mesh_obj.data.vertices]
    proxy = _make_convex_hull_from_points(f"UCX_{asset_id}_00", pts_all, target_tris=64)
    if proxy is not None:
        proxy.parent = mesh_obj
        proxies.append(proxy)
    return proxies


def export_world_glb(out_path: Path, image_format: str = "AUTO", jpeg_quality: int = 88) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    kwargs = dict(
        filepath=str(out_path.resolve()),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format=image_format,
        export_jpeg_quality=jpeg_quality,
    )
    # Try exporting active vertex color attribute if supported by Blender 5.2 glTF exporter
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_vertex_color="ACTIVE")
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)


# ---------------------------------------------------------------------------
# Upgraded/Weathered prop_salvage_beacon.glb
#   Corroded marine steel + lower barnacle/sediment fouling + iconic #22D3EE cyan core
#   Dimensions: 2.6 x 2.5 x 2.6 m exact, bottom_center pivot (min_y == 0.0)
# ---------------------------------------------------------------------------
def _apply_all_modifiers(obj):
    if obj.type != "MESH":
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception as exc:
            print(f"[WARN] Could not apply modifier {mod.name} on {obj.name}: {exc}")


def _ensure_cube_uvs(obj, cube_size: float = 1.4):
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=cube_size, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def _fbm_2d(size: int, seed: int = 17, octaves: int = 4) -> np.ndarray:
    """Fast deterministic tileable multi-octave value noise in [0, 1] using numpy."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.55
    total = 0.0
    for oct_i in range(octaves):
        grid = max(4, 8 * (2**oct_i))
        base = rng.random((grid, grid), dtype=np.float32)
        ys = np.linspace(0, grid, size, endpoint=False)
        xs = np.linspace(0, grid, size, endpoint=False)
        y0 = np.floor(ys).astype(np.int32) % grid
        x0 = np.floor(xs).astype(np.int32) % grid
        y1 = (y0 + 1) % grid
        x1 = (x0 + 1) % grid
        fy = (ys - np.floor(ys)).astype(np.float32)
        fx = (xs - np.floor(xs)).astype(np.float32)
        fy = fy * fy * (3.0 - 2.0 * fy)
        fx = fx * fx * (3.0 - 2.0 * fx)
        v00 = base[np.ix_(y0, x0)]
        v01 = base[np.ix_(y0, x1)]
        v10 = base[np.ix_(y1, x0)]
        v11 = base[np.ix_(y1, x1)]
        top = v00 * (1.0 - fx[None, :]) + v01 * fx[None, :]
        bot = v10 * (1.0 - fx[None, :]) + v11 * fx[None, :]
        acc += (top * (1.0 - fy[:, None]) + bot * fy[:, None]) * amp
        total += amp
        amp *= 0.5
    return acc / max(total, 1e-5)


def _make_weathered_beacon_steel_material(name: str, rust_amount: float = 0.55) -> bpy.types.Material:
    """Builds a crisp 512x512 corroded marine-steel PBR material with organic pitted steel,
    vertical rust drips, salt-spray oxidation, and lower barnacle/sediment fouling (zero brick grids)."""
    size = 512
    seed = 101 if rust_amount < 0.5 else 211
    n_macro = _fbm_2d(size, seed=seed, octaves=4)
    n_micro = _fbm_2d(size, seed=seed + 37, octaves=5)
    n_drip = _fbm_2d(size, seed=seed + 73, octaves=3)

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    # Organic vertical rust-drip trails & pitting (no square brick pattern!)
    streak = np.clip(0.5 + 0.5 * np.sin(xx * 37.0 + n_drip * 6.5) * np.cos(xx * 17.0 - yy * 4.0 + n_macro * 3.0), 0.0, 1.0)
    rust_w = np.clip(rust_amount * (0.35 + 0.65 * n_macro) + 0.30 * streak * n_micro - 0.14, 0.08, 0.92)
    lower_sed = np.clip((0.34 - yy + 0.10 * (n_macro - 0.5)) / 0.34, 0.0, 1.0) ** 1.35
    foul_w = np.clip(lower_sed * (0.65 + 0.45 * n_micro), 0.0, 0.88)

    naval_steel = np.array([0.19, 0.25, 0.30], dtype=np.float32)[None, None, :] * (0.78 + 0.44 * n_micro[:, :, None])
    rust_dark = np.array([0.34, 0.14, 0.07], dtype=np.float32)[None, None, :]
    rust_ochre = np.array([0.56, 0.26, 0.11], dtype=np.float32)[None, None, :]
    rust_col = rust_dark * (1.0 - n_micro[:, :, None]) + rust_ochre * n_micro[:, :, None]
    foul_col = np.array([0.27, 0.32, 0.25], dtype=np.float32)[None, None, :] * (0.75 + 0.50 * n_micro[:, :, None])

    base_rgb = naval_steel * (1.0 - rust_w[:, :, None]) + rust_col * rust_w[:, :, None]
    alb_rgb = np.clip(base_rgb * (1.0 - foul_w[:, :, None]) + foul_col * foul_w[:, :, None], 0.03, 0.96)

    luma = 0.2126 * alb_rgb[:, :, 0] + 0.7152 * alb_rgb[:, :, 1] + 0.0722 * alb_rgb[:, :, 2]
    ao = np.clip(0.56 + 0.52 * np.sqrt(luma), 0.40, 1.0)
    rough = np.clip(0.34 + 0.42 * rust_w + 0.28 * foul_w + 0.12 * (1.0 - n_micro), 0.26, 0.95)
    metal = np.clip(0.68 * (1.0 - 0.78 * rust_w) * (1.0 - 0.90 * foul_w), 0.03, 0.76)

    alb_rgba = np.ones((size, size, 4), dtype=np.float32)
    alb_rgba[:, :, :3] = alb_rgb
    alb_img = bpy.data.images.new(f"{name}_albedo", width=size, height=size, alpha=False)
    alb_img.colorspace_settings.name = "sRGB"
    alb_img.pixels.foreach_set(alb_rgba.ravel())
    alb_img.pack()

    orm_rgba = np.ones((size, size, 4), dtype=np.float32)
    orm_rgba[:, :, 0] = ao
    orm_rgba[:, :, 1] = rough
    orm_rgba[:, :, 2] = metal
    orm_img = bpy.data.images.new(f"{name}_orm", width=size, height=size, alpha=False)
    orm_img.colorspace_settings.name = "Non-Color"
    orm_img.pixels.foreach_set(orm_rgba.ravel())
    orm_img.pack()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    bsdf = nodes.get("Principled BSDF")

    alb_nd = nodes.new("ShaderNodeTexImage")
    alb_nd.image = alb_img
    alb_nd.location = (-560, 220)
    links.new(alb_nd.outputs["Color"], bsdf.inputs["Base Color"])

    orm_nd = nodes.new("ShaderNodeTexImage")
    orm_nd.image = orm_img
    orm_nd.location = (-560, -140)
    sep = nodes.new("ShaderNodeSeparateColor")
    sep.location = (-280, -140)
    links.new(orm_nd.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    gltf_group = bpy.data.node_groups.get("glTF Settings")
    if gltf_group is None:
        gltf_group = bpy.data.node_groups.new("glTF Settings", "ShaderNodeTree")
        gltf_group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    occ_nd = nodes.new("ShaderNodeGroup")
    occ_nd.node_tree = gltf_group
    occ_nd.location = (80, -240)
    links.new(sep.outputs["Red"], occ_nd.inputs["Occlusion"])
    return mat


def _make_barnacle_crust_material(name: str) -> bpy.types.Material:
    """Calcareous barnacle & coralline seabed sediment crust material for lower beacon weathering."""
    rock_alb = TEX_DIR / "kelp_rock_albedo.png"
    size = 256
    if rock_alb.exists():
        im = bpy.data.images.load(str(rock_alb), check_existing=False)
        if im.size[0] != size or im.size[1] != size:
            im.scale(size, size)
        buf = np.empty(size * size * 4, dtype=np.float32)
        im.pixels.foreach_get(buf)
        bpy.data.images.remove(im)
        rgb = np.clip(buf.reshape(size, size, 4)[:, :, :3] * 1.12 + 0.06, 0.05, 0.95)
    else:
        rgb = np.full((size, size, 3), (0.42, 0.43, 0.36), dtype=np.float32)

    alb_rgba = np.ones((size, size, 4), dtype=np.float32)
    alb_rgba[:, :, :3] = rgb
    alb_img = bpy.data.images.new(f"{name}_albedo", width=size, height=size, alpha=False)
    alb_img.colorspace_settings.name = "sRGB"
    alb_img.pixels.foreach_set(alb_rgba.ravel())
    alb_img.pack()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    alb_nd = nt.nodes.new("ShaderNodeTexImage")
    alb_nd.image = alb_img
    nt.links.new(alb_nd.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.03
    return mat


def build_upgraded_salvage_beacon(out_glb: Path) -> dict:
    """Upgrades and weathers prop_salvage_beacon.glb with realistic corroded marine steel,
    bolted pressure collars, sculpted barnacle/sediment lower encrustation, offline vertex
    crevice AO, and hidden UCX_ collider while preserving its iconic cyan core and exact 2.6x2.5x2.6m dims."""
    kit.reset_clean_scene()
    mat_armor = _make_weathered_beacon_steel_material("SalvageWeatheredArmor", rust_amount=0.44)
    mat_cage = _make_weathered_beacon_steel_material("SalvageCorrodedCage", rust_amount=0.72)
    mat_barnacle = _make_barnacle_crust_material("SalvageBarnacleCrust")
    mat_cyan = kit.make_pbr_material(
        "SalvageCoreCyan", "#1698B2", metallic=0.10, roughness=0.12, emission_hex="#22D3EE", emission_strength=4.8
    )
    mat_amber = kit.make_pbr_material(
        "SalvageTrimAmber", "#B86E12", metallic=0.20, roughness=0.24, emission_hex="#F59E0B", emission_strength=2.6
    )

    # 1. Heavy chamfered armored main pressure-vault cube body
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 1.05))
    body = bpy.context.active_object
    body.name = "SalvageVaultBody"
    body.scale = (1.76, 1.72, 1.66)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    kit.add_hard_surface_modifiers(body, bevel_width=0.15, bevel_segments=3)
    _apply_all_modifiers(body)
    _ensure_cube_uvs(body, cube_size=1.6)
    body.data.materials.append(mat_armor)

    # Reinforced equatorial armor belt & welded corner gussets
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.42))
    skirt = bpy.context.active_object
    skirt.name = "VaultLowerBelt"
    skirt.scale = (1.84, 1.80, 0.34)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    kit.add_hard_surface_modifiers(skirt, bevel_width=0.05, bevel_segments=2)
    _apply_all_modifiers(skirt)
    _ensure_cube_uvs(skirt, cube_size=1.4)
    skirt.data.materials.append(mat_cage)

    # 2. Heavy armored base skid feet (4 corner pads)
    for sx in (-0.72, 0.72):
        for sy in (-0.70, 0.70):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, sy, 0.14))
            foot = bpy.context.active_object
            foot.name = f"VaultFoot_{sx}_{sy}"
            foot.scale = (0.44, 0.44, 0.28)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            kit.add_hard_surface_modifiers(foot, bevel_width=0.04, bevel_segments=2)
            _apply_all_modifiers(foot)
            _ensure_cube_uvs(foot, cube_size=1.0)
            foot.data.materials.append(mat_cage)

    # 3. External protective tubular roll-cage exoskeleton frame around edges
    cage_r = 0.072
    cx, cy, z0, z1 = 0.96, 0.94, 0.24, 1.92
    for sx in (-cx, cx):
        for sy in (-cy, cy):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=z1 - z0, location=(sx, sy, 0.5 * (z0 + z1)))
            st = bpy.context.active_object
            st.name = f"CageV_{sx}_{sy}"
            _ensure_cube_uvs(st, cube_size=1.0)
            for p in st.data.polygons:
                p.use_smooth = True
            st.data.materials.append(mat_cage)

    for rz in (z0, z1):
        for sy in (-cy, cy):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=cx * 2.0, location=(0.0, sy, rz))
            rail = bpy.context.active_object
            rail.name = f"CageX_{rz}_{sy}"
            rail.rotation_euler = (0.0, math.radians(90), 0.0)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            _ensure_cube_uvs(rail, cube_size=1.0)
            for p in rail.data.polygons:
                p.use_smooth = True
            rail.data.materials.append(mat_cage)
        for sx in (-cx, cx):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=cy * 2.0, location=(sx, 0.0, rz))
            rail = bpy.context.active_object
            rail.name = f"CageY_{rz}_{sx}"
            rail.rotation_euler = (math.radians(90), 0.0, 0.0)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            _ensure_cube_uvs(rail, cube_size=1.0)
            for p in rail.data.polygons:
                p.use_smooth = True
            rail.data.materials.append(mat_cage)

    for sx in (-cx, cx):
        for sy in (-cy, cy):
            for rz in (z0, z1):
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.115, location=(sx, sy, rz))
                node = bpy.context.active_object
                node.name = f"CageJoint_{sx}_{sy}_{rz}"
                _ensure_cube_uvs(node, cube_size=0.6)
                for p in node.data.polygons:
                    p.use_smooth = True
                node.data.materials.append(mat_cage)

    # 4. Front & Back recessed bolted pressure-porthole windows with iconic pulsing cyan #22D3EE core
    for sy_sign, tag in ((-1.0, "Front"), (1.0, "Back")):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.39, minor_radius=0.095, major_segments=24, minor_segments=10,
            location=(0.0, sy_sign * 0.89, 1.04)
        )
        collar = bpy.context.active_object
        collar.name = f"CoreCollar_{tag}"
        collar.rotation_euler = (math.radians(90), 0.0, 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        _ensure_cube_uvs(collar, cube_size=0.8)
        for p in collar.data.polygons:
            p.use_smooth = True
        collar.data.materials.append(mat_cage)

        # 8 perimeter pressure bolts around each porthole collar
        for bi in range(8):
            bang = bi * (2.0 * math.pi / 8.0)
            bx = math.cos(bang) * 0.42
            bz = 1.04 + math.sin(bang) * 0.42
            bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.036, depth=0.08, location=(bx, sy_sign * 0.94, bz))
            bolt = bpy.context.active_object
            bolt.name = f"CollarBolt_{tag}_{bi}"
            bolt.rotation_euler = (math.radians(90), 0.0, 0.0)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            _ensure_cube_uvs(bolt, cube_size=0.4)
            bolt.data.materials.append(mat_cage)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.33, location=(0.0, sy_sign * 0.87, 1.04))
        lens = bpy.context.active_object
        lens.name = f"CoreLens_{tag}"
        lens.scale = (1.0, 0.42, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        _ensure_cube_uvs(lens, cube_size=0.6)
        for p in lens.data.polygons:
            p.use_smooth = True
        lens.data.materials.append(mat_cyan)

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, sy_sign * 0.84, 1.62))
        bar = bpy.context.active_object
        bar.name = f"StatusBar_{tag}"
        bar.scale = (0.64, 0.14, 0.16)
        bar.rotation_euler = (sy_sign * math.radians(28), 0.0, 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        _ensure_cube_uvs(bar, cube_size=0.6)
        bar.data.materials.append(mat_cyan)

    # 5. Side pressure couplings + amber beacon status strips
    for sx_sign, tag in ((-1.0, "L"), (1.0, "R")):
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.34, depth=0.22, location=(sx_sign * 0.92, 0.0, 0.98))
        hub = bpy.context.active_object
        hub.name = f"SideCoupling_{tag}"
        hub.rotation_euler = (0.0, math.radians(90), 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        kit.add_hard_surface_modifiers(hub, bevel_width=0.03, bevel_segments=2)
        _apply_all_modifiers(hub)
        _ensure_cube_uvs(hub, cube_size=0.8)
        hub.data.materials.append(mat_cage)

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx_sign * 0.91, 0.0, 1.48))
        strip = bpy.context.active_object
        strip.name = f"AmberStrip_{tag}"
        strip.scale = (0.08, 0.72, 0.10)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        _ensure_cube_uvs(strip, cube_size=0.6)
        strip.data.materials.append(mat_amber)

    # 6. Top recessed acoustic beacon dome + forged heavy-duty lift-ring shackle
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.40, depth=0.18, location=(0.0, 0.0, 1.94))
    top_ring = bpy.context.active_object
    top_ring.name = "TopBeaconMount"
    kit.add_hard_surface_modifiers(top_ring, bevel_width=0.03, bevel_segments=2)
    _apply_all_modifiers(top_ring)
    _ensure_cube_uvs(top_ring, cube_size=0.8)
    top_ring.data.materials.append(mat_cage)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.30, location=(0.0, 0.0, 2.00))
    top_glow = bpy.context.active_object
    top_glow.name = "TopBeaconCore"
    top_glow.scale = (1.0, 1.0, 0.45)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    _ensure_cube_uvs(top_glow, cube_size=0.6)
    for p in top_glow.data.polygons:
        p.use_smooth = True
    top_glow.data.materials.append(mat_cyan)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.38, minor_radius=0.068, major_segments=24, minor_segments=10,
        location=(0.0, 0.0, 2.18)
    )
    lift_ring = bpy.context.active_object
    lift_ring.name = "WinchLiftRing"
    lift_ring.rotation_euler = (math.radians(90), 0.0, 0.0)
    lift_ring.scale = (1.0, 1.0, 0.85)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    _ensure_cube_uvs(lift_ring, cube_size=0.8)
    for p in lift_ring.data.polygons:
        p.use_smooth = True
    lift_ring.data.materials.append(mat_cage)

    # 7. Organic marine barnacle & sediment clusters encrusted around lower skid feet, rails & base hull
    rng = random.Random(2049)
    cluster_anchors = [
        (-0.88, -0.82, 0.20), (0.86, -0.78, 0.22), (-0.85, 0.80, 0.18), (0.88, 0.84, 0.24),
        (-0.92, 0.12, 0.34), (0.91, -0.22, 0.38), (0.18, -0.90, 0.30), (-0.28, 0.90, 0.36),
        (-0.76, -0.76, 0.56), (0.78, 0.72, 0.48),
    ]
    for ci, (ax, ay, az) in enumerate(cluster_anchors):
        for bi in range(4):
            ox = ax + rng.uniform(-0.14, 0.14)
            oy = ay + rng.uniform(-0.14, 0.14)
            oz = max(0.06, az + rng.uniform(-0.08, 0.14))
            rad = rng.uniform(0.045, 0.105)
            h_b = rad * rng.uniform(0.65, 1.15)
            bpy.ops.mesh.primitive_cone_add(
                vertices=7, radius1=rad, radius2=rad * 0.42, depth=h_b, location=(ox, oy, oz)
            )
            bc = bpy.context.active_object
            bc.name = f"Barnacle_{ci}_{bi}"
            bc.rotation_euler = (rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(0, 6.28))
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            _ensure_cube_uvs(bc, cube_size=0.4)
            bc.data.materials.append(mat_barnacle)

    # Join all visual parts cleanly into one cohesive weathered prop mesh
    all_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    beacon = bpy.context.active_object
    beacon.name = "prop_salvage_beacon_mesh"
    beacon.data.name = "prop_salvage_beacon_mesh"

    kit.ground_and_scale_to_manifest([beacon], 2.6, 2.5, 2.6)
    bake_gentle_vertex_crevice_ao(beacon, ao_rays=12, ao_distance=0.55, min_shade=0.72)
    attach_ucx_colliders(beacon, "prop_salvage_beacon", "single")

    export_world_glb(out_glb, image_format="AUTO")
    return inspect_glb_metrics(out_glb)


# ---------------------------------------------------------------------------
# 4-View Textured EEVEE Turnaround Preview & Composite Showcase Renderer
# ---------------------------------------------------------------------------
def render_4view_textured_preview(glb_path: Path, out_png: Path, panel_size: int = 384) -> str:
    """Renders a 2x2 4-view (Front, Right, Back, 3/4 Hero) textured EEVEE turnaround sheet
    with UCX_ colliders hidden so true 3D volumetric quality & textures can be visually audited."""
    kit.reset_clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))

    visual_meshes = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            low = o.name.lower()
            if low.startswith(("ucx_", "ubx_", "usp_", "ucp_")):
                bpy.data.objects.remove(o, do_unlink=True)
            else:
                visual_meshes.append(o)
    if not visual_meshes:
        raise RuntimeError(f"No visual meshes in {glb_path}")

    lo = Vector((float("inf"), float("inf"), float("inf")))
    hi = Vector((float("-inf"), float("-inf"), float("-inf")))
    for m in visual_meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            lo.x = min(lo.x, wc.x); lo.y = min(lo.y, wc.y); lo.z = min(lo.z, wc.z)
            hi.x = max(hi.x, wc.x); hi.y = max(hi.y, wc.y); hi.z = max(hi.z, wc.z)

    center = (lo + hi) * 0.5
    size = hi - lo
    radius = max(size.length * 0.5, 0.25)

    scene = bpy.context.scene
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = eng
            break
        except Exception:
            continue

    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.09, 0.14, 0.19, 1.0)
        bg.inputs[1].default_value = 1.4
    scene.world = world

    for lname, energy, rot in (
        ("KeySun", 3.8, (math.radians(52), 0.0, math.radians(-35))),
        ("FillSun", 2.2, (math.radians(64), 0.0, math.radians(72))),
        ("BackSun", 2.8, (math.radians(55), 0.0, math.radians(158))),
    ):
        ld = bpy.data.lights.new(lname, "SUN")
        ld.energy = energy
        lo_obj = bpy.data.objects.new(lname, ld)
        lo_obj.rotation_euler = rot
        scene.collection.objects.link(lo_obj)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50.0
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    half_fov = cam_data.angle_x * 0.5
    horiz = max(size.x, size.y)
    dist = (max(size.z, horiz) * 0.5) / math.tan(half_fov) * 1.18 + horiz * 0.48
    cam_data.clip_start = max(0.05, dist - radius * 2.5)
    cam_data.clip_end = dist + radius * 5.0

    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    views = [("front", 0.0, 12.0), ("right", 90.0, 10.0), ("back", 180.0, 12.0), ("three_quarter", 36.0, 22.0)]
    tmpdir = Path(tempfile.mkdtemp(prefix="ir_prev_"))
    panel_files = []
    for label, az_deg, el_deg in views:
        az, el = math.radians(az_deg), math.radians(el_deg)
        # Hero front is Blender +Y (glTF -Z forward), so az=0 looks directly at the +Y front face!
        direction = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
        cam.location = center + direction * dist
        cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
        pf = tmpdir / f"{label}.png"
        scene.render.filepath = str(pf)
        bpy.ops.render.render(write_still=True)
        panel_files.append((label, pf))

    out_png.parent.mkdir(parents=True, exist_ok=True)
    tiles = []
    for _label, pf in panel_files:
        im = bpy.data.images.load(str(pf))
        arr = np.empty(panel_size * panel_size * 4, dtype=np.float32)
        im.pixels.foreach_get(arr)
        tiles.append(arr.reshape(panel_size, panel_size, 4))
        bpy.data.images.remove(im)

    # Blender stores rows bottom-up: row 0 = bottom (back, three_quarter), row 1 = top (front, right)
    bottom_row = np.concatenate([tiles[2], tiles[3]], axis=1)
    top_row = np.concatenate([tiles[0], tiles[1]], axis=1)
    sheet = np.concatenate([bottom_row, top_row], axis=0)
    h, w = sheet.shape[:2]
    out_im = bpy.data.images.new(f"preview_{glb_path.stem}", width=w, height=h, alpha=True)
    out_im.pixels.foreach_set(sheet.ravel())
    out_im.filepath_raw = str(out_png)
    out_im.file_format = "PNG"
    out_im.save()
    bpy.data.images.remove(out_im)
    shutil.rmtree(tmpdir, ignore_errors=True)
    return str(out_png)


def build_composite_showcase(preview_paths: list[tuple[str, Path]], out_png: Path) -> str | None:
    """Stitches the 3/4-hero quadrants from every rendered preview sheet into a 3x3 composite showcase
    using pure Blender image buffers + numpy (zero PIL dependency)."""
    existing = [(aid, p) for aid, p in preview_paths if p.exists()]
    if not existing:
        return None

    cols = 3
    rows = math.ceil(len(existing) / cols)
    tile = 384
    canvas = np.zeros((rows * tile, cols * tile, 4), dtype=np.float32)
    canvas[:, :, 0] = 0.05
    canvas[:, :, 1] = 0.08
    canvas[:, :, 2] = 0.12
    canvas[:, :, 3] = 1.0

    for idx, (_aid, p) in enumerate(existing):
        r, c = divmod(idx, cols)
        im = bpy.data.images.load(str(p))
        w, h = im.size[0], im.size[1]
        arr = np.empty(w * h * 4, dtype=np.float32)
        im.pixels.foreach_get(arr)
        bpy.data.images.remove(im)
        img = arr.reshape(h, w, 4)
        # In Blender bottom-up coordinates, bottom-right quadrant (three_quarter) is rows [0:h//2], cols [w//2:w]
        hero = img[0 : h // 2, w // 2 : w, :]
        if hero.shape[0] != tile or hero.shape[1] != tile:
            # Nearest-neighbor fast resize fallback if sizes differ
            ys = np.linspace(0, hero.shape[0] - 1, tile).astype(np.int32)
            xs = np.linspace(0, hero.shape[1] - 1, tile).astype(np.int32)
            hero = hero[np.ix_(ys, xs)]
        # Place row 0 at top of final PNG (highest Y in Blender bottom-up array)
        y_row = (rows - 1 - r) * tile
        x_col = c * tile
        canvas[y_row : y_row + tile, x_col : x_col + tile, :] = hero

    out_png.parent.mkdir(parents=True, exist_ok=True)
    ch, cw = canvas.shape[:2]
    out_im = bpy.data.images.new("WorldForgeComposite", width=cw, height=ch, alpha=True)
    out_im.pixels.foreach_set(canvas.ravel())
    out_im.filepath_raw = str(out_png)
    out_im.file_format = "PNG"
    out_im.save()
    bpy.data.images.remove(out_im)
    return str(out_png)


def inspect_glb_metrics(glb_path: Path) -> dict:
    data = glb_path.read_bytes()
    chunk_len, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20 : 20 + chunk_len].decode("utf-8"))
    exts = set(gltf.get("extensionsUsed") or [])
    accessors = gltf.get("accessors") or []
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    tris = 0
    has_color0 = False
    ucx_count = 0
    for mesh in gltf.get("meshes") or []:
        mname = str(mesh.get("name") or "").lower()
        if mname.startswith(("ucx_", "ubx_", "usp_", "ucp_")):
            ucx_count += 1
            continue
        for pr in mesh.get("primitives") or []:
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

    return {
        "file_kb": round(glb_path.stat().st_size / 1024.0, 1),
        "draco": "KHR_draco_mesh_compression" in exts,
        "triangles": tris,
        "width": round(maxs[0] - mins[0], 4),
        "height": round(maxs[1] - mins[1], 4),
        "depth": round(maxs[2] - mins[2], 4),
        "min_y": round(mins[1], 4),
        "images": len(gltf.get("images") or []),
        "textures": len(gltf.get("textures") or []),
        "has_vertex_ao": has_color0,
        "ucx_colliders": ucx_count,
    }


def main():
    args = parse_args()
    raw_dir = Path(args.raw_dir)
    previews_dir = Path(args.previews_dir)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    previews_dir.mkdir(parents=True, exist_ok=True)

    summary = {}
    preview_records: list[tuple[str, Path]] = []

    for asset_id in args.ids:
        out_glb = MODELS_DIR / f"{asset_id}.glb"

        if asset_id == "prop_salvage_beacon":
            print(f"\n=== Forging weathered {asset_id} ===", flush=True)
            metrics = build_upgraded_salvage_beacon(out_glb)
            summary[asset_id] = metrics
            print(f"[EXPORTED] {out_glb.name} -> {json.dumps(metrics)}", flush=True)
        else:
            spec = NEURAL_WORLD_ASSETS[asset_id]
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
                    print(f"[RAW] {asset_id} mesh={m.name} size=({sz.x:.3f}, {sz.y:.3f}, {sz.z:.3f}) verts={len(m.data.vertices)}")
                continue

            yaw_ov = args.yaw_map.get(asset_id, None)
            print(f"\n=== Forging neural {asset_id} (target_dims={spec['dims']}, target_tris={spec['target_tris']}) ===", flush=True)
            mesh_obj = clean_and_normalize_neural_mesh(raw_glb, asset_id, spec, yaw_override_deg=yaw_ov)
            enhance_world_pbr_textures(mesh_obj, asset_id, spec)
            ao_info = bake_gentle_vertex_crevice_ao(
                mesh_obj, ao_rays=14, ao_distance=float(spec["ao_distance"]), min_shade=0.68
            )
            attach_ucx_colliders(mesh_obj, asset_id, spec.get("hero_collider", "none"))

            # Export lossless PNG inside Draco GLB for crisp Albedo/ORM/Emissive quality
            export_world_glb(out_glb, image_format="AUTO")
            metrics = inspect_glb_metrics(out_glb)
            metrics["ao_bake"] = ao_info
            summary[asset_id] = metrics
            print(f"[EXPORTED] {out_glb.name} -> {json.dumps(metrics)}", flush=True)

        if not args.skip_previews and out_glb.exists():
            prev_png = previews_dir / f"{asset_id}_preview.png"
            render_4view_textured_preview(out_glb, prev_png, panel_size=384)
            preview_records.append((asset_id, prev_png))
            print(f"[PREVIEW] {prev_png}", flush=True)

    if not args.skip_previews and args.composite_out and preview_records:
        comp = build_composite_showcase(preview_records, Path(args.composite_out))
        if comp:
            print(f"[COMPOSITE] {comp}", flush=True)

    if summary:
        summary_path = TEMP_ROOT / "world_forge_summary.json"
        summary_path.parent.mkdir(parents=True, exist_ok=True)
        summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
        print("\n=== WORLD_FORGE_SUMMARY_JSON ===")
        print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
