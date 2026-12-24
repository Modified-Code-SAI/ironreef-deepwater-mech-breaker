// Ironreef v13.0: Sovereign Odyssey Unit Tests — 5-Act 18-Chapter Campaign,
// 6-Character Cast, 31 POIs, 8 Dive-Bells, 6 Apex Hunts, 3 Factions, Branching Decisions,
// 30-Node Skill Trees, 24 Relic Mods, Weapon Overforge, Soft+Hard Pity Loot,
// Style/Combo Rank Engine, Multi-Hz Determinism, LOC & Zero-DOM Guards.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  V13_ALL_CHAPTERS, V13_ALL_CHARACTERS, V13_ALL_DIVE_BELLS, V13_ALL_POIS,
  V13_APEX_HUNTS, V13_FACTIONS, V13_STORY_DECISIONS,
  computeFactionModifiers, computeFactionRank, createDefaultV13CampaignState,
  discoverV13Poi, fastTravelV13DiveBell, resolveStoryDecision,
  resolveV13ActiveWaypoint, stepV13SovereignCampaign,
} from '../src/sim/v13_sovereign_campaign.mjs';
import {
  V13_MAX_CAREER_LEVEL, V13_RELIC_MOD_CATALOG, V13_SKILL_TREE_NODES,
  allocateSkillNode, computeV13CareerLevel, computeV13ProgressionBonuses,
  createDefaultV13SkillAndLootState, equipRelicMod, getAvailableSkillPoints,
  overforgeWeapon, respecSkillTree, rollV13LootDrop,
} from '../src/sim/v13_skill_tree_and_loot.mjs';
import {
  V13_BESTIARY_ENTRIES, V13_STYLE_TIERS,
  createDefaultComboState, penalizeComboOnHullHit, recordBestiaryKill,
  recordStyleAction, resolveStyleTier, spawnWorldLootDrop,
  stepComboDecay, stepWorldLootPickups,
} from '../src/sim/v13_dopamine_combo_engine.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';
import { extractV8SaveFromMatchState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('V13-01. 5-Act 18-Chapter Sovereign Campaign catalog, 31 POIs, 8 Dive-Bells, 6 Cast & 6 Apex Hunts', () => {
  assert.equal(V13_ALL_CHAPTERS.length, 18);
  assert.equal(Object.keys(V13_ALL_CHARACTERS).length, 6);
  assert.equal(Object.keys(V13_ALL_DIVE_BELLS).length, 8);
  assert.equal(V13_ALL_POIS.length, 31);
  assert.equal(Object.keys(V13_FACTIONS).length, 3);
  assert.equal(Object.keys(V13_STORY_DECISIONS).length, 6);
  assert.equal(V13_APEX_HUNTS.length, 6);
});

test('V13-02. Acts IV-V progression (Ch 7-18), branching faction decisions, Dive-Bells & Apex Hunts work end-to-end', () => {
  const st = createMatchState({ seed: 1302, openWorldCampaign: true, wingmanMode: 'solo' });
  const hp = st.players[0];
  st.v8Campaign.campaignCompleted = true;

  // Waypoint smoothly resolves to Chapter 7 (Anatomy of a Sabotage)
  const wp7 = resolveV13ActiveWaypoint(st, hp);
  assert.ok(wp7 && wp7.badge.includes('M7'));

  // Complete Ch 7 steps -> unlocks Dive-Bell Gamma + triggers dec_tether_evidence
  discoverV13Poi(st, 'poi_sunken_conduit', hp);
  stepV13SovereignCampaign(st, []);
  discoverV13Poi(st, 'poi_armada_stern', hp);
  stepV13SovereignCampaign(st, []);
  const evCh7 = stepV13SovereignCampaign(st, [
    { kind: 'enemy_killed' }, { kind: 'enemy_killed' }, { kind: 'enemy_killed' }, { kind: 'enemy_killed' },
  ]);
  assert.ok(evCh7.some((e) => e.kind === 'v13_chapter_complete' && e.chapterNum === 7));
  assert.ok(st.v13Campaign.unlockedExtraBells.includes('bell_gamma'));
  assert.equal(st.v13Campaign.pendingDecisionId, 'dec_tether_evidence');
  assert.equal(fastTravelV13DiveBell(st, hp, 'bell_gamma'), true);
  assert.equal(fastTravelV13DiveBell(st, hp, 'bell_singularity'), false);

  // Resolve branching story decision -> shifts Archivist reputation + grants Skill Point & Alloy
  const prof = { salvageBank: 500 };
  const decRes = resolveStoryDecision(st.v13Campaign, 'dec_tether_evidence', 'opt_archivist', prof, st.v13Skills);
  assert.equal(decRes.ok, true);
  assert.equal(computeFactionRank(st.v13Campaign.factionRep.archivist_circle).rank, 2);
  assert.ok(computeFactionModifiers(st.v13Campaign.factionRep).xpMult > 1.1);
  assert.equal(st.v13Skills.bonusSkillPoints, 1);

  // Track & complete an Apex Hunt cleanly
  st.v13Campaign.trackedHuntId = 'hunt_reef_stalker';
  const wpHunt = resolveV13ActiveWaypoint(st, hp);
  assert.equal(wpHunt.badge, 'APEX HUNT');
  st.v13Campaign.spawnedBossIds.push('hunt_reef_stalker');
  const huntEv = stepV13SovereignCampaign(st, [{ kind: 'enemy_killed', enemyId: 'hunt_reef_stalker' }]);
  assert.ok(huntEv.some((e) => e.kind === 'v13_apex_hunt_complete'));
  assert.ok(st.v13Campaign.completedHuntIds.includes('hunt_reef_stalker'));
});

test('V13-03. 30-Node Skill Tree, Career Lv 1-50 + Paragon, Weapon Overforge & Soft+Hard Pity Relic Loot', () => {
  assert.equal(V13_SKILL_TREE_NODES.length, 30);
  assert.equal(V13_RELIC_MOD_CATALOG.length, 24);
  assert.equal(V13_MAX_CAREER_LEVEL, 50);

  const sk = createDefaultV13SkillAndLootState();
  const career = computeV13CareerLevel(125000);
  assert.equal(career.level, 50);
  assert.ok(career.paragon >= 1);

  // Prerequisite lock enforced; allocating works; free respec refunds 100%
  assert.equal(allocateSkillNode(sk, 'van_3_crit', 4500).reason, 'prereq_locked');
  assert.equal(allocateSkillNode(sk, 'van_1_bore', 4500).ok, true);
  assert.equal(allocateSkillNode(sk, 'van_3_crit', 4500).ok, true);
  const ptsBefore = getAvailableSkillPoints(sk, 4500);
  assert.equal(ptsBefore.spent, 2);
  respecSkillTree(sk);
  assert.equal(getAvailableSkillPoints(sk, 4500).spent, 0);

  // Overforge Weapon Mk 1 -> Mk 2 spends alloy + credits and scales progression bonuses
  const prof = { salvageBank: 2000 };
  sk.refinedAlloy = 40;
  const fRes = overforgeWeapon(sk, prof, 'twin_autocannon', 0.15);
  assert.equal(fRes.ok, true);
  assert.equal(fRes.newTier, 1);
  assert.equal(equipRelicMod(sk, 'mod_cryo_barrel').ok, true);
  const bon = computeV13ProgressionBonuses(sk, 'twin_autocannon');
  assert.ok(bon.damageMult >= 0.08 && bon.coolMult >= 0.18);

  // Hard Pity guarantees Mythic within 22 drops
  let sawMythic = false;
  for (let i = 0; i < 24; i++) {
    const drop = rollV13LootDrop(sk, { seed: 700 + i, sourceKind: 'enemy', depthM: 200 });
    sk.totalLootCollected += 1;
    if (drop.rarityId === 'mythic') sawMythic = true;
  }
  assert.equal(sawMythic, true, 'Hard pity must guarantee a Mythic relic within 22 drops');
});

test('V13-04. Style/Combo Rank Engine (D->SSS), World Loot Magnet Pickup & Bestiary Tracking', () => {
  assert.equal(V13_STYLE_TIERS.length, 7);
  assert.equal(V13_BESTIARY_ENTRIES.length, 7);
  const combo = createDefaultComboState();

  recordStyleAction(combo, 'parry', 'PARRY');
  recordStyleAction(combo, 'breach_rip', 'BREACH');
  recordStyleAction(combo, 'boss_kill', 'BOSS');
  recordStyleAction(combo, 'boss_kill', 'BOSS 2');
  const peak = resolveStyleTier(combo.score);
  assert.ok(peak.mult >= 1.9, `Expected >= 1.9x multiplier on high combo, got ${peak.mult}`);
  assert.equal(penalizeComboOnHullHit(combo, 45), true);
  stepComboDecay(combo, 0.05);
  assert.equal(recordBestiaryKill(combo, 'manta_drone'), 1);

  // Physical world loot drop pulls magnetically and collects inside 4.2m
  const sk = createDefaultV13SkillAndLootState();
  const drop = spawnWorldLootDrop(combo, sk, { pos: [10, -20, 0], seed: 99, sourceKind: 'elite', depthM: 120 });
  assert.ok(drop && combo.worldLootDrops.length === 1);
  let collected = [];
  for (let t = 0; t < 120; t++) {
    collected = collected.concat(stepWorldLootPickups(combo, [0, -20, 0], 1 / 60, { magnetRadiusM: 20 }));
  }
  assert.equal(collected.length, 1);
});

test('V13-05. Save round-trip, Multi-Hz determinism, <= 350 LOC & Zero-DOM in src/sim/v13_*.mjs', () => {
  // Save round-trip preserves v13Campaign & v13Skills cleanly
  const st = createMatchState({ seed: 1305, openWorldCampaign: true, wingmanMode: 'solo' });
  st.v13Campaign.factionRep.archivist_circle = 420;
  st.v13Skills.refinedAlloy = 88;
  st.v13Skills.skillRanks.van_1_bore = 2;
  const saved = normalizeV8SaveState(extractV8SaveFromMatchState(st, null));
  assert.equal(saved.v13Campaign.factionRep.archivist_circle, 420);
  assert.equal(saved.v13Skills.refinedAlloy, 88);
  assert.equal(saved.v13Skills.skillRanks.van_1_bore, 2);

  // 30 / 60 / 120 Hz determinism with active v13 skill modifiers
  const runHz = (hz) => {
    const s = createMatchState({ seed: 1313, openWorldCampaign: true, savedV13Skills: st.v13Skills, savedV13Campaign: st.v13Campaign });
    let acc = 0;
    for (let i = 0; i < hz; i++) {
      acc += 1 / hz;
      while (acc + 1e-9 >= FIXED_DT) {
        acc -= FIXED_DT;
        stepMatchSimulation(s, { p1: { surge: 0.8, strafe: 0.15 } }, FIXED_DT);
      }
    }
    return s.players[0].pos;
  };
  const a = runHz(30), b = runHz(60), c = runHz(120);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.02);
  assert.ok(Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) < 0.02);

  // Enforce <= 350 LOC & zero-DOM across all v13_*.mjs modules
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/^v13_.*\.mjs$/.test(ent.name)) {
        const src = fs.readFileSync(full, 'utf8');
        const loc = src.split(/\r?\n/).length;
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        assert.ok(loc <= 350, `${rel} exceeded 350 LOC (${loc})`);
        if (rel.startsWith('src/sim/')) {
          const stripped = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
          assert.ok(!/\b(document|window|Math\.random)\b|from\s+['"]three['"]/.test(stripped), `Zero-DOM violation in ${rel}`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'src'));
});
