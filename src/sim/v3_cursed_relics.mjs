// Pure deterministic v3.0 Cursed Relic System (1.0x -> 6.0x Carry Curses & Parry/Breach Synergies).
// Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';

export const CURSED_RELIC_TIERS = Object.freeze({
  shallow_core: Object.freeze({
    id: 'shallow_core', label: 'Shallow Core', tier: 1, multiplier: 1.0, baseValue: 220,
    curseStacks: 1, acousticHeatBonus: 0.25, capacitorDrag: 0.08, eliteAggroBonus: 0.18,
    minDepthM: 0, maxDepthM: 125, colorHex: '#22D3EE',
  }),
  twilight_relic: Object.freeze({
    id: 'twilight_relic', label: 'Twilight Relic', tier: 2, multiplier: 2.5, baseValue: 220,
    curseStacks: 2, acousticHeatBonus: 0.35, capacitorDrag: 0.10, eliteAggroBonus: 0.32,
    minDepthM: 125, maxDepthM: 285, colorHex: '#F59E0B',
  }),
  abyssal_heart: Object.freeze({
    id: 'abyssal_heart', label: 'Abyssal Heart', tier: 3, multiplier: 4.0, baseValue: 220,
    curseStacks: 3, acousticHeatBonus: 0.45, capacitorDrag: 0.12, eliteAggroBonus: 0.46,
    minDepthM: 285, maxDepthM: 390, colorHex: '#FB7185',
  }),
  hadal_singularity: Object.freeze({
    id: 'hadal_singularity', label: 'Hadal Singularity', tier: 4, multiplier: 6.0, baseValue: 220,
    curseStacks: 4, acousticHeatBonus: 0.55, capacitorDrag: 0.15, eliteAggroBonus: 0.62,
    minDepthM: 390, maxDepthM: 1200, colorHex: '#E879F9',
  }),
});

export const CURSED_RELIC_TIER_ORDER = Object.freeze([
  'shallow_core', 'twilight_relic', 'abyssal_heart', 'hadal_singularity',
]);

export const MAX_CURSE_STACKS = 12;

export function resolveCursedRelicTier(tierId) {
  if (tierId && CURSED_RELIC_TIERS[tierId]) return CURSED_RELIC_TIERS[tierId];
  if (tierId === 'hadal_artifact') return CURSED_RELIC_TIERS.abyssal_heart;
  return CURSED_RELIC_TIERS.shallow_core;
}

export function getCursedRelicTierForDepth(depthM = 0) {
  const d = Math.abs(Number(depthM) || 0);
  if (d >= CURSED_RELIC_TIERS.hadal_singularity.minDepthM) return CURSED_RELIC_TIERS.hadal_singularity;
  if (d >= CURSED_RELIC_TIERS.abyssal_heart.minDepthM) return CURSED_RELIC_TIERS.abyssal_heart;
  if (d >= CURSED_RELIC_TIERS.twilight_relic.minDepthM) return CURSED_RELIC_TIERS.twilight_relic;
  return CURSED_RELIC_TIERS.shallow_core;
}

export function computeCursedRelicSalvageValue(tierId, { escalationStage = 1, shelfRelicMult = 1.0, augMods = null } = {}) {
  const spec = resolveCursedRelicTier(tierId);
  const stageBonus = 1.0 + Math.max(0, (escalationStage || 1) - 1) * 0.12;
  const shelfScale = Math.max(1.0, Number(shelfRelicMult) || 1.0);
  const augMult = 1.0 + (augMods?.extractionMultBonus || 0);
  return Math.round(spec.baseValue * spec.multiplier * stageBonus * shelfScale * augMult);
}

/**
 * Compute active Curse drawbacks (acoustic heat beacon, capacitor drag, Elite aggro)
 * and Combat Synergy payoffs (Parry Resonance burst, Breach Rip Capacitor siphon) for a player.
 */
export function computePlayerCurseModifiers(player) {
  const carried = Array.isArray(player?.cursedRelics) ? player.cursedRelics : [];
  const augList = Array.isArray(player?.augments) ? player.augments : [];
  let totalStacks = 0, maxHeatBonus = 0, maxCapDrag = 0, maxEliteAggro = 0, highestSpec = null;

  for (let i = 0; i < carried.length; i++) {
    const entry = carried[i];
    if (!entry) continue;
    const spec = resolveCursedRelicTier(typeof entry === 'string' ? entry : entry.tierId || entry.id);
    totalStacks += spec.curseStacks;
    if (spec.acousticHeatBonus > maxHeatBonus) maxHeatBonus = spec.acousticHeatBonus;
    if (spec.capacitorDrag > maxCapDrag) maxCapDrag = spec.capacitorDrag;
    if (spec.eliteAggroBonus > maxEliteAggro) maxEliteAggro = spec.eliteAggroBonus;
    if (!highestSpec || spec.multiplier > highestSpec.multiplier) highestSpec = spec;
  }

  if (carried.length === 0 && (player?.curseStacks || 0) > 0) {
    totalStacks = clamp(Math.round(player.curseStacks), 0, MAX_CURSE_STACKS);
    highestSpec = totalStacks >= 4 ? CURSED_RELIC_TIERS.hadal_singularity
      : totalStacks === 3 ? CURSED_RELIC_TIERS.abyssal_heart
      : totalStacks === 2 ? CURSED_RELIC_TIERS.twilight_relic : CURSED_RELIC_TIERS.shallow_core;
    maxHeatBonus = highestSpec.acousticHeatBonus;
    maxCapDrag = highestSpec.capacitorDrag;
    maxEliteAggro = highestSpec.eliteAggroBonus;
  }

  const curseStacks = clamp(totalStacks, 0, MAX_CURSE_STACKS);
  if (curseStacks <= 0) {
    return {
      isCursed: false, relicCount: 0, curseStacks: 0, highestTierId: null, highestMultiplier: 1.0,
      acousticHeatBonus: 0, acousticHeatMult: 1.0, capacitorDrag: 0, capacitorRegenMult: 1.0,
      eliteAggroBonus: 0, eliteAggroMult: 1.0, parryResonanceBonus: 0, breachRipCapSiphon: 0,
      breachRipOverdriveBonus: 0, synergyAugmentActive: false,
    };
  }

  const extra = Math.max(0, carried.length - 1);
  const acousticHeatBonus = Math.round(clamp(maxHeatBonus + extra * 0.06, 0.25, 0.75) * 1000) / 1000;
  const capacitorDrag = Math.round(clamp(maxCapDrag + extra * 0.02, 0.08, 0.22) * 1000) / 1000;
  const eliteAggroBonus = Math.round(clamp(maxEliteAggro + extra * 0.10, 0.18, 0.90) * 1000) / 1000;

  const hasParryAug = augList.includes('overcharged_parry') || augList.includes('hadal_resonance_lance');
  const hasBreachAug = augList.includes('twin_harpoon_capacitor') || augList.includes('relic_siphon_winch');
  return {
    isCursed: true,
    relicCount: Math.max(carried.length, 1),
    curseStacks,
    highestTierId: highestSpec ? highestSpec.id : 'shallow_core',
    highestMultiplier: highestSpec ? highestSpec.multiplier : 1.0,
    acousticHeatBonus,
    acousticHeatMult: Math.round((1.0 + acousticHeatBonus) * 1000) / 1000,
    capacitorDrag,
    capacitorRegenMult: Math.round((1.0 - capacitorDrag) * 1000) / 1000,
    eliteAggroBonus,
    eliteAggroMult: Math.round((1.0 + eliteAggroBonus) * 1000) / 1000,
    parryResonanceBonus: Math.round(curseStacks * 10 * (hasParryAug ? 1.45 : 1.0)),
    breachRipCapSiphon: Math.round(curseStacks * 7.5 * (hasBreachAug ? 1.4 : 1.0)),
    breachRipOverdriveBonus: Math.round(curseStacks * 4),
    synergyAugmentActive: hasParryAug || hasBreachAug,
  };
}

export function attachCursedRelicToPlayer(player, relic) {
  if (!player || !relic) return computePlayerCurseModifiers(player);
  if (!Array.isArray(player.cursedRelics)) player.cursedRelics = [];
  const spec = resolveCursedRelicTier(relic.cursedTierId || relic.tierId || 'shallow_core');
  player.cursedRelics.push({
    id: relic.id || `cr_${player.cursedRelics.length + 1}`,
    tierId: spec.id, multiplier: spec.multiplier, curseStacks: spec.curseStacks,
    value: relic.value || Math.round(spec.baseValue * spec.multiplier),
  });
  const mods = computePlayerCurseModifiers(player);
  player.curseStacks = mods.curseStacks;
  player.curseHeatMult = mods.acousticHeatMult;
  player.curseAggroMult = mods.eliteAggroMult;
  return mods;
}

export function clearPlayerCursedRelics(player) {
  if (!player) return { clearedCount: 0, clearedStacks: 0 };
  const clearedCount = Array.isArray(player.cursedRelics) ? player.cursedRelics.length : 0;
  const clearedStacks = player.curseStacks || 0;
  player.cursedRelics = [];
  player.curseStacks = 0;
  player.curseHeatMult = 1.0;
  player.curseAggroMult = 1.0;
  return { clearedCount, clearedStacks };
}

/**
 * Convert carried Curse Stacks into combat synergies:
 * - 'parry' / 'counter_pulse_parry' -> bonus Resonance burst onto attacker (+stagger overload check)
 * - 'breach_rip_kill' / 'breach_rip' -> Capacitor siphon + Overdrive surge on Harpoon Breach Rip kills
 */
export function applyCursedRelicSynergy(player, eventType, ctx = {}) {
  const mods = computePlayerCurseModifiers(player);
  if (!mods.isCursed) {
    return { triggered: false, eventType, curseStacks: 0, bonusResonance: 0, staggeredNow: false, capacitorSiphoned: 0, overdriveGain: 0, bonusHeal: 0 };
  }

  const kind = String(eventType || '').toLowerCase();
  if (kind === 'parry' || kind === 'counter_pulse_parry' || kind === 'parry_success') {
    const bonusResonance = mods.parryResonanceBonus;
    let staggeredNow = false;
    if (ctx.parryResult && typeof ctx.parryResult.resonanceBurst === 'number') {
      ctx.parryResult.resonanceBurst += bonusResonance;
    }
    const target = ctx.target || ctx.attacker || null;
    if (target && target.alive && ctx.applyToTarget !== false && target.staggerTimer <= 0) {
      target.resonance = clamp((target.resonance || 0) + bonusResonance, 0, target.maxResonance || 100);
      if (target.resonance >= (target.maxResonance || 100)) {
        target.staggerTimer = 3.5;
        target.resonance = 0;
        staggeredNow = true;
      }
    }
    const odGain = Math.round(mods.curseStacks * 3);
    if (typeof player.overdriveCharge === 'number' && !(player.overdriveTimer > 0)) {
      player.overdriveCharge = clamp(player.overdriveCharge + odGain, 0, 100);
    }
    return { triggered: true, eventType: 'parry', curseStacks: mods.curseStacks, bonusResonance, staggeredNow, capacitorSiphoned: 0, overdriveGain: odGain, bonusHeal: 0 };
  }

  if (kind === 'breach_rip_kill' || kind === 'harpoon_breach_kill' || kind === 'breach_rip') {
    const isKill = kind === 'breach_rip_kill' || kind === 'harpoon_breach_kill' || ctx.killed === true;
    const scale = isKill ? 1.0 : 0.45;
    const baseCap = player.frameId === 'goliath' ? 115 : player.frameId === 'specter' ? 110 : 100;
    const maxCap = ctx.maxCap || (player.maxCapacitor || baseCap) + (ctx.augMods?.maxCapBonus || 0);
    const siphonAmount = Math.round(mods.breachRipCapSiphon * scale);
    let actualSiphoned = siphonAmount;
    if (typeof player.capacitor === 'number') {
      const before = player.capacitor;
      player.capacitor = clamp(before + siphonAmount, 0, maxCap);
      actualSiphoned = Math.round((player.capacitor - before) * 100) / 100;
    }
    const odGain = Math.round(mods.breachRipOverdriveBonus * scale);
    if (typeof player.overdriveCharge === 'number' && !(player.overdriveTimer > 0)) {
      player.overdriveCharge = clamp(player.overdriveCharge + odGain, 0, 100);
    }
    const bonusHeal = isKill && mods.synergyAugmentActive ? Math.round(mods.curseStacks * 14) : 0;
    if (bonusHeal > 0 && typeof player.hp === 'number' && typeof player.maxHp === 'number') {
      player.hp = clamp(player.hp + bonusHeal, 1, player.maxHp);
    }
    return {
      triggered: true, eventType: isKill ? 'breach_rip_kill' : 'breach_rip', curseStacks: mods.curseStacks,
      bonusResonance: 0, staggeredNow: false, capacitorSiphoned: siphonAmount, appliedCapacitorGain: actualSiphoned,
      overdriveGain: odGain, bonusHeal,
    };
  }

  return { triggered: false, eventType, curseStacks: mods.curseStacks, bonusResonance: 0, staggeredNow: false, capacitorSiphoned: 0, overdriveGain: 0, bonusHeal: 0 };
}
