#!/usr/bin/env python3
"""Headless Blender 5.2 Underwater Set-Piece World Asset Forge for Ironreef: Deepwater Mech-Breaker.

Run via:
  & "C:\\GameDev\\apps\\blender\\blender.exe" -b --python tools/forge_world_assets.py

Produces 5 Draco-compressed glTF 2.0 `.glb` world props in `assets/models/` (1 unit = 1m,
bottom_center pivot `min_y == 0`, embedded 1K PBR textures, NEVER saves `.blend` files):
  1. assets/models/prop_basalt_arch.glb
  2. assets/models/prop_coral_outcrop.glb
  3. assets/models/prop_sunken_wreck.glb
  4. assets/models/prop_hydrothermal_vent.glb
  5. assets/models/prop_salvage_beacon.glb
"""

import json
import math
import os
from pathlib import Path
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Matrix

SKILL_SCRIPTS = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
if str(SKILL_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SKILL_SCRIPTS))

import blender_asset_kit as kit
kit.bpy = bpy

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "assets" / "models"
TEX_DIR = ROOT / "assets" / "textures"
TEMP_TEX_DIR = Path(os.environ.get("TEMP", r"C:\Temp")) / "ironreef_env_pbr"
PROP_TEX_DIR = TEMP_TEX_DIR / "prop_tex_512"
QA_PREVIEW_DIR = TEMP_TEX_DIR / "prop_previews"

MODELS_DIR.mkdir(parents=True, exist_ok=True)
QA_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)


def tex_prefix(name: str) -> str:
    """Prefer fast-streaming 512px PBR copies for embedded GLB textures, falling back to 1K source."""
    p512 = PROP_TEX_DIR / name
    if Path(f"{p512}_albedo.png").exists():
        return str(p512)
    ptmp = TEMP_TEX_DIR / name
    if Path(f"{ptmp}_albedo.png").exists():
        return str(ptmp)
    return str(TEX_DIR / name)


def apply_all_modifiers(obj):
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


def ensure_cube_uvs(obj, cube_size: float = 2.4):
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


def set_smooth(obj, smooth: bool = True):
    if obj.type != "MESH":
        return
    for p in obj.data.polygons:
        p.use_smooth = smooth


def make_emissive_pbr_mat(name: str, base_hex: str, emissive_hex: str, strength: float, roughness: float = 0.22, metallic: float = 0.1):
    mat = kit.make_pbr_material(
        name=name,
        base_hex=base_hex,
        metallic=metallic,
        roughness=roughness,
        emission_hex=emissive_hex,
        emission_strength=strength,
    )
    return mat


def finalize_and_export(name: str, target_dims: tuple[float, float, float], max_tris: int = 24000, cube_uv_size: float = 2.6):
    """Applies modifiers, ensures UVs, grounds & scales to exact target_dims (W, H, D in glTF Y-up),
    decimates if above max_tris, renders preview to TEMP, and exports Draco GLB."""
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in meshes:
        apply_all_modifiers(o)

    # Compute tri count and gently decimate heaviest mesh if over budget
    total_tris = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        total_tris += len(o.data.loop_triangles)

    if total_tris > max_tris:
        ratio = max(0.25, (max_tris * 0.92) / float(total_tris))
        for o in meshes:
            if len(o.data.loop_triangles) > 800:
                bpy.ops.object.select_all(action="DESELECT")
                o.select_set(True)
                bpy.context.view_layer.objects.active = o
                dec = o.modifiers.new(name="BudgetDecimate", type="DECIMATE")
                dec.ratio = ratio
                bpy.ops.object.modifier_apply(modifier=dec.name)

    kit.ground_and_scale_to_manifest(meshes, target_dims[0], target_dims[1], target_dims[2])

    for o in meshes:
        if not o.data.uv_layers:
            ensure_cube_uvs(o, cube_size=cube_uv_size)

    # Measure final exact glTF dimensions (Blender X=W, Z=H, Y=D, min_z=min_y)
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    final_tris = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        final_tris += len(o.data.loop_triangles)
        for v in o.data.vertices:
            wc = o.matrix_world @ v.co
            for i in range(3):
                mins[i] = min(mins[i], wc[i])
                maxs[i] = max(maxs[i], wc[i])

    out_glb = MODELS_DIR / f"{name}.glb"
    kit.export_draco_glb(str(out_glb))

    # Render fast turntable preview in TEMP for visual inspection
    try:
        kit.render_turntable_preview_sheet(str(QA_PREVIEW_DIR / f"{name}_preview.png"), panel_size=320)
    except Exception as exc:
        print(f"[WARN] Preview render skipped for {name}: {exc}")

    info = {
        "id": name,
        "path": f"assets/models/{name}.glb",
        "triangles": final_tris,
        "size_kb": round(out_glb.stat().st_size / 1024.0, 1),
        "dimensions_m": {
            "width": round(maxs[0] - mins[0], 3),
            "height": round(maxs[2] - mins[2], 3),
            "depth": round(maxs[1] - mins[1], 3),
            "min_y": round(mins[2], 4),
        },
    }
    print(f"[OK] Exported {name}.glb | tris={final_tris} | size={info['size_kb']} KB | dims={info['dimensions_m']}")
    return info


# ---------------------------------------------------------------------------
# 1. prop_basalt_arch.glb — Stratified Voronoi Volcanic Sea-Arch
#    MUST use build_voronoi_fractured_cliff_or_arch() with triplanar basalt PBR!
# ---------------------------------------------------------------------------
def build_prop_basalt_arch():
    kit.reset_clean_scene()
    mat_basalt = kit.make_textured_gltf_pbr_material(
        "BasaltCliffPBR", tex_prefix("basalt_cliff"), uv_scale=1.6
    )

    # Main fractured sea-arch using mandatory helper (NEVER swept tube!)
    arch = kit.build_voronoi_fractured_cliff_or_arch(
        name="BasaltSeaArch_Main",
        kind="arch",
        span=15.0,
        height=11.5,
        thickness=3.6,
        seed=409,
        material=mat_basalt,
    )

    # Flanking stratified basalt buttresses so abutments anchor naturally into seabed
    buttress_l = kit.build_voronoi_fractured_cliff_or_arch(
        name="BasaltButtress_L",
        kind="hoodoo",
        span=4.2,
        height=6.2,
        thickness=3.2,
        seed=421,
        material=mat_basalt,
    )
    buttress_l.location = (-8.2, 0.8, 0.0)

    buttress_r = kit.build_voronoi_fractured_cliff_or_arch(
        name="BasaltButtress_R",
        kind="hoodoo",
        span=4.6,
        height=7.4,
        thickness=3.4,
        seed=437,
        material=mat_basalt,
    )
    buttress_r.location = (8.1, -0.7, 0.0)

    # Additional jagged keystone crest crag on upper shoulder
    crest = kit.build_voronoi_fractured_cliff_or_arch(
        name="BasaltCrest",
        kind="mesa_ridge",
        span=4.8,
        height=3.4,
        thickness=2.8,
        seed=451,
        material=mat_basalt,
    )
    crest.location = (2.4, 0.3, 9.8)

    # Join into cohesive geological rock formation & re-project world-space triplanar cube UVs
    bpy.ops.object.select_all(action="DESELECT")
    for o in (arch, buttress_l, buttress_r, crest):
        o.select_set(True)
    bpy.context.view_layer.objects.active = arch
    bpy.ops.object.join()
    rock = bpy.context.active_object
    rock.name = "PropBasaltArch"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ensure_cube_uvs(rock, cube_size=3.2)
    set_smooth(rock, False)

    return finalize_and_export("prop_basalt_arch", (18.0, 13.5, 8.2), max_tris=18000, cube_uv_size=3.2)


# ---------------------------------------------------------------------------
# 2. prop_coral_outcrop.glb — Sculpted Layered Table & Staghorn Coral Reef Cluster
# ---------------------------------------------------------------------------
def build_prop_coral_outcrop():
    kit.reset_clean_scene()
    mat_rock = kit.make_textured_gltf_pbr_material("ReefBaseRockPBR", tex_prefix("kelp_rock"), uv_scale=1.5)
    mat_coral = kit.make_textured_gltf_pbr_material("TableCoralPBR", tex_prefix("coral_reef"), uv_scale=1.8)
    mat_stag = kit.make_textured_gltf_pbr_material(
        "StaghornCoralPBR", tex_prefix("coral_reef"), uv_scale=2.4, emission_hex="#E07A48", emission_strength=0.14
    )
    mat_polyp = make_emissive_pbr_mat("BiolumPolyp", "#1996A8", "#22D3EE", strength=2.2, roughness=0.28)

    # Craggy limestone reef rock base
    base_rock = kit.build_voronoi_fractured_cliff_or_arch(
        name="CoralReefBase",
        kind="mesa_ridge",
        span=5.5,
        height=2.8,
        thickness=4.8,
        seed=719,
        material=mat_rock,
    )
    base_rock.scale = (1.15, 1.05, 0.72)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 4 Sculpted tiered table-coral mushroom shelves with ruffled undulating rims
    shelf_specs = [
        ((-1.2, 0.5, 1.55), (2.45, 2.05, 0.36), (0.08, -0.10, 0.3)),
        ((1.35, -0.45, 2.20), (2.15, 1.85, 0.32), (-0.06, 0.11, 1.4)),
        ((-0.25, -1.25, 2.95), (1.80, 1.55, 0.28), (0.09, 0.05, 2.3)),
        ((0.55, 1.35, 1.15), (1.70, 1.50, 0.26), (-0.07, -0.08, 0.9)),
    ]
    rng = random.Random(733)
    for idx, (loc, sc, rot) in enumerate(shelf_specs):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=1.0, depth=0.65, location=loc)
        sh = bpy.context.active_object
        sh.name = f"TableCoral_{idx}"
        # Sculpt tapered stalk underside + fluted ruffled coral plate rim
        for v in sh.data.vertices:
            ang = math.atan2(v.co.y, v.co.x)
            r = math.hypot(v.co.x, v.co.y)
            flute = 1.0 + 0.14 * math.sin(ang * 7.0 + idx * 1.7) + 0.08 * math.cos(ang * 13.0 + idx)
            if v.co.z < 0.0:
                # Taper underside cleanly into a narrow stalk attachment
                v.co.x *= 0.42 * flute
                v.co.y *= 0.42 * flute
                v.co.z -= 0.45 * (1.0 - min(r, 1.0))
            else:
                v.co.x *= flute
                v.co.y *= flute
                # Gentle saucer concavity + organic ripple on top face
                v.co.z += 0.16 * math.sin(ang * 5.0 + idx) * r - 0.12 * (1.0 - r * r)
        sh.scale = sc
        sh.rotation_euler = rot
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        sub = sh.modifiers.new("CoralSubsurf", type="SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        apply_all_modifiers(sh)
        ensure_cube_uvs(sh, cube_size=1.8)
        set_smooth(sh, True)
        sh.data.materials.append(mat_coral)

    # 3 Branching staghorn coral clusters built with build_organic_skin_mesh()
    stag_origins = [
        (0.1, 0.15, 2.35, 1.15, 0.2),
        (-1.9, -0.6, 1.45, 0.92, 1.9),
        (1.85, 0.95, 1.75, 0.98, 3.8),
    ]
    for c_idx, (ox, oy, oz, scale_s, yaw_s) in enumerate(stag_origins):
        nodes = [(0.0, 0.0, 0.0), (0.0, 0.0, 0.55)]
        edges = [(0, 1)]
        radii = [(0.26, 0.26), (0.20, 0.20)]

        # 5 primary forks splitting into 2 sub-antlers each
        for b in range(5):
            ang = yaw_s + b * (2.0 * math.pi / 5.0) + rng.uniform(-0.22, 0.22)
            rad_out = rng.uniform(0.65, 1.05) * scale_s
            h_mid = rng.uniform(1.05, 1.55) * scale_s
            p_mid = (math.cos(ang) * rad_out * 0.58, math.sin(ang) * rad_out * 0.58, h_mid * 0.72)
            mid_idx = len(nodes)
            nodes.append(p_mid)
            edges.append((1, mid_idx))
            radii.append((0.15 * scale_s, 0.15 * scale_s))

            for fork in (-1, 1):
                fang = ang + fork * rng.uniform(0.32, 0.55)
                frad = rad_out * rng.uniform(0.95, 1.25)
                fh = h_mid + rng.uniform(0.45, 0.95) * scale_s
                tip_idx = len(nodes)
                nodes.append((math.cos(fang) * frad, math.sin(fang) * frad, fh))
                edges.append((mid_idx, tip_idx))
                radii.append((0.065 * scale_s, 0.065 * scale_s))

        stag = kit.build_organic_skin_mesh(f"Staghorn_{c_idx}", nodes, edges, radii, subsurf_levels=1)
        stag.location = (ox, oy, oz)
        apply_all_modifiers(stag)
        ensure_cube_uvs(stag, cube_size=1.4)
        set_smooth(stag, True)
        stag.data.materials.append(mat_stag)

    # Bioluminescent anemone/polyp cluster accents at reef crevices
    for p_idx, (px, py, pz) in enumerate([(-0.9, 1.4, 1.45), (1.2, -1.2, 1.35), (0.3, -0.2, 3.18)]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.22, location=(px, py, pz))
        pol = bpy.context.active_object
        pol.name = f"CoralPolyp_{p_idx}"
        pol.scale = (1.2, 1.1, 0.65)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ensure_cube_uvs(pol, cube_size=0.6)
        set_smooth(pol, True)
        pol.data.materials.append(mat_polyp)

    return finalize_and_export("prop_coral_outcrop", (8.6, 5.2, 7.6), max_tris=20000, cube_uv_size=1.8)


# ---------------------------------------------------------------------------
# 3. prop_sunken_wreck.glb — Fractured Sunken Ironclad Dreadnought Bow Section
# ---------------------------------------------------------------------------
def build_prop_sunken_wreck():
    kit.reset_clean_scene()
    mat_hull = kit.make_textured_gltf_pbr_material("DreadnoughtHullPBR", tex_prefix("rusted_hull"), uv_scale=2.2)
    mat_dark_steel = kit.make_textured_gltf_pbr_material("DreadnoughtInteriorPBR", tex_prefix("basalt_cliff"), uv_scale=2.0)
    mat_core = make_emissive_pbr_mat("ReactorBreachCyan", "#166D84", "#22D3EE", strength=4.2, roughness=0.15, metallic=0.2)

    # 1. Sculpted tapered dreadnought bow hull using bmesh lofted stations (stern break y=-9 to prow y=+11)
    #    Includes sheer rise toward the prow and jagged broken stern fracture!
    mesh = bpy.data.meshes.new("DreadnoughtHull_Mesh")
    bm = bmesh.new()
    stations = [
        # (y, half_beam_bot, half_beam_top, z_keel, z_deck, flare)
        (-9.5, 3.4, 4.4, 0.0, 4.9, 0.2),
        (-6.0, 3.8, 4.7, 0.0, 5.1, 0.25),
        (-2.0, 3.6, 4.5, 0.1, 5.4, 0.35),
        (2.5, 2.9, 3.9, 0.25, 5.9, 0.55),
        (6.8, 1.7, 2.7, 0.55, 6.6, 0.72),
        (10.2, 0.45, 1.15, 1.10, 7.3, 0.65),
        (12.2, 0.08, 0.18, 2.20, 7.85, 0.15),
    ]
    rings = []
    rng = random.Random(909)
    for s_idx, (sy, hb_b, hb_t, zk, zd, flare) in enumerate(stations):
        # Cross-section loop (10 verts around hull)
        zm = 0.5 * (zk + zd)
        hb_m = 0.5 * (hb_b + hb_t) + flare * 0.25
        profile = [
            (0.0, sy, zk),
            (hb_b * 0.65, sy, zk + 0.35),
            (hb_m, sy, zm),
            (hb_t, sy, zd),
            (hb_t * 0.52, sy, zd + 0.18),
            (-hb_t * 0.52, sy, zd + 0.18),
            (-hb_t, sy, zd),
            (-hb_m, sy, zm),
            (-hb_b * 0.65, sy, zk + 0.35),
        ]
        # Jagged torn break at stern station (s_idx == 0)
        ring_v = []
        for p_idx, (px, py, pz) in enumerate(profile):
            if s_idx == 0:
                py += rng.uniform(-1.45, 1.25)
                pz += rng.uniform(-0.35, 0.35)
            ring_v.append(bm.verts.new((px, py, pz)))
        rings.append(ring_v)

    n_prof = len(rings[0])
    for s_idx in range(len(rings) - 1):
        r0 = rings[s_idx]
        r1 = rings[s_idx + 1]
        for i in range(n_prof):
            ni = (i + 1) % n_prof
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # Cap prow tip
    bm.faces.new(rings[-1])
    # Recessed fractured stern bulkhead plate
    stern_center = bm.verts.new((0.0, -7.8, 2.6))
    for i in range(n_prof):
        ni = (i + 1) % n_prof
        bm.faces.new((rings[0][ni], rings[0][i], stern_center))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    hull = bpy.data.objects.new("DreadnoughtHull", mesh)
    bpy.context.collection.objects.link(hull)
    kit.add_hard_surface_modifiers(hull, bevel_width=0.06, bevel_segments=2, subsurf_levels=0)
    apply_all_modifiers(hull)
    ensure_cube_uvs(hull, cube_size=3.5)
    hull.data.materials.append(mat_hull)

    # 2. Structural exposed hull ribs & torn deck girders sticking out of the fractured stern + bow sheer
    for idx in range(7):
        ry = -10.8 + idx * 1.45
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, ry, 5.15 + idx * 0.06))
        rib = bpy.context.active_object
        rib.name = f"DeckRib_{idx}"
        rib.scale = (8.2 - idx * 0.22, 0.28, 0.42)
        rib.rotation_euler = (0.04, rng.uniform(-0.08, 0.08), rng.uniform(-0.05, 0.05))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        kit.add_hard_surface_modifiers(rib, bevel_width=0.03, bevel_segments=2)
        apply_all_modifiers(rib)
        ensure_cube_uvs(rib, cube_size=2.0)
        rib.data.materials.append(mat_dark_steel)

    # Jagged protruding hull keel/bulkhead beams at torn stern
    for b_idx, (bx, bz, blen, rot_y) in enumerate([
        (-2.8, 2.2, 3.8, 0.18),
        (2.9, 3.1, 4.2, -0.14),
        (-1.4, 4.4, 3.2, 0.12),
        (1.6, 1.5, 3.5, -0.22),
    ]):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(bx, -10.4, bz))
        girder = bpy.context.active_object
        girder.name = f"TornGirder_{b_idx}"
        girder.scale = (0.36, blen, 0.48)
        girder.rotation_euler = (0.08, rot_y, rng.uniform(-0.15, 0.15))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        kit.add_hard_surface_modifiers(girder, bevel_width=0.03, bevel_segments=2)
        apply_all_modifiers(girder)
        ensure_cube_uvs(girder, cube_size=2.0)
        girder.data.materials.append(mat_hull)

    # 3. Armored forward main battleship twin-barrel gun turret
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=2.15, depth=1.75, location=(0.0, 2.4, 6.75))
    turret = bpy.context.active_object
    turret.name = "MainTurretCasemate"
    turret.scale = (1.05, 1.32, 0.92)
    turret.rotation_euler = (0.0, 0.0, 0.24)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    kit.add_hard_surface_modifiers(turret, bevel_width=0.08, bevel_segments=2)
    apply_all_modifiers(turret)
    ensure_cube_uvs(turret, cube_size=2.4)
    turret.data.materials.append(mat_hull)

    # Twin battleship cannons
    for side in (-0.62, 0.62):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.26, depth=6.2, location=(side - 0.55, 6.2, 7.15))
        barrel = bpy.context.active_object
        barrel.name = f"MainGunBarrel_{'L' if side < 0 else 'R'}"
        barrel.rotation_euler = (math.radians(78), 0.0, 0.24)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        ensure_cube_uvs(barrel, cube_size=1.6)
        set_smooth(barrel, True)
        barrel.data.materials.append(mat_dark_steel)

    # 4. Armored conning bridge superstructure & broken radar mast
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -3.6, 7.25))
    bridge = bpy.context.active_object
    bridge.name = "ConningBridge"
    bridge.scale = (4.6, 4.2, 3.6)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    kit.add_hard_surface_modifiers(bridge, bevel_width=0.09, bevel_segments=2)
    apply_all_modifiers(bridge)
    ensure_cube_uvs(bridge, cube_size=2.6)
    bridge.data.materials.append(mat_hull)

    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.38, depth=4.4, location=(-0.3, -4.1, 10.6))
    mast = bpy.context.active_object
    mast.name = "BrokenMast"
    mast.rotation_euler = (0.12, -0.18, 0.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ensure_cube_uvs(mast, cube_size=1.5)
    mast.data.materials.append(mat_dark_steel)

    # Crossyard spar
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.14, depth=3.6, location=(-0.6, -4.0, 11.4))
    yard = bpy.context.active_object
    yard.name = "MastYard"
    yard.rotation_euler = (0.0, math.radians(96), 0.15)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ensure_cube_uvs(yard, cube_size=1.5)
    yard.data.materials.append(mat_dark_steel)

    # 5. Subtle cyan reactor breach glowing core embedded in hull side & fractured stern opening
    for idx, (cx, cy, cz, rad) in enumerate([(3.65, 3.2, 3.6, 0.85), (0.0, -7.6, 2.7, 1.05)]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rad, location=(cx, cy, cz))
        core = bpy.context.active_object
        core.name = f"ReactorBreachGlow_{idx}"
        core.scale = (0.55 if idx == 0 else 1.2, 1.15, 0.95)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ensure_cube_uvs(core, cube_size=1.0)
        set_smooth(core, True)
        core.data.materials.append(mat_core)

    # Subtle list/tilt like a grounded sunken battleship resting on seabed rock
    all_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = hull
    bpy.ops.object.join()
    wreck = bpy.context.active_object
    wreck.name = "PropSunkenWreck"
    wreck.rotation_euler = (math.radians(-6.5), math.radians(11.0), 0.0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    return finalize_and_export("prop_sunken_wreck", (11.0, 10.5, 24.0), max_tris=22000, cube_uv_size=3.2)


# ---------------------------------------------------------------------------
# 4. prop_hydrothermal_vent.glb — Craggy Black-Smoker Chimney Stack + 1800K Magma Fissures + Biolum Tube-Worms
# ---------------------------------------------------------------------------
def build_prop_hydrothermal_vent():
    kit.reset_clean_scene()
    mat_obs = kit.make_textured_gltf_pbr_material("VentObsidianPBR", tex_prefix("vent_obsidian"), uv_scale=2.0)
    mat_magma = make_emissive_pbr_mat("MagmaFissure1800K", "#D94408", "#FF6B14", strength=5.8, roughness=0.25)
    mat_worm_stalk = kit.make_pbr_material("TubeWormStalk", "#1E3A4C", metallic=0.05, roughness=0.55)
    mat_worm_plume = make_emissive_pbr_mat("BiolumWormPlume", "#169CB2", "#22D3EE", strength=3.4, roughness=0.22)

    rng = random.Random(1800)

    # Broad craggy volcanic mineral base mound
    mound = kit.build_voronoi_fractured_cliff_or_arch(
        name="VentBaseMound",
        kind="mesa_ridge",
        span=6.5,
        height=3.2,
        thickness=5.2,
        seed=1801,
        material=mat_obs,
    )
    mound.scale = (1.15, 1.10, 0.78)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # 3 Asymmetric craggy black-smoker volcanic chimney cones with hollow throats
    chimney_specs = [
        ("MainChimney", (0.0, 0.0, 0.4), 2.35, 0.85, 10.2, 1811),
        ("SideChimney_L", (-2.15, 0.95, 0.2), 1.45, 0.52, 6.4, 1822),
        ("SideChimney_R", (1.95, -1.15, 0.2), 1.25, 0.48, 5.1, 1833),
    ]
    for cname, loc, r_bot, r_top, ch_h, cseed in chimney_specs:
        bpy.ops.mesh.primitive_cone_add(
            vertices=24, radius1=r_bot, radius2=r_top, depth=ch_h, location=(loc[0], loc[1], loc[2] + ch_h * 0.5)
        )
        ch = bpy.context.active_object
        ch.name = cname
        # Subdivide height rings via loop cuts / simple subsurf before volcanic Voronoi displacement
        sub = ch.modifiers.new("ChimneySub", type="SUBSURF")
        sub.subdivision_type = "SIMPLE"
        sub.levels = 2
        sub.render_levels = 2
        apply_all_modifiers(ch)

        # Craggy organic taper + fluted volcanic ribs + indented crater rim
        crng = random.Random(cseed)
        for v in ch.data.vertices:
            z_norm = (v.co.z - loc[2]) / max(ch_h, 1e-4)
            ang = math.atan2(v.co.y - loc[1], v.co.x - loc[0])
            rib = 1.0 + 0.18 * math.sin(ang * 6.0 + cseed) + 0.10 * math.cos(ang * 11.0 + z_norm * 5.0)
            ridge_step = 1.0 + 0.11 * math.sin(z_norm * 14.0 + cseed)
            dx = (v.co.x - loc[0]) * rib * ridge_step
            dy = (v.co.y - loc[1]) * rib * ridge_step
            # Hollow out top crater mouth
            if z_norm > 0.94 and math.hypot(dx, dy) < r_top * 0.65:
                v.co.z -= ch_h * 0.12
            v.co.x = loc[0] + dx + math.sin(z_norm * 4.5 + cseed) * 0.24
            v.co.y = loc[1] + dy + math.cos(z_norm * 3.8 + cseed) * 0.20

        tex = bpy.data.textures.new(f"{cname}_VTex", type="VORONOI")
        tex.distance_metric = "DISTANCE_SQUARED"
        tex.noise_scale = 0.85
        disp = ch.modifiers.new("ChimneyCrag", type="DISPLACE")
        disp.texture = tex
        disp.texture_coords = "GLOBAL"
        disp.strength = 0.32
        apply_all_modifiers(ch)
        ensure_cube_uvs(ch, cube_size=2.2)
        set_smooth(ch, False)
        ch.data.materials.append(mat_obs)

        # 1800K glowing magma throat core seated inside chimney top crater
        bpy.ops.mesh.primitive_ico_sphere_add(
            subdivisions=2,
            radius=r_top * 0.68,
            location=(loc[0], loc[1], loc[2] + ch_h * 0.93),
        )
        glow = bpy.context.active_object
        glow.name = f"{cname}_MagmaThroat"
        glow.scale = (1.0, 1.0, 0.55)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ensure_cube_uvs(glow, cube_size=1.0)
        set_smooth(glow, True)
        glow.data.materials.append(mat_magma)

    # Jagged glowing 1800K magma fissure ribs pulsing along the main chimney flanks
    for f_idx in range(4):
        ang = f_idx * (math.pi * 0.5) + 0.35
        pts = []
        rads = []
        for s in range(6):
            t = s / 5.0
            rad_f = (2.25 * (1.0 - t) + 0.72 * t) * 0.95
            a_j = ang + math.sin(t * 5.0 + f_idx) * 0.22
            pts.append((math.cos(a_j) * rad_f, math.sin(a_j) * rad_f, 1.1 + t * 8.2))
            rads.append(0.16 * (1.0 - 0.5 * t))
        fis = kit.create_swept_curve_tube(
            name=f"MagmaFissure_{f_idx}",
            points_3d=pts,
            radii=rads,
            bevel_resolution=4,
            resolution_u=8,
            material=mat_magma,
        )
        ensure_cube_uvs(fis, cube_size=1.2)

    # 3 Clusters of bioluminescent abyssal tube-worms around warm vent base
    cluster_locs = [(-2.6, -1.5, 0.85), (2.4, 1.4, 0.95), (0.3, -2.55, 0.75)]
    for cl_idx, (cx, cy, cz) in enumerate(cluster_locs):
        for w_idx in range(5):
            ang = rng.uniform(0, 2.0 * math.pi)
            dist = rng.uniform(0.12, 0.65)
            wx = cx + math.cos(ang) * dist
            wy = cy + math.sin(ang) * dist
            wh = rng.uniform(0.95, 1.95)
            lean_x = math.cos(ang) * rng.uniform(0.18, 0.48)
            lean_y = math.sin(ang) * rng.uniform(0.18, 0.48)

            stalk = kit.create_swept_curve_tube(
                name=f"TubeWorm_{cl_idx}_{w_idx}",
                points_3d=[
                    (wx, wy, cz),
                    (wx + lean_x * 0.45, wy + lean_y * 0.45, cz + wh * 0.55),
                    (wx + lean_x, wy + lean_y, cz + wh),
                ],
                radii=[0.11, 0.095, 0.085],
                bevel_resolution=5,
                resolution_u=6,
                material=mat_worm_stalk,
            )
            ensure_cube_uvs(stalk, cube_size=0.8)

            # Bioluminescent cyan plume crown at tube tip
            bpy.ops.mesh.primitive_ico_sphere_add(
                subdivisions=2, radius=0.145, location=(wx + lean_x, wy + lean_y, cz + wh + 0.07)
            )
            plume = bpy.context.active_object
            plume.name = f"WormPlume_{cl_idx}_{w_idx}"
            plume.scale = (1.0, 1.0, 1.35)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            ensure_cube_uvs(plume, cube_size=0.5)
            set_smooth(plume, True)
            plume.data.materials.append(mat_worm_plume)

    return finalize_and_export("prop_hydrothermal_vent", (8.2, 11.0, 7.8), max_tris=22000, cube_uv_size=2.2)


# ---------------------------------------------------------------------------
# 5. prop_salvage_beacon.glb — Industrial Armored Abyssal Black-Box Salvage Vault
# ---------------------------------------------------------------------------
def build_prop_salvage_beacon():
    kit.reset_clean_scene()
    mat_armor = kit.make_textured_gltf_pbr_material("SalvageArmorPBR", tex_prefix("salvage_armor"), uv_scale=1.6)
    mat_cage = kit.make_textured_gltf_pbr_material("SalvageCagePBR", tex_prefix("rusted_hull"), uv_scale=1.8)
    mat_cyan = make_emissive_pbr_mat("SalvageCoreCyan", "#1698B2", "#22D3EE", strength=4.8, roughness=0.12, metallic=0.1)
    mat_amber = make_emissive_pbr_mat("SalvageTrimAmber", "#B86E12", "#F59E0B", strength=2.6, roughness=0.22, metallic=0.2)

    # 1. Heavy chamfered armored main pressure-vault cube body
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 1.05))
    body = bpy.context.active_object
    body.name = "SalvageVaultBody"
    body.scale = (1.76, 1.72, 1.66)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    kit.add_hard_surface_modifiers(body, bevel_width=0.16, bevel_segments=3)
    apply_all_modifiers(body)
    ensure_cube_uvs(body, cube_size=1.5)
    body.data.materials.append(mat_armor)

    # 2. Heavy armored base skid feet (4 corner pads)
    for sx in (-0.72, 0.72):
        for sy in (-0.70, 0.70):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, sy, 0.14))
            foot = bpy.context.active_object
            foot.name = f"VaultFoot_{sx}_{sy}"
            foot.scale = (0.42, 0.42, 0.28)
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            kit.add_hard_surface_modifiers(foot, bevel_width=0.04, bevel_segments=2)
            apply_all_modifiers(foot)
            ensure_cube_uvs(foot, cube_size=1.0)
            foot.data.materials.append(mat_cage)

    # 3. External protective tubular roll-cage exoskeleton frame around edges
    cage_r = 0.072
    cx, cy, z0, z1 = 0.96, 0.94, 0.24, 1.92
    # 4 vertical corner struts
    for sx in (-cx, cx):
        for sy in (-cy, cy):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=z1 - z0, location=(sx, sy, 0.5 * (z0 + z1)))
            st = bpy.context.active_object
            st.name = f"CageV_{sx}_{sy}"
            ensure_cube_uvs(st, cube_size=1.0)
            set_smooth(st, True)
            st.data.materials.append(mat_cage)

    # Top and bottom perimeter rails (X and Y)
    for rz in (z0, z1):
        for sy in (-cy, cy):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=cx * 2.0, location=(0.0, sy, rz))
            rail = bpy.context.active_object
            rail.name = f"CageX_{rz}_{sy}"
            rail.rotation_euler = (0.0, math.radians(90), 0.0)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            ensure_cube_uvs(rail, cube_size=1.0)
            set_smooth(rail, True)
            rail.data.materials.append(mat_cage)
        for sx in (-cx, cx):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=cage_r, depth=cy * 2.0, location=(sx, 0.0, rz))
            rail = bpy.context.active_object
            rail.name = f"CageY_{rz}_{sx}"
            rail.rotation_euler = (math.radians(90), 0.0, 0.0)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            ensure_cube_uvs(rail, cube_size=1.0)
            set_smooth(rail, True)
            rail.data.materials.append(mat_cage)

    # Corner spherical bumper clamps where roll-cage joints meet
    for sx in (-cx, cx):
        for sy in (-cy, cy):
            for rz in (z0, z1):
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.115, location=(sx, sy, rz))
                node = bpy.context.active_object
                node.name = f"CageJoint_{sx}_{sy}_{rz}"
                ensure_cube_uvs(node, cube_size=0.6)
                set_smooth(node, True)
                node.data.materials.append(mat_cage)

    # 4. Front & Back recessed pressure-porthole core windows with pulsing cyan #22D3EE core!
    for sy_sign, tag in ((-1.0, "Front"), (1.0, "Back")):
        # Bolted steel collar ring
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.38, minor_radius=0.09, major_segments=24, minor_segments=10,
            location=(0.0, sy_sign * 0.89, 1.02)
        )
        collar = bpy.context.active_object
        collar.name = f"CoreCollar_{tag}"
        collar.rotation_euler = (math.radians(90), 0.0, 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        ensure_cube_uvs(collar, cube_size=0.8)
        set_smooth(collar, True)
        collar.data.materials.append(mat_cage)

        # Glowing cyan core lens dome
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.33, location=(0.0, sy_sign * 0.87, 1.02))
        lens = bpy.context.active_object
        lens.name = f"CoreLens_{tag}"
        lens.scale = (1.0, 0.42, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ensure_cube_uvs(lens, cube_size=0.6)
        set_smooth(lens, True)
        lens.data.materials.append(mat_cyan)

        # Slanted telemetry louver bar above porthole
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, sy_sign * 0.84, 1.62))
        bar = bpy.context.active_object
        bar.name = f"StatusBar_{tag}"
        bar.scale = (0.64, 0.14, 0.16)
        bar.rotation_euler = (sy_sign * math.radians(28), 0.0, 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        ensure_cube_uvs(bar, cube_size=0.6)
        bar.data.materials.append(mat_cyan)

    # 5. Side pressure couplings + amber beacon status strips
    for sx_sign, tag in ((-1.0, "L"), (1.0, "R")):
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.34, depth=0.22, location=(sx_sign * 0.92, 0.0, 0.98))
        hub = bpy.context.active_object
        hub.name = f"SideCoupling_{tag}"
        hub.rotation_euler = (0.0, math.radians(90), 0.0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        kit.add_hard_surface_modifiers(hub, bevel_width=0.03, bevel_segments=2)
        apply_all_modifiers(hub)
        ensure_cube_uvs(hub, cube_size=0.8)
        hub.data.materials.append(mat_cage)

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx_sign * 0.91, 0.0, 1.48))
        strip = bpy.context.active_object
        strip.name = f"AmberStrip_{tag}"
        strip.scale = (0.08, 0.72, 0.10)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        ensure_cube_uvs(strip, cube_size=0.6)
        strip.data.materials.append(mat_amber)

    # 6. Top recessed acoustic beacon dome + forged heavy-duty lift-ring shackle!
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.40, depth=0.18, location=(0.0, 0.0, 1.94))
    top_ring = bpy.context.active_object
    top_ring.name = "TopBeaconMount"
    kit.add_hard_surface_modifiers(top_ring, bevel_width=0.03, bevel_segments=2)
    apply_all_modifiers(top_ring)
    ensure_cube_uvs(top_ring, cube_size=0.8)
    top_ring.data.materials.append(mat_cage)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.30, location=(0.0, 0.0, 2.00))
    top_glow = bpy.context.active_object
    top_glow.name = "TopBeaconCore"
    top_glow.scale = (1.0, 1.0, 0.45)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    ensure_cube_uvs(top_glow, cube_size=0.6)
    set_smooth(top_glow, True)
    top_glow.data.materials.append(mat_cyan)

    # Forged overhead lift-ring shackle arch (winch hook target!)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.38, minor_radius=0.068, major_segments=24, minor_segments=10,
        location=(0.0, 0.0, 2.18)
    )
    lift_ring = bpy.context.active_object
    lift_ring.name = "WinchLiftRing"
    lift_ring.rotation_euler = (math.radians(90), 0.0, 0.0)
    lift_ring.scale = (1.0, 1.0, 0.85)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    ensure_cube_uvs(lift_ring, cube_size=0.8)
    set_smooth(lift_ring, True)
    lift_ring.data.materials.append(mat_cage)

    return finalize_and_export("prop_salvage_beacon", (2.6, 2.5, 2.6), max_tris=18000, cube_uv_size=1.2)


def main():
    results = []
    results.append(build_prop_basalt_arch())
    results.append(build_prop_coral_outcrop())
    results.append(build_prop_sunken_wreck())
    results.append(build_prop_hydrothermal_vent())
    results.append(build_prop_salvage_beacon())

    summary_path = TEMP_TEX_DIR / "world_props_summary.json"
    summary_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"[DONE] Forged all 5 sculpted world props -> {summary_path}")


if __name__ == "__main__":
    main()
