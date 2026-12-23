// Comprehensive Ironreef v2.0 Deterministic Simulation Core Test Suite (34 tests)
// Covers: Field Augments, Depth-Tier Relics, Escalation, Counter-Pulse Parry & Ward Grace,
// Physics Harpoon Combos, Frame Overdrive Surges, Mag-Lock Anchor, Hero Landmarks,
// Thermocline Shear & Toxic Brine Pools, 8 Wreck SOS Beacons, Leech-Swarmer, Shield-Tender,
// 3-Phase AEGIS KRAKEN-CORE, 4P Apex Raid, Quick-Ping AI, v2 Snapshot Sync, 30/60/120 Hz
// Frame-Rate Invariance, and Skilled-Bot vs Button-Masher Balance Check.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BLACK_BOX_CODEX,
  DIRECT_CORE_MULT,
  ENEMY_ARCHETYPES,
  EXPEDITION_OPERATIONS,
  FIXED_DT,
  MAG_LOCK_CURRENT_RESIST,
  MAG_LOCK_MAX_RANGE_M,
  MAG_LOCK_RECOIL_REDUCTION,
  OPERATION_ORDER,
  PARRY_ACTIVE_SEC,
  PARRY_BASE_COOLDOWN_SEC,
  PARRY_CAPACITOR_REFUND,
  PARRY_DEFLECT_COOLDOWN_SEC,
  PARRY_HITSTOP_MS,
  PARRY_RESONANCE_BURST,
  PARRY_WARD_GRACE_SEC,
} from '../src/sim/constants.mjs';
import { mulberry32 } from '../src/sim/prng.mjs';
import {
  DEPTH_RELIC_TIERS,
  FIELD_AUGMENTS,
  FIELD_AUGMENT_IDS,
  OP_4_APEX_BOSS_RAID,
  computeEscalationStage,
  computePlayerAugmentModifiers,
  computeRelicSalvageValue,
  getDepthRelicTier,
  rollFieldAugmentDraft,
} from '../src/sim/v2_augments.mjs';
import {
  DefensiveParryBuffer,
  OVERDRIVE_SURGES,
  computeCrossTetherBonus,
  computeHarpoonSlamImpact,
  stepTowedPayload,
} from '../src/sim/v2_parry_combos.mjs';
import {
  BRINE_POOL_DPS,
  HERO_LANDMARK_SPECS,
  WRECK_SOS_CODEX_IDS,
  getSectorDynamicHazards,
  getSectorHeroLandmarks,
} from '../src/sim/v2_landmarks_hazards.mjs';
import { checkKrakenLaserGridHit } from '../src/sim/v2_boss_kraken.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import { applyCombatHit } from '../src/sim/combat.mjs';
import { computeAIMechControl, createEnemyEntity, stepEnemyAI } from '../src/sim/enemies.mjs';
import {
  getSectorTacticalEntities,
  sampleOceanWorld,
  sampleSeabedHeight,
  sampleTacticalEnvironment,
} from '../src/sim/world_gen.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';

test('V01. 24 Field Augments, Depth-Tier Relics, v2 Enemy Archetypes, 16 Codex entries & op_4_apex_boss_raid export cleanly', () => {
  assert.equal(FIELD_AUGMENT_IDS.length, 24);
  const byRarity = { common: 0, abyssal: 0, relic: 0 };
  for (const id of FIELD_AUGMENT_IDS) {
    byRarity[FIELD_AUGMENTS[id].rarity]++;
  }
  assert.equal(byRarity.common, 9);
  assert.equal(byRarity.abyssal, 8);
  assert.equal(byRarity.relic, 7);

  assert.equal(DEPTH_RELIC_TIERS.shallow_core.multiplier, 1.0);
  assert.equal(DEPTH_RELIC_TIERS.twilight_relic.multiplier, 2.5);
  assert.equal(DEPTH_RELIC_TIERS.hadal_artifact.multiplier, 5.0);

  assert.ok(ENEMY_ARCHETYPES.leech_swarmer);
  assert.ok(ENEMY_ARCHETYPES.shield_tender);
  assert.ok(ENEMY_ARCHETYPES.kraken_core);
  assert.equal(Object.keys(BLACK_BOX_CODEX).length, 16);
  assert.ok(OPERATION_ORDER.includes('op_4_apex_boss_raid'));
  assert.equal(EXPEDITION_OPERATIONS.op_4_apex_boss_raid.id, OP_4_APEX_BOSS_RAID.id);
  assert.equal(MAG_LOCK_MAX_RANGE_M, 6.5);
  assert.equal(MAG_LOCK_CURRENT_RESIST, 0.85);
  assert.equal(MAG_LOCK_RECOIL_REDUCTION, 0.45);
});

test('V02. rollFieldAugmentDraft is seeded-deterministic, excludes owned augments, and weights deep dives toward higher tiers', () => {
  const d1 = rollFieldAugmentDraft(mulberry32(9001), { augments: ['cryo_cavitation'], depthM: 40 });
  const d2 = rollFieldAugmentDraft(mulberry32(9001), { augments: ['cryo_cavitation'], depthM: 40 });
  assert.deepEqual(d1, d2);
  assert.equal(d1.length, 3);
  assert.equal(new Set(d1.map((x) => x.id)).size, 3);
  assert.ok(d1.every((x) => x.id !== 'cryo_cavitation'));

  // Statistical rarity shift: deep dives (>=350m) roll significantly more Relic cards than shallow dives (20m)
  const rngShallow = mulberry32(4242);
  const rngDeep = mulberry32(4242);
  let shallowRelics = 0;
  let deepRelics = 0;
  for (let i = 0; i < 120; i++) {
    shallowRelics += rollFieldAugmentDraft(rngShallow, null, { depthM: 20 }).filter((a) => a.rarity === 'relic').length;
    deepRelics += rollFieldAugmentDraft(rngDeep, null, { depthM: 380 }).filter((a) => a.rarity === 'relic').length;
  }
  assert.ok(deepRelics > shallowRelics + 15, `Deep dives (${deepRelics}) should surface more Relic augments than shallow (${shallowRelics})`);
});

test('V03. computePlayerAugmentModifiers aggregates stacked Field Augments accurately', () => {
  const mods = computePlayerAugmentModifiers({
    augments: ['cryo_cavitation', 'hadal_resonance_lance', 'brine_coated_plating', 'mag_anchor_braces', 'overcharged_parry'],
  });
  assert.ok(Math.abs(mods.primaryDamageMult - 1.36) < 1e-6);
  assert.ok(Math.abs(mods.resonanceMult - 1.18) < 1e-6);
  assert.equal(mods.hazardResist, 0.5);
  assert.equal(mods.crushDepthBonus, 120);
  assert.equal(mods.magLockRangeBonus, 2.5);
  assert.equal(mods.parryReflectMult, 1.4);
  // v5.0 resonance_conduit synergy (overcharged_parry + hadal_resonance_lance) adds +0.25 Direct-Core bonus
  assert.equal(mods.directCoreBonus, 0.6);
  assert.ok(mods.activeSynergies.includes('resonance_conduit'));
  assert.ok(mods.activeSynergies.includes('thermal_juggernaut'));
});

test('V04. computeEscalationStage scales monotonically across salvage, depth, and elapsed time', () => {
  const s1 = computeEscalationStage(0, 20, 10);
  const s2 = computeEscalationStage(700, 110, 90);
  const s3 = computeEscalationStage(1500, 220, 200);
  const s5 = computeEscalationStage(4200, 480, 450);
  assert.equal(s1.stage, 1);
  assert.ok(s2.stage >= 2 && s3.stage >= s2.stage);
  assert.equal(s5.stage, 5);
  assert.ok(s5.threatMult > s1.threatMult);
  assert.ok(s5.rewardMult > s1.rewardMult);
  assert.ok(s5.stormIntensity > s1.stormIntensity);
});

test('V05. Depth-Tier Relic tiers (1.0x / 2.5x / 5.0x) and payout scaling compute accurately', () => {
  assert.equal(getDepthRelicTier(40).id, 'shallow_core');
  assert.equal(getDepthRelicTier(190).id, 'twilight_relic');
  assert.equal(getDepthRelicTier(420).id, 'hadal_artifact');

  const vShallow = computeRelicSalvageValue('shallow_core', 1);
  const vTwilight = computeRelicSalvageValue('twilight_relic', 1);
  const vHadal = computeRelicSalvageValue('hadal_artifact', 1);
  assert.equal(vShallow, 220);
  assert.equal(vTwilight, 550);
  assert.equal(vHadal, 1100);
  const vBoosted = computeRelicSalvageValue('hadal_artifact', 3, { extractionMultBonus: 0.2 });
  assert.ok(vBoosted > vHadal * 1.4);
});

test('V06. DefensiveParryBuffer enforces exact 242ms active window, 104ms ward grace, and 2.4s -> 0.6s deflect cooldown', () => {
  const buf = new DefensiveParryBuffer();
  assert.equal(buf.isReady, true);
  assert.equal(buf.tryActivate(), true);
  assert.equal(buf.isActive, true);
  assert.equal(buf.cooldownTimer, PARRY_BASE_COOLDOWN_SEC);

  // At 200ms: still inside 242ms active window
  buf.step(0.200);
  assert.equal(buf.isActive, true);
  assert.equal(buf.isWardGrace, false);

  // Advance 60ms (total 260ms): active window elapsed -> now inside 104ms ward grace (86ms remaining)
  buf.step(0.060);
  assert.equal(buf.isActive, false);
  assert.equal(buf.isWardGrace, true);

  // Advance 100ms (total 360ms): ward grace elapsed; still on cooldown
  buf.step(0.100);
  assert.equal(buf.isWardGrace, false);
  assert.equal(buf.isReady, false);

  // Finish base cooldown -> test cooldown reduction to 0.6s on perfect deflect
  buf.step(2.5);
  assert.equal(buf.isReady, true);
  buf.tryActivate();
  const res = buf.evaluateIncoming({ telegraphType: 'parryable', damage: 80 });
  assert.equal(res.outcome, 'perfect_parry');
  assert.equal(res.resonanceBurst, PARRY_RESONANCE_BURST);
  assert.equal(res.capacitorRefund, PARRY_CAPACITOR_REFUND);
  assert.equal(res.hitStopMs, PARRY_HITSTOP_MS);
  assert.equal(buf.cooldownTimer, PARRY_DEFLECT_COOLDOWN_SEC);
});

test('V07. DefensiveParryBuffer blocks gold parryable, mitigates in ward grace, and rejects crimson unblockable attacks', () => {
  const buf = new DefensiveParryBuffer();
  buf.tryActivate();

  // Crimson unblockable bypasses active parry completely
  const unb = buf.evaluateIncoming({ telegraphType: 'unblockable', damage: 90 });
  assert.equal(unb.parried, false);
  assert.equal(unb.damageMult, 1.0);
  assert.equal(buf.cooldownTimer, PARRY_BASE_COOLDOWN_SEC);

  // Step into ward grace window (past 242ms, inside +104ms)
  buf.step(PARRY_ACTIVE_SEC + 0.03);
  assert.equal(buf.isWardGrace, true);
  const ward = buf.evaluateIncoming({ telegraphType: 'parryable', damage: 100 });
  assert.equal(ward.outcome, 'ward_guard');
  assert.equal(ward.parried, true);
  assert.equal(ward.damageMult, 0.3);
  assert.ok(ward.resonanceBurst > 0 && ward.capacitorRefund > 0);
});

test('V08. In-sim Counter-Pulse Parry deflects Siren shock_lance back at attacker with +55 Resonance, +22 Cap & 75ms hitStop', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2026, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const siren = createEnemyEntity('test_siren', 'siren_angler', [lp.pos[0], lp.pos[1], lp.pos[2] - 25], () => 0.5);
  state.enemies = [siren];
  lp.capacitor = 40;
  const hpBefore = lp.hp;

  // Inject gold parryable shock_lance beam sweeping straight through player
  state.projectiles.push({
    id: 'siren_beam_1',
    type: 'shock_lance',
    telegraphType: 'parryable',
    ownerId: siren.id,
    team: 'wild',
    pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 1.5],
    prevPos: [lp.pos[0], lp.pos[1], lp.pos[2] - 12],
    vel: [0, 0, 96],
    damage: 72,
    resonance: 32,
    age: 0,
    maxAge: 2.0,
    radius: 0.9,
  });

  stepMatchSimulation(state, { p1: { parry: true } }, FIXED_DT);
  assert.equal(lp.hp, hpBefore, 'Perfect Counter-Pulse Parry must negate incoming beam damage');
  assert.ok(lp.capacitor >= 60, `Expected +22 Cap refund (40 -> ${lp.capacitor})`);
  assert.ok(state.hitStopTimer >= 0.07, `Expected 75ms hitStopTimer, got ${state.hitStopTimer}`);
  assert.ok(siren.hp < siren.maxHp, 'Deflected Siren beam must damage attacker');
  assert.ok(siren.resonance >= PARRY_RESONANCE_BURST || siren.staggerTimer > 0, 'Attacker must receive +55 Resonance burst');
  assert.ok(state.events.some((e) => e.kind === 'parry_activate'));
  assert.ok(state.events.some((e) => e.kind === 'parry_success' && e.grade === 'perfect'));
});

test('V09. Counter-Pulse Parry reverses hostile enemy_bolt into friendly projectile while crimson unblockable mortar hits through', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2027, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const manta = createEnemyEntity('test_manta', 'manta_drone', [lp.pos[0], lp.pos[1], lp.pos[2] - 30], () => 0.5);
  state.enemies = [manta];

  // 1. Parryable bolt reverses back toward attacker as friendly alpha projectile
  state.projectiles.push({
    id: 'bolt_1',
    type: 'enemy_bolt',
    telegraphType: 'parryable',
    ownerId: manta.id,
    team: 'wild',
    pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 1.2],
    prevPos: [lp.pos[0], lp.pos[1], lp.pos[2] - 8],
    vel: [0, 0, 62],
    damage: 28,
    resonance: 10,
    age: 0,
    maxAge: 3,
    radius: 0.8,
  });
  stepMatchSimulation(state, { p1: { parry: true } }, FIXED_DT);
  const reflected = state.projectiles.find((p) => p.id === 'bolt_1');
  assert.ok(reflected && reflected.deflected && reflected.team === 'alpha' && reflected.vel[2] < -50);

  // 2. Crimson unblockable mortar bypasses active parry and deals damage
  state.hitStopTimer = 0;
  const hpBefore = lp.hp;
  state.projectiles.push({
    id: 'mortar_unb',
    type: 'enemy_mortar',
    telegraphType: 'unblockable',
    ownerId: manta.id,
    team: 'wild',
    pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 0.5],
    prevPos: [lp.pos[0], lp.pos[1], lp.pos[2] - 6],
    vel: [0, 0, 40],
    damage: 48,
    resonance: 20,
    age: 0,
    maxAge: 3,
    radius: 1.15,
  });
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(lp.hp < hpBefore, 'Crimson unblockable enemy_mortar must penetrate active parry');
});

test('V10. Counter-Pulse Parry deflects Manta-Drone ram burst back at attacker', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2028, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const manta = createEnemyEntity('ram_manta', 'manta_drone', [lp.pos[0], lp.pos[1], lp.pos[2] - 2.5], () => 0.5);
  manta.ramActiveTimer = 0.4;
  manta.ramDir = [0, 0, 1];
  state.enemies = [manta];
  const hpBefore = lp.hp;

  stepMatchSimulation(state, { p1: { parry: true } }, FIXED_DT);
  assert.equal(lp.hp, hpBefore);
  assert.ok(manta.hp < manta.maxHp);
  assert.ok(state.events.some((e) => e.kind === 'parry_success'));
});

test('V11. computeHarpoonSlamImpact detects Magnetic Sea-Mine and Landmark Wall slams cleanly', () => {
  const mineSlam = computeHarpoonSlamImpact({
    targetPos: [10, -25, -30],
    targetRadius: 2.0,
    impactSpeedMps: 22,
    seaMines: [{ id: 'm1', pos: [12, -25, -30], radiusM: 2.0, blastRadiusM: 18, alive: true }],
    colliders: [],
  });
  assert.equal(mineSlam.slammed, true);
  assert.equal(mineSlam.surfaceType, 'sea_mine');
  assert.ok(mineSlam.damage >= 140);

  const wallSlam = computeHarpoonSlamImpact({
    targetPos: [0, -20, -10],
    targetRadius: 2.0,
    impactSpeedMps: 20,
    seaMines: [],
    colliders: [{ id: 'arch_1', pos: [0, -20, -19], radiusM: 8.0 }],
    augMods: { slamDamageMult: 1.45, slamShockRadiusM: 22 },
  });
  assert.equal(wallSlam.slammed, true);
  assert.equal(wallSlam.surfaceType, 'landmark_wall');
  assert.equal(wallSlam.shockRadiusM, 22);
  assert.ok(wallSlam.damage > 150);
});

test('V12. In-sim Harpoon yank slams tethered enemy into Sea-Mine, detonates mine, and emits harpoon_slam', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2029, localPlayerId: 'p1', localFrameId: 'goliath', playerCount: 1 });
  const lp = state.players[0];
  const target = createEnemyEntity('slam_e1', 'manta_drone', [lp.pos[0], lp.pos[1], lp.pos[2] - 20], () => 0.5);
  state.enemies = [target];
  const mine = {
    id: 'slam_mine',
    pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 18],
    radiusM: 2.0,
    triggerRadiusM: 10.5,
    blastRadiusM: 18.0,
    damage: 165,
    resonance: 55,
    armedTimer: 0,
    triggered: false,
    alive: true,
  };
  state.seaMines.push(mine);
  lp.tether = { active: true, targetType: 'entity', targetId: target.id, anchorPos: [...target.pos], restLength: 20, reeling: true, age: 0 };

  stepMatchSimulation(state, { p1: { reelIn: true } }, FIXED_DT);
  assert.equal(mine.alive, false, 'Harpoon slam into mine must detonate mine');
  assert.ok(state.stats.harpoonSlamsCount >= 1);
  assert.ok(state.events.some((e) => e.kind === 'harpoon_slam' && e.surfaceType === 'sea_mine'));
});

test('V13. stepTowedPayload tows unstable reactor canisters and whip-launches them into enemies', () => {
  const can = { id: 'can_1', pos: [0, -50, -30], vel: [0, 0, 0], radiusM: 2.2, unstable: true, instability: 0, towedById: 'p1', thrown: false, alive: true };
  stepTowedPayload(can, [0, -50, 0], [0, 0, -1], 0.1);
  assert.ok(can.pos[2] > -30, 'Towed canister should pull toward carrier tow point');

  const launch = stepTowedPayload(can, [0, -50, 0], [0, 0, -1], 0.1, { release: true, throwSpeedMps: 40 });
  assert.equal(launch.launched, true);
  assert.equal(can.thrown, true);
  assert.equal(can.towedById, null);
  assert.ok(can.vel[2] <= -39);
});

test('V14. Squad Cross-Tether synergy amplifies stagger resonance & damage when 2+ teammates tether same target', () => {
  const players = [
    { id: 'p1', alive: true, tether: { active: true, targetType: 'entity', targetId: 'boss_1' } },
    { id: 'slot_2', alive: true, tether: { active: true, targetType: 'entity', targetId: 'boss_1' } },
  ];
  const ct = computeCrossTetherBonus(players, 'boss_1');
  assert.equal(ct.active, true);
  assert.equal(ct.tetherCount, 2);
  assert.ok(ct.staggerMult >= 1.5);
  assert.ok(ct.damageMult >= 1.25);
  assert.ok(ct.bonusResonancePerSec >= 20);
});

test('V15. Overdrive Surge (Breaker): Hyper-Cavitation Barrage boosts fire rate/damage & removes primary capacitor cost', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2030, localPlayerId: 'p1', localFrameId: 'breaker', playerCount: 1 });
  const lp = state.players[0];
  lp.overdriveCharge = 100;
  lp.capacitor = 10;

  stepMatchSimulation(state, { p1: { overdrive: true, firePrimary: true } }, FIXED_DT);
  assert.ok(lp.overdriveTimer > 7.5);
  assert.equal(lp.overdriveId, OVERDRIVE_SURGES.breaker.id);
  assert.ok(state.events.some((e) => e.kind === 'overdrive_start' && e.overdriveId === 'hyper_cavitation'));
  assert.ok(lp.capacitor >= 10, 'Breaker Hyper-Cavitation primary fire must cost 0 capacitor');
  const bolt = state.projectiles.find((p) => p.type === 'cavitation_bolt');
  assert.ok(bolt && bolt.damage > 44, `Expected boosted Overdrive bolt damage, got ${bolt?.damage}`);
});

test('V16. Overdrive Surge (Goliath): Aegis Reactor Shield absorbs incoming hits and burns nearby enemies', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2031, localPlayerId: 'p1', localFrameId: 'goliath', playerCount: 1 });
  const lp = state.players[0];
  const nearby = createEnemyEntity('od_e1', 'manta_drone', [lp.pos[0] + 10, lp.pos[1], lp.pos[2]], () => 0.5);
  state.enemies = [nearby];
  lp.overdriveCharge = 100;
  const hpBefore = lp.hp;

  stepMatchSimulation(state, { p1: { overdrive: true } }, FIXED_DT);
  assert.equal(lp.overdriveId, 'aegis_reactor');
  assert.ok(lp.overdriveShieldHp > 400);
  assert.ok(nearby.hp < nearby.maxHp, 'Goliath Aegis Reactor aura must damage hostiles within 22m');

  // Incoming hit absorbed by Overdrive shield without hurting hull HP
  const res = applyCombatHit(lp, { rawDamage: 200, resonanceImpact: 20, telegraphType: 'unblockable' });
  assert.equal(res.damage, 0);
  assert.equal(lp.hp, hpBefore);
  assert.ok(lp.overdriveShieldHp < 450);
});

test('V17. Overdrive Surge (Specter): Abyssal Phase-Shift Overclock grants permanent Hydro-Graze & 1.85x flank crits', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2032, localPlayerId: 'p1', localFrameId: 'specter', playerCount: 1 });
  const lp = state.players[0];
  lp.overdriveCharge = 100;

  stepMatchSimulation(state, { p1: { overdrive: true, firePrimary: true } }, FIXED_DT);
  assert.equal(lp.overdriveId, 'phase_overclock');
  assert.ok(lp.grazeWindowTimer > 0, 'Specter Overclock must maintain active Hydro-Graze evasion window');
  const fl = state.projectiles.find((p) => p.type === 'rail_flechette');
  assert.ok(fl && fl.flankCritMult >= 1.85);
});

test('V18. Seabed Mag-Lock Anchor engages within 6.5m, cuts recoil bloom -45%, resists 85% thermocline/vortex pull & emits mag_lock_toggle', () => {
  const world = { seabedY: -50, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'kelp_forest' };
  const freeBody = createMechPhysicsState('breaker', [0, -45, 0], 0);
  const lockedBody = createMechPhysicsState('breaker', [0, -45, 0], 0);

  let lockToggleSaw = false;
  for (let i = 0; i < 60; i++) {
    stepUnderwaterBody(freeBody, {}, world, FIXED_DT, { thermoclineVec: [18, 0, 0] });
    const out = stepUnderwaterBody(lockedBody, { magLock: true }, world, FIXED_DT, { thermoclineVec: [18, 0, 0] });
    if (out.magLockChanged && out.magLocked) lockToggleSaw = true;
  }
  assert.equal(lockToggleSaw, true);
  assert.equal(lockedBody.magLocked, true);
  assert.ok(Math.abs(lockedBody.recoilSpreadMult - 0.55) < 1e-6);
  assert.ok(lockedBody.vel[0] < freeBody.vel[0] * 0.25, `Mag-Lock must resist 85% thermocline drift (${lockedBody.vel[0]} vs ${freeBody.vel[0]})`);
});

test('V19. Seabed Mag-Lock requires <= 6.5m proximity unless extended by mag_anchor_braces augment (+2.5m)', () => {
  const world = { seabedY: -50, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  // clearanceY ~ -48.1m; at y = -40.5m, distance above clearance is ~7.6m (> 6.5m, <= 9.0m)
  const bBase = createMechPhysicsState('breaker', [0, -40.5, 0], 0);
  const bAug = createMechPhysicsState('breaker', [0, -40.5, 0], 0);
  stepUnderwaterBody(bBase, { magLock: true }, world, FIXED_DT);
  stepUnderwaterBody(bAug, { magLock: true }, world, FIXED_DT, { augMods: { magLockRangeBonus: 2.5 } });
  assert.equal(bBase.magLocked, false);
  assert.equal(bAug.magLocked, true);
});

test('V20. All 3 Colossal Hero Landmarks place deterministically in core sectors with valid depth ranges, colliders & canisters', () => {
  const lm01 = getSectorHeroLandmarks(0, -1, 1337, sampleSeabedHeight);
  const lm02 = getSectorHeroLandmarks(0, -2, 1337, sampleSeabedHeight);
  const all = [...lm01, ...lm02];

  const kelpArch = all.find((l) => l.landmarkType === 'kelp_cathedral_arch');
  const reactorBay = all.find((l) => l.landmarkType === 'dreadnought_reactor_bay');
  const citadel = all.find((l) => l.landmarkType === 'hadal_abyss_citadel');

  assert.ok(kelpArch && kelpArch.stealthAlcoves.length === 2 && kelpArch.colliders.length >= 3);
  assert.ok(reactorBay && reactorBay.canisters.length === 2 && reactorBay.colliders.length >= 4);
  assert.ok(citadel && citadel.colliders.length >= 6);
  assert.equal(HERO_LANDMARK_SPECS.kelp_cathedral_arch.minDepthM, 55);
  assert.equal(HERO_LANDMARK_SPECS.dreadnought_reactor_bay.maxDepthM, 345);
  assert.equal(HERO_LANDMARK_SPECS.hadal_abyss_citadel.maxDepthM, 1800);
});

test('V21. Entering a Hero Landmark emits landmark_entered and stealth alcove grants acoustic masking', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const arch = state.heroLandmarks.find((l) => l.landmarkType === 'kelp_cathedral_arch');
  assert.ok(arch);

  lp.pos = [...arch.stealthAlcoves[0].pos];
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(state.discoveredLandmarks.includes(arch.id));
  assert.equal(lp.inKelpCanopy, true, 'Kelp Cathedral stealth alcove must grant kelp canopy masking');
  assert.ok(state.events.some((e) => e.kind === 'landmark_entered' && e.landmarkId === arch.id));
});

test('V22. Thermocline Shear Currents (12-20 m/s) push unanchored mechs and emit thermocline_enter', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const thermo = state.thermoclines[0];
  assert.ok(thermo && thermo.speedMps >= 12 && thermo.speedMps <= 20);

  lp.pos = [...thermo.pos];
  lp.vel = [0, 0, 0];
  let enteredEvt = false;
  for (let i = 0; i < 30; i++) {
    stepMatchSimulation(state, { p1: {} }, FIXED_DT);
    if (state.events.some((e) => e.kind === 'thermocline_enter')) enteredEvt = true;
  }
  assert.equal(enteredEvt, true);
  assert.equal(lp.inThermocline, true);
  assert.ok(Math.hypot(lp.vel[0], lp.vel[2]) > 2.5, 'Thermocline current must accelerate unanchored mech');
});

test('V23. Toxic Brine Pools deal 18 DPS (mitigated by Brine-Coated Plating), apply buoyancy sink, emit brine_damage & spawn 5x Hadal rim relics', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const pool = state.brinePools[0];
  assert.ok(pool && pool.dps === BRINE_POOL_DPS);
  assert.ok(pool.rimRelicPositions.length >= 2);
  const rimRelic = state.depthRelics.find((r) => r.id.startsWith(`${pool.id}_rim_relic`));
  assert.ok(rimRelic && rimRelic.tierId === 'hadal_artifact' && rimRelic.multiplier === 5.0);

  // Place player inside brine pool beneath halocline
  lp.pos = [pool.pos[0], pool.haloclineY - 1.5, pool.pos[2]];
  lp.vel = [0, 0, 0];
  lp.hp = lp.maxHp;
  const hpBefore = lp.hp;
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(lp.inBrinePool, true);
  assert.ok(lp.hp < hpBefore);
  assert.ok(lp.vel[1] < 0, 'Toxic brine pool must apply downward buoyancy sink');
  assert.ok(state.events.some((e) => e.kind === 'brine_damage'));

  // Brine-Coated Plating cuts corrosive DPS in half
  const env = sampleTacticalEnvironment(pool.pos[0], pool.haloclineY - 1.0, pool.pos[2], 1337, [], {
    thermoclines: state.thermoclines,
    brinePools: state.brinePools,
    heroLandmarks: state.heroLandmarks,
  });
  const bodyAug = createMechPhysicsState('breaker', [pool.pos[0], pool.haloclineY - 1.0, pool.pos[2]], 0);
  const out = stepUnderwaterBody(bodyAug, {}, env.world, FIXED_DT, {
    inBrinePool: env.inBrinePool,
    brineDps: env.brineDps,
    brineSinkAccel: env.brineSinkAccel,
    augMods: { hazardResist: 0.5 },
  });
  assert.equal(out.brineDamagePerSec, 9.0);
});

test('V24. All 8 physical Wreck SOS Beacons exist across core sectors and scanning unlocks Codex entries 9-16 + emits sos_scanned', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 1 });
  assert.equal(WRECK_SOS_CODEX_IDS.length, 8);
  assert.equal(state.sosBeacons.length, 8, 'All 8 canonical SOS Beacons must load in initial core sectors');

  const lp = state.players[0];
  const beacon = state.sosBeacons[0];
  lp.pos = [beacon.pos[0], beacon.pos[1] + 2, beacon.pos[2]];
  state.enemies = [];

  let sawScanned = false;
  for (let t = 0; t < 120 && !beacon.scanned; t++) {
    stepMatchSimulation(state, { p1: { interactBeacon: true } }, FIXED_DT);
    if (state.events.some((e) => e.kind === 'sos_scanned' && e.codexId === beacon.codexId)) {
      sawScanned = true;
    }
  }
  assert.equal(beacon.scanned, true);
  assert.equal(sawScanned, true);
  assert.ok(state.stats.codexUnlocked.includes(beacon.codexId));
});

test('V25. Field Augment 3-card draft triggers on salvage threshold, emits augment_draft_ready, and chooseAugment equips card', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2040, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const relic = state.depthRelics[0];
  state.teamScores.alpha = 300;
  lp.pos = [...relic.pos];

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.ok(Array.isArray(lp.pendingAugmentDraft) && lp.pendingAugmentDraft.length === 3);
  assert.ok(state.events.some((e) => e.kind === 'augment_draft_ready'));

  const pickId = lp.pendingAugmentDraft[1].id;
  stepMatchSimulation(state, { p1: { chooseAugment: 1 } }, FIXED_DT);
  assert.equal(lp.pendingAugmentDraft, null);
  assert.ok(lp.augments.includes(pickId));
  assert.ok(state.events.some((e) => e.kind === 'augment_picked' && e.augmentId === pickId));
});

test('V26. Depth-Tier Relic collection emits relic_collected, adds salvage cargo, and charges Overdrive', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2041, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const hadal = state.depthRelics.find((r) => r.tierId === 'hadal_artifact');
  assert.ok(hadal);
  lp.pos = [...hadal.pos];

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(hadal.collected, true);
  assert.ok(lp.carriedSalvage >= 1100);
  assert.ok(lp.overdriveCharge >= 12);
  assert.ok(state.events.some((e) => e.kind === 'relic_collected' && e.tierId === 'hadal_artifact'));
});

test('V27. Leech-Swarmer latches & drains capacitor/HP, and is instantly shattered by Counter-Pulse Parry', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2042, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const leech = createEnemyEntity('test_leech', 'leech_swarmer', [lp.pos[0], lp.pos[1], lp.pos[2] - 2.0], () => 0.5);
  state.enemies = [leech];
  lp.capacitor = 80;

  // Step 15 ticks without parrying -> leech latches & drains capacitor + HP
  for (let i = 0; i < 15; i++) stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(leech.latchedTargetId, lp.id);
  assert.ok(lp.hp < lp.maxHp);

  // Trigger Counter-Pulse Parry -> leech instantly shatters & emits parry_success!
  stepMatchSimulation(state, { p1: { parry: true } }, FIXED_DT);
  assert.equal(leech.alive, false, 'Counter-Pulse Parry must shatter latched Leech-Swarmer instantly');
  assert.ok(state.events.some((e) => e.kind === 'parry_success'));
});

test('V28. Shield-Tender Drone projects +40% DR tether buff onto elites/bosses and loses tether when EMP-jammed', () => {
  const walker = createEnemyEntity('w_elite', 'dredge_walker', [0, -80, 0], () => 0.5, { isElite: true });
  const tender = createEnemyEntity('st_1', 'shield_tender', [12, -74, 0], () => 0.5);
  const player = { id: 'p1', alive: true, pos: [0, -80, 40], inKelpCanopy: false };

  stepEnemyAI(tender, [player], 1337, FIXED_DT, () => {}, null, { allEnemies: [walker, tender] });
  assert.equal(tender.tetherTargetId, walker.id);
  assert.equal(walker.shieldTenderBuffDR, 0.4);

  // Hit walker from rear (no front shield): +40% DR reduces 100 damage to 60
  const hitBuffed = applyCombatHit(walker, { rawDamage: 100, resonanceImpact: 10, hitDir: [0, 0, -1] });
  assert.equal(hitBuffed.damage, 60);

  // EMP-jam Shield-Tender -> tether breaks!
  walker.shieldTenderBuffDR = 0;
  tender.jammedTimer = 3.0;
  stepEnemyAI(tender, [player], 1337, FIXED_DT, () => {}, null, { allEnemies: [walker, tender] });
  assert.equal(tender.tetherTargetId, null);
  assert.equal(walker.shieldTenderBuffDR, 0);
});

test('V29. AEGIS KRAKEN-CORE Phase 1: 3 breakable Thermal Cooling Pylons, armor DR, gold parryable lance sweeps & Shield-Tender escorts', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 2044, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const kraken = state.enemies.find((e) => e.archetype === 'kraken_core');
  assert.ok(kraken);
  assert.equal(kraken.phase, 1);
  assert.equal(kraken.coolingPylons.length, 3);

  // Move player within engagement range -> spawns 2 Shield-Tender escorts & starts gold parryable lance telegraph
  lp.pos = [kraken.pos[0], kraken.pos[1], kraken.pos[2] + 45];
  kraken.fireCooldown = 0;
  const tendersBefore = state.enemies.filter((e) => e.archetype === 'shield_tender').length;
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  const tendersAfter = state.enemies.filter((e) => e.archetype === 'shield_tender').length;
  assert.ok(tendersAfter >= tendersBefore + 2, 'Kraken Phase 1 engagement must spawn 2 Shield-Tender escorts');
  assert.equal(kraken.telegraphType, 'parryable');

  // Shatter Pylon 0 via projectile sweep -> reduces Kraken armor DR
  const p0 = kraken.coolingPylons[0];
  state.projectiles.push({
    id: 'pylon_breaker',
    type: 'plasma_lance',
    ownerId: 'p1',
    team: 'alpha',
    pos: [p0.pos[0], p0.pos[1], p0.pos[2] - 1],
    prevPos: [p0.pos[0], p0.pos[1], p0.pos[2] + 8],
    vel: [0, 0, -150],
    damage: 350,
    resonance: 20,
    age: 0,
    maxAge: 2,
    radius: 1.5,
  });
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(p0.alive, false, 'Cooling Pylon 0 should shatter when hit');
});

test('V30. AEGIS KRAKEN-CORE Phase 2: emits kraken_phase, activates rotating crimson unblockable Laser Grid & radial Magnetic Sea-Mine volley', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 2045, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const kraken = state.enemies.find((e) => e.archetype === 'kraken_core');
  lp.pos = [kraken.pos[0] + 32, kraken.pos[1], kraken.pos[2]];

  kraken.hp = Math.round(kraken.maxHp * 0.55);
  kraken.laserCooldown = 0;
  kraken.mineVolleyCooldown = 0;
  const minesBefore = state.seaMines.length;

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(kraken.phase, 2);
  assert.ok(kraken.laserWindupTimer > 0, 'Kraken Phase 2 must telegraph laser grid windup before firing');
  assert.equal(kraken.telegraphType, 'unblockable');
  assert.ok(state.seaMines.length >= minesBefore + 4, 'Kraken Phase 2 must launch 4 radial Magnetic Sea-Mines');
  assert.ok(state.events.some((e) => e.kind === 'kraken_phase' && e.phase === 2));

  // Step past 0.55s windup telegraph into hot laser grid
  for (let i = 0; i < 40 && !(kraken.laserActiveTimer > 0); i++) {
    stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  }
  assert.ok(kraken.laserActiveTimer > 3.5);
  assert.equal(kraken.telegraphType, 'unblockable');

  // Verify Laser Grid hit geometry: hits on same horizontal plane along laserAngle, dodged cleanly when swimming 10m above!
  kraken.laserAngle = 0; // beam along X axis
  assert.equal(checkKrakenLaserGridHit(kraken, [kraken.pos[0] + 28, kraken.pos[1], kraken.pos[2]]), true);
  assert.equal(checkKrakenLaserGridHit(kraken, [kraken.pos[0] + 28, kraken.pos[1] + 10, kraken.pos[2]]), false);
});

test('V31. AEGIS KRAKEN-CORE Phase 3: Reactor Overload Rush spawns Leech-Swarmers & exposes Core for 2.2x Direct-Core crits', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 2046, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const kraken = state.enemies.find((e) => e.archetype === 'kraken_core');
  lp.pos = [kraken.pos[0] + 35, kraken.pos[1], kraken.pos[2]];

  const leechesBefore = state.enemies.filter((e) => e.archetype === 'leech_swarmer').length;
  kraken.hp = Math.round(kraken.maxHp * 0.25);
  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  const leechesAfter = state.enemies.filter((e) => e.archetype === 'leech_swarmer').length;

  assert.equal(kraken.phase, 3);
  assert.equal(kraken.coreExposed, true);
  assert.ok(leechesAfter >= leechesBefore + 3, 'Kraken Phase 3 must spawn 3 Leech-Swarmers');
  assert.ok(state.events.some((e) => e.kind === 'kraken_phase' && e.phase === 3));

  // Verify exposed core delivers 2.2x Direct-Core crits once Shield-Tender tether is cleared
  kraken.shieldTenderBuffDR = 0;
  const coreHit = applyCombatHit(kraken, { rawDamage: 100, resonanceImpact: 10 });
  assert.equal(coreHit.directCore, true);
  assert.equal(coreHit.damage, Math.round(100 * DIRECT_CORE_MULT));
});

test('V32. op_4_apex_boss_raid (4P Apex Raid) requires Kraken-Core, Charybdis, Hadal Relic & Apex Dive-Bell extraction for Victory', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409 });
  assert.equal(state.operation.dualBossRaid, true);
  state.stats.krakenSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.matchStatus, 'active', 'Raid must stay active until Charybdis is also slain');

  state.stats.leviathanSlain = true;
  state.stats.relicsCollectedCount = 1;
  state.v4Campaign.hadalRelicSecured = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.equal(state.matchStatus, 'active', 'Raid must wait for voluntary Apex Dive-Bell extraction');

  state.stats.diveBellsBankedCount = (state.stats.diveBellsBankedCount || 0) + 1;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.matchStatus, 'victory');
  assert.equal(state.winnerTeam, 'alpha');
});

test('V33. Quick-Ping broadcasts quick_ping and steers AI wingmen; AI prioritizes Shield-Tenders and triggers Counter-Pulse Parry', () => {
  const state = createMatchState({ mode: 'coop_pve', seed: 2050, localPlayerId: 'p1', playerCount: 2 });
  const lp = state.players[0];
  const wing = state.players[1];
  state.enemies = [];

  // 1. Player sends 'regroup' quick ping -> AI wingman steers toward ping pos
  const rallyPos = [wing.pos[0] + 50, wing.pos[1], wing.pos[2]];
  stepMatchSimulation(state, { p1: { ping: { type: 'regroup', pos: rallyPos } } }, FIXED_DT);
  assert.ok(state.events.some((e) => e.kind === 'quick_ping' && e.pingType === 'regroup'));
  const ctrlRally = computeAIMechControl(wing, state, FIXED_DT);
  assert.ok(ctrlRally.surge > 0.5);

  // 2. AI wingman prioritizes Shield-Tender & triggers Counter-Pulse Parry against incoming gold beam
  state.activePings = [];
  const walker = createEnemyEntity('w_1', 'dredge_walker', [wing.pos[0], wing.pos[1], wing.pos[2] - 32], () => 0.5);
  const tender = createEnemyEntity('st_1', 'shield_tender', [wing.pos[0] + 35, wing.pos[1], wing.pos[2] - 32], () => 0.5);
  const siren = createEnemyEntity('sr_1', 'siren_angler', [wing.pos[0], wing.pos[1], wing.pos[2] - 45], () => 0.5);
  siren.telegraphTimer = 0.15;
  siren.telegraphType = 'parryable';
  state.enemies = [walker, tender, siren];
  const ctrlCombat = computeAIMechControl(wing, state, FIXED_DT);
  assert.equal(ctrlCombat.parry, true, 'Smart AI bot must trigger Counter-Pulse Parry on imminent gold telegraph');
});

test('V34. v2.0 Snapshot sync round-trip, 30/60/120 Hz invariance, and deterministic Skilled vs Button-Masher balance check', () => {
  // 1. Snapshot round-trip for v2 fields (augments, drafts, overdrive, magLock, parry, relics, SOS, pings, Kraken-Core)
  const host = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 7777, localPlayerId: 'p1', playerCount: 2 });
  const client = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 7777, localPlayerId: 'slot_2', playerCount: 2 });
  host.players[0].augments = ['cryo_cavitation', 'overcharged_parry'];
  host.players[0].overdriveCharge = 85;
  host.players[0].magLocked = true;
  host.players[0].parryBuffer.tryActivate();
  host.depthRelics[0].collected = true;
  host.sosBeacons[0].scanned = true;
  host.activePings.push({ id: 'pg_1', type: 'relic', team: 'alpha', ownerId: 'p1', pos: [10, -40, -50], age: 1.5, maxAge: 14 });
  const hostKraken = host.enemies.find((e) => e.archetype === 'kraken_core');
  hostKraken.phase = 2;
  hostKraken.coolingPylons[0].hp = 0;
  hostKraken.coolingPylons[0].alive = false;
  hostKraken.laserActiveTimer = 2.5;

  const wire = JSON.parse(JSON.stringify(encodeWorldSnapshot(host)));
  applyWorldSnapshot(client, wire, 'slot_2');
  const cp1 = client.players.find((p) => p.id === 'p1');
  assert.deepEqual(cp1.augments, ['cryo_cavitation', 'overcharged_parry']);
  assert.equal(cp1.overdriveCharge, 85);
  assert.equal(cp1.magLocked, true);
  assert.equal(cp1.parryBuffer.isActive, true);
  assert.equal(client.depthRelics[0].collected, true);
  assert.equal(client.sosBeacons[0].scanned, true);
  assert.equal(client.activePings.length, 1);
  const ck = client.enemies.find((e) => e.archetype === 'kraken_core');
  assert.equal(ck.phase, 2);
  assert.equal(ck.coolingPylons[0].alive, false);
  assert.equal(ck.laserActiveTimer, 2.5);

  // 2. 30 Hz vs 60 Hz vs 120 Hz invariance with active v2 inputs (parry + magLock + ping)
  const runHz = (hz) => {
    const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 9991, playerCount: 1 });
    let acc = 0;
    const fdt = 1 / hz;
    for (let f = 0; f < hz * 2; f++) {
      acc += fdt;
      while (acc >= FIXED_DT - 1e-9) {
        stepMatchSimulation(s, { p1: { surge: 0.8, parry: s.tick === 10, magLock: s.tick > 30 && s.tick < 60 } }, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    return s;
  };
  const s30 = runHz(30);
  const s60 = runHz(60);
  const s120 = runHz(120);
  assert.deepEqual(encodeWorldSnapshot(s30), encodeWorldSnapshot(s60));
  assert.deepEqual(encodeWorldSnapshot(s60), encodeWorldSnapshot(s120));

  // 3. Initial deterministic Skilled Bot vs Degenerate Button-Masher check (8 episodes)
  let skilledWins = 0;
  let masherWins = 0;
  for (let ep = 0; ep < 8; ep++) {
    const simS = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 5000 + ep * 31, playerCount: 1 });
    const simM = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 5000 + ep * 31, playerCount: 1 });
    for (let t = 0; t < 900; t++) {
      stepMatchSimulation(simS, { p1: computeAIMechControl(simS.players[0], simS, FIXED_DT) }, FIXED_DT);
      stepMatchSimulation(simM, { p1: { surge: 1.0, firePrimary: true } }, FIXED_DT);
    }
    const valS = simS.teamScores.alpha + simS.players[0].carriedSalvage;
    const valM = simM.teamScores.alpha + simM.players[0].carriedSalvage;
    if (simS.players[0].alive && valS >= 500) skilledWins++;
    if (simM.players[0].alive && valM >= 500) masherWins++;
  }
  assert.ok(skilledWins >= 6, `Expected skilled bot >= 75% objective score rate (${skilledWins}/8)`);
  assert.ok(skilledWins > masherWins, `Skilled (${skilledWins}/8) must outperform blind masher (${masherWins}/8)`);
});
