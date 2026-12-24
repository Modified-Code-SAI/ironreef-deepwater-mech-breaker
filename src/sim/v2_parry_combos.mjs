// Pure deterministic v2.0 Counter-Pulse Hydro-Parry (DefensiveParryBuffer),
// Physics Harpoon Combos (wall/mine slam, unstable payload towing, cross-tether),
// and frame-unique Overdrive Surge. Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';

export const PARRY_ACTIVE_SEC = 0.242; // 242ms active Counter-Pulse deflect window
export const PARRY_WARD_GRACE_SEC = 0.104; // 104ms trailing ward grace buffer
export const PARRY_BASE_COOLDOWN_SEC = 2.4;
export const PARRY_DEFLECT_COOLDOWN_SEC = 0.6;
export const PARRY_RESONANCE_BURST = 55;
export const PARRY_CAPACITOR_REFUND = 22;
export const PARRY_HITSTOP_MS = 75;
export const PARRY_OVERDRIVE_GAIN = 26;
export const OVERDRIVE_MAX_CHARGE = 100;
export const OVERDRIVE_BASE_DURATION_SEC = 8.0;

export const OVERDRIVE_SURGES = Object.freeze({
  breaker: {
    id: 'hyper_cavitation', frameId: 'breaker', name: 'Hyper-Cavitation Barrage',
    durationSec: OVERDRIVE_BASE_DURATION_SEC, fireRateMult: 1.65, damageMult: 1.35, freePrimaryCap: true, speedMult: 1.15,
  },
  goliath: {
    id: 'aegis_reactor', frameId: 'goliath', name: 'Aegis Reactor Shield',
    durationSec: OVERDRIVE_BASE_DURATION_SEC, damageReduction: 0.55, shieldHp: 450, auraRadiusM: 22.0, auraDps: 36, auraResPerSec: 18, speedMult: 1.08,
  },
  specter: {
    id: 'phase_overclock', frameId: 'specter', name: 'Abyssal Phase-Shift Overclock',
    durationSec: OVERDRIVE_BASE_DURATION_SEC, speedMult: 1.42, boostCdMult: 0.45, flankCritMult: 1.85, permanentGraze: true,
  },
});

export class DefensiveParryBuffer {
  constructor() {
    this.activeTimer = 0;
    this.wardGraceTimer = 0;
    this.cooldownTimer = 0;
    this.deflectedThisWindow = false;
    this.parryStreak = 0;
    this.lastOutcome = 'none';
  }

  get isActive() { return this.activeTimer > 0; }
  get isWardGrace() { return this.activeTimer <= 0 && this.wardGraceTimer > 0; }
  get isReady() { return this.cooldownTimer <= 0 && this.activeTimer <= 0 && this.wardGraceTimer <= 0; }

  tryActivate() {
    if (!this.isReady) return false;
    this.activeTimer = PARRY_ACTIVE_SEC;
    this.wardGraceTimer = PARRY_WARD_GRACE_SEC;
    this.cooldownTimer = PARRY_BASE_COOLDOWN_SEC;
    this.deflectedThisWindow = false;
    this.lastOutcome = 'active';
    return true;
  }

  step(dt) {
    const stepDt = Math.max(0, dt || 0);
    if (this.activeTimer > 0) {
      const rem = this.activeTimer - stepDt;
      if (rem >= 0) this.activeTimer = rem;
      else {
        this.activeTimer = 0;
        this.wardGraceTimer = Math.max(0, this.wardGraceTimer + rem);
      }
    } else if (this.wardGraceTimer > 0) {
      this.wardGraceTimer = Math.max(0, this.wardGraceTimer - stepDt);
    }
    if (this.cooldownTimer > 0) this.cooldownTimer = Math.max(0, this.cooldownTimer - stepDt);
  }

  evaluateIncoming({ telegraphType = 'parryable', damage = 0, isDrain = false, augMods = null } = {}) {
    if (telegraphType === 'unblockable' && !isDrain) {
      this.lastOutcome = 'unblockable';
      return { outcome: 'unblockable', parried: false, damageMult: 1.0, reflectedDamage: 0, resonanceBurst: 0, capacitorRefund: 0, hitStopMs: 0, overdriveGain: 0 };
    }
    const reflectAug = augMods?.parryReflectMult || 1.0;
    const odBonus = augMods?.parryOverdriveBonus || 0;
    if (this.activeTimer > 0) {
      this.deflectedThisWindow = true;
      this.parryStreak++;
      this.cooldownTimer = Math.min(this.cooldownTimer, PARRY_DEFLECT_COOLDOWN_SEC);
      this.lastOutcome = 'perfect_parry';
      return {
        outcome: 'perfect_parry', parried: true, grade: 'perfect', damageMult: 0.0,
        reflectedDamage: Math.max(45, Math.round(damage * 1.65 * reflectAug)),
        resonanceBurst: PARRY_RESONANCE_BURST, capacitorRefund: PARRY_CAPACITOR_REFUND,
        hitStopMs: PARRY_HITSTOP_MS, overdriveGain: PARRY_OVERDRIVE_GAIN + odBonus,
      };
    }
    if (this.wardGraceTimer > 0) {
      this.deflectedThisWindow = true;
      this.parryStreak++;
      this.cooldownTimer = Math.min(this.cooldownTimer, 1.05);
      this.lastOutcome = 'ward_guard';
      return {
        outcome: 'ward_guard', parried: true, grade: 'ward', damageMult: 0.30,
        reflectedDamage: Math.max(25, Math.round(damage * 0.75 * reflectAug)),
        resonanceBurst: Math.round(PARRY_RESONANCE_BURST * 0.55),
        capacitorRefund: Math.round(PARRY_CAPACITOR_REFUND * 0.55),
        hitStopMs: 42, overdriveGain: Math.round(PARRY_OVERDRIVE_GAIN * 0.5) + Math.round(odBonus * 0.5),
      };
    }
    this.parryStreak = 0;
    this.lastOutcome = 'none';
    return { outcome: 'none', parried: false, damageMult: 1.0, reflectedDamage: 0, resonanceBurst: 0, capacitorRefund: 0, hitStopMs: 0, overdriveGain: 0 };
  }

  serialize() {
    return [
      Math.round(this.activeTimer * 1000) / 1000,
      Math.round(this.wardGraceTimer * 1000) / 1000,
      Math.round(this.cooldownTimer * 1000) / 1000,
      this.parryStreak,
    ];
  }

  restore(arr) {
    if (!Array.isArray(arr) || arr.length < 3) return;
    this.activeTimer = Number(arr[0]) || 0;
    this.wardGraceTimer = Number(arr[1]) || 0;
    this.cooldownTimer = Number(arr[2]) || 0;
    this.parryStreak = Number(arr[3]) || 0;
  }
}

export function computeHarpoonSlamImpact({ targetPos, targetRadius = 2.0, impactSpeedMps = 0, colliders = [], seaMines = [], augMods = null } = {}) {
  if (!targetPos || impactSpeedMps < 9.0) {
    return { slammed: false, surfaceType: null, surfaceId: null, damage: 0, resonance: 0, hitStopMs: 0, shockRadiusM: 0 };
  }
  const dmgMult = augMods?.slamDamageMult || 1.0;
  const shockRadiusM = augMods?.slamShockRadiusM || 14.0;
  const speedScale = clamp(impactSpeedMps / 18.0, 0.75, 2.2);

  for (let i = 0; i < seaMines.length; i++) {
    const mine = seaMines[i];
    if (!mine || !mine.alive || !mine.pos) continue;
    const hitR = targetRadius + (mine.radiusM || 2.0) + 2.4;
    const d = Math.hypot(targetPos[0] - mine.pos[0], targetPos[1] - mine.pos[1], targetPos[2] - mine.pos[2]);
    if (d <= hitR) {
      return {
        slammed: true, surfaceType: 'sea_mine', surfaceId: mine.id, mine, pos: [...mine.pos],
        damage: Math.round(145 * speedScale * dmgMult), resonance: Math.round(68 * dmgMult),
        hitStopMs: 75, shockRadiusM: Math.max(shockRadiusM, mine.blastRadiusM || 18.0),
      };
    }
  }
  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    if (!col || !col.pos) continue;
    const hitR = targetRadius + (col.radiusM || 4.0) + 1.2;
    const d = Math.hypot(targetPos[0] - col.pos[0], targetPos[1] - col.pos[1], targetPos[2] - col.pos[2]);
    if (d <= hitR) {
      return {
        slammed: true, surfaceType: 'landmark_wall', surfaceId: col.id || 'wall', pos: [...targetPos],
        damage: Math.round(110 * speedScale * dmgMult), resonance: Math.round(52 * dmgMult),
        hitStopMs: 65, shockRadiusM,
      };
    }
  }
  return { slammed: false, surfaceType: null, surfaceId: null, damage: 0, resonance: 0, hitStopMs: 0, shockRadiusM: 0 };
}

export function stepTowedPayload(payload, carrierPos, carrierForward, dt, { release = false, throwSpeedMps = 38.0 } = {}) {
  if (!payload || !payload.alive) return { detonated: false, launched: false };
  const stepDt = Math.max(0, dt || 0);
  if (release && payload.towedById) {
    const fLen = Math.hypot(carrierForward[0], carrierForward[1], carrierForward[2]) || 1;
    payload.vel = [(carrierForward[0] / fLen) * throwSpeedMps, (carrierForward[1] / fLen) * throwSpeedMps, (carrierForward[2] / fLen) * throwSpeedMps];
    payload.thrownById = payload.towedById;
    payload.towedById = null;
    payload.thrown = true;
    payload.instability = Math.max(payload.instability || 0, 0.55);
    return { detonated: false, launched: true };
  }
  if (payload.towedById && carrierPos && carrierForward) {
    const towDist = payload.towDistanceM || 11.5;
    const blend = clamp(stepDt * 5.2, 0, 1);
    const prevX = payload.pos[0], prevY = payload.pos[1], prevZ = payload.pos[2];
    payload.pos[0] += (carrierPos[0] + carrierForward[0] * towDist - payload.pos[0]) * blend;
    payload.pos[1] += (carrierPos[1] + carrierForward[1] * towDist - payload.pos[1]) * blend;
    payload.pos[2] += (carrierPos[2] + carrierForward[2] * towDist - payload.pos[2]) * blend;
    const invDt = stepDt > 1e-4 ? 1 / stepDt : 0;
    payload.vel = [(payload.pos[0] - prevX) * invDt, (payload.pos[1] - prevY) * invDt, (payload.pos[2] - prevZ) * invDt];
    if (payload.unstable && Math.hypot(...payload.vel) > 16.0) {
      payload.instability = clamp((payload.instability || 0) + stepDt * 0.08, 0, 1);
    }
    return { detonated: false, launched: false };
  }
  if (payload.thrown) {
    payload.pos[0] += (payload.vel?.[0] || 0) * stepDt;
    payload.pos[1] += (payload.vel?.[1] || 0) * stepDt;
    payload.pos[2] += (payload.vel?.[2] || 0) * stepDt;
    const drag = Math.max(0, 1 - stepDt * 0.5);
    payload.vel[0] *= drag;
    payload.vel[1] *= drag;
    payload.vel[2] *= drag;
    payload.flightAge = (payload.flightAge || 0) + stepDt;
    if (payload.flightAge >= 2.2) {
      payload.alive = false;
      return { detonated: true, launched: false };
    }
  }
  return { detonated: false, launched: false };
}

export function computeCrossTetherBonus(players, targetId) {
  if (!Array.isArray(players) || !targetId) {
    return { active: false, tetherCount: 0, staggerMult: 1.0, damageMult: 1.0, bonusResonancePerSec: 0 };
  }
  let count = 0;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (p?.alive && p.tether?.active && p.tether.targetType === 'entity' && p.tether.targetId === targetId) count++;
  }
  if (count < 2) return { active: false, tetherCount: count, staggerMult: 1.0, damageMult: 1.0, bonusResonancePerSec: 0 };
  return { active: true, tetherCount: count, staggerMult: 1.0 + 0.55 * (count - 1), damageMult: 1.0 + 0.25 * (count - 1), bonusResonancePerSec: 22 * (count - 1) };
}

export function addOverdriveCharge(player, rawAmount, augMods = null) {
  if (!player || !player.alive || (player.overdriveTimer || 0) > 0) return 0;
  const gain = Math.max(0, rawAmount || 0) * (augMods?.overdriveGainMult || 1.0);
  const prev = player.overdriveCharge || 0;
  player.overdriveCharge = clamp(prev + gain, 0, OVERDRIVE_MAX_CHARGE);
  return player.overdriveCharge - prev;
}

export function tryActivateOverdrive(player, augMods = null, v12Mods = null) {
  if (!player || !player.alive || (player.overdriveCharge || 0) < OVERDRIVE_MAX_CHARGE || (player.overdriveTimer || 0) > 0) return null;
  const spec = OVERDRIVE_SURGES[player.frameId] || OVERDRIVE_SURGES.breaker;
  const durationSec = spec.durationSec + (augMods?.overdriveDurationBonus || 0) + (v12Mods?.overdriveDurationBonus || 0);
  player.overdriveCharge = 0;
  player.overdriveTimer = durationSec;
  player.overdriveId = spec.id;
  const shieldHp = (spec.shieldHp || 0) + (v12Mods?.overdriveShieldBonus || 0);
  if (shieldHp > 0) player.overdriveShieldHp = shieldHp;
  return { id: spec.id, name: spec.name, frameId: spec.frameId, durationSec };
}

export function getOverdriveEffects(player) {
  if (!player || !(player.overdriveTimer > 0)) {
    return { active: false, fireRateMult: 1.0, damageMult: 1.0, speedMult: 1.0, damageReduction: 0, freePrimaryCap: false, flankCritMult: 1.0, permanentGraze: false, boostCdMult: 1.0, auraRadiusM: 0, auraDps: 0, auraResPerSec: 0 };
  }
  const s = OVERDRIVE_SURGES[player.frameId] || OVERDRIVE_SURGES.breaker;
  return {
    active: true, id: s.id, fireRateMult: s.fireRateMult || 1.0, damageMult: s.damageMult || 1.0,
    speedMult: s.speedMult || 1.0, damageReduction: s.damageReduction || 0, freePrimaryCap: !!s.freePrimaryCap,
    flankCritMult: s.flankCritMult || 1.0, permanentGraze: !!s.permanentGraze, boostCdMult: s.boostCdMult || 1.0,
    auraRadiusM: s.auraRadiusM || 0, auraDps: s.auraDps || 0, auraResPerSec: s.auraResPerSec || 0,
  };
}
