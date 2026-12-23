import test from 'node:test';
import assert from 'node:assert/strict';

import { FIXED_DT, MECH_FRAMES, WATER_DENSITY } from '../src/sim/constants.mjs';
import { computeHydrostaticPressure, getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from '../src/sim/world_gen.mjs';
import { createMechPhysicsState, stepUnderwaterBody } from '../src/sim/physics.mjs';

test('1. Deterministic ocean bathymetry returns identical heights & biomes for same seed', () => {
  const a = sampleOceanWorld(184.5, -312.25, 77421);
  const b = sampleOceanWorld(184.5, -312.25, 77421);
  assert.deepEqual(a, b);
  assert.ok(a.seabedY <= -12 && a.seabedY >= -760);
});

test('2. Boundless ocean has zero walls or NaNs even 50 km from origin', () => {
  const farCoords = [
    [50000, 0],
    [-50000, 42000],
    [123456.7, -98765.4],
    [0, -75000],
  ];
  for (const [x, z] of farCoords) {
    const s = sampleOceanWorld(x, z, 2026);
    assert.ok(Number.isFinite(s.seabedY), `seabedY finite at (${x},${z})`);
    assert.ok(Number.isFinite(s.normal[1]) && s.normal[1] > 0.1);
    assert.ok(s.biomeId.length > 0);
  }
});

test('3. All 6 non-volcanic underwater biomes exist organically across the seeded ocean', () => {
  const seen = new Set();
  for (let z = -1400; z <= 1400; z += 50) {
    for (let x = -1400; x <= 1400; x += 50) {
      seen.add(sampleOceanWorld(x, z, 1337).biomeId);
    }
  }
  for (const b of ['coral_shelf', 'kelp_forest', 'sunken_wreck', 'basalt_canyon', 'abyssal_trench', 'hadal_void']) {
    assert.ok(seen.has(b), `Expected biome ${b} to appear in open ocean`);
  }
  assert.ok(!seen.has('hydrothermal_trench'), 'Legacy volcanic biome must not exist in v11.0');
});

test('4. Deterministic sector features synchronize identically across remote peers with zero volcanic vents', () => {
  const fHost = getSectorFeatures(1, -2, 99123);
  const fClient = getSectorFeatures(1, -2, 99123);
  assert.deepEqual(fHost, fClient);
  assert.ok(fHost.some((f) => f.type === 'salvage_vault'));
  assert.equal(fHost.some((f) => f.type === 'hydrothermal_vent'), false);
});

test('5. Neutral buoyancy keeps an alive stationary mech hovering without sinking', () => {
  const body = createMechPhysicsState('breaker', [0, -20, 0], 0);
  const calmWorld = { seabedY: -80, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'kelp_forest' };
  const startY = body.pos[1];
  for (let i = 0; i < 180; i++) {
    stepUnderwaterBody(body, {}, calmWorld, FIXED_DT, { alive: true });
  }
  assert.ok(Math.abs(body.pos[1] - startY) < 0.05, `Expected neutral hover, drifted to ${body.pos[1]}`);
});

test('6. Zero forced pitch-righting holds 3D dive trim while COB-above-COG righting stabilizes roll when controls are released', () => {
  const body = createMechPhysicsState('breaker', [0, -30, 0], 0);
  body.pitch = 0.65;
  body.roll = -0.45;
  const calmWorld = { seabedY: -120, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'kelp_forest' };
  for (let i = 0; i < 240; i++) {
    stepUnderwaterBody(body, {}, calmWorld, FIXED_DT, { alive: true });
  }
  assert.ok(Math.abs(body.pitch - 0.65) < 0.02, `Pitch must hold steady without forced auto-righting, got ${body.pitch}`);
  assert.ok(Math.abs(body.roll) < 0.05, `Roll should right toward 0, got ${body.roll}`);
});

test('7. Anisotropic quadratic fluid drag caps surge velocity cleanly at physical terminal speed', () => {
  const body = createMechPhysicsState('breaker', [0, -30, 0], 0);
  const calmWorld = { seabedY: -150, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'sunken_wreck' };
  const spec = MECH_FRAMES.breaker;
  // Theoretical pure quadratic terminal speed sqrt(2 * T / (rho * CdA))
  const vTheo = Math.sqrt((2 * spec.thrustSurgeN) / (WATER_DENSITY * spec.dragCdArea[2]));
  for (let i = 0; i < 600; i++) {
    stepUnderwaterBody(body, { surge: 1.0 }, calmWorld, FIXED_DT, { alive: true });
  }
  const actualSpeed = Math.hypot(body.vel[0], body.vel[1], body.vel[2]);
  assert.ok(actualSpeed > 14 && actualSpeed < vTheo, `Speed ${actualSpeed} should stay below quadratic cap ${vTheo}`);
});

test('8. Turning at speed produces clamped dynamic roll banking (<= 28 deg)', () => {
  const body = createMechPhysicsState('breaker', [0, -30, 0], 0);
  const calmWorld = { seabedY: -150, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'coral_shelf' };
  for (let i = 0; i < 90; i++) {
    stepUnderwaterBody(body, { surge: 1.0, yawDelta: 1.0 }, calmWorld, FIXED_DT, { alive: true });
  }
  assert.ok(body.roll < -0.05, `Expected roll banking into turn, got ${body.roll}`);
  assert.ok(Math.abs(body.roll) <= MECH_FRAMES.breaker.maxBankRad * 1.16);
});

test('9. Hydrostatic crush-depth pressure scales linearly with depth (~1 atm per 10m)', () => {
  const shallow = computeHydrostaticPressure(20, 500);
  const trench = computeHydrostaticPressure(620, 500);
  assert.ok(shallow.atm > 2.8 && shallow.atm < 3.2);
  assert.equal(shallow.isCrushing, false);
  assert.equal(trench.isCrushing, true);
  assert.ok(trench.crushStress > 0.5);
});

test('10. Harpoon terrain tether pulls mech smoothly without NaN or infinite velocity', () => {
  const body = createMechPhysicsState('specter', [0, -40, 0], 0);
  body.tether = {
    active: true,
    targetType: 'terrain',
    anchorPos: [0, -40, -55],
    restLength: 55,
    reeling: true,
    age: 0,
  };
  const calmWorld = { seabedY: -150, normal: [0, 1, 0], currentVec: [0, 0, 0], biomeId: 'sunken_wreck' };
  for (let i = 0; i < 60; i++) {
    stepUnderwaterBody(body, { reelIn: true }, calmWorld, FIXED_DT, { alive: true });
  }
  assert.ok(body.pos[2] < -10, `Expected harpoon reel-in forward displacement, got z=${body.pos[2]}`);
  assert.ok(Number.isFinite(body.vel[2]) && Math.abs(body.vel[2]) <= 62.1);
});
