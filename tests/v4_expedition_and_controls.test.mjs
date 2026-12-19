// IRONREEF v4.0: Abyssal Expedition & Controls Overhaul — Deterministic Simulation Test Suite (32 tests)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXED_DT, MECH_FRAMES, WINGMAN_MODES } from '../src/sim/constants.mjs';
import { MAX_PITCH_RAD, buildBasisFromEuler, createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';
import { getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from '../src/sim/world_gen.mjs';
import { getSectorDynamicHazards, getSectorHeroLandmarks } from '../src/sim/v2_landmarks_hazards.mjs';
import { computeAIMechControl, createEnemyEntity } from '../src/sim/enemies.mjs';
import { stepV3BotSquadBehavior } from '../src/sim/v3_pack_ai.mjs';
import {
  EXPEDITION_CHAPTERS,
  canCompleteOperationVictory,
  createExpeditionCampaignState,
  getActiveGuidanceTarget,
  stepExpeditionCampaign,
} from '../src/sim/v4_expedition_campaign.mjs';
import {
  applyV4CampaignSnapshot,
  packV4CampaignSnapshot,
} from '../src/net/v3_divebell_sync.mjs';
import {
  applyWorldSnapshot,
  createMatchState,
  encodeWorldSnapshot,
  interactDiveBellGate,
  resolveMuzzleAimDir,
  resolveMuzzleWorldPos,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';

const SIM_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/sim');
const atBell = (b) => [b.pos[0], b.pos[1] + 4, b.pos[2]];

function completeDiveBellBank(state, bellIdx = 0) {
  const lp = state.players[0];
  const bell = state.v3Tier.diveBells[bellIdx];
  state.enemies.forEach((e) => { e.alive = false; });
  lp.pos = atBell(bell);
  lp.vel = [0, 0, 0];
  lp.carriedSalvage = Math.max(lp.carriedSalvage || 0, 300);
  const res = interactDiveBellGate(state, lp.id, 'bank');
  assert.equal(res.committed, true);
  bell.progressSec = bell.durationSec - FIXED_DT * 2;
  for (let i = 0; i < 6; i++) stepMatchSimulation(state, { [lp.id]: {} }, FIXED_DT);
}

test('X01. EXPEDITION_CHAPTERS defines all 4-stage chapters (OP 01-04) + Endless + 2v2 and WINGMAN_MODES exports cleanly', () => {
  for (const opId of ['op_1_sunlit_shelf', 'op_2_dreadnought_purge', 'op_3_charybdis_abyss', 'op_4_apex_boss_raid']) {
    const ch = EXPEDITION_CHAPTERS[opId];
    assert.ok(ch, `Missing chapter ${opId}`);
    assert.equal(ch.stages.length, 4, `${opId} must have 4 stages`);
    assert.equal(ch.stages[3].kind, 'dive_bell', `${opId} stage 4 must be voluntary Dive-Bell extraction`);
  }
  assert.ok(EXPEDITION_CHAPTERS.endless_abyss && EXPEDITION_CHAPTERS.pvpve_2v2);
  assert.deepEqual(Object.keys(WINGMAN_MODES), ['solo', 'escort_1', 'escort_2']);
  assert.equal(WINGMAN_MODES.solo.aiWingmen, 0);
  assert.equal(WINGMAN_MODES.escort_1.aiWingmen, 1);
  assert.equal(WINGMAN_MODES.escort_2.aiWingmen, 2);
});

test('X02. Static invariants: v4_expedition_campaign.mjs <= 320 lines and zero DOM/Three.js', () => {
  const src = fs.readFileSync(path.join(SIM_DIR, 'v4_expedition_campaign.mjs'), 'utf8');
  const lines = src.split(/\r?\n/).length;
  assert.ok(lines <= 320, `v4_expedition_campaign.mjs line count ${lines} > 320`);
  assert.equal(/\b(window|document|THREE|localStorage)\b/.test(src), false, 'Must have zero DOM / Three.js references');
});

test('X03. True Solo Default spawns 0 AI teammates and applies 0.75x solo enemy scaling on OP 01-02', () => {
  const soloOp1 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const escortOp1 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, wingmanMode: 'escort_2' });
  const soloOp3 = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 3911 });

  assert.equal(soloOp1.wingmanMode, 'solo');
  assert.equal(soloOp1.players.length, 1, 'Solo default must spawn ONLY 1 player (0 AI teammates)');
  assert.equal(soloOp1.players[0].isHuman, true);
  assert.equal(soloOp1.soloEnemyScale, 0.75);
  assert.equal(escortOp1.soloEnemyScale, 1.0);
  assert.equal(soloOp3.soloEnemyScale, 0.8);

  const soloManta = soloOp1.enemies.find((e) => e.id === 'enemy_1');
  const escortManta = escortOp1.enemies.find((e) => e.id === 'enemy_1');
  assert.ok(soloManta.maxHp < escortManta.maxHp, `Solo enemy HP (${soloManta.maxHp}) must scale down vs squad (${escortManta.maxHp})`);
  assert.ok(soloOp1.enemies.length < escortOp1.enemies.length, `Solo OP 01 pack count (${soloOp1.enemies.length}) must scale down vs squad (${escortOp1.enemies.length})`);
});

test('X04. Idle solo player for 120 seconds NEVER triggers victory or steals objectives', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4001 });
  assert.equal(state.players.length, 1);
  // Keep test fast and focused on objective non-completion
  state.enemies = [];
  for (let t = 0; t < 7200; t++) {
    stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  }
  assert.equal(state.matchStatus, 'active');
  assert.equal(state.stats.vaultsCrackedCount, 0);
  assert.equal(state.stats.sosScannedCount, 0);
  assert.equal(state.stats.relicsCollectedCount, 0);
  assert.equal(state.v4Campaign.extractionUnlocked, false);
});

test('X05. wingmanMode spawns exact squad sizes and overrides playerCount in SOLO room', () => {
  const s0 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, roomCode: 'SOLO', wingmanMode: 'solo', playerCount: 4 });
  const s1 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, roomCode: 'SOLO', wingmanMode: 'escort_1' });
  const s2 = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, roomCode: 'SOLO', wingmanMode: 'escort_2' });
  const coopRoom = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, roomCode: 'K7M4' });
  const pvp = createMatchState({ operationId: 'pvpve_2v2', seed: 5150, wingmanMode: 'solo' });

  assert.equal(s0.players.length, 1);
  assert.equal(s1.players.length, 2);
  assert.equal(s2.players.length, 3);
  assert.equal(coopRoom.players.length, 4);
  assert.equal(pvp.players.length, 4);
});

test('X06. Escort-Only AI wingmen pull back when > 45m and stay leashed around the human leader', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4006, wingmanMode: 'escort_2' });
  state.enemies = [];
  const [human, w1, w2] = state.players;
  w1.pos = [human.pos[0] + 90, human.pos[1], human.pos[2] - 75];
  w2.pos = [human.pos[0] - 85, human.pos[1], human.pos[2] + 60];

  const sq = stepV3BotSquadBehavior(w1, state, FIXED_DT);
  assert.equal(sq.role, 'escort_leash');

  for (let t = 0; t < 480; t++) {
    stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  }
  const d1 = Math.hypot(w1.pos[0] - human.pos[0], w1.pos[2] - human.pos[2]);
  const d2 = Math.hypot(w2.pos[0] - human.pos[0], w2.pos[2] - human.pos[2]);
  assert.ok(d1 <= 45, `Wingman 1 should return inside 45m leash, got ${d1.toFixed(1)}m`);
  assert.ok(d2 <= 45, `Wingman 2 should return inside 45m leash, got ${d2.toFixed(1)}m`);
  assert.equal(state.matchStatus, 'active');
  assert.equal(state.stats.vaultsCrackedCount, 0);
  assert.equal(state.stats.relicsCollectedCount, 0);
});

test('X07. HARD GUARD: Escort AI wingmen NEVER crack vaults, steal relics, scan SOS/story beacons, or initiate extractions', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4007, wingmanMode: 'escort_1' });
  state.enemies = [];
  const [human, wing] = state.players;
  human.pos = [300, -20, 300]; // Human far away so only wingman touches objectives
  const vault = state.salvageVaults[0];
  const relic = state.depthRelics[0];
  const sos = state.sosBeacons[0];
  const story = state.v4Campaign.storyBeacons[0];
  const ext = state.extractions[0];
  const bell = state.v3Tier.diveBells[0];
  wing.carriedSalvage = 500;

  // Test Vault
  wing.pos = [...vault.pos];
  for (let i = 0; i < 60; i++) stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true } }, FIXED_DT);
  assert.equal(vault.winchProgress, 0, 'Escort AI must NEVER crack vaults');
  assert.equal(vault.claimed, false);

  // Test Depth Relic
  wing.pos = [...relic.pos];
  stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true } }, FIXED_DT);
  assert.equal(relic.collected, false, 'Escort AI must NEVER collect depth relics');

  // Test SOS Beacon & Story Beacon
  wing.pos = [...sos.pos];
  for (let i = 0; i < 60; i++) stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true, fireSonar: true } }, FIXED_DT);
  assert.equal(sos.scanProgress, 0, 'Escort AI must NEVER scan SOS beacons');
  wing.pos = [...story.pos];
  for (let i = 0; i < 60; i++) stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true } }, FIXED_DT);
  assert.equal(story.scanProgress, 0, 'Escort AI must NEVER scan campaign story beacons');

  // Test Idle Lift-Bag Extraction & Idle Dive-Bell
  wing.pos = [...ext.pos];
  stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true } }, FIXED_DT);
  assert.equal(ext.status, 'idle', 'Escort AI must NEVER start Lift-Bag extraction');

  wing.pos = atBell(bell);
  stepMatchSimulation(state, { p1: {}, [wing.id]: { interactBeacon: true, diveBellAction: 'bank' } }, FIXED_DT);
  assert.equal(bell.status, 'idle', 'Escort AI must NEVER initiate uncommanded Dive-Bell extraction');
});

test('X08. Escort AI wingmen still assist nearby combat, follow Quick-Pings, and revive downed human player', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4008, wingmanMode: 'escort_1' });
  const [human, wing] = state.players;
  wing.pos = [human.pos[0] + 15, human.pos[1], human.pos[2]];

  // 1. Assists combat near human
  const foe = createEnemyEntity('near_foe', 'manta_drone', [human.pos[0], human.pos[1], human.pos[2] - 28], () => 0.5);
  state.enemies = [foe];
  const combatCtrl = computeAIMechControl(wing, state, FIXED_DT);
  assert.ok(combatCtrl.surge !== 0 || combatCtrl.firePrimary || Math.abs(combatCtrl.yawDelta) > 0);

  // 2. Revives downed human player
  state.enemies = [];
  human.alive = false;
  human.hp = 0;
  human.respawnTimer = 9.0;
  wing.pos = [human.pos[0] + 10, human.pos[1], human.pos[2]];
  const rescueCtrl = computeAIMechControl(wing, state, FIXED_DT);
  assert.equal(rescueCtrl.interactBeacon, true, 'Escort AI must revive downed human player');
});

test('X09. OP 01 Reef Reclamation full 4-stage campaign progression emits stage/story/unlock events and requires Dive-Bell extraction', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const lp = state.players[0];
  const allEvents = [];
  const tick = (ctrl = {}) => {
    stepMatchSimulation(state, { [lp.id]: ctrl }, FIXED_DT);
    allEvents.push(...state.recentEvents);
  };

  // Stage 0: Intro beat + Sonar Ping [Q] + Scan Pelagic Survey Beacon
  tick({ fireSonar: true });
  assert.ok(allEvents.some((e) => e.kind === 'campaign_story_beat' && e.beatId === 'beat_ch1_intro'));
  assert.equal(state.v4Campaign.stageIndex, 0);

  const beacon = state.v4Campaign.storyBeacons[0];
  lp.pos = [...beacon.pos];
  for (let i = 0; i < 120 && !beacon.scanned; i++) tick({ interactBeacon: true });
  assert.equal(beacon.scanned, true);
  assert.equal(state.v4Campaign.stageIndex, 1, 'Should advance to Stage 1 (360 Reef Decrypt)');
  assert.ok(allEvents.some((e) => e.kind === 'campaign_stage_advance' && e.stageIndex === 1));

  // Stage 1: Decrypt 2 Vaults or SOS Logs
  state.stats.vaultsCrackedCount = 1;
  state.stats.sosScannedCount = 1;
  tick();
  assert.equal(state.v4Campaign.stageIndex, 2, 'Should advance to Stage 2 (Kelp Cathedral Contact)');
  assert.ok(state.v4Campaign.op1InterceptorId, 'Stage 2 must spawn Cartel Elite Interceptor');

  // Stage 2: Investigate Kelp Cathedral Arch & Defeat Cartel Elite Interceptor
  const interceptor = state.enemies.find((e) => e.id === state.v4Campaign.op1InterceptorId);
  assert.ok(interceptor && interceptor.isElite);
  interceptor.alive = false;
  interceptor.hp = 0;
  tick();
  assert.equal(state.v4Campaign.stageIndex, 3, 'Should advance to Stage 3 (Voluntary Extraction)');
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.ok(allEvents.some((e) => e.kind === 'extraction_unlocked'));
  assert.equal(state.matchStatus, 'active', 'OP 01 must NOT auto-end when extraction unlocks');

  // Stage 3: Voluntary Dive-Bell Extraction completes Operation -> Victory!
  completeDiveBellBank(state, 0);
  assert.equal(state.matchStatus, 'victory');
  assert.equal(state.winnerTeam, 'alpha');
});

test('X10. OP 01 Pelagic Survey Beacon spawns deterministically 240-300m from spawn', () => {
  const sA = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const sB = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const bA = sA.v4Campaign.storyBeacons[0];
  const bB = sB.v4Campaign.storyBeacons[0];
  assert.deepEqual(bA.pos, bB.pos);
  const d = Math.hypot(bA.pos[0] - sA.players[0].pos[0], bA.pos[2] - sA.players[0].pos[2]);
  assert.ok(d >= 240 && d <= 300, `Survey beacon horizontal distance ${d.toFixed(1)}m should be in 240-300m`);
});

test('X11. OP 02 Graveyard Purge full 4-stage progression (2 SOS -> 3 Mines/Vaults -> Kraken-Core -> Dive-Bell)', () => {
  const state = createMatchState({ operationId: 'op_2_dreadnought_purge', seed: 2409 });
  assert.equal(state.v4Campaign.chapterCode, 'CH 02');
  state.stats.sosScannedCount = 2;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 1);

  state.stats.minesDetonatedCount = 2;
  state.stats.vaultsCrackedCount = 1;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 2);

  state.stats.krakenSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 3);
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.equal(state.matchStatus, 'active');

  completeDiveBellBank(state, 1);
  assert.equal(state.matchStatus, 'victory');
});

test('X12. OP 03 Project Charybdis full 4-stage progression (Hydrothermal Signal -> Deep Vault -> Charybdis -> Dive-Bell)', () => {
  const state = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 3911 });
  assert.equal(state.v4Campaign.chapterCode, 'CH 03');
  assert.equal(state.v4Campaign.storyBeacons.length, 1);

  state.stats.maxDepthReachedM = 285;
  state.v4Campaign.storyBeacons[0].scanned = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 1);

  state.stats.vaultsCrackedCount = 1;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 2);

  state.stats.leviathanSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 3);
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.equal(state.matchStatus, 'active');

  completeDiveBellBank(state, 2);
  assert.equal(state.matchStatus, 'victory');
});

test('X13. OP 04 Hadal Core Showdown full 4-stage progression (Kraken -> Charybdis -> Hadal Relic -> Apex Extraction)', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409 });
  assert.equal(state.v4Campaign.chapterCode, 'CH 04');
  state.stats.krakenSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 1);

  state.stats.leviathanSlain = true;
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.stageIndex, 2);

  const hadal = state.depthRelics.find((r) => r.tierId === 'hadal_artifact');
  assert.ok(hadal);
  state.players[0].pos = [...hadal.pos];
  stepMatchSimulation(state, {}, FIXED_DT);
  assert.equal(state.v4Campaign.hadalRelicSecured, true);
  assert.equal(state.v4Campaign.stageIndex, 3);
  assert.equal(state.v4Campaign.extractionUnlocked, true);
  assert.equal(state.matchStatus, 'active');

  completeDiveBellBank(state, 2);
  assert.equal(state.matchStatus, 'victory');
});

test('X14. Campaign ops NEVER auto-win on salvage quota alone', () => {
  for (const opId of ['op_1_sunlit_shelf', 'op_2_dreadnought_purge', 'op_3_charybdis_abyss', 'op_4_apex_boss_raid']) {
    const state = createMatchState({ operationId: opId, seed: 7001 });
    state.teamScores.alpha = 99999;
    stepMatchSimulation(state, {}, FIXED_DT);
    assert.equal(canCompleteOperationVictory(state), false, `${opId} must not auto-win on salvage quota`);
    assert.equal(state.matchStatus, 'active');
  }
});

test('X15. Endless Abyss never completes victory while 2v2 Syndicate Clash completes on team salvage quota', () => {
  const endless = createMatchState({ operationId: 'endless_abyss', seed: 7771 });
  endless.teamScores.alpha = 999999;
  completeDiveBellBank(endless, 0);
  assert.equal(canCompleteOperationVictory(endless), false);
  assert.equal(endless.matchStatus, 'active');

  const pvp = createMatchState({ operationId: 'pvpve_2v2', seed: 5150 });
  pvp.teamScores.bravo = pvp.targetSalvage + 100;
  stepMatchSimulation(pvp, {}, FIXED_DT);
  assert.equal(pvp.matchStatus, 'victory');
  assert.equal(pvp.winnerTeam, 'bravo');
});

test('X16. getActiveGuidanceTarget returns complete schema with accurate signed verticalDeltaM (above vs below)', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const lp = state.players[0];
  const beacon = state.v4Campaign.storyBeacons[0];

  // Player deeper than beacon -> verticalDeltaM > 0 (target ABOVE player)
  lp.pos = [beacon.pos[0], beacon.pos[1] - 42, beacon.pos[2]];
  const above = getActiveGuidanceTarget(state, lp);
  assert.equal(above.chapterCode, 'CH 01');
  assert.equal(above.chapterTitle, 'REEF RECLAMATION');
  assert.equal(above.stageIndex, 0);
  assert.equal(above.totalStages, 4);
  assert.ok(above.stageTitle && above.shortLabel && above.storyHint);
  assert.equal(above.kind, 'story_beacon');
  assert.equal(above.extractionReady, false);
  assert.ok(above.verticalDeltaM > 35, `Expected positive verticalDeltaM when target above, got ${above.verticalDeltaM}`);

  // Player shallower than beacon -> verticalDeltaM < 0 (target BELOW player)
  lp.pos = [beacon.pos[0], beacon.pos[1] + 35, beacon.pos[2]];
  const below = getActiveGuidanceTarget(state, lp);
  assert.ok(below.verticalDeltaM < -30, `Expected negative verticalDeltaM when target below, got ${below.verticalDeltaM}`);
});

test('X17. 360° Open-Ocean Sandbox spreads Hero Landmarks, wrecks/arches, vaults, relics & SOS beacons across all compass quadrants (sectors -4..+4)', () => {
  const quadrants = { NE: 0, NW: 0, SE: 0, SW: 0 };
  let outerSosCount = 0;
  let site360Count = 0;
  let maxRadiusM = 0;

  for (let sz = -4; sz <= 4; sz++) {
    for (let sx = -4; sx <= 4; sx++) {
      if (sx === 0 && sz === 0) continue;
      const lms = getSectorHeroLandmarks(sx, sz, 1337, sampleSeabedHeight);
      const dyn = getSectorDynamicHazards(sx, sz, 1337, sampleOceanWorld);
      const feats = getSectorFeatures(sx, sz, 1337);
      for (const lm of lms) {
        const r = Math.hypot(lm.pos[0], lm.pos[2]);
        if (r > maxRadiusM) maxRadiusM = r;
        const q = `${lm.pos[2] < 0 ? 'N' : 'S'}${lm.pos[0] >= 0 ? 'E' : 'W'}`;
        quadrants[q]++;
      }
      outerSosCount += dyn.sosBeacons.filter((s) => s.id.startsWith('sos_360_')).length;
      site360Count += feats.filter((f) => f.id.endsWith('_360_site')).length;
      assert.ok(dyn.depthRelics.length >= 2, `Sector (${sx},${sz}) should spawn depth relics`);
      assert.ok(feats.some((f) => f.type === 'salvage_vault'), `Sector (${sx},${sz}) should spawn a salvage vault`);
    }
  }
  for (const [q, cnt] of Object.entries(quadrants)) {
    assert.ok(cnt >= 6, `Quadrant ${q} must host rich 360° Hero Landmarks, got ${cnt}`);
  }
  assert.ok(maxRadiusM >= 1000, `Expected 2+ km diameter (>=1000m radius) landmark spread, got ${maxRadiusM.toFixed(0)}m`);
  assert.ok(outerSosCount >= 16, `Expected outer-ring 360° SOS beacons across sectors -4..+4, got ${outerSosCount}`);
  assert.equal(site360Count, 80, 'All 80 surrounding sectors in -4..+4 should host a 360° exploration site');
});

test('X18. 3D Mouse-Pitch Swimming removes pitchRighting completely while preserving roll stabilization', () => {
  const calm = { seabedY: -220, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const diveBody = createMechPhysicsState('breaker', [0, -80, 0], 0);
  const climbBody = createMechPhysicsState('specter', [0, -80, 0], 0);
  diveBody.pitch = -0.85;
  diveBody.roll = 0.4;
  climbBody.pitch = 0.95;
  climbBody.roll = -0.4;

  for (let i = 0; i < 240; i++) {
    stepUnderwaterBody(diveBody, {}, calm, FIXED_DT);
    stepUnderwaterBody(climbBody, {}, calm, FIXED_DT);
  }
  assert.ok(Math.abs(diveBody.pitch - -0.85) < 1e-4, `Downward pitch must hold without auto-leveling, got ${diveBody.pitch}`);
  assert.ok(Math.abs(climbBody.pitch - 0.95) < 1e-4, `Upward pitch must hold without auto-leveling, got ${climbBody.pitch}`);
  assert.ok(Math.abs(diveBody.roll) < 0.05 && Math.abs(climbBody.roll) < 0.05, 'Roll should still self-stabilize');
});

test('X19. Expanded vertical pitch clamp supports full ±78° ([-1.36, 1.36] rad)', () => {
  assert.equal(MAX_PITCH_RAD, 1.36);
  const calm = { seabedY: -300, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const body = createMechPhysicsState('breaker', [0, -100, 0], 0);
  for (let i = 0; i < 120; i++) stepUnderwaterBody(body, { pitchDelta: -1.5 }, calm, FIXED_DT);
  assert.ok(body.pitch <= -1.359 && body.pitch >= -1.361, `Expected clamp at -1.36, got ${body.pitch}`);
  for (let i = 0; i < 240; i++) stepUnderwaterBody(body, { pitchDelta: 1.5 }, calm, FIXED_DT);
  assert.ok(body.pitch >= 1.359 && body.pitch <= 1.361, `Expected clamp at +1.36, got ${body.pitch}`);
});

test('X20. Crisp direct mouse deltas (yawDirectDelta / pitchDirectDelta) apply immediately & drive roll-banking', () => {
  const calm = { seabedY: -220, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const body = createMechPhysicsState('breaker', [0, -60, 0], 0);
  stepUnderwaterBody(body, { yawDirectDelta: 0.25, pitchDirectDelta: -0.30 }, calm, FIXED_DT);
  assert.ok(Math.abs(body.yaw - 0.25) < 1e-6, `Direct yaw delta must apply instantaneously, got ${body.yaw}`);
  assert.ok(Math.abs(body.pitch - -0.30) < 1e-6, `Direct pitch delta must apply instantaneously, got ${body.pitch}`);

  // Surging forward while steering with direct yaw deltas banks smoothly
  for (let i = 0; i < 45; i++) {
    stepUnderwaterBody(body, { surge: 1.0, yawDirectDelta: 0.03 }, calm, FIXED_DT);
  }
  assert.ok(body.roll < -0.05, `Mouse direct yaw turning at speed should bank into turn, got roll=${body.roll}`);
});

test('X21. Pitching down -45° + W smoothly dives; pitching up +45° + W smoothly ascends', () => {
  const calm = { seabedY: -350, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const diver = createMechPhysicsState('breaker', [0, -120, 0], 0);
  const climber = createMechPhysicsState('breaker', [0, -120, 0], 0);
  diver.pitch = -Math.PI / 4;
  climber.pitch = Math.PI / 4;

  for (let i = 0; i < 90; i++) {
    stepUnderwaterBody(diver, { surge: 1.0 }, calm, FIXED_DT);
    stepUnderwaterBody(climber, { surge: 1.0 }, calm, FIXED_DT);
  }
  assert.ok(diver.pos[1] < -135, `Looking down -45° + W must dive smoothly, y=${diver.pos[1]}`);
  assert.ok(climber.pos[1] > -105, `Looking up +45° + W must ascend smoothly, y=${climber.pos[1]}`);
});

test('X22. World-vertical hover heave (Space/Ctrl) stays purely vertical even at steep -70° dive pitch', () => {
  const calm = { seabedY: -350, normal: [0, 1, 0], currentVec: [0, 0, 0] };
  const upBody = createMechPhysicsState('breaker', [0, -140, 0], 0);
  const dnBody = createMechPhysicsState('breaker', [0, -140, 0], 0);
  upBody.pitch = -1.22;
  dnBody.pitch = -1.22;

  for (let i = 0; i < 60; i++) {
    stepUnderwaterBody(upBody, { heave: 1.0 }, calm, FIXED_DT);
    stepUnderwaterBody(dnBody, { heave: -1.0 }, calm, FIXED_DT);
  }
  assert.ok(upBody.pos[1] > -134, `Space hover must ascend cleanly in world +Y at -70° pitch, y=${upBody.pos[1]}`);
  assert.ok(dnBody.pos[1] < -146, `Ctrl hover must descend cleanly in world -Y at -70° pitch, y=${dnBody.pos[1]}`);
  assert.ok(Math.abs(upBody.pos[2]) < 1.5, `World-vertical hover must stay vertical (not surge horizontally), z=${upBody.pos[2]}`);
});

test('X23. 3D Mouse-Pitch swimming & direct deltas stay bit-invariant across 30/60/120 Hz fixed-timestep accumulation', () => {
  const runHz = (hz) => {
    const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4023 });
    let acc = 0;
    for (let f = 0; f < hz * 2; f++) {
      acc += 1 / hz;
      while (acc >= FIXED_DT - 1e-9) {
        const pitchStep = s.tick < 20 ? -0.04 : 0;
        const yawStep = s.tick >= 20 && s.tick < 50 ? 0.025 : 0;
        stepMatchSimulation(s, { p1: { surge: 0.9, pitchDirectDelta: pitchStep, yawDirectDelta: yawStep } }, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    return { pos: s.players[0].pos, yaw: s.players[0].yaw, pitch: s.players[0].pitch };
  };
  const r30 = runHz(30), r60 = runHz(60), r120 = runHz(120);
  assert.deepEqual(r30, r60);
  assert.deepEqual(r60, r120);
  assert.ok(r60.pitch < -0.75);
});

test('X24. All 3 MECH_FRAMES export calibrated gun-height muzzleOffsets (primary, primaryAlt, harpoon)', () => {
  for (const id of ['breaker', 'goliath', 'specter']) {
    const mo = MECH_FRAMES[id].muzzleOffsets;
    assert.ok(mo && mo.primary && mo.primaryAlt && mo.harpoon, `Missing muzzleOffsets on ${id}`);
    for (const slot of ['primary', 'primaryAlt', 'harpoon']) {
      assert.equal(mo[slot].length, 3);
      assert.ok(mo[slot][1] > 1.5, `${id}.${slot} y (${mo[slot][1]}) must be above 1.5m weapon height`);
      assert.ok(mo[slot][2] < -1.0, `${id}.${slot} z (${mo[slot][2]}) must extend forward along -Z`);
    }
  }
});

test('X25. Projectiles & harpoons spawn from exact gun-barrel muzzle height (never feet/torso) and emit muzzlePos + aimDir', () => {
  for (const frameId of ['breaker', 'goliath', 'specter']) {
    const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4025, localFrameId: frameId });
    state.enemies = [];
    const lp = state.players[0];
    lp.yaw = 0;
    lp.pitch = 0;
    lp.roll = 0;

    stepMatchSimulation(state, { [lp.id]: { firePrimary: true, fireHarpoon: true } }, FIXED_DT);
    const primEvt = state.recentEvents.find((e) => e.kind === 'projectile_fire' && e.type !== 'harpoon');
    const harpEvt = state.recentEvents.find((e) => e.kind === 'projectile_fire' && e.type === 'harpoon');
    assert.ok(primEvt && Array.isArray(primEvt.muzzlePos) && Array.isArray(primEvt.aimDir), `${frameId} must emit muzzlePos & aimDir`);
    assert.ok(harpEvt && Array.isArray(harpEvt.muzzlePos) && Array.isArray(harpEvt.aimDir));
    assert.ok(primEvt.muzzlePos[1] > lp.pos[1] + 1.5, `${frameId} primary muzzle must spawn at gun height, got dy=${primEvt.muzzlePos[1] - lp.pos[1]}`);
    assert.ok(harpEvt.muzzlePos[1] > lp.pos[1] + 1.5, `${frameId} harpoon muzzle must spawn at gun height`);
    const primProj = state.projectiles.find((pr) => pr.type !== 'harpoon');
    assert.ok(primProj.prevPos[1] > lp.pos[1] + 1.5, `${frameId} projectile prevPos must start at barrel tip, not feet`);
  }
});

test('X26. control.muzzleWorldHint overrides deterministic barrel offset cleanly and rejects stale hints > 10m', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4026, localFrameId: 'breaker' });
  state.enemies = [];
  const lp = state.players[0];
  const liveSocket = [lp.pos[0] + 1.42, lp.pos[1] + 2.88, lp.pos[2] - 2.12];
  stepMatchSimulation(state, { [lp.id]: { firePrimary: true, muzzleWorldHint: { primary: liveSocket, secondary: liveSocket } } }, FIXED_DT);
  const evt = state.recentEvents.find((e) => e.kind === 'projectile_fire');
  assert.ok(Math.hypot(evt.muzzlePos[0] - liveSocket[0], evt.muzzlePos[1] - liveSocket[1], evt.muzzlePos[2] - liveSocket[2]) < 0.01);

  // Stale hint > 10m away must fall back to deterministic muzzleOffsets
  const basis = buildBasisFromEuler(lp.yaw, lp.pitch, lp.roll);
  const resolved = resolveMuzzleWorldPos(lp, basis, 'primary', [lp.pos[0] + 50, lp.pos[1], lp.pos[2]]);
  assert.ok(Math.hypot(resolved[0] - lp.pos[0], resolved[1] - lp.pos[1], resolved[2] - lp.pos[2]) < 6.0);
});

test('X27. Crosshair convergence (control.aimWorldPoint) aims barrel-offset shots dead-on onto target point', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4027, localFrameId: 'goliath' });
  state.enemies = [];
  const lp = state.players[0];
  lp.yaw = 0;
  lp.pitch = 0;
  lp.roll = 0;
  const targetPt = [lp.pos[0] - 4.0, lp.pos[1] + 6.5, lp.pos[2] - 60.0];
  stepMatchSimulation(state, { [lp.id]: { firePrimary: true, aimWorldPoint: targetPt } }, FIXED_DT);
  const evt = state.recentEvents.find((e) => e.kind === 'projectile_fire');
  const m = evt.muzzlePos;
  const d = evt.aimDir;
  const distToTarget = Math.hypot(targetPt[0] - m[0], targetPt[1] - m[1], targetPt[2] - m[2]);
  const projected = [m[0] + d[0] * distToTarget, m[1] + d[1] * distToTarget, m[2] + d[2] * distToTarget];
  const missErr = Math.hypot(projected[0] - targetPt[0], projected[1] - targetPt[1], projected[2] - targetPt[2]);
  assert.ok(missErr < 0.05, `Barrel-offset shot must converge onto crosshair aimWorldPoint, err=${missErr}`);

  // Aim point too close (<= 4m) or behind mech falls back to forward
  const basis = buildBasisFromEuler(0, 0, 0);
  const fallbackDir = resolveMuzzleAimDir(m, lp, basis, 80, null, [m[0], m[1], m[2] - 2.0]);
  assert.deepEqual(fallbackDir, basis.forward);
});

test('X28. Firing animation hold (primaryFireAnimTimer = 0.42s, harpoonAnimTimer = 0.55s) prevents tick+1 overwrite', () => {
  const state = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4028 });
  state.enemies = [];
  const lp = state.players[0];

  stepMatchSimulation(state, { [lp.id]: { firePrimary: true } }, FIXED_DT);
  assert.equal(lp.animState, 'attack_primary');
  assert.ok(lp.primaryFireAnimTimer >= 0.40);

  // Hold through 22 ticks (~0.37s) even while moving -> animState stays attack_primary!
  for (let i = 0; i < 22; i++) {
    stepMatchSimulation(state, { [lp.id]: { surge: 0.6 } }, FIXED_DT);
    assert.equal(lp.animState, 'attack_primary', `Primary fire anim was overwritten early on tick ${i + 1}`);
  }
  // Finish timer -> smoothly transitions back to locomotion
  for (let i = 0; i < 10; i++) stepMatchSimulation(state, { [lp.id]: {} }, FIXED_DT);
  assert.notEqual(lp.animState, 'attack_primary');

  // Harpoon holds for >= 0.50s
  stepMatchSimulation(state, { [lp.id]: { fireHarpoon: true } }, FIXED_DT);
  assert.equal(lp.animState, 'harpoon_cast');
  for (let i = 0; i < 28; i++) {
    stepMatchSimulation(state, { [lp.id]: {} }, FIXED_DT);
    assert.equal(lp.animState, 'harpoon_cast', `Harpoon cast anim overwritten early on tick ${i + 1}`);
  }
});

test('X29. Snapshot encode/decode round-trips wingmanMode, v4Campaign progression, and firing anim hold timers', () => {
  const host = createMatchState({ operationId: 'op_2_dreadnought_purge', seed: 4029, wingmanMode: 'escort_1' });
  const client = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4029, wingmanMode: 'solo' });
  host.v4Campaign.stageIndex = 2;
  host.v4Campaign.stageProgress = 0.65;
  host.v4Campaign.extractionUnlocked = true;
  host.v4Campaign.discoveredStoryIds = ['beat_ch2_intro', 'beat_ch2_sos', 'beat_ch2_clusters'];
  host.players[0].primaryFireAnimTimer = 0.36;
  host.players[0].harpoonAnimTimer = 0.44;

  const wire = JSON.parse(JSON.stringify(encodeWorldSnapshot(host)));
  applyWorldSnapshot(client, wire, 'slot_2');
  assert.equal(client.wingmanMode, 'escort_1');
  assert.equal(client.v4Campaign.opId, 'op_2_dreadnought_purge');
  assert.equal(client.v4Campaign.chapterId, 'ch2_graveyard_purge');
  assert.equal(client.v4Campaign.stageIndex, 2);
  assert.equal(client.v4Campaign.stageProgress, 0.65);
  assert.equal(client.v4Campaign.extractionUnlocked, true);
  assert.deepEqual(client.v4Campaign.discoveredStoryIds, ['beat_ch2_intro', 'beat_ch2_sos', 'beat_ch2_clusters']);
  assert.equal(client.players.find((p) => p.id === 'p1').primaryFireAnimTimer, 0.36);
  assert.equal(client.players.find((p) => p.id === 'p1').harpoonAnimTimer, 0.44);
});

test('X30. createExpeditionCampaignState & stepExpeditionCampaign work standalone on custom world states', () => {
  const camp = createExpeditionCampaignState('op_1_sunlit_shelf', 9999, { players: [{ pos: [14, -16, 0] }] });
  assert.equal(camp.chapterId, 'ch1_reef_reclamation');
  assert.equal(camp.storyBeacons.length, 1);
  const miniState = {
    v4Campaign: camp,
    players: [{ id: 'p1', isHuman: true, alive: true, pos: [...camp.storyBeacons[0].pos] }],
    enemies: [],
    heroLandmarks: [],
    discoveredLandmarks: [],
    v3Tier: { diveBells: [{ id: 'bell_shelf_1_2', pos: [20, -112, -135] }] },
    stats: { sonarPingsCount: 1, vaultsCrackedCount: 0, sosScannedCount: 0, diveBellsBankedCount: 0 },
    recentEvents: [],
  };
  for (let i = 0; i < 160; i++) stepExpeditionCampaign(miniState, FIXED_DT);
  assert.equal(camp.storyBeacons[0].scanned, true);
  assert.equal(camp.stageIndex, 1);
  assert.ok(miniState.recentEvents.some((e) => e.kind === 'campaign_stage_advance'));
});

test('X31. Clean restart determinism: consecutive fresh v4 matches with 3D pitch & firing produce bit-identical state', () => {
  const runOnce = () => {
    const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4031, wingmanMode: 'escort_1' });
    for (let t = 0; t < 180; t++) {
      stepMatchSimulation(
        s,
        {
          p1: {
            surge: 0.85,
            pitchDirectDelta: t < 15 ? -0.04 : 0,
            yawDirectDelta: t % 30 < 15 ? 0.02 : -0.02,
            firePrimary: t % 20 === 0,
            fireSonar: t === 10,
            aimWorldPoint: [s.players[0].pos[0], s.players[0].pos[1] - 12, s.players[0].pos[2] - 55],
          },
        },
        FIXED_DT
      );
    }
    return { snap: encodeWorldSnapshot(s), guidance: getActiveGuidanceTarget(s, s.players[0]) };
  };
  const a = runOnce();
  const b = runOnce();
  assert.deepEqual(a, b);
});

test('X32. Solo OP 01 agency invariant: button-masher gets 0% victory and 0 NaNs while expedition-completing pilot wins cleanly', () => {
  // 1. Stationary button-masher across 5 seeds: 0% win rate, 0 NaNs
  let masherWins = 0;
  for (let ep = 0; ep < 5; ep++) {
    const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4100 + ep });
    for (let t = 0; t < 600; t++) {
      stepMatchSimulation(s, { p1: { firePrimary: true } }, FIXED_DT);
    }
    if (s.matchStatus === 'victory') masherWins++;
    assert.ok(s.players[0].pos.every(Number.isFinite), 'Zero NaNs allowed in solo sim');
  }
  assert.equal(masherWins, 0, 'Stationary button-masher must achieve 0% victory rate');

  // 2. Expedition-completing solo pilot completes all 4 OP 01 stages + voluntary Dive-Bell extraction
  const winState = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4200 });
  const lp = winState.players[0];
  stepMatchSimulation(winState, { p1: { fireSonar: true } }, FIXED_DT);
  lp.pos = [...winState.v4Campaign.storyBeacons[0].pos];
  for (let i = 0; i < 120 && !winState.v4Campaign.storyBeacons[0].scanned; i++) {
    stepMatchSimulation(winState, { p1: { interactBeacon: true } }, FIXED_DT);
  }
  winState.stats.vaultsCrackedCount = 2;
  stepMatchSimulation(winState, { p1: {} }, FIXED_DT);
  const elite = winState.enemies.find((e) => e.id === winState.v4Campaign.op1InterceptorId);
  assert.ok(elite);
  elite.alive = false;
  stepMatchSimulation(winState, { p1: {} }, FIXED_DT);
  assert.equal(winState.v4Campaign.extractionUnlocked, true);
  completeDiveBellBank(winState, 0);
  assert.equal(winState.matchStatus, 'victory');
  assert.ok(lp.pos.every(Number.isFinite));
});

test('X33. Cross-lane contract: packV4CampaignSnapshot & applyV4CampaignSnapshot preserve v4Campaign losslessly across netcode sync', () => {
  const host = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4333, wingmanMode: 'escort_2' });
  host.v4Campaign.stageIndex = 2;
  host.v4Campaign.stageProgress = 0.5;
  host.v4Campaign.extractionUnlocked = false;
  host.v4Campaign.discoveredStoryIds = ['beat_ch1_intro', 'beat_ch1_survey_scanned', 'beat_ch1_decrypt'];
  host.v4Campaign.storyBeacons[0].scanned = true;
  host.v4Campaign.storyBeacons[0].scanProgress = 1.0;

  const packed = JSON.parse(JSON.stringify(packV4CampaignSnapshot(host.v4Campaign)));
  const client = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4333, wingmanMode: 'solo' });
  applyV4CampaignSnapshot(client, packed);

  assert.equal(client.v4Campaign.chapterId, 'ch1_reef_reclamation');
  assert.equal(client.v4Campaign.stageIndex, 2);
  assert.equal(client.v4Campaign.stageProgress, 0.5);
  assert.equal(client.v4Campaign.storyBeacons[0].scanned, true);
  assert.deepEqual(client.v4Campaign.discoveredStoryIds, ['beat_ch1_intro', 'beat_ch1_survey_scanned', 'beat_ch1_decrypt']);
});

test('X34. Blocker 3a: Kraken-Core stays strictly depth-gated (<= -95m) & range-gated (<= 140m) during OP 01 sunlit shelf exploration', () => {
  const s = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337 });
  const lp = s.players[0];
  const kraken = s.enemies.find((e) => e.archetype === 'kraken_core');
  assert.ok(kraken);
  // Step 30 simulated seconds on sunlit starter shelf -> Kraken must NEVER aggro or ascend above -95m
  for (let t = 0; t < 1800; t++) {
    stepMatchSimulation(s, { [lp.id]: {} }, FIXED_DT);
    assert.ok(kraken.pos[1] <= -95.0, `Kraken ascended above -95m during OP 01: y=${kraken.pos[1]}`);
  }
  assert.equal(kraken.animState, 'patrol', 'Kraken must remain patrolling deep Reactor Bay during OP 01');
  const distToPlayer = Math.hypot(kraken.pos[0] - lp.pos[0], kraken.pos[1] - lp.pos[1], kraken.pos[2] - lp.pos[2]);
  assert.ok(distToPlayer > 180, `Kraken must remain far from sunlit starter shelf, dist=${distToPlayer.toFixed(1)}m`);

  // Even when a shallow OP 01 diver swims directly overhead at -30m, Kraken stays below -95m and ignores them
  lp.pos = [kraken.pos[0], -30, kraken.pos[2]];
  for (let t = 0; t < 120; t++) stepMatchSimulation(s, { [lp.id]: {} }, FIXED_DT);
  assert.equal(kraken.animState, 'patrol');
  assert.ok(kraken.pos[1] <= -95.0);

  // When a diver descends deep into Reactor Bay (<= -95m & <= 140m) in OP 02 Stage 2, Kraken engages cleanly (while staying <= -95m)
  const s2 = createMatchState({ operationId: 'op_2_dreadnought_purge', seed: 2409 });
  s2.v4Campaign.stageIndex = 2;
  const k2 = s2.enemies.find((e) => e.archetype === 'kraken_core');
  s2.players[0].pos = [k2.pos[0] + 45, k2.pos[1], k2.pos[2]];
  k2.fireCooldown = 0;
  stepMatchSimulation(s2, { [s2.players[0].id]: {} }, FIXED_DT);
  assert.notEqual(k2.animState, 'patrol', 'Kraken must engage deep player within 140m in Reactor Bay');
  assert.ok(k2.pos[1] <= -95.0, 'Kraken pursuit ceiling must stay <= -95m');
});

test('X35. OP 03 spawns all 3 frames safely above crush depth and guarantees crush-safe Deep Relic Vault', () => {
  for (const [idx, frameId] of ['breaker', 'goliath', 'specter'].entries()) {
    const s = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 8000 + idx * 53, localFrameId: frameId });
    const lp = s.players[0];
    assert.ok(lp.pos[1] >= -330, `OP 03 ${frameId} must not spawn crushed on abyssal floor, y=${lp.pos[1]}`);
    stepMatchSimulation(s, { [lp.id]: {} }, FIXED_DT);
    assert.equal(lp.crushStress, 0, `OP 03 ${frameId} must start with 0 crushStress`);
    const v = s.salvageVaults.find((x) => x.id === 'op3_canyon_relic_vault');
    assert.ok(v && v.pos[1] >= -385, `OP 03 navigable deep vault must sit above -385m, y=${v?.pos?.[1]}`);
  }
});
