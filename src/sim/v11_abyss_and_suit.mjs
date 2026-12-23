// Ironreef v11.0: Suit Pressure Hull Upgrade Tiers & Deep Abyssal World Contracts.
// Zero DOM / Zero Three.js / Zero Math.random().
// Starts generous (Mk I = 350m: Coral Shelf, Kelp Forest & Twilight Dreadnoughts explorable immediately!)
// and gates the ultra-deep abyssal world (350m -> 1,850m+) behind player-driven suit upgrades.

import { clamp } from './prng.mjs';

export const MAX_ABYSS_DEPTH_M = 1850;

export const SUIT_PRESSURE_TIERS = Object.freeze([
  Object.freeze({
    tier: 1,
    id: 'mk1_pelagic',
    label: 'MK I · PELAGIC SHELL',
    ratedDepthM: 350,
    cost: 0,
    zoneUnlock: 'Coral Shelf, Kelp Forest & Dreadnought Graveyard',
  }),
  Object.freeze({
    tier: 2,
    id: 'mk2_titanium',
    label: 'MK II · TITANIUM RIBBING',
    ratedDepthM: 650,
    cost: 450,
    zoneUnlock: 'Midnight Abyssal Chasm & Station Abyss-4',
  }),
  Object.freeze({
    tier: 3,
    id: 'mk3_bathyscaphe',
    label: 'MK III · BATHYSCAPHE COMPOSITE',
    ratedDepthM: 1050,
    cost: 950,
    zoneUnlock: 'Upper Abyssal Trench & Sunken Observatory',
  }),
  Object.freeze({
    tier: 4,
    id: 'mk4_hadal_shell',
    label: 'MK IV · HADAL VOID-SHELL',
    ratedDepthM: 1500,
    cost: 1650,
    zoneUnlock: 'Deep Hadal Trench & Charybdis Sanctum',
  }),
  Object.freeze({
    tier: 5,
    id: 'mk5_sovereign',
    label: 'MK V · ABYSSAL SOVEREIGN CORE',
    ratedDepthM: 2000,
    cost: 2600,
    zoneUnlock: 'Bottom of the World (-1,850m) & 8x Void Relics',
  }),
]);

export function getSuitPressureSpec(tier = 1) {
  const t = clamp(Math.floor(Number(tier) || 1), 1, SUIT_PRESSURE_TIERS.length);
  return SUIT_PRESSURE_TIERS[t - 1];
}

export function getNextSuitPressureSpec(tier = 1) {
  const t = clamp(Math.floor(Number(tier) || 1), 1, SUIT_PRESSURE_TIERS.length);
  if (t >= SUIT_PRESSURE_TIERS.length) return null;
  return SUIT_PRESSURE_TIERS[t];
}

/**
 * Effective suit rated depth combining:
 *  - Suit Pressure Tier (Mk I = 350m -> Mk V = 2000m)
 *  - Frame heavy hull bonus (+100m on Goliath!)
 *  - Frame module / Field Augment crush-depth bonuses
 */
export function computeEffectiveRatedDepthM({
  suitPressureTier = 1,
  frameBonusM = 0,
  campaignBonusM = 0,
  moduleBonusM = 0,
  augmentBonusM = 0,
} = {}) {
  const spec = getSuitPressureSpec(suitPressureTier);
  return Math.round(
    spec.ratedDepthM +
    (Number(frameBonusM) || 0) +
    (Number(campaignBonusM) || 0) +
    (Number(moduleBonusM) || 0) +
    (Number(augmentBonusM) || 0)
  );
}

/**
 * Purchase the next Suit Pressure Hull Upgrade using Salvage Bank credits.
 * Mutates `profile.salvageBank` and updates `suitPressureTier` on profile & optional campaignState.
 */
export function purchaseSuitPressureUpgrade(profile, campaignState = null) {
  if (!profile || typeof profile !== 'object') {
    return { ok: false, reason: 'invalid' };
  }
  const curTier = clamp(
    Math.floor(Number(campaignState?.suitPressureTier ?? profile.suitPressureTier ?? profile.v8Campaign?.suitPressureTier ?? 1)),
    1,
    SUIT_PRESSURE_TIERS.length
  );
  const next = getNextSuitPressureSpec(curTier);
  if (!next) {
    return { ok: false, reason: 'maxed', tier: curTier, ratedDepthM: getSuitPressureSpec(curTier).ratedDepthM };
  }
  const bank = Math.max(0, Number(profile.salvageBank) || 0);
  if (bank < next.cost) {
    return { ok: false, reason: 'funds', cost: next.cost, salvageBank: bank, nextTier: next.tier };
  }
  profile.salvageBank = bank - next.cost;
  profile.suitPressureTier = next.tier;
  if (profile.v8Campaign && typeof profile.v8Campaign === 'object') {
    profile.v8Campaign.suitPressureTier = next.tier;
  }
  if (campaignState && typeof campaignState === 'object') {
    campaignState.suitPressureTier = next.tier;
  }
  return {
    ok: true,
    prevTier: curTier,
    newTier: next.tier,
    tierLabel: next.label,
    ratedDepthM: next.ratedDepthM,
    zoneUnlock: next.zoneUnlock,
    cost: next.cost,
    salvageBank: profile.salvageBank,
  };
}

/**
 * Smooth, dramatic pressure envelope feedback:
 *  - <= ratedDepthM: safe
 *  - ratedDepthM .. +45m: caution band (hull groans & warning banner, gentle ramp above +25m)
 *  - > +45m: crush zone (lethal once excess >= 140m / crushStress >= 1.0)
 */
export function evaluateDepthEnvelope(depthM = 0, ratedDepthM = 350) {
  const d = Math.max(0, Number(depthM) || 0);
  const rated = Math.max(100, Number(ratedDepthM) || 350);
  const excess = d - rated;
  if (excess <= 0) {
    return { zone: 'safe', excessM: 0, crushStress: 0, dps: 0, warning: null };
  }
  if (excess <= 45) {
    const stress = (excess / 45) * 0.25;
    const dps = excess > 25 ? (excess - 25) * 0.45 : 0;
    return {
      zone: 'caution',
      excessM: Math.round(excess),
      crushStress: Math.round(stress * 1000) / 1000,
      dps: Math.round(dps * 10) / 10,
      warning: 'PRESSURE LIMIT — UPGRADE SUIT IN HANGAR',
    };
  }
  const stress = clamp(excess / 140.0, 0.25, 2.0);
  const dps = Math.round((12 + Math.pow(excess - 25, 1.15) * 0.42) * 10) / 10;
  return {
    zone: 'crush',
    excessM: Math.round(excess),
    crushStress: Math.round(stress * 1000) / 1000,
    dps,
    warning: 'CRUSH DEPTH — ASCEND OR UPGRADE SUIT',
  };
}

export function normalizeLegacyBiomeId(id) {
  if (id === 'hydrothermal_trench') return 'abyssal_trench';
  return id || 'coral_shelf';
}

export function normalizeLegacyPoiId(id) {
  if (id === 'poi_black_smoker_oasis') return 'poi_midnight_sanctum';
  if (id === 'poi_charybdis_caldera') return 'poi_hadal_throne';
  return id;
}
