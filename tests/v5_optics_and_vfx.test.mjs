// Ironreef v5.0 Milestone 3 Verification Suite:
// AgX Tone Mapping, Context-Loss Resilience, WebGPU Probe, Biomechanical Hover Pose,
// IGN Foliage, Rotated Stochastic Seabed, Hadal 275m Magma, Soft Dive-Bell Shafts,
// Grounded Title Gantry, Tightened Muzzle Flash, Bokeh Marine Snow, and Event VFX.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import {
  V5_AGX_BLOOM_DEFAULTS,
  applyV5AgXOptics,
  applyV5BiomechanicalHoverPose,
  probeWebGPUCapability,
} from '../src/rendering/v5_agx_optics.mjs';
import { createV5BiomeEventsVFX } from '../src/rendering/v5_biome_events_vfx.mjs';
import { calibrateMechPBRMicroWear } from '../src/rendering/v3_desktop_optics.mjs';
import { applyMechLivery } from '../src/app/asset_loader.mjs';
import { getMenuCameraPose } from '../src/world/v3_title_stage.mjs';
import { createDynamicEventsState, triggerDynamicOceanEvent, damageDestructiblePillar } from '../src/sim/v5_dynamic_events.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('OPT-01: applyV5AgXOptics applies AgX tone mapping, bloom defaults, and idempotent context-loss listeners', () => {
  const listeners = new Map();
  const canvas = {
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter((f) => f !== fn));
    },
  };
  const pipeline = {
    renderer: { domElement: canvas, toneMapping: 0, toneMappingExposure: 1.0 },
    bloomPass: { threshold: 2.0, strength: 1.0, radius: 1.0 },
  };
  let lostCalls = 0;
  let restoredCalls = 0;
  const st1 = applyV5AgXOptics(pipeline, {
    exposure: 1.06,
    onContextLost: () => { lostCalls += 1; },
    onContextRestored: () => { restoredCalls += 1; },
  });
  applyV5AgXOptics(pipeline, { exposure: 1.06 }); // second call must NOT duplicate listeners

  assert.equal(pipeline.renderer.toneMapping, THREE.ACESFilmicToneMapping);
  assert.equal(pipeline.renderer.toneMappingExposure, 1.06);
  assert.equal(pipeline.bloomPass.threshold, V5_AGX_BLOOM_DEFAULTS.threshold);
  assert.equal(pipeline.bloomPass.strength, 0.30);
  assert.equal(pipeline.bloomPass.radius, 0.45);
  assert.equal(listeners.get('webglcontextlost').length, 1);

  let prevented = false;
  listeners.get('webglcontextlost')[0]({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(st1.contextLost, true);
  assert.equal(lostCalls, 1);

  listeners.get('webglcontextrestored')[0]({});
  assert.equal(st1.contextLost, false);
  assert.equal(restoredCalls, 1);
  st1.dispose();
  assert.equal(listeners.get('webglcontextlost').length, 0);
});

test('OPT-02: probeWebGPUCapability returns webgl2_agx_r187 cleanly without throwing', async () => {
  const probe = await probeWebGPUCapability();
  assert.equal(typeof probe.available, 'boolean');
  assert.equal(probe.activeBackend, 'webgl2_agx_r187');
});

test('OPT-03: applyV5BiomechanicalHoverPose grounds Title upright, leans forward in cruise/boost, and clamps steep dive pitch', () => {
  const rec = { root: new THREE.Object3D(), swimLean: 0, hoverBank: 0, recoilKick: 0 };
  rec.root.position.set(0, -20, 0);

  const titleRes = applyV5BiomechanicalHoverPose(rec, { id: 'p1', vel: [12, 0, -12], boostActiveTimer: 1.0 }, 2.0, 0.016, {
    inTitleMode: true,
    yaw: -0.26,
    pitch: -0.8,
  });
  assert.equal(titleRes.appliedPitch, 0);
  assert.equal(titleRes.appliedRoll, 0);
  assert.equal(titleRes.hoverBobY, 0);
  assert.equal(rec.root.position.y, -20);

  let cruiseRes;
  for (let i = 0; i < 30; i++) {
    cruiseRes = applyV5BiomechanicalHoverPose(rec, { id: 'p1', vel: [0, 0, -10], boostActiveTimer: 0 }, i * 0.05, 0.05, {
      inTitleMode: false,
      pitch: 0,
      forward: [0, 0, -1],
      right: [1, 0, 0],
      altitudeAboveGround: 4.0,
    });
  }
  assert.ok(cruiseRes.leanRad <= -0.14, `expected forward hover lean <= -0.14, got ${cruiseRes.leanRad}`);

  let boostRes;
  for (let i = 0; i < 30; i++) {
    boostRes = applyV5BiomechanicalHoverPose(rec, { id: 'p1', vel: [8, 0, -24], boostActiveTimer: 0.4 }, i * 0.05, 0.05, {
      inTitleMode: false,
      pitch: -1.35,
      forward: [0, 0, -1],
      right: [1, 0, 0],
      altitudeAboveGround: 5.0,
    });
  }
  assert.ok(boostRes.leanRad <= -0.30, `expected boost lean near -0.34, got ${boostRes.leanRad}`);
  assert.ok(boostRes.appliedPitch >= -0.58, `steep dive pitch must clamp >= -0.58, got ${boostRes.appliedPitch}`);
  assert.ok(boostRes.appliedRoll < -0.05, `lateral rightward speed should bank cleanly, got ${boostRes.appliedRoll}`);
});

test('OPT-04: underwater_shader.mjs uses IGN foliage dither, alphaToCoverage, rotated 37-deg seabed octave, and lifted Hadal trench', () => {
  const src = readText('src/rendering/underwater_shader.mjs');
  assert.ok(src.includes('uwInterleavedGradientNoise'), 'missing IGN helper');
  assert.ok(src.includes('52.9829189') && src.includes('0.06711056') && src.includes('0.00583715'), 'missing Jimenez IGN constants');
  assert.ok(!src.includes('uwBayer4x4'), 'legacy 4x4 Bayer checker should be removed');
  assert.ok(src.includes('sightlineFadeRadius = 1.45'), 'sightlineFadeRadius must tighten to 1.45');
  assert.ok(src.includes('alphaToCoverage = true'), 'cutout foliage should enable alphaToCoverage');
  assert.ok(src.includes('0.7986') && src.includes('-0.6018') && src.includes('0.37'), 'missing 37-deg 0.37x rotated seabed octave');
  assert.ok(src.includes('#061528') && src.includes('#040d1b') && src.includes('0.0096') && src.includes('ambient: 0.24'), 'Hadal trench water/fog/ambient not lifted');
  assert.ok(src.includes('smoothstep(520.0, 1150.0, uwDepth)'), 'Deep-abyssal bioluminescent veins should begin at 520m (zero 1900K magma)');
});

test('OPT-05: aaa_render_kernel.mjs uses ACESFilmic tone mapping and triangular-PDF de-banding dither', () => {
  const src = readText('src/engine/aaa_render_kernel.mjs');
  assert.ok(src.includes('THREE.ACESFilmicToneMapping'), 'kernel should force ACESFilmicToneMapping');
  assert.ok(src.includes('(r1 + r2 - 1.0) * (1.25 / 255.0)'), 'finish pass must use triangular-PDF dither');
  assert.ok(src.includes('min(uRimStr, 0.48)'), 'warm rim shader must clamp rim intensity <= 0.48');
});

test('OPT-06: ocean_vfx.mjs tightens muzzle flash halo/quad/cone, softens marine snow bokeh, and caps rim', () => {
  const src = readText('src/rendering/ocean_vfx.mjs');
  const haloMatch = src.match(/new THREE\.SphereGeometry\(([\d.]+),\s*12,\s*8\)/);
  assert.ok(haloMatch && Number(haloMatch[1]) <= 0.25, 'muzzle haloGeo radius must be <= 0.25');
  assert.ok(src.includes('-0.44, -0.44, 0.14'), 'starburst quad must be tightened to 0.44');
  assert.ok(src.includes('0.11, 0, 2.85'), 'axial muzzle cone must extend to 2.85');
  assert.ok(src.includes('uAlpha * 0.58'), 'halo alpha must be <= 0.58');
  assert.ok(src.includes('pow(max(0.0001, clamp(1.0 - r * 2.0, 0.0001, 1.0)), 2.4)') || src.includes('pow(clamp(1.0 - r * 2.0, 0.0001, 1.0), 2.4)'), 'marine snow must use bokeh falloff');
  assert.ok(src.includes('mix(0.24, 0.36, deepFactor)'), 'marine snow alpha must be capped <= 0.36');
  assert.ok(src.includes('Math.min(Math.max(Number(rimStrength) || 0, 0), 0.48)'), 'applyMechWarmRimShader must cap rimStrength <= 0.48');
});

test('OPT-07: v3_trench_shelves.mjs softens Dive-Bell shafts (edgeSoft >= 3.25, max alpha <= 0.20)', () => {
  const src = readText('src/world/v3_trench_shelves.mjs');
  const powMatch = src.match(/pow\(max\(ndotv,\s*0\.0001\),\s*([\d.]+)\)/);
  assert.ok(powMatch && Number(powMatch[1]) >= 3.25, `beacon shaft edgeSoft power must be >= 3.25, got ${powMatch?.[1]}`);
  const capMatch = src.match(/uOpacity,\s*0\.0,\s*([\d.]+)\)/);
  assert.ok(capMatch && Number(capMatch[1]) <= 0.20, `beacon shaft max alpha must be <= 0.20, got ${capMatch?.[1]}`);
  const opMatch = src.match(/isBanking \|\| isDescending \?\s*([\d.]+) \* pulse :\s*([\d.]+) \* pulse/);
  assert.ok(opMatch && Number(opMatch[1]) <= 0.22 && Number(opMatch[2]) <= 0.14, `beacon shaft opacities must be <= 0.14 idle / <= 0.22 banking, got ${opMatch?.[0]}`);
});

test('OPT-08: v3_title_stage.mjs grounds hero at mechYOffset === 0.0 with PBR Launch Gantry Pad', () => {
  for (const screen of ['TITLE', 'MECH_BAY', 'ONLINE', 'OPTIONS']) {
    const pose = getMenuCameraPose(screen, 1.2, false, { x: 0, y: -26, z: 0 });
    assert.equal(pose.mechYOffset, 0.0, `${screen} mechYOffset must be 0.0`);
  }
  const src = readText('src/world/v3_title_stage.mjs');
  assert.ok(src.includes('Ironreef_V7DryDockAlcove'), 'missing Submerged Dry-Dock Alcove');
  assert.ok(src.includes('rusted_hull_albedo.png') && src.includes('rusted_hull_normal.png') && src.includes('rusted_hull_orm.png'), 'gantry must bind real rusted_hull PBR maps');
  assert.ok(src.includes('ensureImmutablePbrPlaceholders(gantryDeckMat'), 'gantry must bind immutable PBR placeholders');
});

test('OPT-09: v5_biome_events_vfx.mjs syncs coral pillars, silt clouds, reactor cores, and leviathan overhead pass', () => {
  const scene = new THREE.Scene();
  const rig = createV5BiomeEventsVFX({ scene });
  const state = {
    tick: 10,
    players: [{ id: 'p1', pos: [0, -24, 0] }],
    recentEvents: [],
    v5Events: createDynamicEventsState(1337, 'op_1_sunlit_shelf'),
  };
  triggerDynamicOceanEvent(state, 'leviathan_overhead_pass');
  state.v5Events.overheadPass.progress01 = 0.5;
  damageDestructiblePillar(state, state.v5Events.destructiblePillars[0].id, 999, 'p1');

  rig.sync(state, 0.016, { inTitleMode: true, elapsedSec: 1.0 });
  assert.equal(rig.group.visible, false, 'events VFX must stay hidden in Title mode');

  rig.sync(state, 0.016, { inTitleMode: false, elapsedSec: 1.5 });
  assert.equal(rig.group.visible, true);
  assert.equal(rig.group.getObjectByName('Ironreef_CoralPillar_0').visible, false, 'shattered pillar must hide');
  assert.equal(rig.group.getObjectByName('Ironreef_CoralPillar_1').visible, true, 'intact pillar must show');
  assert.equal(rig.group.getObjectByName('Ironreef_SiltCloud_0').visible, true, 'silt stealth cloud must show');
  assert.equal(rig.group.getObjectByName('Ironreef_UnstableReactorCore_0').visible, true, 'reactor core must show');
  assert.equal(rig.group.getObjectByName('Ironreef_LeviathanOverheadPass').visible, true, 'leviathan pass silhouette must show');

  rig.dispose();
  assert.equal(rig.group.parent, null);
});

test('OPT-10: new v5 optics modules stay <= 350 lines and src/ has zero three/webgpu mixed imports', () => {
  for (const rel of ['src/rendering/v5_agx_optics.mjs', 'src/rendering/v5_biome_events_vfx.mjs']) {
    const lines = readText(rel).split(/\r?\n/).length;
    assert.ok(lines <= 350, `${rel} is ${lines} lines (> 350 limit)`);
  }
  const srcFiles = walkFiles(path.join(ROOT, 'src'));
  const offenders = srcFiles.filter((f) => /from\s+['"]three\/webgpu['"]/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, [], `mixed three/webgpu imports found: ${offenders.join(', ')}`);
});

test('OPT-11: calibrateMechPBRMicroWear preserves full v6 hero PBR maps while keeping enemies clamped', () => {
  const heroRoot = new THREE.Group();
  const hwMat = new THREE.MeshStandardMaterial({ name: 'mech_pelagic_breaker_Hardware_PBR', roughness: 0.4, metalness: 0.5 });
  hwMat.metalnessMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  hwMat.roughnessMap = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255]), 1, 1);
  hwMat.normalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const glassMat = new THREE.MeshStandardMaterial({ name: 'mech_pelagic_breaker_OpticGlass_PBR', roughness: 0.11, metalness: 0.0 });
  heroRoot.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [hwMat, glassMat]));

  calibrateMechPBRMicroWear(heroRoot, { isEnemy: false, maxAniso: 8 });
  assert.equal(hwMat.metalness, 1.0, 'hero metalness must stay 1.0 when driven by metalnessMap');
  assert.equal(hwMat.roughness, 1.0, 'hero roughness must stay 1.0 when driven by roughnessMap');
  assert.ok(hwMat.envMapIntensity >= 0.78, `expected hero envMapIntensity >= 0.78, got ${hwMat.envMapIntensity}`);
  assert.equal(glassMat.roughness, 0.11, 'optic glass roughness must remain glossy');
  assert.ok(glassMat.envMapIntensity >= 1.1, 'optic glass should have strong specular env reflections');

  const enemyRoot = new THREE.Group();
  const enemyMat = new THREE.MeshStandardMaterial({ name: 'enemy_mat', roughness: 0.45, metalness: 0.85, envMapIntensity: 0.9 });
  enemyRoot.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), enemyMat));
  calibrateMechPBRMicroWear(enemyRoot, { isEnemy: true, maxAniso: 8 });
  assert.ok(enemyMat.roughness >= 0.92, 'enemy roughness must stay conservatively clamped');
  assert.ok(enemyMat.metalness <= 0.48, 'enemy metalness must stay conservatively clamped');
  assert.ok(enemyMat.envMapIntensity <= 0.36, 'enemy envMapIntensity must stay conservatively clamped');
});

test('OPT-12: applyMechLivery keeps pelagic_standard neutral (1.0) and protects OpticGlass from washout', () => {
  const root = new THREE.Group();
  const chassisMat = new THREE.MeshStandardMaterial({ name: 'mech_pelagic_breaker_Chassis_PBR', color: 0x8090a0, emissive: 0x000000, emissiveIntensity: 0 });
  const glassMat = new THREE.MeshStandardMaterial({ name: 'mech_pelagic_breaker_OpticGlass_PBR', color: 0x206080, emissive: 0x40e0ff, emissiveIntensity: 2.0 });
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [chassisMat, glassMat]));

  applyMechLivery(root, 'pelagic_standard');
  assert.equal(chassisMat.color.getHex(), 0x8090a0, 'default livery must apply pure 1.0 neutral multiplier');
  assert.equal(chassisMat.userData._liveryRemapStrength?.value, 0.0, 'default livery must keep chroma-remap strength at 0.0');
  assert.equal(glassMat.color.getHex(), 0x206080, 'default livery must preserve OpticGlass base color');

  applyMechLivery(root, 'hadal_hazard');
  assert.equal(chassisMat.color.getHex(), 0x8090a0, 'alternate livery must keep base material color neutral so chroma-remap handles tinting cleanly');
  assert.ok(chassisMat.userData._liveryRemapStrength?.value > 0.7, 'alternate livery must enable GPU chroma-remap strength on chassis armor');
  assert.equal(chassisMat.userData._liveryRemapColor?.value.getHex(), 0xf59e0b, 'hadal_hazard chroma-remap must target hazard amber #f59e0b');
  assert.equal(glassMat.color.getHex(), 0x206080, 'alternate livery must NOT wash out OpticGlass albedo');
  assert.equal(glassMat.userData._liveryRemapStrength, undefined, 'OpticGlass must never receive chroma-remap hook');
});
