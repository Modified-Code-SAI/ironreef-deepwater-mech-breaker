// Ironreef v10.0: Broadcast Audio Mix, Hysteresis FSM, Taper Curve, Soft-Clip Limiter,
// Water Absorption, Seabed Occlusion & Legacy VO Trim Verification Tests.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MusicDirectorFSM,
  computeLegacyVoTrimGain,
  computeSeabedOcclusionGain,
  computeWaterAbsorptionCutoffHz,
  createSoftClipLimiterCurve,
  taperGain,
} from '../src/audio/v10_audio_director.mjs';
import { V5StemAndVOPlayer } from '../src/audio/v5_stem_and_vo_player.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('AUD10-01. Perceptual volume taper is monotonic, anchored at 0/1, smooth at quiet end', () => {
  assert.equal(taperGain(0), 0);
  assert.equal(taperGain(1), 1);
  assert.ok(taperGain(0.25) < 0.25, 'Low slider values must taper smoothly below linear');
  assert.ok(taperGain(0.2) < taperGain(0.5) && taperGain(0.5) < taperGain(0.8));
});

test('AUD10-02. Soft-clip limiter curve clamps strictly to -2.0 dBTP ceiling (~0.794)', () => {
  const curve = createSoftClipLimiterCurve(-2.0, 1024);
  const ceil = Math.pow(10, -2.0 / 20);
  assert.ok(Math.abs(curve[curve.length - 1]) <= ceil + 0.005);
  assert.ok(Math.abs(curve[0]) <= ceil + 0.005);
  assert.ok(Math.abs(curve[512]) < 0.01);
});

test('AUD10-03. Water absorption LPF & 3-sample seabed occlusion attenuate occluded distant audio', () => {
  const near = computeWaterAbsorptionCutoffHz(10, 2600);
  const far = computeWaterAbsorptionCutoffHz(250, 2600);
  assert.ok(far < near && far >= 320);

  const flatClear = computeSeabedOcclusionGain([0, -10, 0], [0, -10, -100], () => -40, 1337);
  const ridgeBlock = computeSeabedOcclusionGain([0, -30, 0], [0, -30, -100], () => -5, 1337);
  assert.equal(flatClear, 1.0);
  assert.equal(ridgeBlock, 0.38);
});

test('AUD10-04. MusicDirectorFSM enforces 0.4s combat enter, 7.5s hold hysteresis & mutual exclusion', () => {
  const fsm = new MusicDirectorFSM();
  assert.equal(fsm.state, 'EXPLORE');
  fsm.step(0.2, { combatIntensity: 0.9 });
  assert.equal(fsm.state, 'EXPLORE', 'Must not thrash on 0.2s spike');
  fsm.step(0.25, { combatIntensity: 0.9 });
  assert.equal(fsm.state, 'COMBAT');

  // Calm down for 3s -> still holding COMBAT!
  for (let i = 0; i < 30; i++) fsm.step(0.1, { combatIntensity: 0.05 });
  assert.equal(fsm.state, 'COMBAT');
  for (let i = 0; i < 55; i++) fsm.step(0.1, { combatIntensity: 0.05 });
  assert.equal(fsm.state, 'COOLDOWN');

  const calmTargets = { boss: 0, combat: 0, tension: 0 };
  fsm.state = 'EXPLORE';
  const tExplore = fsm.getStemTargets({ useOdyssey: false });
  const tOdyssey = fsm.getStemTargets({ useOdyssey: true });
  assert.ok(tExplore.explore > 0 && tExplore.odyssey === 0);
  assert.ok(tOdyssey.odyssey > 0 && tOdyssey.explore === 0);
  assert.equal(tExplore.boss, calmTargets.boss);
});

test('AUD10-05. Legacy /vo/ trim adds +6.5 dB while /vo_v8/ stays unity 1.0x', () => {
  const legacy = computeLegacyVoTrimGain('./assets/audio/vo/sos_beacon_1.ogg');
  const v8 = computeLegacyVoTrimGain('./assets/audio/vo_v8/v8_m1_intro.ogg');
  assert.ok(legacy > 2.0 && legacy < 2.25);
  assert.equal(v8, 1.0);
});

test('AUD10-06. Audio engine wires deduplication, shared convolver, lookahead scheduler & voice budget', () => {
  const ua = fs.readFileSync(path.join(ROOT, 'src/audio/underwater_audio.mjs'), 'utf8');
  assert.ok(ua.includes('sharedReverb: reverb'));
  assert.ok(ua.includes('voiceBudget: this.voiceBudget'));
  assert.ok(ua.includes('LOOKAHEAD_SEC'));
  assert.ok(ua.includes('createSoftClipLimiterCurve(-2.0'));
  assert.ok(ua.includes('this.v8Layered?.isLoaded?.()'));
  assert.ok(ua.includes("case 'v8_poi_discovered':"));
  assert.ok(ua.includes("case 'pillar_shattered':"));
  assert.ok(ua.includes("case 'dive_bell_bank_start':"));
  assert.ok(ua.includes("case 'cursed_relic_pickup':"));

  const player = new V5StemAndVOPlayer();
  assert.equal(player.fetchCount, 0);
  assert.ok(typeof player.stopActiveVo === 'function');
});
