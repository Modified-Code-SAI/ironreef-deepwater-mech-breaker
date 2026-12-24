// Pure deterministic helpers for 6-DOF underwater physics: basis math, harpoon tether slingshot/spring,
// hydro-jet boost impulse, landmark sphere sliding collisions, and seabed/surface clearance.
// Zero DOM / Zero Three.js dependencies.

import { HYDRO_GRAZE_WINDOW_SEC, MECH_CEILING_Y, MECH_FRAMES } from './constants.mjs';
import { clamp } from './prng.mjs';
import { createHydroLocomotionState } from './v8_hydro_locomotion.mjs';

export const MAX_PITCH_RAD = 1.36; // ±78° effortless 3D diving & ascending

export function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function buildBasisFromEuler(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const forward = [-sy * cp, sp, -cy * cp];
  const right0 = [cy, 0, -sy];
  const up0 = [sy * sp, cp, cy * sp];
  const right = [
    right0[0] * cr + up0[0] * sr,
    right0[1] * cr + up0[1] * sr,
    right0[2] * cr + up0[2] * sr,
  ];
  const up = [
    up0[0] * cr - right0[0] * sr,
    up0[1] * cr - right0[1] * sr,
    up0[2] * cr - right0[2] * sr,
  ];
  return { right, up, forward };
}

export function createMechPhysicsState(frameId = 'breaker', spawnPos = [0, -18, 0], yaw = 0) {
  const spec = MECH_FRAMES[frameId] || MECH_FRAMES.breaker;
  return {
    frameId: spec.id,
    pos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    vel: [0, 0, 0],
    yaw, pitch: 0, roll: 0,
    yawRate: 0, pitchRate: 0, rollRate: 0,
    capacitor: spec.maxCapacitor,
    boostCooldown: 0,
    boostActiveTimer: 0,
    isGroundedNearSeabed: false,
    groundSkimming: false,
    canMagLock: false,
    magLocked: false,
    recoilSpreadMult: 1.0,
    inSlipstream: false,
    inThermocline: false,
    inBrinePool: false,
    inKelpCanopy: false,
    ventScalded: false,
    grazeWindowTimer: 0,
    depthM: Math.max(0, -spawnPos[1]),
    crushStress: 0,
    pressureAtm: 1,
    nearThermalVent: false,
    tether: null,
    ...createHydroLocomotionState(),
  };
}

export function tryReleaseHarpoonSlingshot(body, control, alive) {
  if (
    !alive || !body.tether || !body.tether.active ||
    body.tether.targetType !== 'terrain' ||
    !(control.releaseTether || (control.boost && (body.tether.age || 0) > 0.15))
  ) return;
  const ap = body.tether.anchorPos;
  const rx = body.pos[0] - ap[0], ry = body.pos[1] - ap[1], rz = body.pos[2] - ap[2];
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const ux = rx / rLen, uy = ry / rLen, uz = rz / rLen;
  const vDotR = body.vel[0] * ux + body.vel[1] * uy + body.vel[2] * uz;
  const tVx = body.vel[0] - ux * vDotR;
  const tVy = body.vel[1] - uy * vDotR;
  const tVz = body.vel[2] - uz * vDotR;
  const slingshotBonus = body.frameId === 'specter' ? 0.35 : 0.18;
  if (Math.hypot(tVx, tVy, tVz) > 0.5) {
    body.vel[0] += tVx * slingshotBonus;
    body.vel[1] += tVy * slingshotBonus;
    body.vel[2] += tVz * slingshotBonus;
  } else {
    body.vel[0] *= 1 + slingshotBonus;
    body.vel[1] *= 1 + slingshotBonus;
    body.vel[2] *= 1 + slingshotBonus;
  }
  body.tether = null;
}

export function stepBoostAndCapacitor(body, spec, control, basis, dt, {
  alive, staggered, strafeIn, heaveIn, surgeIn, surgeUpgradeMult,
  hasPhaseCloakMod, overdriveEffects, ventHeated, augMods, regenBonus, curseMods, maxCap,
}) {
  body.boostCooldown = Math.max(0, body.boostCooldown - dt);
  body.boostActiveTimer = Math.max(0, body.boostActiveTimer - dt);
  body.grazeWindowTimer = Math.max(0, (body.grazeWindowTimer || 0) - dt);

  let boostTriggered = false;
  if (alive && !staggered && control.boost && body.boostCooldown <= 0 && body.capacitor >= spec.boostCost) {
    body.capacitor -= spec.boostCost;
    body.boostCooldown = spec.boostCooldownSec * (overdriveEffects?.boostCdMult || 1.0);
    body.boostActiveTimer = 0.42;
    body.grazeWindowTimer = HYDRO_GRAZE_WINDOW_SEC + (hasPhaseCloakMod ? 0.12 : 0);
    boostTriggered = true;

    let bx = strafeIn, by = heaveIn, bf = surgeIn;
    const bLen = Math.hypot(bx, by, bf);
    if (bLen < 0.1) { bx = 0; by = 0; bf = 1; } else { bx /= bLen; by /= bLen; bf /= bLen; }
    const imp = spec.boostImpulseMps * surgeUpgradeMult;
    body.vel[0] += (basis.right[0] * bx + basis.forward[0] * bf) * imp;
    body.vel[1] += (basis.right[1] * bx + by + basis.forward[1] * bf) * imp;
    body.vel[2] += (basis.right[2] * bx + basis.forward[2] * bf) * imp;
  }

  const ventBonus = ventHeated ? 14.0 : 0;
  const curseCapMult = curseMods?.capacitorRegenMult ?? 1.0;
  body.nearThermalVent = !!ventHeated;
  body.capacitor = clamp(
    body.capacitor + ((spec.capacitorRegenPerSec * (augMods?.capRegenMult || 1.0) + regenBonus + ventBonus) * curseCapMult) * dt,
    0,
    maxCap
  );
  return boostTriggered;
}

export function computeTetherAccel(body, spec, control, dt) {
  if (!body.tether || !body.tether.active) return [0, 0, 0];
  const ap = body.tether.anchorPos;
  const dx = ap[0] - body.pos[0], dy = ap[1] - body.pos[1], dz = ap[2] - body.pos[2];
  const dist = Math.hypot(dx, dy, dz) || 0.001;
  const dirX = dx / dist, dirY = dy / dist, dirZ = dz / dist;
  if (body.tether.reeling || control.reelIn) {
    const pullAcc = spec.harpoon.pullForceN / (spec.massKg * 1.15);
    body.tether.restLength = Math.max(5.5, dist - 22.0 * dt);
    return [dirX * pullAcc, dirY * pullAcc, dirZ * pullAcc];
  }
  if (dist > body.tether.restLength) {
    const stretch = dist - body.tether.restLength;
    const radialSpeedOut = -(body.vel[0] * dirX + body.vel[1] * dirY + body.vel[2] * dirZ);
    const dampAcc = radialSpeedOut > 0 ? radialSpeedOut * 6.5 : 0;
    const tensionAcc = clamp(stretch * 36.0 + dampAcc, 0, 85.0);
    return [dirX * tensionAcc, dirY * tensionAcc, dirZ * tensionAcc];
  }
  return [0, 0, 0];
}

export function resolveBodyCollisionsAndClearance(body, spec, colliders, worldSample, clearanceY) {
  let hullScraped = false;
  let scrapePos = null;
  if (Array.isArray(colliders) && colliders.length > 0) {
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (!col || !col.pos) continue;
      const colR = col.radiusM || 0;
      const minDist = spec.radiusM + colR;
      const dx = body.pos[0] - col.pos[0], dy = body.pos[1] - col.pos[1], dz = body.pos[2] - col.pos[2];
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-5 ? dx / dist : 0;
        const ny = dist > 1e-5 ? dy / dist : 1;
        const nz = dist > 1e-5 ? dz / dist : 0;
        body.pos[0] = col.pos[0] + nx * minDist;
        body.pos[1] = col.pos[1] + ny * minDist;
        body.pos[2] = col.pos[2] + nz * minDist;
        const vn = body.vel[0] * nx + body.vel[1] * ny + body.vel[2] * nz;
        if (vn < 0) {
          const closingSpeed = -vn;
          body.vel[0] = (body.vel[0] - nx * vn) * 0.92;
          body.vel[1] = (body.vel[1] - ny * vn) * 0.92;
          body.vel[2] = (body.vel[2] - nz * vn) * 0.92;
          if (closingSpeed > 7.5) {
            hullScraped = true;
            scrapePos = [col.pos[0] + nx * colR, col.pos[1] + ny * colR, col.pos[2] + nz * colR];
          }
        }
      }
    }
  }

  if (body.pos[1] > MECH_CEILING_Y) {
    body.pos[1] = MECH_CEILING_Y;
    if (body.vel[1] > 0) body.vel[1] *= -0.15;
  }

  body.isGroundedNearSeabed = body.pos[1] <= clearanceY + 2.8;
  if (body.pos[1] < clearanceY) {
    body.pos[1] = clearanceY;
    const n = worldSample?.normal || [0, 1, 0];
    const vn = dot3(body.vel, n);
    if (vn < 0) {
      const hardImpact = vn < -2.0 && body.locomotionMode !== 'seafloor_walk';
      const bounce = body.locomotionMode === 'seafloor_walk' ? 1.0 : 1.05;
      body.vel[0] -= n[0] * vn * bounce;
      body.vel[1] -= n[1] * vn * bounce;
      body.vel[2] -= n[2] * vn * bounce;
      if (hardImpact) {
        body.vel[0] *= 0.94;
        body.vel[2] *= 0.94;
      }
    }
  }
  return { hullScraped, scrapePos };
}
