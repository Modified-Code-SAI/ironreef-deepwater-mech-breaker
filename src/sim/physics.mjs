// Pure deterministic 6-DOF underwater hydrodynamics & harpoon tether solver.
// Implements neutral buoyancy + COB-above-COG righting torque, body-local anisotropic
// quadratic drag, anisotropic added mass, velocity-coupled roll-banking, and seabed sliding.
// Zero DOM / Zero Three.js dependencies.

import {
  GRAVITY,
  HYDRO_GRAZE_WINDOW_SEC,
  MAG_LOCK_CURRENT_RESIST,
  MAG_LOCK_MAX_RANGE_M,
  MAG_LOCK_RECOIL_REDUCTION,
  MECH_CEILING_Y,
  MECH_FRAMES,
  WATER_DENSITY,
} from './constants.mjs';
import { clamp } from './prng.mjs';
import { computeHydrostaticPressure } from './world_gen.mjs';
import { evaluateDepthEnvelope } from './v11_abyss_and_suit.mjs';
import { createHydroLocomotionState, evaluateV8HydroLocomotion } from './v8_hydro_locomotion.mjs';

export const MAX_PITCH_RAD = 1.36; // ±78° effortless 3D diving & ascending

export function buildBasisFromEuler(yaw, pitch, roll) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);

  // Convention: -Z forward, +Y up, +X right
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

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function createMechPhysicsState(frameId = 'breaker', spawnPos = [0, -18, 0], yaw = 0) {
  const spec = MECH_FRAMES[frameId] || MECH_FRAMES.breaker;
  return {
    frameId: spec.id,
    pos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    vel: [0, 0, 0],
    yaw,
    pitch: 0,
    roll: 0,
    yawRate: 0,
    pitchRate: 0,
    rollRate: 0,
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
    tether: null, // { active, targetType, targetId, anchorPos: [x,y,z], restLength, reeling }
    ...createHydroLocomotionState(),
  };
}

/**
 * Step a single diver-mech body forward by dt seconds (fixed 60 Hz recommended).
 * control: { surge [-1..1], strafe [-1..1], heave [-1..1], yawDelta, pitchDelta, boost, reelIn }
 * upgrades: { pressure_hull: 0..4, cavitation_jets: 0..4, resonance_winch: 0..4 }
 */
export function stepUnderwaterBody(
  body,
  control,
  worldSample,
  dt,
  {
    alive = true,
    staggered = false,
    upgrades = null,
    ventHeated = false,
    slipstreamVec = null,
    thermoclineVec = null,
    inBrinePool = false,
    brineDps = 0,
    brineSinkAccel = 0,
    inKelpCanopy = false,
    ventScalded = false,
    colliders = null,
    hasPhaseCloakMod = false,
    hasAegisBulwarkMod = false,
    augMods = null,
    overdriveEffects = null,
    curseMods = null,
    enableV8Locomotion = true,
    timeSec = 0,
    v12Mods = null,
  } = {}
) {
  const spec = MECH_FRAMES[body.frameId] || MECH_FRAMES.breaker;
  const jetTier = upgrades?.cavitation_jets || 0;
  const hullTier = upgrades?.pressure_hull || 0;
  const surgeUpgradeMult = (v12Mods ? v12Mods.thrustMult : (1.0 + jetTier * 0.08)) * (augMods?.thrustMult || 1.0) * (overdriveEffects?.speedMult || 1.0);
  const regenBonus = v12Mods ? v12Mods.capRegenBonus : jetTier * 3.5;
  const maxCap = spec.maxCapacitor + (v12Mods ? v12Mods.capBonus : 0) + (augMods?.maxCapBonus || 0);
  const targetRatedDepth = spec.ratedDepthM + (v12Mods ? v12Mods.depthBonusM : hullTier * 95) + (hasAegisBulwarkMod ? 120 : 0) + (augMods?.crushDepthBonus || 0);
  const ratedDepth = Number.isFinite(body._openWorldRatedDepthM) ? body._openWorldRatedDepthM + (v12Mods ? v12Mods.depthBonusM : hullTier * 95) + (hasAegisBulwarkMod ? 120 : 0) + (augMods?.crushDepthBonus || 0) : targetRatedDepth;
  body.effectiveRatedDepthM = Math.round(ratedDepth);
  const clearanceY = (worldSample?.seabedY ?? -60) + spec.radiusM * 1.15;

  body.inKelpCanopy = !!inKelpCanopy;
  body.ventScalded = !!ventScalded;
  body.inBrinePool = !!inBrinePool;

  // Seabed / Landmark Surface Mag-Lock Anchor check (<= 6.5m + augment bonus)
  const magRange = MAG_LOCK_MAX_RANGE_M + (augMods?.magLockRangeBonus || 0);
  let nearAnchorSurface = (body.pos[1] - clearanceY) <= magRange;
  if (!nearAnchorSurface && Array.isArray(colliders)) {
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (!col || !col.pos) continue;
      const surfDist = Math.hypot(body.pos[0] - col.pos[0], body.pos[1] - col.pos[1], body.pos[2] - col.pos[2]) - ((col.radiusM || 0) + spec.radiusM);
      if (surfDist <= magRange) {
        nearAnchorSurface = true;
        break;
      }
    }
  }
  const prevMagLocked = !!body.magLocked;
  body.canMagLock = !!(alive && !staggered && nearAnchorSurface);
  const wantMagLock = !!(control.magLock || control.contextualMagLock);
  body.magLocked = !!(alive && !staggered && wantMagLock && !control.boost && nearAnchorSurface);
  body.recoilSpreadMult = body.magLocked ? 1.0 - MAG_LOCK_RECOIL_REDUCTION : 1.0;
  const magLockChanged = body.magLocked !== prevMagLocked;

  // 1. Crisp 3D underwater angular steering (zero forced pitchRighting fight; ±78° pitch)
  const inputYaw = alive && !staggered ? clamp(control.yawDelta || 0, -1.5, 1.5) : 0;
  const inputPitch = alive && !staggered ? clamp(control.pitchDelta || 0, -1.5, 1.5) : 0;
  const directYaw =
    alive && !staggered && Number.isFinite(control.yawDirectDelta)
      ? clamp(control.yawDirectDelta, -0.65, 0.65)
      : 0;
  const directPitch =
    alive && !staggered && Number.isFinite(control.pitchDirectDelta)
      ? clamp(control.pitchDirectDelta, -0.65, 0.65)
      : 0;

  const targetYawRate = inputYaw * spec.turnRateRadSec;
  const targetPitchRate = inputPitch * spec.pitchRateRadSec;
  const expDamp = (k) => 1.0 - Math.exp(-k * dt);
  body.yawRate += (targetYawRate - body.yawRate) * expDamp(8.5);
  body.pitchRate += (targetPitchRate - body.pitchRate) * expDamp(8.0);

  body.yaw += body.yawRate * dt + directYaw;
  // Wrap yaw cleanly into [-PI, +PI] to prevent float precision drift over long dives
  if (body.yaw > Math.PI) body.yaw -= Math.PI * 2;
  else if (body.yaw < -Math.PI) body.yaw += Math.PI * 2;
  body.pitch = clamp(body.pitch + body.pitchRate * dt + directPitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);

  const effectiveYawRate =
    body.yawRate +
    (dt > 1e-5 ? clamp(directYaw / dt, -spec.turnRateRadSec * 1.4, spec.turnRateRadSec * 1.4) : 0);

  const basis = buildBasisFromEuler(body.yaw, body.pitch, body.roll);

  // 2. Relative fluid velocity in body-local frame (sway X, heave Y, surge forward)
  const currentResist = body.magLocked
    ? clamp(MAG_LOCK_CURRENT_RESIST + (augMods?.currentResistBonus || 0) * 0.25, 0, 0.94)
    : clamp(augMods?.currentResistBonus || 0, 0, 0.75);
  const currScale = 1.0 - currentResist;

  const baseCurr = worldSample?.currentVec || [0, 0, 0];
  let currX = baseCurr[0] * currScale;
  let currY = baseCurr[1] * currScale;
  let currZ = baseCurr[2] * currScale;
  if (slipstreamVec && Math.hypot(slipstreamVec[0], slipstreamVec[1], slipstreamVec[2]) > 0.1) {
    currX += slipstreamVec[0] * currScale;
    currY += slipstreamVec[1] * currScale;
    currZ += slipstreamVec[2] * currScale;
    body.inSlipstream = true;
  } else {
    body.inSlipstream = false;
  }
  if (thermoclineVec && Math.hypot(thermoclineVec[0], thermoclineVec[1], thermoclineVec[2]) > 0.1) {
    currX += thermoclineVec[0] * currScale;
    currY += thermoclineVec[1] * currScale;
    currZ += thermoclineVec[2] * currScale;
    body.inThermocline = true;
  } else {
    body.inThermocline = false;
  }
  const relW = [
    body.vel[0] - currX,
    body.vel[1] - currY,
    body.vel[2] - currZ,
  ];
  const vLocalX = dot3(relW, basis.right);
  const vLocalY = dot3(relW, basis.up);
  const vLocalF = dot3(relW, basis.forward);

  // Velocity-coupled roll banking into turns (clamped to <= 28 deg) balanced by COB-COG righting
  const targetBank = alive
    ? clamp(-effectiveYawRate * Math.max(0, vLocalF) * 0.032 - (control.strafe || 0) * 0.22, -spec.maxBankRad, spec.maxBankRad)
    : 0;
  const rollError = targetBank - body.roll;
  const cobRollRighting = -Math.sin(body.roll) * spec.cobOffsetY * 1.1;
  body.rollRate += (rollError * 11.0 + cobRollRighting - body.rollRate * 5.6) * dt;
  body.roll = clamp(body.roll + body.rollRate * dt, -spec.maxBankRad * 1.15, spec.maxBankRad * 1.15);

  // 3. Thruster propulsion forces in local frame (braced when Mag-Lock anchored)
  const anchorThrustScale = body.magLocked ? 0.22 : 1.0;
  const surgeIn = alive && !staggered ? clamp(control.surge || 0, -1, 1) * anchorThrustScale : 0;
  const strafeIn = alive && !staggered ? clamp(control.strafe || 0, -1, 1) * anchorThrustScale : 0;
  const heaveIn = alive && !staggered ? clamp(control.heave || 0, -1, 1) * anchorThrustScale : 0;

  let forceLocalX = strafeIn * spec.thrustStrafeN * surgeUpgradeMult;
  let forceLocalY = 0;
  let forceLocalF = surgeIn * spec.thrustSurgeN * surgeUpgradeMult;
  // Crisp world-vertical hover heave (Space / Ctrl) stays purely vertical even at steep ±78° dive pitch
  const worldHeaveAccY = (heaveIn * spec.thrustHeaveN * surgeUpgradeMult) / (spec.massKg * spec.addedMass[1]);

  // Ground-Skim traction: skimming within 4m of seabed clearance boosts forward surge by +12%
  if (alive && body.pos[1] - clearanceY < 4.0 && surgeIn > 0.1) {
    forceLocalF *= 1.12;
    body.groundSkimming = true;
  } else {
    body.groundSkimming = false;
  }

  // Harpoon Slingshot Release: detach terrain tether for tangential whip velocity boost
  if (
    alive &&
    body.tether &&
    body.tether.active &&
    body.tether.targetType === 'terrain' &&
    (control.releaseTether || (control.boost && (body.tether.age || 0) > 0.15))
  ) {
    const ap = body.tether.anchorPos;
    const rx = body.pos[0] - ap[0];
    const ry = body.pos[1] - ap[1];
    const rz = body.pos[2] - ap[2];
    const rLen = Math.hypot(rx, ry, rz) || 1;
    const ux = rx / rLen;
    const uy = ry / rLen;
    const uz = rz / rLen;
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

  // 4. Directional Hydro-Jet Quick-Boost impulse & Hydro-Graze window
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

    let bx = strafeIn;
    let by = heaveIn;
    let bf = surgeIn;
    const bLen = Math.hypot(bx, by, bf);
    if (bLen < 0.1) {
      bx = 0;
      by = 0;
      bf = 1;
    } else {
      bx /= bLen;
      by /= bLen;
      bf /= bLen;
    }
    const imp = spec.boostImpulseMps * surgeUpgradeMult;
    // Keep boost vertical component aligned to world +Y (matching worldHeaveAccY)
    body.vel[0] += (basis.right[0] * bx + basis.forward[0] * bf) * imp;
    body.vel[1] += (basis.right[1] * bx + by + basis.forward[1] * bf) * imp;
    body.vel[2] += (basis.right[2] * bx + basis.forward[2] * bf) * imp;
  }

  // Capacitor regeneration (boosted near warm hydrothermal vents & Field Augments; dragged by Cursed Relics)
  const ventBonus = ventHeated ? 14.0 : 0;
  const curseCapMult = curseMods?.capacitorRegenMult ?? 1.0;
  body.nearThermalVent = !!ventHeated;
  body.capacitor = clamp(
    body.capacitor + ((spec.capacitorRegenPerSec * (augMods?.capRegenMult || 1.0) + regenBonus + ventBonus) * curseCapMult) * dt,
    0,
    maxCap
  );

  // 5. Anisotropic local-space quadratic fluid drag + linear skin damping
  // F_d = -0.5 * rho * (Cd * A) * |v| * v
  const dragX = -0.5 * WATER_DENSITY * spec.dragCdArea[0] * Math.abs(vLocalX) * vLocalX - spec.linearDamp[0] * spec.massKg * vLocalX;
  const dragY = -0.5 * WATER_DENSITY * spec.dragCdArea[1] * Math.abs(vLocalY) * vLocalY - spec.linearDamp[1] * spec.massKg * vLocalY;
  const dragF = -0.5 * WATER_DENSITY * spec.dragCdArea[2] * Math.abs(vLocalF) * vLocalF - spec.linearDamp[2] * spec.massKg * vLocalF;

  forceLocalX += dragX;
  forceLocalY += dragY;
  forceLocalF += dragF;

  // 6. Anisotropic added-mass inertia division (M_total = M_RB + M_A)
  const accLocalX = forceLocalX / (spec.massKg * spec.addedMass[0]);
  const accLocalY = forceLocalY / (spec.massKg * spec.addedMass[1]);
  const accLocalF = forceLocalF / (spec.massKg * spec.addedMass[2]);

  // v8.0 Dual-State Hydro-Mech Locomotion (Seafloor Walk <-> Buoyant Hydro-Glide + Surface Bobbing)
  const locoOut = enableV8Locomotion
    ? evaluateV8HydroLocomotion(body, control, worldSample, clearanceY, dt, {
        alive,
        staggered,
        timeSec,
        forwardSpeed: vLocalF,
      })
    : {
        locomotionMode: body.locomotionMode || 'hydro_glide',
        stridePhase: body.stridePhase || 0,
        walkBlend: body.walkBlend || 0,
        surfaceBobbing: false,
        footstepEvent: null,
        hydroLaunchEvent: null,
        walkSeatingAccY: 0,
        bankLiftAccY: 0,
        surfaceWaveAccY: 0,
      };

  // Transform local acceleration back to world space + world-vertical hover heave + v8 hydro forces
  // While seafloor_walk is active, project surge/strafe onto horizontal XZ plane so steep pitch never pops/slows walking.
  const isWalkingMode = locoOut.locomotionMode === 'seafloor_walk';
  const walkFwdX = -Math.sin(body.yaw);
  const walkFwdZ = -Math.cos(body.yaw);
  const walkRgtX = Math.cos(body.yaw);
  const walkRgtZ = -Math.sin(body.yaw);
  let ax = isWalkingMode
    ? walkRgtX * accLocalX + walkFwdX * accLocalF
    : basis.right[0] * accLocalX + basis.up[0] * accLocalY + basis.forward[0] * accLocalF;
  let ay =
    (isWalkingMode ? 0 : basis.right[1] * accLocalX + basis.up[1] * accLocalY + basis.forward[1] * accLocalF) +
    worldHeaveAccY +
    locoOut.walkSeatingAccY +
    locoOut.bankLiftAccY +
    locoOut.surfaceWaveAccY;
  let az = isWalkingMode
    ? walkRgtZ * accLocalX + walkFwdZ * accLocalF
    : basis.right[2] * accLocalX + basis.up[2] * accLocalY + basis.forward[2] * accLocalF;

  // Neutral buoyancy equilibrium (W = B when alive; negative sink in Brine Pools or if KO'd)
  if (!alive) {
    ay -= GRAVITY * 0.42;
  } else if (inBrinePool && brineSinkAccel > 0) {
    ay -= brineSinkAccel * (body.magLocked ? 0.15 : 1.0);
  }

  // Mag-Lock electromagnetic brake clamps drift sharply against seafloor/hull (dt-invariant)
  if (body.magLocked) {
    const lockDamp = Math.min(0.85, 1.0 - Math.exp(-9.5 * dt));
    body.vel[0] *= 1 - lockDamp;
    body.vel[1] *= 1 - lockDamp;
    body.vel[2] *= 1 - lockDamp;
  } else if (
    alive &&
    !staggered &&
    v12Mods &&
    locoOut.locomotionMode === 'hydro_glide' &&
    Math.abs(heaveIn) < 0.05 &&
    Math.abs(body.pitch) < 0.45 &&
    !body._hydroLaunchActive &&
    !body.inThermocline &&
    !inBrinePool
  ) {
    // Gentle buoyancy trim hover stabilization for rock-steady cruising & aiming (dt-invariant)
    body.vel[1] *= Math.exp(-2.2 * dt);
  }

  // 7. Cabled Harpoon Spring-Tether Constraint (damped pendulum slingshot or target reel-in)
  if (body.tether && body.tether.active) {
    const ap = body.tether.anchorPos;
    const dx = ap[0] - body.pos[0];
    const dy = ap[1] - body.pos[1];
    const dz = ap[2] - body.pos[2];
    const dist = Math.hypot(dx, dy, dz) || 0.001;
    const dirX = dx / dist;
    const dirY = dy / dist;
    const dirZ = dz / dist;

    if (body.tether.reeling || control.reelIn) {
      const pullAcc = (spec.harpoon.pullForceN / (spec.massKg * 1.15));
      ax += dirX * pullAcc;
      ay += dirY * pullAcc;
      az += dirZ * pullAcc;
      body.tether.restLength = Math.max(5.5, dist - 22.0 * dt);
    } else if (dist > body.tether.restLength) {
      // Critically damped tensioned cable for smooth canyon pendulum slingshot swings
      const stretch = dist - body.tether.restLength;
      const radialSpeedOut = -(body.vel[0] * dirX + body.vel[1] * dirY + body.vel[2] * dirZ);
      const dampAcc = radialSpeedOut > 0 ? radialSpeedOut * 6.5 : 0;
      const tensionAcc = clamp(stretch * 36.0 + dampAcc, 0, 85.0);
      ax += dirX * tensionAcc;
      ay += dirY * tensionAcc;
      az += dirZ * tensionAcc;
    }
  }

  // Semi-implicit Euler integration with safety velocity cap (no NaNs or supersonic explosions)
  body.vel[0] += ax * dt;
  body.vel[1] += ay * dt;
  body.vel[2] += az * dt;

  const maxSpeed = 62.0;
  const speed = Math.hypot(body.vel[0], body.vel[1], body.vel[2]);
  if (speed > maxSpeed) {
    const s = maxSpeed / speed;
    body.vel[0] *= s;
    body.vel[1] *= s;
    body.vel[2] *= s;
  }

  body.pos[0] += body.vel[0] * dt;
  body.pos[1] += body.vel[1] * dt;
  body.pos[2] += body.vel[2] * dt;

  // 8. Smooth 3D Landmark & Boss Sphere Sliding Collisions
  let hullScraped = false;
  let scrapePos = null;
  if (Array.isArray(colliders) && colliders.length > 0) {
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (!col || !col.pos) continue;
      const colR = col.radiusM || 0;
      const minDist = spec.radiusM + colR;
      const dx = body.pos[0] - col.pos[0];
      const dy = body.pos[1] - col.pos[1];
      const dz = body.pos[2] - col.pos[2];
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
            scrapePos = [
              col.pos[0] + nx * colR,
              col.pos[1] + ny * colR,
              col.pos[2] + nz * colR,
            ];
          }
        }
      }
    }
  }

  // 9. Ocean surface ceiling & swept seabed clearance collision sliding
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
      // Slide cleanly along seabed normal; apply impact silt friction only on hard landing impacts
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

  // 10. Hydrostatic crush-depth calculation (smooth safe -> caution -> crush envelope)
  const envDepth = evaluateDepthEnvelope(-body.pos[1], ratedDepth);
  const hydro = computeHydrostaticPressure(-body.pos[1], ratedDepth);
  body.depthM = hydro.depthM;
  body.pressureAtm = hydro.atm;
  body.crushStress = envDepth.crushStress;
  body.depthZone = envDepth.zone;
  body.depthWarning = envDepth.warning;

  const hazardResist = clamp(augMods?.hazardResist || 0, 0, 0.85);
  return {
    boostTriggered,
    speed: Math.hypot(body.vel[0], body.vel[1], body.vel[2]),
    forwardSpeed: vLocalF,
    crushDamagePerSec: envDepth.dps,
    depthZone: envDepth.zone,
    depthWarning: envDepth.warning,
    hullScraped,
    scrapePos,
    ventScaldDamagePerSec: 0,
    brineDamagePerSec: inBrinePool ? (brineDps || 18.0) * (1 - hazardResist) : 0,
    canMagLock: body.canMagLock,
    magLocked: body.magLocked,
    magLockChanged,
    recoilSpreadMult: body.recoilSpreadMult,
    inThermocline: body.inThermocline,
    inBrinePool: body.inBrinePool,
    locomotionMode: locoOut.locomotionMode,
    stridePhase: locoOut.stridePhase,
    walkBlend: locoOut.walkBlend,
    surfaceBobbing: locoOut.surfaceBobbing,
    footstepEvent: locoOut.footstepEvent,
    hydroLaunchEvent: locoOut.hydroLaunchEvent,
  };
}
