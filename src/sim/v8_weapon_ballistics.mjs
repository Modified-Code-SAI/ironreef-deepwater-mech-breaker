// Pure deterministic v8.0 Underwater Weapon Ballistics, Swappable Arsenal,
// Barrel Heat / [R] Thermal Steam-Vent Flush, Recoil Kickback & 2-Stage Torpedo Physics.
// Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';

export const V8_PRIMARY_WEAPONS = Object.freeze({
  twin_autocannon: Object.freeze({
    id: 'twin_autocannon',
    slot: 'primary',
    label: 'TWIN AUTOCANNON',
    shortDesc: 'Supercavitating dual darts with low recoil and steady cooling.',
    projectileType: 'cavitation_bolt',
    speedMps: 118,
    minSpeedMps: 42,
    dragK: 0.0042,
    damage: 36,
    resonance: 11,
    cooldownSec: 0.16,
    rangeM: 175,
    heatPerShot: 8.5,
    recoilMps: 0.42,
    pierceShieldFactor: 0.0,
    flankCritMult: 1.0,
    burstCount: 1,
    unlockByDefault: true,
    unlockMissionId: null,
    stats: Object.freeze({ damage: 64, cooling: 76, stagger: 58, velocity: 78 }),
  }),
  thermal_plasma_lance: Object.freeze({
    id: 'thermal_plasma_lance',
    slot: 'primary',
    label: 'THERMAL PLASMA LANCE',
    shortDesc: 'Superheated slugs piercing 70% frontal shields with slag burn.',
    projectileType: 'plasma_lance',
    speedMps: 86,
    minSpeedMps: 38,
    dragK: 0.0028,
    damage: 78,
    resonance: 20,
    cooldownSec: 0.36,
    rangeM: 155,
    heatPerShot: 15.0,
    recoilMps: 0.92,
    pierceShieldFactor: 0.70,
    flankCritMult: 1.0,
    burnDuration: 3.5,
    burnDps: 24,
    burstCount: 1,
    unlockByDefault: false,
    unlockMissionId: 'm2_echoes_kelp',
    stats: Object.freeze({ damage: 90, cooling: 52, stagger: 76, velocity: 56 }),
  }),
  rail_flechette: Object.freeze({
    id: 'rail_flechette',
    slot: 'primary',
    label: 'RAIL-FLECHETTE CARBINE',
    shortDesc: 'Hypersonic 3-round needle burst dealing 1.5x flank/node crits.',
    projectileType: 'rail_flechette',
    speedMps: 148,
    minSpeedMps: 68,
    dragK: 0.0022,
    damage: 34,
    resonance: 12,
    cooldownSec: 0.44,
    rangeM: 210,
    heatPerShot: 11.5,
    recoilMps: 0.56,
    pierceShieldFactor: 0.25,
    flankCritMult: 1.5,
    burstCount: 3,
    unlockByDefault: false,
    unlockMissionId: 'm4_shatter_containment',
    stats: Object.freeze({ damage: 82, cooling: 68, stagger: 64, velocity: 98 }),
  }),
});

export const V8_ORDNANCE_WEAPONS = Object.freeze({
  acoustic_torpedo: Object.freeze({
    id: 'acoustic_torpedo',
    slot: 'ordnance',
    label: 'ACOUSTIC TORPEDO',
    shortDesc: '2-stage cold-launch drop into igniting homing blast (11m AoE).',
    projectileType: 'torpedo',
    coldLaunchSec: 0.24,
    coldSpeedMps: 20,
    speedMps: 58,
    dragK: 0.0012,
    gravityY: 0,
    homingTurnRate: 2.8,
    splashRadiusM: 11.0,
    damage: 145,
    resonance: 42,
    cooldownSec: 5.0,
    count: 2,
    recoilMps: 1.15,
    unlockByDefault: true,
    unlockMissionId: null,
    stats: Object.freeze({ damage: 84, blast: 72, homing: 92, reload: 74 }),
  }),
  depth_charge_mortar: Object.freeze({
    id: 'depth_charge_mortar',
    slot: 'ordnance',
    label: 'DEPTH-CHARGE MORTAR',
    shortDesc: '3-drum sinking ballistic lob with concussive 15m shockwave.',
    projectileType: 'depth_mortar',
    coldLaunchSec: 0,
    coldSpeedMps: 36,
    speedMps: 42,
    dragK: 0.0036,
    gravityY: 9.2,
    homingTurnRate: 0,
    splashRadiusM: 15.0,
    damage: 165,
    resonance: 54,
    cooldownSec: 5.8,
    count: 3,
    recoilMps: 1.45,
    unlockByDefault: false,
    unlockMissionId: 'm5_basalt_shear',
    stats: Object.freeze({ damage: 96, blast: 96, homing: 15, reload: 60 }),
  }),
  emp_shock_mine: Object.freeze({
    id: 'emp_shock_mine',
    slot: 'ordnance',
    label: 'EMP SHOCK-MINE',
    shortDesc: 'Disruptor warhead disabling shields and jamming locks (12m AoE).',
    projectileType: 'emp_torpedo',
    coldLaunchSec: 0.16,
    coldSpeedMps: 26,
    speedMps: 68,
    dragK: 0.0052,
    gravityY: 0,
    homingTurnRate: 2.2,
    splashRadiusM: 12.0,
    damage: 108,
    resonance: 58,
    cooldownSec: 5.2,
    count: 2,
    recoilMps: 0.85,
    empJamSec: 4.0,
    unlockByDefault: false,
    unlockMissionId: 'm3_sunken_dreadnought',
    stats: Object.freeze({ damage: 64, blast: 82, homing: 78, reload: 70 }),
  }),
});

export const FRAME_DEFAULT_WEAPONS = Object.freeze({
  breaker: Object.freeze({ primary: 'twin_autocannon', ordnance: 'acoustic_torpedo' }),
  goliath: Object.freeze({ primary: 'thermal_plasma_lance', ordnance: 'depth_charge_mortar' }),
  specter: Object.freeze({ primary: 'rail_flechette', ordnance: 'emp_shock_mine' }),
});

export const OVERHEAT_LOCKOUT_SEC = 1.8;
export const STEAM_VENT_DURATION_SEC = 0.45;
export const STEAM_VENT_HEAT_DUMP = 65.0;
export const STEAM_VENT_MIN_HEAT = 20.0;
export const STEAM_VENT_RADIUS_M = 9.5;

export function resolvePlayerWeapons(player) {
  const defs = FRAME_DEFAULT_WEAPONS[player?.frameId] || FRAME_DEFAULT_WEAPONS.breaker;
  const pId = player?.equippedPrimaryId || defs.primary;
  const oId = player?.equippedOrdnanceId || defs.ordnance;
  return {
    primary: V8_PRIMARY_WEAPONS[pId] || V8_PRIMARY_WEAPONS[defs.primary],
    ordnance: V8_ORDNANCE_WEAPONS[oId] || V8_ORDNANCE_WEAPONS[defs.ordnance],
  };
}

export function applyWeaponRecoilImpulse(player, aimDir, recoilMps = 0.4) {
  if (!player || !Array.isArray(player.vel) || !Array.isArray(aimDir)) return 0;
  const mag = Math.max(0, Number(recoilMps) || 0);
  if (mag <= 1e-4) return 0;
  const mitigation = player.magLocked ? 0.22 : player.locomotionMode === 'seafloor_walk' ? 0.35 : 1.0;
  const eff = mag * mitigation;
  player.vel[0] -= aimDir[0] * eff;
  player.vel[1] -= aimDir[1] * eff;
  player.vel[2] -= aimDir[2] * eff;
  return eff;
}

export function addWeaponHeat(player, amount = 8.5) {
  if (!player) return 0;
  const cur = Number.isFinite(player.weaponHeat) ? player.weaponHeat : 0;
  const next = clamp(cur + Math.max(0, amount), 0, 100);
  player.weaponHeat = next;
  if (next >= 100 && !(player.overheatedTimer > 0)) {
    player.overheatedTimer = OVERHEAT_LOCKOUT_SEC;
  }
  return next;
}

/**
 * Step weapon barrel heat cooling, overheat lockout, and [R] Thermal Steam-Vent Flush.
 */
export function stepWeaponHeatAndVent(player, control, dt = 1 / 60) {
  if (!player) return { steamVentTriggered: false, overheated: false };
  const safeDt = Math.max(0, Math.min(0.05, Number(dt) || 1 / 60));
  if (!Number.isFinite(player.weaponHeat)) player.weaponHeat = 0;
  if (!Number.isFinite(player.overheatedTimer)) player.overheatedTimer = 0;
  if (!Number.isFinite(player.steamVentTimer)) player.steamVentTimer = 0;

  let steamVentTriggered = false;
  if (control?.steamVent && player.weaponHeat >= STEAM_VENT_MIN_HEAT && player.steamVentTimer <= 0) {
    player.steamVentTimer = STEAM_VENT_DURATION_SEC;
    player.overheatedTimer = 0;
    player.weaponHeat = Math.max(0, player.weaponHeat - STEAM_VENT_HEAT_DUMP);
    steamVentTriggered = true;
  }

  if (player.steamVentTimer > 0) {
    player.steamVentTimer = Math.max(0, player.steamVentTimer - safeDt);
  }
  if (player.overheatedTimer > 0) {
    player.overheatedTimer = Math.max(0, player.overheatedTimer - safeDt);
  }

  const spd = Array.isArray(player.vel) ? Math.hypot(player.vel[0], player.vel[1], player.vel[2]) : 0;
  const flowCooling = clamp(spd * 0.55, 0, 10.0);
  const coolRate = (player.overheatedTimer > 0 ? 28.0 : 16.0) + flowCooling;
  player.weaponHeat = Math.max(0, player.weaponHeat - coolRate * safeDt);

  return {
    steamVentTriggered,
    overheated: player.overheatedTimer > 0,
    weaponHeat: player.weaponHeat,
    steamVenting: player.steamVentTimer > 0,
  };
}

/**
 * Step underwater exponential drag, negative-buoyancy sink, and 2-stage torpedo
 * cold-launch ejection -> booster ignition -> turn-rate-limited acoustic homing.
 */
export function stepProjectileUnderwaterPhysics(pr, dt, targets = null) {
  const safeDt = Math.max(0, Math.min(0.05, Number(dt) || 1 / 60));
  let ignitedNow = false;

  // 2-Stage Cold-Launch -> Booster Ignition transition
  if (pr.coldLaunchSec > 0 && pr.stage !== 'ignited') {
    if (pr.age < pr.coldLaunchSec) {
      pr.stage = 'cold_eject';
      pr.vel[1] -= 5.4 * safeDt; // gentle gravity drop clears tube before rocket ignites
    } else {
      pr.stage = 'ignited';
      ignitedNow = true;
      const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      const boostSpd = pr.speed || 58;
      pr.vel[0] = (pr.vel[0] / vLen) * boostSpd;
      pr.vel[1] = (pr.vel[1] / vLen) * boostSpd;
      pr.vel[2] = (pr.vel[2] / vLen) * boostSpd;
    }
  }

  // Gravity arc for Depth-Charge Mortars
  if (pr.gravity) {
    pr.vel[1] -= pr.gravity * safeDt;
  }

  // Acoustic Homing (strictly after ignition if 2-stage)
  const canHome =
    (pr.type === 'torpedo' || pr.type === 'emp_torpedo') &&
    pr.targetId &&
    (!pr.coldLaunchSec || pr.stage === 'ignited') &&
    Array.isArray(targets);
  if (canHome) {
    const target = targets.find((t) => t && t.id === pr.targetId && t.alive);
    if (target) {
      const dx = target.pos[0] - pr.pos[0];
      const dy = target.pos[1] - pr.pos[1];
      const dz = target.pos[2] - pr.pos[2];
      const d = Math.hypot(dx, dy, dz) || 1;
      const spd = pr.speed || 58;
      const turn = clamp((pr.turnRate || 2.8) * safeDt, 0, 1);
      pr.vel[0] += ((dx / d) * spd - pr.vel[0]) * turn;
      pr.vel[1] += ((dy / d) * spd - pr.vel[1]) * turn;
      pr.vel[2] += ((dz / d) * spd - pr.vel[2]) * turn;
      const nv = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      pr.vel[0] = (pr.vel[0] / nv) * spd;
      pr.vel[1] = (pr.vel[1] / nv) * spd;
      pr.vel[2] = (pr.vel[2] / nv) * spd;
    }
  }

  // Hydrodynamic exponential drag (preserves minimum supercavitating floor speed)
  if (pr.dragK > 0) {
    const spd = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]);
    const minSpd = pr.minSpeedMps || 0;
    if (spd > minSpd + 0.01) {
      const decayed = Math.max(minSpd, spd * Math.exp(-pr.dragK * spd * safeDt));
      const scale = decayed / spd;
      pr.vel[0] *= scale;
      pr.vel[1] *= scale;
      pr.vel[2] *= scale;
    }
  }

  pr.pos[0] += pr.vel[0] * safeDt;
  pr.pos[1] += pr.vel[1] * safeDt;
  pr.pos[2] += pr.vel[2] * safeDt;

  return { ignitedNow, stage: pr.stage || 'ballistic' };
}
