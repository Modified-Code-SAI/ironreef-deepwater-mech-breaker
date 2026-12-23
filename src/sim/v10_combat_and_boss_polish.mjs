// Ironreef v10.0: Combat Polish, Hitbox Asymmetry, Poise Escalation, Ballistic Cover,
// Dead Slot-C Frame Modules, Synergy Completion & Boss Anti-Cheese Rules.
// Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';
import { segmentSphereHit } from './combat.mjs';
import { damageDestructiblePillar, detonateTowableReactorCore } from './v5_dynamic_events.mjs';

export const PLAYER_HURTBOX_SCALE = 0.85;
export const PLAYER_SHOT_GENEROSITY = 1.15;
export const POISE_ESCALATION_STEP = 1.25;
export const POISE_MAX_MULT = 2.0;
export const PARRY_WHIFF_FIRE_LOCK_SEC = 0.18;
export const MAX_MULTIPLICATIVE_BUCKETS = 4;

export function getEffectiveHitRadius(target, projectileTeam) {
  const base = target?.radiusM || 1.65;
  if (target?.kind === 'player' && projectileTeam !== target.team) {
    return base * PLAYER_HURTBOX_SCALE;
  }
  if (target?.kind === 'enemy' && (projectileTeam === 'alpha' || projectileTeam === 'bravo')) {
    return base * PLAYER_SHOT_GENEROSITY;
  }
  return base;
}

export function escalateEntityPoise(entity) {
  if (!entity) return;
  if (entity.kind !== 'enemy') return;
  const isBossOrElite = Boolean(
    entity.isElite || entity.archetype === 'kraken_core' || entity.archetype === 'charybdis_leviathan'
  );
  if (!isBossOrElite) return;
  if (!Number.isFinite(entity._baseMaxResonance)) {
    entity._baseMaxResonance = entity.maxResonance || 100;
  }
  const next = Math.min(entity._baseMaxResonance * POISE_MAX_MULT, (entity.maxResonance || entity._baseMaxResonance) * POISE_ESCALATION_STEP);
  entity.maxResonance = Math.round(next);
}

/**
 * Cap independent multiplicative damage buckets to <= 4 by folding additive weapon/curse/winch bonuses.
 */
export function computeCappedDamageMultiplier({
  additivePrimaryBonus = 0,
  winchBonus = 0,
  curseBonus = 0,
  overdriveMult = 1.0,
  directCoreMult = 1.0,
  flankOrWeakMult = 1.0,
} = {}) {
  const clampedCurse = clamp(curseBonus, 0, 0.72);
  const bucketA = clamp(1.0 + additivePrimaryBonus + winchBonus + clampedCurse, 0.5, 3.2);
  const bucketB = clamp(overdriveMult, 1.0, 1.6);
  const bucketC = clamp(directCoreMult, 1.0, 3.2);
  const bucketD = clamp(flankOrWeakMult, 1.0, 2.0);
  return bucketA * bucketB * bucketC * bucketD;
}

/**
 * Swept-segment ballistic cover collision against destructible coral pillars, towable reactor cores,
 * and solid landmark colliders (>= 4.5m). Returns { blocked, kind, id, pos } or null.
 */
export function checkProjectileCoverHit(state, pr) {
  if (!state || !pr || !pr.prevPos || !pr.pos) return null;
  const p0 = pr.prevPos;
  const p1 = pr.pos;
  const prRad = pr.radius || 0.35;

  // 1. Destructible Coral Pillars -> shatter into stealth silt clouds!
  const pillars = state.v5Events?.destructiblePillars;
  if (Array.isArray(pillars)) {
    for (let i = 0; i < pillars.length; i++) {
      const pil = pillars[i];
      if (!pil || !pil.alive || !pil.pos) continue;
      const t = segmentSphereHit(p0, p1, pil.pos, (pil.radiusM || 3.4) + prRad);
      if (t >= 0) {
        const res = damageDestructiblePillar(state, pil.id, pr.damage || 30, pr.ownerId || null);
        return { blocked: true, kind: 'pillar', id: pil.id, shattered: res.shattered, pos: [...pil.pos] };
      }
    }
  }

  // 2. Unstable Towable Reactor Cores -> shoot to detonate!
  const cores = state.v5Events?.reactorCores;
  if (Array.isArray(cores)) {
    for (let i = 0; i < cores.length; i++) {
      const core = cores[i];
      if (!core || !core.alive || !core.pos) continue;
      const t = segmentSphereHit(p0, p1, core.pos, (core.radiusM || 2.1) + prRad);
      if (t >= 0) {
        detonateTowableReactorCore(state, core.id, pr.team || 'alpha', pr.ownerId || null);
        return { blocked: true, kind: 'reactor_core', id: core.id, pos: [...core.pos] };
      }
    }
  }

  // 3. Solid Landmark Colliders (skip very small scatter so shots aren't swallowed unfairly)
  const cols = state.landmarkColliders;
  if (Array.isArray(cols)) {
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c || !c.pos || (c.radiusM || 0) < 4.5) continue;
      // Do not block a shooter sitting inside/grazing the edge of their own cover
      const dx0 = p0[0] - c.pos[0];
      const dy0 = p0[1] - c.pos[1];
      const dz0 = p0[2] - c.pos[2];
      if (dx0 * dx0 + dy0 * dy0 + dz0 * dz0 <= (c.radiusM + 0.6) * (c.radiusM + 0.6)) continue;
      const t = segmentSphereHit(p0, p1, c.pos, c.radiusM * 0.85 + prRad * 0.5);
      if (t >= 0) {
        return {
          blocked: true,
          kind: 'landmark',
          id: c.id || `col_${i}`,
          pos: [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t],
        };
      }
    }
  }
  return null;
}

/**
 * Slot-C Frame Module & Synergy hooks executed inside combat events.
 */
export function applySlotCModuleEffectsOnAction(player, actionKind, target = null, extras = {}) {
  const mods = player?.equippedMods;
  if (!Array.isArray(mods) || mods.length === 0) return null;
  if (actionKind === 'boost' && mods.includes('breaker_sonic_ram')) {
    return { kind: 'sonic_ram_ready', radiusM: 6.5, damage: 42, resonance: 30 };
  }
  if (actionKind === 'mortar' && mods.includes('goliath_magma_mortar')) {
    return { kind: 'magma_mortar', burnDuration: 4.0, burnDps: 26, bonusRadiusM: 3.0 };
  }
  if (actionKind === 'harpoon' && mods.includes('specter_phantom_reel')) {
    player.boostCooldown = Math.max(0, (player.boostCooldown || 0) - 0.5);
    return { kind: 'phantom_reel', rangeBonusM: 18, cdRefundFrac: 0.25 };
  }
  return null;
}

export function applySynergyPostHitEffects({ attacker, target, res, augMods, maxCap = 120 }) {
  if (!attacker || !res?.applied || !augMods) return;
  // shatter_winch: +20 capacitor refund on stagger shatter
  if (res.staggeredNow && augMods.staggerShatterCapRefund > 0) {
    attacker.capacitor = clamp((attacker.capacitor || 0) + augMods.staggerShatterCapRefund, 0, maxCap);
  }
  // acoustic_predator: 35% sonar cooldown refund on sonar-tagged kill
  if (res.killed && target?.sonarTaggedTimer > 0 && augMods.sonarKillCdRefundFrac > 0) {
    attacker.sonarCooldown = Math.max(0, (attacker.sonarCooldown || 0) * (1 - augMods.sonarKillCdRefundFrac));
  }
}

export function applySynergyOnBreachRip(attacker, augMods) {
  if (!attacker || !augMods) return;
  // abyssal_leech: ANY Breach Rip extends active Overdrive Surge
  if (attacker.overdriveTimer > 0 && augMods.breachOverdriveExtendSec > 0) {
    attacker.overdriveTimer += augMods.breachOverdriveExtendSec;
  }
}

/**
 * Enhanced Kraken-Core laser grid check with angled sweep tilt in Phase 2/3 so
 * hovering 8m directly above Kraken no longer trivializes the fight.
 */
export function checkKrakenTiltedLaserHit(boss, playerPos, playerRadius = 1.65) {
  if (!boss || !boss.alive || !(boss.laserActiveTimer > 0) || !playerPos) return false;
  const dx = playerPos[0] - boss.pos[0];
  const dy = playerPos[1] - boss.pos[1];
  const dz = playerPos[2] - boss.pos[2];
  const radial = Math.hypot(dx, dz);
  if (radial < boss.radiusM * 0.6 || radial > 92.0) return false;
  const ang = boss.laserAngle || 0;
  // Phase 3 adds gentle ±12 deg vertical beam oscillation; horizontal band remains fair to read/dodge.
  const tiltY = boss.phase >= 3 ? Math.sin(ang * 1.3) * 0.21 * radial : 0;
  if (Math.abs(dy - tiltY) > 4.6 + playerRadius) return false;
  return Math.abs(-dx * Math.sin(ang) + dz * Math.cos(ang)) <= 2.2 + playerRadius;
}

/**
 * Real bite/ram contact hitbox for Charybdis Leviathan during telegraphed charge passes.
 */
export function checkCharybdisChargeBite(boss, player, dt = 1 / 60) {
  if (!boss || !boss.alive || !player || !player.alive) return null;
  if (boss.animState !== 'charge') return null;
  boss._biteHitCooldown = Math.max(0, (boss._biteHitCooldown || 0) - dt);
  if (boss._biteHitCooldown > 0) return null;
  const dx = player.pos[0] - boss.pos[0];
  const dy = player.pos[1] - boss.pos[1];
  const dz = player.pos[2] - boss.pos[2];
  const dist = Math.hypot(dx, dy, dz);
  const hitR = (boss.radiusM || 8.5) + (player.radiusM || 1.65) * PLAYER_HURTBOX_SCALE + 1.8;
  if (dist > hitR) return null;
  boss._biteHitCooldown = 0.85;
  const inv = dist > 1e-4 ? 1 / dist : 1;
  return {
    damage: boss.phase >= 3 ? 68 : 52,
    resonance: 26,
    hitDir: [dx * inv, dy * inv, dz * inv],
    knockback: 22.0,
    telegraphType: 'parryable',
  };
}
