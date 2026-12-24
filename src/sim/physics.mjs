// Pure deterministic 6-DOF underwater hydrodynamics & harpoon tether solver.
// Implements neutral buoyancy + COB-above-COG righting torque, body-local anisotropic
// quadratic drag, anisotropic added mass, velocity-coupled roll-banking, and seabed sliding.
// Zero DOM / Zero Three.js dependencies.

import {
  GRAVITY,
  MAG_LOCK_CURRENT_RESIST,
  MAG_LOCK_MAX_RANGE_M,
  MAG_LOCK_RECOIL_REDUCTION,
  MECH_FRAMES,
  WATER_DENSITY,
} from './constants.mjs';
import { clamp } from './prng.mjs';
import { computeHydrostaticPressure } from './world_gen.mjs';
import { evaluateDepthEnvelope } from './v11_abyss_and_suit.mjs';
import { evaluateV8HydroLocomotion } from './v8_hydro_locomotion.mjs';
import { sampleSurfaceMaterialAt } from './v16_world_colliders.mjs';
import {
  MAX_PITCH_RAD,
  buildBasisFromEuler,
  computeTetherAccel,
  createMechPhysicsState,
  dot3,
  resolveBodyCollisionsAndClearance,
  stepBoostAndCapacitor,
  tryReleaseHarpoonSlingshot,
} from './physics_constraints.mjs';

export { MAX_PITCH_RAD, buildBasisFromEuler, createMechPhysicsState };

/**
 * Step a single diver-mech body forward by dt seconds (fixed 60 Hz recommended).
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
  const regenBonus = (v12Mods ? v12Mods.capRegenBonus : jetTier * 3.5) + jetTier * 2.5;
  const maxCap = spec.maxCapacitor + (v12Mods ? v12Mods.capBonus + jetTier * 12 : jetTier * 22) + (augMods?.maxCapBonus || 0);
  const targetRatedDepth = spec.ratedDepthM + (v12Mods ? v12Mods.depthBonusM : hullTier * 95) + (hasAegisBulwarkMod ? 120 : 0) + (augMods?.crushDepthBonus || 0);
  const ratedDepth = Number.isFinite(body._openWorldRatedDepthM)
    ? body._openWorldRatedDepthM + (v12Mods ? v12Mods.depthBonusM : hullTier * 95) + (hasAegisBulwarkMod ? 120 : 0) + (augMods?.crushDepthBonus || 0)
    : targetRatedDepth;
  body.effectiveRatedDepthM = Math.round(ratedDepth);
  const clearanceY = (worldSample?.seabedY ?? -60) + spec.radiusM * 1.15;

  body.inKelpCanopy = !!inKelpCanopy;
  body.ventScalded = !!ventScalded;
  body.inBrinePool = !!inBrinePool;

  // Seabed / Landmark Surface Mag-Lock Anchor check
  const magRange = MAG_LOCK_MAX_RANGE_M + (augMods?.magLockRangeBonus || 0);
  let nearAnchorSurface = (body.pos[1] - clearanceY) <= magRange;
  if (!nearAnchorSurface && Array.isArray(colliders)) {
    for (let i = 0; i < colliders.length; i++) {
      const col = colliders[i];
      if (!col) continue;
      const cx = col.x ?? col.pos?.[0];
      const cy = col.y ?? (col.y0 != null ? clamp(body.pos[1], col.y0, col.y1) : col.pos?.[1]);
      const cz = col.z ?? col.pos?.[2];
      if (cx == null || cy == null || cz == null) continue;
      const cr = col.r ?? col.radiusM ?? col.outerHalfW ?? col.hx ?? 0;
      const surfDist = Math.hypot(body.pos[0] - cx, body.pos[1] - cy, body.pos[2] - cz) - (cr + spec.radiusM);
      if (surfDist <= magRange) { nearAnchorSurface = true; break; }
    }
  }
  const prevMagLocked = !!body.magLocked;
  body.canMagLock = !!(alive && !staggered && nearAnchorSurface);
  const wantMagLock = !!(control.magLock || control.contextualMagLock);
  body.magLocked = !!(alive && !staggered && wantMagLock && !control.boost && nearAnchorSurface);
  body.recoilSpreadMult = body.magLocked ? 1.0 - MAG_LOCK_RECOIL_REDUCTION : 1.0;
  const magLockChanged = body.magLocked !== prevMagLocked;

  // 1. Crisp 3D underwater angular steering
  const inputYaw = alive && !staggered ? clamp(control.yawDelta || 0, -1.5, 1.5) : 0;
  const inputPitch = alive && !staggered ? clamp(control.pitchDelta || 0, -1.5, 1.5) : 0;
  const directYaw = alive && !staggered && Number.isFinite(control.yawDirectDelta) ? clamp(control.yawDirectDelta, -0.65, 0.65) : 0;
  const directPitch = alive && !staggered && Number.isFinite(control.pitchDirectDelta) ? clamp(control.pitchDirectDelta, -0.65, 0.65) : 0;

  const expDamp = (k) => 1.0 - Math.exp(-k * dt);
  body.yawRate += (inputYaw * spec.turnRateRadSec - body.yawRate) * expDamp(8.5);
  body.pitchRate += (inputPitch * spec.pitchRateRadSec - body.pitchRate) * expDamp(8.0);
  body.yaw += body.yawRate * dt + directYaw;
  if (body.yaw > Math.PI) body.yaw -= Math.PI * 2;
  else if (body.yaw < -Math.PI) body.yaw += Math.PI * 2;
  body.pitch = clamp(body.pitch + body.pitchRate * dt + directPitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);

  const effectiveYawRate = body.yawRate + (dt > 1e-5 ? clamp(directYaw / dt, -spec.turnRateRadSec * 1.4, spec.turnRateRadSec * 1.4) : 0);
  const basis = buildBasisFromEuler(body.yaw, body.pitch, body.roll);

  // 2. Relative fluid velocity in body-local frame
  const currentResist = body.magLocked
    ? clamp(MAG_LOCK_CURRENT_RESIST + (augMods?.currentResistBonus || 0) * 0.25, 0, 0.94)
    : clamp(augMods?.currentResistBonus || 0, 0, 0.75);
  const currScale = 1.0 - currentResist;
  const baseCurr = worldSample?.currentVec || [0, 0, 0];
  let currX = baseCurr[0] * currScale, currY = baseCurr[1] * currScale, currZ = baseCurr[2] * currScale;
  if (slipstreamVec && Math.hypot(slipstreamVec[0], slipstreamVec[1], slipstreamVec[2]) > 0.1) {
    currX += slipstreamVec[0] * currScale; currY += slipstreamVec[1] * currScale; currZ += slipstreamVec[2] * currScale;
    body.inSlipstream = true;
  } else body.inSlipstream = false;
  if (thermoclineVec && Math.hypot(thermoclineVec[0], thermoclineVec[1], thermoclineVec[2]) > 0.1) {
    currX += thermoclineVec[0] * currScale; currY += thermoclineVec[1] * currScale; currZ += thermoclineVec[2] * currScale;
    body.inThermocline = true;
  } else body.inThermocline = false;

  const relW = [body.vel[0] - currX, body.vel[1] - currY, body.vel[2] - currZ];
  const vLocalX = dot3(relW, basis.right), vLocalY = dot3(relW, basis.up), vLocalF = dot3(relW, basis.forward);

  const targetBank = alive
    ? clamp(-effectiveYawRate * Math.max(0, vLocalF) * 0.032 - (control.strafe || 0) * 0.22, -spec.maxBankRad, spec.maxBankRad)
    : 0;
  const cobRollRighting = -Math.sin(body.roll) * spec.cobOffsetY * 1.1;
  body.rollRate += ((targetBank - body.roll) * 11.0 + cobRollRighting - body.rollRate * 5.6) * dt;
  body.roll = clamp(body.roll + body.rollRate * dt, -spec.maxBankRad * 1.15, spec.maxBankRad * 1.15);

  // 3. Thruster propulsion forces + Ground-Skim traction + Harpoon Slingshot
  const anchorThrustScale = body.magLocked ? 0.22 : 1.0;
  const surgeIn = alive && !staggered ? clamp(control.surge || 0, -1, 1) * anchorThrustScale : 0;
  const strafeIn = alive && !staggered ? clamp(control.strafe || 0, -1, 1) * anchorThrustScale : 0;
  const heaveIn = alive && !staggered ? clamp(control.heave || 0, -1, 1) * anchorThrustScale : 0;

  let forceLocalX = strafeIn * spec.thrustStrafeN * surgeUpgradeMult;
  let forceLocalY = 0;
  let forceLocalF = surgeIn * spec.thrustSurgeN * surgeUpgradeMult;
  const worldHeaveAccY = (heaveIn * spec.thrustHeaveN * surgeUpgradeMult) / (spec.massKg * spec.addedMass[1]);

  if (alive && body.pos[1] - clearanceY < 4.0 && surgeIn > 0.1) { forceLocalF *= 1.12; body.groundSkimming = true; }
  else body.groundSkimming = false;

  tryReleaseHarpoonSlingshot(body, control, alive);

  // 4. Hydro-Jet Boost & Capacitor Regen
  const boostTriggered = stepBoostAndCapacitor(body, spec, control, basis, dt, {
    alive, staggered, strafeIn, heaveIn, surgeIn, surgeUpgradeMult,
    hasPhaseCloakMod, overdriveEffects, ventHeated, augMods, regenBonus, curseMods, maxCap, jetTier,
  });

  // 5-6. Anisotropic quadratic drag + added-mass acceleration + v8 locomotion
  forceLocalX += -0.5 * WATER_DENSITY * spec.dragCdArea[0] * Math.abs(vLocalX) * vLocalX - spec.linearDamp[0] * spec.massKg * vLocalX;
  forceLocalY += -0.5 * WATER_DENSITY * spec.dragCdArea[1] * Math.abs(vLocalY) * vLocalY - spec.linearDamp[1] * spec.massKg * vLocalY;
  forceLocalF += -0.5 * WATER_DENSITY * spec.dragCdArea[2] * Math.abs(vLocalF) * vLocalF - spec.linearDamp[2] * spec.massKg * vLocalF;

  const accLocalX = forceLocalX / (spec.massKg * spec.addedMass[0]);
  const accLocalY = forceLocalY / (spec.massKg * spec.addedMass[1]);
  const accLocalF = forceLocalF / (spec.massKg * spec.addedMass[2]);

  const groundSurface = sampleSurfaceMaterialAt(body.pos, colliders, Math.max(0, -(worldSample?.seabedY ?? -25)));
  const locoOut = enableV8Locomotion
    ? evaluateV8HydroLocomotion(body, control, worldSample, clearanceY, dt, { alive, staggered, timeSec, forwardSpeed: vLocalF, surface: groundSurface })
    : {
        locomotionMode: body.locomotionMode || 'hydro_glide',
        stridePhase: body.stridePhase || 0, walkBlend: body.walkBlend || 0,
        surfaceBobbing: false, footstepEvent: null, hydroLaunchEvent: null,
        walkSeatingAccY: 0, bankLiftAccY: 0, surfaceWaveAccY: 0,
      };

  const isWalkingMode = locoOut.locomotionMode === 'seafloor_walk';
  const walkFwdX = -Math.sin(body.yaw), walkFwdZ = -Math.cos(body.yaw);
  const walkRgtX = Math.cos(body.yaw), walkRgtZ = -Math.sin(body.yaw);
  let ax = isWalkingMode ? walkRgtX * accLocalX + walkFwdX * accLocalF : basis.right[0] * accLocalX + basis.up[0] * accLocalY + basis.forward[0] * accLocalF;
  let ay = (isWalkingMode ? 0 : basis.right[1] * accLocalX + basis.up[1] * accLocalY + basis.forward[1] * accLocalF) + worldHeaveAccY + locoOut.walkSeatingAccY + locoOut.bankLiftAccY + locoOut.surfaceWaveAccY;
  let az = isWalkingMode ? walkRgtZ * accLocalX + walkFwdZ * accLocalF : basis.right[2] * accLocalX + basis.up[2] * accLocalY + basis.forward[2] * accLocalF;

  if (!alive) ay -= GRAVITY * 0.42;
  else if (inBrinePool && brineSinkAccel > 0) ay -= brineSinkAccel * (body.magLocked ? 0.15 : 1.0);

  if (body.magLocked) {
    const lockDamp = Math.min(0.85, 1.0 - Math.exp(-9.5 * dt));
    body.vel[0] *= 1 - lockDamp; body.vel[1] *= 1 - lockDamp; body.vel[2] *= 1 - lockDamp;
  } else if (alive && !staggered && v12Mods && locoOut.locomotionMode === 'hydro_glide' && Math.abs(heaveIn) < 0.05 && Math.abs(body.pitch) < 0.45 && !body._hydroLaunchActive && !body.inThermocline && !inBrinePool) {
    body.vel[1] *= Math.exp(-2.2 * dt);
  }

  // 7. Harpoon Tether Constraint + Semi-Implicit Euler Integration
  const [tax, tay, taz] = computeTetherAccel(body, spec, control, dt);
  ax += tax; ay += tay; az += taz;

  body.vel[0] += ax * dt; body.vel[1] += ay * dt; body.vel[2] += az * dt;
  const speed = Math.hypot(body.vel[0], body.vel[1], body.vel[2]);
  if (speed > 62.0) {
    const s = 62.0 / speed;
    body.vel[0] *= s; body.vel[1] *= s; body.vel[2] *= s;
  }
  body.pos[0] += body.vel[0] * dt; body.pos[1] += body.vel[1] * dt; body.pos[2] += body.vel[2] * dt;

  // 8-9. Landmark Sphere Collisions + Seabed/Surface Clearance
  const { hullScraped, scrapePos } = resolveBodyCollisionsAndClearance(body, spec, colliders, worldSample, clearanceY);

  // 10. Hydrostatic crush-depth envelope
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
