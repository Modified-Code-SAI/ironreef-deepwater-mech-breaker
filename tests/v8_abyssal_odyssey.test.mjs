import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  V8_CHARACTERS,
  V8_DIVE_BELLS,
  V8_STORY_MISSIONS,
  V8_WORLD_POIS,
  createOpenWorldCampaignState,
  discoverWorldPoi,
  fastTravelToDiveBell,
  getActiveV8Guidance,
  stepOpenWorldCampaign,
  unlockDiveBellFastTravel,
  setCustomMapWaypoint,
} from '../src/sim/v8_open_world_campaign.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import {
  V8_ORDNANCE_WEAPONS,
  V8_PRIMARY_WEAPONS,
  addWeaponHeat,
  applyWeaponRecoilImpulse,
  resolvePlayerWeapons,
  stepProjectileUnderwaterPhysics,
  stepWeaponHeatAndVent,
} from '../src/sim/v8_weapon_ballistics.mjs';
import { createDefaultV8SaveState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';
import { BUFFERED_ACTIONS, createActionInputBuffer } from '../src/sim/input_buffer.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';

test('V8-01. Open-world campaign defines 6 missions, 3 characters, 4 Dive-Bells & 12+ POIs', () => {
  assert.equal(V8_STORY_MISSIONS.length, 6);
  assert.equal(Object.keys(V8_CHARACTERS).length, 3);
  assert.equal(Object.keys(V8_DIVE_BELLS).length, 4);
  assert.ok(V8_WORLD_POIS.length >= 12);
});

test('V8-02. Campaign progression advances M1 -> M6 strictly via human discovery & unlocks Dive-Bells', () => {
  const st = createMatchState({ seed: 1337, openWorldCampaign: true, wingmanMode: 'escort_1' });
  const human = st.players.find((p) => p.isHuman);
  const ai = st.players.find((p) => !p.isHuman);
  assert.ok(human && ai);

  // AI wingman swimming onto Outpost Solis MUST NOT discover it or advance story
  ai.pos = [-26, -34, -84];
  stepOpenWorldCampaign(st);
  assert.equal(st.v8Campaign.discoveredPoiIds.includes('poi_outpost_solis'), false);

  // Human pings sonar then discovers Outpost Solis -> completes M1 & unlocks Dive-Bell Alpha
  st.stats.sonarPingsCount = 1;
  stepOpenWorldCampaign(st);
  assert.equal(st.v8Campaign.activeStepIndex, 1);
  discoverWorldPoi(st, 'poi_outpost_solis', human);
  stepOpenWorldCampaign(st);
  assert.equal(st.v8Campaign.completedMissionIds.includes('m1_first_light'), true);
  assert.equal(st.v8Campaign.unlockedDiveBellIds.includes('bell_alpha'), true);
  assert.equal(st.v8Campaign.activeMissionIndex, 1);

  // Dive-Bell fast-travel works once unlocked and fails when locked
  assert.equal(fastTravelToDiveBell(st, human, 'bell_apex'), false);
  assert.equal(fastTravelToDiveBell(st, human, 'bell_alpha'), true);
  assert.equal(st.v8Campaign.lastDockedBellId, 'bell_alpha');
  assert.equal(unlockDiveBellFastTravel(st, 'bell_bravo'), true);

  // Custom map waypoint overrides guidance cleanly
  setCustomMapWaypoint(st, [100, -40, -120]);
  const g = getActiveV8Guidance(st, human);
  assert.equal(g.isCustomWaypoint, true);
  assert.deepEqual(g.worldPos, [100, -40, -120]);
});

test('V8-03. Dual-State Hydro-Mech transitions SEAFLOOR_WALK <-> HYDRO_GLIDE + Space Hydro-Launch + footsteps', () => {
  const flatWorld = { seabedY: -26, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const mech = createMechPhysicsState('breaker', [0, -24.0, 0], 0);
  let footsteps = 0;
  for (let i = 0; i < 60; i++) {
    const out = stepUnderwaterBody(mech, { surge: 1 }, flatWorld, 1 / 60, { timeSec: i / 60 });
    assert.equal(out.locomotionMode, 'seafloor_walk');
    if (out.footstepEvent) footsteps++;
  }
  assert.ok(footsteps >= 1, 'Walking on seabed must emit deterministic footstep_seabed events');

  const launchOut = stepUnderwaterBody(mech, { heave: 1, hydroLaunch: true }, flatWorld, 1 / 60, { timeSec: 1.0 });
  assert.equal(launchOut.locomotionMode, 'hydro_glide');
  assert.ok(launchOut.hydroLaunchEvent, 'Space near seabed must emit hydro_launch event');
  assert.ok(mech.vel[1] > 10.0, 'Hydro-Launch must apply strong upward impulse');

  // Surface wave bobbing triggers within 0..-4m band
  const surfMech = createMechPhysicsState('breaker', [0, -2.6, 0], 0);
  const surfOut = stepUnderwaterBody(surfMech, {}, { seabedY: -40, normal: [0, 1, 0] }, 1 / 60, { timeSec: 0.5 });
  assert.equal(surfOut.surfaceBobbing, true);
});

test('V8-04. Underwater weapon drag, 2-stage torpedo drop->ignition->homing, recoil mitigation & [R] Steam-Vent', () => {
  assert.equal(Object.keys(V8_PRIMARY_WEAPONS).length, 3);
  assert.equal(Object.keys(V8_ORDNANCE_WEAPONS).length, 3);

  // Recoil pushback is mitigated by walking and even stronger when Mag-Locked
  const swim = { vel: [0, 0, 0], magLocked: false, locomotionMode: 'hydro_glide' };
  const walk = { vel: [0, 0, 0], magLocked: false, locomotionMode: 'seafloor_walk' };
  const lock = { vel: [0, 0, 0], magLocked: true, locomotionMode: 'seafloor_walk' };
  applyWeaponRecoilImpulse(swim, [0, 0, -1], 1.0);
  applyWeaponRecoilImpulse(walk, [0, 0, -1], 1.0);
  applyWeaponRecoilImpulse(lock, [0, 0, -1], 1.0);
  assert.ok(swim.vel[2] > walk.vel[2] && walk.vel[2] > lock.vel[2]);

  // Heat & [R] Steam-Vent Flush dumps 65 heat and clears overheat lockout
  const shooter = { vel: [0, 0, 0], weaponHeat: 0, overheatedTimer: 0, steamVentTimer: 0 };
  addWeaponHeat(shooter, 105);
  assert.equal(shooter.weaponHeat, 100);
  assert.ok(shooter.overheatedTimer > 0);
  const ventRes = stepWeaponHeatAndVent(shooter, { steamVent: true }, 1 / 60);
  assert.equal(ventRes.steamVentTriggered, true);
  assert.equal(ventRes.overheated, false);
  assert.ok(shooter.weaponHeat < 40);

  // 2-stage torpedo cold-ejects then ignites at 0.24s and accelerates to 58 m/s
  const torp = { type: 'torpedo', pos: [0, -20, 0], vel: [0, 0, -20], age: 0.1, coldLaunchSec: 0.24, speed: 58, turnRate: 2.8, dragK: 0.0012, targetId: 't1' };
  const targets = [{ id: 't1', alive: true, pos: [20, -20, -40] }];
  const s1 = stepProjectileUnderwaterPhysics(torp, 1 / 60, targets);
  assert.equal(s1.stage, 'cold_eject');
  assert.equal(s1.ignitedNow, false);
  torp.age = 0.25;
  const s2 = stepProjectileUnderwaterPhysics(torp, 1 / 60, targets);
  assert.equal(s2.stage, 'ignited');
  assert.equal(s2.ignitedNow, true);
  assert.ok(Math.hypot(...torp.vel) > 55);
});

test('V8-05. Save schema normalization, swappable loadouts & extended 120ms input buffer', () => {
  assert.ok(BUFFERED_ACTIONS.includes('steamVent'));
  assert.ok(BUFFERED_ACTIONS.includes('hydroLaunch'));
  const buf = createActionInputBuffer();
  assert.equal(buf.windowSec, 0.12);

  const def = createDefaultV8SaveState();
  const norm = normalizeV8SaveState({
    activeMissionIndex: 2,
    equippedWeaponsByFrame: { breaker: { primary: 'thermal_plasma_lance', ordnance: 'emp_shock_mine' } },
  });
  assert.equal(def.unlockedWeaponIds.length, 2);
  assert.equal(norm.activeMissionIndex, 2);
  assert.equal(norm.equippedWeaponsByFrame.breaker.primary, 'thermal_plasma_lance');
  assert.equal(resolvePlayerWeapons({ frameId: 'breaker', equippedPrimaryId: 'rail_flechette' }).primary.id, 'rail_flechette');
});

test('V8-06. 1.0s multi-Hz determinism (30 vs 60 vs 120 Hz via FixedTimestep accumulator) with zero NaNs', () => {
  const runAtDisplayHz = (displayHz) => {
    const st = createMatchState({ seed: 4242, openWorldCampaign: true });
    const fixedDt = 1 / 60;
    const frameDt = 1 / displayHz;
    let acc = 0;
    for (let i = 0; i < displayHz; i++) {
      acc += frameDt;
      while (acc + 1e-9 >= fixedDt) {
        acc -= fixedDt;
        stepMatchSimulation(st, { p1: { surge: 1, strafe: i < displayHz / 2 ? 0.3 : -0.3 } }, fixedDt);
      }
    }
    return st.players[0].pos;
  };
  const p30 = runAtDisplayHz(30);
  const p60 = runAtDisplayHz(60);
  const p120 = runAtDisplayHz(120);
  const d30_60 = Math.hypot(p30[0] - p60[0], p30[1] - p60[1], p30[2] - p60[2]);
  const d60_120 = Math.hypot(p60[0] - p120[0], p60[1] - p120[1], p60[2] - p120[2]);
  for (const c of [...p30, ...p60, ...p120]) assert.ok(Number.isFinite(c));
  assert.ok(d30_60 < 0.02 && d60_120 < 0.02, `Expected < 0.02m multi-Hz drift, got ${d30_60} / ${d60_120}`);
});

test('V8-07. All new src/**/v8_*.mjs modules stay strictly <= 350 LOC', () => {
  const walk = (dir, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (e.isFile() && e.name.startsWith('v8_') && e.name.endsWith('.mjs')) out.push(p);
    }
    return out;
  };
  const v8Files = walk(path.resolve('src'));
  assert.ok(v8Files.length >= 16, `Expected >= 16 v8_*.mjs files, found ${v8Files.length}`);
  for (const full of v8Files) {
    const loc = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
    assert.ok(loc <= 350, `${path.relative(process.cwd(), full)} exceeded 350 LOC (${loc})`);
  }
});
