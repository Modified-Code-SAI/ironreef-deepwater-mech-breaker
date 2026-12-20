// Pure deterministic v2.0 Field Augments, Depth-Tier Relics, Push-Your-Luck Escalation,
// and 4P Apex Boss Raid operation specification. Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';
import { V5_EXTRA_AUGMENTS, applySynergyModifiers } from './v5_synergies_and_progression.mjs';

export const AUGMENT_RARITY_TIERS = Object.freeze({
  common: { id: 'common', label: 'COMMON', weightBase: 0.62, colorHex: '#38bdf8' },
  abyssal: { id: 'abyssal', label: 'ABYSSAL', weightBase: 0.28, colorHex: '#f59e0b' },
  relic: { id: 'relic', label: 'RELIC', weightBase: 0.10, colorHex: '#f43f5e' },
});

export const FIELD_AUGMENTS = Object.freeze({
  cryo_cavitation: {
    id: 'cryo_cavitation',
    name: 'Cryo-Cavitation Rounds',
    rarity: 'common',
    summary: '+14% weapon damage & +18% hull resonance stagger.',
    effects: { primaryDamageMult: 0.14, resonanceMult: 0.18 },
  },
  hydro_capacitor_coil: {
    id: 'hydro_capacitor_coil',
    name: 'Hydro-Capacitor Coil',
    rarity: 'common',
    summary: '+22% capacitor recharge & +15 max capacitor.',
    effects: { capRegenMult: 0.22, maxCapBonus: 15 },
  },
  thermocline_stabilizers: {
    id: 'thermocline_stabilizers',
    name: 'Thermocline Stabilizers',
    rarity: 'common',
    summary: '+15% thruster surge & 35% current/vortex resistance.',
    effects: { thrustMult: 0.15, currentResistBonus: 0.35 },
  },
  mag_anchor_braces: {
    id: 'mag_anchor_braces',
    name: 'Mag-Anchor Braces',
    rarity: 'common',
    summary: '+2.5m Mag-Lock anchor range & +25% anchored fire rate.',
    effects: { magLockRangeBonus: 2.5, magLockFireRateMult: 0.25 },
  },
  biolum_tracking: {
    id: 'biolum_tracking',
    name: 'Bioluminescent Tracking',
    rarity: 'common',
    summary: '+35m lock-on range & +2.5s sonar tag duration.',
    effects: { lockRangeBonus: 35, sonarTagBonusSec: 2.5 },
  },
  overcharged_parry: {
    id: 'overcharged_parry',
    name: 'Overcharged Parry Capacitor',
    rarity: 'abyssal',
    summary: '+40% Counter-Pulse deflect damage & +18 Overdrive on deflect.',
    effects: { parryReflectMult: 0.40, parryOverdriveBonus: 18 },
  },
  slingshot_mine_whip: {
    id: 'slingshot_mine_whip',
    name: 'Slingshot Mine-Whip',
    rarity: 'abyssal',
    summary: '+45% Harpoon slam impact & 22m slam shockwave radius.',
    effects: { slamDamageMult: 0.45, slamShockRadiusBonus: 8 },
  },
  relic_siphon_winch: {
    id: 'relic_siphon_winch',
    name: 'Relic Siphon Winch',
    rarity: 'abyssal',
    summary: '+20% Relic/Lift-Bag payout & +30% vault crack speed.',
    effects: { extractionMultBonus: 0.20, vaultSpeedMult: 0.30 },
  },
  brine_coated_plating: {
    id: 'brine_coated_plating',
    name: 'Brine-Coated Plating',
    rarity: 'abyssal',
    summary: '-50% corrosive brine/scald DPS & +120m crush-depth rating.',
    effects: { hazardResist: 0.50, crushDepthBonus: 120 },
  },
  abyssal_overdrive_core: {
    id: 'abyssal_overdrive_core',
    name: 'Abyssal Overdrive Core',
    rarity: 'relic',
    summary: '+35% Overdrive charge gain & +2.5s Overdrive Surge duration.',
    effects: { overdriveGainMult: 0.35, overdriveDurationBonus: 2.5 },
  },
  twin_harpoon_capacitor: {
    id: 'twin_harpoon_capacitor',
    name: 'Twin-Harpoon Capacitor',
    rarity: 'relic',
    summary: '-30% Harpoon cooldown; Breach Rip heals +95 HP & +15 Overdrive.',
    effects: { harpoonCdReduction: 0.30, breachHeal: 95, breachOverdriveBonus: 15 },
  },
  hadal_resonance_lance: {
    id: 'hadal_resonance_lance',
    name: 'Hadal Resonance Lance',
    rarity: 'relic',
    summary: '+22% damage, +20% shield pierce & +0.35x Direct-Core crit.',
    effects: { primaryDamageMult: 0.22, shieldPierceBonus: 0.20, directCoreBonus: 0.35 },
  },
  ...V5_EXTRA_AUGMENTS,
});

export const FIELD_AUGMENT_IDS = Object.freeze(Object.keys(FIELD_AUGMENTS));

export const AUGMENT_DRAFT_THRESHOLDS = Object.freeze([350, 950, 1850, 3000]);

export const DEPTH_RELIC_TIERS = Object.freeze({
  shallow_core: {
    id: 'shallow_core',
    v3TierId: 'shallow_core',
    label: 'Shallow Core',
    tier: 1,
    multiplier: 1.0,
    displayMultiplier: 1.0,
    baseValue: 220,
    minDepthM: 0,
    maxDepthM: 125,
    colorHex: '#22d3ee',
  },
  twilight_relic: {
    id: 'twilight_relic',
    v3TierId: 'twilight_relic',
    label: 'Twilight Relic',
    tier: 2,
    multiplier: 2.5,
    displayMultiplier: 2.5,
    baseValue: 220,
    minDepthM: 125,
    maxDepthM: 310,
    colorHex: '#f59e0b',
  },
  hadal_artifact: {
    id: 'hadal_artifact',
    v3TierId: 'hadal_singularity',
    label: 'Hadal Singularity',
    tier: 3,
    multiplier: 5.0,
    displayMultiplier: 6.0,
    baseValue: 220,
    minDepthM: 310,
    maxDepthM: 1200,
    colorHex: '#f43f5e',
  },
});

export const OP_4_APEX_BOSS_RAID = Object.freeze({
  id: 'op_4_apex_boss_raid',
  code: 'OP 04',
  label: '4P APEX RAID',
  zoneLabel: 'REACTOR BAY & CALDERA',
  mode: 'coop_pve',
  seed: 4409,
  targetSalvage: 4200,
  spawnPos: [64, -182, -210],
  defaultContractId: 'apex_raid_bounty',
  bossRequired: true,
  krakenRequired: true,
  dualBossRaid: true,
  endless: false,
  threatScale: 1.45,
  nextOperationId: 'endless_abyss',
});

export function getDepthRelicTier(depthM = 0) {
  const d = Math.max(0, Number(depthM) || 0);
  if (d >= DEPTH_RELIC_TIERS.hadal_artifact.minDepthM) return DEPTH_RELIC_TIERS.hadal_artifact;
  if (d >= DEPTH_RELIC_TIERS.twilight_relic.minDepthM) return DEPTH_RELIC_TIERS.twilight_relic;
  return DEPTH_RELIC_TIERS.shallow_core;
}

export function computeRelicSalvageValue(tierId, escalationStage = 1, augMods = null) {
  const spec = DEPTH_RELIC_TIERS[tierId] || DEPTH_RELIC_TIERS.shallow_core;
  const stageBonus = 1.0 + Math.max(0, (escalationStage || 1) - 1) * 0.12;
  const augMult = 1.0 + (augMods?.extractionMultBonus || 0);
  return Math.round(spec.baseValue * spec.multiplier * stageBonus * augMult);
}

/**
 * Aggregate a player's equipped mid-dive Field Augments into fast flat combat/physics modifiers.
 */
export function computePlayerAugmentModifiers(player) {
  const mods = {
    primaryDamageMult: 1.0,
    resonanceMult: 1.0,
    capRegenMult: 1.0,
    maxCapBonus: 0,
    thrustMult: 1.0,
    currentResistBonus: 0,
    magLockRangeBonus: 0,
    magLockFireRateMult: 1.0,
    lockRangeBonus: 0,
    sonarTagBonusSec: 0,
    parryReflectMult: 1.0,
    parryOverdriveBonus: 0,
    slamDamageMult: 1.0,
    slamShockRadiusM: 14.0,
    extractionMultBonus: 0,
    vaultSpeedMult: 1.0,
    hazardResist: 0,
    crushDepthBonus: 0,
    overdriveGainMult: 1.0,
    overdriveDurationBonus: 0,
    harpoonCdMult: 1.0,
    breachHeal: 0,
    breachOverdriveBonus: 0,
    shieldPierceBonus: 0,
    directCoreBonus: 0,
  };

  const list = Array.isArray(player?.augments) ? player.augments : [];
  for (let i = 0; i < list.length; i++) {
    const aug = FIELD_AUGMENTS[list[i]];
    if (!aug || !aug.effects) continue;
    const fx = aug.effects;
    if (fx.primaryDamageMult) mods.primaryDamageMult += fx.primaryDamageMult;
    if (fx.resonanceMult) mods.resonanceMult += fx.resonanceMult;
    if (fx.capRegenMult) mods.capRegenMult += fx.capRegenMult;
    if (fx.maxCapBonus) mods.maxCapBonus += fx.maxCapBonus;
    if (fx.thrustMult) mods.thrustMult += fx.thrustMult;
    if (fx.currentResistBonus) mods.currentResistBonus = clamp(mods.currentResistBonus + fx.currentResistBonus, 0, 0.85);
    if (fx.magLockRangeBonus) mods.magLockRangeBonus += fx.magLockRangeBonus;
    if (fx.magLockFireRateMult) mods.magLockFireRateMult += fx.magLockFireRateMult;
    if (fx.lockRangeBonus) mods.lockRangeBonus += fx.lockRangeBonus;
    if (fx.sonarTagBonusSec) mods.sonarTagBonusSec += fx.sonarTagBonusSec;
    if (fx.parryReflectMult) mods.parryReflectMult += fx.parryReflectMult;
    if (fx.parryOverdriveBonus) mods.parryOverdriveBonus += fx.parryOverdriveBonus;
    if (fx.slamDamageMult) mods.slamDamageMult += fx.slamDamageMult;
    if (fx.slamShockRadiusBonus) mods.slamShockRadiusM += fx.slamShockRadiusBonus;
    if (fx.extractionMultBonus) mods.extractionMultBonus += fx.extractionMultBonus;
    if (fx.vaultSpeedMult) mods.vaultSpeedMult += fx.vaultSpeedMult;
    if (fx.hazardResist) mods.hazardResist = clamp(mods.hazardResist + fx.hazardResist, 0, 0.85);
    if (fx.crushDepthBonus) mods.crushDepthBonus += fx.crushDepthBonus;
    if (fx.overdriveGainMult) mods.overdriveGainMult += fx.overdriveGainMult;
    if (fx.overdriveDurationBonus) mods.overdriveDurationBonus += fx.overdriveDurationBonus;
    if (fx.harpoonCdReduction) mods.harpoonCdMult = clamp(mods.harpoonCdMult * (1 - fx.harpoonCdReduction), 0.4, 1.0);
    if (fx.breachHeal) mods.breachHeal += fx.breachHeal;
    if (fx.breachOverdriveBonus) mods.breachOverdriveBonus += fx.breachOverdriveBonus;
    if (fx.shieldPierceBonus) mods.shieldPierceBonus = clamp(mods.shieldPierceBonus + fx.shieldPierceBonus, 0, 0.9);
    if (fx.directCoreBonus) mods.directCoreBonus += fx.directCoreBonus;
  }

  return applySynergyModifiers(mods, list, player?.curseStacks || 0);
}

/**
 * Deterministic seeded pick-1-of-3 Field Augment draft generator.
 * Excludes already equipped augments when pool allows and scales tier odds with depth.
 */
export function rollFieldAugmentDraft(rng, player = null, { depthM = 0, count = 3 } = {}) {
  const rand = typeof rng === 'function' ? rng : () => 0.5;
  const owned = new Set(Array.isArray(player?.augments) ? player.augments : []);
  const effectiveDepth = Math.max(0, Number(depthM || player?.depthM || 0));
  const depthFactor = clamp(effectiveDepth / 360, 0, 1);

  let pool = FIELD_AUGMENT_IDS.filter((id) => !owned.has(id)).map((id) => FIELD_AUGMENTS[id]);
  if (pool.length < count) {
    pool = FIELD_AUGMENT_IDS.map((id) => FIELD_AUGMENTS[id]);
  }

  const rarityWeight = (rarity) => {
    if (rarity === 'relic') return 0.12 + depthFactor * 0.34;
    if (rarity === 'abyssal') return 0.30 + depthFactor * 0.24;
    return Math.max(0.18, 0.58 - depthFactor * 0.30);
  };

  const working = [...pool];
  const picks = [];
  const targetCount = Math.min(count, working.length);

  for (let k = 0; k < targetCount; k++) {
    let totalW = 0;
    for (let i = 0; i < working.length; i++) totalW += rarityWeight(working[i].rarity);
    let r = rand() * totalW;
    let chosenIdx = working.length - 1;
    for (let i = 0; i < working.length; i++) {
      r -= rarityWeight(working[i].rarity);
      if (r <= 0) {
        chosenIdx = i;
        break;
      }
    }
    const chosen = working.splice(chosenIdx, 1)[0];
    picks.push({
      id: chosen.id,
      name: chosen.name,
      rarity: chosen.rarity,
      summary: chosen.summary,
    });
  }

  return picks;
}

/**
 * Push-your-luck escalation wave curve driven by banked salvage, depth, and elapsed dive time.
 * Higher stages amplify enemy aggression & storm currents while boosting relic payout multipliers.
 */
export function computeEscalationStage(salvageBanked = 0, depthM = 0, elapsedSec = 0) {
  const s = Math.max(0, Number(salvageBanked) || 0);
  const d = Math.max(0, Number(depthM) || 0);
  const t = Math.max(0, Number(elapsedSec) || 0);

  const salvageTerm = s / 900;
  const depthTerm = d / 160;
  const timeTerm = t / 210;
  const riskScore = salvageTerm * 0.45 + depthTerm * 0.35 + timeTerm * 0.25;

  let stage = 1;
  if (riskScore >= 3.0) stage = 5;
  else if (riskScore >= 2.1) stage = 4;
  else if (riskScore >= 1.3) stage = 3;
  else if (riskScore >= 0.62) stage = 2;

  const labels = ['CALM SHELF', 'CONTESTED DROP', 'PRESSURE SURGE', 'ABYSSAL STORM', 'HADAL CRUSH WAVE'];
  return {
    stage,
    label: labels[stage - 1],
    riskScore: Math.round(riskScore * 1000) / 1000,
    threatMult: Math.round((1.0 + (stage - 1) * 0.16) * 100) / 100,
    rewardMult: Math.round((1.0 + (stage - 1) * 0.15) * 100) / 100,
    stormIntensity: clamp((stage - 1) * 0.25, 0, 1),
    waveIntervalSec: Math.max(26, 72 - (stage - 1) * 11),
    eliteChance: clamp((stage - 1) * 0.22, 0, 0.85),
  };
}
