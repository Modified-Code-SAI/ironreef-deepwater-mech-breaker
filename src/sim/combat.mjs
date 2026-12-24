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
import {
  addOverdriveCharge,
  computeHarpoonSlamImpact,
  getOverdriveEffects,
} from './v2_parry_combos.mjs';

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
  if (t1 < 0 && t2 > 1) return 0; // segment lies completely inside sphere
  return -1;
}

/**
 * First-order ballistic intercept direction toward a moving target, clamped to t in [0, 1.5].
 */
export function computePredictiveAimDir(
  shooterPos,
  projSpeed,
  targetPos,
  targetVel = [0, 0, 0],
  fallbackDir = [0, 0, -1]
) {
  const dx = targetPos[0] - shooterPos[0];
  const dy = targetPos[1] - shooterPos[1];
  const dz = targetPos[2] - shooterPos[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4 || !(projSpeed > 1e-3)) {
    const fl = Math.hypot(fallbackDir[0], fallbackDir[1], fallbackDir[2]) || 1;
    return [fallbackDir[0] / fl, fallbackDir[1] / fl, fallbackDir[2] / fl];
  }
  const vx = targetVel ? targetVel[0] || 0 : 0;
  const vy = targetVel ? targetVel[1] || 0 : 0;
  const vz = targetVel ? targetVel[2] || 0 : 0;

  let t = clamp(dist / projSpeed, 0, 1.5);
  const rx1 = dx + vx * t;
  const ry1 = dy + vy * t;
  const rz1 = dz + vz * t;
  t = clamp(Math.hypot(rx1, ry1, rz1) / projSpeed, 0, 1.5);

  const ax = dx + vx * t;
  const ay = dy + vy * t;
  const az = dz + vz * t;
  const aLen = Math.hypot(ax, ay, az);
  if (aLen < 1e-5) {
    const fl = Math.hypot(fallbackDir[0], fallbackDir[1], fallbackDir[2]) || 1;
    return [fallbackDir[0] / fl, fallbackDir[1] / fl, fallbackDir[2] / fl];
  }
  return [ax / aLen, ay / aLen, az / aLen];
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
    pierceShieldFactor = 0,
    flankCritMult = 1.0,
    isWeakNode = false,
    telegraphType = 'parryable',
    directCoreBonus = 0,
    crossTetherMult = 1.0,
    augMods = null,
  }
) {
  if (!target.alive) {
    return { applied: false, damage: 0, staggeredNow: false, killed: false, hitStopMs: 0, directCore: false, flankCrit: false, parried: false };
  }

  // Counter-Pulse Hydro-Parry evaluation for player defenders with an active DefensiveParryBuffer
  if (target.kind === 'player' && target.parryBuffer && typeof target.parryBuffer.evaluateIncoming === 'function') {
    const parryRes = target.parryBuffer.evaluateIncoming({ telegraphType, damage: rawDamage, augMods });
    if (parryRes.parried && parryRes.damageMult === 0) {
      return {
        applied: false,
        parried: true,
        parryResult: parryRes,
        damage: 0,
        directCore: false,
        blockedByFrontShield: false,
        flankCrit: false,
        staggeredNow: false,
        killed: false,
        hitStopMs: parryRes.hitStopMs,
      };
    }
    if (parryRes.parried && parryRes.damageMult > 0) {
      rawDamage *= parryRes.damageMult;
      resonanceImpact *= 0.25;
      target._lastWardParry = parryRes;
    }
  }

  let mult = 1.0;
  let directCore = false;
  let blockedByFrontShield = false;
  let flankCrit = false;

  const incomingDot = target.forwardVec
    ? -(hitDir[0] * target.forwardVec[0] + hitDir[1] * target.forwardVec[1] + hitDir[2] * target.forwardVec[2])
    : 0;

  const effectiveShield =
    target.shieldBrokenTimer > 0
      ? 0
      : frontShieldReduction * clamp(1 - pierceShieldFactor, 0, 1);

  if (target.staggerTimer > 0 || target.coreExposed) {
    mult *= DIRECT_CORE_MULT + (directCoreBonus || 0);
    directCore = true;
  } else if (effectiveShield > 0 && target.forwardVec && incomingDot > 0.42) {
    // Attack arrived from the front 85-degree reactive shield arc
    mult *= 1.0 - effectiveShield;
    blockedByFrontShield = true;
  }

  // Shield-Tender Drone +40% DR tether buff on enemies (bypassed only by full shield-pierce shock pulses)
  if (target.shieldTenderBuffDR > 0 && pierceShieldFactor < 1.0) {
    mult *= 1.0 - clamp(target.shieldTenderBuffDR, 0, 0.75);
  }

  // v3.0 Brine Carapace Elite Mutator DR (bypassed when staggered, shield-broken, or full shield-pierce)
  if (target.carapaceDR > 0 && !(target.staggerTimer > 0) && !(target.shieldBrokenTimer > 0) && pierceShieldFactor < 1.0) {
    mult *= 1.0 - clamp(target.carapaceDR, 0, 0.5);
  }

  // Kraken-Core Phase 1 armored turbine chassis DR from intact Thermal Cooling Pylons (12% per living pylon)
  if (target.archetype === 'kraken_core' && !target.coreExposed && Array.isArray(target.coolingPylons)) {
    let alivePylons = 0;
    for (let i = 0; i < target.coolingPylons.length; i++) {
      if (target.coolingPylons[i].alive) alivePylons++;
    }
    if (alivePylons > 0) {
      mult *= 1.0 - alivePylons * 0.12;
    }
  }

  // v12.0 Pressure Hull hyperbolic armor mitigation: armor / (armor + 200) -> linear EHP, never immortal
  if (target.kind === 'player' && target.armorMitigation > 0) {
    mult *= 1.0 - clamp(target.armorMitigation, 0, 0.58);
  }

  // Goliath Aegis Reactor Overdrive Surge shield DR + temp shield absorption
  if (target.kind === 'player' && target.overdriveTimer > 0) {
    const od = getOverdriveEffects(target);
    if (od.damageReduction > 0) {
      mult *= 1.0 - od.damageReduction;
    }
  }

  if (flankCritMult > 1.0 && (isWeakNode || (target.forwardVec && incomingDot < 0))) {
    mult *= flankCritMult;
    flankCrit = true;
  }

  let finalDamage = Math.max(1, Math.round(rawDamage * mult));
  if (target.kind === 'player' && target.overdriveShieldHp > 0) {
    const absorbed = Math.min(target.overdriveShieldHp, finalDamage);
    target.overdriveShieldHp -= absorbed;
    finalDamage = Math.max(0, finalDamage - absorbed);
  }
  target.hp = Math.max(0, target.hp - finalDamage);
  target.lastHitTime = 0;
  target.hitFlashTimer = 0.16;
  target.lastAttackerId = attackerId;
  target.lastAttackerTeam = attackerTeam;

  let staggeredNow = false;
  if (target.staggerTimer <= 0 && target.hp > 0) {
    const sonarTagMult = target.sonarTaggedTimer > 0 ? 1.2 : 1.0;
    const resGain = (blockedByFrontShield ? resonanceImpact * 0.5 : resonanceImpact) * sonarTagMult * (crossTetherMult || 1.0);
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

  const wardParry = target._lastWardParry || null;
  if (wardParry) target._lastWardParry = null;

  return {
    applied: true,
    parried: !!wardParry,
    parryResult: wardParry,
    damage: finalDamage,
    directCore,
    blockedByFrontShield,
    flankCrit,
    staggeredNow,
    killed,
    hitStopMs,
  };
}

/**
 * Apply radial splash damage with linear falloff (1.0 -> 0.35 at edge) across valid alive targets.
 */
export function applySplashDamage(centerPos, splashRadiusM, candidates, hitOptions = {}) {
  const results = [];
  if (!(splashRadiusM > 0) || !Array.isArray(candidates)) return results;
  for (let i = 0; i < candidates.length; i++) {
    const target = candidates[i];
    if (!target || !target.alive) continue;
    if (hitOptions.excludeId && target.id === hitOptions.excludeId) continue;
    if (hitOptions.attackerTeam && !hitOptions.hitFriendly && target.team === hitOptions.attackerTeam) continue;

    const dx = target.pos[0] - centerPos[0];
    const dy = target.pos[1] - centerPos[1];
    const dz = target.pos[2] - centerPos[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist > splashRadiusM) continue;

    const falloff = clamp(1.0 - 0.65 * (dist / splashRadiusM), 0.35, 1.0);
    const invD = dist > 1e-4 ? 1 / dist : 0;
    const hitDir = dist > 1e-4 ? [dx * invD, dy * invD, dz * invD] : [0, 0, -1];
    const frontShield =
      typeof hitOptions.getFrontShield === 'function'
        ? hitOptions.getFrontShield(target)
        : hitOptions.frontShieldReduction || 0;

    const result = applyCombatHit(target, {
      ...hitOptions,
      rawDamage: (hitOptions.rawDamage ?? 25) * falloff,
      resonanceImpact: (hitOptions.resonanceImpact ?? 10) * falloff,
      hitDir,
      frontShieldReduction: frontShield,
    });
    if (result.applied) {
      results.push({ target, result, dist });
    }
  }
  return results;
}

/**
 * Decay stagger resonance, stagger overload timer, and tactical status timers per fixed tick.
 */
export function stepStaggerTimers(entity, dt) {
  if (entity.hitFlashTimer > 0) {
    entity.hitFlashTimer = Math.max(0, entity.hitFlashTimer - dt);
  }
  if (entity.sonarTaggedTimer > 0) {
    entity.sonarTaggedTimer = Math.max(0, entity.sonarTaggedTimer - dt);
  }
  if (entity.burnTimer > 0) {
    entity.burnTimer = Math.max(0, entity.burnTimer - dt);
  }
  if (entity.jammedTimer > 0) {
    entity.jammedTimer = Math.max(0, entity.jammedTimer - dt);
  }
  if (entity.shieldBrokenTimer > 0) {
    entity.shieldBrokenTimer = Math.max(0, entity.shieldBrokenTimer - dt);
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
 * Find the best target strictly within a tight camera-aim cone (default ~15 deg, minDot 0.965).
 * Keeps homing torpedoes & target lock brackets aligned accurately to where the player aims.
 */
export function findBestLockTarget(shooterPos, aimDir, candidates, maxRangeM = 165, minDot = 0.965) {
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
    // Prioritize tight crosshair alignment + close proximity + staggered/boss targets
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
export function executeHarpoonBreachRip(attacker, target, upgrades = null, augMods = null, v12Mods = null) {
  const spec = MECH_FRAMES[attacker.frameId] || MECH_FRAMES.breaker;
  const winchTier = upgrades?.resonance_winch || 0;
  const dmgMult = v12Mods?.breachDamageMult ?? (1.0 + winchTier * 0.09);
  const rawDamage = spec.harpoon.breachRipBonus * dmgMult;
  const res = applyCombatHit(target, {
    rawDamage,
    resonanceImpact: 0,
    attackerTeam: attacker.team,
    attackerId: attacker.id,
    hitDir: [0, 0, -1],
    isHarpoon: true,
    directCoreBonus: augMods?.directCoreBonus || 0,
  });
  const salvageRipped = res.applied && (res.directCore || res.killed) ? Math.round(140 * dmgMult) : 0;
  if (res.applied && typeof attacker.capacitor === 'number') {
    attacker.capacitor = clamp(attacker.capacitor + spec.maxCapacitor * 0.35, 0, spec.maxCapacitor + (augMods?.maxCapBonus || 0));
  }
  if (res.applied) {
    addOverdriveCharge(attacker, 24 + (augMods?.breachOverdriveBonus || 0), augMods);
  }
  return {
    ...res,
    breachRip: true,
    salvageRipped,
  };
}

export { HARPOON_MAX_RANGE_M, addOverdriveCharge, computeHarpoonSlamImpact };
