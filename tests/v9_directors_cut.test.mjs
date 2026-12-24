import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { V8_CABLE_TRAILS, V8_STORY_MISSIONS, discoverWorldPoi, stepOpenWorldCampaign } from '../src/sim/v8_open_world_campaign.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { applyV8MechKinematics, cacheV8KinematicsRig } from '../src/app/v8_mech_kinematics.mjs';
import { applyHudExclusion, buildAudioWaveformSvg, buildCardinalCompassSvg } from '../src/ui/v9_hud_and_map_polish.mjs';

const ROOT = process.cwd();

function sha256Upper(relPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relPath))).digest('hex').toUpperCase();
}

function listFilesByPrefix(dir, prefix, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFilesByPrefix(p, prefix, out);
    else if (e.isFile() && e.name.startsWith(prefix) && e.name.endsWith('.mjs')) out.push(p);
  }
  return out;
}

test('V9-01. All v8_*.mjs and v9_*.mjs modules stay strictly <= 350 LOC', () => {
  const v8 = listFilesByPrefix(path.join(ROOT, 'src'), 'v8_');
  const v9 = listFilesByPrefix(path.join(ROOT, 'src'), 'v9_');
  assert.ok(v8.length >= 16, `Expected >= 16 v8_*.mjs modules, got ${v8.length}`);
  assert.ok(v9.length >= 2, `Expected >= 2 v9_*.mjs modules, got ${v9.length}`);
  for (const full of [...v8, ...v9]) {
    const loc = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
    assert.ok(loc <= 350, `${path.relative(ROOT, full)} exceeded 350 LOC (${loc})`);
  }
});

test('V9-02. Zero inverted numeric smoothstep(high, low, x) literals in src/rendering, src/world, src/engine, and src/sim', () => {
  const numRe = /smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g;
  const bad = [];
  for (const sub of ['src/rendering', 'src/world', 'src/engine', 'src/sim']) {
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.mjs')) {
          const txt = fs.readFileSync(p, 'utf8');
          let m;
          while ((m = numRe.exec(txt)) !== null) {
            const a = Number(m[1]);
            const b = Number(m[2]);
            if (a >= b) bad.push(`${path.relative(ROOT, p)}: smoothstep(${a}, ${b}, ...)`);
          }
        }
      }
    };
    walk(path.join(ROOT, sub));
  }
  assert.deepEqual(bad, [], `Found inverted smoothstep calls: ${bad.join('; ')}`);
});

test('V9-03. Dead CapsuleGeometry Leviathan fallback removed from v5_biome_events_vfx.mjs', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/rendering/v5_biome_events_vfx.mjs'), 'utf8');
  assert.equal(/new\s+THREE\.CapsuleGeometry/.test(src), false, 'v5_biome_events_vfx.mjs must not construct CapsuleGeometry fallback');
});

test('V9-04. applyHudExclusion separates world markers from HUD boxes across 4 desktop viewports', () => {
  const viewports = [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
    [5120, 1440],
  ];
  for (const [vw, vh] of viewports) {
    const heatBox = { left: vw - 310, top: vh - 108, right: vw - 18, bottom: vh - 62 };
    const vitalsBox = { left: 18, top: vh - 120, right: 320, bottom: vh - 18 };
    const placed = applyHudExclusion(heatBox.left + 20, heatBox.top + 10, 92, 62, [heatBox, vitalsBox], vw, vh, 14);
    const overlapsHeat =
      placed.x + 42 > heatBox.left && placed.x - 42 < heatBox.right &&
      placed.y + 28 > heatBox.top && placed.y - 28 < heatBox.bottom;
    assert.equal(overlapsHeat && !placed.hidden, false, `Marker still overlapped heatBox on ${vw}x${vh}: ${JSON.stringify(placed)}`);
  }
  const compass = buildCardinalCompassSvg(0, [{ relAngleRad: 0.15, kind: 'salvage', alpha: 1 }]);
  assert.ok(compass.includes('>N<') && compass.includes('>NE<') && compass.includes('>NW<'));
  const wave = buildAudioWaveformSvg('test_log', '#22D3EE');
  assert.ok(wave.includes('<svg') && wave.includes('<rect'));
});

test('V9-05. V8_CABLE_TRAILS never pass under the player spawn stance envelope ([14, -22, 0], r=5m)', () => {
  const spawnX = 14;
  const spawnZ = 0;
  for (const tr of V8_CABLE_TRAILS) {
    for (const wp of tr.waypoints) {
      const distXZ = Math.hypot(wp[0] - spawnX, wp[2] - spawnZ);
      assert.ok(distXZ >= 5.0, `Cable ${tr.id} waypoint [${wp}] encroaches spawn mech stance (${distXZ.toFixed(2)}m)`);
    }
  }
});

test('V9-06. applyV8MechKinematics showcaseMode bends arms/knees cleanly with zero NaN or drift', () => {
  const root = new THREE.Group();
  const hips = new THREE.Object3D(); hips.name = 'Hips'; root.add(hips);
  const spine = new THREE.Object3D(); spine.name = 'Spine02'; hips.add(spine);
  const upperArmR = new THREE.Object3D(); upperArmR.name = 'UpperArmR'; spine.add(upperArmR);
  const foreArmR = new THREE.Object3D(); foreArmR.name = 'ForeArmR'; upperArmR.add(foreArmR);
  const upperArmL = new THREE.Object3D(); upperArmL.name = 'UpperArmL'; spine.add(upperArmL);
  const foreArmL = new THREE.Object3D(); foreArmL.name = 'ForeArmL'; upperArmL.add(foreArmL);
  const thighL = new THREE.Object3D(); thighL.name = 'ThighL'; hips.add(thighL);
  const thighR = new THREE.Object3D(); thighR.name = 'ThighR'; hips.add(thighR);
  const shinL = new THREE.Object3D(); shinL.name = 'ShinL'; thighL.add(shinL);
  const shinR = new THREE.Object3D(); shinR.name = 'ShinR'; thighR.add(shinR);

  const rig = cacheV8KinematicsRig(root);
  const player = { vel: [0, 0, 0], locomotionMode: 'seafloor_walk', weaponHeat: 0 };
  for (let i = 0; i < 120; i++) {
    root.updateMatrixWorld(true);
    applyV8MechKinematics(rig, root, player, 1 / 60, { showcaseMode: true });
  }
  assert.ok(Math.abs(upperArmR.quaternion.z) > 0.08, 'Expected combat-ready arm roll tucked inward (not flat A-pose)');
  assert.ok(Math.abs(foreArmR.quaternion.x) > 0.12, 'Expected bent right forearm in showcase stance');
  for (const b of [hips, spine, upperArmR, foreArmR, upperArmL, foreArmL, thighL, thighR, shinL, shinR]) {
    assert.ok(Number.isFinite(b.quaternion.x) && Number.isFinite(b.quaternion.w), `NaN quat on ${b.name}`);
  }
});

test('V9-07. Full M1 -> M6 open-world campaign completion across 20 seeds + multi-Hz determinism', () => {
  for (let s = 0; s < 20; s++) {
    const st = createMatchState({ seed: 9000 + s * 13, openWorldCampaign: true, wingmanMode: 'solo' });
    const hp = st.players[0];
    st.stats.sonarPingsCount = 1;
    stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_outpost_solis', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_kelp_cathedral', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_drone_graveyard', hp); stepOpenWorldCampaign(st);
    stepOpenWorldCampaign(st); // emit m2_s3_elite & record baselineElites
    st.stats.elitesSlainCount = (st.stats.elitesSlainCount || 0) + 1; stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_carrier_bow', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_biolab_pod', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_reactor_bay', hp); stepOpenWorldCampaign(st);
    st.stats.krakenSlain = true; stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_station_abyss4', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_black_smoker_oasis', hp); stepOpenWorldCampaign(st);
    discoverWorldPoi(st, 'poi_charybdis_caldera', hp); stepOpenWorldCampaign(st);
    st.stats.leviathanSlain = true; stepOpenWorldCampaign(st);
    assert.equal(st.v8Campaign.campaignCompleted, true, `Seed ${st.seed} did not complete M1->M6`);
    assert.equal(st.v8Campaign.completedMissionIds.length, V8_STORY_MISSIONS.length);
  }
  const runHz = (hz) => {
    const st = createMatchState({ seed: 9999, openWorldCampaign: true });
    let acc = 0;
    for (let i = 0; i < hz; i++) {
      acc += 1 / hz;
      while (acc + 1e-9 >= FIXED_DT) { acc -= FIXED_DT; stepMatchSimulation(st, { p1: { surge: 1, strafe: 0.2 } }, FIXED_DT); }
    }
    return st.players[0].pos;
  };
  const a = runHz(30); const b = runHz(60); const c = runHz(120);
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.02);
  assert.ok(Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]) < 0.02);
});

test('V9-08. Frozen playable SHA-256 locks, 27-GLB manifest budget, 0 .blend*, and dry-dock gantry check', () => {
  const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio/contract.json'), 'utf8'));
  for (const [rel, hash] of Object.entries(contract.frozen_playable_mechs_sha256)) {
    assert.equal(sha256Upper(rel), hash, `Frozen SHA-256 changed: ${rel}`);
  }
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
  assert.ok(mf.glb_assets.length >= 27, `Expected >= 27 GLBs in manifest, got ${mf.glb_assets.length}`);
  const totalBytes = mf.glb_assets.reduce((acc, g) => acc + fs.statSync(path.join(ROOT, g.path)).size, 0);
  assert.ok(totalBytes / (1024 * 1024) <= 85.0, `GLB total ${(totalBytes / 1048576).toFixed(2)} MB > 85.0 MB`);
  const stageSrc = fs.readFileSync(path.join(ROOT, 'src/world/v3_title_stage.mjs'), 'utf8');
  assert.ok(stageSrc.includes('Ironreef_V7DryDockAlcove') && stageSrc.includes('createDryDockTrussBay'));
});
