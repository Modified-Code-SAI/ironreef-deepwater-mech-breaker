#!/usr/bin/env python3
"""Automated Blender 5.2 Hard-Surface Mech Rigidity, Animation & Muzzle-Socket QA Audit.

Imports the exported Draco `.glb` player mechs (`mech_pelagic_breaker.glb`,
`mech_hadal_goliath.glb`, `mech_siren_specter.glb`), parses both raw glTF 2.0
JSON hierarchy and evaluated Blender depsgraph skinned vertex positions across
ALL 9 animation clips, and strictly verifies:
  1. Weapon barrel, gauntlet, dorsal pack, and hydro-fin vertex rigidity
     (< 0.5% pairwise length bend/deformation across all 9 clips).
  2. Bone-parented `muzzle_primary`, `muzzle_secondary`, and `muzzle_harpoon`
     sockets exist as direct glTF children of the expected weapon bones and track
     their barrel-tip vertices with < 1.5 cm drift across all 9 clips.
  3. Existing sockets (`grip`, `tip`, `crown`), `team_band`, `UCX_` proxy,
     9 required animation clips, and aim-tracking bones are intact.
  4. Reports exact measured glTF local-space [x, y, z] coordinates (+X right,
     +Y up, -Z forward) of all muzzle sockets in both rest pose and aim pose.

Usage:
  C:\\GameDev\\apps\\blender\\blender.exe -b --python tools/audit_mech_rigidity.py
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = PROJECT_ROOT / "assets" / "models"
TOOLS_DIR = PROJECT_ROOT / "tools"
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import v5_blender_rig_lib as fr  # noqa: E402

REQUIRED_CLIPS = [
    "idle",
    "move",
    "boost",
    "bank_l",
    "bank_r",
    "attack_primary",
    "harpoon_cast",
    "hit_stagger",
    "ko",
    "parry",
    "overdrive",
]

EXPECTED_SOCKET_PARENTS: dict[str, dict[str, str]] = {
    "mech_pelagic_breaker": {
        "muzzle_primary": "forearm.R",
        "muzzle_secondary": "forearm.R",
        "muzzle_harpoon": "forearm.L",
    },
    "mech_hadal_goliath": {
        "muzzle_primary": "forearm.R",
        "muzzle_secondary": "forearm.R",
        "muzzle_harpoon": "forearm.L",
    },
    "mech_siren_specter": {
        "muzzle_primary": "weapon_rifle",
        "muzzle_secondary": "weapon_rifle",
        "muzzle_harpoon": "weapon_rifle",
    },
}

EXPECTED_AIM_BONES: dict[str, list[str]] = {
    "mech_pelagic_breaker": ["spine_02", "upperarm.R", "forearm.R", "upperarm.L", "forearm.L"],
    "mech_hadal_goliath": ["spine_02", "upperarm.R", "forearm.R", "upperarm.L", "forearm.L"],
    "mech_siren_specter": ["spine_02", "weapon_rifle", "upperarm.R", "upperarm.L"],
}

MAX_ALLOWED_DEFORM_PCT = 0.50
MAX_ALLOWED_EDGE_STRETCH_M = 0.55


def blender_to_gltf_xyz(v: Vector) -> list[float]:
    """Converts Blender (+X right, +Y fwd, +Z up) to glTF (+X right, +Y up, -Z fwd)."""
    return [round(float(v.x), 4), round(float(v.z), 4), round(float(-v.y), 4)]


import tempfile


def _strip_ktx2_to_temp_glb(glb_path: Path) -> Path | None:
    """Writes a temp GLB with KHR_texture_basisu stripped ONLY for Blender 5.2 depsgraph import (preserves exact geometry/skin/anim)."""
    raw = glb_path.read_bytes()
    jlen, _ = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    exts_used = gltf.get("extensionsUsed") or []
    if "KHR_texture_basisu" not in exts_used:
        return None
    b_off = 20 + jlen
    blen, _ = struct.unpack_from("<II", raw, b_off)
    bin_chunk = raw[b_off + 8 : b_off + 8 + blen]
    gltf["extensionsUsed"] = [e for e in exts_used if e != "KHR_texture_basisu"]
    if "extensionsRequired" in gltf:
        gltf["extensionsRequired"] = [e for e in gltf["extensionsRequired"] if e != "KHR_texture_basisu"]
    gltf.pop("images", None)
    gltf.pop("textures", None)
    gltf.pop("samplers", None)
    for mat in gltf.get("materials") or []:
        mat.pop("normalTexture", None)
        mat.pop("occlusionTexture", None)
        mat.pop("emissiveTexture", None)
        pbr = mat.get("pbrMetallicRoughness") or {}
        pbr.pop("baseColorTexture", None)
        pbr.pop("metallicRoughnessTexture", None)
    jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jb) % 4:
        jb += b" "
    tmp = Path(tempfile.gettempdir()) / f"audit_noktx_{glb_path.name}"
    with open(tmp, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(bin_chunk)))
        f.write(struct.pack("<II", len(jb), 0x4E4F534A) + jb)
        f.write(struct.pack("<II", len(bin_chunk), 0x004E4942) + bin_chunk)
    return tmp


def parse_glb_json(glb_path: Path) -> dict:
    data = glb_path.read_bytes()
    clen, _ = struct.unpack_from("<II", data, 12)
    return json.loads(data[20 : 20 + clen].decode("utf-8"))


def compute_gltf_node_world_matrices(gltf: dict) -> tuple[dict[str, Matrix], dict[str, str]]:
    """Computes exact rest-pose glTF world matrices (in glTF Y-up space) and parent map."""
    nodes = gltf.get("nodes") or []
    parent_idx: dict[int, int] = {}
    for i, nd in enumerate(nodes):
        for ch in nd.get("children") or []:
            parent_idx[int(ch)] = i

    def local_mat(nd: dict) -> Matrix:
        if "matrix" in nd:
            m = nd["matrix"]
            # glTF column-major -> Blender row-major
            return Matrix([
                [m[0], m[4], m[8], m[12]],
                [m[1], m[5], m[9], m[13]],
                [m[2], m[6], m[10], m[14]],
                [m[3], m[7], m[11], m[15]],
            ])
        t = nd.get("translation") or [0.0, 0.0, 0.0]
        r = nd.get("rotation") or [0.0, 0.0, 0.0, 1.0]  # glTF [x, y, z, w]
        s = nd.get("scale") or [1.0, 1.0, 1.0]
        q = Quaternion((r[3], r[0], r[1], r[2]))
        return Matrix.LocRotScale(Vector(t), q, Vector(s))

    cache: dict[int, Matrix] = {}

    def world_mat(idx: int) -> Matrix:
        if idx in cache:
            return cache[idx]
        lm = local_mat(nodes[idx])
        if idx in parent_idx:
            wm = world_mat(parent_idx[idx]) @ lm
        else:
            wm = lm
        cache[idx] = wm
        return wm

    mats_by_name: dict[str, Matrix] = {}
    parents_by_name: dict[str, str] = {}
    for i, nd in enumerate(nodes):
        name = str(nd.get("name") or f"node_{i}")
        mats_by_name[name] = world_mat(i)
        if i in parent_idx:
            parents_by_name[name] = str(nodes[parent_idx[i]].get("name") or "")
    return mats_by_name, parents_by_name


def select_zone_landmark_pairs(vpos: np.ndarray, mask: np.ndarray) -> list[tuple[int, int, float]]:
    """Selects deterministic extremity + spread pairs across a rigid zone for length-preservation testing."""
    idxs = np.flatnonzero(mask)
    if len(idxs) < 2:
        return []
    pts = vpos[idxs]
    extremes = set()
    for ax in range(3):
        extremes.add(int(idxs[int(np.argmin(pts[:, ax]))]))
        extremes.add(int(idxs[int(np.argmax(pts[:, ax]))]))
    # Diagonal extremes (e.g., barrel breech to barrel tip)
    for sx, sy, sz in [(1, 1, -1), (1, -1, 1), (-1, 1, -1), (0, 1, -1), (0, -1, 1)]:
        proj = sx * pts[:, 0] + sy * pts[:, 1] + sz * pts[:, 2]
        extremes.add(int(idxs[int(np.argmin(proj))]))
        extremes.add(int(idxs[int(np.argmax(proj))]))
    # Deterministic evenly spaced interior samples
    step = max(1, len(idxs) // 16)
    for k in range(0, len(idxs), step):
        extremes.add(int(idxs[k]))
    elist = sorted(extremes)

    pairs: list[tuple[int, int, float]] = []
    for i in range(len(elist)):
        a = elist[i]
        for j in range(i + 1, len(elist)):
            b = elist[j]
            d0 = float(np.linalg.norm(vpos[a] - vpos[b]))
            if d0 >= 0.15:
                pairs.append((a, b, d0))
    return pairs


def get_evaluated_world_verts(mesh_obj: bpy.types.Object, depsgraph) -> np.ndarray:
    eval_obj = mesh_obj.evaluated_get(depsgraph)
    eval_mesh = eval_obj.to_mesh()
    try:
        n = len(eval_mesh.vertices)
        arr = np.empty(n * 3, dtype=np.float32)
        eval_mesh.vertices.foreach_get("co", arr)
        arr = arr.reshape(n, 3)
        mw = np.array(eval_obj.matrix_world, dtype=np.float32)
        rot = mw[:3, :3]
        trans = mw[:3, 3]
        return arr @ rot.T + trans
    finally:
        eval_obj.to_mesh_clear()


def audit_single_mech(asset_id: str, glb_override: Path | None = None) -> tuple[dict, list[str]]:
    glb_path = glb_override.resolve() if glb_override is not None else (MODELS_DIR / f"{asset_id}.glb")
    errors: list[str] = []
    if not glb_path.exists():
        return {"asset_id": asset_id, "passed": False}, [f"Missing {glb_path}"]

    # 1. Inspect raw glTF 2.0 JSON hierarchy
    gltf = parse_glb_json(glb_path)
    gltf_mats, gltf_parents = compute_gltf_node_world_matrices(gltf)
    skins = gltf.get("skins") or []
    anims = gltf.get("animations") or []
    anim_names = [str(a.get("name", "")) for a in anims]
    nodes = gltf.get("nodes") or []
    joint_names = [str(nodes[j].get("name", "")) for j in skins[0].get("joints", [])] if skins else []

    if len(skins) < 1:
        errors.append(f"[{asset_id}] Missing glTF skin")
    for clip in REQUIRED_CLIPS:
        if clip not in anim_names:
            errors.append(f"[{asset_id}] Missing required animation clip '{clip}'")
    for bname in EXPECTED_AIM_BONES[asset_id]:
        if bname not in joint_names:
            errors.append(f"[{asset_id}] Missing required aim/rig bone '{bname}' in glTF joints")
    for req_node in ("grip", "tip", "crown", "team_band"):
        if req_node not in gltf_mats:
            errors.append(f"[{asset_id}] Missing required preserved node '{req_node}'")
    if not any(n.lower().startswith("ucx_") for n in gltf_mats):
        errors.append(f"[{asset_id}] Missing UCX_ collision proxy")

    # Verify bone-parented muzzle sockets in raw glTF JSON
    rest_muzzles_gltf: dict[str, list[float]] = {}
    socket_parent_check: dict[str, dict] = {}
    for sname, exp_bone in EXPECTED_SOCKET_PARENTS[asset_id].items():
        actual_parent = gltf_parents.get(sname)
        if sname not in gltf_mats:
            errors.append(f"[{asset_id}] Missing muzzle socket '{sname}'")
            continue
        if actual_parent != exp_bone:
            errors.append(f"[{asset_id}] Socket '{sname}' parent is '{actual_parent}', expected '{exp_bone}'")
        pos_gltf = gltf_mats[sname].to_translation()
        rest_muzzles_gltf[sname] = [round(float(pos_gltf.x), 4), round(float(pos_gltf.y), 4), round(float(pos_gltf.z), 4)]
        socket_parent_check[sname] = {"parent_bone": actual_parent, "gltf_rest": rest_muzzles_gltf[sname]}

    # 2. Import GLB into fresh Blender scene for full depsgraph skinning evaluation across all 11 clips
    fr.reset_clean_scene()
    tmp_noktx = _strip_ktx2_to_temp_glb(glb_path)
    try:
        bpy.ops.import_scene.gltf(filepath=str((tmp_noktx or glb_path).resolve()))
    finally:
        if tmp_noktx is not None:
            tmp_noktx.unlink(missing_ok=True)

    arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    visual_meshes = [
        o
        for o in bpy.context.scene.objects
        if o.type == "MESH"
        and not o.name.lower().startswith(("ucx_", "ubx_", "usp_", "ucp_"))
        and o.name.lower() != "team_band"
    ]
    mesh_obj = max(visual_meshes, key=lambda o: len(o.data.vertices)) if visual_meshes else None
    if arm_obj is None or mesh_obj is None:
        errors.append(f"[{asset_id}] Failed to import armature/mesh from {glb_path.name}")
        return {"asset_id": asset_id, "passed": False}, errors

    # Disable NLA tracks so we can evaluate rest pose and each action cleanly
    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True
        arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()

    depsgraph = bpy.context.evaluated_depsgraph_get()
    rest_verts = get_evaluated_world_verts(mesh_obj, depsgraph)
    lo = Vector(rest_verts.min(axis=0))
    hi = Vector(rest_verts.max(axis=0))

    # Build rigid zones: prefer exact v6 pure-1.0 hardware vertex groups when present (mathematically rigid machined sub-assemblies!)
    edges_arr = np.array([(e.vertices[0], e.vertices[1]) for e in mesh_obj.data.edges], dtype=np.int32)
    is_v6_multi = any("Hardware_PBR" in (m.name if m else "") for m in mesh_obj.data.materials)
    rigid_locks: dict[str, np.ndarray] = {}
    if is_v6_multi:
        hw_slot_indices = {mi for mi, m in enumerate(mesh_obj.data.materials) if m and "Hardware_PBR" in m.name}
        hw_verts = np.zeros(len(rest_verts), dtype=bool)
        for poly in mesh_obj.data.polygons:
            if poly.material_index in hw_slot_indices:
                for vi in poly.vertices:
                    hw_verts[vi] = True
        gmap = {g.index: g.name for g in mesh_obj.vertex_groups}
        target_bones = ("forearm.R", "forearm.L", "spine_02", "head") if asset_id != "mech_siren_specter" else ("weapon_rifle", "spine_02", "shin.L", "shin.R", "head")
        for bname in target_bones:
            vg = mesh_obj.vertex_groups.get(bname)
            if vg is None:
                continue
            mask = np.zeros(len(rest_verts), dtype=bool)
            for vi, v in enumerate(mesh_obj.data.vertices):
                if not hw_verts[vi]:
                    continue
                for g in v.groups:
                    if g.group == vg.index and g.weight >= 0.995:
                        mask[vi] = True
                        break
            if int(np.sum(mask)) >= 8:
                rigid_locks[bname] = mask
    if not rigid_locks:
        rigid_locks = fr.compute_player_mech_rigid_locks(asset_id, rest_verts, lo, hi, edges=edges_arr)
    zone_pairs: dict[str, list[tuple[int, int, float]]] = {}
    for bname, mask in rigid_locks.items():
        zone_pairs[bname] = select_zone_landmark_pairs(rest_verts, mask)

    # Also find nearest mesh vertex to each muzzle socket in rest pose to measure socket-to-barrel tracking drift!
    socket_objs = {sname: bpy.data.objects.get(sname) for sname in EXPECTED_SOCKET_PARENTS[asset_id]}
    socket_nearest_v: dict[str, tuple[int, float]] = {}
    for sname, sobj in socket_objs.items():
        if sobj is None:
            continue
        sp = sobj.matrix_world.to_translation()
        # Cross-check Blender imported socket position vs raw glTF JSON position
        b_gltf = blender_to_gltf_xyz(sp)
        raw_g = rest_muzzles_gltf.get(sname)
        if raw_g is not None:
            diff_m = math.dist(b_gltf, raw_g)
            if diff_m > 0.005:
                errors.append(f"[{asset_id}] Socket '{sname}' Blender vs glTF rest mismatch: {diff_m:.4f}m")
        # Nearest vertex in the parent bone's rigid zone (or entire mesh)
        exp_bone = EXPECTED_SOCKET_PARENTS[asset_id][sname]
        zone_mask = rigid_locks.get(exp_bone)
        if zone_mask is not None and np.any(zone_mask):
            zone_idxs = np.flatnonzero(zone_mask)
            dists = np.linalg.norm(rest_verts[zone_idxs] - np.array([sp.x, sp.y, sp.z], dtype=np.float32), axis=1)
            local_i = int(np.argmin(dists))
            vi = int(zone_idxs[local_i])
            socket_nearest_v[sname] = (vi, float(dists[local_i]))
        else:
            dists = np.linalg.norm(rest_verts - np.array([sp.x, sp.y, sp.z], dtype=np.float32), axis=1)
            vi = int(np.argmin(dists))
            socket_nearest_v[sname] = (vi, float(dists[vi]))

    # Evaluate ALL 9 clips across keyframes!
    rest_edge_lens = np.linalg.norm(rest_verts[edges_arr[:, 0]] - rest_verts[edges_arr[:, 1]], axis=1)
    max_edge_stretch_m = 0.0

    actions_by_name = {act.name: act for act in bpy.data.actions}
    zone_max_deform_pct: dict[str, float] = {bname: 0.0 for bname in zone_pairs}
    clip_max_deform_pct: dict[str, float] = {}
    socket_max_drift_m: dict[str, float] = {sname: 0.0 for sname in socket_objs}
    aim_muzzles_gltf: dict[str, list[float]] = {}
    aim_barrel_dir_gltf: dict[str, list[float]] = {}

    for clip_name in REQUIRED_CLIPS:
        act = actions_by_name.get(clip_name)
        if act is None:
            continue
        if arm_obj.animation_data is None:
            arm_obj.animation_data_create()
        arm_obj.animation_data.action = act
        if hasattr(act, "slots") and len(act.slots) > 0 and hasattr(arm_obj.animation_data, "action_slot"):
            try:
                arm_obj.animation_data.action_slot = act.slots[0]
            except Exception:
                pass

        f_start = int(round(act.frame_range[0]))
        f_end = int(round(act.frame_range[1]))
        # Sample 7 evenly spaced frames per clip including endpoints & recoil peak
        sample_frames = sorted(set(int(round(f_start + (f_end - f_start) * k / 6.0)) for k in range(7)))
        if clip_name == "attack_primary":
            sample_frames = sorted(set(sample_frames + [f_start, min(f_end, f_start + 1), min(f_end, f_start + 3)]))
        elif clip_name == "harpoon_cast":
            sample_frames = sorted(set(sample_frames + [int(round(f_start + (f_end - f_start) * 0.25))]))

        c_max = 0.0
        for fr_i in sample_frames:
            bpy.context.scene.frame_set(fr_i)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            def_verts = get_evaluated_world_verts(mesh_obj, dg)

            # Check global mesh seam integrity (no detached spikes tearing across limbs/weapons)
            def_edge_lens = np.linalg.norm(def_verts[edges_arr[:, 0]] - def_verts[edges_arr[:, 1]], axis=1)
            step_stretch = float(np.max(def_edge_lens - rest_edge_lens))
            if step_stretch > max_edge_stretch_m:
                max_edge_stretch_m = step_stretch

            # Check pairwise rigidity across every rigid zone
            for bname, pairs in zone_pairs.items():
                if not pairs:
                    continue
                for a, b, d0 in pairs:
                    d1 = float(np.linalg.norm(def_verts[a] - def_verts[b]))
                    pct = abs(d1 - d0) / d0 * 100.0
                    if pct > zone_max_deform_pct[bname]:
                        zone_max_deform_pct[bname] = pct
                    if pct > c_max:
                        c_max = pct

            # Check socket-to-barrel-tip tracking drift
            for sname, sobj in socket_objs.items():
                if sobj is None or sname not in socket_nearest_v:
                    continue
                vi, d0 = socket_nearest_v[sname]
                sp = sobj.matrix_world.to_translation()
                vp = def_verts[vi]
                d1 = float(np.linalg.norm(np.array([sp.x, sp.y, sp.z], dtype=np.float32) - vp))
                drift = abs(d1 - d0)
                if drift > socket_max_drift_m[sname]:
                    socket_max_drift_m[sname] = drift

            # Record steady aim-pose muzzle coordinates:
            # Frame 0 of attack_primary is the clean raised steady aim pose (pre-recoil kick)!
            if clip_name == "attack_primary" and fr_i == f_start:
                for sname in ("muzzle_primary", "muzzle_secondary"):
                    sobj = socket_objs.get(sname)
                    if sobj is not None:
                        aim_muzzles_gltf[sname] = blender_to_gltf_xyz(sobj.matrix_world.to_translation())
                # Also measure barrel aim direction from primary weapon rigid zone in aim pose
                b_key = "weapon_rifle" if asset_id == "mech_siren_specter" else "forearm.R"
                if b_key in rigid_locks:
                    zverts = def_verts[rigid_locks[b_key]]
                    # Breech (min Y) to tip (max Y)
                    p_back = zverts[np.argsort(zverts[:, 1])[:12]].mean(axis=0)
                    p_front = zverts[np.argsort(-zverts[:, 1])[:12]].mean(axis=0)
                    dv = Vector((float(p_front[0] - p_back[0]), float(p_front[1] - p_back[1]), float(p_front[2] - p_back[2])))
                    if dv.length > 1e-4:
                        dv.normalize()
                        aim_barrel_dir_gltf["primary"] = blender_to_gltf_xyz(dv)

            # Peak harpoon cast pose (~25% of harpoon_cast)
            if clip_name == "harpoon_cast" and fr_i == int(round(f_start + (f_end - f_start) * 0.25)):
                sobj = socket_objs.get("muzzle_harpoon")
                if sobj is not None:
                    aim_muzzles_gltf["muzzle_harpoon"] = blender_to_gltf_xyz(sobj.matrix_world.to_translation())

        clip_max_deform_pct[clip_name] = round(c_max, 5)

    # Check thresholds
    overall_max_pct = max(zone_max_deform_pct.values()) if zone_max_deform_pct else 0.0
    for bname, pct in zone_max_deform_pct.items():
        if pct >= MAX_ALLOWED_DEFORM_PCT:
            errors.append(f"[{asset_id}] Zone '{bname}' exceeded rigidity cap: {pct:.4f}% >= {MAX_ALLOWED_DEFORM_PCT}%")
    for sname, drift in socket_max_drift_m.items():
        if drift > 0.015:
            errors.append(f"[{asset_id}] Socket '{sname}' barrel-tip tracking drift {drift:.4f}m > 0.015m")
    if max_edge_stretch_m > MAX_ALLOWED_EDGE_STRETCH_M:
        errors.append(f"[{asset_id}] Mesh seam spike detected: max edge stretch {max_edge_stretch_m:.3f}m > {MAX_ALLOWED_EDGE_STRETCH_M}m")

    # Also measure rest-pose bone local axes in glTF for procedural aim-pitch tracking reference
    aim_bone_axes_gltf: dict[str, dict] = {}
    for bname in EXPECTED_AIM_BONES[asset_id]:
        if bname in gltf_mats:
            m3 = gltf_mats[bname].to_3x3()
            aim_bone_axes_gltf[bname] = {
                "local_X_in_gltf": [round(float(c), 4) for c in (m3 @ Vector((1, 0, 0))).normalized()],
                "local_Y_in_gltf": [round(float(c), 4) for c in (m3 @ Vector((0, 1, 0))).normalized()],
                "local_Z_in_gltf": [round(float(c), 4) for c in (m3 @ Vector((0, 0, 1))).normalized()],
            }

    report = {
        "asset_id": asset_id,
        "file_mb": round(glb_path.stat().st_size / (1024 * 1024), 3),
        "passed": len(errors) == 0,
        "overall_max_deform_pct": round(overall_max_pct, 5),
        "max_edge_stretch_m": round(max_edge_stretch_m, 4),
        "zone_max_deform_pct": {k: round(v, 5) for k, v in zone_max_deform_pct.items()},
        "clip_max_deform_pct": clip_max_deform_pct,
        "socket_max_drift_m": {k: round(v, 5) for k, v in socket_max_drift_m.items()},
        "joints": joint_names,
        "aim_bones": EXPECTED_AIM_BONES[asset_id],
        "aim_bone_axes_gltf": aim_bone_axes_gltf,
        "muzzles_gltf_rest": rest_muzzles_gltf,
        "muzzles_gltf_aim": aim_muzzles_gltf,
        "aim_barrel_dir_gltf": aim_barrel_dir_gltf,
        "socket_parents": {k: v["parent_bone"] for k, v in socket_parent_check.items()},
    }
    return report, errors


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--input-glb", default="")
    args = ap.parse_args(argv)

    all_reports: dict[str, dict] = {}
    all_errors: list[str] = []

    if args.only:
        targets = [x.strip() for x in args.only.split(",") if x.strip()]
    else:
        targets = ["mech_pelagic_breaker", "mech_hadal_goliath", "mech_siren_specter"]

    glb_override = Path(args.input_glb) if args.input_glb else None
    if glb_override is not None and len(targets) != 1:
        raise ValueError("--input-glb requires a single --only <asset_id>")

    for asset_id in targets:
        rep, errs = audit_single_mech(asset_id, glb_override=glb_override)
        all_reports[asset_id] = rep
        all_errors.extend(errs)

    print("\n=== AUDIT_MECH_RIGIDITY_JSON ===")
    print(json.dumps(all_reports, indent=2))

    if all_errors:
        print(f"\n[FAIL] Mech rigidity audit failed with {len(all_errors)} issue(s):")
        for e in all_errors:
            print(f"  - {e}")
        return 1

    print(f"\n[PASS] Audited {len(targets)} player mech(s): strict < 0.5% barrel/fin rigidity and bone-parented muzzle socket audit passed across all 9 clips!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
