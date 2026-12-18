#!/usr/bin/env python3
"""Ironreef v3.0: Abyssal Descent — Headless Blender 5.2 Dive-Bell Prop Forge.

Normalizes the raw RTX 4090 Hunyuan3D-2 textured `.glb` mesh from
`%TEMP%\\ironreef_v3_dive_bell\\prop_dive_bell_raw.glb` into the production
Draco-compressed glTF 2.0 hero prop `assets/models/prop_dive_bell.glb`:
  - Industrial pressurized bathysphere Dive-Bell Extraction Gate
  - Dimensions ~6.5m W x 8.2m H x 6.5m D, bottom_center pivot (min_y == 0.0)
  - Canonical glTF orientation: -Z forward (Blender +Y), +Y up (Blender +Z)
  - Target topology: 6,500-18,000 tris (default 14,500)
  - Embedded 1K PBR textures (Albedo + 1K lossless _orm.png + Emissive)
  - Offline COLOR_0 raytraced vertex AO + curvature via bake_vertex_ao_and_curvature()
  - Hidden UCX_ convex collision proxy (`UCX_prop_dive_bell_00`)
  - 4-angle untextured gray-clay turntable QA sheet -> .agents/qa_captures/prop_dive_bell_clay_turntable.png
  - NEVER writes `.blend` files in the workspace; all scratch files stay in %TEMP%.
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
from mathutils import Euler, Vector

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

import blender_asset_kit as kit  # noqa: E402

kit.bpy = bpy

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
QA_DIR = PROJECT_ROOT / ".agents" / "qa_captures"
TEMP_ROOT = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "ironreef_v3_dive_bell"
DEFAULT_RAW_GLB = TEMP_ROOT / "prop_dive_bell_raw.glb"

ASSET_ID = "prop_dive_bell"
TARGET_DIMS = (6.5, 8.2, 6.5)  # (width_X, height_Y, depth_Z) in glTF meters


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="forge_v3_dive_bell.py")
    p.add_argument("--raw-glb", default=str(DEFAULT_RAW_GLB))
    p.add_argument("--out-glb", default=str(MODELS_DIR / f"{ASSET_ID}.glb"))
    p.add_argument("--clay-out", default=str(QA_DIR / f"{ASSET_ID}_clay_turntable.png"))
    p.add_argument("--textured-preview", default=str(TEMP_ROOT / f"{ASSET_ID}_textured_4view.png"))
    p.add_argument("--yaw-deg", type=float, default=0.0, help="Z rotation (deg) to face front hatch to Blender +Y (glTF -Z)")
    p.add_argument("--target-tris", type=int, default=17200)
    p.add_argument("--max-mb", type=float, default=3.2)
    p.add_argument("--preserve-xy-aspect", action="store_true", help="Keep uniform scale on X/Y instead of fitting exact 6.5x6.5")
    p.add_argument("--skip-clay", action="store_true")
    p.add_argument("--prep-shape", default="", help="Prep mode: remesh/smooth/decimate this raw high-res Hunyuan *_shape.glb")
    p.add_argument("--prep-out", default=str(TEMP_ROOT / "prop_dive_bell_prep_shape.glb"))
    p.add_argument("--prep-clay", default=str(TEMP_ROOT / "prop_dive_bell_prep_clay.png"))
    p.add_argument("--voxel", type=float, default=0.0, help="Voxel remesh size in raw units (0 = auto ~2.5cm at final scale)")
    p.add_argument("--prep-tris", type=int, default=26000)
    p.add_argument("--rebuild-cage", action="store_true", help="Delete torn neural rib shell and sweep clean beveled cage bands/rings/struts")
    return p.parse_args(argv)


def get_mesh_bounds(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def clean_and_normalize_dive_bell(
    raw_glb: Path,
    yaw_deg: float,
    target_tris: int,
    preserve_xy_aspect: bool = False,
) -> bpy.types.Object:
    """Import raw Hunyuan3D GLB, strip floaters/loose verts, align front to Blender +Y (glTF -Z),
    scale cleanly to ~6.5m W x 8.2m H x 6.5m D with bottom_center pivot at Z=0, and decimate."""
    bpy.ops.import_scene.gltf(filepath=str(raw_glb.resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No MESH objects found in {raw_glb}")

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
    obj.name = f"{ASSET_ID}_mesh"
    obj.data.name = f"{ASSET_ID}_mesh"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Drop imported glTF custom split normals: decimation corrupts them into black smudges
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()

    # Weld tiny seam duplicates, drop loose verts, recalculate outward face normals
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

    # Rotate so front airlock hatch faces Blender +Y (exports to glTF -Z forward)
    obj.rotation_mode = "XYZ"
    if abs(yaw_deg) > 1e-4:
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Metric scaling to ~6.5m W x 8.2m H x 6.5m D
    target_w, target_h, target_d = TARGET_DIMS
    lo, hi = get_mesh_bounds(obj)
    sz = hi - lo
    if preserve_xy_aspect:
        sz_h = max(sz.z, 1e-4)
        s_h = target_h / sz_h
        s_xy = target_w / max(max(sz.x, sz.y), 1e-4)
        # Blend gently if raw XY is close to target footprint so circular bathysphere stays round
        s_xy = max(s_h * 0.82, min(s_h * 1.18, s_xy))
        obj.scale = (s_xy, s_xy, s_h)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    else:
        kit.ground_and_scale_to_manifest([obj], target_w, target_h, target_d)

    # Decimate cleanly into [6500, 18000] triangle budget while preserving UVs
    obj.data.calc_loop_triangles()
    cur_tris = len(obj.data.loop_triangles)
    if cur_tris > target_tris:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        dec = obj.modifiers.new(name="DiveBellDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.05, float(target_tris) / float(cur_tris))
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Final clean pass: outward normals, smooth shading, exact bottom_center pivot (min_z == 0.0)
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    loose2 = [v for v in bm2.verts if not v.link_faces]
    if loose2:
        bmesh.ops.delete(bm2, geom=loose2, context="VERTS")
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    if not preserve_xy_aspect:
        kit.ground_and_scale_to_manifest([obj], target_w, target_h, target_d)
    else:
        lo2, hi2 = get_mesh_bounds(obj)
        cx = 0.5 * (lo2.x + hi2.x)
        cy = 0.5 * (lo2.y + hi2.y)
        min_z = lo2.z
        for v in obj.data.vertices:
            v.co.x -= cx
            v.co.y -= cy
            v.co.z -= min_z
        obj.data.update()

    if obj.data.has_custom_normals:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    # Hard-surface shading: smooth curved hull panels, crisp creases on riveted plate seams/gantry edges
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42.0), keep_sharp_edges=True)
    except Exception as exc:  # pragma: no cover - older Blender fallback
        print(f"[WARN] shade_smooth_by_angle unavailable ({exc}); using plain smooth shading", flush=True)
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
    jpeg_quality: int = 92,
) -> bpy.types.Image:
    tmp = Path(tempfile.mkdtemp(prefix="ir_v3_img_"))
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


def pack_dive_bell_pbr_1k(
    obj: bpy.types.Object,
    albedo_size: int = 1024,
    orm_size: int = 1024,
    albedo_jpeg: bool = True,
    jpeg_quality: int = 92,
) -> None:
    """Packs embedded 1K PBR textures into the Dive-Bell material:
      - 1K sRGB Albedo
      - 1K Non-Color lossless _orm.png (R=AO, G=Roughness, B=Metallic) calibrated for weathered
        riveted titanium plating + matte industrial safety amber paint + rust crevices
      - 1K sRGB Emissive PNG isolating glowing cyan sonar floodlights & warm amber beacon accents
    """
    if not obj.data.materials:
        mat = kit.make_pbr_material(f"{ASSET_ID}_PBR", "#3D4652", metallic=0.62, roughness=0.44)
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

        tmp_alb = bpy.data.images.new(f"{ASSET_ID}_albedo_tmp", width=w, height=h, alpha=False)
        tmp_alb.colorspace_settings.name = "sRGB"
        tmp_alb.pixels.foreach_set(rgba.ravel())
        new_alb = _pack_image_encoded(
            tmp_alb,
            name=f"{ASSET_ID}_albedo",
            colorspace="sRGB",
            use_jpeg=albedo_jpeg,
            jpeg_quality=jpeg_quality,
        )
        alb_node.image = new_alb
        if orig_img.users == 0:
            bpy.data.images.remove(orig_img)

        if orm_size == w:
            rgb_o = rgb
        else:
            ys = np.linspace(0, h - 1, orm_size).astype(np.int32)
            xs = np.linspace(0, w - 1, orm_size).astype(np.int32)
            rgb_o = rgb[np.ix_(ys, xs)]

        r, g, b = rgb_o[:, :, 0], rgb_o[:, :, 1], rgb_o[:, :, 2]
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b

        # Detect warm rust / painted safety-amber regions vs. dark riveted titanium metal
        sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        paint_or_rust = np.clip((r - b - 0.10) * 3.0, 0.0, 1.0) * np.clip(sat * 2.2, 0.0, 1.0)

        # Calibrated industrial PBR ORM: R=AO, G=Roughness, B=Metallic
        ao = np.clip(0.54 + 0.58 * np.sqrt(np.clip(luma, 0.0, 1.0)), 0.36, 1.0)
        rough = np.clip(0.42 + 0.24 * (1.0 - luma) + 0.16 * paint_or_rust, 0.26, 0.86)
        metal = np.clip(0.68 * (1.0 - 0.72 * paint_or_rust) * np.clip((luma + 0.08) / 0.36, 0.30, 1.0), 0.10, 0.84)

        # Gentle 6-bit quantization preserves smooth PBR gradients while slashing lossless PNG size ~50%
        ao = np.round(ao * 63.0) / 63.0
        rough = np.round(rough * 63.0) / 63.0
        metal = np.round(metal * 63.0) / 63.0

        orm_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
        orm_rgba[:, :, 0] = ao
        orm_rgba[:, :, 1] = rough
        orm_rgba[:, :, 2] = metal

        # Rebuild clean glTF PBR shader wiring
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

        tmp_orm = bpy.data.images.new(f"{ASSET_ID}_orm_tmp", width=orm_size, height=orm_size, alpha=False)
        tmp_orm.colorspace_settings.name = "Non-Color"
        tmp_orm.pixels.foreach_set(orm_rgba.ravel())
        orm_img = _pack_image_encoded(tmp_orm, name=f"{ASSET_ID}_orm", colorspace="Non-Color", use_jpeg=False)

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

        # Emissive map: glowing cyan recessed floodlights + intense warm amber indicator lamps
        cyan_m = (
            np.clip((b - r - 0.12) * 4.0, 0.0, 1.0)
            * np.clip((g - r - 0.06) * 4.0, 0.0, 1.0)
            * np.clip((b + g - 0.62) * 2.5, 0.0, 1.0)
        )
        amber_m = (
            np.clip((r - b - 0.34) * 3.8, 0.0, 1.0)
            * np.clip((g - b - 0.18) * 3.4, 0.0, 1.0)
            * np.clip((r + g - 1.24) * 3.5, 0.0, 1.0)
        )
        em_mask = np.maximum(cyan_m, amber_m * 0.85)
        if float(em_mask.max()) > 0.20:
            em_rgba = np.ones((orm_size, orm_size, 4), dtype=np.float32)
            em_rgba[:, :, 0] = np.clip(r * em_mask * 1.45, 0.0, 1.0)
            em_rgba[:, :, 1] = np.clip(g * em_mask * 1.45, 0.0, 1.0)
            em_rgba[:, :, 2] = np.clip(b * em_mask * 1.45, 0.0, 1.0)
            tmp_em = bpy.data.images.new(f"{ASSET_ID}_emissive_tmp", width=orm_size, height=orm_size, alpha=False)
            tmp_em.colorspace_settings.name = "sRGB"
            tmp_em.pixels.foreach_set(em_rgba.ravel())
            em_img = _pack_image_encoded(tmp_em, name=f"{ASSET_ID}_emissive", colorspace="sRGB", use_jpeg=False)

            em_node = nodes.new("ShaderNodeTexImage")
            em_node.image = em_img
            em_node.location = (-600, -480)
            if "Emission Color" in bsdf.inputs:
                links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
                bsdf.inputs["Emission Strength"].default_value = 3.2


def attach_ucx_and_sockets(mesh_obj: bpy.types.Object) -> None:
    """Attach lightweight UCX_ convex collision proxy and crown/hatch gameplay socket empties."""
    # Pure convex hull (interior/unused source geometry deleted), decimated to a lean ~96-tri proxy
    hull_mesh = bpy.data.meshes.new(f"UCX_{ASSET_ID}_00")
    bm = bmesh.new()
    for v in mesh_obj.data.vertices:
        bm.verts.new(v.co.copy())
    bm.verts.ensure_lookup_table()
    res = bmesh.ops.convex_hull(bm, input=list(bm.verts))
    drop = [g for g in res.get("geom_interior", []) + res.get("geom_unused", []) if isinstance(g, bmesh.types.BMVert)]
    if drop:
        bmesh.ops.delete(bm, geom=list({id(g): g for g in drop}.values()), context="VERTS")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hull_mesh)
    bm.free()
    proxy = bpy.data.objects.new(f"UCX_{ASSET_ID}_00", hull_mesh)
    bpy.context.collection.objects.link(proxy)
    proxy.data.calc_loop_triangles()
    cur = len(proxy.data.loop_triangles)
    if cur > 96:
        bpy.ops.object.select_all(action="DESELECT")
        proxy.select_set(True)
        bpy.context.view_layer.objects.active = proxy
        dec = proxy.modifiers.new(name="ColliderDecimate", type="DECIMATE")
        dec.ratio = max(0.02, 96.0 / float(cur))
        bpy.ops.object.modifier_apply(modifier=dec.name)
    proxy.display_type = "WIRE"
    proxy.hide_render = True
    proxy["is_collision_proxy"] = True
    proxy.parent = mesh_obj
    proxy.data.calc_loop_triangles()
    print(f"[UCX] {proxy.name}: {len(proxy.data.vertices)} verts / {len(proxy.data.loop_triangles)} tris", flush=True)
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj

    lo, hi = get_mesh_bounds(mesh_obj)
    height = max(0.5, hi.z - lo.z)
    for sname, loc in (
        ("crown", (0.0, 0.0, round(height * 0.92, 4))),
        ("hatch_front", (0.0, round(hi.y, 4), round(height * 0.42, 4))),
    ):
        emp = bpy.data.objects.new(sname, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.25
        emp.location = loc
        emp.parent = mesh_obj
        bpy.context.collection.objects.link(emp)


def export_dive_bell_glb(out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    kwargs = dict(
        filepath=str(out_path.resolve()),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="AUTO",
        export_jpeg_quality=92,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs, export_vertex_color="ACTIVE")
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)


def render_4angle_turntable(glb_path: Path, out_png_path: Path, clay_mode: bool, panel_size: int = 448) -> str:
    """Renders 4-angle turntable (Front 0 deg, 3/4 38 deg, Side 90 deg, Back 180 deg)
    with UCX_ collision proxies stripped so the sculpted silhouette is 100% unobstructed."""
    kit.reset_clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))

    visual_meshes = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            low = o.name.lower()
            if low.startswith(("ucx_", "ubx_", "usp_", "ucp_")):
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
        # Lifted studio ambient fill so crevices/undersides read as geometry, not crushed black shadow
        bg.inputs[0].default_value = (0.16, 0.17, 0.19, 1.0)
        bg.inputs[1].default_value = 1.0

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

    tmp_dir = Path(tempfile.mkdtemp(prefix="ir_v3_turn_"))
    dist = span * 2.25
    panel_paths = []
    # Asset faces +Y in Blender (glTF -Z forward), so 0 deg places camera in front (+Y) looking toward -Y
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


def inspect_glb_metrics(glb_path: Path) -> dict:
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
    ucx_count = 0
    for mesh in gltf.get("meshes") or []:
        mname = str(mesh.get("name") or "").lower()
        if mname.startswith(("ucx_", "ubx_", "usp_", "ucp_")):
            ucx_count += 1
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
        "file_kb": round(glb_path.stat().st_size / 1024.0, 1),
        "draco": "KHR_draco_mesh_compression" in exts,
        "tris": tris,
        "primitives": prims,
        "width": round(maxs[0] - mins[0], 4),
        "height": round(maxs[1] - mins[1], 4),
        "depth": round(maxs[2] - mins[2], 4),
        "min_y": round(mins[1], 4),
        "has_color0": has_color0,
        "has_base_color_tex": has_base_tex,
        "ucx_colliders": ucx_count,
        "images": img_info,
        "textures": len(gltf.get("textures") or []),
    }


def _remove_small_islands(obj: bpy.types.Object, min_face_frac: float = 0.002) -> int:
    """Delete disconnected floater islands smaller than min_face_frac of total faces."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    total = len(bm.faces)
    seen = set()
    doomed = []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack = [f]
        island = []
        seen.add(f.index)
        while stack:
            cur = stack.pop()
            island.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index)
                        stack.append(nf)
        if len(island) < total * min_face_frac:
            doomed.extend(island)
    if doomed:
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(doomed)


def fit_pressure_sphere(obj: bpy.types.Object) -> dict:
    """Robustly fit the bathysphere pressure hull (center + radius) from the neural mesh:
    per-height-slice inner-hull radius (25th percentile, ignoring axis gantry/pedestal verts),
    then least-squares circle profile r^2 + z^2 = 2*zc*z + (R^2 - zc^2)."""
    n = len(obj.data.vertices)
    co = np.empty(n * 3, dtype=np.float64)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(n, 3)
    zmin, zmax = float(co[:, 2].min()), float(co[:, 2].max())
    h = zmax - zmin
    mid = co[(co[:, 2] > zmin + 0.35 * h) & (co[:, 2] < zmin + 0.65 * h)]
    cx = 0.5 * (float(mid[:, 0].min()) + float(mid[:, 0].max()))
    cy = 0.5 * (float(mid[:, 1].min()) + float(mid[:, 1].max()))
    r_xy = np.hypot(co[:, 0] - cx, co[:, 1] - cy)
    r_guess = float(np.percentile(np.hypot(mid[:, 0] - cx, mid[:, 1] - cy), 25))
    zs, rs = [], []
    for k in range(40):
        z0 = zmin + h * (0.18 + 0.64 * k / 39.0)
        sel = (np.abs(co[:, 2] - z0) < h * 0.008) & (r_xy > 0.35 * r_guess)
        if sel.sum() < 40:
            continue
        zs.append(z0)
        rs.append(float(np.percentile(r_xy[sel], 25)))
    zs = np.array(zs)
    rs = np.array(rs)
    a_mat = np.stack([2.0 * zs, np.ones_like(zs)], axis=1)
    b_vec = rs ** 2 + zs ** 2
    best = None
    keep = np.ones_like(zs, dtype=bool)
    for _ in range(3):  # iterative outlier rejection (slices hitting pedestal / gantry collar)
        sol, *_ = np.linalg.lstsq(a_mat[keep], b_vec[keep], rcond=None)
        zc = float(sol[0])
        R = math.sqrt(max(1e-6, float(sol[1]) + zc * zc))
        pred = np.sqrt(np.clip(R * R - (zs - zc) ** 2, 0.0, None))
        resid = np.abs(pred - rs)
        keep = resid < max(0.02 * R, np.percentile(resid, 70))
        best = (zc, R)
    zc, R = best
    info = {"center": Vector((cx, cy, zc)), "R": R, "zmin": zmin, "zmax": zmax, "h": h,
            "base_half": 0.5 * max(float(np.ptp(co[co[:, 2] < zmin + 0.06 * h][:, 0])), float(np.ptp(co[co[:, 2] < zmin + 0.06 * h][:, 1])))}
    print(f"[CAGE] sphere fit center=({cx:.4f},{cy:.4f},{zc:.4f}) R={R:.4f} h={h:.4f} slices={int(keep.sum())}/{len(zs)} base_half={info['base_half']:.4f}", flush=True)
    return info


def strip_torn_rib_shell(obj: bpy.types.Object) -> dict:
    """Delete torn neural rib/strap shards standing proud of the pressure hull, fill attachment holes,
    and relax hull bumps toward the fitted radius (keeping 35% of panel relief)."""
    info = fit_pressure_sphere(obj)
    C, R = info["center"], info["R"]
    z_lo, z_hi = C.z - 0.93 * R, C.z + 0.86 * R
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    doomed = []
    for f in bm.faces:
        c = f.calc_center_median()
        if z_lo < c.z < z_hi and (c - C).length > R * 1.035:
            doomed.append(f)
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[CAGE] deleted {len(doomed)} torn rib faces", flush=True)
    _remove_small_islands(obj, 0.004)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    boundary = [e for e in bm.edges if e.is_boundary]
    res = bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
    new_faces = res.get("faces", [])
    if new_faces:
        bmesh.ops.triangulate(bm, faces=new_faces)
    # Relax hull relief toward fitted radius so torn attachment scars disappear
    for v in bm.verts:
        if z_lo - 0.04 * R < v.co.z < z_hi + 0.04 * R:
            d_vec = v.co - C
            d = d_vec.length
            if 0.90 * R < d < 1.045 * R and d > 1e-6:
                v.co = C + d_vec * ((R + 0.35 * (d - R)) / d)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[CAGE] filled {len(new_faces)} hull attachment holes", flush=True)
    lap = obj.modifiers.new(name="HullRelax", type="LAPLACIANSMOOTH")
    lap.lambda_factor = 0.5
    lap.iterations = 3
    lap.use_volume_preserve = True
    lap.use_normalized = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=lap.name)
    return info


def _sweep_profile(bm, rings: list[list[Vector]], cyclic: bool) -> None:
    """Skin consecutive profile rings (each a closed 8-point chamfered loop) into quads, capping open ends."""
    vrings = [[bm.verts.new(p) for p in ring] for ring in rings]
    n_prof = len(vrings[0])
    n_r = len(vrings)
    seg_count = n_r if cyclic else n_r - 1
    for i in range(seg_count):
        a = vrings[i]
        b = vrings[(i + 1) % n_r]
        for j in range(n_prof):
            j2 = (j + 1) % n_prof
            bm.faces.new((a[j], a[j2], b[j2], b[j]))
    if not cyclic:
        bm.faces.new(list(reversed(vrings[0])))
        bm.faces.new(vrings[-1])


def _chamfer_profile(w: float, t: float, c: float) -> list[tuple[float, float]]:
    """8-point chamfered rectangle in (side s, radial r) coords; r from 0 (embedded) to t (outer face)."""
    return [(-w / 2 + c, 0.0), (w / 2 - c, 0.0), (w / 2, c), (w / 2, t - c),
            (w / 2 - c, t), (-w / 2 + c, t), (-w / 2, t - c), (-w / 2, c)]


def sweep_hard_surface_cage(obj: bpy.types.Object, info: dict) -> None:
    """Sweep clean chamfered hard-surface cage geometry around the fitted pressure hull:
    8 meridian strap bands, equator + lower + upper latitude rings, and 4 splayed anchoring struts
    down to the skid base. Swept profiles (not primitives) with crisp 45-degree chamfers."""
    C, R = info["center"], info["R"]
    rb = R * 0.985
    bm = bmesh.new()
    bm.from_mesh(obj.data)

    def n_vec(phi, th):
        return Vector((math.cos(phi) * math.cos(th), math.cos(phi) * math.sin(th), math.sin(phi)))

    def e_th(th):
        return Vector((-math.sin(th), math.cos(th), 0.0))

    def e_phi(phi, th):
        return Vector((-math.sin(phi) * math.cos(th), -math.sin(phi) * math.sin(th), math.cos(phi)))

    # 1. Meridian strap bands (offset 22.5 deg so the front +X hatch face stays open)
    prof_m = _chamfer_profile(0.115 * R, 0.065 * R, 0.016 * R)
    phi0, phi1 = math.radians(-66.0), math.radians(64.0)
    for k in range(8):
        th = math.radians(22.5 + 45.0 * k)
        rings = []
        for i in range(38):
            phi = phi0 + (phi1 - phi0) * i / 37.0
            nv, sv = n_vec(phi, th), e_th(th)
            rings.append([C + nv * (rb + r) + sv * s for s, r in prof_m])
        _sweep_profile(bm, rings, cyclic=False)

    # 2. Latitude rings: heavy equator flange, lower anchor ring, upper gantry collar ring
    for phi_deg, w, t in ((0.0, 0.13, 0.085), (-52.0, 0.10, 0.075), (56.0, 0.09, 0.07)):
        phi = math.radians(phi_deg)
        prof = _chamfer_profile(w * R, t * R, 0.018 * R)
        rings = []
        for i in range(96):
            th = 2.0 * math.pi * i / 96.0
            nv, sv = n_vec(phi, th), e_phi(phi, th)
            rings.append([C + nv * (rb + 0.012 * R + r) + sv * s for s, r in prof])
        _sweep_profile(bm, rings, cyclic=True)

    # 3. Four splayed anchoring struts from the lower anchor ring down to the skid base corners
    phi_low = math.radians(-52.0)
    base_top = info["zmin"] + 0.075 * info["h"]
    reach = min(info["base_half"] * 1.18, R * 1.45)
    prof_s = _chamfer_profile(0.12 * R, 0.12 * R, 0.022 * R)
    for k in range(4):
        th = math.radians(45.0 + 90.0 * k)
        a = C + n_vec(phi_low, th) * (rb + 0.05 * R)
        b = Vector((C.x + math.cos(th) * reach, C.y + math.sin(th) * reach, base_top))
        d = (b - a).normalized()
        u = d.cross(Vector((0.0, 0.0, 1.0))).normalized()
        v = u.cross(d).normalized()
        rings = []
        for i in range(6):
            p = a.lerp(b, i / 5.0)
            rings.append([p + u * s + v * (r - 0.06 * R) for s, r in prof_s])
        _sweep_profile(bm, rings, cyclic=False)
        # chamfered foot pad
        foot_prof = _chamfer_profile(0.30 * R, 0.30 * R, 0.05 * R)
        fx, fy = Vector((math.cos(th), math.sin(th), 0.0)), Vector((-math.sin(th), math.cos(th), 0.0))
        foot_rings = []
        for zz in (base_top - 0.02 * R, base_top + 0.07 * R):
            foot_rings.append([Vector((b.x, b.y, zz)) + fx * (r - 0.15 * R) + fy * s for s, r in foot_prof])
        _sweep_profile(bm, foot_rings, cyclic=False)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    obj.data.calc_loop_triangles()
    print(f"[CAGE] swept hard-surface cage added; total tris={len(obj.data.loop_triangles)}", flush=True)


def prep_high_res_shape(args) -> None:
    """Refinement pre-pass on the raw ~1.6M-face Hunyuan3D shape, kept in Hunyuan's native frame
    (no scale/yaw) so Hunyuan3D-Paint can re-texture it afterwards:
      1. voxel remesh (~2.5cm at final 8.2m scale) to fuse torn rib shards into watertight bands
      2. strip floater islands, light corrective/Laplacian smoothing of voxel stair-stepping
      3. planar limited-dissolve + edge-collapse decimation to ~26K tris so flat rib bands stay clean
    """
    kit.reset_clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(Path(args.prep_shape).resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for extra in [o for o in list(bpy.context.scene.objects) if o.type != "MESH"]:
        bpy.data.objects.remove(extra, do_unlink=True)

    lo, hi = get_mesh_bounds(obj)
    raw_h = max(hi.z - lo.z, 1e-4)
    voxel = args.voxel if args.voxel > 0 else raw_h * (0.025 / TARGET_DIMS[1])
    print(f"[PREP] raw faces={len(obj.data.polygons)} raw_h={raw_h:.4f} voxel={voxel:.5f}", flush=True)

    removed = _remove_small_islands(obj, 0.0015)
    print(f"[PREP] removed {removed} floater faces pre-remesh", flush=True)

    rem = obj.modifiers.new(name="VoxelRemesh", type="REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel
    rem.adaptivity = 0.0
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)
    print(f"[PREP] voxel faces={len(obj.data.polygons)}", flush=True)

    removed = _remove_small_islands(obj, 0.002)
    print(f"[PREP] removed {removed} floater faces post-remesh", flush=True)

    cage_info = None
    if args.rebuild_cage:
        cage_info = strip_torn_rib_shell(obj)

    cs = obj.modifiers.new(name="CorrectiveSmooth", type="CORRECTIVE_SMOOTH")
    cs.factor = 0.5
    cs.iterations = 4
    cs.smooth_type = "SIMPLE"
    cs.rest_source = "ORCO"
    bpy.ops.object.modifier_apply(modifier=cs.name)
    lap = obj.modifiers.new(name="LaplacianSmooth", type="LAPLACIANSMOOTH")
    lap.lambda_factor = 0.35
    lap.iterations = 2
    lap.use_volume_preserve = True
    lap.use_normalized = True
    bpy.ops.object.modifier_apply(modifier=lap.name)

    # Planar limited dissolve first (flat rib bands / plates collapse to few big faces), then collapse
    dis = obj.modifiers.new(name="PlanarDissolve", type="DECIMATE")
    dis.decimate_type = "DISSOLVE"
    dis.angle_limit = math.radians(1.5)
    dis.use_dissolve_boundaries = False
    bpy.ops.object.modifier_apply(modifier=dis.name)
    tri = obj.modifiers.new(name="Tri", type="TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=tri.name)
    obj.data.calc_loop_triangles()
    cur = len(obj.data.loop_triangles)
    print(f"[PREP] after planar dissolve tris={cur}", flush=True)
    if cur > args.prep_tris:
        dec = obj.modifiers.new(name="Collapse", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = float(args.prep_tris) / float(cur)
        dec.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    if cage_info is not None:
        sweep_hard_surface_cage(obj, cage_info)
    obj.data.calc_loop_triangles()
    print(f"[PREP] final tris={len(obj.data.loop_triangles)}", flush=True)
    for poly in obj.data.polygons:
        poly.use_smooth = True

    out = Path(args.prep_out)
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out.resolve()), export_format="GLB", export_yup=True, export_apply=True,
        export_materials="NONE", export_draco_mesh_compression_enable=False,
    )
    print(f"[PREP] wrote {out}", flush=True)
    if args.prep_clay:
        render_4angle_turntable(out, Path(args.prep_clay), clay_mode=True, panel_size=448)
        print(f"[PREP] clay {args.prep_clay}", flush=True)


def main():
    args = parse_args()
    if args.prep_shape:
        prep_high_res_shape(args)
        return
    raw_glb = Path(args.raw_glb)
    if not raw_glb.exists():
        raise SystemExit(f"ERROR: Raw Hunyuan3D GLB not found: {raw_glb}")

    out_glb = Path(args.out_glb)
    kit.reset_clean_scene()
    print(f"\n=== Forging neural {ASSET_ID} (yaw={args.yaw_deg}deg, target_tris={args.target_tris}) ===", flush=True)
    mesh_obj = clean_and_normalize_dive_bell(
        raw_glb,
        yaw_deg=args.yaw_deg,
        target_tris=args.target_tris,
        preserve_xy_aspect=args.preserve_xy_aspect,
    )

    pack_dive_bell_pbr_1k(mesh_obj, albedo_size=1024, orm_size=1024, albedo_jpeg=True, jpeg_quality=92)

    ao_info = kit.bake_vertex_ao_and_curvature(
        mesh_obj,
        ao_rays=16,
        ao_distance=1.15,
        ao_strength=0.40,
        curvature_strength=0.18,
        attribute_name="Col",
        auto_wire_into_materials=False,
    )
    print(f"[AO_BAKE] {ASSET_ID} -> {json.dumps(ao_info)}", flush=True)

    attach_ucx_and_sockets(mesh_obj)
    export_dive_bell_glb(out_glb)
    metrics = inspect_glb_metrics(out_glb)

    if metrics["file_mb"] > float(args.max_mb):
        print(f"[BUDGET] {ASSET_ID} was {metrics['file_mb']} MB > {args.max_mb} MB; re-packing JPEG q=86...", flush=True)
        pack_dive_bell_pbr_1k(mesh_obj, albedo_size=1024, orm_size=1024, albedo_jpeg=True, jpeg_quality=86)
        export_dive_bell_glb(out_glb)
        metrics = inspect_glb_metrics(out_glb)

    if not metrics["has_base_color_tex"]:
        raise RuntimeError(f"[{ASSET_ID}] Exported GLB is missing baseColorTexture!")
    if not metrics["draco"]:
        raise RuntimeError(f"[{ASSET_ID}] Exported GLB is missing KHR_draco_mesh_compression!")
    if not metrics["has_color0"]:
        raise RuntimeError(f"[{ASSET_ID}] Exported GLB is missing COLOR_0 vertex AO attribute!")
    if metrics["ucx_colliders"] < 1:
        raise RuntimeError(f"[{ASSET_ID}] Exported GLB is missing UCX_ convex collision proxy!")

    metrics["ao_bake"] = ao_info

    if not args.skip_clay:
        clay_path = Path(args.clay_out)
        render_4angle_turntable(out_glb, clay_path, clay_mode=True, panel_size=448)
        metrics["clay_turntable"] = str(clay_path)
        if args.textured_preview:
            tex_path = Path(args.textured_preview)
            render_4angle_turntable(out_glb, tex_path, clay_mode=False, panel_size=448)
            metrics["textured_preview"] = str(tex_path)

    TEMP_ROOT.mkdir(parents=True, exist_ok=True)
    summary_path = TEMP_ROOT / "dive_bell_forge_summary.json"
    summary_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print("\n=== DIVE_BELL_FORGE_METRICS ===")
    print(json.dumps(metrics, indent=2), flush=True)


if __name__ == "__main__":
    main()
