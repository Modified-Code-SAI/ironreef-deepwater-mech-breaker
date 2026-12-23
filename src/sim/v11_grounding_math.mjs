// Ironreef v11.0: Deterministic Perimeter-Aware Seabed Grounding Math.
// Zero DOM / Zero Three.js / Zero Math.random(). Ensures 0 floating props, corals, arches, or wrecks.

import { clamp } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';

const PERIM_DIRS = Object.freeze([
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
]);

const RELOCATE_OFFSETS = Object.freeze([
  [18, 0], [-18, 0], [0, 18], [0, -18],
  [26, 26], [-26, 26], [26, -26], [-26, -26],
]);

/**
 * Sample center + 8 perimeter seabed points around `footprintRadiusM` to compute exact
 * grounded elevation, plane normal, clamped slope tilt, and optional cliff relocation.
 */
export function computeGroundedPlacement(x, z, footprintRadiusM = 4.0, seed = 1337, {
  extraSinkM = 0.45,
  maxTiltRad = 0.36,
  allowRelocate = false,
  heightFn = sampleSeabedHeight,
} = {}) {
  const r = Math.max(0.5, Number(footprintRadiusM) || 4.0);

  const evalSite = (cx, cz) => {
    const centerY = heightFn(cx, cz, seed);
    let minY = centerY;
    let maxY = centerY;
    let hE = centerY, hW = centerY, hS = centerY, hN = centerY;
    for (let i = 0; i < PERIM_DIRS.length; i++) {
      const [dx, dz] = PERIM_DIRS[i];
      const py = heightFn(cx + dx * r, cz + dz * r, seed);
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (i === 0) hE = py;
      else if (i === 1) hW = py;
      else if (i === 2) hS = py;
      else if (i === 3) hN = py;
    }
    const slopeDrop = maxY - minY;
    // Fitted terrain plane normal from opposing perimeter heights
    const dhdx = (hE - hW) / (2 * r);
    const dhdz = (hS - hN) / (2 * r);
    const nLen = Math.hypot(-dhdx, 1.0, -dhdz) || 1.0;
    const normal = [-dhdx / nLen, 1.0 / nLen, -dhdz / nLen];
    const tiltPitch = clamp(Math.atan2(dhdz, 1.0), -maxTiltRad, maxTiltRad);
    const tiltRoll = clamp(-Math.atan2(dhdx, 1.0), -maxTiltRad, maxTiltRad);
    // Conservative tilt allowance so tilted edges never float above downhill minY
    const tiltAllowance = Math.min(r * Math.tan(maxTiltRad) * 0.65, Math.max(0, centerY - minY));
    const y = Math.min(centerY, minY + tiltAllowance) - extraSinkM;
    return { x: cx, y, z: cz, centerY, minY, maxY, slopeDrop, normal, tiltPitch, tiltRoll };
  };

  let best = evalSite(x, z);
  if (allowRelocate && best.slopeDrop > r * 0.85) {
    for (let i = 0; i < RELOCATE_OFFSETS.length; i++) {
      const [ox, oz] = RELOCATE_OFFSETS[i];
      const cand = evalSite(x + ox, z + oz);
      if (cand.slopeDrop < best.slopeDrop - 1.5) best = cand;
    }
  }
  return best;
}

/**
 * Fast 5-point seabed scatter grounding check rejecting vertical cliffs (normal[1] < 0.45).
 */
export function computeScatterSinkAndTilt(x, z, radiusM = 1.6, seed = 1337, heightFn = sampleSeabedHeight) {
  const r = Math.max(0.5, radiusM);
  const hc = heightFn(x, z, seed);
  const hE = heightFn(x + r, z, seed);
  const hW = heightFn(x - r, z, seed);
  const hS = heightFn(x, z + r, seed);
  const hN = heightFn(x, z - r, seed);
  const minY = Math.min(hc, hE, hW, hS, hN);
  const dhdx = (hE - hW) / (2 * r);
  const dhdz = (hS - hN) / (2 * r);
  const nLen = Math.hypot(-dhdx, 1.0, -dhdz) || 1.0;
  const ny = 1.0 / nLen;
  const slopeDrop = hc - minY;
  return {
    y: minY - Math.max(0.32, slopeDrop * 0.35),
    normal: [-dhdx / nLen, ny, -dhdz / nLen],
    tiltX: clamp(Math.atan2(dhdz, 1.0), -0.42, 0.42),
    tiltZ: clamp(-Math.atan2(dhdx, 1.0), -0.42, 0.42),
    valid: ny >= 0.45,
  };
}

/**
 * Rotate a local child offset [lx, lz] by landmark yaw into world [wx, wz].
 */
export function localToWorldXZ(originX, originZ, localX, localZ, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [
    originX + localX * c + localZ * s,
    originZ - localX * s + localZ * c,
  ];
}
