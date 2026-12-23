// Ironreef v11.0 AAA Non-Visual Overhaul Verification Suite (V11-01 .. V11-07)
// Covers: Audio DSP unity bypass, Precision aiming & single reticle, Non-occluding shoulder camera,
// Multi-primitive scatter merge & perimeter grounding, Volcanic removal & 0..-1,850m abyssal world,
// Suit Pressure Hull Mk I-V upgrade progression, LOC / Zero-DOM / SHA-256 frozen asset locks.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  configureTinnitusFilter,
  evaluateBiquadMagnitudeDb,
  taperGain,
} from '../src/audio/v10_audio_director.mjs';
import { computeUnderwaterCutoffHz } from '../src/audio/underwater_audio.mjs';
import {
  computePrecisionAimSolution,
  findCrosshairLockTarget,
} from '../src/app/v11_aiming_and_reticle.mjs';
import { computeShoulderCameraPose, FRAME_CAMERA_GEOMETRY } from '../src/app/camera_controller.mjs';
import { buildBasisFromEuler } from '../src/sim/physics.mjs';
import { createMatchState, resolveMuzzleAimDir, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';
import {
  getSectorFeatures,
  sampleOceanWorld,
  sampleSeabedHeight,
} from '../src/sim/world_gen.mjs';
import { computeGroundedPlacement, computeScatterSinkAndTilt } from '../src/sim/v11_grounding_math.mjs';
import { buildMergedScatterTemplate, disposeMaterialOrArray } from '../src/world/v11_scatter_merge.mjs';
import { getSectorHeroLandmarks, HERO_LANDMARK_SPECS } from '../src/sim/v2_landmarks_hazards.mjs';
import { DYNAMIC_EVENT_TYPES } from '../src/sim/v5_dynamic_events.mjs';
import {
  MAX_ABYSS_DEPTH_M,
  SUIT_PRESSURE_TIERS,
  computeEffectiveRatedDepthM,
  evaluateDepthEnvelope,
  normalizeLegacyBiomeId,
  normalizeLegacyPoiId,
  purchaseSuitPressureUpgrade,
} from '../src/sim/v11_abyss_and_suit.mjs';
import { V8_DIVE_BELLS, V8_WORLD_POIS } from '../src/sim/v8_campaign_data.mjs';
import { findPoiById } from '../src/sim/v8_open_world_campaign.mjs';
import { normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha256Upper = (rel) =>
  crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').toUpperCase();

test('V11-01. Audio DSP tinnitus bypass is exact 0.00 dB unity across 60Hz-16kHz & depth curve spans 0..1850m', () => {
  const mkFilter = () => ({ type: 'notch', frequency: { value: 4000 }, Q: { value: 0.001 }, gain: { value: 0 } });
  const fOff = mkFilter();
  const offSpec = configureTinnitusFilter(fOff, 0, 0);
  assert.equal(offSpec.type, 'peaking');
  assert.equal(offSpec.gain, 0);
  assert.equal(fOff.type, 'peaking');

  for (const hz of [60, 120, 250, 500, 1000, 2000, 4000, 8000, 12000, 16000]) {
    const db = evaluateBiquadMagnitudeDb(offSpec, hz, 48000);
    assert.ok(Math.abs(db) < 0.01, `Bypass filter must be unity at ${hz} Hz, got ${db} dB`);
  }

  const fOn = mkFilter();
  const onSpec = configureTinnitusFilter(fOn, 4000, 0);
  assert.equal(onSpec.type, 'notch');
  assert.equal(onSpec.Q, 8.0);
  assert.ok(evaluateBiquadMagnitudeDb(onSpec, 4000, 48000) < -18, 'Active notch must deeply attenuate target Hz');
  assert.ok(Math.abs(evaluateBiquadMagnitudeDb(onSpec, 250, 48000)) < 0.25, 'Active notch must preserve low mids');

  assert.equal(taperGain(0), 0);
  assert.equal(taperGain(1), 1);
  assert.ok(taperGain(0.5) >= 0.35 && taperGain(0.5) < 0.5, `Expected x^1.35 taper at 0.5, got ${taperGain(0.5)}`);

  const c20 = computeUnderwaterCutoffHz(20, false, 0);
  const c250 = computeUnderwaterCutoffHz(250, false, 0);
  const c900 = computeUnderwaterCutoffHz(900, false, 0);
  const c1800 = computeUnderwaterCutoffHz(1800, false, 0);
  assert.ok(c20 >= 10000 && c20 > c250 && c250 > c900 && c900 > c1800 && c1800 >= 1650);
  assert.ok(computeUnderwaterCutoffHz(20, true, 0) <= 600);
});

test('V11-02. Precision camera-ray aim converges strictly onto aimWorldPoint & eliminates reticle teleport hack', () => {
  const st = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1102, localFrameId: 'breaker' });
  const lp = st.players[0];
  const enemy = {
    id: 'e_center', alive: true, pos: [lp.pos[0], lp.pos[1], lp.pos[2] - 55], radiusM: 3.0, staggerTimer: 0,
  };
  const offAxis = {
    id: 'e_side', alive: true, pos: [lp.pos[0] + 28, lp.pos[1], lp.pos[2] - 42], radiusM: 3.0, staggerTimer: 0,
  };
  st.enemies = [enemy, offAxis];
  st.seaMines = [{ id: 'm_test', alive: true, pos: [lp.pos[0] - 12, lp.pos[1], lp.pos[2] - 35], radiusM: 2.0 }];
  st.landmarkColliders = [];

  const hitEnemy = computePrecisionAimSolution({
    rayOrigin: lp.pos,
    rayDir: [0, 0, -1],
    matchState: st,
    localPlayer: lp,
  });
  assert.equal(hitEnemy.hitKind, 'enemy');
  assert.equal(hitEnemy.hitEntityId, 'e_center');
  assert.equal(hitEnemy.crosshairLockTargetId, 'e_center');

  const hitMine = computePrecisionAimSolution({
    rayOrigin: lp.pos,
    rayDir: [-12, 0, -35],
    matchState: st,
    localPlayer: lp,
  });
  assert.equal(hitMine.hitKind, 'mine');
  assert.equal(hitMine.hitEntityId, 'm_test');

  // Tight camera-ray cone rejects wide off-axis enemies (28m right @ 42m = ~33.7 deg)
  assert.equal(findCrosshairLockTarget(lp.pos, [0, 0, -1], [offAxis]), null);

  // resolveMuzzleAimDir must aim strictly at aimWorldPoint with ZERO bend toward offAxis lockTarget
  const basis = buildBasisFromEuler(0, 0, 0);
  const muzzle = [lp.pos[0] + 1.6, lp.pos[1] + 2.4, lp.pos[2] - 2.0];
  const aimPt = [lp.pos[0], lp.pos[1] + 2.4, lp.pos[2] - 60];
  const dir = resolveMuzzleAimDir(muzzle, lp, basis, 120, offAxis, aimPt);
  const dist = Math.hypot(aimPt[0] - muzzle[0], aimPt[1] - muzzle[1], aimPt[2] - muzzle[2]);
  const err = Math.hypot(
    muzzle[0] + dir[0] * dist - aimPt[0],
    muzzle[1] + dir[1] * dist - aimPt[1],
    muzzle[2] + dir[2] * dist - aimPt[2]
  );
  assert.ok(err < 0.05, `Shot must converge < 0.05m onto aimWorldPoint despite offAxis lockTarget, err=${err}`);

  // Static guard: sideways teleport hack deleted & duplicate rings hidden
  const retSrc = readText('src/ui/v3_hud_reticle.mjs');
  assert.ok(!retSrc.includes('nx >= 0.36') && !retSrc.includes('0.34 : 0.58'), 'Teleport-aside reticle hack must stay removed');
  assert.ok(retSrc.includes('ir-muzzle-obstruction-pip'));
  const v2Src = readText('src/ui/v2_tactical_overlays.mjs');
  assert.ok(v2Src.includes('ir-v2-reticle-rings') && v2Src.includes('display: none'), 'Duplicate rings must stay hidden');
});

test('V11-03. Parallel-rail shoulder camera never occludes crosshair across -70..+70 deg, +/-1 shoulder & 3 frames', () => {
  const mechPos = [0, -28, 0];
  for (const frameId of Object.keys(FRAME_CAMERA_GEOMETRY)) {
    const geom = FRAME_CAMERA_GEOMETRY[frameId];
    for (const shoulderSign of [-1, 1]) {
      for (const pitchDeg of [-70, -35, 0, 35, 70]) {
        const pitch = (pitchDeg * Math.PI) / 180;
        for (const yaw of [0, 0.9, -1.7, Math.PI]) {
          const pose = computeShoulderCameraPose({ mechPos, yaw, pitch, frameId, shoulderSign });
          // Shortest distance from mech torso center to unshaken camera aim ray
          const torso = [mechPos[0], mechPos[1] + 2.0, mechPos[2]];
          const rx = torso[0] - pose.camPos[0];
          const ry = torso[1] - pose.camPos[1];
          const rz = torso[2] - pose.camPos[2];
          const proj = rx * pose.aimDir[0] + ry * pose.aimDir[1] + rz * pose.aimDir[2];
          const cx = pose.camPos[0] + pose.aimDir[0] * proj - torso[0];
          const cy = pose.camPos[1] + pose.aimDir[1] * proj - torso[1];
          const cz = pose.camPos[2] + pose.aimDir[2] * proj - torso[2];
          const perpDist = Math.hypot(cx, cy, cz);
          assert.ok(
            perpDist >= geom.shoulderOffset - 0.05,
            `Occlusion on ${frameId} pitch=${pitchDeg} yaw=${yaw} shoulder=${shoulderSign}: clearance=${perpDist.toFixed(2)}m`
          );
          // Camera horizontal clearance keeps torso off the crosshair axis
          const horizClear = Math.hypot(
            pose.pivot[0] - mechPos[0],
            pose.pivot[2] - mechPos[2]
          );
          assert.ok(horizClear >= geom.shoulderOffset - 0.01);
        }
      }
    }
  }
});

test('V11-04. Multi-primitive scatter merge snaps Box3.min.y === 0 & perimeter grounding anchors features/landmarks', () => {
  // Simulate floating primitive 0 (upper coral cap Y: 1.5..2.5) + grounded primitive 1 (base Y: 0.4..1.6)
  const root = new THREE.Group();
  const topGeo = new THREE.BoxGeometry(1, 1, 1);
  topGeo.translate(0, 2.0, 0);
  const baseGeo = new THREE.BoxGeometry(1.4, 1.2, 1.4);
  baseGeo.translate(0, 1.0, 0);
  root.add(new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ color: 0xff8844 })));
  root.add(new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ color: 0x557766 })));

  const merged = buildMergedScatterTemplate(root, THREE);
  assert.ok(merged && merged.partCount === 2, 'Must merge ALL primitives, not just primitive 0');
  assert.equal(merged.minY, 0);
  assert.ok(Math.abs(merged.geometry.boundingBox.min.y) < 1e-4, 'Combined Box3.min.y must sit flush at 0.0');
  assert.ok(merged.originalMinY > 0.35 && merged.height > 2.0);
  merged.geometry.dispose();
  disposeMaterialOrArray(merged.materials);
  topGeo.dispose(); baseGeo.dispose();

  // Grounding math on a synthetic steep slope
  const slopeFn = (x) => -20 - x * 0.6;
  const g = computeGroundedPlacement(0, 0, 5.0, 1337, { extraSinkM: 0.5, maxTiltRad: 0.3, heightFn: slopeFn });
  assert.ok(g.y <= g.centerY - 0.5, 'Grounded Y must never float above center seabed');
  assert.ok(Number.isFinite(g.tiltPitch) && Number.isFinite(g.tiltRoll));
  const sc = computeScatterSinkAndTilt(0, 0, 1.5, 1337, slopeFn);
  assert.ok(sc.y < sc.normal[1] * 0 + Math.min(slopeFn(-1.5), slopeFn(1.5)), 'Scatter sink must seat below downhill edge');

  // Verify core sector features, all 3 Hero Landmarks & all 15 POIs are anchored to seabed
  for (let sz = -3; sz <= 1; sz++) {
    for (let sx = -2; sx <= 2; sx++) {
      for (const f of getSectorFeatures(sx, sz, 1337)) {
        const gy = sampleSeabedHeight(f.x, f.z, 1337);
        assert.ok(f.y <= gy + 0.5, `Sector feature ${f.id} floating: y=${f.y} > gy=${gy}`);
      }
      for (const lm of getSectorHeroLandmarks(sx, sz, 1337, sampleSeabedHeight)) {
        const gy = sampleSeabedHeight(lm.pos[0], lm.pos[2], 1337);
        assert.ok(lm.pos[1] <= gy + 1.5, `Hero landmark ${lm.id} floating: y=${lm.pos[1]} > gy=${gy}`);
      }
    }
  }
  assert.equal(V8_WORLD_POIS.length, 15);
  assert.ok(findPoiById('poi_midnight_sanctum') && findPoiById('poi_hadal_throne') && findPoiById('poi_abyssal_floor'));
});

test('V11-05. Volcanic area removed & abyssal ocean plunges cleanly to -1,850m across 6 biomes', () => {
  assert.equal(MAX_ABYSS_DEPTH_M, 1850);
  let minY = 0;
  const biomes = new Set();
  for (let z = -1500; z <= 1500; z += 75) {
    for (let x = -1500; x <= 1500; x += 75) {
      const s = sampleOceanWorld(x, z, 1337);
      biomes.add(s.biomeId);
      if (s.seabedY < minY) minY = s.seabedY;
      assert.ok(s.seabedY >= -1850 && s.seabedY <= -12);
    }
  }
  assert.ok(minY <= -1650, `Expected deep abyssal floor <= -1650m, got ${minY}m`);
  for (const b of ['coral_shelf', 'kelp_forest', 'sunken_wreck', 'basalt_canyon', 'abyssal_trench', 'hadal_void']) {
    assert.ok(biomes.has(b), `Missing abyssal biome ${b}`);
  }
  assert.ok(!biomes.has('hydrothermal_trench'), 'hydrothermal_trench must not spawn');

  for (let sz = -3; sz <= 1; sz++) {
    for (let sx = -2; sx <= 2; sx++) {
      const feats = getSectorFeatures(sx, sz, 1337);
      assert.equal(feats.some((f) => f.type === 'hydrothermal_vent'), false);
    }
  }
  assert.ok(HERO_LANDMARK_SPECS.hadal_abyss_citadel && !HERO_LANDMARK_SPECS.hadal_caldera_ring);
  assert.ok(DYNAMIC_EVENT_TYPES.includes('abyssal_current_surge'));
  assert.ok(!DYNAMIC_EVENT_TYPES.includes('thermal_plume_surge'));
});

test('V11-06. Suit Pressure Hull Mk I-V upgrades, depth envelope warnings & save migration work cleanly', () => {
  assert.equal(SUIT_PRESSURE_TIERS.length, 5);
  assert.equal(SUIT_PRESSURE_TIERS[0].ratedDepthM, 350);
  assert.equal(SUIT_PRESSURE_TIERS[4].ratedDepthM, 2000);
  assert.equal(computeEffectiveRatedDepthM({ suitPressureTier: 1, frameBonusM: 100, campaignBonusM: 130 }), 580);

  // Verify every POI and Dive-Bell matches real sampleSeabedHeight within <= 5m and M5/Bravo stay Mk II-safe (<= 650m)
  for (const poi of V8_WORLD_POIS) {
    const gy = sampleSeabedHeight(poi.pos[0], poi.pos[2], 1337);
    assert.ok(Math.abs(poi.pos[1] - gy) <= 5.0, `POI ${poi.id} depth mismatch: auth=${poi.pos[1]} seabed=${gy.toFixed(1)}`);
  }
  for (const bell of Object.values(V8_DIVE_BELLS)) {
    const gy = sampleSeabedHeight(bell.pos[0], bell.pos[2], 1337);
    assert.ok(Math.abs(bell.pos[1] - gy) <= 5.0, `Dive-Bell ${bell.id} depth mismatch: auth=${bell.pos[1]} seabed=${gy.toFixed(1)}`);
  }
  assert.ok(findPoiById('poi_station_abyss4').depthM <= 650 && findPoiById('poi_midnight_sanctum').depthM <= 650);
  assert.ok(V8_DIVE_BELLS.bell_bravo.depthM <= 650);

  // Static checks for S1 dual-HUD altimeter sync & S2 audio fixes
  const uiSrc = readText('src/ui/ironreef_ui.mjs');
  assert.ok(uiSrc.includes('_openWorldRatedDepthM'), 'Right-edge altimeter must read _openWorldRatedDepthM');
  const audSrc = readText('src/audio/underwater_audio.mjs');
  assert.ok(audSrc.includes("case 'hull_stress_creak':"), 'Audio studio must handle hull_stress_creak');
  assert.ok(audSrc.includes('evt.ownerId === localPlayerId'), 'v8Layered dedupe must apply only to localPlayerId');
  assert.ok(audSrc.includes('this._makeSpatialPanner(worldPos, this.submix.wetExterior'), 'playProjectileWhizby must route through submix.wetExterior');

  const prof = { salvageBank: 6000, suitPressureTier: 1 };
  const camp = { suitPressureTier: 1 };
  for (let t = 2; t <= 5; t++) {
    const res = purchaseSuitPressureUpgrade(prof, camp);
    assert.equal(res.ok, true);
    assert.equal(res.newTier, t);
    assert.equal(prof.suitPressureTier, t);
    assert.equal(camp.suitPressureTier, t);
  }
  assert.equal(purchaseSuitPressureUpgrade(prof, camp).reason, 'maxed');
  const poor = { salvageBank: 100, suitPressureTier: 1 };
  assert.equal(purchaseSuitPressureUpgrade(poor).reason, 'funds');

  assert.equal(evaluateDepthEnvelope(300, 350).zone, 'safe');
  assert.equal(evaluateDepthEnvelope(380, 350).zone, 'caution');
  assert.equal(evaluateDepthEnvelope(450, 350).zone, 'crush');
  assert.equal(normalizeLegacyBiomeId('hydrothermal_trench'), 'abyssal_trench');
  assert.equal(normalizeLegacyPoiId('poi_charybdis_caldera'), 'poi_hadal_throne');
  assert.equal(findPoiById('poi_black_smoker_oasis')?.id, 'poi_midnight_sanctum');

  const norm = normalizeV8SaveState({ suitPressureTier: 4 });
  assert.equal(norm.suitPressureTier, 4);

  // S3 #1, #4, #3 checks: unified effectiveRatedDepthM, zero inert vent stubs, deep-op baseline suit tier
  const physSrc = readText('src/sim/physics.mjs');
  assert.ok(physSrc.includes('body.effectiveRatedDepthM = Math.round(ratedDepth)'), 'physics.mjs must store effectiveRatedDepthM');
  const diegSrc = readText('src/ui/v8_diegetic_hud.mjs');
  assert.ok(diegSrc.includes('player.effectiveRatedDepthM'), 'v8_diegetic_hud.mjs must display effectiveRatedDepthM');
  const cmSrc = readText('src/world/ocean_chunk_manager.mjs');
  const cwSrc = readText('src/world/ocean_chunk_worker.mjs');
  const vfxSrc = readText('src/rendering/ocean_vfx.mjs');
  assert.ok(!cmSrc.includes('prop_hydrothermal_vent'), 'ocean_chunk_manager must drop prop_hydrothermal_vent');
  assert.ok(!cwSrc.includes('prop_hydrothermal_vent'), 'ocean_chunk_worker must drop prop_hydrothermal_vent');
  assert.ok(!vfxSrc.includes('Ironreef_HydrothermalBlackSmokers') && !vfxSrc.includes('Ironreef_VentMagmaLight'), 'ocean_vfx must drop dead vent lights/plume buffer');

  const op3Sim = createMatchState({ operationId: 'op_3_charybdis_abyss', seed: 3911, openWorldCampaign: false, wingmanMode: 'solo' });
  assert.equal(op3Sim.players[0].suitPressureTier, 2, 'Standalone op_3 must start with certified Mk II suit');
  const op4Sim = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, openWorldCampaign: false, wingmanMode: 'solo' });
  assert.equal(op4Sim.players[0].suitPressureTier, 3, 'Standalone op_4 must start with certified Mk III suit');
  const owSim = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, openWorldCampaign: true, wingmanMode: 'solo' });
  assert.equal(owSim.players[0].suitPressureTier, 1, 'Open-World Campaign must start strictly at Mk I (350m)');

  // End-to-end sim check: Goliath Mk I safe at -420m, caution past -450m over real deep seabed
  const sim = createMatchState({ seed: 1106, localFrameId: 'goliath', openWorldCampaign: true, wingmanMode: 'solo' });
  const p = sim.players[0];
  let deepXY = [400, -700];
  for (let z = -900; z <= -200; z += 50) {
    for (let x = -200; x <= 600; x += 50) {
      if (sampleSeabedHeight(x, z, 1106) <= -520) { deepXY = [x, z]; break; }
    }
    if (sampleSeabedHeight(deepXY[0], deepXY[1], 1106) <= -520) break;
  }
  p.pos = [deepXY[0], -470, deepXY[1]];
  stepMatchSimulation(sim, {}, FIXED_DT);
  assert.equal(p.depthZone, 'caution');
});

test('V11-07. v11 module LOC <= 350, Zero-DOM in sim/v11_*, frozen SHA-256 locks & version 7.0.0', () => {
  const dirs = ['src/sim', 'src/app', 'src/world', 'src/ui'];
  for (const d of dirs) {
    const absDir = path.join(ROOT, d);
    for (const file of fs.readdirSync(absDir)) {
      if (!/^v11_.*\.mjs$/.test(file)) continue;
      const src = fs.readFileSync(path.join(absDir, file), 'utf8');
      const loc = src.split(/\r?\n/).length;
      assert.ok(loc <= 350, `${d}/${file} exceeded 350 LOC (${loc})`);
      if (d === 'src/sim') {
        const stripped = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
        assert.ok(!/\b(document|window|Math\.random)\b|from\s+['"]three['"]/.test(stripped), `${d}/${file} violates zero-DOM sim rule`);
      }
    }
  }
  const contract = JSON.parse(readText('studio/contract.json'));
  for (const [rel, hash] of Object.entries(contract.frozen_playable_mechs_sha256)) {
    assert.equal(sha256Upper(rel), hash, `Frozen SHA-256 modified: ${rel}`);
  }
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(pkg.version, '7.0.0');
});
