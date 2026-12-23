// Ironreef v10.0: Polynomial Economy, Hard Sinks, Monte Carlo Check, 2-Stage PRD/Pity Augment Roller,
// 12-Tag Synergy Set Bonuses, Abyssal Ascension World Tiers (I-IV / NG+), and Salience Bark Selector.
// Zero DOM / Zero Three.js dependencies.

import { clamp, mulberry32 } from './prng.mjs';
import { AUGMENT_SYNERGY_PAIRS } from './v5_synergies_and_progression.mjs';

export function computePolynomialUpgradeCost(baseCost, currentTier = 0) {
  const b = Math.max(0, Number(baseCost) || 0);
  const t = Math.max(0, Number(currentTier) || 0);
  return Math.round(b * (1 + 0.55 * Math.pow(t, 1.8)));
}

export const HARD_SINKS = Object.freeze({
  REPAIR_KIT_PACK: Object.freeze({
    id: 'REPAIR_KIT_PACK',
    label: 'REPAIR KIT PACK',
    desc: 'Stores +2 emergency dive hull repair charges (+40% HP each).',
    cost: 240,
    maxOwned: 6,
  }),
  RELIC_PURIFICATION_INSURANCE: Object.freeze({
    id: 'RELIC_PURIFICATION_INSURANCE',
    label: 'RELIC INSURANCE',
    desc: 'Retains 60% of carried relic salvage if KOed on next dive.',
    cost: 380,
    maxOwned: 3,
  }),
  AUGMENT_REROLL_TOKEN: Object.freeze({
    id: 'AUGMENT_REROLL_TOKEN',
    label: 'REROLL TOKEN',
    desc: 'Extra Field Augment draft reroll during dives.',
    cost: 190,
    maxOwned: 9,
  }),
  WEAPON_OVERCLOCK_TIER: Object.freeze({
    id: 'WEAPON_OVERCLOCK_TIER',
    label: 'WEAPON OVERCLOCK',
    desc: 'Permanent +4% primary damage per tier (I-III).',
    cost: 850,
    costStep: 650,
    maxTier: 3,
  }),
  PRESTIGE_RANK_RESET: Object.freeze({
    id: 'PRESTIGE_RANK_RESET',
    label: 'PRESTIGE ASCENSION',
    desc: 'Bank +1 Abyssal Prestige Crest & unlock +10% permanent salvage yield.',
    cost: 3500,
    maxTier: 10,
  }),
});

export function getHardSinkCost(profile, sinkId) {
  const spec = HARD_SINKS[sinkId];
  if (!spec) return 999999;
  const inv = profile?.sinkInventory || {};
  if (sinkId === 'WEAPON_OVERCLOCK_TIER') {
    const cur = inv.overclockTier || 0;
    return spec.cost + cur * (spec.costStep || 0);
  }
  if (sinkId === 'PRESTIGE_RANK_RESET') {
    const cur = inv.prestigeRank || 0;
    return Math.round(spec.cost * (1 + cur * 0.45));
  }
  return spec.cost;
}

export function purchaseHardSink(profile, sinkId) {
  const spec = HARD_SINKS[sinkId];
  if (!profile || !spec) return { ok: false, reason: 'invalid' };
  if (!profile.sinkInventory || typeof profile.sinkInventory !== 'object') {
    profile.sinkInventory = { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 };
  }
  const inv = profile.sinkInventory;
  const cost = getHardSinkCost(profile, sinkId);
  if ((profile.salvageBank || 0) < cost) return { ok: false, reason: 'funds', cost };

  if (sinkId === 'REPAIR_KIT_PACK') {
    if ((inv.repairKits || 0) >= spec.maxOwned) return { ok: false, reason: 'maxed' };
    inv.repairKits = (inv.repairKits || 0) + 2;
  } else if (sinkId === 'RELIC_PURIFICATION_INSURANCE') {
    if ((inv.relicInsurance || 0) >= spec.maxOwned) return { ok: false, reason: 'maxed' };
    inv.relicInsurance = (inv.relicInsurance || 0) + 1;
  } else if (sinkId === 'AUGMENT_REROLL_TOKEN') {
    if ((inv.rerollTokens || 0) >= spec.maxOwned) return { ok: false, reason: 'maxed' };
    inv.rerollTokens = (inv.rerollTokens || 0) + 1;
  } else if (sinkId === 'WEAPON_OVERCLOCK_TIER') {
    if ((inv.overclockTier || 0) >= spec.maxTier) return { ok: false, reason: 'maxed' };
    inv.overclockTier = (inv.overclockTier || 0) + 1;
  } else if (sinkId === 'PRESTIGE_RANK_RESET') {
    if ((inv.prestigeRank || 0) >= spec.maxTier) return { ok: false, reason: 'maxed' };
    inv.prestigeRank = (inv.prestigeRank || 0) + 1;
  }
  profile.salvageBank -= cost;
  return { ok: true, cost, sinkInventory: { ...inv }, salvageBank: profile.salvageBank };
}

export function simulateEconomyMonteCarlo(runs = 200, seed = 2026) {
  const n = Math.max(10, Math.min(2000, Math.floor(runs) || 200));
  const rng = mulberry32(seed >>> 0);
  const runsToTier3 = [];
  const totalSalvageSamples = [];
  const tier3TotalCost = [0, 1, 2].reduce((sum, t) => sum + computePolynomialUpgradeCost(220, t), 0);

  for (let i = 0; i < n; i++) {
    let bank = 450;
    let runCount = 0;
    let earned = 0;
    while (bank < tier3TotalCost && runCount < 40) {
      runCount += 1;
      const win = rng() < 0.72;
      const haul = win ? 480 + rng() * 520 : 140 + rng() * 160;
      bank += haul;
      earned += haul;
    }
    runsToTier3.push(runCount);
    totalSalvageSamples.push(earned / Math.max(1, runCount));
  }
  runsToTier3.sort((a, b) => a - b);
  const medianTier3Runs = runsToTier3[Math.floor(runsToTier3.length / 2)];
  const meanSalvagePerRun = Math.round(totalSalvageSamples.reduce((a, b) => a + b, 0) / n);
  return { runs: n, tier3TotalCost, medianTier3Runs, meanSalvagePerRun, softCapWarning: medianTier3Runs < 1 || medianTier3Runs > 12 };
}

export const WORLD_TIERS = Object.freeze([
  Object.freeze({ tier: 1, id: 'wt1_pelagic', label: 'TIER I · PELAGIC', enemyHpMult: 1.0, enemyDmgMult: 1.0, salvageMult: 1.0, maxRelicMult: 6.0, unlockRequiresCampaign: false }),
  Object.freeze({ tier: 2, id: 'wt2_twilight', label: 'TIER II · TWILIGHT', enemyHpMult: 1.35, enemyDmgMult: 1.25, salvageMult: 1.35, maxRelicMult: 6.5, unlockRequiresCampaign: true }),
  Object.freeze({ tier: 3, id: 'wt3_abyssal', label: 'TIER III · ABYSSAL', enemyHpMult: 1.8, enemyDmgMult: 1.55, salvageMult: 1.75, maxRelicMult: 7.2, unlockRequiresCampaign: true }),
  Object.freeze({ tier: 4, id: 'wt4_hadal', label: 'TIER IV · HADAL ASCENSION', enemyHpMult: 2.35, enemyDmgMult: 1.9, salvageMult: 2.25, maxRelicMult: 8.0, unlockRequiresCampaign: true }),
]);

export function getWorldTierSpec(tier = 1) {
  const t = clamp(Math.floor(Number(tier) || 1), 1, WORLD_TIERS.length);
  return WORLD_TIERS[t - 1];
}

export function advanceWorldTier(currentTier, campaignCompleted = false) {
  const cur = clamp(Math.floor(Number(currentTier) || 1), 1, WORLD_TIERS.length);
  if (!campaignCompleted) return cur;
  return cur < WORLD_TIERS.length ? cur + 1 : cur;
}

const TAG_BONUSES_2PC = Object.freeze({
  thermal: { hazardResist: 0.12 },
  capacitor: { capRegenMult: 0.12 },
  mobility: { thrustMult: 0.10 },
  sonar: { lockRangeBonus: 20 },
  resonance: { resonanceMult: 0.12 },
  armor: { crushDepthBonus: 65 },
  curse: { extractionMultBonus: 0.12 },
  damage: { primaryDamageMult: 0.08 },
  anchor: { magLockFireRateMult: 0.12 },
  harpoon: { slamDamageMult: 0.18 },
  slam: { slamDamageMult: 0.22 },
  parry: { parryReflectMult: 0.18 },
  overdrive: { overdriveGainMult: 0.14 },
  direct_core: { directCoreBonus: 0.15 },
  sustain: { breachHeal: 35 },
});

export function computeTagSetBonuses(augmentIds, catalog) {
  const counts = {};
  if (!Array.isArray(augmentIds) || !catalog) return { counts, activeTags2pc: [], activeTags3pc: [], mods: {} };
  for (let i = 0; i < augmentIds.length; i++) {
    const aug = catalog[augmentIds[i]];
    if (!aug || !Array.isArray(aug.synergyTags)) continue;
    for (let j = 0; j < aug.synergyTags.length; j++) {
      const tag = aug.synergyTags[j];
      counts[tag] = (counts[tag] || 0) + 1;
    }
  }
  const activeTags2pc = [];
  const activeTags3pc = [];
  const mods = {};
  for (const [tag, cnt] of Object.entries(counts)) {
    const bonus = TAG_BONUSES_2PC[tag];
    if (!bonus || cnt < 2) continue;
    activeTags2pc.push(tag);
    const mult = cnt >= 3 ? 1.65 : 1.0;
    if (cnt >= 3) activeTags3pc.push(tag);
    for (const [k, v] of Object.entries(bonus)) {
      mods[k] = (mods[k] || 0) + v * mult;
    }
  }
  return { counts, activeTags2pc, activeTags3pc, mods };
}

/**
 * 2-Stage PRD/Pity Augment Roller:
 *  - Stage 1: Guarantees at least one 'relic' card by Draft #3 (or after 2 misses).
 *  - Stage 2: +35% synergy-pair affinity when player owns 1 half of any AUGMENT_SYNERGY_PAIRS pair.
 */
export function rollAugmentDraftV10(rng, player, catalog, ids, { depthM = 0, count = 3 } = {}) {
  const rand = typeof rng === 'function' ? rng : () => 0.5;
  const ownedList = Array.isArray(player?.augments) ? player.augments : [];
  const owned = new Set(ownedList);
  const effectiveDepth = Math.max(0, Number(depthM || player?.depthM || 0));
  const depthFactor = clamp(effectiveDepth / 360, 0, 1);

  const wantedSynergyPartners = new Set();
  for (let i = 0; i < AUGMENT_SYNERGY_PAIRS.length; i++) {
    const [a, b] = AUGMENT_SYNERGY_PAIRS[i].pair;
    if (owned.has(a) && !owned.has(b)) wantedSynergyPartners.add(b);
    else if (owned.has(b) && !owned.has(a)) wantedSynergyPartners.add(a);
  }

  let pool = ids.filter((id) => !owned.has(id)).map((id) => catalog[id]).filter(Boolean);
  if (pool.length < count) pool = ids.map((id) => catalog[id]).filter(Boolean);

  const draftIdx = player ? (player._draftCount || 0) : 0;
  const pityMisses = player ? (player._relicPityMisses || 0) : 0;
  const forceRelic = draftIdx >= 2 || pityMisses >= 2;

  const weightOf = (aug) => {
    let w = aug.rarity === 'relic' ? 0.12 + depthFactor * 0.34 + pityMisses * 0.08
      : aug.rarity === 'abyssal' ? 0.30 + depthFactor * 0.24
        : Math.max(0.18, 0.58 - depthFactor * 0.30);
    if (wantedSynergyPartners.has(aug.id)) w *= 1.35;
    return w;
  };

  const working = [...pool];
  const picks = [];
  const targetCount = Math.min(count, working.length);

  for (let k = 0; k < targetCount; k++) {
    let pickPool = working;
    if (forceRelic && k === 0 && !picks.some((p) => p.rarity === 'relic')) {
      const relics = working.filter((a) => a.rarity === 'relic');
      if (relics.length > 0) pickPool = relics;
    }
    let totalW = 0;
    for (let i = 0; i < pickPool.length; i++) totalW += weightOf(pickPool[i]);
    let r = rand() * totalW;
    let chosen = pickPool[pickPool.length - 1];
    for (let i = 0; i < pickPool.length; i++) {
      r -= weightOf(pickPool[i]);
      if (r <= 0) { chosen = pickPool[i]; break; }
    }
    const rmIdx = working.indexOf(chosen);
    if (rmIdx >= 0) working.splice(rmIdx, 1);
    picks.push({
      id: chosen.id,
      name: chosen.name,
      rarity: chosen.rarity,
      summary: chosen.summary,
      synergyTags: chosen.synergyTags || [],
      completesSynergy: wantedSynergyPartners.has(chosen.id),
    });
  }

  if (player) {
    player._draftCount = draftIdx + 1;
    player._relicPityMisses = picks.some((p) => p.rarity === 'relic') ? 0 : pityMisses + 1;
  }
  return picks;
}

const BARK_COOLDOWNS = new Map();
const BARK_TEMPLATES = Object.freeze({
  low_hull: { speaker: 'HANDLER MARA VANE', callsign: 'VALKYRIE-ACTUAL', tone: 'alert', salience: 92, cooldownSec: 22, text: 'Hull integrity critical. Pull back to thermal cover or pop a Repair Kit.' },
  parry_streak: { speaker: 'CAPTAIN ROOK KESTREL', callsign: 'HADAL INTERCEPT', tone: 'hadal', salience: 78, cooldownSec: 24, text: 'Lucky timing, diver. Try parrying crimson mortar shells next.' },
  relic_high: { speaker: 'DR. MIREILLE SATO', callsign: 'ARCHIVIST-09', tone: 'pelagic', salience: 86, cooldownSec: 26, text: 'That singularity signature is lighting up every hostile sonar within half a kilometer.' },
  stagger_chain: { speaker: 'HANDLER MARA VANE', callsign: 'VALKYRIE-ACTUAL', tone: 'pelagic', salience: 72, cooldownSec: 18, text: 'Core armor fractured! Close in and rip it open with your harpoon.' },
  boss_enrage: { speaker: 'HANDLER MARA VANE', callsign: 'VALKYRIE-ACTUAL', tone: 'alert', salience: 95, cooldownSec: 30, text: 'Massive acoustic surge detected! Brace for unblockable sweep patterns.' },
});

export function evaluateReactiveBark(topic, timeSec = 0) {
  const tpl = BARK_TEMPLATES[topic];
  if (!tpl) return null;
  const last = BARK_COOLDOWNS.get(topic) ?? -999;
  if (timeSec - last < tpl.cooldownSec) return null;
  BARK_COOLDOWNS.set(topic, timeSec);
  return { ...tpl, key: `bark_${topic}`, durationSec: 4.0, priority: tpl.salience };
}

export function resetBarkCooldowns() {
  BARK_COOLDOWNS.clear();
}
