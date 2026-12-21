// Pure deterministic v5.0 Synergies, Expanded Augments (24), Slot-C Modules (9),
// Paint-Mask Liveries (6), 24 Steam-Mapped Achievements & Daily Bounty Directives.
// Zero DOM / Zero Three.js dependencies.

import { hashStringSeed, mulberry32 } from './prng.mjs';

export const V5_EXTRA_AUGMENTS = Object.freeze({
  pressure_vent_cells: {
    id: 'pressure_vent_cells',
    name: 'Pressure-Vent Cells',
    rarity: 'common',
    synergyTags: ['thermal', 'capacitor'],
    summary: '+12% capacitor recharge & -20% vent/brine hazard damage.',
    effects: { capRegenMult: 0.12, hazardResist: 0.20 },
  },
  ballast_trim_fins: {
    id: 'ballast_trim_fins',
    name: 'Ballast Trim Fins',
    rarity: 'common',
    synergyTags: ['mobility'],
    summary: '+10% thruster surge & +1.5m Mag-Lock anchor range.',
    effects: { thrustMult: 0.10, magLockRangeBonus: 1.5 },
  },
  sonar_echo_baffles: {
    id: 'sonar_echo_baffles',
    name: 'Sonar Echo Baffles',
    rarity: 'common',
    synergyTags: ['sonar', 'resonance'],
    summary: '+25m lock-on range & +12% hull resonance stagger.',
    effects: { lockRangeBonus: 25, resonanceMult: 0.12 },
  },
  reinforced_bulkhead: {
    id: 'reinforced_bulkhead',
    name: 'Reinforced Bulkhead',
    rarity: 'common',
    synergyTags: ['armor'],
    summary: '+90m crush-depth rating & +18% vault crack speed.',
    effects: { crushDepthBonus: 90, vaultSpeedMult: 0.18 },
  },
  curse_conduit_coil: {
    id: 'curse_conduit_coil',
    name: 'Curse Conduit Coil',
    rarity: 'abyssal',
    synergyTags: ['curse', 'damage'],
    summary: '+10% weapon damage & +18% extraction payout bonus.',
    effects: { primaryDamageMult: 0.10, extractionMultBonus: 0.18 },
  },
  vortex_dampener_rig: {
    id: 'vortex_dampener_rig',
    name: 'Vortex Dampener Rig',
    rarity: 'abyssal',
    synergyTags: ['mobility', 'anchor'],
    summary: '+40% current/vortex resistance & +18% anchored fire rate.',
    effects: { currentResistBonus: 0.40, magLockFireRateMult: 0.18 },
  },
  tether_breaker_spools: {
    id: 'tether_breaker_spools',
    name: 'Tether Breaker Spools',
    rarity: 'abyssal',
    synergyTags: ['harpoon', 'slam'],
    summary: '-20% harpoon cooldown & +30% harpoon slam impact.',
    effects: { harpoonCdReduction: 0.20, slamDamageMult: 0.30 },
  },
  aegis_pulse_matrix: {
    id: 'aegis_pulse_matrix',
    name: 'Aegis Pulse Matrix',
    rarity: 'abyssal',
    synergyTags: ['parry', 'overdrive'],
    summary: '+25% parry reflect damage & +15% Overdrive charge gain.',
    effects: { parryReflectMult: 0.25, overdriveGainMult: 0.15 },
  },
  leviathan_bane_core: {
    id: 'leviathan_bane_core',
    name: 'Leviathan-Bane Core',
    rarity: 'relic',
    synergyTags: ['damage', 'direct_core'],
    summary: '+18% damage, +22% resonance & +0.25x Direct-Core crit.',
    effects: { primaryDamageMult: 0.18, resonanceMult: 0.22, directCoreBonus: 0.25 },
  },
  pelagic_overclock_bus: {
    id: 'pelagic_overclock_bus',
    name: 'Pelagic Overclock Bus',
    rarity: 'relic',
    synergyTags: ['capacitor', 'overdrive'],
    summary: '+25 max capacitor, +20% regen & +2.0s Overdrive duration.',
    effects: { maxCapBonus: 25, capRegenMult: 0.20, overdriveDurationBonus: 2.0 },
  },
  hadal_breach_reactor: {
    id: 'hadal_breach_reactor',
    name: 'Hadal Breach Reactor',
    rarity: 'relic',
    synergyTags: ['harpoon', 'sustain'],
    summary: 'Breach Rip heals +120 HP, +20 Overdrive & +25% shield pierce.',
    effects: { breachHeal: 120, breachOverdriveBonus: 20, shieldPierceBonus: 0.25 },
  },
  singularity_prism_lens: {
    id: 'singularity_prism_lens',
    name: 'Singularity Prism Lens',
    rarity: 'relic',
    synergyTags: ['sonar', 'parry'],
    summary: '+45m lock range, +3.0s sonar tag & +22 Overdrive on deflect.',
    effects: { lockRangeBonus: 45, sonarTagBonusSec: 3.0, parryOverdriveBonus: 22 },
  },
});

export const AUGMENT_SYNERGY_PAIRS = Object.freeze([
  Object.freeze({
    id: 'shatter_winch',
    label: 'SHATTER WINCH',
    pair: Object.freeze(['cryo_cavitation', 'slingshot_mine_whip']),
    rarity: 'abyssal',
    colorHex: '#38bdf8',
    summary: '+35% harpoon slam burst & +20 capacitor on staggered shatter.',
    bonus: Object.freeze({ slamDamageMult: 0.35, staggerShatterCapRefund: 20 }),
  }),
  Object.freeze({
    id: 'resonance_conduit',
    label: 'RESONANCE CONDUIT',
    pair: Object.freeze(['overcharged_parry', 'hadal_resonance_lance']),
    rarity: 'relic',
    colorHex: '#f43f5e',
    summary: 'Deflecting grants a 4.0s +25% Direct-Core punish window.',
    bonus: Object.freeze({ parryDirectCoreWindowSec: 4.0, directCoreBonus: 0.25 }),
  }),
  Object.freeze({
    id: 'abyssal_leech',
    label: 'ABYSSAL LEECH',
    pair: Object.freeze(['twin_harpoon_capacitor', 'abyssal_overdrive_core']),
    rarity: 'relic',
    colorHex: '#e879f9',
    summary: 'Breach Rips extend active Overdrive Surge by +1.5s.',
    bonus: Object.freeze({ breachOverdriveExtendSec: 1.5, overdriveDurationBonus: 1.5 }),
  }),
  Object.freeze({
    id: 'thermal_juggernaut',
    label: 'THERMAL JUGGERNAUT',
    pair: Object.freeze(['brine_coated_plating', 'mag_anchor_braces']),
    rarity: 'abyssal',
    colorHex: '#f59e0b',
    summary: 'Mag-Locked hull regenerates +12 HP/s while anchored.',
    bonus: Object.freeze({ magLockRegenHpPerSec: 12 }),
  }),
  Object.freeze({
    id: 'acoustic_predator',
    label: 'ACOUSTIC PREDATOR',
    pair: Object.freeze(['biolum_tracking', 'hydro_capacitor_coil']),
    rarity: 'common',
    colorHex: '#22d3ee',
    summary: 'Sonar-tagged kills refund 35% Active Sonar cooldown.',
    bonus: Object.freeze({ sonarKillCdRefundFrac: 0.35 }),
  }),
  Object.freeze({
    id: 'cursed_harvester',
    label: 'CURSED HARVESTER',
    pair: Object.freeze(['relic_siphon_winch', 'curse_conduit_coil']),
    rarity: 'relic',
    colorHex: '#fbbf24',
    summary: 'Each Cursed Relic stack grants +12% weapon damage.',
    bonus: Object.freeze({ damagePerCurseStack: 0.12 }),
  }),
]);

export function computeActiveSynergies(augmentIds = []) {
  if (!Array.isArray(augmentIds) || augmentIds.length < 2) return [];
  const owned = new Set(augmentIds);
  const active = [];
  for (let i = 0; i < AUGMENT_SYNERGY_PAIRS.length; i++) {
    const syn = AUGMENT_SYNERGY_PAIRS[i];
    if (owned.has(syn.pair[0]) && owned.has(syn.pair[1])) {
      active.push(syn);
    }
  }
  return active;
}

export function applySynergyModifiers(baseMods, augmentIds = [], curseStacks = 0) {
  const mods = baseMods || {};
  const active = computeActiveSynergies(augmentIds);
  mods.activeSynergies = active.map((s) => s.id);
  mods.staggerShatterCapRefund = 0;
  mods.parryDirectCoreWindowSec = 0;
  mods.breachOverdriveExtendSec = 0;
  mods.magLockRegenHpPerSec = 0;
  mods.sonarKillCdRefundFrac = 0;
  mods.damagePerCurseStack = 0;
  for (let i = 0; i < active.length; i++) {
    const b = active[i].bonus;
    if (b.slamDamageMult) mods.slamDamageMult = (mods.slamDamageMult || 1.0) + b.slamDamageMult;
    if (b.staggerShatterCapRefund) mods.staggerShatterCapRefund += b.staggerShatterCapRefund;
    if (b.parryDirectCoreWindowSec) mods.parryDirectCoreWindowSec = Math.max(mods.parryDirectCoreWindowSec, b.parryDirectCoreWindowSec);
    if (b.directCoreBonus) mods.directCoreBonus = (mods.directCoreBonus || 0) + b.directCoreBonus;
    if (b.breachOverdriveExtendSec) mods.breachOverdriveExtendSec += b.breachOverdriveExtendSec;
    if (b.overdriveDurationBonus) mods.overdriveDurationBonus = (mods.overdriveDurationBonus || 0) + b.overdriveDurationBonus;
    if (b.magLockRegenHpPerSec) mods.magLockRegenHpPerSec += b.magLockRegenHpPerSec;
    if (b.sonarKillCdRefundFrac) mods.sonarKillCdRefundFrac = Math.min(0.8, mods.sonarKillCdRefundFrac + b.sonarKillCdRefundFrac);
    if (b.damagePerCurseStack) mods.damagePerCurseStack += b.damagePerCurseStack;
  }
  if (mods.damagePerCurseStack > 0 && curseStacks > 0) {
    mods.primaryDamageMult = (mods.primaryDamageMult || 1.0) + mods.damagePerCurseStack * curseStacks;
  }
  return mods;
}

export const V5_EXTRA_FRAME_MODULES = Object.freeze({
  breaker_sonic_ram: {
    id: 'breaker_sonic_ram',
    frameId: 'breaker',
    slot: 'C',
    label: 'SONIC RAM THRUSTERS',
    desc: '+18% Boost Speed & +25% Resonance on Boost Shots',
    cost: 680,
  },
  goliath_magma_mortar: {
    id: 'goliath_magma_mortar',
    frameId: 'goliath',
    slot: 'C',
    label: 'MAGMA CORE MORTAR',
    desc: '+22% Blast Radius & Bonus Thermal Burn',
    cost: 720,
  },
  specter_phantom_reel: {
    id: 'specter_phantom_reel',
    frameId: 'specter',
    slot: 'C',
    label: 'PHANTOM REEL WINCH',
    desc: '+18m Harpoon Range & Silent Reel Cloak',
    cost: 700,
  },
});

export const V5_EXTRA_LIVERIES = Object.freeze({
  trench_obsidian: {
    id: 'trench_obsidian',
    label: 'TRENCH OBSIDIAN',
    tintHex: '#1f2937',
    accentHex: '#f43f5e',
    rimHex: '#f43f5e',
    swatchHex: '#18181b',
    paintMaskOnly: true,
    cost: 750,
  },
  pelagic_gold_ace: {
    id: 'pelagic_gold_ace',
    label: 'PELAGIC GOLD ACE',
    tintHex: '#eab308',
    accentHex: '#0f172a',
    rimHex: '#f59e0b',
    swatchHex: '#b45309',
    paintMaskOnly: true,
    cost: 900,
  },
});

const ach = (id, title, desc, icon, check) => Object.freeze({ id, i18nKey: `ach.${id}`, title, desc, icon, check });

export const IRONREEF_ACHIEVEMENTS = Object.freeze([
  ach('first_dive', 'First Descent', 'Complete your first expedition dive.', 'compass', (c) => (c.dives || 0) >= 1),
  ach('first_victory', 'Surface Cleared', 'Extract successfully from any operation.', 'bell', (c) => (c.wins || 0) >= 1),
  ach('op1_clear', 'Reef Reclaimed', 'Complete OP 01 Reef Reclamation.', 'shield', (c, m) => m?.opId === 'op_1_sunlit_shelf' && m?.victory),
  ach('op2_clear', 'Graveyard Purged', 'Complete OP 02 Graveyard Purge.', 'mine', (c, m) => m?.opId === 'op_2_dreadnought_purge' && m?.victory),
  ach('op3_clear', 'Charybdis Broken', 'Complete OP 03 Project Charybdis.', 'boss', (c, m) => m?.opId === 'op_3_charybdis_abyss' && m?.victory),
  ach('op4_clear', 'Apex Sovereign', 'Complete OP 04 Hadal Core Showdown.', 'crown', (c, m) => m?.opId === 'op_4_apex_boss_raid' && m?.victory),
  ach('deepwater_parrier', 'Deepwater Parrier', 'Land 10 Counter-Pulse parries.', 'parry', (c) => (c.parries || 0) >= 10),
  ach('breach_artist', 'Breach Artist', 'Execute 10 Harpoon Breach Rips.', 'harpoon', (c) => (c.breachRips || 0) >= 10),
  ach('hydro_dancer', 'Hydro-Graze Ace', 'Trigger 15 Hydro-Graze evades.', 'boost', (c) => (c.hydroGrazes || 0) >= 15),
  ach('chain_reaction', 'Chain Reaction', 'Detonate 12 magnetic sea-mines.', 'mine', (c) => (c.minesCleared || 0) >= 12),
  ach('hadal_conqueror', 'Hadal Conqueror', 'Reach depth below -400 meters.', 'depth', (c) => (c.maxDepthM || 0) >= 400),
  ach('zero_casualty_apex', 'Zero-Casualty Apex', 'Win OP 04 with all 3 reinforcements left.', 'star', (c, m) => m?.opId === 'op_4_apex_boss_raid' && m?.victory && (m?.reinforcementsLeft ?? 0) >= 3),
  ach('synergy_architect', 'Synergy Architect', 'Activate any Named Augment Synergy pair.', 'synergy', (c, m) => (m?.activeSynergies?.length || 0) >= 1 || (c.synergiesActivated || 0) >= 1),
  ach('triple_synergy', 'Resonance Master', 'Activate 2+ synergies in one dive.', 'synergy', (c, m) => (m?.activeSynergies?.length || 0) >= 2),
  ach('s_rank_pilot', 'S-Rank Diver', 'Earn an S grade on any operation.', 'rank', (c, m) => m?.grade === 'S' || (c.sRanks || 0) >= 1),
  ach('kraken_slayer', 'Reactor Breached', 'Defeat AEGIS KRAKEN-CORE.', 'boss', (c) => (c.krakenKills || 0) >= 1),
  ach('leviathan_slayer', 'Trench Monarch', 'Defeat Charybdis Leviathan.', 'boss', (c) => (c.bossKills || 0) >= 1),
  ach('salvage_magnate', 'Salvage Magnate', 'Accumulate 10,000 lifetime salvage.', 'coin', (c) => (c.totalSalvage || 0) >= 10000),
  ach('cursed_greed', 'Cursed Greed', 'Extract while carrying a 6x Hadal Singularity.', 'relic', (c, m) => m?.victory && (m?.maxRelicTier || 0) >= 6),
  ach('codex_archivist', 'Black-Box Archivist', 'Decrypt 8 or more Black-Box Codex entries.', 'codex', (c) => (c.codexCount || 0) >= 8),
  ach('endless_survivor', 'Abyssal Endurance', 'Bank 3,000+ salvage in Endless Abyss.', 'endless', (c) => (c.endlessBestSalvage || 0) >= 3000),
  ach('veteran_breaker', 'Ironreef Veteran', 'Score 100 total hostile eliminations.', 'target', (c) => (c.kills || 0) >= 100),
  ach('prologue_graduate', 'Dive-Bell Certified', 'Finish or graduate the Drop Prologue.', 'check', (c) => Boolean(c.prologueDone)),
  ach('pvpve_victor', 'Syndicate Champion', 'Win a 2v2 Syndicate Clash match.', 'trophy', (c, m) => m?.opId === 'pvpve_2v2' && m?.victory),
]);

export function evaluateAchievements(careerStats = {}, matchSummary = null, alreadyUnlockedIds = []) {
  const unlocked = new Set(Array.isArray(alreadyUnlockedIds) ? alreadyUnlockedIds : []);
  const newlyUnlocked = [];
  for (let i = 0; i < IRONREEF_ACHIEVEMENTS.length; i++) {
    const a = IRONREEF_ACHIEVEMENTS[i];
    if (unlocked.has(a.id)) continue;
    let passed = false;
    try { passed = Boolean(a.check(careerStats, matchSummary)); } catch (_) { passed = false; }
    if (passed) {
      unlocked.add(a.id);
      newlyUnlocked.push(a);
    }
  }
  return { unlockedIds: Array.from(unlocked), newlyUnlocked };
}

const BOUNTY_POOL = Object.freeze([
  Object.freeze({ id: 'bounty_parry_3', label: 'PARRY 3 INCOMING STRIKES', goal: 3, rewardCr: 180, metric: 'parries' }),
  Object.freeze({ id: 'bounty_breach_2', label: 'EXECUTE 2 BREACH RIPS', goal: 2, rewardCr: 220, metric: 'breachRips' }),
  Object.freeze({ id: 'bounty_mines_3', label: 'CLEAR 3 SEA-MINES', goal: 3, rewardCr: 160, metric: 'minesCleared' }),
  Object.freeze({ id: 'bounty_vault_2', label: 'CRACK 2 BLACK-BOX VAULTS', goal: 2, rewardCr: 200, metric: 'vaultsCracked' }),
  Object.freeze({ id: 'bounty_depth_250', label: 'SURVIVE BELOW -250M', goal: 250, rewardCr: 210, metric: 'maxDepthM' }),
  Object.freeze({ id: 'bounty_kills_12', label: 'NEUTRALIZE 12 HOSTILES', goal: 12, rewardCr: 190, metric: 'kills' }),
]);

export function generateDailyBountyDirectives(seed = 20261219, count = 3) {
  const s = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(String(seed));
  const rng = mulberry32(s);
  const pool = [...BOUNTY_POOL];
  const out = [];
  const target = Math.min(count, pool.length);
  for (let i = 0; i < target; i++) {
    const idx = Math.floor(rng() * pool.length);
    out.push({ ...pool.splice(idx, 1)[0], progress: 0, completed: false });
  }
  return out;
}
