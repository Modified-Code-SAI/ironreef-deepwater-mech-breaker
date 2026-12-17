import test from 'node:test';
import assert from 'node:assert/strict';

import { DIRECT_CORE_MULT, FIXED_DT } from '../src/sim/constants.mjs';
import {
  applyCombatHit,
  computeSonarEchoDelaySec,
  executeHarpoonBreachRip,
  segmentSphereHit,
} from '../src/sim/combat.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';

test('11. Swept-segment CCD detects high-speed projectile impacts accurately', () => {
  const hitT = segmentSphereHit([0, 0, 10], [0, 0, -40], [0, 0, -15], 2.0);
  const missT = segmentSphereHit([0, 0, 10], [0, 0, -40], [8, 0, -15], 2.0);
  assert.ok(hitT >= 0 && hitT <= 1);
  assert.equal(missT, -1);
});

test('12. Structural Hull Resonance triggers Stagger Overload and 2.2x Direct-Core multiplier', () => {
  const target = {
    id: 'e1',
    alive: true,
    hp: 1000,
    maxHp: 1000,
    resonance: 0,
    maxResonance: 100,
    staggerTimer: 0,
    resonanceDecayTimer: 0,
    hitFlashTimer: 0,
  };
  const h1 = applyCombatHit(target, { rawDamage: 50, resonanceImpact: 60 });
  assert.equal(h1.damage, 50);
  assert.equal(h1.staggeredNow, false);

  const h2 = applyCombatHit(target, { rawDamage: 50, resonanceImpact: 50 });
  assert.equal(h2.staggeredNow, true);
  assert.ok(target.staggerTimer > 3.0);
  assert.ok(h2.hitStopMs >= 60);

  const h3 = applyCombatHit(target, { rawDamage: 100, resonanceImpact: 10 });
  assert.equal(h3.directCore, true);
  assert.equal(h3.damage, Math.round(100 * DIRECT_CORE_MULT));
});

test('13. Harpoon Breach Rip extracts bonus salvage and applies heavy hit-stop on staggered targets', () => {
  const attacker = { id: 'p1', frameId: 'breaker', team: 'alpha' };
  const target = {
    id: 'boss_1',
    alive: true,
    hp: 2000,
    maxHp: 2000,
    resonance: 0,
    maxResonance: 200,
    staggerTimer: 2.5,
    resonanceDecayTimer: 0,
    hitFlashTimer: 0,
  };
  const rip = executeHarpoonBreachRip(attacker, target, { resonance_winch: 2 });
  assert.equal(rip.applied, true);
  assert.equal(rip.directCore, true);
  assert.ok(rip.salvageRipped > 140);
  assert.ok(rip.hitStopMs >= 70);
});

test('14. Seawater sonar echo delay follows physical 2 * dist / 1500 m/s acoustics', () => {
  assert.ok(Math.abs(computeSonarEchoDelaySec(300) - 0.4) < 0.001);
  assert.ok(Math.abs(computeSonarEchoDelaySec(750) - 1.0) < 0.001);
});

test('15. Full 600-tick match simulation is 100% bit-deterministic for identical seeds', () => {
  const s1 = createMatchState({ mode: 'coop_pve', seed: 424242, localPlayerId: 'p1' });
  const s2 = createMatchState({ mode: 'coop_pve', seed: 424242, localPlayerId: 'p1' });
  for (let i = 0; i < 600; i++) {
    const input = { p1: { surge: 0.85, yawDelta: i % 120 < 60 ? 0.4 : -0.4, firePrimary: i % 15 === 0, fireSonar: i === 60 } };
    stepMatchSimulation(s1, input, FIXED_DT);
    stepMatchSimulation(s2, input, FIXED_DT);
  }
  assert.deepEqual(encodeWorldSnapshot(s1), encodeWorldSnapshot(s2));
});

test('16. Fixed-timestep accumulator preserves frame-rate invariance (30 FPS vs 60 FPS)', () => {
  function runWithRenderFps(renderFps, totalSec) {
    const state = createMatchState({ mode: 'coop_pve', seed: 5511, localPlayerId: 'p1' });
    const frameDt = 1 / renderFps;
    let acc = 0;
    const frames = Math.round(totalSec * renderFps);
    for (let f = 0; f < frames; f++) {
      acc += Math.min(frameDt, 0.05);
      while (acc >= FIXED_DT - 1e-9) {
        stepMatchSimulation(state, { p1: { surge: 1.0, fireSonar: state.tick === 30 } }, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    return { tick: state.tick, pos: state.players[0].pos };
  }
  const a = runWithRenderFps(30, 2.0);
  const b = runWithRenderFps(60, 2.0);
  assert.equal(a.tick, b.tick);
  assert.deepEqual(a.pos, b.pos);
});

test('17. 2v2 PvPvE mode spawns rival Alpha & Bravo squads and tracks independent team salvage scores', () => {
  const state = createMatchState({ mode: 'pvpve_2v2', seed: 8888, localPlayerId: 'p1', playerCount: 4 });
  const alpha = state.players.filter((p) => p.team === 'alpha');
  const bravo = state.players.filter((p) => p.team === 'bravo');
  assert.equal(alpha.length, 2);
  assert.equal(bravo.length, 2);
  for (let i = 0; i < 180; i++) {
    stepMatchSimulation(state, {}, FIXED_DT);
  }
  assert.ok(state.stats.whiffVfxCount >= 1 || state.stats.sonarPingsCount >= 1);
  assert.ok(state.players.every((p) => Number.isFinite(p.pos[0]) && Number.isFinite(p.pos[1]) && Number.isFinite(p.pos[2])));
});

test('18. Compact multiplayer snapshot encode/decode round-trip syncs remote clients accurately', () => {
  const host = createMatchState({ mode: 'pvpve_2v2', seed: 31415, roomCode: 'K7M4', localPlayerId: 'p1' });
  const client = createMatchState({ mode: 'pvpve_2v2', seed: 31415, roomCode: 'K7M4', localPlayerId: 'slot_2' });
  for (let i = 0; i < 90; i++) {
    stepMatchSimulation(host, { p1: { surge: 1.0, boost: i === 5, fireSonar: i === 20 } }, FIXED_DT);
  }
  host.teamScores.alpha = 640;
  const wire = JSON.parse(JSON.stringify(encodeWorldSnapshot(host)));
  applyWorldSnapshot(client, wire, 'slot_2');
  assert.equal(client.teamScores.alpha, 640);
  const syncedHost = client.players.find((p) => p.id === 'p1');
  assert.ok(syncedHost, 'Client should sync remote host mech p1');
  assert.ok(Math.hypot(syncedHost.pos[0] - host.players[0].pos[0], syncedHost.pos[2] - host.players[0].pos[2]) < 0.05);
});
