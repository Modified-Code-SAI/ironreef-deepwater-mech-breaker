// Ironreef v11.0: Authoritative Unshaken Camera-Ray Aim Solver & Target Acquisition.
// Zero DOM / Zero Three.js dependencies (pure deterministic math, directly unit-testable in Node).

import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { segmentSphereHit } from '../sim/combat.mjs';

const COS_10_DEG = 0.98480775;
const COS_14_DEG = 0.97029573;

function normalize3(x, y, z) {
  const len = Math.hypot(x, y, z);
  if (len < 1e-6) return [0, 0, -1];
  return [x / len, y / len, z / len];
}

/**
 * Ray-sphere intersection returning nearest positive t in [minT, maxT], or -1.
 */
function raySphereT(ox, oy, oz, dx, dy, dz, cx, cy, cz, rad, minT = 0.25, maxT = 220) {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = fx * dx + fy * dy + fz * dz;
  const c = fx * fx + fy * fy + fz * fz - rad * rad;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  if (t0 >= minT && t0 <= maxT) return t0;
  const t1 = -b + s;
  if (t1 >= minT && t1 <= maxT) return t1;
  return -1;
}

/**
 * 36-step seabed raymarch with 6-iteration binary refinement (< 0.1m precision).
 */
export function raycastSeabed(ox, oy, oz, dx, dy, dz, seed, minT = 2.0, maxT = 220.0, steps = 36) {
  let prevT = minT;
  const span = Math.max(0.1, maxT - minT);
  for (let i = 1; i <= steps; i++) {
    const t = minT + (span * i) / steps;
    const wy = oy + dy * t;
    const gy = sampleSeabedHeight(ox + dx * t, oz + dz * t, seed);
    if (wy <= gy) {
      let lo = prevT;
      let hi = t;
      for (let b = 0; b < 6; b++) {
        const mid = (lo + hi) * 0.5;
        const my = oy + dy * mid;
        const mgy = sampleSeabedHeight(ox + dx * mid, oz + dz * mid, seed);
        if (my <= mgy) hi = mid;
        else lo = mid;
      }
      return (lo + hi) * 0.5;
    }
    prevT = t;
  }
  return -1;
}

/**
 * Select the best hostile strictly inside a tight camera-ray cone (10 deg acquire, 14 deg hold hysteresis).
 * NEVER uses wide 44 deg mech-forward cones that spawn random floating reticles in open water.
 */
export function findCrosshairLockTarget(rayOrigin, rayDir, enemies, {
  maxRangeM = 185,
  currentLockId = null,
  minDotAcquire = COS_10_DEG,
  minDotHold = COS_14_DEG,
} = {}) {
  if (!Array.isArray(enemies) || !rayOrigin || !rayDir) return null;
  const [ox, oy, oz] = rayOrigin;
  const [dx, dy, dz] = normalize3(rayDir[0], rayDir[1], rayDir[2]);
  let best = null;
  let bestScore = -1e9;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || !e.alive || !Array.isArray(e.pos)) continue;
    const rx = e.pos[0] - ox;
    const ry = e.pos[1] - oy;
    const rz = e.pos[2] - oz;
    const dist = Math.hypot(rx, ry, rz);
    if (dist < 2.0 || dist > maxRangeM) continue;
    const dot = (rx * dx + ry * dy + rz * dz) / dist;
    const threshold = e.id === currentLockId ? minDotHold : minDotAcquire;
    if (dot < threshold) continue;
    // Slight weak-node/angular tie-break toward exact center crosshair alignment
    const score = dot * 1000 - dist * 0.12 + (e.id === currentLockId ? 1.5 : 0) + (e.staggerTimer > 0 ? 1.2 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

/**
 * Compute authoritative aim convergence point, hovered entity/weak-node, tight crosshair lock,
 * and close-range barrel parallax obstruction indicator from the UNSHAKEN camera ray.
 */
export function computePrecisionAimSolution({
  rayOrigin,
  rayDir,
  muzzleWorldPos = null,
  matchState,
  localPlayer,
  maxRange = 220,
  currentLockId = null,
  aimWorldOut = null,
} = {}) {
  const ox = rayOrigin?.[0] ?? 0;
  const oy = rayOrigin?.[1] ?? -18;
  const oz = rayOrigin?.[2] ?? 0;
  const [dx, dy, dz] = normalize3(rayDir?.[0] ?? 0, rayDir?.[1] ?? 0, rayDir?.[2] ?? -1);
  const seed = matchState?.seed ?? 1337;

  let minT = 4.0;
  if (localPlayer?.pos) {
    const mp = (localPlayer.pos[0] - ox) * dx + (localPlayer.pos[1] - oy) * dy + (localPlayer.pos[2] - oz) * dz;
    minT = Math.max(4.0, mp + 2.5);
  }

  let bestT = maxRange;
  let hitKind = 'none';
  let hitEntityId = null;
  let hitWeakNode = false;

  // 1. Enemies (multi-segment Charybdis weak nodes & Kraken cooling pylons prioritized slightly)
  const enemies = matchState?.enemies || [];
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e || !e.alive || !Array.isArray(e.pos)) continue;

    if (e.archetype === 'charybdis_leviathan' && Array.isArray(e.segments)) {
      const wnList = Array.isArray(e.weakNodes) ? e.weakNodes : [];
      for (let s = 0; s < e.segments.length; s++) {
        const sp = e.segments[s];
        if (!Array.isArray(sp)) continue;
        const isWn = wnList.some((w) => w.alive && w.segIndex === s);
        const r = isWn ? 5.2 : s === 0 ? (e.radiusM || 8.5) : 4.8;
        const t = raySphereT(ox, oy, oz, dx, dy, dz, sp[0], sp[1], sp[2], r, minT, bestT);
        if (t >= 0 && t < bestT) {
          bestT = t; hitKind = 'enemy'; hitEntityId = e.id; hitWeakNode = isWn;
        }
      }
      continue;
    }

    if (e.archetype === 'kraken_core' && Array.isArray(e.coolingPylons)) {
      for (let k = 0; k < e.coolingPylons.length; k++) {
        const py = e.coolingPylons[k];
        if (!py || !py.alive || !Array.isArray(py.pos)) continue;
        const t = raySphereT(ox, oy, oz, dx, dy, dz, py.pos[0], py.pos[1], py.pos[2], (py.radiusM || 2.8) + 0.65, minT, bestT);
        if (t >= 0 && t < bestT) {
          bestT = t; hitKind = 'enemy'; hitEntityId = e.id; hitWeakNode = true;
        }
      }
    }

    const hitR = (e.radiusM || 2.2) * 1.15;
    const t = raySphereT(ox, oy, oz, dx, dy, dz, e.pos[0], e.pos[1], e.pos[2], hitR, minT, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t; hitKind = 'enemy'; hitEntityId = e.id; hitWeakNode = Boolean(e.staggerTimer > 0 || e.coreExposed);
    }
  }

  // 2. Magnetic Sea Mines
  const mines = matchState?.seaMines || [];
  for (let i = 0; i < mines.length; i++) {
    const m = mines[i];
    if (!m || !m.alive || !Array.isArray(m.pos)) continue;
    const t = raySphereT(ox, oy, oz, dx, dy, dz, m.pos[0], m.pos[1], m.pos[2], (m.radiusM || 2.0) + 0.5, minT, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t; hitKind = 'mine'; hitEntityId = m.id; hitWeakNode = false;
    }
  }

  // 3. Destructible Coral Pillars & Unstable Reactor Cores
  const pillars = matchState?.v5Events?.destructiblePillars || [];
  for (let i = 0; i < pillars.length; i++) {
    const p = pillars[i];
    if (!p || !p.alive || !Array.isArray(p.pos)) continue;
    const t = raySphereT(ox, oy, oz, dx, dy, dz, p.pos[0], p.pos[1], p.pos[2], p.radiusM || 3.4, minT, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t; hitKind = 'pillar'; hitEntityId = p.id; hitWeakNode = false;
    }
  }
  const cores = matchState?.v5Events?.reactorCores || [];
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    if (!c || !c.alive || !Array.isArray(c.pos)) continue;
    const t = raySphereT(ox, oy, oz, dx, dy, dz, c.pos[0], c.pos[1], c.pos[2], (c.radiusM || 2.1) + 0.4, minT, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t; hitKind = 'reactor_core'; hitEntityId = c.id; hitWeakNode = false;
    }
  }

  // 4. Solid Landmark Colliders (>= 4.5m)
  const cols = matchState?.landmarkColliders || [];
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (!c || !Array.isArray(c.pos) || (c.radiusM || 0) < 4.5) continue;
    const t = raySphereT(ox, oy, oz, dx, dy, dz, c.pos[0], c.pos[1], c.pos[2], c.radiusM * 0.85, minT, bestT);
    if (t >= 0 && t < bestT) {
      bestT = t; hitKind = 'landmark'; hitEntityId = c.id || `col_${i}`; hitWeakNode = false;
    }
  }

  // 5. Binary-refined seabed terrain raymarch (skip upward surface rays; 16 coarse steps + 6 bisections)
  const terrainT = (dy > 0.06 && oy > -60) ? -1 : raycastSeabed(ox, oy, oz, dx, dy, dz, seed, minT, bestT, 16);
  if (terrainT >= 0 && terrainT < bestT) {
    bestT = terrainT; hitKind = 'seabed'; hitEntityId = null; hitWeakNode = false;
  }

  const out = aimWorldOut || [0, -18, -80];
  out[0] = ox + dx * bestT;
  out[1] = Math.min(-0.8, oy + dy * bestT);
  out[2] = oz + dz * bestT;

  // Tight camera-cone lock target for homing torpedoes & world-locked bracket
  const locked = hitKind === 'enemy' && hitEntityId
    ? enemies.find((e) => e.id === hitEntityId && e.alive)
    : findCrosshairLockTarget(rayOrigin, [dx, dy, dz], enemies, { maxRangeM: 185, currentLockId });
  const crosshairLockTargetId = locked ? locked.id : null;

  // Close-range offset barrel obstruction check (ONLY shows pip when barrel hits cover before crosshair point!)
  let muzzleObstructed = false;
  let muzzleImpactPoint = null;
  if (Array.isArray(muzzleWorldPos) && muzzleWorldPos.length === 3 && bestT > 5.0) {
    const mx = muzzleWorldPos[0];
    const my = muzzleWorldPos[1];
    const mz = muzzleWorldPos[2];
    const vx = out[0] - mx;
    const vy = out[1] - my;
    const vz = out[2] - mz;
    const segLen = Math.hypot(vx, vy, vz);
    const checkLen = Math.min(28.0, segLen - 2.5);
    if (checkLen > 1.5 && segLen > 3.5) {
      const endPt = [mx + (vx / segLen) * checkLen, my + (vy / segLen) * checkLen, mz + (vz / segLen) * checkLen];
      let earliestU = 1.0;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        if (!c || !Array.isArray(c.pos) || (c.radiusM || 0) < 4.5) continue;
        // Skip collider shooter is already grazing inside
        const d0 = Math.hypot(mx - c.pos[0], my - c.pos[1], mz - c.pos[2]);
        if (d0 <= c.radiusM + 0.6) continue;
        const hitU = segmentSphereHit([mx, my, mz], endPt, c.pos, c.radiusM * 0.85);
        if (hitU >= 0 && hitU < earliestU) earliestU = hitU;
      }
      if (earliestU < 0.999) {
        muzzleObstructed = true;
        muzzleImpactPoint = [
          mx + (endPt[0] - mx) * earliestU,
          my + (endPt[1] - my) * earliestU,
          mz + (endPt[2] - mz) * earliestU,
        ];
      }
    }
  }

  return {
    aimWorldPoint: out,
    hitKind,
    hitEntityId,
    hitWeakNode,
    hitDistM: Math.round(bestT * 10) / 10,
    muzzleObstructed,
    muzzleImpactPoint,
    crosshairLockTargetId,
  };
}

/** Optional target lead offset for moving targets under crosshair lock. */
export function computeTargetLeadPoint(target, muzzleWorldPos, projSpeedMps = 95) {
  if (!target?.pos || !muzzleWorldPos || !(projSpeedMps > 5)) return null;
  const dist = Math.hypot(target.pos[0] - muzzleWorldPos[0], target.pos[1] - muzzleWorldPos[1], target.pos[2] - muzzleWorldPos[2]);
  const t = Math.min(1.0, dist / projSpeedMps);
  const vx = target.vel?.[0] || 0;
  const vy = target.vel?.[1] || 0;
  const vz = target.vel?.[2] || 0;
  if (Math.hypot(vx, vy, vz) < 1.5) return null;
  return [target.pos[0] + vx * t, target.pos[1] + vy * t, target.pos[2] + vz * t];
}
