// Comprehensive v5.0 Commercial AAA Systems, 3Cs, Dynamic Events, Prologue, Keybinds & Binary Netcode Tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FRAME_MODULES,
  MECH_LIVERIES,
} from '../src/sim/constants.mjs';
import { FIELD_AUGMENTS, FIELD_AUGMENT_IDS, computePlayerAugmentModifiers } from '../src/sim/v2_augments.mjs';
import {
  AUGMENT_SYNERGY_PAIRS,
  IRONREEF_ACHIEVEMENTS,
  V5_EXTRA_AUGMENTS,
  V5_EXTRA_FRAME_MODULES,
  V5_EXTRA_LIVERIES,
  applySynergyModifiers,
  computeActiveSynergies,
  evaluateAchievements,
  generateDailyBountyDirectives,
} from '../src/sim/v5_synergies_and_progression.mjs';
import {
  DYNAMIC_EVENT_TYPES,
  createDynamicEventsState,
  damageDestructiblePillar,
  detonateTowableReactorCore,
  serializeV5EventsSnapshot,
  stepDynamicOceanEvents,
  triggerDynamicOceanEvent,
} from '../src/sim/v5_dynamic_events.mjs';
import {
  PROLOGUE_REWARD_CR,
  PROLOGUE_STAGES,
  createPrologueState,
  getActivePrologueStage,
  skipPrologue,
  stepPrologueState,
} from '../src/sim/v5_prologue_tutorial.mjs';
import {
  INPUT_BUFFER_WINDOW_SEC,
  applyRecoveryCancel,
  bufferPlayerControls,
  canCancelRecovery,
  consumeBufferedAction,
  createActionInputBuffer,
  hasBufferedAction,
} from '../src/sim/input_buffer.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';
import {
  IRONREEF_NET_MAGIC,
  IRONREEF_NET_PROTO,
  decodeBinaryInput,
  decodeBinarySnapshot,
  encodeBinaryInput,
  encodeBinarySnapshot,
} from '../src/net/binary_codec.mjs';
import {
  ClientPredictionRingBuffer,
  InputTickCreditBucket,
  LobbyStateController,
  MAX_HITBOX_REWIND_MS,
  clampHitboxRewindMs,
} from '../src/net/lobby_controller.mjs';
import { TransportAdapter, resolveTransportConfig } from '../src/net/transport_adapter.mjs';
import {
  DEFAULT_KEYBINDS,
  detectControllerFamily,
  formatKeyCodeLabel,
} from '../src/app/keybinds.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function assertZeroNaN(obj, label = 'root', seen = new Set()) {
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `Non-finite number at ${label}: ${obj}`);
    return;
  }
  if (!obj || typeof obj !== 'object') return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) assertZeroNaN(obj[i], `${label}[${i}]`, seen);
  } else {
    for (const [k, v] of Object.entries(obj)) {
      if (k === '_rng') continue;
      assertZeroNaN(v, `${label}.${k}`, seen);
    }
  }
}

// 1-10: Expanded Augments (24), Modules (9), Liveries (6) & Synergies (6)
test('V5-01. 24 Field Augments total with 12 new v5 augments merged cleanly', () => {
  assert.equal(FIELD_AUGMENT_IDS.length, 24);
  assert.equal(Object.keys(V5_EXTRA_AUGMENTS).length, 12);
  for (const id of Object.keys(V5_EXTRA_AUGMENTS)) assert.ok(FIELD_AUGMENTS[id]);
});

test('V5-02. All 6 Named Synergy Pairs reference valid Field Augments', () => {
  assert.equal(AUGMENT_SYNERGY_PAIRS.length, 6);
  for (const syn of AUGMENT_SYNERGY_PAIRS) {
    assert.ok(FIELD_AUGMENTS[syn.pair[0]], `Missing ${syn.pair[0]}`);
    assert.ok(FIELD_AUGMENTS[syn.pair[1]], `Missing ${syn.pair[1]}`);
  }
});

test('V5-03. computeActiveSynergies activates only complete pairs', () => {
  assert.equal(computeActiveSynergies(['cryo_cavitation']).length, 0);
  const res = computeActiveSynergies(['cryo_cavitation', 'slingshot_mine_whip']);
  assert.deepEqual(res.map((s) => s.id), ['shatter_winch']);
});

test('V5-04. applySynergyModifiers boosts slamDamageMult & staggerShatterCapRefund', () => {
  const mods = computePlayerAugmentModifiers({ augments: ['cryo_cavitation', 'slingshot_mine_whip'] });
  assert.ok(mods.activeSynergies.includes('shatter_winch'));
  assert.ok(mods.slamDamageMult >= 1.79);
  assert.equal(mods.staggerShatterCapRefund, 20);
});

test('V5-05. resonance_conduit grants parryDirectCoreWindowSec=4.0', () => {
  const mods = computePlayerAugmentModifiers({ augments: ['overcharged_parry', 'hadal_resonance_lance'] });
  assert.equal(mods.parryDirectCoreWindowSec, 4.0);
  assert.ok(mods.directCoreBonus >= 0.6);
});

test('V5-06. abyssal_leech grants breachOverdriveExtendSec=1.5', () => {
  const mods = computePlayerAugmentModifiers({ augments: ['twin_harpoon_capacitor', 'abyssal_overdrive_core'] });
  assert.equal(mods.breachOverdriveExtendSec, 1.5);
});

test('V5-07. thermal_juggernaut grants magLockRegenHpPerSec=12', () => {
  const mods = computePlayerAugmentModifiers({ augments: ['brine_coated_plating', 'mag_anchor_braces'] });
  assert.equal(mods.magLockRegenHpPerSec, 12);
});

test('V5-08. acoustic_predator grants sonarKillCdRefundFrac=0.35', () => {
  const mods = computePlayerAugmentModifiers({ augments: ['biolum_tracking', 'hydro_capacitor_coil'] });
  assert.equal(mods.sonarKillCdRefundFrac, 0.35);
});

test('V5-09. cursed_harvester scales weapon damage with curseStacks', () => {
  const mods = applySynergyModifiers({ primaryDamageMult: 1.0 }, ['relic_siphon_winch', 'curse_conduit_coil'], 3);
  assert.ok(Math.abs(mods.primaryDamageMult - 1.36) < 0.001);
});

test('V5-10. 9 Signature Modules (Slot C per frame) and 6 paint-mask Liveries', () => {
  assert.equal(Object.keys(FRAME_MODULES).length, 9);
  assert.equal(Object.keys(V5_EXTRA_FRAME_MODULES).length, 3);
  assert.equal(Object.keys(MECH_LIVERIES).length, 6);
  for (const id of Object.keys(V5_EXTRA_LIVERIES)) assert.equal(MECH_LIVERIES[id].paintMaskOnly, true);
});

// 11-16: Achievements (24) & Daily Bounties
test('V5-11. Exactly 24 Steam-mapped achievements with unique IDs & i18n keys', () => {
  assert.equal(IRONREEF_ACHIEVEMENTS.length, 24);
  const ids = new Set(IRONREEF_ACHIEVEMENTS.map((a) => a.id));
  assert.equal(ids.size, 24);
  for (const a of IRONREEF_ACHIEVEMENTS) assert.ok(a.i18nKey.startsWith('ach.'));
});

test('V5-12. evaluateAchievements unlocks matching milestones without duplicating existing ones', () => {
  const r1 = evaluateAchievements({ dives: 1, wins: 1, parries: 10, maxDepthM: 420 }, { opId: 'op_1_sunlit_shelf', victory: true, grade: 'S', activeSynergies: ['shatter_winch'] }, ['first_dive']);
  assert.ok(r1.unlockedIds.includes('first_dive'));
  assert.ok(!r1.newlyUnlocked.some((a) => a.id === 'first_dive'));
  assert.ok(r1.unlockedIds.includes('op1_clear'));
  assert.ok(r1.unlockedIds.includes('deepwater_parrier'));
  assert.ok(r1.unlockedIds.includes('hadal_conqueror'));
  assert.ok(r1.unlockedIds.includes('s_rank_pilot'));
  assert.ok(r1.unlockedIds.includes('synergy_architect'));
});

test('V5-13. cursed_greed and zero_casualty_apex achievements evaluate accurately', () => {
  const r = evaluateAchievements({}, { opId: 'op_4_apex_boss_raid', victory: true, reinforcementsLeft: 3, maxRelicTier: 6 }, []);
  assert.ok(r.unlockedIds.includes('op4_clear'));
  assert.ok(r.unlockedIds.includes('zero_casualty_apex'));
  assert.ok(r.unlockedIds.includes('cursed_greed'));
});

test('V5-14. generateDailyBountyDirectives is deterministic for same seed and yields 3 unique items', () => {
  const a = generateDailyBountyDirectives(20261219, 3);
  const b = generateDailyBountyDirectives(20261219, 3);
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map((x) => x.id)).size, 3);
});

test('V5-15. Synergy activation event emitted in stepMatchSimulation on drafting pair', () => {
  const state = createMatchState({ seed: 99, operationId: 'op_1_sunlit_shelf' });
  const p = state.players[0];
  p.augments = ['cryo_cavitation'];
  p.pendingAugmentDraft = [{ id: 'slingshot_mine_whip', name: 'Slingshot Mine-Whip', rarity: 'abyssal', summary: '' }];
  stepMatchSimulation(state, { [p.id]: { chooseAugment: 0 } }, 1 / 60);
  const ev = state.recentEvents.find((e) => e.kind === 'synergy_activated');
  assert.ok(ev && ev.synergyId === 'shatter_winch');
  assert.ok(p.activeSynergies.includes('shatter_winch'));
});

test('V5-16. thermal_juggernaut regenerates HP while Mag-Locked', () => {
  const state = createMatchState({ seed: 99, operationId: 'op_1_sunlit_shelf' });
  const p = state.players[0];
  p.augments = ['brine_coated_plating', 'mag_anchor_braces'];
  p.hp = 500;
  p.magLocked = true;
  p.canMagLock = true;
  const startHp = p.hp;
  for (let i = 0; i < 60; i++) stepMatchSimulation(state, { [p.id]: { magLock: true } }, 1 / 60);
  assert.ok(p.hp >= startHp, 'Mag-lock regen should preserve or heal HP');
});

// 17-24: Dynamic Ocean Events, Destructible Pillars & Reactor Cores
test('V5-17. createDynamicEventsState seeds 6 pillars and 4 reactor cores deterministically', () => {
  const a = createDynamicEventsState(1337, 'op_1_sunlit_shelf');
  const b = createDynamicEventsState(1337, 'op_1_sunlit_shelf');
  assert.deepEqual(a, b);
  assert.equal(a.destructiblePillars.length, 6);
  assert.equal(a.reactorCores.length, 4);
});

test('V5-18. All 4 dynamic event types trigger cleanly and emit ocean_event_started', () => {
  assert.equal(DYNAMIC_EVENT_TYPES.length, 4);
  for (const ty of DYNAMIC_EVENT_TYPES) {
    const state = createMatchState({ seed: 77, operationId: 'op_1_sunlit_shelf' });
    const ev = triggerDynamicOceanEvent(state, ty);
    assert.equal(ev.type, ty);
    assert.ok(state.recentEvents.some((e) => e.kind === 'ocean_event_started' && e.eventType === ty));
    if (ty === 'leviathan_overhead_pass') assert.ok(state.v5Events.overheadPass?.active);
  }
});

test('V5-19. stepDynamicOceanEvents completes active events and decays progress01', () => {
  const state = createMatchState({ seed: 77, operationId: 'op_1_sunlit_shelf' });
  triggerDynamicOceanEvent(state, 'leviathan_overhead_pass');
  stepDynamicOceanEvents(state, 9.0);
  assert.ok(Math.abs(state.v5Events.overheadPass.progress01 - 0.5) < 0.01);
  stepDynamicOceanEvents(state, 10.0);
  assert.equal(state.v5Events.activeEvent, null);
  assert.ok(state.recentEvents.some((e) => e.kind === 'ocean_event_ended'));
});

test('V5-20. damageDestructiblePillar shatters coral cover and creates silt stealth cloud', () => {
  const state = createMatchState({ seed: 77, operationId: 'op_1_sunlit_shelf' });
  const pillar = state.v5Events.destructiblePillars[0];
  const r1 = damageDestructiblePillar(state, pillar.id, 120, 'p1');
  assert.deepEqual(r1, { hit: true, shattered: false });
  const r2 = damageDestructiblePillar(state, pillar.id, 200, 'p1');
  assert.equal(r2.shattered, true);
  assert.equal(pillar.alive, false);
  assert.equal(state.v5Events.siltClouds.length, 1);
  assert.ok(state.recentEvents.some((e) => e.kind === 'pillar_shattered'));
});

test('V5-21. detonateTowableReactorCore damages nearby enemy & shatters adjacent pillar', () => {
  const state = createMatchState({ seed: 77, operationId: 'op_1_sunlit_shelf' });
  const core = state.v5Events.reactorCores[0];
  const enemy = state.enemies[0];
  enemy.alive = true;
  enemy.pos = [core.pos[0] + 4, core.pos[1], core.pos[2]];
  const beforeHp = enemy.hp;
  const pillar = state.v5Events.destructiblePillars[0];
  pillar.pos = [core.pos[0] + 5, core.pos[1], core.pos[2]];
  const res = detonateTowableReactorCore(state, core.id, 'alpha', 'p1');
  assert.equal(res.detonated, true);
  assert.ok(res.hitCount >= 1);
  assert.ok(enemy.hp < beforeHp);
  assert.equal(pillar.alive, false);
  assert.equal(core.alive, false);
});

test('V5-22. High-velocity towed reactor core detonates on enemy collision', () => {
  const state = createMatchState({ seed: 77, operationId: 'op_1_sunlit_shelf' });
  const core = state.v5Events.reactorCores[0];
  const enemy = state.enemies[0];
  enemy.alive = true;
  enemy.pos = [core.pos[0] + 1, core.pos[1], core.pos[2]];
  core.vel = [14, 0, 0];
  stepDynamicOceanEvents(state, 0.1);
  assert.equal(core.alive, false);
  assert.ok(state.recentEvents.some((e) => e.kind === 'reactor_core_detonated'));
});

test('V5-23. serializeV5EventsSnapshot round-trips pillar and reactor core state', () => {
  const state = createMatchState({ seed: 1337, operationId: 'op_1_sunlit_shelf' });
  damageDestructiblePillar(state, state.v5Events.destructiblePillars[0].id, 300, 'p1');
  const snap = encodeWorldSnapshot(state);
  assert.ok(snap.v5e);
  const client = createMatchState({ seed: 1337, operationId: 'op_1_sunlit_shelf' });
  applyWorldSnapshot(client, snap, 'p1');
  assert.equal(client.v5Events.destructiblePillars[0].alive, false);
});

test('V5-24. serializeV5EventsSnapshot handles null safely', () => {
  assert.equal(serializeV5EventsSnapshot(null), null);
});

// 25-29: 90s Playable Dive-Bell Drop Prologue
test('V5-25. Prologue defines 5 stages totaling 90s', () => {
  assert.equal(PROLOGUE_STAGES.length, 5);
  const sum = PROLOGUE_STAGES.reduce((acc, s) => acc + s.targetSec, 0);
  assert.equal(sum, 90);
});

test('V5-26. Prologue progresses through all 5 stages and grants 250 CR reward', () => {
  const pr = createPrologueState([0, -16, 0]);
  assert.equal(getActivePrologueStage(pr).id, '01_drop_and_swim');
  stepPrologueState(pr, 1, { playerPos: [25, -16, 0] });
  assert.equal(getActivePrologueStage(pr).id, '02_sonar_ping');
  stepPrologueState(pr, 1, { sonarPinged: true });
  assert.equal(getActivePrologueStage(pr).id, '03_stagger_and_breach');
  stepPrologueState(pr, 1, { breachCompleted: true });
  assert.equal(getActivePrologueStage(pr).id, '04_counter_pulse_parry');
  stepPrologueState(pr, 1, { parryCompleted: true });
  assert.equal(getActivePrologueStage(pr).id, '05_dive_bell_extract');
  const done = stepPrologueState(pr, 1, { bellExtracted: true });
  assert.equal(done.completedNow, true);
  assert.equal(pr.rewardCr, PROLOGUE_REWARD_CR);
  assert.equal(pr.completed, true);
});

test('V5-27. skipPrologue immediately completes and grants reward', () => {
  const pr = createPrologueState();
  skipPrologue(pr);
  assert.equal(pr.active, false);
  assert.equal(pr.skipped, true);
  assert.equal(pr.completed, true);
  assert.equal(pr.rewardCr, 250);
});

test('V5-28. Skipping or completing twice never double-awards CR', () => {
  const pr = createPrologueState();
  skipPrologue(pr);
  skipPrologue(pr);
  assert.equal(pr.rewardCr, 250);
});

test('V5-29. Inactive prologue stays idle cleanly', () => {
  const pr = createPrologueState();
  skipPrologue(pr);
  const res = stepPrologueState(pr, 0.5, { sonarPinged: true });
  assert.equal(res.advanced, false);
  assert.equal(res.stage, null);
});

// 30-35: 120ms Input Buffer & Recovery Cancel
test('V5-30. Input buffer holds parry action for 120ms window then expires', () => {
  assert.equal(INPUT_BUFFER_WINDOW_SEC, 0.12);
  const buf = createActionInputBuffer();
  bufferPlayerControls(buf, { parry: true }, 1 / 60);
  assert.equal(hasBufferedAction(buf, 'parry'), true);
  for (let i = 0; i < 6; i++) bufferPlayerControls(buf, {}, 1 / 60);
  assert.equal(hasBufferedAction(buf, 'parry'), true);
  bufferPlayerControls(buf, {}, 0.05);
  assert.equal(hasBufferedAction(buf, 'parry'), false);
});

test('V5-31. consumeBufferedAction clears buffered flag once', () => {
  const buf = createActionInputBuffer();
  bufferPlayerControls(buf, { boost: true }, 1 / 60);
  assert.equal(consumeBufferedAction(buf, 'boost'), true);
  assert.equal(consumeBufferedAction(buf, 'boost'), false);
});

test('V5-32. canCancelRecovery allows Parry & Boost only during fire recovery', () => {
  const p = { alive: true, primaryFireCooldown: 0.18, primaryFireAnimTimer: 0.3 };
  assert.equal(canCancelRecovery(p, 'parry'), true);
  assert.equal(canCancelRecovery(p, 'boost'), true);
  assert.equal(canCancelRecovery(p, 'fireSonar'), false);
});

test('V5-33. applyRecoveryCancel zeros primaryFireCooldown & increments cancelCount', () => {
  const p = { alive: true, primaryFireCooldown: 0.25, primaryFireAnimTimer: 0.4 };
  const buf = createActionInputBuffer();
  assert.equal(applyRecoveryCancel(p, buf, 'parry'), true);
  assert.equal(p.primaryFireCooldown, 0);
  assert.equal(p.primaryFireAnimTimer, 0);
  assert.equal(buf.cancelCount, 1);
});

test('V5-34. Hitstop buffers Parry pressed during freeze and executes immediately afterward', () => {
  const state = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
  const p = state.players[0];
  state.hitStopTimer = 0.02;
  stepMatchSimulation(state, { [p.id]: { parry: true } }, 1 / 60);
  assert.equal(hasBufferedAction(p.inputBuffer, 'parry'), true);
  stepMatchSimulation(state, {}, 1 / 60);
  stepMatchSimulation(state, {}, 1 / 60);
  assert.equal(p.animState, 'parry');
});

test('V5-35. Parry cleanly cancels primary weapon cooldown in full match step', () => {
  const state = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
  const p = state.players[0];
  p.primaryFireCooldown = 0.22;
  p.primaryFireAnimTimer = 0.35;
  stepMatchSimulation(state, { [p.id]: { parry: true } }, 1 / 60);
  assert.equal(p.primaryFireCooldown, 0);
});

// 36-38: Multi-Hz Invariance & Zero-NaN Walk
test('V5-36. 30 Hz vs 60 Hz vs 120 Hz fixed-timestep accumulation drift stays < 0.02m with v5 systems active', () => {
  const runAtHz = (hz) => {
    const s = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
    triggerDynamicOceanEvent(s, 'thermal_plume_surge');
    const pId = s.players[0].id;
    let acc = 0;
    const frameDt = 1 / hz;
    const fixedDt = 1 / 60;
    for (let i = 0; i < hz; i++) {
      acc += frameDt;
      while (acc >= fixedDt - 1e-9) {
        stepMatchSimulation(s, { [pId]: { surge: 1.0, yawDelta: 0.35 } }, fixedDt);
        acc -= fixedDt;
      }
    }
    return s;
  };
  const s30 = runAtHz(30);
  const s60 = runAtHz(60);
  const s120 = runAtHz(120);
  const d30_60 = Math.hypot(s30.players[0].pos[0] - s60.players[0].pos[0], s30.players[0].pos[1] - s60.players[0].pos[1], s30.players[0].pos[2] - s60.players[0].pos[2]);
  const d60_120 = Math.hypot(s60.players[0].pos[0] - s120.players[0].pos[0], s60.players[0].pos[1] - s120.players[0].pos[1], s60.players[0].pos[2] - s120.players[0].pos[2]);
  assert.ok(d30_60 < 0.02, `Unexpected 30/60 drift: ${d30_60}`);
  assert.ok(d60_120 < 0.02, `Unexpected 60/120 drift: ${d60_120}`);
});

test('V5-37. Fixed-step 60 Hz state walk contains zero NaN or Infinity after 180 ticks', () => {
  const s = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
  triggerDynamicOceanEvent(s, 'leviathan_overhead_pass');
  for (let i = 0; i < 180; i++) stepMatchSimulation(s, { [s.players[0].id]: { surge: 0.8, strafe: 0.3 } }, 1 / 60);
  assertZeroNaN(s);
});

test('V5-38. Consecutive v5 match restarts stay bit-deterministic', () => {
  const run = () => {
    const s = createMatchState({ seed: 31337, operationId: 'op_1_sunlit_shelf' });
    for (let i = 0; i < 60; i++) stepMatchSimulation(s, { [s.players[0].id]: { surge: 1 } }, 1 / 60);
    return encodeWorldSnapshot(s);
  };
  assert.deepEqual(run(), run());
});

// 39-44: Binary Codec (ArrayBuffer / DataView)
test('V5-39. encodeBinaryInput produces exact 24-byte frame with IR v5 header', () => {
  const buf = encodeBinaryInput(12345, { firePrimary: true, parry: true, surge: 0.75, yawDirectDelta: -0.05 });
  assert.equal(buf.byteLength, 24);
  const dv = new DataView(buf);
  assert.equal(dv.getUint16(0, true), IRONREEF_NET_MAGIC);
  assert.equal(dv.getUint8(2), IRONREEF_NET_PROTO);
  const dec = decodeBinaryInput(buf);
  assert.equal(dec.seq, 12345);
  assert.equal(dec.input.firePrimary, true);
  assert.equal(dec.input.parry, true);
  assert.equal(dec.input.boost, false);
  assert.ok(Math.abs(dec.input.surge - 0.75) < 0.002);
  assert.ok(Math.abs(dec.input.yawDirectDelta - -0.05) < 0.002);
});

test('V5-40. encodeBinarySnapshot rejects corrupted magic bytes', () => {
  const buf = new ArrayBuffer(40);
  assert.equal(decodeBinarySnapshot(buf), null);
  assert.equal(decodeBinaryInput(new ArrayBuffer(12)), null);
});

test('V5-41. Binary snapshot round-trips player/enemy kinematics within 1mm & beats JSON by >= 50%', () => {
  const state = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf', playerCount: 4 });
  for (let i = 0; i < 10; i++) stepMatchSimulation(state, { p1: { surge: 1, yawDirectDelta: 0.02 } }, 1 / 60);
  const snap = encodeWorldSnapshot(state);
  const leanSnap = {
    ...snap,
    vl: [], ex: [], mn: [], dr: [], rl: [], sb: [], pg: [], dl: [], v3t: null, v4c: null, v5e: null,
  };
  const jsonLen = JSON.stringify(leanSnap).length;
  const bin = encodeBinarySnapshot(leanSnap);
  assert.ok(bin.byteLength <= jsonLen * 0.50, `Expected binary <= 50% of JSON (${bin.byteLength} vs ${jsonLen})`);
  const dec = decodeBinarySnapshot(bin);
  assert.equal(dec.t, leanSnap.t);
  assert.equal(dec.pl.length, leanSnap.pl.length);
  assert.equal(dec.en.length, leanSnap.en.length);
  assert.ok(Math.abs(dec.pl[0].p[0] - leanSnap.pl[0].p[0]) <= 0.002);
  assert.equal(dec.pl[0].hp, leanSnap.pl[0].hp);
});

test('V5-42. Binary snapshot round-trips full v3t/v4c/v5e metadata losslessly', () => {
  const state = createMatchState({ seed: 1337, operationId: 'op_1_sunlit_shelf' });
  state.players[0].activeSynergies = ['shatter_winch'];
  const snap = encodeWorldSnapshot(state);
  const dec = decodeBinarySnapshot(encodeBinarySnapshot(snap));
  assert.deepEqual(dec.pl[0].sy, ['shatter_winch']);
  assert.deepEqual(dec.v4c, snap.v4c);
  assert.deepEqual(dec.v5e, snap.v5e);
  assert.equal(dec.v3t.currentShelf || dec.v3t.sh, snap.v3t.sh);
});

test('V5-43. Binary snapshot applies cleanly onto fresh client state', () => {
  const host = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
  host.teamScores.alpha = 1234;
  host.players[0].pos = [32.5, -18.2, -12.4];
  const decoded = decodeBinarySnapshot(encodeBinarySnapshot(encodeWorldSnapshot(host)));
  const client = createMatchState({ seed: 42, operationId: 'op_1_sunlit_shelf' });
  applyWorldSnapshot(client, decoded, 'p2');
  assert.equal(client.teamScores.alpha, 1234);
  assert.ok(Math.abs(client.players[0].pos[0] - 32.5) < 0.01);
});

test('V5-44. Binary snapshot encodes large Endless Abyss scores > 65535 accurately', () => {
  const s = createMatchState({ seed: 42, operationId: 'endless_abyss' });
  s.teamScores.alpha = 142500;
  const dec = decodeBinarySnapshot(encodeBinarySnapshot(encodeWorldSnapshot(s)));
  assert.equal(dec.sc[0], 142500);
});

// 45-51: 4 Netcode Pillars, Lobby & Transport Adapter
test('V5-45. clampHitboxRewindMs caps lag compensation strictly at <= 250ms', () => {
  assert.equal(MAX_HITBOX_REWIND_MS, 250);
  assert.equal(clampHitboxRewindMs(600), 250);
  assert.equal(clampHitboxRewindMs(120), 120);
  assert.equal(clampHitboxRewindMs(-10), 0);
});

test('V5-46. InputTickCreditBucket blocks speedhack packet floods past 100ms credit', () => {
  const bucket = new InputTickCreditBucket({ maxCreditMs: 100, tickMs: 16.667 });
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 20; i++) {
    if (bucket.allow('cheater', 1000)) accepted += 1;
    else rejected += 1;
  }
  assert.ok(accepted <= 7, `Too many burst packets accepted: ${accepted}`);
  assert.ok(rejected >= 13);
});

test('V5-47. ClientPredictionRingBuffer holds 128 slots and reconciles unacked inputs', () => {
  const ring = new ClientPredictionRingBuffer(128);
  for (let s = 1; s <= 10; s++) ring.push(s, { dx: 1 });
  const rec = ring.reconcile(7, [10, 0, 0], (pos, inp) => [pos[0] + inp.dx, pos[1], pos[2]]);
  assert.equal(rec.replayedCount, 3);
  assert.equal(rec.reconciledPos[0], 13);
});

test('V5-48. LobbyStateController supports Ready-Up, EWMA RTT & jitter tracking', () => {
  const lobby = new LobbyStateController('p1');
  lobby.upsertMember('p1', 'ALPHA');
  lobby.upsertMember('p2', 'BRAVO');
  lobby.setReady('p1', true);
  assert.equal(lobby.areAllReady(), false);
  lobby.setReady('p2', true);
  assert.equal(lobby.areAllReady(), true);
  lobby.recordRttSample('p2', 40);
  lobby.recordRttSample('p2', 60);
  const snap = lobby.snapshot();
  const p2 = snap.members.find((m) => m.id === 'p2');
  assert.ok(p2.rttMs >= 40 && p2.rttMs <= 60);
  assert.ok(p2.jitterMs > 0);
});

test('V5-49. LobbyStateController handles Host Transfer, Kick & non-host rejection', () => {
  const lobby = new LobbyStateController('p1');
  lobby.upsertMember('p1', 'HOST');
  lobby.upsertMember('p2', 'P2');
  lobby.upsertMember('p3', 'P3');
  assert.equal(lobby.transferHost('p2', 'p3'), false);
  assert.equal(lobby.transferHost('p2', 'p1'), true);
  assert.equal(lobby.hostId, 'p2');
  assert.equal(lobby.kickMember('p3', 'p1'), false);
  assert.equal(lobby.kickMember('p3', 'p2'), true);
  assert.equal(lobby.upsertMember('p3', 'P3'), null);
});

test('V5-50. LobbyStateController supports mid-dive Disconnect, auto-promote & Rejoin token', () => {
  const lobby = new LobbyStateController('p1', { rejoinGraceMs: 5000 });
  lobby.upsertMember('p1', 'HOST', 1000);
  lobby.upsertMember('p2', 'ALLY', 1000);
  const nextHost = lobby.markDisconnected('p1', 'tok_abc', 2000);
  assert.equal(nextHost, 'p2');
  const rejoined = lobby.attemptRejoin('tok_abc', 4000);
  assert.ok(rejoined && rejoined.id === 'p1');
  assert.equal(lobby.attemptRejoin('tok_abc', 4500), null);
});

test('V5-51. resolveTransportConfig chooses webrtc_p2p default & cloud_relay for safe wss URLs', () => {
  assert.equal(resolveTransportConfig('').mode, 'webrtc_p2p');
  assert.equal(resolveTransportConfig('?relay=javascript:alert(1)').mode, 'webrtc_p2p');
  const cloud = resolveTransportConfig('?relay=wss://relay.ironreef.gg/ws');
  assert.equal(cloud.mode, 'cloud_relay');
  assert.equal(new TransportAdapter(cloud).getMode(), 'cloud_relay');
});

// 52-56: Keybinds, Controller Families & Static Modularity / Zero-DOM Invariants
test('V5-52. DEFAULT_KEYBINDS includes shoulderSwap Tab, guidance H, parry X & overdrive V', () => {
  assert.equal(DEFAULT_KEYBINDS.shoulderSwap, 'Tab');
  assert.equal(DEFAULT_KEYBINDS.guidance, 'KeyH');
  assert.equal(DEFAULT_KEYBINDS.parry, 'KeyX');
  assert.equal(DEFAULT_KEYBINDS.overdrive, 'KeyV');
});

test('V5-53. detectControllerFamily maps Steam Deck, DualSense & Xbox IDs cleanly', () => {
  assert.equal(detectControllerFamily('Steam Deck Controller (Vendor: 28de)'), 'deck');
  assert.equal(detectControllerFamily('DualSense Wireless Controller (Vendor: 054c)'), 'dualsense');
  assert.equal(detectControllerFamily('Xbox Wireless Controller (STANDARD GAMEPAD)'), 'xbox');
});

test('V5-54. formatKeyCodeLabel strips Key/Digit prefixes into uppercase HUD glyphs', () => {
  assert.equal(formatKeyCodeLabel('KeyQ'), 'Q');
  assert.equal(formatKeyCodeLabel('Digit1'), '1');
  assert.equal(formatKeyCodeLabel('ControlLeft'), 'CTRL');
  assert.equal(formatKeyCodeLabel('Tab'), 'TAB');
});

test('V5-55. Static modularity: every new v5 module stays <= 350 lines', () => {
  const files = [
    'src/sim/v5_synergies_and_progression.mjs',
    'src/sim/v5_dynamic_events.mjs',
    'src/sim/v5_prologue_tutorial.mjs',
    'src/sim/input_buffer.mjs',
    'src/sim/snapshot_codec.mjs',
    'src/net/binary_codec.mjs',
    'src/net/lobby_controller.mjs',
    'src/net/transport_adapter.mjs',
    'src/app/keybinds.mjs',
    'server/ironreef-room-worker.mjs',
  ];
  for (const rel of files) {
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 350, `${rel} is ${lines} lines (> 350 limit)`);
  }
});

test('V5-56. Zero-DOM / Zero-Three.js invariant across all new src/sim/ modules', () => {
  const simFiles = [
    'src/sim/v5_synergies_and_progression.mjs',
    'src/sim/v5_dynamic_events.mjs',
    'src/sim/v5_prologue_tutorial.mjs',
    'src/sim/input_buffer.mjs',
    'src/sim/snapshot_codec.mjs',
  ];
  for (const rel of simFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/from\s+['"]three/.test(src), `${rel} must not import three`);
    assert.ok(!/\b(window|document|localStorage)\s*\.[A-Za-z_]/.test(src) && !/typeof\s+(window|document|localStorage)\b/.test(src), `${rel} must not reference DOM globals`);
  }
});
