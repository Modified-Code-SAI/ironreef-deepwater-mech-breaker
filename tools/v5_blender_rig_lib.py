#!/usr/bin/env python3
"""Ironreef v5.0 — Clean MIT Blender 5.2.4 LTS Rigging, Rigid-Lock, Slotted NLA & Clay QA Toolkit.

Preserves incoming MIT TRELLIS + Blender BVHTree dot(N,V)^6 2K PBR (Albedo/Normal/ORM/Emissive)
materials verbatim — NEVER overwrites metallic/roughness with legacy non-PBR biases.
Exports clean uncompressed glTF 2.0 `.glb` for downstream Meshopt `gltfpack` compression.
NEVER writes `.blend` files inside the workspace.
"""

from __future__ import annotations

import argparse
from collections import deque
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

FPS = 24
START_FRAME = 0

PLAYER_MECH_IDS = frozenset({
    "mech_pelagic_breaker",
    "mech_hadal_goliath",
    "mech_siren_specter",
})

# Exact specs matching assets/manifest.json + Wave 3 new v5.0 interactables
ASSET_SPECS: dict[str, dict] = {
    # Wave 1 — 10 Rigged Actors
    "mech_pelagic_breaker": {"rig_type": "biped_mech", "scale_mode": "height", "target_size": 4.80, "target_tris": 18000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "mech_hadal_goliath": {"rig_type": "biped_mech", "scale_mode": "height", "target_size": 5.20, "target_tris": 18000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "mech_siren_specter": {"rig_type": "biped_mech", "scale_mode": "height", "target_size": 4.50, "target_tris": 18000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "enemy_manta_drone": {"rig_type": "manta", "scale_mode": "height", "target_size": 2.20, "max_width": 5.80, "target_tris": 14000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "enemy_dredge_walker": {"rig_type": "quadruped_crab", "scale_mode": "height", "target_size": 3.60, "target_tris": 15000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "enemy_siren_angler": {"rig_type": "biped_angler", "scale_mode": "height", "target_size": 3.20, "target_tris": 15000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "enemy_leech_swarmer": {"rig_type": "leech_swarmer", "scale_mode": "length_y", "target_size": 3.60, "max_width": 2.60, "target_tris": 10000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "enemy_shield_tender": {"rig_type": "shield_tender", "scale_mode": "height", "target_size": 3.40, "max_width": 4.00, "target_tris": 12000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "boss_charybdis_leviathan": {"rig_type": "serpent", "scale_mode": "length_y", "target_size": 22.0, "target_tris": 22000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    "boss_kraken_core": {"rig_type": "kraken_core", "scale_mode": "height", "target_size": 13.5, "max_width": 14.2, "target_tris": 22000, "yaw_deg": 0.0, "is_character": True, "add_team_band": True},
    # Wave 2 — 6 Hero World Props
    "prop_dive_bell": {"rig_type": None, "dims": (6.5, 6.5, 8.2), "target_tris": 16000, "yaw_deg": 0.0, "is_character": False},
    "prop_sunken_wreck": {"rig_type": None, "dims": (11.0, 24.0, 10.5), "target_tris": 20000, "yaw_deg": 0.0, "is_character": False},
    "prop_basalt_arch": {"rig_type": None, "dims": (18.0, 8.2, 13.5), "target_tris": 16000, "yaw_deg": 0.0, "is_character": False},
    "prop_hydrothermal_vent": {"rig_type": None, "dims": (8.2, 7.8, 11.0), "target_tris": 16000, "yaw_deg": 0.0, "is_character": False},
    "prop_coral_outcrop": {"rig_type": None, "dims": (8.6, 7.6, 5.2), "target_tris": 14000, "yaw_deg": 0.0, "is_character": False},
    "prop_salvage_beacon": {"rig_type": None, "dims": (2.6, 2.6, 2.5), "target_tris": 10000, "yaw_deg": 0.0, "is_character": False},
    # Wave 3 — 9 Tactical/Scatter Props + 2 New v5.0 Interactables
    "prop_harpoon_torpedo": {"rig_type": None, "dims": (0.60, 2.40, 0.74), "target_tris": 8000, "yaw_deg": 0.0, "is_character": False},
    "prop_lift_bag_rig": {"rig_type": None, "dims": (2.2, 2.2, 3.6), "target_tris": 9000, "yaw_deg": 0.0, "is_character": False},
    "prop_magnetic_sea_mine": {"rig_type": None, "dims": (2.4, 2.4, 2.6), "target_tris": 9000, "yaw_deg": 0.0, "is_character": False},
    "prop_salvage_canister": {"rig_type": None, "dims": (1.25, 1.25, 1.85), "target_tris": 7000, "yaw_deg": 0.0, "is_character": False},
    "prop_acoustic_decoy": {"rig_type": None, "dims": (1.35, 1.35, 2.35), "target_tris": 7000, "yaw_deg": 0.0, "is_character": False},
    "prop_scatter_reef_boulder": {"rig_type": None, "dims": (3.2, 2.8, 2.1), "target_tris": 6000, "yaw_deg": 0.0, "is_character": False},
    "prop_scatter_coral_cluster": {"rig_type": None, "dims": (2.6, 2.4, 1.9), "target_tris": 6000, "yaw_deg": 0.0, "is_character": False},
    "prop_scatter_basalt_slab": {"rig_type": None, "dims": (3.8, 3.0, 2.4), "target_tris": 6000, "yaw_deg": 0.0, "is_character": False},
    "prop_scatter_sponge_rubble": {"rig_type": None, "dims": (2.2, 2.1, 1.8), "target_tris": 6000, "yaw_deg": 0.0, "is_character": False},
    "prop_destructible_coral_pillar": {"rig_type": None, "dims": (3.2, 3.2, 9.5), "target_tris": 10000, "yaw_deg": 0.0, "is_character": False},
    "prop_unstable_reactor_core": {"rig_type": None, "dims": (2.2, 2.2, 2.6), "target_tris": 10000, "yaw_deg": 0.0, "is_character": False},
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
    ("parry", 18, False),
    ("overdrive", 24, False),
]


def hex_to_linear_rgba(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    vals = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in vals]
    return (lin[0], lin[1], lin[2], 1.0)


def reset_clean_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0


def get_mesh_bounds(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    n = len(obj.data.vertices)
    if n == 0:
        return Vector((0, 0, 0)), Vector((0, 0, 0))
    arr = np.empty(n * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", arr)
    arr = arr.reshape(n, 3)
    lo = arr.min(axis=0)
    hi = arr.max(axis=0)
    return Vector((float(lo[0]), float(lo[1]), float(lo[2]))), Vector((float(hi[0]), float(hi[1]), float(hi[2])))


def build_convex_ucx_proxy(source_obj: bpy.types.Object, target_tris: int = 64) -> bpy.types.Object:
    bm = bmesh.new()
    bm.from_mesh(source_obj.data)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    hull_mesh = bpy.data.meshes.new(f"UCX_{source_obj.name}_00")
    bm.to_mesh(hull_mesh)
    bm.free()
    proxy = bpy.data.objects.new(f"UCX_{source_obj.name}_00", hull_mesh)
    proxy.matrix_world = source_obj.matrix_world.copy()
    proxy["is_collision_proxy"] = True
    proxy.hide_render = True
    proxy.hide_viewport = True
    bpy.context.collection.objects.link(proxy)
    if len(proxy.data.polygons) > target_tris:
        mod = proxy.modifiers.new("HullDec", "DECIMATE")
        mod.ratio = max(0.1, float(target_tris) / float(len(proxy.data.polygons)))
        bpy.ops.object.select_all(action="DESELECT")
        proxy.select_set(True)
        bpy.context.view_layer.objects.active = proxy
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return proxy


def import_and_normalize(raw_glb: Path, asset_id: str, spec: dict, yaw_deg: float) -> bpy.types.Object:
    bpy.ops.import_scene.gltf(filepath=str(raw_glb.resolve()))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.name.lower().startswith("ucx_")]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {raw_glb}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = asset_id
    obj.data.name = asset_id

    # Apply existing transforms only — DO NOT run normals_make_consistent post-EDGE_SPLIT:
    # v5_clean_project_bake.py enforces positive signed-volume outward normals BEFORE EDGE_SPLIT,
    # and recalculating normals on disconnected split-edge patches flips flat plates inside-out.
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Apply yaw alignment to face Blender +Y (glTF -Z)
    if abs(yaw_deg) > 1e-4:
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    # Bottom-center ground pivot & exact manifest scale
    lo, hi = get_mesh_bounds(obj)
    cx = (lo.x + hi.x) * 0.5
    cy = (lo.y + hi.y) * 0.5
    obj.location = Vector((-cx, -cy, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    lo, hi = get_mesh_bounds(obj)
    sx, sy, sz = max(hi.x - lo.x, 1e-4), max(hi.y - lo.y, 1e-4), max(hi.z - lo.z, 1e-4)

    if "dims" in spec:
        tx, ty, tz = spec["dims"]
        # Fit uniformly inside target dimensions preserving sculptural proportions unless aspect differs sharply
        obj.scale = Vector((tx / sx, ty / sy, tz / sz))
    elif spec.get("scale_mode") == "length_y":
        sc = float(spec["target_size"]) / sy
        max_w = spec.get("max_width")
        if max_w and sx * sc > max_w:
            sc = float(max_w) / sx
        obj.scale = Vector((sc, sc, sc))
    else:
        sc = float(spec.get("target_size", 4.8)) / sz
        max_w = spec.get("max_width")
        if max_w and sx * sc > max_w:
            sc = float(max_w) / sx
        obj.scale = Vector((sc, sc, sc))

    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # Re-zero Z strictly to 0.0 after scaling
    lo, hi = get_mesh_bounds(obj)
    cx = (lo.x + hi.x) * 0.5
    cy = (lo.y + hi.y) * 0.5
    obj.location = Vector((-cx, -cy, -lo.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Guard decimation so pre-cleaned v5_clean_project_bake EDGE_SPLIT meshes are NEVER double-decimated
    target_tris = int(spec.get("target_tris", 16000))
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > int(target_tris * 2.50):
        mod = obj.modifiers.new("V5Decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.08, float(target_tris) / float(cur_tris))
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Preserve imported EDGE_SPLIT smooth/sharp split normals verbatim (never re-merge sharp bevels!)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Ensure any packed/loaded materials keep Cycles denoising off & single-sided backface culling
    bpy.context.scene.cycles.use_denoising = False
    for mat in bpy.data.materials:
        mat.use_backface_culling = True
    return obj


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


def _topological_bfs_mask(vpos: np.ndarray, edges: np.ndarray | None, seed_idx: int, allow_mask: np.ndarray) -> np.ndarray:
    n = len(vpos)
    out = np.zeros(n, dtype=bool)
    if edges is None or len(edges) == 0 or seed_idx < 0 or seed_idx >= n:
        return out
    qpos = np.round(vpos * 2000.0).astype(np.int64)
    key_to_cid: dict[tuple[int, int, int], int] = {}
    vid_to_cid = np.empty(n, dtype=np.int32)
    cid_to_vids: list[list[int]] = []
    for vi in range(n):
        k = (int(qpos[vi, 0]), int(qpos[vi, 1]), int(qpos[vi, 2]))
        cid = key_to_cid.get(k)
        if cid is None:
            cid = len(cid_to_vids)
            key_to_cid[k] = cid
            cid_to_vids.append([vi])
        else:
            cid_to_vids[cid].append(vi)
        vid_to_cid[vi] = cid
    n_c = len(cid_to_vids)
    c_allow = np.array([bool(np.any(allow_mask[vids])) for vids in cid_to_vids], dtype=bool)
    adj: list[list[int]] = [[] for _ in range(n_c)]
    for a, b in edges:
        ca, cb = int(vid_to_cid[int(a)]), int(vid_to_cid[int(b)])
        if ca != cb:
            adj[ca].append(cb)
            adj[cb].append(ca)
    c_seed = int(vid_to_cid[seed_idx])
    vis = {c_seed}
    dq = deque([c_seed])
    while dq:
        u = dq.popleft()
        for nb in adj[u]:
            if nb not in vis and c_allow[nb]:
                vis.add(nb)
                dq.append(nb)
    for cid in vis:
        for vi in cid_to_vids[cid]:
            out[vi] = True
    return out


def compute_player_mech_rigid_locks(asset_id: str, vpos: np.ndarray, lo: Vector, hi: Vector, edges: np.ndarray | None = None) -> dict[str, np.ndarray]:
    w = max(float(hi.x - lo.x), 0.2)
    d = max(float(hi.y - lo.y), 0.2)
    h = max(float(hi.z - lo.z), 0.2)
    vx, vy, vz = vpos[:, 0], vpos[:, 1], vpos[:, 2]
    locks: dict[str, np.ndarray] = {}
    if asset_id == "mech_pelagic_breaker":
        dorsal = ((np.abs(vx) <= 0.24 * w) & (vy < -0.14 * d) & (vz >= 0.54 * h)) | (
            (np.abs(vx) > 0.12 * w) & (np.abs(vx) <= 0.25 * w) & (vy < -0.07 * d) & (vz >= 0.78 * h)
        )
        cand_r = np.where((vz > 0.34 * h) & (vz < 0.58 * h), vx, -1e9)
        seed_r = int(np.argmax(cand_r))
        right_gun = _topological_bfs_mask(vpos, edges, seed_r, (vx > 0.22 * w) & (vz <= 0.58 * h))
        if not np.any(right_gun):
            right_gun = (vx > 0.27 * w) & (vz >= 0.35 * h) & (vz <= 0.58 * h)
        right_gun |= (vx > 0.36 * w) & (vz >= 0.35 * h) & (vz <= 0.61 * h)

        cand_l = np.where((vz > 0.34 * h) & (vz < 0.58 * h), vx, 1e9)
        seed_l = int(np.argmin(cand_l))
        left_harp = _topological_bfs_mask(vpos, edges, seed_l, (vx < -0.22 * w) & (vz <= 0.58 * h))
        if not np.any(left_harp):
            left_harp = (vx < -0.27 * w) & (vz >= 0.34 * h) & (vz <= 0.58 * h)
        left_harp |= (vx < -0.36 * w) & (vz >= 0.34 * h) & (vz <= 0.61 * h)
        locks["spine_02"] = dorsal
        locks["forearm.R"] = right_gun
        locks["forearm.L"] = left_harp
    elif asset_id == "mech_hadal_goliath":
        dorsal = (np.abs(vx) <= 0.22 * w) & (vy < -0.12 * d) & (vz >= 0.50 * h)
        cand_r = np.where((vx > 0.24 * w) & (vz < 0.45 * h), vy, -1e9)
        seed_r = int(np.argmax(cand_r))
        right_cannon = _topological_bfs_mask(vpos, edges, seed_r, (vx > 0.20 * w) & (vz >= 0.14 * h) & (vz <= 0.57 * h))
        if not np.any(right_cannon):
            right_cannon = (vx > 0.28 * w) & (vy > 0.20 * d) & (vz >= 0.14 * h) & (vz <= 0.57 * h)
        right_cannon |= (vx > 0.37 * w) & (vz >= 0.48 * h) & (vz <= 0.61 * h)

        cand_l = np.where((vz > 0.30 * h) & (vz < 0.56 * h), vx, 1e9)
        seed_l = int(np.argmin(cand_l))
        left_g = _topological_bfs_mask(vpos, edges, seed_l, (vx < -0.24 * w) & (vz >= 0.30 * h) & (vz <= 0.57 * h))
        if not np.any(left_g):
            left_g = (vx < -0.32 * w) & (vz >= 0.30 * h) & (vz <= 0.57 * h)
        left_g |= (vx < -0.37 * w) & (vz >= 0.30 * h) & (vz <= 0.61 * h)
        dorsal = dorsal & (~right_cannon) & (~left_g)
        locks["spine_02"] = dorsal
        locks["forearm.R"] = right_cannon
        locks["forearm.L"] = left_g
    elif asset_id == "mech_siren_specter":
        dorsal_fins = (
            ((vy < -0.14 * d) & (vz >= 0.34 * h))
            | ((np.abs(vx) > 0.24 * w) & (vy < -0.10 * d) & (vz >= 0.36 * h) & (vz <= 0.62 * h))
            | ((np.abs(vx) > 0.28 * w) & (vz >= 0.60 * h))
        )
        locks["shin.L"] = (vx < -0.22 * w) & (vz >= 0.09 * h) & (vz <= 0.30 * h)
        locks["shin.R"] = (vx > 0.22 * w) & (vz >= 0.09 * h) & (vz <= 0.30 * h)
        locks["spine_02"] = dorsal_fins
        cand_r = np.where((vx > 0.10 * w) & (vy > 0.06 * d) & (vz >= 0.34 * h) & (vz <= 0.62 * h), vy, -1e9)
        seed_r = int(np.argmax(cand_r))
        rifle_mask = _topological_bfs_mask(vpos, edges, seed_r, (vx > 0.10 * w) & (vy > 0.06 * d) & (vz >= 0.34 * h) & (vz <= 0.62 * h))
        rifle_mask |= (vy > 0.14 * d) & (vz >= 0.34 * h) & (vz <= 0.62 * h)
        locks["weapon_rifle"] = rifle_mask
    # Enforce strictly disjoint rigid lock masks so no vertex ever flips bone ownership
    seen = np.zeros(len(vpos), dtype=bool)
    for k in list(locks.keys()):
        if k != "spine_02":
            locks[k] = locks[k] & (~seen)
            seen |= locks[k]
    if "spine_02" in locks:
        locks["spine_02"] = locks["spine_02"] & (~seen)
    return locks


def query_mech_muzzle_sockets(asset_id: str, mesh_obj: bpy.types.Object) -> dict[str, tuple[str, tuple[float, float, float]]]:
    n_verts = len(mesh_obj.data.vertices)
    vpos = np.empty(n_verts * 3, dtype=np.float32)
    mesh_obj.data.vertices.foreach_get("co", vpos)
    vpos = vpos.reshape(n_verts, 3)
    lo, hi = get_mesh_bounds(mesh_obj)
    w = max(float(hi.x - lo.x), 0.2)
    d = max(float(hi.y - lo.y), 0.2)
    h = max(float(hi.z - lo.z), 0.2)

    def _tip(mask: np.ndarray, fallback: tuple[float, float, float], top_k: int = 8) -> tuple[float, float, float]:
        sub = vpos[mask]
        if len(sub) == 0:
            return fallback
        order = np.argsort(-sub[:, 1])[: min(top_k, len(sub))]
        c = sub[order].mean(axis=0)
        return (round(float(c[0]), 4), round(float(c[1]), 4), round(float(c[2]), 4))

    if asset_id == "mech_pelagic_breaker":
        p1 = _tip((vpos[:, 0] > 0.28 * w) & (vpos[:, 2] > 0.34 * h) & (vpos[:, 2] < 0.60 * h), (round(0.42 * w, 4), round(0.42 * d, 4), round(0.48 * h, 4)))
        p2 = (round(p1[0] - 0.04, 4), round(p1[1] - 0.02, 4), round(p1[2] + 0.04, 4))
        hp = _tip((vpos[:, 0] < -0.28 * w) & (vpos[:, 2] > 0.32 * h) & (vpos[:, 2] < 0.60 * h), (round(-0.42 * w, 4), round(0.40 * d, 4), round(0.46 * h, 4)))
        return {"muzzle_primary": ("forearm.R", p1), "muzzle_secondary": ("forearm.R", p2), "muzzle_harpoon": ("forearm.L", hp)}
    if asset_id == "mech_hadal_goliath":
        p1 = _tip((vpos[:, 0] > 0.26 * w) & (vpos[:, 2] > 0.16 * h) & (vpos[:, 2] < 0.56 * h), (round(0.44 * w, 4), round(0.48 * d, 4), round(0.44 * h, 4)))
        p2 = (round(p1[0] - 0.04, 4), round(p1[1] - 0.02, 4), round(p1[2] - 0.05, 4))
        hp = _tip((vpos[:, 0] < -0.28 * w) & (vpos[:, 2] > 0.30 * h) & (vpos[:, 2] < 0.58 * h), (round(-0.44 * w, 4), round(0.42 * d, 4), round(0.46 * h, 4)))
        return {"muzzle_primary": ("forearm.R", p1), "muzzle_secondary": ("forearm.R", p2), "muzzle_harpoon": ("forearm.L", hp)}
    if asset_id == "mech_siren_specter":
        p1 = _tip((vpos[:, 1] > 0.18 * d) & (vpos[:, 2] > 0.34 * h) & (vpos[:, 2] < 0.64 * h), (round(0.19 * w, 4), round(0.48 * d, 4), round(0.48 * h, 4)))
        p2 = (round(p1[0], 4), round(p1[1] - 0.02, 4), round(p1[2] + 0.04, 4))
        hp = (round(p1[0], 4), round(p1[1] - 0.04, 4), round(p1[2] - 0.04, 4))
        return {"muzzle_primary": ("weapon_rifle", p1), "muzzle_secondary": ("weapon_rifle", p2), "muzzle_harpoon": ("weapon_rifle", hp)}
    return {}


def build_skeleton_and_skin(obj: bpy.types.Object, asset_id: str, rig_type: str) -> tuple[bpy.types.Object, dict[str, Matrix]]:
    lo, hi = get_mesh_bounds(obj)
    w, d, h = max(hi.x - lo.x, 0.2), max(hi.y - lo.y, 0.2), max(hi.z - lo.z, 0.2)
    hw, hd = w * 0.5, d * 0.5
    is_player_mech = asset_id in PLAYER_MECH_IDS

    # Named 'root' to follow AAA cross-engine skeleton standard (no extra 'Armature' bone!)
    arm_data = bpy.data.armatures.new(f"{asset_id}_Armature")
    arm_obj = bpy.data.objects.new("root", arm_data)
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

    if rig_type in ("biped_mech", "biped_angler"):
        pelvis = reg("pelvis", (0, 0, h * 0.43), (0, 0, h * 0.54), rscale=1.22, tag="core")
        s1 = reg("spine_01", (0, 0, h * 0.54), (0, 0, h * 0.67), pelvis, True, rscale=1.30, tag="core")
        s2 = reg("spine_02", (0, 0, h * 0.67), (0, 0, h * 0.79), s1, True, rscale=1.32, tag="core")
        neck = reg("neck", (0, 0, h * 0.79), (0, 0, h * 0.85), s2, True, rscale=0.82, tag="head")
        head = reg("head", (0, 0, h * 0.85), (0, 0, h * 0.97), neck, True, rscale=1.08, tag="head")
        if rig_type == "biped_angler":
            l1 = reg("lure_01", (0, hd * 0.25, h * 0.94), (0, hd * 0.72, h * 1.00), head, False, rscale=0.65, tag="head")
            reg("lure_02", (0, hd * 0.72, h * 1.00), (0, hd * 0.95, h * 0.88), l1, True, rscale=0.60, tag="head")
        if asset_id == "mech_siren_specter":
            br = reg("weapon_rifle", (hw * 0.42, hd * 0.12, h * 0.48), (hw * 0.42, hd * 0.88, h * 0.48), s2, False, rscale=1.15, tag="weapon")
            br.roll = 0.0
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            clav = reg(f"clavicle{side}", (sx * hw * 0.15, 0, h * 0.75), (sx * hw * 0.48, 0, h * 0.74), s2, False, rscale=0.88, tag=f"arm{side}")
            ua = reg(f"upperarm{side}", (sx * hw * 0.48, 0, h * 0.74), (sx * hw * 0.70, 0.02 * d, h * 0.57), clav, True, rscale=0.98, tag=f"arm{side}")
            fa = reg(f"forearm{side}", (sx * hw * 0.70, 0.02 * d, h * 0.57), (sx * hw * 0.82, 0.12 * d, h * 0.44), ua, True, rscale=1.04, tag=f"arm{side}")
            reg(f"hand{side}", (sx * hw * 0.82, 0.12 * d, h * 0.44), (sx * hw * 0.88, 0.18 * d, h * 0.36), fa, True, rscale=0.88, tag=f"arm{side}")
            th = reg(f"thigh{side}", (sx * hw * 0.24, 0, h * 0.42), (sx * hw * 0.26, 0.02 * d, h * 0.24), pelvis, False, rscale=1.06, tag=f"leg{side}")
            sh = reg(f"shin{side}", (sx * hw * 0.26, 0.02 * d, h * 0.24), (sx * hw * 0.27, -0.04 * d, h * 0.07), th, True, rscale=1.06, tag=f"leg{side}")
            reg(f"foot{side}", (sx * hw * 0.27, -0.04 * d, h * 0.07), (sx * hw * 0.28, 0.26 * d, h * 0.02), sh, True, rscale=0.96, tag=f"leg{side}")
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
        pelvis = reg("pelvis", (0, hd * 0.12, h * 0.52), (0, hd * 0.45, h * 0.54), rscale=1.5, tag="seg_mid")
        neck = reg("neck", (0, hd * 0.45, h * 0.54), (0, hd * 0.72, h * 0.56), pelvis, True, rscale=1.3, tag="seg_head")
        head = reg("head", (0, hd * 0.72, h * 0.56), (0, hd * 0.98, h * 0.54), neck, True, rscale=1.25, tag="seg_head")
        reg("jaw", (0, hd * 0.74, h * 0.48), (0, hd * 0.96, h * 0.40), head, False, rscale=0.85, tag="seg_head")
        for side, sx in ((".L", -1.0), (".R", 1.0)):
            reg(f"pectoral{side}", (sx * hw * 0.22, hd * 0.48, h * 0.44), (sx * hw * 0.78, hd * 0.30, h * 0.36), neck, False, rscale=0.9, tag=f"fin{side}")
        prev = pelvis
        for i in range(1, 7):
            y0 = hd * 0.12 + (-hd * 0.98 - hd * 0.12) * ((i - 1) / 6.0)
            y1 = hd * 0.12 + (-hd * 0.98 - hd * 0.12) * (i / 6.0)
            prev = reg(f"tail_0{i}", (0, y0, h * 0.50), (0, y1, h * 0.48), prev, i > 1, rscale=1.25, tag="tail")
    elif rig_type == "leech_swarmer":
        pelvis = reg("pelvis", (0, hd * 0.05, h * 0.50), (0, hd * 0.42, h * 0.52), rscale=1.45, tag="core")
        head = reg("head", (0, hd * 0.42, h * 0.52), (0, hd * 0.88, h * 0.50), pelvis, True, rscale=1.25, tag="head")
        reg("mandible.L", (-hw * 0.18, hd * 0.68, h * 0.48), (-hw * 0.34, hd * 0.98, h * 0.46), head, False, rscale=0.85, tag="left")
        reg("mandible.R", (hw * 0.18, hd * 0.68, h * 0.48), (hw * 0.34, hd * 0.98, h * 0.46), head, False, rscale=0.85, tag="right")
        reg("fin.L", (-hw * 0.24, hd * 0.22, h * 0.46), (-hw * 0.95, -hd * 0.05, h * 0.44), pelvis, False, rscale=1.05, tag="left")
        reg("fin.R", (hw * 0.24, hd * 0.22, h * 0.46), (hw * 0.95, -hd * 0.05, h * 0.44), pelvis, False, rscale=1.05, tag="right")
        t1 = reg("tail_01", (0, hd * 0.05, h * 0.50), (0, -hd * 0.32, h * 0.48), pelvis, False, rscale=1.20, tag="tail")
        t2 = reg("tail_02", (0, -hd * 0.32, h * 0.48), (0, -hd * 0.66, h * 0.47), t1, True, rscale=1.10, tag="tail")
        reg("tail_03", (0, -hd * 0.66, h * 0.47), (0, -hd * 0.98, h * 0.46), t2, True, rscale=1.00, tag="tail")
    elif rig_type == "shield_tender":
        pelvis = reg("pelvis", (0, 0, h * 0.56), (0, 0, h * 0.78), rscale=1.65, tag="dome")
        reg("beacon_crown", (0, 0, h * 0.78), (0, 0, h * 0.98), pelvis, True, rscale=1.10, tag="dome")
        reg("emitter_ring", (0, 0, h * 0.56), (0, 0, h * 0.38), pelvis, False, rscale=1.30, tag="core")
        for qname, sx, sy in (("fl", -1.0, 1.0), ("fr", 1.0, 1.0), ("bl", -1.0, -1.0), ("br", 1.0, -1.0)):
            u = reg(f"tendril_{qname}_01", (sx * hw * 0.42, sy * hd * 0.42, h * 0.46), (sx * hw * 0.62, sy * hd * 0.62, h * 0.24), pelvis, False, rscale=0.95, tag=f"quad_{qname}")
            reg(f"tendril_{qname}_02", (sx * hw * 0.62, sy * hd * 0.62, h * 0.24), (sx * hw * 0.52, sy * hd * 0.52, h * 0.03), u, True, rscale=0.90, tag=f"quad_{qname}")
    elif rig_type == "kraken_core":
        pelvis = reg("pelvis", (0, 0, h * 0.42), (0, 0, h * 0.68), rscale=1.80, tag="chassis")
        reg("core_eye", (0, hd * 0.22, h * 0.56), (0, hd * 0.78, h * 0.56), pelvis, False, rscale=1.15, tag="front")
        for idx, deg in enumerate((0.0, 120.0, 240.0), start=1):
            rad = math.radians(deg + 60.0)
            reg(f"pylon_0{idx}", (math.sin(rad) * hw * 0.28, math.cos(rad) * hd * 0.28, h * 0.72), (math.sin(rad) * hw * 0.56, math.cos(rad) * hd * 0.56, h * 0.98), pelvis, False, rscale=1.05, tag="pylon")
        for btag, sx, sy in (("fl", -1.0, 1.0), ("fr", 1.0, 1.0), ("bl", -1.0, -1.0), ("br", 1.0, -1.0)):
            u = reg(f"boom_{btag}_01", (sx * hw * 0.36, sy * hd * 0.34, h * 0.44), (sx * hw * 0.76, sy * hd * 0.68, h * 0.26), pelvis, False, rscale=1.15, tag=f"quad_{btag}")
            reg(f"boom_{btag}_02", (sx * hw * 0.76, sy * hd * 0.68, h * 0.26), (sx * hw * 0.96, sy * hd * 0.86, h * 0.06), u, True, rscale=1.10, tag=f"quad_{btag}")

    bpy.ops.object.mode_set(mode="OBJECT")
    rest_mats = {b.name: b.matrix_local.to_3x3() for b in arm_data.bones}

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

    sigma = max(0.05, 0.045 * max(w, d, h)) if is_player_mech else max(0.08, 0.14 * max(w, d, h))
    inv_2sig2 = 1.0 / (2.0 * sigma * sigma)
    prune_ratio = 0.10 if is_player_mech else 0.04

    is_left = np.array([n.endswith(".L") or "_fl_" in n or "_bl_" in n for n in bnames], dtype=bool)
    is_right = np.array([n.endswith(".R") or "_fr_" in n or "_br_" in n for n in bnames], dtype=bool)
    is_arm = np.array([t.startswith("arm") for t in tags], dtype=bool)
    is_leg = np.array([t.startswith("leg") for t in tags], dtype=bool)
    is_weapon = np.array([t == "weapon" for t in tags], dtype=bool)

    edges_arr = np.array([(e.vertices[0], e.vertices[1]) for e in obj.data.edges], dtype=np.int32)
    rigid_locks = compute_player_mech_rigid_locks(asset_id, vpos, lo, hi, edges=edges_arr) if is_player_mech else {}
    goliath_exempt = rigid_locks.get("forearm.R", np.zeros(n_verts, dtype=bool)) if asset_id == "mech_hadal_goliath" else np.zeros(n_verts, dtype=bool)

    top_indices = np.zeros((n_verts, 4), dtype=np.int32)
    top_weights = np.zeros((n_verts, 4), dtype=np.float32)
    for s in range(0, n_verts, 4096):
        e = min(n_verts, s + 4096)
        p = vpos[s:e]
        diff = p[:, None, :] - heads[None, :, :]
        t_proj = np.clip(np.sum(diff * segs[None, :, :], axis=2) / seg_len2[None, :], 0.0, 1.0)
        closest = heads[None, :, :] + t_proj[:, :, None] * segs[None, :, :]
        eff_dist2 = np.sum((p[:, None, :] - closest) ** 2, axis=2) / (rscales[None, :] ** 2)
        weights = np.exp(-eff_dist2 * inv_2sig2)
        vx, vz = p[:, 0], p[:, 2]
        if np.any(is_left):
            weights[np.ix_(vx > 0.05 * w, is_left)] *= 0.005
        if np.any(is_right):
            weights[np.ix_(vx < -0.05 * w, is_right)] *= 0.005
        if rig_type in ("biped_mech", "biped_angler"):
            mask_low = (vz < h * 0.30) & (~goliath_exempt[s:e])
            if np.any(is_arm):
                weights[np.ix_(mask_low, is_arm)] *= 0.01
            if is_player_mech and np.any(is_arm):
                leg_cap = 0.295 * w if asset_id == "mech_hadal_goliath" else 0.26 * w
                weights[np.ix_((np.abs(vx) < leg_cap) & (vz < h * 0.44) & (~goliath_exempt[s:e]), is_arm)] *= 0.001
            if np.any(is_leg):
                weights[np.ix_(vz > h * 0.56, is_leg)] *= 0.01
            if np.any(is_weapon):
                weights[:, is_weapon] *= 0.001
        k = min(4, len(bnames))
        part = np.argpartition(-weights, k - 1, axis=1)[:, :k]
        w_top = weights[np.arange(e - s)[:, None], part]
        w_max = np.maximum(w_top.max(axis=1, keepdims=True), 1e-12)
        w_top = np.where(w_top >= w_max * prune_ratio, w_top, 0.0)
        w_top /= np.maximum(w_top.sum(axis=1, keepdims=True), 1e-12)
        top_indices[s:e, :k] = part
        top_weights[s:e, :k] = w_top

    if rigid_locks:
        bname_to_idx = {bn: bi for bi, bn in enumerate(bnames)}
        locked_mask = np.zeros(n_verts, dtype=bool)
        for bname, mask in rigid_locks.items():
            if bname in bname_to_idx and np.any(mask):
                top_indices[mask, :] = 0
                top_weights[mask, :] = 0.0
                top_indices[mask, 0] = bname_to_idx[bname]
                top_weights[mask, 0] = 1.0
                locked_mask |= mask
        # 2-pass Laplacian smoothing strictly on non-locked shoulder/joint seams (rigid locks stay 1.0!)
        free_mask = ~locked_mask
        if np.any(free_mask) and len(edges_arr) > 0:
            n_bones = len(bnames)
            W = np.zeros((n_verts, n_bones), dtype=np.float32)
            rows = np.repeat(np.arange(n_verts, dtype=np.int32), 4)
            np.add.at(W, (rows, top_indices.ravel()), top_weights.ravel())
            u_e, v_e = edges_arr[:, 0], edges_arr[:, 1]
            deg = np.zeros(n_verts, dtype=np.float32)
            np.add.at(deg, u_e, 1.0)
            np.add.at(deg, v_e, 1.0)
            has_nbr = free_mask & (deg > 0.0)
            for _ in range(2):
                acc = np.zeros_like(W)
                np.add.at(acc, u_e, W[v_e])
                np.add.at(acc, v_e, W[u_e])
                nbr_mean = acc[has_nbr] / deg[has_nbr, None]
                W[has_nbr] = 0.55 * W[has_nbr] + 0.45 * nbr_mean
                W[free_mask] /= np.maximum(W[free_mask].sum(axis=1, keepdims=True), 1e-12)
            k = min(4, n_bones)
            for vi in np.where(free_mask)[0]:
                wv = W[vi]
                part = np.argpartition(-wv, k - 1)[:k]
                ord_p = part[np.argsort(-wv[part])]
                wt = wv[ord_p].copy()
                wt = np.where(wt >= wt[0] * prune_ratio, wt, 0.0)
                wt /= max(float(wt.sum()), 1e-12)
                top_indices[vi, :k] = ord_p
                top_weights[vi, :k] = wt

    for vi in range(n_verts):
        if float(top_weights[vi].sum()) <= 1e-4:
            vgroups[bnames[0]].add([vi], 1.0, "REPLACE")
            continue
        for j in range(4):
            wt = float(top_weights[vi, j])
            if wt > 1e-4:
                vgroups[bnames[int(top_indices[vi, j])]].add([vi], wt, "REPLACE")

    if rig_type in ("biped_mech", "biped_angler"):
        dom_bone = [bnames[int(top_indices[vi, int(np.argmax(top_weights[vi]))])] for vi in range(n_verts)]
        arm_distal = {"forearm.R", "hand.R", "forearm.L", "hand.L", "weapon_rifle"}
        leg_pelvis = {"pelvis", "thigh.R", "shin.R", "foot.R", "thigh.L", "shin.L", "foot.L"}
        leg_l = {"thigh.L", "shin.L", "foot.L"}
        leg_r = {"thigh.R", "shin.R", "foot.R"}
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        bad_faces = []
        arm_all = arm_distal | {"upperarm.L", "upperarm.R"}
        torso_back = {"spine_01", "spine_02"}
        for f in bm.faces:
            bs = {dom_bone[v.index] for v in f.verts}
            z_avg = sum(v.co.z for v in f.verts) / float(len(f.verts))
            y_avg = sum(v.co.y for v in f.verts) / float(len(f.verts))
            max_e = max(((e.verts[0].co - e.verts[1].co).length for e in f.edges), default=0.0)
            if ((bs & arm_distal) and (bs & leg_pelvis) and z_avg < 0.56 * h) or (
                (bs & leg_l) and (bs & leg_r) and z_avg < 0.36 * h
            ) or (
                (bs & arm_all) and (bs & torso_back) and y_avg < -0.24 * d and max_e > 0.14
            ):
                bad_faces.append(f)
        if bad_faces:
            n_bad = len(bad_faces)
            bmesh.ops.delete(bm, geom=bad_faces, context="FACES")
            loose = [v for v in bm.verts if not v.link_faces]
            if loose:
                bmesh.ops.delete(bm, geom=loose, context="VERTS")
            bm.to_mesh(obj.data)
            obj.data.update()
            print(f"  [CLEAN-WEB] Removed {n_bad} limb-gap bridge faces on {asset_id}", flush=True)
        bm.free()

    obj.parent = arm_obj
    arm_mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_deform_preserve_volume = False  # True LBS preview matching glTF/Three.js
    return arm_obj, rest_mats


def _ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def _bump(t: float, s: float, p: float, e: float) -> float:
    if t <= s or t >= e:
        return 0.0
    return _ease((t - s) / (p - s)) if t < p else 1.0 - _ease((t - p) / (e - p))


def sample_pose(asset_id: str, rig_type: str, clip_name: str, t: float, height: float) -> tuple[dict[str, tuple[float, float, float]], dict[str, Vector]]:
    p = 2.0 * math.pi * t
    s, c = math.sin(p), math.cos(p)
    amp = max(0.03, height * 0.022)
    is_specter = asset_id == "mech_siren_specter"
    is_goliath = asset_id == "mech_hadal_goliath"
    pose: dict[str, tuple[float, float, float]] = {}
    offsets: dict[str, Vector] = {"pelvis": Vector((0, 0, 0))}

    if rig_type in ("biped_mech", "biped_angler"):
        if clip_name == "idle":
            pose = {"pelvis": (0, 0, 0), "spine_01": (0.8 * s, 0, 0), "spine_02": (1.0 * s, 0, 0), "head": (-1.0 * s, 0, 5.0 * s), "thigh.L": (-2.0 * s, 0, 0), "thigh.R": (-2.0 * s, 0, 0), "lure_01": (6 * s, 8 * c, 0), "lure_02": (10 * c, -8 * s, 0)}
            if is_specter:
                pose["weapon_rifle"] = (0.6 * s, 0, 0)
            else:
                pose.update({"upperarm.L": (3.0, 2.0, 0), "upperarm.R": (4.0, -2.0, 0), "forearm.L": (4.0, 0, 0), "forearm.R": (4.0, 0, 0)})
            offsets["pelvis"] = Vector((0, 0, amp * 0.55 * s))
        elif clip_name == "move":
            pose = {"pelvis": (-14, 0, 0), "spine_01": (-4, 0, 0), "spine_02": (-2, 0, 0), "head": (16, 0, 0), "thigh.L": (-14 + 11 * s, 0, 0), "shin.L": (-12 - 10 * max(0, c), 0, 0), "thigh.R": (-14 - 11 * s, 0, 0), "shin.R": (-12 - 10 * max(0, -c), 0, 0)}
            if is_specter:
                pose.update({"weapon_rifle": (8, 0, -4), "upperarm.L": (6, 0, 0), "upperarm.R": (6, 0, 0)})
            else:
                pose.update({"upperarm.R": (22, -4, 0), "forearm.R": (10, 0, 0), "upperarm.L": (-8, 5, 0), "forearm.L": (12, 0, 0)})
            offsets["pelvis"] = Vector((0, 0, amp * 0.45 * math.sin(2 * p)))
        elif clip_name == "boost":
            pose = {"pelvis": (-24, 0, 0), "spine_01": (-6, 0, 0), "spine_02": (-4, 0, 0), "head": (26, 0, 0), "thigh.L": (-22 + 3 * s, 0, 0), "shin.L": (-18, 0, 0), "thigh.R": (-22 - 3 * s, 0, 0), "shin.R": (-18, 0, 0)}
            if is_specter:
                pose.update({"weapon_rifle": (10, 0, -6), "upperarm.L": (6, 0, 0), "upperarm.R": (6, 0, 0)})
            else:
                pose.update({"upperarm.R": (14, -6, 0), "forearm.R": (12, 0, 0), "upperarm.L": (-20, 8, 0), "forearm.L": (14, 0, 0)})
        elif clip_name in ("bank_l", "bank_r"):
            sgn = 1.0 if clip_name == "bank_l" else -1.0
            pose = {"pelvis": (-12, sgn * 18, sgn * 5), "spine_01": (-3, sgn * 4, 0), "head": (12, -sgn * 10, -sgn * 4)}
            if is_specter:
                pose["weapon_rifle"] = (6, 0, -4)
            else:
                pose.update({"upperarm.R": (18, -5, 0), "forearm.R": (10, 0, 0), "upperarm.L": (-10, 8, 0), "forearm.L": (12, 0, 0)})
        elif clip_name == "attack_primary":
            r = _bump(t, 0.04, 0.18, 0.68)
            if is_specter:
                pose = {"pelvis": (-2, 0, -6), "spine_02": (-2 * r, 0, -12), "head": (2 * r, 0, 18), "weapon_rifle": (14 + 3.5 * r, 0, -10), "upperarm.L": (10, 0, 0), "upperarm.R": (10, 0, 0)}
                offsets["weapon_rifle"] = Vector((0, -0.14 * r, 0))
            else:
                lift = 36.0 if is_goliath else 34.0
                pose = {"pelvis": (-2, 0, -5), "spine_02": (-2.5 * r, 0, -6), "head": (2.5 * r, 0, 6), "upperarm.R": (lift - 6 * r, -4, 0), "forearm.R": (12 + 2.5 * r, 0, 0), "upperarm.L": (12, 6, 0), "forearm.L": (12, 0, 0)}
                offsets["clavicle.R"] = Vector((0, -0.08 * r, 0))
            offsets["pelvis"] = Vector((0, -amp * 0.9 * r, 0))
        elif clip_name == "harpoon_cast":
            aim, kick = _bump(t, 0.04, 0.24, 0.92), _bump(t, 0.20, 0.34, 0.72)
            if is_specter:
                pose = {"pelvis": (-3 * aim, 0, -5 * aim), "spine_02": (-3 * aim, 0, -12 * aim), "weapon_rifle": (15 * aim + 4 * kick, 0, -10 * aim)}
            else:
                pose = {"pelvis": (-3 * aim, 0, 6 * aim), "spine_02": (-3 * aim, 0, 8 * aim), "upperarm.L": (42 * aim - 6 * kick, 5 * aim, 0), "forearm.L": (14 * aim, 0, 0)}
        elif clip_name == "parry":
            b = _bump(t, 0.0, 0.22, 0.88)
            pose = {"pelvis": (-4 * b, 0, -14 * b), "spine_02": (-4 * b, 0, 12 * b), "upperarm.L": (32 * b, -18 * b, 0), "forearm.L": (28 * b, 0, 0), "upperarm.R": (-14 * b, 10 * b, 0)}
            offsets["pelvis"] = Vector((0, -amp * 0.8 * b, 0))
        elif clip_name == "overdrive":
            b = _bump(t, 0.0, 0.35, 0.95)
            pose = {"pelvis": (8 * b, 0, 0), "spine_01": (-10 * b, 0, 0), "spine_02": (-14 * b, 0, 0), "head": (12 * b, 0, 0), "upperarm.L": (-24 * b, -22 * b, 0), "upperarm.R": (-24 * b, 22 * b, 0)}
            offsets["pelvis"] = Vector((0, 0, amp * 1.4 * b))
        elif clip_name == "hit_stagger":
            hit = _bump(t, 0.0, 0.24, 0.92)
            pose = {"pelvis": (12 * hit, 5 * hit, -6 * hit), "spine_02": (6 * hit, 0, -6 * hit), "head": (12 * hit, -4 * hit, 0)}
            offsets["pelvis"] = Vector((0, -amp * 1.4 * hit, -amp * 0.4 * hit))
        elif clip_name == "ko":
            f = _ease(t)
            pose = {"pelvis": (48 * f, 10 * f, 8 * f), "spine_01": (12 * f, 0, 0), "head": (18 * f, 6 * f, 0)}
            offsets["pelvis"] = Vector((0, -amp * 2.0 * f, -height * 0.22 * f))
    elif rig_type == "manta":
        pose = {"pelvis": (2 * s, 0, 2 * c), "wing_inner.L": (0, -20 * s, 0), "wing_tip.L": (0, -24 * math.sin(p - 0.5), 0), "wing_inner.R": (0, 20 * s, 0), "wing_tip.R": (0, 24 * math.sin(p - 0.5), 0), "tail_01": (6 * s, 0, 12 * c), "tail_02": (10 * c, 0, 18 * s)}
        if clip_name in ("attack_primary", "parry", "overdrive"):
            b = _bump(t, 0.08, 0.35, 0.92)
            pose["pelvis"] = (-14 * b, 0, 0)
            pose["wing_inner.L"] = (0, 22 * b, -14 * b)
            pose["wing_inner.R"] = (0, -22 * b, 14 * b)
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (35 * f, 65 * f, 20 * f)
    elif rig_type == "quadruped_crab":
        pose = {"pelvis": (2 * s, 0, 2 * c), "shield.L": (0, 0, 6 * s), "shield.R": (0, 0, -6 * s)}
        if clip_name in ("move", "boost", "bank_l", "bank_r"):
            pose.update({"leg_front_upper.L": (0, 14 * max(0, s), 18 * c), "leg_rear_upper.R": (0, -14 * max(0, s), -18 * c), "leg_front_upper.R": (0, -14 * max(0, -s), -18 * c), "leg_rear_upper.L": (0, 14 * max(0, -s), 18 * c)})
        elif clip_name in ("attack_primary", "parry", "overdrive"):
            b = _bump(t, 0.08, 0.35, 0.92)
            pose.update({"shield.L": (0, 0, -28 * b), "shield.R": (0, 0, 28 * b)})
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (22 * f, 28 * f, 0)
    elif rig_type == "serpent":
        wave = 10.0 if clip_name == "idle" else 18.0
        pose = {"pelvis": (2 * s, 0, 6 * s), "neck": (3 * c, 0, -8 * s), "head": (-2 * c, 0, -6 * s), "jaw": (12 + 10 * max(0, s), 0, 0), "pectoral.L": (0, -14 * s, 8 * c), "pectoral.R": (0, 14 * s, -8 * c)}
        for i in range(1, 7):
            ph = p - i * 0.65
            pose[f"tail_0{i}"] = (3 * math.sin(ph), 0, wave * math.sin(ph))
        if clip_name in ("attack_primary", "overdrive"):
            b = _bump(t, 0.1, 0.4, 0.9)
            pose["jaw"] = (42 * b, 0, 0)
        elif clip_name == "ko":
            f = _ease(t)
            pose["pelvis"] = (18 * f, 75 * f, 0)
    elif rig_type == "leech_swarmer":
        wave = 14.0 if clip_name == "idle" else 22.0
        pose = {"pelvis": (2.5 * s, 0, 7 * s), "head": (-3 * c, 0, -7 * s), "mandible.L": (0, 0, 10 + 8 * max(0, s)), "mandible.R": (0, 0, -(10 + 8 * max(0, s))), "tail_01": (3 * s, 0, wave * math.sin(p - 0.6)), "tail_02": (4 * c, 0, wave * 1.15 * math.sin(p - 1.3)), "tail_03": (5 * s, 0, wave * 1.3 * math.sin(p - 2.0))}
    elif rig_type == "shield_tender":
        sway = 14.0
        pose = {"pelvis": (3 * s, 3 * c, 4 * s), "emitter_ring": (0, 0, 24 * s)}
        for q in ("fl", "fr", "bl", "br"):
            pose[f"tendril_{q}_01"] = (sway * s, -sway * c, 0)
            pose[f"tendril_{q}_02"] = (sway * 1.2 * c, -sway * 0.8 * s, 0)
    elif rig_type == "kraken_core":
        sway = 10.0
        pose = {"pelvis": (2 * s, 1.5 * c, 3 * s), "core_eye": (-2 * s, 0, 6 * c), "pylon_01": (5 * s, 0, 0), "pylon_02": (-4 * c, 4 * s, 0), "pylon_03": (-4 * s, -4 * c, 0)}
        for bt in ("fl", "fr", "bl", "br"):
            pose[f"boom_{bt}_01"] = (sway * s, -sway * 0.6 * c, 6 * s)
            pose[f"boom_{bt}_02"] = (sway * 1.1 * c, -sway * s, 0)

    return pose, offsets


def bake_all_nla_clips(arm_obj: bpy.types.Object, rest_mats: dict[str, Matrix], asset_id: str, rig_type: str, height: float) -> list[str]:
    bpy.context.scene.render.fps = FPS
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
    baked: list[str] = []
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
        schedule = [(START_FRAME + i, i / float(length)) for i in range(length + 1)] if loop else [(START_FRAME + i, i / float(max(1, length - 1))) for i in range(length)]
        sampled = [item for idx, item in enumerate(schedule) if idx == 0 or idx == len(schedule) - 1 or idx % 2 == 0]
        for frame_idx, t in sampled:
            pose, bone_offsets = sample_pose(asset_id, rig_type, clip_name, t, height)
            for pb in arm_obj.pose.bones:
                pb.rotation_mode = "QUATERNION"
                rx, ry, rz = pose.get(pb.name, (0, 0, 0))
                qw = Quaternion(Z, math.radians(rz)) @ Quaternion(Y, math.radians(ry)) @ Quaternion(X, math.radians(rx))
                m = rest_mats[pb.name]
                pb.rotation_quaternion = (m.inverted() @ qw.to_matrix() @ m).to_quaternion()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_idx)
                if pb.name in bone_offsets:
                    pb.location = m.inverted() @ bone_offsets[pb.name]
                    pb.keyframe_insert(data_path="location", frame=frame_idx)
                else:
                    pb.location = (0, 0, 0)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, START_FRAME, action)
        strip.name = clip_name
        arm_obj.animation_data.action = None
        baked.append(clip_name)
    for pb in arm_obj.pose.bones:
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = (0, 0, 0)
    return baked


def attach_sockets_and_proxies(root_obj: bpy.types.Object, mesh_obj: bpy.types.Object, spec: dict, asset_id: str) -> None:
    lo, hi = get_mesh_bounds(mesh_obj)
    w, d, h = hi.x - lo.x, hi.y - lo.y, hi.z - lo.z

    def _add_socket(sname: str, loc: tuple[float, float, float]):
        emp = bpy.data.objects.new(sname, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.12
        emp.location = loc
        emp.parent = root_obj
        bpy.context.collection.objects.link(emp)

    def _add_bone_socket(sname: str, bone_name: str, world_loc: tuple[float, float, float]):
        emp = bpy.data.objects.new(sname, None)
        emp.empty_display_type = "PLAIN_AXES"
        emp.empty_display_size = 0.14
        bpy.context.collection.objects.link(emp)
        emp.parent = root_obj
        emp.parent_type = "BONE"
        emp.parent_bone = bone_name
        emp.matrix_parent_inverse = Matrix.Identity(4)
        bone_rest = root_obj.data.bones[bone_name]
        tail_mat = bone_rest.matrix_local @ Matrix.Translation((0.0, bone_rest.length, 0.0))
        emp.location = tail_mat.inverted() @ Vector(world_loc)
        emp.rotation_mode = "QUATERNION"
        emp.rotation_quaternion = tail_mat.to_3x3().inverted().to_quaternion()

    if spec.get("is_character"):
        _add_socket("grip", (w * 0.42, d * 0.25, h * 0.46))
        _add_socket("tip", (-w * 0.42, d * 0.34, h * 0.46))
        _add_socket("crown", (0.0, 0.0, round(h * 0.85, 4)))
        if asset_id in PLAYER_MECH_IDS and root_obj.type == "ARMATURE":
            for sname, (bname, bpos) in query_mech_muzzle_sockets(asset_id, mesh_obj).items():
                if bname in root_obj.data.bones:
                    _add_bone_socket(sname, bname, bpos)
        if spec.get("add_team_band"):
            mat = bpy.data.materials.new(name="team_tint")
            mat.use_nodes = True
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba("#C8CCD0")
                bsdf.inputs["Metallic"].default_value = 0.42
                bsdf.inputs["Roughness"].default_value = 0.50
            band_r = max(0.18, min(w, d) * 0.24)
            band_z = h * (0.76 if spec.get("rig_type") in ("biped_mech", "biped_angler") else 0.58)
            bpy.ops.mesh.primitive_torus_add(major_radius=band_r, minor_radius=max(0.032, band_r * 0.12), major_segments=24, minor_segments=8, location=(0, 0, band_z))
            band = bpy.context.active_object
            band.name = "team_band"
            band.data.name = "team_band"
            band.data.materials.clear()
            band.data.materials.append(mat)
            band.parent = root_obj
    else:
        _add_socket("grip", (0.0, 0.0, h * 0.50))
        _add_socket("tip", (0.0, hi.y * 0.95, h * 0.50))

    proxy = build_convex_ucx_proxy(mesh_obj, target_tris=64)
    proxy.parent = root_obj


def render_clean_clay_turntable(glb_path: Path, out_png_path: Path, panel_size: int = 448) -> str:
    reset_clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path.resolve()))
    visual_meshes = []
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            low = o.name.lower()
            if low.startswith(("ucx_", "ubx_", "usp_", "ucp_")) or low == "team_band":
                bpy.data.objects.remove(o, do_unlink=True)
            else:
                visual_meshes.append(o)
    if not visual_meshes:
        raise RuntimeError(f"No visual meshes in {glb_path}")
    clay_mat = bpy.data.materials.new(name="StudioGrayClay")
    clay_mat.use_nodes = True
    bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.38, 0.39, 0.42, 1.0)
        bsdf.inputs["Metallic"].default_value = 0.0
        bsdf.inputs["Roughness"].default_value = 0.46
    min_v, max_v = [float("inf")] * 3, [float("-inf")] * 3
    for m in visual_meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            for ax in range(3):
                min_v[ax] = min(min_v[ax], wc[ax])
                max_v[ax] = max(max_v[ax], wc[ax])
    center = Vector([(min_v[i] + max_v[i]) * 0.5 for i in range(3)])
    span = max(max_v[0] - min_v[0], max_v[1] - min_v[1], max_v[2] - min_v[2], 0.5)
    scene = bpy.context.scene
    # Use BLENDER_WORKBENCH studio clay shading so real geometry & crevices render cleanly
    # without Blender 5.2 EEVEE_NEXT Virtual Shadow Map self-shadow artifacts on SUN lights.
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.studio_light = "studio.sl"
    scene.display.shading.color_type = "SINGLE"
    scene.display.shading.single_color = (0.58, 0.60, 0.64)
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "BOTH"
    scene.display.shading.cavity_ridge_factor = 0.85
    scene.display.shading.cavity_valley_factor = 0.85
    if scene.world is None:
        scene.world = bpy.data.worlds.new("ClayWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.14, 0.15, 0.17, 1.0)
    cam_d = bpy.data.cameras.new("ClayCam")
    cam_d.lens = 60.0
    cam_o = bpy.data.objects.new("ClayCam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    scene.camera = cam_o
    tgt = bpy.data.objects.new("ClayTarget", None)
    tgt.location = center
    bpy.context.collection.objects.link(tgt)
    tr = cam_o.constraints.new(type="TRACK_TO")
    tr.target, tr.track_axis, tr.up_axis = tgt, "TRACK_NEGATIVE_Z", "UP_Y"
    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size
    scene.render.image_settings.file_format = "PNG"
    tmp_dir = Path(tempfile.mkdtemp(prefix="ir_v5_clay_"))
    dist = span * 1.85
    pths = []
    for idx, deg in enumerate((0.0, 38.0, 90.0, 180.0)):
        rad = math.radians(deg)
        cam_o.location = (center.x + math.sin(rad) * dist, center.y + math.cos(rad) * dist, center.z + span * 0.14)
        p_out = tmp_dir / f"c_{idx}.png"
        scene.render.filepath = str(p_out)
        bpy.ops.render.render(write_still=True)
        pths.append(p_out)
    out_p = out_png_path.resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    panels = []
    for pp in pths:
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


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--asset-id", required=True)
    ap.add_argument("--clay-out", default="")
    ap.add_argument("--yaw-deg", type=float, default=None)
    args = ap.parse_args(argv)

    spec = ASSET_SPECS.get(args.asset_id)
    if spec is None:
        raise ValueError(f"Unknown asset_id '{args.asset_id}'")
    yaw = float(spec.get("yaw_deg", 0.0)) if args.yaw_deg is None else float(args.yaw_deg)

    reset_clean_scene()
    mesh_obj = import_and_normalize(Path(args.input), args.asset_id, spec, yaw)
    lo, hi = get_mesh_bounds(mesh_obj)
    height = hi.z - lo.z
    has_rig = spec.get("rig_type") is not None
    if has_rig:
        arm_obj, rest_mats = build_skeleton_and_skin(mesh_obj, args.asset_id, spec["rig_type"])
        clips = bake_all_nla_clips(arm_obj, rest_mats, args.asset_id, spec["rig_type"], height)
        root_obj = arm_obj
    else:
        clips = []
        root_obj = mesh_obj

    attach_sockets_and_proxies(root_obj, mesh_obj, spec, args.asset_id)
    for mat in bpy.data.materials:
        mat.use_backface_culling = True
    out_p = Path(args.output).resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_p),
        export_format="GLB",
        export_yup=True,
        export_tangents=True,
        export_apply=not has_rig,
        export_skins=has_rig,
        export_all_influences=False,
        export_animations=has_rig,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=has_rig,
        export_draco_mesh_compression_enable=False,
    )
    if args.clay_out:
        render_clean_clay_turntable(out_p, Path(args.clay_out))
    print(json.dumps({"ok": True, "asset_id": args.asset_id, "rigged": has_rig, "clips": len(clips), "output": str(out_p)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
