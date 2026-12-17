// Pure deterministic combat rules: swept-segment CCD projectiles, Hull Resonance stagger
// overload (2.2x Direct-Core multiplier), Anchor-Harpoon tether & Breach Rip salvage pull,
// and 1,500 m/s underwater acoustic ping/echo propagation. Zero DOM / Zero Three.js.

import {
  DIRECT_CORE_MULT,
  HARPOON_MAX_RANGE_M,
  MECH_FRAMES,
  SPEED_OF_SOUND_WATER,
  STAGGER_DECAY_DELAY_SEC,
  STAGGER_DECAY_PER_SEC,
  STAGGER_OVERLOAD_SEC,
} from './constants.mjs';
import { clamp } from './prng.mjs';

export function segmentSphereHit(p0, p1, center, radius) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const fx = p0[0] - center[0];
  const fy = p0[1] - center[1];
  const fz = p0[2] - center[2];

  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-8) {
    return fx * fx + fy * fy + fz * fz <= radius * radius ? 0 : -1;
  }
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return -1;
}

/**
 * Apply damage and Hull Resonance stagger accumulation to a player mech or enemy entity.
 * Returns structured event flags for hit-stop, hit-flash, audio, and VFX.
 */
export function applyCombatHit(
  target,
  {
    rawDamage = 25,
    resonanceImpact = 10,
    attackerTeam = 'alpha',
    attackerId = null,
    hitDir = [0, 0, -1],
    isHarpoon = false,
    isTorpedo = false,
    frontShieldReduction = 0,
  }
) {
  if (!target.alive) {
    return { applied: false, damage: 0, staggeredNow: false, killed: false, hitStopMs: 0, directCore: false };
  }

  let mult = 1.0;
  let directCore = false;
  let blockedByFrontShield = false;

  if (target.staggerTimer > 0) {
    mult *= DIRECT_CORE_MULT;
    directCore = true;
  } else if (frontShieldReduction > 0 && target.forwardVec) {
    // Check if attack arrived from the front 85-degree reactive shield arc
    const incomingDot = -(hitDir[0] * target.forwardVec[0] + hitDir[1] * target.forwardVec[1] + hitDir[2] * target.forwardVec[2]);
    if (incomingDot > 0.42) {
      mult *= 1.0 - frontShieldReduction;
      blockedByFrontShield = true;
    }
  }

  const finalDamage = Math.max(1, Math.round(rawDamage * mult));
  target.hp = Math.max(0, target.hp - finalDamage);
  target.lastHitTime = 0;
  target.hitFlashTimer = 0.16;
  target.lastAttackerId = attackerId;
  target.lastAttackerTeam = attackerTeam;

  let staggeredNow = false;
  if (target.staggerTimer <= 0 && target.hp > 0) {
    const resGain = blockedByFrontShield ? resonanceImpact * 0.5 : resonanceImpact;
    target.resonance = clamp((target.resonance || 0) + resGain, 0, target.maxResonance || 100);
    target.resonanceDecayTimer = STAGGER_DECAY_DELAY_SEC;
    if (target.resonance >= (target.maxResonance || 100)) {
      target.staggerTimer = STAGGER_OVERLOAD_SEC;
      target.resonance = 0;
      staggeredNow = true;
    }
  }

  let killed = false;
  if (target.hp <= 0) {
    target.alive = false;
    killed = true;
  }

  let hitStopMs = 0;
  if (killed) hitStopMs = 70;
  else if (staggeredNow) hitStopMs = 65;
  else if (isHarpoon && directCore) hitStopMs = 75;
  else if (isHarpoon || isTorpedo) hitStopMs = 45;

  return {
    applied: true,
    damage: finalDamage,
    directCore,
    blockedByFrontShield,
    staggeredNow,
    killed,
    hitStopMs,
  };
}

/**
 * Decay stagger resonance and stagger overload timer per fixed tick.
 */
export function stepStaggerTimers(entity, dt) {
  if (entity.hitFlashTimer > 0) {
    entity.hitFlashTimer = Math.max(0, entity.hitFlashTimer - dt);
  }
  if (entity.staggerTimer > 0) {
    entity.staggerTimer = Math.max(0, entity.staggerTimer - dt);
    return;
  }
  if (entity.resonanceDecayTimer > 0) {
    entity.resonanceDecayTimer = Math.max(0, entity.resonanceDecayTimer - dt);
  } else if (entity.resonance > 0) {
    entity.resonance = Math.max(0, entity.resonance - STAGGER_DECAY_PER_SEC * dt);
  }
}

/**
 * Compute physical two-way acoustic sonar echo delay in seawater (1500 m/s).
 */
export function computeSonarEchoDelaySec(distanceM) {
  return clamp((2.0 * Math.max(0, distanceM)) / SPEED_OF_SOUND_WATER, 0.02, 3.0);
}

/**
 * Create a 3D expanding acoustic wave event (sonar ping, beacon winch, leviathan roar, breach rip).
 * Propagates at 1500 m/s across the boundless ocean so rival squads and allies read bearings organically.
 */
export function createAcousticEvent(id, { type, origin, radiusM, sourceTeam, sourceId, strength = 1.0, createdAt = 0 }) {
  return {
    id,
    type, // 'sonar_ping' | 'salvage_winch' | 'leviathan_roar' | 'breach_rip' | 'torpedo_blast'
    origin: [origin[0], origin[1], origin[2]],
    radiusM,
    currentRadiusM: 0,
    maxAgeSec: Math.max(1.8, radiusM / SPEED_OF_SOUND_WATER + 1.4),
    ageSec: 0,
    sourceTeam,
    sourceId,
    strength,
    createdAt,
  };
}

/**
 * Find the best soft/hard lock-on target within aiming cone and range.
 */
export function findBestLockTarget(shooterPos, aimDir, candidates, maxRangeM = 165, minDot = 0.72) {
  let best = null;
  let bestScore = -1e9;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!c.alive) continue;
    const dx = c.pos[0] - shooterPos[0];
    const dy = c.pos[1] - shooterPos[1];
    const dz = c.pos[2] - shooterPos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1.5 || dist > maxRangeM) continue;
    const dot = (dx * aimDir[0] + dy * aimDir[1] + dz * aimDir[2]) / dist;
    if (dot < minDot) continue;
    // Prefer closer alignment, staggered targets, and bosses
    const score = dot * 120 - dist * 0.35 + (c.staggerTimer > 0 ? 18 : 0) + (c.archetype === 'charybdis_leviathan' ? 12 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/**
 * Execute a Harpoon Breach Rip on a staggered tethered target: huge Direct-Core impact + immediate salvage core rip.
 */
export function executeHarpoonBreachRip(attacker, target, upgrades = null) {
  const spec = MECH_FRAMES[attacker.frameId] || MECH_FRAMES.breaker;
  const winchTier = upgrades?.resonance_winch || 0;
  const dmgMult = 1.0 + winchTier * 0.09;
  const rawDamage = spec.harpoon.breachRipBonus * dmgMult;
  const res = applyCombatHit(target, {
    rawDamage,
    resonanceImpact: 0,
    attackerTeam: attacker.team,
    attackerId: attacker.id,
    hitDir: [0, 0, -1],
    isHarpoon: true,
  });
  const salvageRipped = res.applied && (res.directCore || res.killed) ? Math.round(140 * dmgMult) : 0;
  return {
    ...res,
    breachRip: true,
    salvageRipped,
  };
}

export { HARPOON_MAX_RANGE_M };
