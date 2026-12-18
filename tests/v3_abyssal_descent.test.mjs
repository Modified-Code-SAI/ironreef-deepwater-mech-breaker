// IRONREEF v3.0: Abyssal Descent — Deterministic Simulation Test Suite (32 tests)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { DEPTH_SHELVES, DIVE_BELL_HOLD_SEC, createDiveBellState, getNearestDiveBell, getShelfTierForDepth, interactDiveBellGate, stepDiveBellGates } from '../src/sim/v3_tiered_extraction.mjs';
import { CURSED_RELIC_TIERS, applyCursedRelicSynergy, attachCursedRelicToPlayer, clearPlayerCursedRelics, computeCursedRelicSalvageValue, computePlayerCurseModifiers, getCursedRelicTierForDepth } from '../src/sim/v3_cursed_relics.mjs';
import { ELITE_MUTATORS, assignEliteMutator, stepAcousticPackCoordinator, stepV3BotSquadBehavior } from '../src/sim/v3_pack_ai.mjs';
import { sampleOceanWorld, sampleSeabedHeight, sampleTrenchShelfTier } from '../src/sim/world_gen.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import { applyCombatHit } from '../src/sim/combat.mjs';
import { computeAIMechControl, createEnemyEntity, stepEnemyAI } from '../src/sim/enemies.mjs';
import { applyWorldSnapshot, createMatchState, encodeWorldSnapshot, stepMatchSimulation } from '../src/sim/sim_step.mjs';

const SIM_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/sim');
const atBell = (b) => [b.pos[0], b.pos[1] + 4, b.pos[2]];

test('A01. DEPTH_SHELVES defines 3 shelves with exact bounds, labels & bank multipliers', () => {
  assert.deepEqual([DEPTH_SHELVES.TIER_1_SHALLOW.name, DEPTH_SHELVES.TIER_2_TWILIGHT.name, DEPTH_SHELVES.TIER_3_HADAL.name], ['SUNLIT CORAL SHELF', 'DREADNOUGHT DROP-OFF', 'HADAL CALDERA']);
  assert.deepEqual([DEPTH_SHELVES.TIER_1_SHALLOW.bankBonusMult, DEPTH_SHELVES.TIER_2_TWILIGHT.bankBonusMult, DEPTH_SHELVES.TIER_3_HADAL.bankBonusMult], [1.25, 1.45, 1.65]);
  assert.deepEqual([getShelfTierForDepth(-110).id, getShelfTierForDepth(-180).id, getShelfTierForDepth(285).id, getShelfTierForDepth(-490).id], ['TIER_1_SHALLOW', 'TIER_2_TWILIGHT', 'TIER_3_HADAL', 'TIER_3_HADAL']);
});

test('A02. createDiveBellState places 3 physical Dive-Bells at ~-112m, ~-265m, ~-410m deterministically', () => {
  const a = createDiveBellState(1337, 'op_1_sunlit_shelf');
  assert.deepEqual(a, createDiveBellState(1337, 'op_1_sunlit_shelf'));
  assert.equal(a.diveBells.length, 3);
  assert.ok(Math.abs(-a.diveBells[0].pos[1] - 112) <= 12 && Math.abs(-a.diveBells[1].pos[1] - 265) <= 15 && Math.abs(-a.diveBells[2].pos[1] - 410) <= 18);
  assert.equal(a.currentShelf, 'TIER_1_SHALLOW'); assert.equal(a.shelfName, 'SUNLIT CORAL SHELF');
});

test('A03. createDiveBellState aligns initial shelf with deep Operation spawn depth', () => {
  assert.equal(createDiveBellState(2409, 'op_2_dreadnought_purge').currentShelf, 'TIER_1_SHALLOW');
  assert.equal(createDiveBellState(3911, 'op_3_charybdis_abyss').currentShelf, 'TIER_2_TWILIGHT');
});

test('A04. getNearestDiveBell returns closest bell, distance & inRange flag', () => {
  const s = createMatchState({ seed: 1337, playerCount: 1 }), b0 = s.v3Tier.diveBells[0];
  const near = getNearestDiveBell(s, [b0.pos[0] + 6, b0.pos[1] + 4, b0.pos[2]]);
  const far = getNearestDiveBell(s, [b0.pos[0] + 95, b0.pos[1] + 4, b0.pos[2]]);
  assert.equal(near.id, b0.id); assert.equal(near.inRange, true); assert.equal(far.inRange, false);
});

test('A05. Dive-Bell bank runs 28s holdout banking cargo at 1.25x / 1.45x / 1.65x & purifies Cursed Relics', () => {
  [1.25, 1.45, 1.65].forEach((mult, i) => {
    const s = createMatchState({ seed: 3001 + i, playerCount: 1 }), lp = s.players[0], bell = s.v3Tier.diveBells[i];
    lp.pos = atBell(bell); lp.carriedSalvage = 1000;
    attachCursedRelicToPlayer(lp, { id: `cr_${i}`, tierId: 'abyssal_heart' });
    assert.equal(interactDiveBellGate(s, lp.id, 'bank').committed, true);
    assert.equal(bell.status, 'banking'); assert.equal(s.v3Tier.activeBellId, bell.id);
    for (let t = 0; t < 30; t++) stepDiveBellGates(s, 1.0);
    assert.equal(s.teamScores.alpha, Math.round(1000 * mult));
    assert.equal(lp.carriedSalvage, 0); assert.equal(lp.curseStacks, 0); assert.equal(bell.status, 'cooldown');
  });
});

test('A06. Dive-Bell banking spawns pressure waves at 35%/72% and decays if abandoned', () => {
  const s = createMatchState({ seed: 3010, playerCount: 1 }), lp = s.players[0], bell = s.v3Tier.diveBells[0];
  lp.pos = atBell(bell); lp.carriedSalvage = 500; const before = s.enemies.length;
  interactDiveBellGate(s, lp.id, 'bank');
  for (let t = 0; t < 12; t++) stepDiveBellGates(s, 1.0);
  assert.equal(bell.ambushWavesSpawned, 1); assert.ok(s.enemies.length >= before + 2);
  lp.pos = [bell.pos[0] + 120, bell.pos[1] + 4, bell.pos[2]]; const p0 = bell.progressSec;
  stepDiveBellGates(s, 2.0);
  assert.ok(bell.progressSec < p0);
});

test('A07. Dive-Bell descend repairs 35% hull, triggers Augment draft, bumps shelf/relic mult & spawns Elites', () => {
  const s = createMatchState({ seed: 3020, playerCount: 1 }), lp = s.players[0], bell = s.v3Tier.diveBells[0];
  lp.pos = atBell(bell); lp.hp = Math.round(lp.maxHp * 0.4);
  const hp0 = lp.hp, el0 = s.enemies.filter((e) => e.isElite && e.eliteMutator).length;
  assert.equal(interactDiveBellGate(s, lp.id, 'descend').committed, true);
  assert.equal(s.v3Tier.currentShelf, 'TIER_2_TWILIGHT'); assert.equal(s.v3Tier.shelfName, 'DREADNOUGHT DROP-OFF');
  assert.equal(s.v3Tier.descentCount, 1); assert.ok(s.v3Tier.relicBonusMult > 1.0);
  assert.equal(lp.hp, hp0 + Math.round(lp.maxHp * 0.35)); assert.equal(lp.pendingAugmentDraft?.length, 3);
  assert.ok(s.enemies.filter((e) => e.isElite && e.eliteMutator).length >= el0 + 3);
  assert.ok(s.events.some((e) => e.kind === 'dive_bell_descend') && s.events.some((e) => e.kind === 'augment_draft_ready'));
});

test('A08. Dive-Bell auto mode selects bank with cargo and descend when empty', () => {
  const s1 = createMatchState({ seed: 3030, playerCount: 1 });
  s1.players[0].pos = atBell(s1.v3Tier.diveBells[0]); s1.players[0].carriedSalvage = 400;
  assert.equal(interactDiveBellGate(s1, s1.players[0].id, 'auto').action, 'bank');
  const s2 = createMatchState({ seed: 3030, playerCount: 1 });
  s2.players[0].pos = atBell(s2.v3Tier.diveBells[0]); s2.players[0].carriedSalvage = 0;
  assert.equal(interactDiveBellGate(s2, s2.players[0].id, 'auto').action, 'descend');
});

test('A09. Squad vote consensus enforces 2/2 for 2P co-op and 3/4 for 4P co-op', () => {
  const s2 = createMatchState({ seed: 3040, playerCount: 2 });
  s2.players.forEach((p) => { p.isHuman = true; p.pos = atBell(s2.v3Tier.diveBells[0]); });
  assert.equal(interactDiveBellGate(s2, s2.players[0].id, 'descend').committed, false);
  assert.equal(s2.v3Tier.voteSummary.descendVotes, 1); assert.equal(s2.v3Tier.voteSummary.requiredVotes, 2);
  assert.equal(interactDiveBellGate(s2, s2.players[1].id, 'descend').committed, true);
  assert.equal(s2.v3Tier.descentCount, 1);

  const s4 = createMatchState({ seed: 3041, playerCount: 4 });
  s4.players.forEach((p) => { p.isHuman = true; p.pos = atBell(s4.v3Tier.diveBells[0]); p.carriedSalvage = 200; });
  assert.equal(interactDiveBellGate(s4, s4.players[0].id, 'bank').committed, false);
  assert.equal(interactDiveBellGate(s4, s4.players[1].id, 'bank').committed, false);
  assert.equal(s4.v3Tier.voteSummary.requiredVotes, 3);
  assert.equal(interactDiveBellGate(s4, s4.players[2].id, 'bank').committed, true);
  assert.equal(s4.v3Tier.diveBells[0].status, 'banking');
});

test('A10. Dive-Bell split vote resolves deterministically after 12s timeout without softlocking', () => {
  const s = createMatchState({ seed: 3045, playerCount: 2 }), b = s.v3Tier.diveBells[0];
  s.players.forEach((p) => { p.isHuman = true; p.pos = atBell(b); });
  interactDiveBellGate(s, s.players[0].id, 'bank'); interactDiveBellGate(s, s.players[1].id, 'descend');
  assert.equal(b.status, 'voting');
  for (let t = 0; t < 13; t++) stepDiveBellGates(s, 1.0);
  assert.notEqual(b.status, 'voting');
});

test('A11. CURSED_RELIC_TIERS exports 1.0x / 2.5x / 4.0x / 6.0x tiers & depth lookup', () => {
  assert.deepEqual([CURSED_RELIC_TIERS.shallow_core.multiplier, CURSED_RELIC_TIERS.twilight_relic.multiplier, CURSED_RELIC_TIERS.abyssal_heart.multiplier, CURSED_RELIC_TIERS.hadal_singularity.multiplier], [1.0, 2.5, 4.0, 6.0]);
  assert.deepEqual([getCursedRelicTierForDepth(40).id, getCursedRelicTierForDepth(210).id, getCursedRelicTierForDepth(330).id, getCursedRelicTierForDepth(450).id], ['shallow_core', 'twilight_relic', 'abyssal_heart', 'hadal_singularity']);
  assert.equal(computeCursedRelicSalvageValue('hadal_singularity'), 1320);
});

test('A12. computePlayerCurseModifiers enforces +25..55% acoustic heat, -8..15% cap drag & Elite aggro', () => {
  assert.equal(computePlayerCurseModifiers({ cursedRelics: [] }).isCursed, false);
  const sh = computePlayerCurseModifiers({ cursedRelics: [{ tierId: 'shallow_core' }] });
  const sg = computePlayerCurseModifiers({ cursedRelics: [{ tierId: 'hadal_singularity' }] });
  assert.deepEqual([sh.acousticHeatBonus, sh.capacitorDrag, sg.acousticHeatBonus, sg.capacitorDrag], [0.25, 0.08, 0.55, 0.15]);
  assert.ok(sg.eliteAggroMult > sh.eliteAggroMult && sh.eliteAggroMult > 1.1);
});

test('A13. Cursed Relic capacitor drag measurably slows underwater capacitor recharge', () => {
  const w = { seabedY: -120, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const b0 = createMechPhysicsState('breaker', [0, -40, 0], 0), b1 = createMechPhysicsState('breaker', [0, -40, 0], 0);
  b0.capacitor = 20; b1.capacitor = 20;
  const curseMods = computePlayerCurseModifiers({ cursedRelics: [{ tierId: 'hadal_singularity' }] });
  for (let i = 0; i < 60; i++) { stepUnderwaterBody(b0, {}, w, FIXED_DT); stepUnderwaterBody(b1, {}, w, FIXED_DT, { curseMods }); }
  assert.ok(b1.capacitor < b0.capacitor - 2.0);
});

test('A14. applyCursedRelicSynergy converts curse stacks into bonus Resonance burst on Parry', () => {
  const p = { id: 'p1', frameId: 'breaker', cursedRelics: [{ tierId: 'hadal_singularity' }], augments: ['overcharged_parry'], overdriveCharge: 0 };
  const t = { id: 'e1', alive: true, resonance: 20, maxResonance: 100, staggerTimer: 0 };
  const res = applyCursedRelicSynergy(p, 'parry', { target: t });
  assert.ok(res.triggered && res.bonusResonance >= 50 && (t.resonance >= 70 || t.staggerTimer > 0) && p.overdriveCharge > 0);
});

test('A15. applyCursedRelicSynergy converts curse stacks into Capacitor siphon on Breach Rip kills', () => {
  const p = { id: 'p1', frameId: 'breaker', hp: 500, maxHp: 1000, capacitor: 15, cursedRelics: [{ tierId: 'abyssal_heart' }], augments: ['twin_harpoon_capacitor'], overdriveCharge: 0 };
  const res = applyCursedRelicSynergy(p, 'breach_rip_kill', { killed: true });
  assert.ok(res.triggered && res.capacitorSiphoned >= 28 && p.capacitor > 40 && res.bonusHeal > 0 && p.hp > 500);
});

test('A16. In-sim Parry with Cursed Relics applies extra Resonance burst & emits curseResonanceBonus', () => {
  const s = createMatchState({ seed: 3060, playerCount: 1 }), lp = s.players[0];
  attachCursedRelicToPlayer(lp, { id: 'cr_p', tierId: 'abyssal_heart' });
  const siren = createEnemyEntity('s_curse', 'siren_angler', [lp.pos[0], lp.pos[1], lp.pos[2] - 25], () => 0.5);
  s.enemies = [siren];
  s.projectiles.push({ id: 'sb1', type: 'shock_lance', telegraphType: 'parryable', ownerId: siren.id, team: 'wild', pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 1.2], prevPos: [lp.pos[0], lp.pos[1], lp.pos[2] - 10], vel: [0, 0, 90], damage: 60, resonance: 25, age: 0, maxAge: 2, radius: 0.9 });
  stepMatchSimulation(s, { p1: { parry: true } }, FIXED_DT);
  assert.ok(s.events.some((e) => e.kind === 'parry_success' && e.curseResonanceBonus >= 30) && siren.staggerTimer > 0);
});

test('A17. Core-6 contextual Harpoon Breach Rip executes staggered foe & siphons Cursed Capacitor', () => {
  const s = createMatchState({ seed: 3070, playerCount: 1 }), lp = s.players[0];
  attachCursedRelicToPlayer(lp, { id: 'cr_b', tierId: 'hadal_singularity' });
  const foe = createEnemyEntity('stag_1', 'manta_drone', [lp.pos[0], lp.pos[1], lp.pos[2] - 12], () => 0.5);
  foe.staggerTimer = 3.0; foe.hp = 120; s.enemies = [foe]; lp.capacitor = 25; lp.tether = null;
  stepMatchSimulation(s, { p1: { fireHarpoon: true } }, FIXED_DT);
  assert.equal(foe.alive, false); assert.ok(s.events.some((e) => e.kind === 'breach_rip' && e.curseCapSiphoned >= 28) && lp.capacitor > 60);
});

test('A18. Core-6 contextual Mag-Lock reports canMagLock near seabed & engages via contextualMagLock', () => {
  const w = { seabedY: -50, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const oN = stepUnderwaterBody(createMechPhysicsState('breaker', [0, -45, 0], 0), { contextualMagLock: true }, w, FIXED_DT);
  const oH = stepUnderwaterBody(createMechPhysicsState('breaker', [0, -25, 0], 0), { contextualMagLock: true }, w, FIXED_DT);
  assert.deepEqual([oN.canMagLock, oN.magLocked, oH.canMagLock, oH.magLocked], [true, true, false, false]);
});

test('A19. sampleTrenchShelfTier creates deterministic terraced shelves across all 3 tiers cleanly', () => {
  const a = sampleTrenchShelfTier(180, -320, 1337);
  assert.deepEqual(a, sampleTrenchShelfTier(180, -320, 1337));
  assert.equal(a.seabedY, sampleSeabedHeight(180, -320, 1337)); assert.equal(a.biomeId, sampleOceanWorld(180, -320, 1337).biomeId);
  const seen = new Set();
  for (let z = -500; z <= 100; z += 30) for (let x = -200; x <= 320; x += 30) seen.add(sampleTrenchShelfTier(x, z, 1337).shelfId);
  assert.ok(seen.has('TIER_1_SHALLOW') && seen.has('TIER_2_TWILIGHT') && seen.has('TIER_3_HADAL'));
});

test('A20. sampleTrenchShelfTier stays finite & clamped at 50 km open-ocean coordinates', () => {
  const f = sampleTrenchShelfTier(51234.5, -48765.2, 2026);
  assert.ok(Number.isFinite(f.terracedSeabedY) && f.terracedSeabedY <= -12 && f.terracedSeabedY >= -760 && f.tier >= 1 && f.tier <= 3);
});

test('A21. ELITE_MUTATORS defines distinct gold-parryable vs crimson-unblockable telegraph flags', () => {
  assert.deepEqual([ELITE_MUTATORS.overcharged_capacitor.telegraphType, ELITE_MUTATORS.overcharged_capacitor.telegraphColor], ['parryable', 'gold']);
  assert.deepEqual([ELITE_MUTATORS.brine_carapace.telegraphType, ELITE_MUTATORS.brine_carapace.telegraphColor], ['unblockable', 'crimson']);
  assert.deepEqual([ELITE_MUTATORS.sonar_jammer.telegraphType, ELITE_MUTATORS.sonar_jammer.telegraphColor], ['unblockable', 'crimson']);
});

test('A22. Brine Carapace grants 25% DR until staggered and pulses crimson-unblockable nova', () => {
  const s = createMatchState({ seed: 3100, playerCount: 1 }), lp = s.players[0];
  const e = createEnemyEntity('bc1', 'dredge_walker', [lp.pos[0] + 6, lp.pos[1], lp.pos[2]], () => 0.5, { isElite: true, mutatorId: 'brine_carapace' });
  e.mutatorCooldown = 0; s.enemies = [e];
  assert.equal(applyCombatHit(e, { rawDamage: 100, resonanceImpact: 10, hitDir: [0, 0, -1] }).damage, 75);
  const hp0 = lp.hp; stepAcousticPackCoordinator(s, FIXED_DT);
  assert.ok(lp.hp < hp0 && e.telegraphType === 'unblockable' && s.events.some((ev) => ev.kind === 'elite_mutator_pulse' && ev.mutatorId === 'brine_carapace'));
});

test('A23. Sonar Jammer pulses crimson-unblockable jam reducing player lock-on range', () => {
  const s = createMatchState({ seed: 3110, playerCount: 1 }), lp = s.players[0];
  const j = createEnemyEntity('sj1', 'siren_angler', [lp.pos[0], lp.pos[1], lp.pos[2] - 20], () => 0.5, { isElite: true, mutatorId: 'sonar_jammer' });
  j.mutatorCooldown = 0; s.enemies = [j]; stepAcousticPackCoordinator(s, FIXED_DT);
  assert.ok(lp.sonarJammedTimer >= 2.0 && s.events.some((ev) => ev.kind === 'elite_mutator_pulse' && ev.mutatorId === 'sonar_jammer'));
});

test('A24. Overcharged Capacitor accelerates firing cadence & flags gold parryable telegraph', () => {
  const s = createMatchState({ seed: 3115, playerCount: 1 });
  const oc = createEnemyEntity('oc1', 'siren_angler', [0, -50, -30], () => 0.5, { isElite: true, mutatorId: 'overcharged_capacitor' });
  oc.fireCooldown = 1.0; oc.telegraphTimer = 0.5; s.enemies = [oc]; stepAcousticPackCoordinator(s, 0.5);
  assert.ok(oc.fireCooldown < 0.9 && oc.telegraphType === 'parryable');
});

test('A25. Acoustic Pack Coordinator assigns opposing Manta-Drone flanking arcs', () => {
  const s = createMatchState({ seed: 3120, playerCount: 1 }), lp = s.players[0];
  const m1 = createEnemyEntity('ma', 'manta_drone', [lp.pos[0] + 20, lp.pos[1], lp.pos[2] - 30], () => 0.5);
  const m2 = createEnemyEntity('mb', 'manta_drone', [lp.pos[0] - 20, lp.pos[1], lp.pos[2] - 30], () => 0.5);
  s.enemies = [m1, m2];
  assert.equal(stepAcousticPackCoordinator(s, FIXED_DT).flankAssignments, 2);
  assert.equal(m1.packOrder.flankSign, -m2.packOrder.flankSign);
});

test('A26. Acoustic Pack Coordinator prioritizes Shield-Tender tethering onto injured Elites', () => {
  const s = createMatchState({ seed: 3125, playerCount: 1 });
  const ok = createEnemyEntity('e_ok', 'dredge_walker', [5, -60, 0], () => 0.5, { isElite: true });
  const low = createEnemyEntity('e_low', 'siren_angler', [28, -60, 0], () => 0.5, { isElite: true });
  low.hp = Math.round(low.maxHp * 0.35);
  const st = createEnemyEntity('st1', 'shield_tender', [10, -55, 0], () => 0.5);
  s.enemies = [ok, low, st]; stepAcousticPackCoordinator(s, FIXED_DT);
  assert.equal(st.packPriorityTargetId, low.id); assert.equal(st.tetherTargetId, low.id); assert.equal(low.shieldTenderBuffDR, 0.40);
});

test('A27. Acoustic Pack Coordinator converges Walkers, Sirens & Leeches on Dive-Bell & Cursed heat', () => {
  const s = createMatchState({ seed: 3130, playerCount: 1 }), lp = s.players[0], b = s.v3Tier.diveBells[0];
  lp.pos = atBell(b); lp.carriedSalvage = 500;
  attachCursedRelicToPlayer(lp, { id: 'crh', tierId: 'hadal_singularity' });
  interactDiveBellGate(s, lp.id, 'bank');
  const w = createEnemyEntity('wh', 'dredge_walker', [b.pos[0] + 150, b.pos[1] + 4, b.pos[2]], () => 0.5);
  const sr = createEnemyEntity('sh', 'siren_angler', [b.pos[0] - 150, b.pos[1] + 10, b.pos[2]], () => 0.5);
  const lc = createEnemyEntity('lh', 'leech_swarmer', [b.pos[0], b.pos[1] + 8, b.pos[2] + 140], () => 0.5);
  s.enemies = [w, sr, lc];
  const sum = stepAcousticPackCoordinator(s, FIXED_DT);
  assert.ok(sum.hotspotsCount >= 2 && sum.convergenceOrders === 3);
  assert.deepEqual([w.packOrder.role, sr.packOrder.role, lc.packOrder.role], ['anvil_advance', 'perch_ambush', 'curse_swarm']);
  const d0 = Math.hypot(w.pos[0] - b.pos[0], w.pos[2] - b.pos[2]);
  stepEnemyAI(w, s.players, s.seed, 0.5, null, null, { allEnemies: s.enemies });
  assert.ok(Math.hypot(w.pos[0] - b.pos[0], w.pos[2] - b.pos[2]) < d0);
});

test('A28. stepV3BotSquadBehavior escorts Cursed Relic carriers, honors Pings & votes at Dive-Bells', () => {
  const s = createMatchState({ seed: 3140, playerCount: 2 }), [p1, bot] = s.players, b = s.v3Tier.diveBells[0];
  attachCursedRelicToPlayer(p1, { id: 'cre', tierId: 'abyssal_heart' });
  bot.pos = [p1.pos[0] + 65, p1.pos[1], p1.pos[2]];
  assert.equal(stepV3BotSquadBehavior(bot, s, FIXED_DT).role, 'escort_carrier');
  s.activePings.push({ id: 'pgx', type: 'extract', team: 'alpha', ownerId: p1.id, pos: [...b.pos], age: 0, maxAge: 14 });
  assert.equal(stepV3BotSquadBehavior(bot, s, FIXED_DT).role, 'ping_extract');
  s.activePings = []; b.status = 'voting'; b.ownerTeam = 'alpha'; b.votes = { [p1.id]: 'descend' };
  bot.pos = [b.pos[0] + 5, b.pos[1] + 4, b.pos[2]];
  assert.equal(stepV3BotSquadBehavior(bot, s, FIXED_DT).diveBellAction, 'descend');
  assert.equal(computeAIMechControl(bot, s, FIXED_DT).diveBellAction, 'descend');
});

test('A29. Snapshot encode/decode round-trips v3Tier shelves, Dive-Bell votes, Cursed Relics & Elite Mutators', () => {
  const host = createMatchState({ seed: 3150, playerCount: 2 }), client = createMatchState({ seed: 3150, localPlayerId: 'slot_2', playerCount: 2 });
  host.players.forEach((p) => { p.isHuman = true; }); host.players[0].pos = atBell(host.v3Tier.diveBells[0]);
  attachCursedRelicToPlayer(host.players[0], { id: 'crs', tierId: 'hadal_singularity' });
  interactDiveBellGate(host, host.players[0].id, 'descend');
  assignEliteMutator(host.enemies[0], 'sonar_jammer');
  applyWorldSnapshot(client, JSON.parse(JSON.stringify(encodeWorldSnapshot(host))), 'slot_2');
  assert.equal(client.players.find((p) => p.id === 'p1').curseStacks, 4);
  assert.equal(client.v3Tier.voteSummary.descendVotes, 1);
  assert.equal(client.v3Tier.diveBells[0].status, 'voting');
  assert.equal(client.enemies[0].eliteMutator, 'sonar_jammer');
});

test('A30. 30 Hz vs 60 Hz vs 120 Hz invariance holds with active v3 Dive-Bell, Cursed Relic & Pack AI', () => {
  const runHz = (hz) => {
    const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 9933, playerCount: 2 });
    s.players[0].pos = atBell(s.v3Tier.diveBells[0]); s.players[0].carriedSalvage = 600;
    attachCursedRelicToPlayer(s.players[0], { id: 'crhz', tierId: 'twilight_relic' });
    let acc = 0;
    for (let f = 0; f < hz * 2; f++) {
      acc += 1 / hz;
      while (acc >= FIXED_DT - 1e-9) { stepMatchSimulation(s, { p1: { surge: 0.4, diveBellAction: s.tick === 10 ? 'bank' : null, contextualMagLock: s.tick > 40 } }, FIXED_DT); acc -= FIXED_DT; }
    }
    return encodeWorldSnapshot(s);
  };
  const s30 = runHz(30), s60 = runHz(60), s120 = runHz(120);
  assert.deepEqual(s30, s60); assert.deepEqual(s60, s120);
});

test('A31. Clean restart determinism: consecutive fresh matches produce bit-identical v3 state', () => {
  const runOnce = () => {
    const st = createMatchState({ operationId: 'op_2_dreadnought_purge', seed: 8088, playerCount: 2 });
    st.players[0].pos = atBell(st.v3Tier.diveBells[0]); interactDiveBellGate(st, st.players[0].id, 'descend');
    for (let t = 0; t < 120; t++) stepMatchSimulation(st, { p1: { surge: 0.6, firePrimary: t % 12 === 0 } }, FIXED_DT);
    clearPlayerCursedRelics(st.players[0]); return encodeWorldSnapshot(st);
  };
  const a = runOnce(), b = runOnce();
  assert.deepEqual(a, b); assert.equal(a.v3t.dc, 1); assert.equal(DIVE_BELL_HOLD_SEC, 28.0);
});

test('A32. Static invariants: all new v3 sim modules stay <= line budgets & zero DOM/Three.js', () => {
  for (const [name, maxLines] of [['v3_tiered_extraction.mjs', 320], ['v3_cursed_relics.mjs', 280], ['v3_pack_ai.mjs', 340]]) {
    const src = fs.readFileSync(path.join(SIM_DIR, name), 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${name}: ${lines} > ${maxLines}`);
    assert.equal(/\b(window|document|THREE|localStorage)\b/.test(src), false, `${name} must be zero-DOM/zero-Three.js`);
  }
});
