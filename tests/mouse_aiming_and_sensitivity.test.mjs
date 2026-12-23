// Ironreef: Targeted Tests for Mouse Aiming Calibration, Spike Filtering, Fixed-Timestep Conservation,
// Zero-Lag Camera Orbit, and Continuous Mouse Sensitivity Persistence.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  MIN_MOUSE_SENSITIVITY,
  MAX_MOUSE_SENSITIVITY,
  MOUSE_POINTER_LOCK_YAW_RAD_PER_PX,
  MOUSE_POINTER_LOCK_PITCH_RAD_PER_PX,
  clampMouseSensitivity,
  filterPointerLockDelta,
  createInputController,
} from '../src/app/input_controller.mjs';
import { createCameraController } from '../src/app/camera_controller.mjs';
import { FixedTimestepEngine } from '../src/engine/aaa_gameplay_physics_audio.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { loadIronreefProfile, saveIronreefProfile } from '../src/ui/ironreef_ui.mjs';

function makeEventTarget() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = map.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, evt = {}) {
      const list = (map.get(type) || []).slice();
      for (const fn of list) fn(evt);
    },
  };
}

function withMockDom(fn) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const store = new Map();
  const winTarget = makeEventTarget();
  const docTarget = makeEventTarget();
  const canvasTarget = makeEventTarget();
  const canvas = Object.assign(canvasTarget, { requestPointerLock: () => Promise.resolve() });

  const mockWindow = Object.assign(winTarget, {
    innerWidth: 1280,
    innerHeight: 720,
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
      clear: () => { store.clear(); },
    },
  });
  const mockDocument = Object.assign(docTarget, {
    hidden: false,
    activeElement: null,
    pointerLockElement: null,
    hasFocus: () => true,
    exitPointerLock: () => { mockDocument.pointerLockElement = null; },
  });

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  try {
    return fn({ mockWindow, mockDocument, canvas, store });
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
}

test('MA-01: clampMouseSensitivity clamps [0.10, 2.50], snaps to 0.05, and guards invalid inputs', () => {
  assert.equal(MIN_MOUSE_SENSITIVITY, 0.10);
  assert.equal(MAX_MOUSE_SENSITIVITY, 2.50);
  assert.equal(clampMouseSensitivity(0.01), 0.10);
  assert.equal(clampMouseSensitivity(9.0), 2.50);
  assert.equal(clampMouseSensitivity(0.37), 0.35);
  assert.equal(clampMouseSensitivity(1.3), 1.3);
  assert.equal(clampMouseSensitivity(2.5), 2.5);
  assert.equal(clampMouseSensitivity(NaN, 1.0), 1.0);
  assert.equal(clampMouseSensitivity(0, 1.0), 1.0);
  assert.equal(clampMouseSensitivity(-0.5, 1.0), 1.0);
});

test('MA-02: Calibrated pointer-lock sensitivity scales linearly across 0.25x, 1.0x, 2.0x', () => {
  withMockDom(({ mockWindow, mockDocument, canvas }) => {
    let sens = 1.0;
    const ctrl = createInputController({
      renderer: { domElement: canvas },
      audioStudio: { unlock() {} },
      isAgentMode: false,
      getFlags: () => ({ inTitleMode: false, isPaused: false, userPointerLock: true, userMouseSensitivity: sens, userFov: 62 }),
    });
    try {
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');

      const measure = (s) => {
        sens = s;
        mockWindow.dispatch('pointermove', { pointerType: 'mouse', movementX: 40, movementY: -20 });
        return ctrl.readLocalControlInput(null, 0);
      };

      const r025 = measure(0.25);
      const r100 = measure(1.0);
      const r200 = measure(2.0);

      assert.ok(Math.abs(r100.yawDirectDelta - (-40 * MOUSE_POINTER_LOCK_YAW_RAD_PER_PX)) < 1e-6);
      assert.ok(Math.abs(r100.pitchDirectDelta - (20 * MOUSE_POINTER_LOCK_PITCH_RAD_PER_PX)) < 1e-6);
      assert.ok(Math.abs(r025.yawDirectDelta / r100.yawDirectDelta - 0.25) < 1e-5);
      assert.ok(Math.abs(r200.yawDirectDelta / r100.yawDirectDelta - 2.0) < 1e-5);
    } finally {
      ctrl.destroy();
    }
  });
});

test('MA-03: filterPointerLockDelta rejects post-lock warps, mid-play teleports, and isolated glitches while allowing swipes', () => {
  const st = { lastLockAcquiredMs: 1000, lastMoveTimeMs: -1e9, recentMoveMag: 0 };

  // Post-lock Chromium cursor warp
  const warp = filterPointerLockDelta(640, -360, st, 1020);
  assert.equal(warp.rejected, true);
  assert.equal(warp.dx, 0);
  assert.equal(warp.dy, 0);

  // Normal post-lock movement (like PL-04)
  const normal = filterPointerLockDelta(50, -25, st, 1030);
  assert.equal(normal.rejected, false);
  assert.equal(normal.dx, 50);
  assert.equal(normal.dy, -25);

  // Mid-play hard teleport spike
  const teleport = filterPointerLockDelta(800, 0, st, 1200);
  assert.equal(teleport.rejected, true);

  // Isolated calm-to-spike glitch
  const stCalm = { lastLockAcquiredMs: 0, lastMoveTimeMs: 1000, recentMoveMag: 4 };
  const glitch = filterPointerLockDelta(180, 0, stCalm, 1012);
  assert.equal(glitch.rejected, true);

  // Sustained fast swipe passes and clamps cleanly to [-110, 110]
  const stSwipe = { lastLockAcquiredMs: 0, lastMoveTimeMs: 1000, recentMoveMag: 95 };
  const swipe = filterPointerLockDelta(160, -140, stSwipe, 1012);
  assert.equal(swipe.rejected, false);
  assert.equal(swipe.dx, 110);
  assert.equal(swipe.dy, -110);
});

test('MA-04: Fixed-timestep consume-once + requeue conserves exact mouse delta across 0-step, 1-step, and 3-step frames', () => {
  withMockDom(({ mockWindow, mockDocument, canvas }) => {
    const ctrl = createInputController({
      renderer: { domElement: canvas },
      audioStudio: { unlock() {} },
      isAgentMode: false,
      getFlags: () => ({ inTitleMode: false, isPaused: false, userPointerLock: true, userMouseSensitivity: 1.0, userFov: 62 }),
    });
    try {
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');

      const state = createMatchState({ mode: 'coop_pve', operationId: 'op_1_sunlit_shelf', seed: 42, localPlayerId: 'p1' });
      const lp = state.players.find((p) => p.id === 'p1');
      const startYaw = lp.yaw;
      const engine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.06 });

      const runFrame = (rawDt, mx) => {
        if (mx !== 0) mockWindow.dispatch('pointermove', { pointerType: 'mouse', movementX: mx, movementY: 0 });
        const localCtrl = ctrl.readLocalControlInput(null, 0);
        const fYaw = localCtrl.yawDirectDelta || 0;
        const fPitch = localCtrl.pitchDirectDelta || 0;
        let steps = 0;
        engine.step(rawDt, (stepDt) => {
          stepMatchSimulation(state, { p1: localCtrl }, stepDt);
          steps++;
          if (steps === 1) {
            localCtrl.yawDirectDelta = 0;
            localCtrl.pitchDirectDelta = 0;
          }
        });
        if (steps === 0 && (fYaw !== 0 || fPitch !== 0)) {
          ctrl.requeueUnconsumedLookDelta(fYaw, fPitch);
        }
        return steps;
      };

      // Frame 1: 144Hz short dt -> 0 steps (delta MUST be preserved in pending accum!)
      const s0 = runFrame(1 / 144, 20);
      assert.equal(s0, 0);
      const pending = ctrl.getPendingLookDelta();
      assert.ok(Math.abs(pending.yaw - (-20 * MOUSE_POINTER_LOCK_YAW_RAD_PER_PX)) < 1e-6);

      // Frame 2: 60Hz dt -> 1 step (consumes preserved 20px + new 10px = 30px)
      const s1 = runFrame(1 / 60, 10);
      assert.equal(s1, 1);

      // Frame 3: 20Hz long dt -> 3 steps (new 25px MUST apply ONCE, not 3x!)
      const s3 = runFrame(0.05, 25);
      assert.equal(s3, 3);

      const totalPx = 20 + 10 + 25;
      const expectedYaw = startYaw - totalPx * MOUSE_POINTER_LOCK_YAW_RAD_PER_PX;
      const actualDelta = lp.yaw - startYaw;
      assert.ok(
        Math.abs(lp.yaw - expectedYaw) < 1e-5,
        `Expected yaw ${expectedYaw}, got ${lp.yaw} (actualDelta=${actualDelta}, expectedDelta=${expectedYaw - startYaw})`
      );
    } finally {
      ctrl.destroy();
    }
  });
});

test('MA-05: Camera orbit snaps 1:1 with zero drift/bounce after mouse turn and stays monotonic with pendingLookDelta', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 800);
  const cameraRig = { trauma: 0 };
  const floatingOrigin = {
    originX: 0,
    originY: 0,
    originZ: 0,
    worldToSceneVec: (p, out) => { out.set(p[0], p[1], p[2]); return out; },
    sceneToWorldVec: (v, out) => { out[0] = v.x; out[1] = v.y; out[2] = v.z; return out; },
  };
  const camCtrl = createCameraController({ camera, cameraRig, floatingOrigin });
  const matchState = { seed: 1337, enemies: [], landmarkColliders: [] };
  const lp = {
    id: 'p1',
    frameId: 'breaker',
    pos: [0, -25, 0],
    prevPos: [0, -25, 0],
    vel: [0, 0, 0],
    yaw: 0,
    pitch: 0,
    magLocked: false,
  };

  // Initial snap
  camCtrl.updateGameplayCamera(1 / 60, { matchState, lp, elapsedSec: 0, inTitleMode: false, userFov: 62, userScreenShake: 0 });

  // Sub-frame pending look delta shifts camera immediately (frame N)
  camCtrl.updateGameplayCamera(1 / 144, {
    matchState,
    lp,
    elapsedSec: 0.01,
    inTitleMode: false,
    userFov: 62,
    userScreenShake: 0,
    pendingLookDelta: { yaw: 0.35, pitch: 0.12 },
  });
  const camAfterPending = camera.position.clone();
  const rayAfterPending = camCtrl.getCameraState().unshakenAimRay.dir;

  // Next frame sim consumes the exact same delta into lp.yaw/lp.pitch and pendingLookDelta clears to 0
  lp.yaw = 0.35;
  lp.pitch = 0.12;
  camCtrl.updateGameplayCamera(1 / 60, {
    matchState,
    lp,
    elapsedSec: 0.026,
    inTitleMode: false,
    userFov: 62,
    userScreenShake: 0,
    pendingLookDelta: { yaw: 0, pitch: 0 },
  });
  const settledPos = camera.position.clone();
  const settledRay = camCtrl.getCameraState().unshakenAimRay.dir;

  assert.ok(camAfterPending.distanceTo(settledPos) < 1e-4, 'Transition from pendingLookDelta to consumed lp.yaw must have zero jump');
  assert.ok(Math.hypot(rayAfterPending[0] - settledRay[0], rayAfterPending[1] - settledRay[1], rayAfterPending[2] - settledRay[2]) < 1e-4);

  // Over 20 subsequent frames with no mouse movement, camera position must NOT drift or bounce
  let maxDrift = 0;
  for (let i = 0; i < 20; i++) {
    camCtrl.updateGameplayCamera(1 / 60, {
      matchState,
      lp,
      elapsedSec: 0.04 + i / 60,
      inTitleMode: false,
      userFov: 62,
      userScreenShake: 0,
      pendingLookDelta: { yaw: 0, pitch: 0 },
    });
    maxDrift = Math.max(maxDrift, camera.position.distanceTo(settledPos));
  }
  assert.ok(maxDrift < 1e-4, `Expected zero post-stop camera bounce/drift, got ${maxDrift}`);
});

test('MA-06: loadIronreefProfile / saveIronreefProfile persist continuous mouseSensitivity values and clamp extremes', () => {
  withMockDom(() => {
    for (const [input, expected] of [
      [0.10, 0.10],
      [0.35, 0.35],
      [1.00, 1.00],
      [1.30, 1.30],
      [2.50, 2.50],
      [0.01, 0.10],
      [9.00, 2.50],
      [NaN, 1.00],
    ]) {
      const p = loadIronreefProfile();
      p.mouseSensitivity = input;
      saveIronreefProfile(p);
      const reloaded = loadIronreefProfile();
      assert.equal(reloaded.mouseSensitivity, expected, `Expected ${input} -> ${expected}, got ${reloaded.mouseSensitivity}`);
    }
  });
});
