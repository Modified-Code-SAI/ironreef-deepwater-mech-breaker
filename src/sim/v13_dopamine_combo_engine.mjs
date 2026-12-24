// Ironreef v13.0: Live Combat Style & Combo Multiplier Engine (D -> SSS ABYSSAL),
// Physical 3D Underwater World Loot Entity Stepper, Killstreak Callouts & Bestiary Mastery.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random).

import { clamp } from './prng.mjs';
import { rollV13LootDrop } from './v13_skill_tree_and_loot.mjs';

export const V13_STYLE_TIERS = Object.freeze([
  Object.freeze({ grade: 'D', title: 'DIVER', minScore: 0, mult: 1.0, colorHex: '#94A3B8', decayPerSec: 12 }),
  Object.freeze({ grade: 'C', title: 'CRUSHER', minScore: 80, mult: 1.15, colorHex: '#38BDF8', decayPerSec: 16 }),
  Object.freeze({ grade: 'B', title: 'BREAKER', minScore: 190, mult: 1.35, colorHex: '#22D3EE', decayPerSec: 21 }),
  Object.freeze({ grade: 'A', title: 'APEX', minScore: 340, mult: 1.60, colorHex: '#2DD4BF', decayPerSec: 27 }),
  Object.freeze({ grade: 'S', title: 'SAVAGE', minScore: 530, mult: 1.90, colorHex: '#F59E0B', decayPerSec: 34 }),
  Object.freeze({ grade: 'SS', title: 'SOVEREIGN', minScore: 760, mult: 2.20, colorHex: '#FB7185', decayPerSec: 42 }),
  Object.freeze({ grade: 'SSS', title: 'ABYSSAL GOD', minScore: 1050, mult: 2.50, colorHex: '#E879F9', decayPerSec: 52 }),
]);

export const V13_BESTIARY_ENTRIES = Object.freeze([
  Object.freeze({ id: 'manta_drone', name: 'MANTA-DRONE INTERCEPTOR', biome: 'Coral Shelf / Kelp', weakPoint: 'Dorsal Thruster Spine', tactic: 'Parry [X] its gold ram-telegraph for instant stagger.', masteryGoal: 12, bonusText: '+5% Damage vs Mantas' }),
  Object.freeze({ id: 'dredge_walker', name: 'DREDGE-WALKER SIEGE RIG', biome: 'Dreadnoughts / Chasm', weakPoint: 'Rear Thermal Core', tactic: 'Use Plasma Lance or flank shots to bypass frontal plate.', masteryGoal: 10, bonusText: '+5% Stagger vs Walkers' }),
  Object.freeze({ id: 'siren_angler', name: 'SIREN ANGLER AMBUSH UNIT', biome: 'Kelp / Abyssal Trench', weakPoint: 'Bioluminescent Lure Orb', tactic: 'Ping Sonar [Q] to expose stealth cloaks & break jammer.', masteryGoal: 8, bonusText: '+10% Salvage vs Sirens' }),
  Object.freeze({ id: 'leech_swarmer', name: 'LEECH-SWARMER PARASITE', biome: 'Wrecks / Hadal Void', weakPoint: 'Siphon Mandible', tactic: 'One Counter-Pulse Parry [X] shatters all latched leeches.', masteryGoal: 15, bonusText: '+8 Cap on Leech Kill' }),
  Object.freeze({ id: 'shield_tender', name: 'AEGIS SHIELD-TENDER', biome: 'Dreadnoughts / Trench', weakPoint: 'Tether Emitter Ring', tactic: 'Destroy Tenders first to drop the 40% DR tether on Elites.', masteryGoal: 8, bonusText: '+12% Shield Pierce' }),
  Object.freeze({ id: 'kraken_core', name: 'AEGIS KRAKEN-CORE (BOSS)', biome: 'Reactor Bay / Crucible', weakPoint: '3 Orbiting Cooling Pylons', tactic: 'Shatter pylons first, dive under crimson laser grid, parry lances.', masteryGoal: 2, bonusText: '+15% Boss Salvage' }),
  Object.freeze({ id: 'charybdis_leviathan', name: 'CHARYBDIS LEVIATHAN (APEX)', biome: 'Hadal Throne / Singularity', weakPoint: '3 Spine Resonance Nodes', tactic: 'Mag-Lock Anchor [C] during Phase 2 Maelstrom Vortex!', masteryGoal: 2, bonusText: '+20% Abyssal Alloy' }),
]);

const ACTION_STYLE_POINTS = Object.freeze({
  hit: 14,
  crit: 34,
  stagger: 55,
  parry: 95,
  breach_rip: 115,
  hydro_graze: 60,
  mine_detonate: 65,
  enemy_kill: 85,
  elite_kill: 165,
  boss_kill: 380,
  loot_pickup: 30,
});

export function resolveStyleTier(score = 0) {
  const s = Math.max(0, Number(score) || 0);
  let tier = V13_STYLE_TIERS[0];
  let next = V13_STYLE_TIERS[1] || null;
  for (let i = 0; i < V13_STYLE_TIERS.length; i++) {
    if (s >= V13_STYLE_TIERS[i].minScore) {
      tier = V13_STYLE_TIERS[i];
      next = V13_STYLE_TIERS[i + 1] || null;
    }
  }
  const progress01 = next
    ? clamp((s - tier.minScore) / Math.max(1, next.minScore - tier.minScore), 0, 1)
    : 1.0;
  return { ...tier, score: Math.round(s), nextScore: next ? next.minScore : null, progress01 };
}

export function createDefaultComboState() {
  return {
    score: 0,
    comboCount: 0,
    killStreak: 0,
    streakTimer: 0,
    holdTimer: 0,
    peakGrade: 'D',
    lastActionLabel: '',
    worldLootDrops: [],
    nextLootUid: 1,
    bestiaryKills: {},
  };
}

export function recordStyleAction(combo, actionKind, label = '') {
  if (!combo) return null;
  const prevTier = resolveStyleTier(combo.score);
  const pts = ACTION_STYLE_POINTS[actionKind] || 15;
  combo.score = Math.min(1400, (combo.score || 0) + pts);
  combo.comboCount = (combo.comboCount || 0) + 1;
  combo.holdTimer = 3.6;
  if (label) combo.lastActionLabel = label;

  let callout = null;
  if (actionKind === 'enemy_kill' || actionKind === 'elite_kill' || actionKind === 'boss_kill') {
    combo.killStreak = (combo.killStreak || 0) + 1;
    combo.streakTimer = 9.0;
    if (combo.killStreak === 2) callout = 'DOUBLE BREACH';
    else if (combo.killStreak === 3) callout = 'TRIPLE TAKEDOWN';
    else if (combo.killStreak === 5) callout = 'ABYSSAL RAMPAGE';
    else if (combo.killStreak >= 8 && combo.killStreak % 4 === 0) callout = 'SOVEREIGN UNSTOPPABLE';
  }
  const nextTier = resolveStyleTier(combo.score);
  const rankUp = nextTier.minScore > prevTier.minScore;
  if (nextTier.minScore > resolveStyleTier(0).minScore) {
    const peakIdx = V13_STYLE_TIERS.findIndex((t) => t.grade === combo.peakGrade);
    const curIdx = V13_STYLE_TIERS.findIndex((t) => t.grade === nextTier.grade);
    if (curIdx > peakIdx) combo.peakGrade = nextTier.grade;
  }
  return { tier: nextTier, rankUp, callout, addedPts: pts, comboCount: combo.comboCount, killStreak: combo.killStreak };
}

export function penalizeComboOnHullHit(combo, dmg = 0) {
  if (!combo || dmg < 18) return false;
  const cur = resolveStyleTier(combo.score);
  const idx = V13_STYLE_TIERS.findIndex((t) => t.grade === cur.grade);
  const dropIdx = Math.max(0, idx - 1);
  combo.score = Math.min(combo.score, V13_STYLE_TIERS[dropIdx].minScore + 25);
  combo.holdTimer = Math.min(combo.holdTimer || 0, 1.2);
  return idx > dropIdx;
}

export function stepComboDecay(combo, dt = 1 / 60) {
  if (!combo) return resolveStyleTier(0);
  const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 1 / 60));
  if (combo.streakTimer > 0) {
    combo.streakTimer = Math.max(0, combo.streakTimer - safeDt);
    if (combo.streakTimer <= 0) combo.killStreak = 0;
  }
  if (combo.holdTimer > 0) {
    combo.holdTimer = Math.max(0, combo.holdTimer - safeDt);
  } else if (combo.score > 0) {
    const tier = resolveStyleTier(combo.score);
    combo.score = Math.max(0, combo.score - tier.decayPerSec * safeDt);
    if (combo.score <= 0) {
      combo.comboCount = 0;
      combo.lastActionLabel = '';
    }
  }
  return resolveStyleTier(combo.score);
}

export function spawnWorldLootDrop(combo, skillState, { pos, seed = 1337, sourceKind = 'enemy', depthM = 40, qualityBonus = 0 } = {}) {
  if (!combo || !Array.isArray(pos)) return null;
  if (!Array.isArray(combo.worldLootDrops)) combo.worldLootDrops = [];
  if (combo.worldLootDrops.length >= 24) combo.worldLootDrops.shift();
  const rolled = rollV13LootDrop(skillState, { seed: seed + (combo.nextLootUid || 1) * 31, sourceKind, depthM, qualityBonus });
  const drop = {
    uid: `loot_${combo.nextLootUid++}`,
    pos: [pos[0], pos[1] + 1.2, pos[2]],
    rarityId: rolled.rarityId,
    colorHex: rolled.rarity.colorHex,
    rarityLabel: rolled.rarity.label,
    modId: rolled.mod.id,
    modLabel: rolled.mod.label,
    isDuplicate: rolled.isDuplicate,
    salvageCr: rolled.salvageCr,
    alloy: rolled.alloy,
    ageSec: 0,
    collected: false,
  };
  combo.worldLootDrops.push(drop);
  return drop;
}

export function stepWorldLootPickups(combo, playerPos, dt = 1 / 60, { magnetRadiusM = 18.0, pickupRadiusM = 4.2 } = {}) {
  const picked = [];
  if (!combo || !Array.isArray(combo.worldLootDrops) || !Array.isArray(playerPos)) return picked;
  const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 1 / 60));
  const keep = [];
  for (let i = 0; i < combo.worldLootDrops.length; i++) {
    const d = combo.worldLootDrops[i];
    if (!d || d.collected) continue;
    d.ageSec += safeDt;
    if (d.ageSec > 95) continue;
    const dx = playerPos[0] - d.pos[0], dy = (playerPos[1] + 1.5) - d.pos[1], dz = playerPos[2] - d.pos[2];
    const dist = Math.hypot(dx, dy, dz) || 0.001;
    if (dist <= pickupRadiusM) {
      d.collected = true;
      picked.push(d);
      continue;
    }
    if (dist <= magnetRadiusM) {
      const pull = (16.0 + (1 - dist / magnetRadiusM) * 26.0) * safeDt;
      const step = Math.min(dist, pull);
      d.pos[0] += (dx / dist) * step;
      d.pos[1] += (dy / dist) * step;
      d.pos[2] += (dz / dist) * step;
    }
    keep.push(d);
  }
  combo.worldLootDrops = keep;
  return picked;
}

export function recordBestiaryKill(combo, archetype) {
  if (!combo || !archetype) return 0;
  combo.bestiaryKills = combo.bestiaryKills || {};
  combo.bestiaryKills[archetype] = (combo.bestiaryKills[archetype] || 0) + 1;
  return combo.bestiaryKills[archetype];
}
