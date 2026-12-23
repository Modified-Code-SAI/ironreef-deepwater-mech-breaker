// Comprehensive Full-Game Completion, Campaign Operations, Signature Modules, Progression,
// 30/60/120 Hz Invariance, Masher-vs-Skilled Balance & Netcode Operation-Sync Test Suite.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BLACK_BOX_CODEX,
  EXPEDITION_OPERATIONS,
  FIXED_DT,
  FRAME_MODULES,
  MECH_LIVERIES,
  OPERATION_ORDER,
  PILOT_RANKS,
  computeOperationGrade,
  computePilotRank,
} from '../src/sim/constants.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';
import { computeAIMechControl } from '../src/sim/enemies.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import { RoomNetcodeManager } from '../src/net/room_netcode.mjs';
import {
  loadIronreefProfile,
  resetIronreefProfile,
  saveIronreefProfile,
} from '../src/ui/ironreef_ui.mjs';
import { IronreefAudioStudio } from '../src/audio/underwater_audio.mjs';

test('F01. All 6 Operations, 9 Signature Modules, 6 Liveries, 10 Pilot Ranks & 16 Codex Logs exist cleanly', () => {
  assert.equal(OPERATION_ORDER.length, 6);
  for (const opId of OPERATION_ORDER) {
    assert.ok(EXPEDITION_OPERATIONS[opId], `Missing operation ${opId}`);
    assert.ok(EXPEDITION_OPERATIONS[opId].code && EXPEDITION_OPERATIONS[opId].label);
  }
  assert.equal(Object.keys(FRAME_MODULES).length, 9);
  for (const fId of ['breaker', 'goliath', 'specter']) {
    const count = Object.values(FRAME_MODULES).filter((m) => m.frameId === fId).length;
    assert.equal(count, 3, `Frame ${fId} should have 3 signature modules`);
  }
  assert.equal(Object.keys(MECH_LIVERIES).length, 6);
  assert.equal(PILOT_RANKS.length, 10);
  assert.equal(Object.keys(BLACK_BOX_CODEX).length, 16);
});

test('F02. Campaign Operation 01, 02, 03 & Endless Abyss configure distinct anchors, targets, and boss rules', () => {
  const op1 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const op2 = createMatchState({ operationId: 'op_2_dreadnought_purge', seed: 1337 });
  const op3 = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 1337 });
  const endless = createMatchState({ operationId: 'endless_abyss', seed: 1337 });

  assert.equal(op1.targetSalvage, 1800);
  assert.equal(op2.targetSalvage, 2600);
  assert.equal(op3.targetSalvage, 3200);
  assert.equal(op3.operation.bossRequired, true);
  assert.equal(endless.operation.endless, true);

  // OP 02 spawns deeper than OP 01, and OP 03 spawns deeper near the trench than OP 02
  assert.ok(op2.players[0].pos[1] < op1.players[0].pos[1], 'OP 02 should spawn deeper than OP 01');
  assert.ok(op3.players[0].pos[1] < op2.players[0].pos[1], 'OP 03 should spawn deeper than OP 02');
});

test('F03. Operation 03 requires Charybdis Leviathan kill & voluntary Dive-Bell extraction before Victory', () => {
  const state = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 2026 });
  state.teamScores.alpha = state.targetSalvage + 500;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.matchStatus, 'active', 'OP 03 must remain active while Charybdis is still alive');

  // Complete pre-extraction stages (signal + deep vault + Charybdis kill) -> unlocks extraction without auto-ending
  state.stats.maxDepthReachedM = 300;
  state.stats.sosScannedCount = 1;
  state.stats.vaultsCrackedCount = 1;
  state.stats.leviathanSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.equal(state.matchStatus, 'active', 'OP 03 must never auto-win before player-initiated Dive-Bell extraction');

  // Player completes voluntary Dive-Bell Bank extraction -> Victory!
  state.stats.diveBellsBankedCount = (state.stats.diveBellsBankedCount || 0) + 1;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.matchStatus, 'victory');
  assert.equal(state.winnerTeam, 'alpha');
});

test('F04. Endless Abyss escalates threatTier every 1500 salvage and emits threat_escalated event', () => {
  const state = createMatchState({ operationId: 'endless_abyss', seed: 4242 });
  assert.equal(state.threatTier, 1);

  state.teamScores.alpha = 1600;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.threatTier, 2);
  assert.ok(state.recentEvents.some((e) => e.kind === 'threat_escalated' && e.threatTier === 2));
  assert.equal(state.matchStatus, 'active', 'Endless mode must never end on salvage threshold');
});

test('F05. Wingmen spawn offset safely outside Title/Mech-Bay front camera frustum', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, playerCount: 4 });
  const hero = state.players[0];
  for (let i = 1; i < state.players.length; i++) {
    const wing = state.players[i];
    const dist = Math.hypot(wing.pos[0] - hero.pos[0], wing.pos[2] - hero.pos[2]);
    assert.ok(dist >= 24.0, `Wingman ${wing.id} too close to hero (${dist.toFixed(1)}m)`);
  }
});

test('F06. Vault 50% ambush emits vault_ambush and Lift-Bag activation emits extraction_started', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 5511 });
  const lp = state.players[0];
  const vault = state.salvageVaults[0];
  assert.ok(vault);

  // Move right onto vault and hold F until 50% threshold triggers ambush
  lp.pos = [...vault.pos];
  let sawAmbush = false;
  for (let t = 0; t < 400; t++) {
    stepMatchSimulation(state, { [lp.id]: { interactBeacon: true } }, FIXED_DT);
    if (state.recentEvents.some((e) => e.kind === 'vault_ambush')) {
      sawAmbush = true;
      break;
    }
  }
  assert.ok(sawAmbush, 'Expected vault_ambush event at 50% winch progress');

  // Now move onto an idle extraction zone with cargo and activate it
  const ex = state.extractions[0];
  assert.ok(ex);
  lp.carriedSalvage = 400;
  lp.pos = [ex.pos[0], ex.pos[1] + 2, ex.pos[2]];
  stepMatchSimulation(state, { [lp.id]: { interactBeacon: true } }, FIXED_DT);
  assert.equal(ex.status, 'active');
  assert.ok(state.recentEvents.some((e) => e.kind === 'extraction_started'));
});

test('F07. New Signature Module: breaker_breach_siphon restores +140 HP & +35 capacitor on Breach Rip', () => {
  const state = createMatchState({
    operationId: 'op_1_sunlit_shelf',
    seed: 777,
    localFrameId: 'breaker',
    equippedMods: ['breaker_breach_siphon'],
  });
  const lp = state.players[0];
  const target = state.enemies[0];
  target.pos = [lp.pos[0], lp.pos[1], lp.pos[2] - 5.5];
  target.staggerTimer = 3.5;
  lp.hp = lp.maxHp - 220;
  lp.capacitor = 20;
  lp.tether = {
    active: true,
    targetId: target.id,
    targetType: 'entity',
    anchorPos: [...target.pos],
    restLength: 5.5,
    reeling: true,
    age: 0,
  };

  const hpBefore = lp.hp;
  const capBefore = lp.capacitor;
  let ripEvt = null;
  for (let t = 0; t < 5 && !ripEvt; t++) {
    stepMatchSimulation(state, { [lp.id]: { fireHarpoon: true, reelIn: true } }, FIXED_DT);
    ripEvt = state.recentEvents.find((e) => e.kind === 'breach_rip');
  }
  assert.ok(ripEvt, 'Expected breach_rip event');
  assert.ok(lp.hp >= hpBefore + 135, `Expected HP siphon heal (${hpBefore} -> ${lp.hp})`);
  assert.ok(lp.capacitor >= capBefore + 30, `Expected capacitor siphon refund (${capBefore} -> ${lp.capacitor})`);
});

test('F08. New Signature Module: goliath_aegis_bulwark adds +120m crush-depth rating & prevents crushStress at -520m', () => {
  const bBase = createMechPhysicsState('goliath', [0, -520, 0], 0);
  const bMod = createMechPhysicsState('goliath', [0, -520, 0], 0);
  const worldSample = { seabedY: -900, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  for (let i = 0; i < 60; i++) {
    stepUnderwaterBody(bBase, {}, worldSample, FIXED_DT, { hasAegisBulwarkMod: false });
    stepUnderwaterBody(bMod, {}, worldSample, FIXED_DT, { hasAegisBulwarkMod: true });
  }
  assert.ok(bBase.crushStress > 0.05, 'Goliath without bulwark should take crushStress at -520m (>450m base)');
  assert.equal(bMod.crushStress, 0, 'Goliath with Aegis Bulwark (+120m => 570m) should have 0 crushStress at -520m');
});

test('F09. New Signature Module: specter_hunter_rail extends lock-on range to 197m', () => {
  const sBase = createMatchState({ localFrameId: 'specter', equippedMods: [], seed: 101 });
  const sMod = createMatchState({ localFrameId: 'specter', equippedMods: ['specter_hunter_rail'], seed: 101 });

  for (const st of [sBase, sMod]) {
    st.enemies = [st.enemies[0]];
    const lp = st.players[0];
    lp.yaw = 0;
    lp.pitch = 0;
    st.enemies[0].pos = [lp.pos[0], lp.pos[1], lp.pos[2] - 180];
    stepMatchSimulation(st, {}, FIXED_DT);
  }
  assert.equal(sBase.players[0].lockTargetId, null, 'Base Specter should not lock at 180m (> 155m)');
  assert.equal(sMod.players[0].lockTargetId, sMod.enemies[0].id, 'Hunter Rail Specter should lock at 180m (<= 197m)');
});

test('F10. Pilot Rank I-X calculation & Operation Grade S/A/B/C scoring are monotonic and clamped', () => {
  const r1 = computePilotRank(0);
  const r5 = computePilotRank(7500);
  const r10 = computePilotRank(999999);
  assert.equal(r1.rank, 1);
  assert.ok(r5.rank > r1.rank && r5.rank < 10);
  assert.equal(r10.rank, 10);
  assert.equal(r10.progress01, 1.0);

  const gS = computeOperationGrade({
    victory: true,
    salvageEarned: 2600,
    contractCompleted: true,
    breachRips: 4,
    hydroGrazes: 3,
    reinforcementsLeft: 3,
  });
  const gC = computeOperationGrade({ victory: false, salvageEarned: 300 });
  assert.equal(gS, 'S');
  assert.equal(gC, 'C');
});

test('F11. Snapshot encode/decode round-trips operationId and Endless threatTier accurately', () => {
  const host = createMatchState({ operationId: 'endless_abyss', seed: 919 });
  host.threatTier = 3;
  const snap = encodeWorldSnapshot(host);
  const client = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 919 });
  applyWorldSnapshot(client, snap, 'slot_2');
  assert.equal(client.operationId, 'endless_abyss');
  assert.equal(client.threatTier, 3);
});

test('F12. 30 Hz vs 60 Hz vs 120 Hz fixed-timestep accumulation maintains frame-rate invariance', () => {
  const runAtHz = (hz) => {
    const st = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 31415 });
    const frameDt = 1 / hz;
    let accum = 0;
    const totalSec = 3.0;
    const frames = Math.round(totalSec * hz);
    for (let f = 0; f < frames; f++) {
      accum += frameDt;
      while (accum >= FIXED_DT - 1e-9) {
        stepMatchSimulation(st, { p1: { surge: 0.9, strafe: 0.25, yawDelta: 0.15 } }, FIXED_DT);
        accum -= FIXED_DT;
      }
    }
    return st;
  };

  const s30 = runAtHz(30);
  const s60 = runAtHz(60);
  const s120 = runAtHz(120);

  assert.equal(s30.tick, s60.tick);
  assert.equal(s60.tick, s120.tick);
  for (let axis = 0; axis < 3; axis++) {
    assert.ok(Math.abs(s30.players[0].pos[axis] - s60.players[0].pos[axis]) < 1e-6);
    assert.ok(Math.abs(s60.players[0].pos[axis] - s120.players[0].pos[axis]) < 1e-6);
  }
});

test('F13. Degenerate Button-Masher vs Skilled Tactical Bot combat balance invariant', () => {
  const runStrategy = (strategy, episodes = 6) => {
    let totalScore = 0;
    let survivedCount = 0;
    let vaultsOrKills = 0;
    for (let ep = 0; ep < episodes; ep++) {
      const sim = createMatchState({
        operationId: 'op_1_sunlit_shelf',
        seed: 8000 + ep * 17,
        playerCount: 1, // Isolate player agency strictly!
      });
      const lp = sim.players[0];
      for (let t = 0; t < 720; t++) {
        let ctrl;
        if (strategy === 'masher') {
          // Blind stationary LMB spammer
          ctrl = { firePrimary: true };
        } else {
          ctrl = computeAIMechControl(lp, sim, FIXED_DT);
          if (t % 180 === 20) ctrl.fireSonar = true;
        }
        stepMatchSimulation(sim, { p1: ctrl }, FIXED_DT);
      }
      totalScore += sim.teamScores.alpha + lp.carriedSalvage;
      if (lp.alive) survivedCount++;
      vaultsOrKills += (lp.kills || 0) + (sim.stats.vaultsCrackedCount || 0);
    }
    return {
      avgValue: totalScore / episodes,
      survivalRate: survivedCount / episodes,
      avgActions: vaultsOrKills / episodes,
    };
  };

  const masher = runStrategy('masher', 5);
  const skilled = runStrategy('skilled', 5);

  // Skilled tactical play must dramatically outperform stationary button mashing
  assert.ok(
    skilled.avgValue > masher.avgValue + 150,
    `Skilled (${skilled.avgValue.toFixed(0)}) must beat stationary masher (${masher.avgValue.toFixed(0)}) by >150 salvage`
  );
  assert.ok(skilled.survivalRate >= 0.6, `Skilled survival rate (${skilled.survivalRate}) should be >= 60%`);
});

test('F14. Profile persistence round-trips new Operations, Liveries, Audio Volumes, Career Stats & Reset', () => {
  const store = new Map();
  const prevWin = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };
  try {
    const p = loadIronreefProfile();
    assert.equal(p.selectedOperationId, 'op_1_sunlit_shelf');
    assert.equal(p.selectedLiveryId, 'pelagic_standard');
    assert.equal(p.musicVolume, 0.72);
    assert.equal(p.sfxVolume, 0.90);

    p.selectedOperationId = 'op_3_charybdis_abyss';
    p.unlockedLiveries.push('abyssal_stealth');
    p.selectedLiveryId = 'abyssal_stealth';
    p.musicVolume = 0.45;
    p.sfxVolume = 0.55;
    p.mouseSensitivity = 1.3;
    p.invertPitch = true;
    p.totalSalvageEarned = 5200;
    p.bestGrades.op_1_sunlit_shelf = 'S';
    saveIronreefProfile(p);

    const reloaded = loadIronreefProfile();
    assert.equal(reloaded.selectedOperationId, 'op_3_charybdis_abyss');
    assert.equal(reloaded.selectedLiveryId, 'abyssal_stealth');
    assert.equal(reloaded.musicVolume, 0.45);
    assert.equal(reloaded.sfxVolume, 0.55);
    assert.equal(reloaded.mouseSensitivity, 1.3);
    assert.equal(reloaded.invertPitch, true);
    assert.equal(reloaded.totalSalvageEarned, 5200);
    assert.equal(reloaded.bestGrades.op_1_sunlit_shelf, 'S');

    const reset = resetIronreefProfile();
    assert.equal(reset.salvageBank, 450);
    assert.equal(reset.totalSalvageEarned, 0);
    assert.equal(reset.selectedOperationId, 'op_1_sunlit_shelf');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('F15. Online RoomNetcode syncs operationId & contractId across host and BroadcastChannel client', async () => {
  const buses = new Map();
  class MockBC {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      if (!buses.has(name)) buses.set(name, new Set());
      buses.get(name).add(this);
    }
    postMessage(data) {
      const peers = buses.get(this.name);
      if (!peers) return;
      for (const p of peers) {
        if (p !== this) {
          queueMicrotask(() => {
            if (typeof p.onmessage === 'function') p.onmessage({ data: structuredClone(data) });
          });
        }
      }
    }
    close() {
      buses.get(this.name)?.delete(this);
    }
  }
  const channelFactory = (name) => new MockBC(name);

  const host = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const client = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  try {
    const hRes = await host.hostRoom({ roomCode: 'TEST', mode: 'coop_pve', seed: 1337, frameId: 'breaker' });
    assert.equal(hRes.ok, true);
    const jRes = await client.joinRoom('TEST', { frameId: 'specter' });
    assert.equal(jRes.ok, true);

    host.syncRoomConfig({
      mode: 'coop_pve',
      operationId: 'op_2_dreadnought_purge',
      contractId: 'graveyard_clear',
      seed: 9001,
    });
    await new Promise((r) => setTimeout(r, 25));

    assert.equal(client.operationId, 'op_2_dreadnought_purge');
    assert.equal(client.contractId, 'graveyard_clear');
    assert.equal(client.seed, 9001);
  } finally {
    host.leaveRoom();
    client.leaveRoom();
  }
});

test('F16. Underwater Audio Studio exposes music/sfx volume & cockpit cues safely in headless Node', () => {
  const audio = new IronreefAudioStudio();
  audio.setMasterVolume(0.75);
  audio.setMusicVolume(0.5);
  audio.setSfxVolume(0.8);
  assert.equal(audio.masterVolume, 0.75);
  assert.equal(audio.musicVolume, 0.5);
  assert.equal(audio.sfxVolume, 0.8);
  // Safe no-op calls before WebAudio unlock
  audio.playLockAcquired();
  audio.playHitmarker(true, true);
  audio.playVictoryFanfare();
  audio.playDefeatHorn();
  audio.dispose();
});
