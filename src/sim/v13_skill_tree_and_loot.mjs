// Ironreef v13.0: 30-Node Interactive Mech Skill Tree (Vanguard/Bastion/Phantom),
// Pilot Lv 1-50 + Sovereign Paragon Curve, 24 Rarity Relic Weapon Mods, Weapon Overforge Mk I-V,
// and Physical 3D Underwater Loot Drops with Soft+Hard Pity & Magnetic Pickup.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random).

import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';

export const V13_MAX_CAREER_LEVEL = 50;

export const V13_LOOT_RARITIES = Object.freeze({
  common: Object.freeze({ id: 'common', label: 'COMMON', colorHex: '#94A3B8', weight: 46, alloyValue: 4, powerMult: 1.0 }),
  rare: Object.freeze({ id: 'rare', label: 'RARE', colorHex: '#22D3EE', weight: 30, alloyValue: 9, powerMult: 1.25 }),
  abyssal: Object.freeze({ id: 'abyssal', label: 'ABYSSAL', colorHex: '#A78BFA', weight: 15, alloyValue: 18, powerMult: 1.55 }),
  sovereign: Object.freeze({ id: 'sovereign', label: 'SOVEREIGN', colorHex: '#F59E0B', weight: 7, alloyValue: 34, powerMult: 1.95 }),
  mythic: Object.freeze({ id: 'mythic', label: 'MYTHIC', colorHex: '#F43F5E', weight: 2, alloyValue: 65, powerMult: 2.45 }),
});

const mkNode = (id, branch, tier, maxRank, req, label, desc, effect) =>
  Object.freeze({ id, branch, tier, maxRank, req, label, desc, effect: Object.freeze(effect) });

// 30-Node Skill Tree: 3 Branches (10 nodes each) with Tier 1 -> Tier 4 Keystone progression
export const V13_SKILL_TREE_NODES = Object.freeze([
  // VANGUARD (Offense, Weapon Heat, Crit Cascades, Overdrive)
  mkNode('van_1_bore', 'vanguard', 1, 3, null, 'Rifled Cavitation', '+5% Weapon Damage per rank', { damageMult: 0.05 }),
  mkNode('van_2_cool', 'vanguard', 1, 3, null, 'Cryo-Manifolds', '+8% Weapon Cooling per rank', { coolMult: 0.08 }),
  mkNode('van_3_crit', 'vanguard', 1, 2, 'van_1_bore', 'ARC CHAIN HARPOON', 'Crits & Breach Rips arc lightning to nearby foes + 7% Crit', { weakPointMult: 0.07, arcChainHits: 1 }),
  mkNode('van_4_heat', 'vanguard', 2, 2, 'van_2_cool', 'Thermal Siphon', '-7% Weapon Heat cost per rank', { heatCostReduce: 0.07 }),
  mkNode('van_5_stag', 'vanguard', 2, 3, 'van_1_bore', 'Hammer Resonance', '+7% Hull Stagger buildup per rank', { resonanceMult: 0.07 }),
  mkNode('van_6_ord', 'vanguard', 2, 2, 'van_3_crit', 'TRIPLE TORPEDO FAN', 'Torpedoes launch flanking micro-salvos + 10% Ordnance Dmg', { ordnanceDmgMult: 0.10, torpedoFanExtra: 1 }),
  mkNode('van_7_vent', 'vanguard', 3, 2, 'van_4_heat', 'Steam-Vent Nova', '[R] Steam Vent restores +16 Cap per rank', { ventCapRefund: 16 }),
  mkNode('van_8_exec', 'vanguard', 3, 2, 'van_5_stag', 'Executioner Core', '+14% Breach Rip damage per rank', { breachDmgMult: 0.14 }),
  mkNode('van_9_od', 'vanguard', 3, 2, 'van_6_ord', 'Hyper-Overdrive', '+1.5s Overdrive duration per rank', { overdriveDurationBonus: 1.5 }),
  mkNode('van_10_apex', 'vanguard', 4, 1, 'van_8_exec', 'KEYSTONE: TITAN BREAKER', '+18% All Damage & +20% Stagger', { damageMult: 0.18, resonanceMult: 0.20 }),

  // BASTION (Survivability, Armor, Crush Depth, Parry Fortress)
  mkNode('bas_1_plate', 'bastion', 1, 3, null, 'Titanium Ribbing', '+75 Max Hull HP per rank', { hpBonus: 75 }),
  mkNode('bas_2_armor', 'bastion', 1, 3, null, 'Reactive Plating', '+18 Armor Rating per rank', { armorBonus: 18 }),
  mkNode('bas_3_depth', 'bastion', 1, 2, 'bas_1_plate', 'Hadal Seals', '+65m Crush Depth Rating per rank', { depthBonusM: 65 }),
  mkNode('bas_4_parry', 'bastion', 2, 2, 'bas_2_armor', 'AEGIS PARRY NOVA', 'Parry unleashes 16m stagger shockwave + heals 55 HP/rank', { parryHealBonus: 55, parryNovaRadius: 16 }),
  mkNode('bas_5_anchor', 'bastion', 2, 3, 'bas_1_plate', 'Fortress Anchor', '+8% Damage while Walking/Anchored', { anchoredDmgMult: 0.08 }),
  mkNode('bas_6_haz', 'bastion', 2, 2, 'bas_3_depth', 'Brine Insulation', '-18% Brine & Crush DPS per rank', { hazardResist: 0.18 }),
  mkNode('bas_7_siph', 'bastion', 3, 2, 'bas_4_parry', 'Breach Leech', 'Breach Rips heal +65 Hull HP per rank', { breachHealBonus: 65 }),
  mkNode('bas_8_shld', 'bastion', 3, 2, 'bas_5_anchor', 'Overdrive Bulwark', '+110 Overdrive Shield HP per rank', { overdriveShieldBonus: 110 }),
  mkNode('bas_9_regen', 'bastion', 3, 2, 'bas_6_haz', 'Nano-Welder Rig', '+6 Hull HP/s regen out of crush depth', { hullRegenPerSec: 6 }),
  mkNode('bas_10_apex', 'bastion', 4, 1, 'bas_8_shld', 'KEYSTONE: ABYSSAL DREADNOUGHT', '+260 HP, +55 Armor & +120m Depth', { hpBonus: 260, armorBonus: 55, depthBonusM: 120 }),

  // PHANTOM (Mobility, Sonar, Loot Magnetism, Combo Economy)
  mkNode('pha_1_jets', 'phantom', 1, 3, null, 'Slipstream Fins', '+5% Swim & Walk Speed per rank', { thrustMult: 0.05 }),
  mkNode('pha_2_cap', 'phantom', 1, 3, null, 'Hydro-Capacitors', '+12 Max Cap & +2.5 Regen per rank', { capBonus: 12, capRegenBonus: 2.5 }),
  mkNode('pha_3_sonar', 'phantom', 1, 2, 'pha_1_jets', 'Bathymetric Array', '+15% Sonar Range & +15m Lock per rank', { sonarRangeMult: 0.15, lockRangeBonus: 15 }),
  mkNode('pha_4_mag', 'phantom', 2, 2, 'pha_2_cap', 'Salvage Magnet', '+10m Loot Magnet & +10% Salvage', { lootMagnetM: 10, salvageMult: 0.10 }),
  mkNode('pha_5_graze', 'phantom', 2, 3, 'pha_1_jets', 'PHASE-SLIP OVERCHARGE', 'Hydro-Boost grants +20% Crit burst + 8% Combo XP/rank', { xpMult: 0.08, phaseSlipCrit: 0.20 }),
  mkNode('pha_6_luck', 'phantom', 2, 2, 'pha_3_sonar', 'Deep Prospector', '+14% Rare/Mythic Loot quality per rank', { lootQualityBonus: 0.14 }),
  mkNode('pha_7_hook', 'phantom', 3, 2, 'pha_4_mag', 'Kinetic Slingshot', '+12% Harpoon Breach Rip Salvage', { breachSalvageMult: 0.12 }),
  mkNode('pha_8_crit', 'phantom', 3, 2, 'pha_5_graze', 'Predator Optics', '+11% Weak-Point Crit Damage per rank', { weakPointMult: 0.11 }),
  mkNode('pha_9_alloy', 'phantom', 3, 2, 'pha_6_luck', 'Refined Extraction', '+25% Alloy from loot drops per rank', { alloyGainMult: 0.25 }),
  mkNode('pha_10_apex', 'phantom', 4, 1, 'pha_8_crit', 'KEYSTONE: SOVEREIGN PHANTOM', '+16% Speed, +25% Loot Quality & +20% XP', { thrustMult: 0.16, lootQualityBonus: 0.25, xpMult: 0.20 }),
]);

export const V13_RELIC_MOD_CATALOG = Object.freeze([
  { id: 'mod_cryo_barrel', rarity: 'common', slot: 'weapon', label: 'Cryo-Lined Barrel', desc: '+12% Cooling · -6% Heat', bonus: { coolMult: 0.12, heatCostReduce: 0.06 } },
  { id: 'mod_titanium_slugs', rarity: 'common', slot: 'weapon', label: 'Tungsten Cav-Slugs', desc: '+8% Weapon Damage', bonus: { damageMult: 0.08 } },
  { id: 'mod_ballast_trim', rarity: 'common', slot: 'chassis', label: 'Trimmed Ballast Vanes', desc: '+7% Speed · +10 Cap', bonus: { thrustMult: 0.07, capBonus: 10 } },
  { id: 'mod_hull_patch', rarity: 'common', slot: 'chassis', label: 'Composite Patch Kit', desc: '+95 Max HP · +12 Armor', bonus: { hpBonus: 95, armorBonus: 12 } },
  { id: 'mod_echo_baffle', rarity: 'common', slot: 'optic', label: 'Echo-Baffle Lens', desc: '+18m Lock Range · +12% Sonar', bonus: { lockRangeBonus: 18, sonarRangeMult: 0.12 } },
  { id: 'mod_salvage_scoop', rarity: 'common', slot: 'optic', label: 'Magnetic Scoop Coil', desc: '+10m Loot Pull · +10% Salvage', bonus: { lootMagnetM: 10, salvageMult: 0.10 } },
  { id: 'mod_plasma_coil', rarity: 'rare', slot: 'weapon', label: 'Superheated Plasma Coil', desc: '+13% Damage · +12% Stagger', bonus: { damageMult: 0.13, resonanceMult: 0.12 } },
  { id: 'mod_rapid_vent', rarity: 'rare', slot: 'weapon', label: 'Turbo Steam-Vent Valve', desc: '+18% Cooling · -10% Heat', bonus: { coolMult: 0.18, heatCostReduce: 0.10 } },
  { id: 'mod_hydro_turbine', rarity: 'rare', slot: 'chassis', label: 'Twin Hydro-Turbines', desc: '+11% Speed · +4.5 Cap Regen', bonus: { thrustMult: 0.11, capRegenBonus: 4.5 } },
  { id: 'mod_deep_bulkhead', rarity: 'rare', slot: 'chassis', label: 'Bathyscaphe Bulkhead', desc: '+165 HP · +95m Depth Rating', bonus: { hpBonus: 165, depthBonusM: 95 } },
  { id: 'mod_hunter_prism', rarity: 'rare', slot: 'optic', label: 'Hunter Targeting Prism', desc: '+15% Crit · +24m Lock Range', bonus: { weakPointMult: 0.15, lockRangeBonus: 24 } },
  { id: 'mod_vamp_winch', rarity: 'rare', slot: 'optic', label: 'Siphon Winch Spool', desc: '+75 Breach Heal · +15% Rip Dmg', bonus: { breachHealBonus: 75, breachDmgMult: 0.15 } },
  { id: 'mod_arc_harpoon', rarity: 'abyssal', slot: 'weapon', label: 'Arc-Capacitor Harpoon', desc: '+18% Damage · +22% Stagger', bonus: { damageMult: 0.18, resonanceMult: 0.22 } },
  { id: 'mod_void_cryo', rarity: 'abyssal', slot: 'weapon', label: 'Abyssal Zero-Heat Core', desc: '+26% Cooling · -16% Heat · +10% Dmg', bonus: { coolMult: 0.26, heatCostReduce: 0.16, damageMult: 0.10 } },
  { id: 'mod_kraken_plate', rarity: 'abyssal', slot: 'chassis', label: 'Kraken-Forged Carapace', desc: '+240 HP · +42 Armor · +110m Depth', bonus: { hpBonus: 240, armorBonus: 42, depthBonusM: 110 } },
  { id: 'mod_slip_core', rarity: 'abyssal', slot: 'chassis', label: 'Thermocline Slip-Core', desc: '+16% Speed · +25 Cap · +6 Regen', bonus: { thrustMult: 0.16, capBonus: 25, capRegenBonus: 6.0 } },
  { id: 'mod_nyx_array', rarity: 'abyssal', slot: 'optic', label: 'NYX-7 Neural Optic', desc: '+22% Crit · +35% Sonar · +15% XP', bonus: { weakPointMult: 0.22, sonarRangeMult: 0.35, xpMult: 0.15 } },
  { id: 'mod_cartel_hoard', rarity: 'abyssal', slot: 'optic', label: 'Cartel Contraband Magnet', desc: '+22% Salvage · +20% Loot Quality', bonus: { salvageMult: 0.22, lootQualityBonus: 0.20 } },
  { id: 'mod_sovereign_lance', rarity: 'sovereign', slot: 'weapon', label: 'Sovereign Rail Condenser', desc: '+25% Damage · +20% Crit · +18% Cool', bonus: { damageMult: 0.25, weakPointMult: 0.20, coolMult: 0.18 } },
  { id: 'mod_charybdis_hull', rarity: 'sovereign', slot: 'chassis', label: 'Leviathan Scale Matrix', desc: '+340 HP · +58 Armor · +8 HP/s Regen', bonus: { hpBonus: 340, armorBonus: 58, hullRegenPerSec: 8 } },
  { id: 'mod_apex_conduit', rarity: 'sovereign', slot: 'optic', label: 'Apex Overdrive Conduit', desc: '+3.0s Overdrive · +160 Shield · +25% Rip', bonus: { overdriveDurationBonus: 3.0, overdriveShieldBonus: 160, breachDmgMult: 0.25 } },
  { id: 'mod_mythic_singularity', rarity: 'mythic', slot: 'weapon', label: 'MYTHIC: Singularity Core', desc: '+34% Damage · +30% Stagger · -22% Heat', bonus: { damageMult: 0.34, resonanceMult: 0.30, heatCostReduce: 0.22 } },
  { id: 'mod_mythic_aegis', rarity: 'mythic', slot: 'chassis', label: 'MYTHIC: Heart of Ironreef', desc: '+460 HP · +75 Armor · +220m Depth · +12 HP/s', bonus: { hpBonus: 460, armorBonus: 75, depthBonusM: 220, hullRegenPerSec: 12 } },
  { id: 'mod_mythic_crown', rarity: 'mythic', slot: 'optic', label: 'MYTHIC: Sovereign Crown Lens', desc: '+32% Crit · +30% Salvage · +30% XP · +22% Speed', bonus: { weakPointMult: 0.32, salvageMult: 0.30, xpMult: 0.30, thrustMult: 0.22 } },
]);

export function xpForV13Level(level) {
  const L = Math.max(1, Math.floor(Number(level) || 1));
  if (L <= 1) return 0;
  if (L <= V13_MAX_CAREER_LEVEL) return Math.round(180 * Math.pow(L - 1, 1.55));
  const capXp = Math.round(180 * Math.pow(V13_MAX_CAREER_LEVEL - 1, 1.55));
  return capXp + (L - V13_MAX_CAREER_LEVEL) * 3200;
}

export function computeV13CareerLevel(xp = 0) {
  const safe = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < V13_MAX_CAREER_LEVEL && safe >= xpForV13Level(level + 1)) level++;
  let paragon = 0;
  const maxXp = xpForV13Level(V13_MAX_CAREER_LEVEL);
  if (safe >= maxXp) paragon = Math.floor((safe - maxXp) / 3200);
  const curFloor = paragon > 0 ? maxXp + paragon * 3200 : xpForV13Level(level);
  const nextXp = paragon > 0 ? curFloor + 3200 : xpForV13Level(level + 1);
  const progress01 = clamp((safe - curFloor) / Math.max(1, nextXp - curFloor), 0, 1);
  return { level, paragon, totalLevel: level + paragon, xp: safe, curFloor, nextXp, progress01 };
}

export function createDefaultV13SkillAndLootState(saved = null) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    skillRanks: s.skillRanks && typeof s.skillRanks === 'object' ? { ...s.skillRanks } : {},
    bonusSkillPoints: Math.max(0, Math.floor(Number(s.bonusSkillPoints) || 0)),
    refinedAlloy: Math.max(0, Math.floor(Number(s.refinedAlloy) || 15)),
    weaponOverforge: s.weaponOverforge && typeof s.weaponOverforge === 'object' ? { ...s.weaponOverforge } : {},
    ownedModIds: Array.isArray(s.ownedModIds) ? [...new Set(s.ownedModIds)] : ['mod_cryo_barrel'],
    equippedRelicMods: {
      weapon: s.equippedRelicMods?.weapon || null,
      chassis: s.equippedRelicMods?.chassis || null,
      optic: s.equippedRelicMods?.optic || null,
    },
    pityMisses: Math.max(0, Math.floor(Number(s.pityMisses) || 0)),
    mythicPityMisses: Math.max(0, Math.floor(Number(s.mythicPityMisses) || 0)),
    totalLootCollected: Math.max(0, Math.floor(Number(s.totalLootCollected) || 0)),
  };
}

export function getAvailableSkillPoints(skillState, pilotXp = 0) {
  const lv = computeV13CareerLevel(pilotXp);
  const earned = Math.max(1, lv.level) + Math.min(20, lv.paragon) + (skillState?.bonusSkillPoints || 0);
  const spent = Object.values(skillState?.skillRanks || {}).reduce((a, b) => a + Math.max(0, Math.floor(Number(b) || 0)), 0);
  return { earned, spent, available: Math.max(0, earned - spent) };
}

export function allocateSkillNode(skillState, nodeId, pilotXp = 0) {
  const node = V13_SKILL_TREE_NODES.find((n) => n.id === nodeId);
  if (!skillState || !node) return { ok: false, reason: 'invalid' };
  const pts = getAvailableSkillPoints(skillState, pilotXp);
  if (pts.available <= 0) return { ok: false, reason: 'no_points' };
  const cur = Math.floor(Number(skillState.skillRanks[nodeId]) || 0);
  if (cur >= node.maxRank) return { ok: false, reason: 'maxed' };
  if (node.req && (Math.floor(Number(skillState.skillRanks[node.req]) || 0) < 1)) {
    return { ok: false, reason: 'prereq_locked', req: node.req };
  }
  skillState.skillRanks[nodeId] = cur + 1;
  return { ok: true, nodeId, newRank: cur + 1, remainingPoints: pts.available - 1 };
}

export function respecSkillTree(skillState) {
  if (!skillState) return false;
  skillState.skillRanks = {};
  return true;
}

export function equipRelicMod(skillState, modId) {
  const mod = V13_RELIC_MOD_CATALOG.find((m) => m.id === modId);
  if (!skillState || !mod) return { ok: false, reason: 'invalid' };
  if (!skillState.ownedModIds.includes(modId)) return { ok: false, reason: 'not_owned' };
  skillState.equippedRelicMods[mod.slot] = skillState.equippedRelicMods[mod.slot] === modId ? null : modId;
  return { ok: true, slot: mod.slot, equippedId: skillState.equippedRelicMods[mod.slot] };
}

export function overforgeWeapon(skillState, profile, weaponId, factionDiscount = 0) {
  if (!skillState || !profile || !weaponId) return { ok: false, reason: 'invalid' };
  const cur = clamp(Math.floor(Number(skillState.weaponOverforge[weaponId]) || 0), 0, 5);
  if (cur >= 5) return { ok: false, reason: 'maxed', tier: 5 };
  const mult = Math.max(0.5, 1.0 - clamp(Number(factionDiscount) || 0, 0, 0.4));
  const alloyCost = Math.max(4, Math.round((8 + cur * 10) * mult));
  const crCost = Math.round((220 + cur * 260) * mult);
  if ((skillState.refinedAlloy || 0) < alloyCost) return { ok: false, reason: 'alloy', alloyCost, crCost };
  if ((profile.salvageBank || 0) < crCost) return { ok: false, reason: 'funds', alloyCost, crCost };
  skillState.refinedAlloy -= alloyCost;
  profile.salvageBank -= crCost;
  skillState.weaponOverforge[weaponId] = cur + 1;
  return { ok: true, weaponId, newTier: cur + 1, alloyCost, crCost, salvageBank: profile.salvageBank, refinedAlloy: skillState.refinedAlloy };
}

export function rollV13LootDrop(skillState, { seed = 1337, sourceKind = 'enemy', depthM = 40, qualityBonus = 0 } = {}) {
  const rng = mulberry32((hashStringSeed(`v13loot_${seed}_${skillState?.totalLootCollected || 0}_${sourceKind}`) >>> 0));
  const qBoost = Math.max(0, Number(qualityBonus) || 0) + (sourceKind === 'boss' ? 0.55 : sourceKind === 'elite' ? 0.25 : 0) + clamp(depthM / 2000, 0, 0.35);

  // Soft + Hard Pity guarantees Abyssal+ every 8 drops and Sovereign/Mythic every 22 drops!
  if (skillState) {
    skillState.pityMisses = (skillState.pityMisses || 0) + 1;
    skillState.mythicPityMisses = (skillState.mythicPityMisses || 0) + 1;
  }
  let rarityId = 'common';
  const r = rng();
  const mythicP = Math.min(0.45, 0.02 + qBoost * 0.06 + (skillState?.mythicPityMisses >= 16 ? (skillState.mythicPityMisses - 15) * 0.09 : 0));
  const sovP = Math.min(0.60, 0.07 + qBoost * 0.14 + (skillState?.pityMisses >= 6 ? 0.18 : 0));
  const abyP = Math.min(0.72, 0.16 + qBoost * 0.22);
  const rareP = 0.34 + qBoost * 0.15;

  if ((skillState?.mythicPityMisses || 0) >= 22 || r < mythicP) rarityId = 'mythic';
  else if (sourceKind === 'boss' || r < mythicP + sovP) rarityId = 'sovereign';
  else if ((skillState?.pityMisses || 0) >= 8 || r < mythicP + sovP + abyP) rarityId = 'abyssal';
  else if (r < mythicP + sovP + abyP + rareP) rarityId = 'rare';

  if (skillState) {
    if (rarityId === 'abyssal' || rarityId === 'sovereign' || rarityId === 'mythic') skillState.pityMisses = 0;
    if (rarityId === 'mythic') skillState.mythicPityMisses = 0;
  }

  const rarity = V13_LOOT_RARITIES[rarityId];
  const pool = V13_RELIC_MOD_CATALOG.filter((m) => m.rarity === rarityId);
  const unowned = skillState ? pool.filter((m) => !skillState.ownedModIds.includes(m.id)) : pool;
  const pickPool = unowned.length > 0 ? unowned : pool;
  const mod = pickPool[Math.floor(rng() * pickPool.length)] || V13_RELIC_MOD_CATALOG[0];
  const isDuplicate = Boolean(skillState?.ownedModIds?.includes(mod.id));
  const salvageCr = Math.round((55 + depthM * 0.12) * rarity.powerMult);
  const alloy = rarity.alloyValue + (isDuplicate ? Math.round(rarity.alloyValue * 0.75) : 0);
  return { rarityId, rarity, mod, isDuplicate, salvageCr, alloy };
}

export function computeV13ProgressionBonuses(skillState = null, equippedWeaponId = 'twin_autocannon', factionMods = null) {
  const out = {
    damageMult: 0, coolMult: 0, weakPointMult: 0, heatCostReduce: 0, resonanceMult: 0,
    ordnanceDmgMult: 0, ventCapRefund: 0, breachDmgMult: 0, overdriveDurationBonus: 0,
    hpBonus: 0, armorBonus: 0, depthBonusM: 0, parryHealBonus: 0, anchoredDmgMult: 0,
    hazardResist: 0, breachHealBonus: 0, overdriveShieldBonus: 0, hullRegenPerSec: 0,
    thrustMult: 0, capBonus: 0, capRegenBonus: 0, sonarRangeMult: 0, lockRangeBonus: 0,
    lootMagnetM: 0, salvageMult: 0, xpMult: 0, lootQualityBonus: 0, breachSalvageMult: 0, alloyGainMult: 0,
    arcChainHits: 0, torpedoFanExtra: 0, parryNovaRadius: 0, phaseSlipCrit: 0,
  };
  const applyObj = (obj, mult = 1) => {
    if (!obj) return;
    for (const [k, v] of Object.entries(obj)) if (k in out) out[k] += (Number(v) || 0) * mult;
  };
  if (skillState?.skillRanks) {
    for (let i = 0; i < V13_SKILL_TREE_NODES.length; i++) {
      const n = V13_SKILL_TREE_NODES[i];
      const rk = Math.min(n.maxRank, Math.max(0, Math.floor(Number(skillState.skillRanks[n.id]) || 0)));
      if (rk > 0) applyObj(n.effect, rk);
    }
  }
  if (skillState?.equippedRelicMods) {
    for (const slot of ['weapon', 'chassis', 'optic']) {
      const id = skillState.equippedRelicMods[slot];
      const mod = id ? V13_RELIC_MOD_CATALOG.find((m) => m.id === id) : null;
      if (mod) applyObj(mod.bonus, 1);
    }
  }
  const forgeTier = clamp(Math.floor(Number(skillState?.weaponOverforge?.[equippedWeaponId]) || 0), 0, 5);
  if (forgeTier > 0) {
    out.damageMult += forgeTier * 0.08;
    out.coolMult += forgeTier * 0.06;
    out.resonanceMult += forgeTier * 0.06;
  }
  if (factionMods) {
    out.hpBonus += factionMods.bonusArmorHp || 0;
    out.weakPointMult += factionMods.weakPointBonus || 0;
    out.thrustMult += factionMods.thrustBonus || 0;
    out.salvageMult += (factionMods.salvageMult || 1) - 1;
    out.xpMult += (factionMods.xpMult || 1) - 1;
    out.lootQualityBonus += factionMods.lootQualityBonus || 0;
    out.sonarRangeMult += (factionMods.sonarRadiusMult || 1) - 1;
  }
  return out;
}
