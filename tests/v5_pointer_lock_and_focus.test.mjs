// Ironreef v5.4.2 — Strict Cursor Pointer Lock, Raw Mouse Input, Focus-Loss Shield & Profile Migration Tests

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createInputController,
  requestGameplayPointerLock,
} from '../src/app/input_controller.mjs';
import {
  deriveLockShieldState,
  createV5PointerLockShield,
} from '../src/ui/v5_pointer_lock_shield.mjs';
import {
  loadIronreefProfile,
  saveIronreefProfile,
} from '../src/ui/ironreef_ui.mjs';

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

function withMockDom({ hasFocus = true, hidden = false, width = 1280, requestPointerLockImpl = null } = {}, fn) {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  let focusState = hasFocus;
  const winTarget = makeEventTarget();
  const docTarget = makeEventTarget();
  const canvasTarget = makeEventTarget();

  const canvas = Object.assign(canvasTarget, {
    requestPointerLock: requestPointerLockImpl || (() => Promise.resolve()),
  });

  const mockWindow = Object.assign(winTarget, {
    innerWidth: width,
    innerHeight: 720,
    matchMedia: () => ({ matches: false }),
    localStorage: (() => {
      const store = new Map();
      return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        clear: () => { store.clear(); },
      };
    })(),
  });

  const mockDocument = Object.assign(docTarget, {
    hidden,
    activeElement: null,
    pointerLockElement: null,
    hasFocus: () => focusState,
    exitPointerLock: () => { mockDocument.pointerLockElement = null; },
  });

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;

  const setFocus = (v) => { focusState = Boolean(v); };

  try {
    const res = fn({ mockWindow, mockDocument, canvas, setFocus });
    if (res && typeof res.then === 'function') {
      return res.finally(() => {
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
      });
    }
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    return res;
  } catch (err) {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    throw err;
  }
}

test('PL-01: deriveLockShieldState covers solo freeze, online live, locked, agent, mobile, opt-out & bypass', () => {
  // Solo unlocked -> shield active & simulation frozen
  assert.deepEqual(
    deriveLockShieldState({ isOnlineSession: false, isPointerLocked: false }),
    { active: true, freezeSim: true, onlineLive: false }
  );
  // Online unlocked -> shield active & simulation stays live
  assert.deepEqual(
    deriveLockShieldState({ isOnlineSession: true, isPointerLocked: false }),
    { active: true, freezeSim: false, onlineLive: true }
  );
  // Locked -> hidden
  assert.deepEqual(
    deriveLockShieldState({ isPointerLocked: true }),
    { active: false, freezeSim: false, onlineLive: false }
  );
  // Agent mode / mobile / opt-out / bypassed / title / paused / lookdev -> hidden
  for (const overrides of [
    { isAgentMode: true },
    { isMobile: true },
    { userPointerLock: false },
    { bypassed: true },
    { inTitleMode: true },
    { isPaused: true },
    { isLookDev: true },
  ]) {
    assert.equal(deriveLockShieldState(overrides).active, false, `Expected hidden for ${JSON.stringify(overrides)}`);
  }
});

test('PL-02: requestGameplayPointerLock tries unadjustedMovement, falls back on NotSupportedError/TypeError, and reports errors', async () => {
  await withMockDom({}, async ({ canvas }) => {
    const calls = [];
    canvas.requestPointerLock = (opts) => {
      calls.push(opts ?? 'PLAIN');
      if (opts && opts.unadjustedMovement) {
        const err = new Error('unadjustedMovement not supported');
        err.name = 'NotSupportedError';
        return Promise.reject(err);
      }
      return Promise.resolve();
    };
    const errors = [];
    const ok = requestGameplayPointerLock(canvas, {
      isAgentMode: false,
      userPointerLock: true,
      onError: (e) => errors.push(e),
    });
    assert.equal(ok, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(calls, [{ unadjustedMovement: true }, 'PLAIN']);
    assert.equal(errors.length, 0);

    // Synchronous TypeError fallback
    calls.length = 0;
    canvas.requestPointerLock = (opts) => {
      calls.push(opts ?? 'PLAIN');
      if (opts) throw new TypeError('Invalid argument');
      return Promise.resolve();
    };
    assert.equal(requestGameplayPointerLock(canvas, { isAgentMode: false, userPointerLock: true }), true);
    assert.deepEqual(calls, [{ unadjustedMovement: true }, 'PLAIN']);

    // Agent mode strictly bypasses
    calls.length = 0;
    assert.equal(requestGameplayPointerLock(canvas, { isAgentMode: true, userPointerLock: true }), false);
    assert.equal(calls.length, 0);

    // Error propagation when plain call also rejects with SecurityError
    canvas.requestPointerLock = () => {
      const err = new Error('Pointer lock blocked');
      err.name = 'SecurityError';
      return Promise.reject(err);
    };
    requestGameplayPointerLock(canvas, {
      isAgentMode: false,
      userPointerLock: true,
      onError: (e) => errors.push(e),
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(errors.length, 1);
    assert.equal(errors[0].reason, 'SecurityError');
  });
});

test('PL-03: blur and visibilitychange clear held keys/buttons and emit blur release', () => {
  withMockDom({}, ({ mockWindow, mockDocument, canvas }) => {
    const releases = [];
    const ctrl = createInputController({
      renderer: { domElement: canvas },
      audioStudio: { unlock() {} },
      isAgentMode: false,
      getFlags: () => ({ inTitleMode: false, isPaused: false, userPointerLock: true }),
      onPointerLockReleased: (info) => releases.push(info),
    });
    try {
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');
      mockWindow.dispatch('keydown', { code: 'KeyW', repeat: false });
      canvas.dispatch('pointerdown', { button: 0, pointerType: 'mouse', preventDefault() {} });

      // Blur clears held W and LMB immediately and emits blur reason
      mockWindow.dispatch('blur');
      const afterBlur = ctrl.readLocalControlInput(null, 0);
      assert.equal(afterBlur.surge, 0);
      assert.equal(afterBlur.firePrimary, false);
      assert.equal(releases.at(-1)?.reason, 'blur');

      // Re-hold KeyW and trigger hidden visibilitychange
      mockWindow.dispatch('keydown', { code: 'KeyW', repeat: false });
      mockDocument.hidden = true;
      mockDocument.dispatch('visibilitychange');
      const afterHide = ctrl.readLocalControlInput(null, 0);
      assert.equal(afterHide.surge, 0);
      assert.equal(releases.at(-1)?.reason, 'blur');
    } finally {
      ctrl.destroy();
    }
  });
});

test('PL-04: unlocked hover-aim is disabled, re-lock click does not fire/harpoon, and locked aim works', () => {
  withMockDom({}, ({ mockWindow, mockDocument, canvas }) => {
    let lockCalls = 0;
    canvas.requestPointerLock = () => {
      lockCalls++;
      return Promise.resolve();
    };
    const ctrl = createInputController({
      renderer: { domElement: canvas },
      audioStudio: { unlock() {} },
      isAgentMode: false,
      getFlags: () => ({ inTitleMode: false, isPaused: false, userPointerLock: true }),
    });
    try {
      // Hovering while unlocked must NOT rotate camera
      mockWindow.dispatch('pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
      mockWindow.dispatch('pointermove', { pointerType: 'mouse', clientX: 320, clientY: 220 });
      const hoverCtrl = ctrl.readLocalControlInput(null, 0);
      assert.equal(hoverCtrl.yawDirectDelta, 0);
      assert.equal(hoverCtrl.pitchDirectDelta, 0);

      // Clicking LMB or RMB while unlocked requests lock and NEVER fires primary/harpoon
      let prevented = 0;
      canvas.dispatch('pointerdown', { button: 0, pointerType: 'mouse', preventDefault() { prevented++; } });
      canvas.dispatch('pointerdown', { button: 2, pointerType: 'mouse', preventDefault() { prevented++; } });
      const relockCtrl = ctrl.readLocalControlInput(null, 0);
      assert.equal(lockCalls, 2);
      assert.equal(prevented, 2);
      assert.equal(relockCtrl.firePrimary, false);
      assert.equal(relockCtrl.fireHarpoon, false);

      // Once locked, movementX/movementY rotates directly
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');
      mockWindow.dispatch('pointermove', { pointerType: 'mouse', movementX: 50, movementY: -25 });
      const lockedCtrl = ctrl.readLocalControlInput(null, 0);
      assert.ok(lockedCtrl.yawDirectDelta < 0);
      assert.ok(lockedCtrl.pitchDirectDelta > 0);
    } finally {
      ctrl.destroy();
    }
  });
});

test('PL-05: ESC (focused unlock) vs Windows key / Alt-Tab (blurred unlock) and cooldown vs unsupported errors', async () => {
  await withMockDom({ hasFocus: true, hidden: false }, async ({ mockDocument, canvas, setFocus }) => {
    const releases = [];
    const errors = [];
    let rejectErr = null;
    canvas.requestPointerLock = () => (rejectErr ? Promise.reject(rejectErr) : Promise.resolve());

    const ctrl = createInputController({
      renderer: { domElement: canvas },
      audioStudio: { unlock() {} },
      isAgentMode: false,
      getFlags: () => ({ inTitleMode: false, isPaused: false, userPointerLock: true }),
      onPointerLockReleased: (info) => releases.push(info),
      onPointerLockError: (info) => errors.push(info),
    });
    try {
      // Unsupported SecurityError before any unlock -> isUnsupported: true, isCooldown: false
      rejectErr = Object.assign(new Error('blocked'), { name: 'SecurityError' });
      ctrl.requestGameplayPointerLock();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(errors.length, 1);
      assert.equal(errors[0].isCooldown, false);
      assert.equal(errors[0].isUnsupported, true);

      // Lock then unlock while window stays focused -> 'escape'
      rejectErr = null;
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');
      setFocus(true);
      mockDocument.pointerLockElement = null;
      mockDocument.dispatch('pointerlockchange');
      await new Promise((r) => setTimeout(r, 70));
      assert.equal(releases.at(-1)?.reason, 'escape');

      // Immediate re-lock SecurityError within 1.6s of unlock -> isCooldown: true
      rejectErr = Object.assign(new Error('cooldown'), { name: 'SecurityError' });
      ctrl.requestGameplayPointerLock();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(errors.at(-1)?.isCooldown, true);
      assert.equal(errors.at(-1)?.isUnsupported, false);

      // Lock then unlock while window loses focus -> 'blur'
      rejectErr = null;
      mockDocument.pointerLockElement = canvas;
      mockDocument.dispatch('pointerlockchange');
      setFocus(false);
      mockDocument.pointerLockElement = null;
      mockDocument.dispatch('pointerlockchange');
      assert.equal(releases.at(-1)?.reason, 'blur');
    } finally {
      ctrl.destroy();
    }
  });
});

test('PL-06: loadIronreefProfile migrates legacy pointerLock: false once, then respects explicit opt-out', () => {
  withMockDom({}, ({ mockWindow }) => {
    const rawLegacy = JSON.stringify({
      salvageBank: 60657,
      pointerLock: false,
    });
    mockWindow.localStorage.setItem('ironreef_profile_v1', rawLegacy);

    const migrated = loadIronreefProfile();
    assert.equal(migrated.salvageBank, 60657);
    assert.equal(migrated.pointerLock, true);
    assert.equal(migrated.pointerLockMigratedV5, true);

    // After migration flag is set, explicit user toggle OFF persists
    saveIronreefProfile({ ...migrated, pointerLock: false });
    const optedOut = loadIronreefProfile();
    assert.equal(optedOut.pointerLock, false);
    assert.equal(optedOut.pointerLockMigratedV5, true);
  });
});

test('PL-07: headless createV5PointerLockShield tracks visibility and mode cleanly', () => {
  const prevDoc = globalThis.document;
  globalThis.document = undefined;
  try {
    const shield = createV5PointerLockShield({ rootEl: null });
    assert.equal(shield.isVisible(), false);
    shield.sync({ active: true, onlineLive: false, mode: 'cooldown' });
    assert.equal(shield.isVisible(), true);
    assert.equal(shield.getMode(), 'cooldown');
    shield.sync({ active: false });
    assert.equal(shield.isVisible(), false);
  } finally {
    globalThis.document = prevDoc;
  }
});
