// Ironreef v16.0: Real-World 3D Physics Collision Registry (Sphere, Capsule, OBB, Hollow Tunnel).
// Matches visual GLB footprints for v8, v14, v2 landmarks, Dry-Dock, Dive-Bells, Caves & Boulders.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random; <= 350 LOC).

import { clamp, hash2i, mulberry32 } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { computeGroundedPlacement, localToWorldXZ } from './v11_grounding_math.mjs';
import { V8_DIVE_BELLS, V8_WORLD_POIS } from './v8_campaign_data.mjs';
import { V13_ALL_DIVE_BELLS } from './v13_campaign_catalog.mjs';

const pushBoxOut = (lx, ly, lz, cx, cy, cz, hx, hy, hz, r, out) => {
  const rx = lx - cx, ry = ly - cy, rz = lz - cz;
  const qx = clamp(rx, -hx, hx), qy = clamp(ry, -hy, hy), qz = clamp(rz, -hz, hz);
  const dx = rx - qx, dy = ry - qy, dz = rz - qz;
  const dSq = dx * dx + dy * dy + dz * dz;
  if (dSq >= r * r) return false;
  if (dSq > 1e-8) {
    const d = Math.sqrt(dSq);
    out[0] = dx / d; out[1] = dy / d; out[2] = dz / d; out[3] = r - d;
    return true;
  }
  const px = hx - Math.abs(rx), py = hy - Math.abs(ry), pz = hz - Math.abs(rz);
  if (px <= py && px <= pz) { out[0] = rx >= 0 ? 1 : -1; out[1] = 0; out[2] = 0; out[3] = px + r; }
  else if (py <= pz) { out[0] = 0; out[1] = ry >= 0 ? 1 : -1; out[2] = 0; out[3] = py + r; }
  else { out[0] = 0; out[1] = 0; out[2] = rz >= 0 ? 1 : -1; out[3] = pz + r; }
  return true;
};

const _localPush = [0, 0, 0, 0];

function applyPush(pos, vel, radiusM, nx, ny, nz, pen, surface, isNpc, res) {
  pos[0] += nx * pen; pos[1] += ny * pen; pos[2] += nz * pen;
  res.collided = true;
  if (!res.surface) res.surface = surface || 'rock';
  if (vel) {
    const vn = vel[0] * nx + vel[1] * ny + vel[2] * nz;
    if (vn < 0) {
      const closing = -vn;
      vel[0] = (vel[0] - nx * vn) * 0.94;
      vel[1] = (vel[1] - ny * vn) * 0.94;
      vel[2] = (vel[2] - nz * vn) * 0.94;
      if (closing > 7.5 && !isNpc) {
        res.hullScraped = true;
        res.scrapePos = [pos[0] - nx * radiusM, pos[1] - ny * radiusM, pos[2] - nz * radiusM];
      }
    }
  }
}

export function resolveWorldCollisions3D(pos, vel, radiusM, colliders, { seabedY = null, surfaceTagOut = null, isNpc = false } = {}) {
  const res = { collided: false, hullScraped: false, surface: null, scrapePos: null };
  if (!pos || !(radiusM > 0)) return res;

  if (Array.isArray(colliders)) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c) continue;
      const kind = c.kind || (c.pos ? 'sphere' : null);
      if (kind === 'sphere') {
        const cx = c.x ?? c.pos?.[0] ?? 0, cy = c.y ?? c.pos?.[1] ?? 0, cz = c.z ?? c.pos?.[2] ?? 0;
        const cr = c.r ?? c.radiusM ?? 0;
        const minD = radiusM + cr;
        const dx = pos[0] - cx, dy = pos[1] - cy, dz = pos[2] - cz;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const nx = d > 1e-5 ? dx / d : 0, ny = d > 1e-5 ? dy / d : 1, nz = d > 1e-5 ? dz / d : 0;
          applyPush(pos, vel, radiusM, nx, ny, nz, minD - d, c.surface || (c.type === 'sunken_wreck' ? 'steel' : 'rock'), isNpc, res);
        }
      } else if (kind === 'capsule') {
        const cy = clamp(pos[1], c.y0, c.y1);
        const minD = radiusM + c.r;
        const dx = pos[0] - c.x, dy = pos[1] - cy, dz = pos[2] - c.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq);
          const nx = d > 1e-5 ? dx / d : 1, ny = d > 1e-5 ? dy / d : 0, nz = d > 1e-5 ? dz / d : 0;
          applyPush(pos, vel, radiusM, nx, ny, nz, minD - d, c.surface, isNpc, res);
        }
      } else if (kind === 'obb') {
        const dx = pos[0] - c.x, dy = pos[1] - c.y, dz = pos[2] - c.z;
        const yaw = c.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw);
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
        if (pushBoxOut(lx, dy, lz, 0, 0, 0, c.hx, c.hy, c.hz, radiusM, _localPush)) {
          const nx = _localPush[0] * cy + _localPush[2] * sy;
          const nz = -_localPush[0] * sy + _localPush[2] * cy;
          applyPush(pos, vel, radiusM, nx, _localPush[1], nz, _localPush[3], c.surface, isNpc, res);
        }
      } else if (kind === 'hollow_tunnel') {
        const dx = pos[0] - c.x, ly = pos[1] - c.y, dz = pos[2] - c.z;
        const yaw = c.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw);
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
        const halfL = c.lengthM * 0.5;
        if (Math.abs(lz) > halfL + radiusM || Math.abs(lx) > c.outerHalfW + radiusM || ly < -2.0 - radiusM || ly > c.outerHeight + radiusM) continue;
        const wallHx = Math.max(0.4, (c.outerHalfW - c.innerHalfW) * 0.5);
        const wallCx = (c.outerHalfW + c.innerHalfW) * 0.5;
        const wallHy = (c.innerHeight + 2.0) * 0.5;
        const wallCy = (c.innerHeight - 2.0) * 0.5;
        if (pushBoxOut(lx, ly, lz, -wallCx, wallCy, 0, wallHx, wallHy, halfL, radiusM, _localPush)) {
          applyPush(pos, vel, radiusM, _localPush[0] * cy + _localPush[2] * sy, _localPush[1], -_localPush[0] * sy + _localPush[2] * cy, _localPush[3], c.surface, isNpc, res);
        }
        const dx2 = pos[0] - c.x, ly2 = pos[1] - c.y, dz2 = pos[2] - c.z;
        const lx2 = dx2 * cy - dz2 * sy, lz2 = dx2 * sy + dz2 * cy;
        if (pushBoxOut(lx2, ly2, lz2, wallCx, wallCy, 0, wallHx, wallHy, halfL, radiusM, _localPush)) {
          applyPush(pos, vel, radiusM, _localPush[0] * cy + _localPush[2] * sy, _localPush[1], -_localPush[0] * sy + _localPush[2] * cy, _localPush[3], c.surface, isNpc, res);
        }
        const dx3 = pos[0] - c.x, ly3 = pos[1] - c.y, dz3 = pos[2] - c.z;
        const lx3 = dx3 * cy - dz3 * sy, lz3 = dx3 * sy + dz3 * cy;
        const roofHy = Math.max(0.4, (c.outerHeight - c.innerHeight) * 0.5);
        const roofCy = (c.innerHeight + c.outerHeight) * 0.5;
        if (pushBoxOut(lx3, ly3, lz3, 0, roofCy, 0, c.outerHalfW, roofHy, halfL, radiusM, _localPush)) {
          applyPush(pos, vel, radiusM, _localPush[0] * cy + _localPush[2] * sy, _localPush[1], -_localPush[0] * sy + _localPush[2] * cy, _localPush[3], c.surface, isNpc, res);
        }
      }
    }
  }

  if (seabedY != null && pos[1] < seabedY + radiusM) {
    pos[1] = seabedY + radiusM;
    if (vel && vel[1] < 0) vel[1] = 0;
  }
  if (surfaceTagOut && typeof surfaceTagOut === 'object') surfaceTagOut.surface = res.surface || 'sand';
  return res;
}

export function sampleSurfaceMaterialAt(pos, colliders, depthM = 0) {
  if (!pos) return 'sand';
  if (Array.isArray(colliders)) {
    const px = pos[0], py = pos[1], pz = pos[2];
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c) continue;
      const surf = c.surface || (c.type === 'sunken_wreck' ? 'steel' : 'rock');
      const k = c.kind || (c.pos ? 'sphere' : null);
      if (k === 'sphere') {
        const cx = c.x ?? c.pos?.[0] ?? 0, cy = c.y ?? c.pos?.[1] ?? 0, cz = c.z ?? c.pos?.[2] ?? 0;
        const r = (c.r ?? c.radiusM ?? 0) + 3.2;
        if ((px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2 <= r * r) return surf;
      } else if (k === 'capsule') {
        const cy = clamp(py, c.y0 - 2.0, c.y1 + 2.0);
        const r = c.r + 3.2;
        if ((px - c.x) ** 2 + (py - cy) ** 2 + (pz - c.z) ** 2 <= r * r) return surf;
      } else if (k === 'obb') {
        const yaw = c.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw);
        const dx = px - c.x, dz = pz - c.z;
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
        if (Math.abs(lx) <= c.hx + 3.2 && Math.abs(py - c.y) <= c.hy + 3.2 && Math.abs(lz) <= c.hz + 3.2) return surf;
      } else if (k === 'hollow_tunnel') {
        const yaw = c.yaw || 0, cy = Math.cos(yaw), sy = Math.sin(yaw);
        const dx = px - c.x, dz = pz - c.z;
        const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
        if (Math.abs(lx) <= c.outerHalfW + 2.0 && Math.abs(lz) <= c.lengthM * 0.5 + 2.0 && py >= c.y - 3.0 && py <= c.y + c.outerHeight + 2.0) {
          return surf;
        }
      }
    }
  }
  return depthM >= 350 ? 'rock' : 'sand';
}

function addWreckObb(cols, id, x, z, yOff, yaw, scale, seed) {
  const g = computeGroundedPlacement(x, z, 8.0 * scale, seed, { extraSinkM: yOff < 0 ? Math.max(0.2, -yOff) : 0.15, maxTiltRad: 0.12 });
  const cy = g.y + Math.max(0, yOff) + 2.2 * scale;
  cols.push({ kind: 'obb', id, x, y: cy, z, hx: 5.5 * scale, hy: 4.0 * scale, hz: 14.5 * scale, yaw, surface: 'steel' });
}

function addArchTunnel(cols, id, x, z, yOff, yaw, scale, seed) {
  const g = computeGroundedPlacement(x, z, 6.0 * scale, seed, { extraSinkM: 0.8, maxTiltRad: 0.24 });
  cols.push({
    kind: 'hollow_tunnel', id, x, y: g.y + yOff, z, yaw,
    lengthM: 4.2 * scale, outerHalfW: 4.6 * scale, innerHalfW: 2.35 * scale,
    outerHeight: 6.4 * scale, innerHeight: 4.1 * scale, surface: 'rock',
  });
}

export function buildV16WorldColliders(seed = 1337, v16Caves = null, diveBells = null) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : 1337;
  const cols = [];

  // 1. v8_living_ecosystem Spawn Vista Landmarks + Dry-Dock Hub
  addWreckObb(cols, 'v8_carrier_ix_bow', 27.6, -24.4, 5.2, 2.62, 1.16, numSeed);
  addArchTunnel(cols, 'v8_spawn_basalt_arch', -8.5, -25.0, -0.4, 0.48, 1.92, numSeed);
  const vistaCorals = [
    [-1.5, -18.5, 3.4, 6.5], [24.0, -13.5, 3.2, 6.0],
    [4.8, -13.2, 1.8, 0], [21.8, -11.2, 1.8, 0],
    [7.5, -18.5, 2.0, 0], [19.2, -18.2, 2.0, 0],
  ];
  for (let i = 0; i < vistaCorals.length; i++) {
    const [cx, cz, r, h] = vistaCorals[i];
    const gy = sampleSeabedHeight(cx, cz, numSeed);
    cols.push(h > 0
      ? { kind: 'capsule', id: `v8_coral_${i}`, x: cx, y0: gy - 0.5, y1: gy + h, z: cz, r, surface: 'rock' }
      : { kind: 'sphere', id: `v8_boulder_${i}`, x: cx, y: gy + r * 0.45, z: cz, r, surface: 'rock' });
  }
  const dockY = sampleSeabedHeight(14, 0, numSeed);
  cols.push({ kind: 'obb', id: 'v8_drydock_deck', x: 14, y: dockY - 0.3, z: 0, hx: 4.1, hy: 0.72, hz: 4.1, yaw: 0, surface: 'steel' });
  const piers = [[-6.8, 7.2], [6.8, 7.2], [-8.8, 2.2], [8.8, 2.2]];
  for (let i = 0; i < piers.length; i++) {
    const px = 14 + piers[i][0], pz = piers[i][1];
    const py = sampleSeabedHeight(px, pz, numSeed);
    cols.push({ kind: 'capsule', id: `v8_drydock_pier_${i}`, x: px, y0: py - 0.5, y1: py + 9.8, z: pz, r: 0.58, surface: 'steel' });
  }

  // 2. v14_abyssal_landmarks Monuments (Abyss-4, Trench, Hadal Cathedral, Void Gate)
  addWreckObb(cols, 'v14_abyss4_wreck', 232 + 26, -336 + 26, -3.6, 2.25, 1.45, numSeed);
  const a4BellY = sampleSeabedHeight(233.5, -339.5, numSeed);
  cols.push({ kind: 'capsule', id: 'v14_abyss4_bell', x: 233.5, y0: a4BellY - 0.4, y1: a4BellY + 6.0, z: -339.5, r: 2.8, surface: 'steel' });
  addArchTunnel(cols, 'v14_abyss4_arch_l', 232 - 17, -336 - 8, -0.8, 0.65, 2.15, numSeed);
  addArchTunnel(cols, 'v14_abyss4_arch_r', 232 + 18, -336 - 4, -0.8, -0.72, 2.05, numSeed);

  const trenchVents = [[-15, 4, 2.75], [14, 2, 3.05], [-7, -7, 3.35], [8, -8, 3.15], [-19, -12, 2.45], [18, -11, 2.55]];
  for (let i = 0; i < trenchVents.length; i++) {
    const vx = 336 + trenchVents[i][0], vz = -688 + trenchVents[i][1], sc = trenchVents[i][2];
    const vy = sampleSeabedHeight(vx, vz, numSeed);
    cols.push({ kind: 'capsule', id: `v14_trench_vent_${i}`, x: vx, y0: vy - 1.0, y1: vy + sc * 3.0, z: vz, r: 1.6 * sc, surface: 'rock' });
  }
  addWreckObb(cols, 'v14_trench_wreck', 336 + 18, -688 + 22, -2.4, -2.35, 1.92, numSeed);

  const hadalArches = [[-13, -10, 4.9, 0.32], [13, -10, 4.9, -0.32], [0, -23, 5.4, 0.0], [-21, -2, 4.1, 0.62], [21, -2, 4.1, -0.62]];
  for (let i = 0; i < hadalArches.length; i++) {
    addArchTunnel(cols, `v14_hadal_arch_${i}`, 739 + hadalArches[i][0], -1115 + hadalArches[i][1], -1.0, hadalArches[i][3], hadalArches[i][2], numSeed);
  }
  const gateArches = [[0, 0, 3.45, 0.0], [0, -24, 2.95, 0.14], [-20, -10, 2.65, 0.55], [20, -10, 2.65, -0.55]];
  for (let i = 0; i < gateArches.length; i++) {
    addArchTunnel(cols, `v14_gate_arch_${i}`, 655 + gateArches[i][0], -1072 + gateArches[i][1], -1.2, gateArches[i][3], gateArches[i][2], numSeed);
  }

  // 3. v2_hero_landmarks Actual Visual GLB Footprints
  const heroDefs = [
    { id: 'kelp_cathedral', x: -32, z: -114, yaw: 0.35, parts: [['arch', 0, 0, 0, 2.35], ['arch', 0, -18, 0.38, 1.95], ['coral', -22, 9, 0, 2.1], ['coral', 22, -9, 0, 2.0]] },
    { id: 'dreadnought_bay', x: 82, z: -204, yaw: -0.52, parts: [['wreck', -21, 0, 0.14, 2.05], ['wreck', 21, -4, Math.PI - 0.14, 2.05], ['arch', 0, -24, Math.PI * 0.5, 2.45], ['arch', 0, 22, Math.PI * 0.5, 2.2]] },
    { id: 'hadal_citadel', x: 198, z: -352, yaw: 0.9, parts: [['arch', 30, 0, 0, 2.25], ['arch', -30, 0, 3.14, 2.25], ['arch', 0, -32, Math.PI * 0.5, 2.6], ['wreck', 0, 26, 0.35, 1.95]] },
  ];
  for (let i = 0; i < heroDefs.length; i++) {
    const hd = heroDefs[i];
    for (let j = 0; j < hd.parts.length; j++) {
      const [kind, lx, lz, rYaw, sc] = hd.parts[j];
      const [wx, wz] = localToWorldXZ(hd.x, hd.z, lx, lz, hd.yaw);
      const wyaw = hd.yaw + rYaw;
      if (kind === 'wreck') addWreckObb(cols, `v2_${hd.id}_w${j}`, wx, wz, -2.0, wyaw, sc, numSeed);
      else if (kind === 'arch') addArchTunnel(cols, `v2_${hd.id}_a${j}`, wx, wz, -1.0, wyaw, sc, numSeed);
      else {
        const gy = sampleSeabedHeight(wx, wz, numSeed);
        cols.push({ kind: 'capsule', id: `v2_${hd.id}_c${j}`, x: wx, y0: gy - 0.6, y1: gy + 5.5 * sc, z: wz, r: 2.6 * sc, surface: 'rock' });
      }
    }
  }

  // 4. All Dive-Bells (Solid hull capsules around bell bodies)
  const bellSources = Array.isArray(diveBells) && diveBells.length > 0 ? diveBells : Object.values({ ...V8_DIVE_BELLS, ...V13_ALL_DIVE_BELLS });
  for (let i = 0; i < bellSources.length; i++) {
    const b = bellSources[i];
    if (!b?.pos || b.id === 'dry_dock_hub') continue;
    const gy = sampleSeabedHeight(b.pos[0], b.pos[2], numSeed);
    cols.push({ kind: 'capsule', id: `bell_hull_${b.id}`, x: b.pos[0], y0: gy - 0.4, y1: gy + 5.8, z: b.pos[2], r: 2.6, surface: 'steel' });
  }

  // 5. All Cave Tunnels from v16Caves (hollow_tunnel colliders!)
  if (Array.isArray(v16Caves)) {
    for (let i = 0; i < v16Caves.length; i++) {
      const segs = v16Caves[i]?.segments;
      if (!Array.isArray(segs)) continue;
      for (let s = 0; s < segs.length; s++) {
        cols.push({ kind: 'hollow_tunnel', ...segs[s] });
      }
    }
  }

  // 6. Deterministic seabed scatter boulders near major POIs (outside 16m clearance)
  for (let i = 0; i < V8_WORLD_POIS.length; i++) {
    const poi = V8_WORLD_POIS[i];
    if (poi.kind === 'hub') continue;
    const rng = mulberry32((Math.floor(hash2i(i, 71, numSeed) * 0x7fffffff) ^ numSeed) >>> 0);
    for (let b = 0; b < 2; b++) {
      const ang = rng() * Math.PI * 2;
      const dist = 18 + rng() * 14;
      const bx = Math.round((poi.pos[0] + Math.cos(ang) * dist) * 10) / 10;
      const bz = Math.round((poi.pos[2] + Math.sin(ang) * dist) * 10) / 10;
      const br = 1.9 + rng() * 1.4;
      const by = sampleSeabedHeight(bx, bz, numSeed);
      cols.push({ kind: 'sphere', id: `poi_boulder_${i}_${b}`, x: bx, y: by + br * 0.45, z: bz, r: br, surface: 'rock' });
    }
  }

  return cols;
}
