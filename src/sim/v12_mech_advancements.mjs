// Ironreef v12.0: Deep Mech Suit Upgrades, Frame Mastery Evolutions, Multi-Slot Modules
// & Weapon Blueprint Crafting. Pure deterministic simulation (Zero DOM / Three.js / Math.random).

import { FRAME_MODULES } from './constants.mjs';
import { clamp } from './prng.mjs';
import { computePolynomialUpgradeCost } from './v10_economy_and_endgame.mjs';
import { getSuitPressureSpec } from './v11_abyss_and_suit.mjs';

export const V12_CORE_SYSTEMS = Object.freeze({
  pressure_hull: Object.freeze({
    id: 'pressure_hull',
    label: 'ARMOR & BALLAST',
    shortLabel: 'ARMOR',
    maxTier: 5,
    baseCost: 260,
    gainText: '+120 HP · +95M DEPTH · +24 ARMOR',
    desc: 'Reinforces titanium plating for deeper dives and tougher hits.',
    hpPerTier: 120,
    depthPerTier: 95,
    armorPerTier: 24,
  }),
  cavitation_jets: Object.freeze({
    id: 'cavitation_jets',
    label: 'HYDRO-THRUSTER JETS',
    shortLabel: 'JETS',
    maxTier: 5,
    baseCost: 260,
    gainText: '+8% SPEED · +10 CAP · +3.5 REGEN',
    desc: 'Faster underwater glide, stronger boost, and quicker energy recharge.',
    thrustMultPerTier: 0.08,
    capPerTier: 10,
    capRegenPerTier: 3.5,
  }),
  weapon_core: Object.freeze({
    id: 'weapon_core',
    label: 'WEAPON CORE & COOLING',
    shortLabel: 'WEAPONS',
    maxTier: 5,
    baseCost: 310,
    gainText: '+9% DMG · +12% COOL · -6% HEAT',
    desc: 'Stronger shots with cooler barrels so you fire longer without venting.',
    dmgMultPerTier: 0.09,
    coolMultPerTier: 0.12,
    heatCostReducePerTier: 0.06,
  }),
  resonance_winch: Object.freeze({
    id: 'resonance_winch',
    label: 'RESONANCE WINCH',
    shortLabel: 'HARPOON',
    maxTier: 5,
    baseCost: 300,
    gainText: '+12% STAGGER · +14% RIP DMG · +35 HEAL',
    desc: 'Breaks enemy armor faster and heals your mech on Harpoon Breach Rips.',
    resMultPerTier: 0.12,
    breachDmgMultPerTier: 0.14,
    breachHealPerTier: 35,
  }),
  sonar_optics: Object.freeze({
    id: 'sonar_optics',
    label: 'SONAR & OPTICS',
    shortLabel: 'SONAR',
    maxTier: 5,
    baseCost: 240,
    gainText: '+20% SONAR · +18M LOCK · +8% CRIT',
    desc: 'Brighter, farther sonar trails, longer lock-on, and stronger weak-point hits.',
    sonarRangePerTier: 0.20,
    lockRangePerTier: 18,
    weakPointPerTier: 0.08,
  }),
});

export const V12_CORE_SYSTEM_ORDER = Object.freeze([
  'pressure_hull',
  'cavitation_jets',
  'weapon_core',
  'resonance_winch',
  'sonar_optics',
]);

export const V12_FRAME_MASTERY_XP = Object.freeze([0, 350, 900, 1750, 3000]);

export const V12_FRAME_EVOLUTIONS = Object.freeze({
  breaker: Object.freeze([
    Object.freeze({ rank: 2, id: 'brk_stride', label: 'PELAGIC STRIDE', desc: '+10% swim speed & +15 Max Capacitor', bonus: Object.freeze({ thrustMult: 0.10, capBonus: 15 }) }),
    Object.freeze({ rank: 3, id: 'brk_siphon', label: 'RIP SIPHON CORE', desc: 'Breach Rips restore +90 HP & +12% stagger', bonus: Object.freeze({ breachHealBonus: 90, resonanceMult: 0.12 }) }),
    Object.freeze({ rank: 4, id: 'brk_overdrive', label: 'THERMAL BARRAGE', desc: '+2.0s Overdrive & -20% weapon heat', bonus: Object.freeze({ overdriveDurationBonus: 2.0, heatCostMult: -0.20 }) }),
    Object.freeze({ rank: 5, id: 'brk_sovereign', label: 'SOVEREIGN BREAKER', desc: '+12% all weapon damage & +120 Max HP', bonus: Object.freeze({ damageMult: 0.12, hpBonus: 120 }) }),
  ]),
  goliath: Object.freeze([
    Object.freeze({ rank: 2, id: 'gol_bastion', label: 'TITANIUM BASTION', desc: '+180 Max HP & +35 Armor Rating', bonus: Object.freeze({ hpBonus: 180, armorBonus: 35 }) }),
    Object.freeze({ rank: 3, id: 'gol_slag', label: 'MAGMA CAPACITORS', desc: '+15% damage & +15% faster cooling', bonus: Object.freeze({ damageMult: 0.15, coolMult: 0.15 }) }),
    Object.freeze({ rank: 4, id: 'gol_aegis', label: 'AEGIS REACTOR', desc: '+160 Overdrive shield & +80m crush depth', bonus: Object.freeze({ overdriveShieldBonus: 160, depthBonusM: 80 }) }),
    Object.freeze({ rank: 5, id: 'gol_sovereign', label: 'SOVEREIGN GOLIATH', desc: '+20% stagger & +45 Armor Rating', bonus: Object.freeze({ resonanceMult: 0.20, armorBonus: 45 }) }),
  ]),
  specter: Object.freeze([
    Object.freeze({ rank: 2, id: 'spc_slip', label: 'SLIPSTREAM FINS', desc: '+12% speed & +5.0 cap regen', bonus: Object.freeze({ thrustMult: 0.12, capRegenBonus: 5.0 }) }),
    Object.freeze({ rank: 3, id: 'spc_phantom', label: 'PHANTOM OPTICS', desc: '+28m lock range & +18% weak-point dmg', bonus: Object.freeze({ lockRangeBonus: 28, weakPointMult: 0.18 }) }),
    Object.freeze({ rank: 4, id: 'spc_clock', label: 'PHASE OVERCLOCK', desc: '+2.5s Overdrive & +12% weapon damage', bonus: Object.freeze({ overdriveDurationBonus: 2.5, damageMult: 0.12 }) }),
    Object.freeze({ rank: 5, id: 'spc_sovereign', label: 'SOVEREIGN SPECTER', desc: '+25% sonar range & +15% weak-point dmg', bonus: Object.freeze({ sonarRangeMult: 0.25, weakPointMult: 0.15 }) }),
  ]),
});

export const V12_WEAPON_CRAFT_COSTS = Object.freeze({
  thermal_plasma_lance: Object.freeze({ cost: 550, freeMission: 'M2' }),
  emp_shock_mine: Object.freeze({ cost: 600, freeMission: 'M3' }),
  rail_flechette: Object.freeze({ cost: 750, freeMission: 'M4' }),
  depth_charge_mortar: Object.freeze({ cost: 850, freeMission: 'M5' }),
});

export function normalizeCoreUpgrades(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const id of V12_CORE_SYSTEM_ORDER) {
    const spec = V12_CORE_SYSTEMS[id];
    out[id] = clamp(Math.floor(Number(src[id]) || 0), 0, spec.maxTier);
  }
  return out;
}

export function normalizeFrameMasteryXp(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const fid of ['breaker', 'goliath', 'specter']) {
    out[fid] = Math.max(0, Math.min(999999, Math.floor(Number(src[fid]) || 0)));
  }
  return out;
}

export function computeCoreSystemCost(systemId, currentTier = 0) {
  const spec = V12_CORE_SYSTEMS[systemId];
  if (!spec) return 999999;
  const tier = clamp(Math.floor(Number(currentTier) || 0), 0, spec.maxTier);
  if (tier >= spec.maxTier) return 0;
  return computePolynomialUpgradeCost(spec.baseCost, tier);
}

export function purchaseCoreSystemUpgrade(profile, systemId) {
  const spec = V12_CORE_SYSTEMS[systemId];
  if (!profile || !spec) return { ok: false, reason: 'invalid' };
  profile.upgrades = normalizeCoreUpgrades(profile.upgrades);
  const curTier = profile.upgrades[systemId] || 0;
  if (curTier >= spec.maxTier) return { ok: false, reason: 'maxed', tier: curTier };
  const cost = computeCoreSystemCost(systemId, curTier);
  const bank = Math.max(0, Number(profile.salvageBank) || 0);
  if (bank < cost) return { ok: false, reason: 'funds', cost, salvageBank: bank };
  profile.salvageBank = bank - cost;
  profile.upgrades[systemId] = curTier + 1;
  return {
    ok: true,
    systemId,
    label: spec.label,
    prevTier: curTier,
    newTier: curTier + 1,
    cost,
    salvageBank: profile.salvageBank,
    upgrades: { ...profile.upgrades },
  };
}

export function computeFrameMasteryRank(xp = 0, frameId = 'breaker') {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  let rank = 1;
  for (let i = 0; i < V12_FRAME_MASTERY_XP.length; i++) {
    if (safeXp >= V12_FRAME_MASTERY_XP[i]) rank = i + 1;
  }
  const curFloor = V12_FRAME_MASTERY_XP[rank - 1] || 0;
  const nextRankXp = rank < 5 ? V12_FRAME_MASTERY_XP[rank] : null;
  const progress01 = nextRankXp == null
    ? 1.0
    : clamp((safeXp - curFloor) / Math.max(1, nextRankXp - curFloor), 0, 1);
  const evoList = V12_FRAME_EVOLUTIONS[frameId] || V12_FRAME_EVOLUTIONS.breaker;
  const unlockedEvolutions = evoList.filter((e) => rank >= e.rank);
  return { rank, xp: safeXp, curFloorXp: curFloor, nextRankXp, progress01, unlockedEvolutions, allEvolutions: evoList };
}

export function addFrameMasteryXp(profile, frameId = 'breaker', deltaXp = 0) {
  if (!profile) return { leveledUp: false, prevRank: 1, newRank: 1, newEvolution: null };
  const fid = ['breaker', 'goliath', 'specter'].includes(frameId) ? frameId : 'breaker';
  profile.frameMasteryXp = normalizeFrameMasteryXp(profile.frameMasteryXp);
  const before = computeFrameMasteryRank(profile.frameMasteryXp[fid], fid);
  const add = Math.max(0, Math.round(Number(deltaXp) || 0));
  profile.frameMasteryXp[fid] += add;
  const after = computeFrameMasteryRank(profile.frameMasteryXp[fid], fid);
  const newEvo = after.rank > before.rank
    ? (after.allEvolutions.find((e) => e.rank === after.rank) || null)
    : null;
  return {
    frameId: fid,
    addedXp: add,
    xp: after.xp,
    prevRank: before.rank,
    newRank: after.rank,
    leveledUp: after.rank > before.rank,
    newEvolution: newEvo,
  };
}

export function computeMechPowerRating({
  upgrades = null,
  suitPressureTier = 1,
  masteryRank = 1,
  equippedModCount = 0,
} = {}) {
  const up = normalizeCoreUpgrades(upgrades);
  const sysSum = V12_CORE_SYSTEM_ORDER.reduce((acc, id) => acc + (up[id] || 0), 0);
  const suitPts = Math.max(1, Math.min(5, Math.floor(Number(suitPressureTier) || 1))) * 120;
  const rankPts = Math.max(1, Math.min(5, Math.floor(Number(masteryRank) || 1))) * 85;
  return 100 + sysSum * 55 + suitPts + rankPts + Math.max(0, equippedModCount) * 70;
}

export function computeMechAdvancementModifiers(
  frameId = 'breaker',
  upgrades = null,
  frameMasteryXp = null,
  equippedMods = [],
  suitPressureTier = 1
) {
  const up = normalizeCoreUpgrades(upgrades);
  const fid = ['breaker', 'goliath', 'specter'].includes(frameId) ? frameId : 'breaker';
  const rawXp = typeof frameMasteryXp === 'number' ? frameMasteryXp : (frameMasteryXp?.[fid] || 0);
  const mastery = computeFrameMasteryRank(rawXp, fid);

  let hpBonus = up.pressure_hull * V12_CORE_SYSTEMS.pressure_hull.hpPerTier;
  let armorRating = up.pressure_hull * V12_CORE_SYSTEMS.pressure_hull.armorPerTier;
  let depthBonusM = up.pressure_hull * V12_CORE_SYSTEMS.pressure_hull.depthPerTier;
  let thrustMult = 1.0 + up.cavitation_jets * V12_CORE_SYSTEMS.cavitation_jets.thrustMultPerTier;
  let capBonus = up.cavitation_jets * V12_CORE_SYSTEMS.cavitation_jets.capPerTier;
  let capRegenBonus = up.cavitation_jets * V12_CORE_SYSTEMS.cavitation_jets.capRegenPerTier;
  let damageMult = 1.0 + up.weapon_core * V12_CORE_SYSTEMS.weapon_core.dmgMultPerTier;
  let coolMult = 1.0 + up.weapon_core * V12_CORE_SYSTEMS.weapon_core.coolMultPerTier;
  let heatCostMult = Math.max(0.55, 1.0 - up.weapon_core * V12_CORE_SYSTEMS.weapon_core.heatCostReducePerTier);
  let resonanceMult = 1.0 + up.resonance_winch * V12_CORE_SYSTEMS.resonance_winch.resMultPerTier;
  let breachDamageMult = 1.0 + up.resonance_winch * V12_CORE_SYSTEMS.resonance_winch.breachDmgMultPerTier;
  let breachHealBonus = up.resonance_winch * V12_CORE_SYSTEMS.resonance_winch.breachHealPerTier;
  let sonarRangeMult = 1.0 + up.sonar_optics * V12_CORE_SYSTEMS.sonar_optics.sonarRangePerTier;
  let lockRangeBonus = up.sonar_optics * V12_CORE_SYSTEMS.sonar_optics.lockRangePerTier;
  let weakPointMult = 1.0 + up.sonar_optics * V12_CORE_SYSTEMS.sonar_optics.weakPointPerTier;
  let overdriveDurationBonus = 0;
  let overdriveShieldBonus = 0;

  for (let i = 0; i < mastery.unlockedEvolutions.length; i++) {
    const b = mastery.unlockedEvolutions[i].bonus || {};
    if (b.hpBonus) hpBonus += b.hpBonus;
    if (b.armorBonus) armorRating += b.armorBonus;
    if (b.depthBonusM) depthBonusM += b.depthBonusM;
    if (b.thrustMult) thrustMult += b.thrustMult;
    if (b.capBonus) capBonus += b.capBonus;
    if (b.capRegenBonus) capRegenBonus += b.capRegenBonus;
    if (b.damageMult) damageMult += b.damageMult;
    if (b.coolMult) coolMult += b.coolMult;
    if (b.heatCostMult) heatCostMult = Math.max(0.50, heatCostMult + b.heatCostMult);
    if (b.resonanceMult) resonanceMult += b.resonanceMult;
    if (b.breachHealBonus) breachHealBonus += b.breachHealBonus;
    if (b.sonarRangeMult) sonarRangeMult += b.sonarRangeMult;
    if (b.lockRangeBonus) lockRangeBonus += b.lockRangeBonus;
    if (b.weakPointMult) weakPointMult += b.weakPointMult;
    if (b.overdriveDurationBonus) overdriveDurationBonus += b.overdriveDurationBonus;
    if (b.overdriveShieldBonus) overdriveShieldBonus += b.overdriveShieldBonus;
  }

  // Hyperbolic EHP mitigation: armor / (armor + 200) -> strictly linear EHP, never hits 100%
  const armorMitigation = armorRating > 0 ? clamp(armorRating / (armorRating + 200), 0, 0.58) : 0;
  const suitTier = clamp(Math.floor(Number(suitPressureTier) || 1), 1, 5);
  const thrusterVisualTier = clamp(Math.max(suitTier, 1 + Math.floor(up.cavitation_jets / 1.5)), 1, 5);

  return {
    frameId: fid,
    masteryRank: mastery.rank,
    hpBonus: Math.round(hpBonus),
    armorRating: Math.round(armorRating),
    armorMitigation: Math.round(armorMitigation * 1000) / 1000,
    depthBonusM: Math.round(depthBonusM),
    thrustMult: Math.round(thrustMult * 1000) / 1000,
    capBonus: Math.round(capBonus),
    capRegenBonus: Math.round(capRegenBonus * 10) / 10,
    damageMult: Math.round(damageMult * 1000) / 1000,
    coolMult: Math.round(coolMult * 1000) / 1000,
    heatCostMult: Math.round(heatCostMult * 1000) / 1000,
    resonanceMult: Math.round(resonanceMult * 1000) / 1000,
    breachDamageMult: Math.round(breachDamageMult * 1000) / 1000,
    breachHealBonus: Math.round(breachHealBonus),
    sonarRangeMult: Math.round(sonarRangeMult * 1000) / 1000,
    lockRangeBonus: Math.round(lockRangeBonus),
    weakPointMult: Math.round(weakPointMult * 1000) / 1000,
    overdriveDurationBonus,
    overdriveShieldBonus,
    thrusterVisualTier,
    powerRating: computeMechPowerRating({
      upgrades: up,
      suitPressureTier: suitTier,
      masteryRank: mastery.rank,
      equippedModCount: Array.isArray(equippedMods) ? equippedMods.length : 0,
    }),
    suitRatedDepthM: getSuitPressureSpec(suitTier).ratedDepthM,
  };
}

export function purchaseFrameModule(profile, moduleId) {
  const mod = FRAME_MODULES[moduleId];
  if (!profile || !mod) return { ok: false, reason: 'invalid' };
  profile.unlockedMods = profile.unlockedMods && typeof profile.unlockedMods === 'object' ? profile.unlockedMods : {};
  if (profile.unlockedMods[moduleId]) return { ok: false, reason: 'owned' };
  const bank = Math.max(0, Number(profile.salvageBank) || 0);
  if (bank < mod.cost) return { ok: false, reason: 'funds', cost: mod.cost, salvageBank: bank };
  profile.salvageBank = bank - mod.cost;
  profile.unlockedMods[moduleId] = true;
  return { ok: true, moduleId, cost: mod.cost, salvageBank: profile.salvageBank };
}

export function equipFrameModule(profile, frameId, moduleId) {
  const mod = FRAME_MODULES[moduleId];
  if (!profile || !mod || mod.frameId !== frameId) return { ok: false, reason: 'invalid' };
  if (!profile.unlockedMods?.[moduleId]) return { ok: false, reason: 'locked' };
  profile.equippedModByFrame = profile.equippedModByFrame && typeof profile.equippedModByFrame === 'object'
    ? profile.equippedModByFrame
    : { breaker: null, goliath: null, specter: null };
  profile.equippedModByFrame[frameId] = moduleId;
  return { ok: true, frameId, moduleId };
}

export function craftWeaponBlueprint(profile, v8Campaign, weaponId) {
  const spec = V12_WEAPON_CRAFT_COSTS[weaponId];
  if (!profile || !v8Campaign || !spec) return { ok: false, reason: 'invalid' };
  v8Campaign.unlockedWeaponIds = Array.isArray(v8Campaign.unlockedWeaponIds)
    ? v8Campaign.unlockedWeaponIds
    : ['twin_autocannon', 'acoustic_torpedo'];
  if (v8Campaign.unlockedWeaponIds.includes(weaponId)) return { ok: false, reason: 'owned' };
  const bank = Math.max(0, Number(profile.salvageBank) || 0);
  if (bank < spec.cost) return { ok: false, reason: 'funds', cost: spec.cost, salvageBank: bank };
  profile.salvageBank = bank - spec.cost;
  v8Campaign.unlockedWeaponIds.push(weaponId);
  return { ok: true, weaponId, cost: spec.cost, salvageBank: profile.salvageBank };
}
