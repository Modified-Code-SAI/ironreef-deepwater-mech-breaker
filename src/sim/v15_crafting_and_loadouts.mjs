// Ironreef v15.0: Orlov Relic Mod Synthesizer, Mod Infusion (Lv 1->3),
// 3-Slot Build Presets & Permanent Career Mastery Milestones.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Seeded PRNG only; <= 350 LOC).

import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { V13_LOOT_RARITIES, V13_RELIC_MOD_CATALOG } from './v13_skill_tree_and_loot.mjs';

export const V15_SYNTH_COST = Object.freeze({ alloy: 24, cr: 280 });
export const V15_INFUSE_COSTS = Object.freeze([
  Object.freeze({ alloy: 16, cr: 240 }), // Lv 1 -> Lv 2 (+25% stats)
  Object.freeze({ alloy: 32, cr: 520 }), // Lv 2 -> Lv 3 Awakened (+50% stats)
]);

export const V15_MASTERY_MILESTONES = Object.freeze([
  Object.freeze({ id: 'ms_chapters_3', label: 'ACT I–II VETERAN', desc: 'Complete 3 Story Chapters', rewardText: '+40 Max Hull HP', check: (m) => m.chapters >= 3, bonus: Object.freeze({ hpBonus: 40 }) }),
  Object.freeze({ id: 'ms_chapters_10', label: 'HADAL CONSPIRACY', desc: 'Complete 10 Story Chapters', rewardText: '+6% All Weapon Damage', check: (m) => m.chapters >= 10, bonus: Object.freeze({ damageMult: 0.06 }) }),
  Object.freeze({ id: 'ms_chapters_18', label: 'SOVEREIGN OF IRONREEF', desc: 'Complete all 18 Campaign Chapters', rewardText: '+10% Damage · +120 HP', check: (m) => m.chapters >= 18, bonus: Object.freeze({ damageMult: 0.10, hpBonus: 120 }) }),
  Object.freeze({ id: 'ms_relics_6', label: 'RELIC COLLECTOR', desc: 'Recover 6 unique Relic Mods', rewardText: '+10% Salvage Credits', check: (m) => m.relics >= 6, bonus: Object.freeze({ salvageMult: 0.10 }) }),
  Object.freeze({ id: 'ms_hunts_3', label: 'APEX PREDATOR', desc: 'Slay 3 Named Apex World Bosses', rewardText: '+8% Weak-Point Crit', check: (m) => m.apexHunts >= 3, bonus: Object.freeze({ weakPointMult: 0.08 }) }),
  Object.freeze({ id: 'ms_rift_3', label: 'RIFT CONQUEROR', desc: 'Clear Endless Abyssal Rift Floor 3', rewardText: '+12% Refined Alloy Drops', check: (m) => m.bestRift >= 3, bonus: Object.freeze({ alloyGainMult: 0.12 }) }),
  Object.freeze({ id: 'ms_events_3', label: 'OCEAN SENTINEL', desc: 'Complete 3 Dynamic World Events', rewardText: '+8% Swim & Walk Speed', check: (m) => m.eventsCleared >= 3, bonus: Object.freeze({ thrustMult: 0.08 }) }),
  Object.freeze({ id: 'ms_bestiary_5', label: 'ABYSSAL NATURALIST', desc: 'Log 5 Enemy Archetypes in Bestiary', rewardText: '+12% Pilot & Mastery XP', check: (m) => m.bestiary >= 5, bonus: Object.freeze({ xpMult: 0.12 }) }),
]);

export function createDefaultV15CraftingState(saved = null) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const modInfusions = {};
  if (s.modInfusions && typeof s.modInfusions === 'object') {
    for (const [k, v] of Object.entries(s.modInfusions)) {
      const n = clamp(Math.floor(Number(v) || 0), 0, 2);
      if (n > 0) modInfusions[k] = n;
    }
  }
  const presets = Array.isArray(s.presets) && s.presets.length === 3
    ? s.presets.map((p, idx) => (p && typeof p === 'object' ? {
        name: String(p.name || ['ALPHA STRIKE', 'DEEP BASTION', 'PHANTOM HUNTER'][idx]).slice(0, 22),
        frameId: typeof p.frameId === 'string' ? p.frameId : 'breaker',
        primaryId: typeof p.primaryId === 'string' ? p.primaryId : 'twin_autocannon',
        ordnanceId: typeof p.ordnanceId === 'string' ? p.ordnanceId : 'acoustic_torpedo',
        relicMods: {
          weapon: p.relicMods?.weapon || null,
          chassis: p.relicMods?.chassis || null,
          optic: p.relicMods?.optic || null,
        },
      } : null))
    : [
        { name: 'ALPHA STRIKE', frameId: 'breaker', primaryId: 'twin_autocannon', ordnanceId: 'acoustic_torpedo', relicMods: { weapon: 'mod_cryo_barrel', chassis: null, optic: null } },
        { name: 'DEEP BASTION', frameId: 'goliath', primaryId: 'thermal_plasma_lance', ordnanceId: 'depth_charge_mortar', relicMods: { weapon: null, chassis: null, optic: null } },
        { name: 'PHANTOM HUNTER', frameId: 'specter', primaryId: 'rail_flechette', ordnanceId: 'emp_shock_mine', relicMods: { weapon: null, chassis: null, optic: null } },
      ];
  return {
    modInfusions,
    presets,
    synthCount: Math.max(0, Math.floor(Number(s.synthCount) || 0)),
    activePresetIdx: clamp(Math.floor(Number(s.activePresetIdx) || 0), 0, 2),
  };
}

/**
 * Targeted Orlov Relic Synthesis: Forge a Relic Mod for a specific slot (weapon / chassis / optic).
 * Guaranteed Rare+ with +2 Mythic/Abyssal pity progression!
 */
export function synthesizeTargetedRelicMod(v15State, skillState, profile, slot = 'weapon', { seed = 1337, discount = 0 } = {}) {
  if (!v15State || !skillState || !profile) return { ok: false, reason: 'invalid' };
  const validSlot = ['weapon', 'chassis', 'optic'].includes(slot) ? slot : 'weapon';
  const alloyCost = Math.max(6, Math.round(V15_SYNTH_COST.alloy * (1 - clamp(discount, 0, 0.35))));
  const crCost = V15_SYNTH_COST.cr;
  if ((skillState.refinedAlloy || 0) < alloyCost) return { ok: false, reason: 'alloy', alloyCost, crCost };
  if ((profile.salvageBank || 0) < crCost) return { ok: false, reason: 'funds', alloyCost, crCost };

  skillState.refinedAlloy -= alloyCost;
  profile.salvageBank -= crCost;
  v15State.synthCount += 1;
  skillState.pityMisses = (skillState.pityMisses || 0) + 2;
  skillState.mythicPityMisses = (skillState.mythicPityMisses || 0) + 2;

  const rng = mulberry32(hashStringSeed(`v15synth_${seed}_${v15State.synthCount}_${validSlot}`) >>> 0);
  const r = rng();
  let rarityId = 'rare';
  if (skillState.mythicPityMisses >= 22 || r < 0.08) rarityId = 'mythic';
  else if (r < 0.28) rarityId = 'sovereign';
  else if (skillState.pityMisses >= 8 || r < 0.62) rarityId = 'abyssal';

  if (rarityId === 'abyssal' || rarityId === 'sovereign' || rarityId === 'mythic') skillState.pityMisses = 0;
  if (rarityId === 'mythic') skillState.mythicPityMisses = 0;

  let pool = V13_RELIC_MOD_CATALOG.filter((m) => m.slot === validSlot && m.rarity === rarityId);
  if (pool.length === 0) pool = V13_RELIC_MOD_CATALOG.filter((m) => m.slot === validSlot);
  const unowned = pool.filter((m) => !skillState.ownedModIds.includes(m.id));
  const pick = (unowned.length > 0 ? unowned : pool)[Math.floor(rng() * (unowned.length > 0 ? unowned.length : pool.length))] || V13_RELIC_MOD_CATALOG[0];

  const isDuplicate = skillState.ownedModIds.includes(pick.id);
  if (!isDuplicate) skillState.ownedModIds.push(pick.id);
  const refundAlloy = isDuplicate ? Math.round((V13_LOOT_RARITIES[pick.rarity]?.alloyValue || 6) * 0.8) : 0;
  skillState.refinedAlloy += refundAlloy;

  return {
    ok: true, mod: pick, rarity: V13_LOOT_RARITIES[pick.rarity], isDuplicate,
    alloyCost, crCost, refundAlloy, salvageBank: profile.salvageBank, refinedAlloy: skillState.refinedAlloy,
  };
}

/**
 * Infuse an owned Relic Mod from Lv 1 -> Lv 2 (+25%) -> Lv 3 Awakened (+50% stats!).
 */
export function infuseRelicMod(v15State, skillState, profile, modId, { discount = 0 } = {}) {
  if (!v15State || !skillState || !profile || !skillState.ownedModIds?.includes(modId)) return { ok: false, reason: 'unowned' };
  const curTier = clamp(Math.floor(Number(v15State.modInfusions[modId]) || 0), 0, 2);
  if (curTier >= 2) return { ok: false, reason: 'maxed', tier: curTier };
  const spec = V15_INFUSE_COSTS[curTier];
  const alloyCost = Math.max(4, Math.round(spec.alloy * (1 - clamp(discount, 0, 0.35))));
  const crCost = spec.cr;
  if ((skillState.refinedAlloy || 0) < alloyCost) return { ok: false, reason: 'alloy', alloyCost, crCost };
  if ((profile.salvageBank || 0) < crCost) return { ok: false, reason: 'funds', alloyCost, crCost };

  skillState.refinedAlloy -= alloyCost;
  profile.salvageBank -= crCost;
  v15State.modInfusions[modId] = curTier + 1;
  return { ok: true, modId, newInfusionTier: curTier + 1, alloyCost, crCost, salvageBank: profile.salvageBank, refinedAlloy: skillState.refinedAlloy };
}

export function saveLoadoutPreset(v15State, idx, { frameId, primaryId, ordnanceId, equippedRelicMods }) {
  if (!v15State || idx < 0 || idx > 2) return { ok: false };
  const cur = v15State.presets[idx] || { name: `BUILD ${idx + 1}` };
  v15State.presets[idx] = {
    name: cur.name,
    frameId: frameId || 'breaker',
    primaryId: primaryId || 'twin_autocannon',
    ordnanceId: ordnanceId || 'acoustic_torpedo',
    relicMods: {
      weapon: equippedRelicMods?.weapon || null,
      chassis: equippedRelicMods?.chassis || null,
      optic: equippedRelicMods?.optic || null,
    },
  };
  v15State.activePresetIdx = idx;
  return { ok: true, preset: v15State.presets[idx] };
}

export function evaluateV15MasteryMilestones(snapshot = {}) {
  const m = {
    chapters: (snapshot.v8Campaign?.completedMissionIds?.length || 0) + (snapshot.v13Campaign?.completedExpansionIds?.length || 0),
    relics: snapshot.v13Skills?.ownedModIds?.length || 0,
    apexHunts: snapshot.v13Campaign?.completedHuntIds?.length || 0,
    bestRift: snapshot.v14Events?.bestRiftFloor || 0,
    eventsCleared: snapshot.v14Events?.totalEventsCleared || 0,
    bestiary: Object.keys(snapshot.v13Combo?.bestiaryKills || {}).length,
  };
  const bonuses = { hpBonus: 0, damageMult: 0, salvageMult: 0, weakPointMult: 0, alloyGainMult: 0, thrustMult: 0, xpMult: 0 };
  const items = V15_MASTERY_MILESTONES.map((ms) => {
    const unlocked = Boolean(ms.check(m));
    if (unlocked) {
      for (const [k, v] of Object.entries(ms.bonus)) if (k in bonuses) bonuses[k] += v;
    }
    return { ...ms, unlocked };
  });
  return { items, unlockedCount: items.filter((x) => x.unlocked).length, totalCount: items.length, bonuses };
}

export function computeV15InfusionBonuses(v15State, skillState) {
  const extra = { damageMult: 0, coolMult: 0, hpBonus: 0, armorBonus: 0, weakPointMult: 0, thrustMult: 0, salvageMult: 0, xpMult: 0, lootQualityBonus: 0, depthBonusM: 0 };
  if (!v15State?.modInfusions || !skillState?.equippedRelicMods) return extra;
  for (const slot of ['weapon', 'chassis', 'optic']) {
    const id = skillState.equippedRelicMods[slot];
    if (!id) continue;
    const tier = clamp(Math.floor(Number(v15State.modInfusions[id]) || 0), 0, 2);
    if (tier <= 0) continue;
    const mod = V13_RELIC_MOD_CATALOG.find((x) => x.id === id);
    if (!mod?.bonus) continue;
    const mult = tier * 0.25;
    for (const [k, v] of Object.entries(mod.bonus)) if (k in extra) extra[k] += (Number(v) || 0) * mult;
  }
  return extra;
}
