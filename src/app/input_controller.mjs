// Ironreef: Unified KB/M, Default Desktop Pointer Lock, HTML5 Dual-Stick Gamepad + Rumble & Touch Input Controller.
// v4.0 adds seamless Default Pointer Lock with clean Esc release, 1:1 direct mouse yaw/pitch steering,
// [H] Mission Guidance toggle, and live gun-barrel convergence (aimWorldPoint / muzzleWorldHint).

import {
  DEFAULT_KEYBINDS,
  detectControllerFamily,
  loadKeybinds,
  saveKeybinds,
} from './keybinds.mjs';

let _activePointerLockRequester = null;

function isMobileOrCoarseViewport() {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth <= 640) return true;
  return Boolean(typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
}

/**
 * Request gameplay Pointer Lock for desktop mouse users.
 * Strictly bypassed in `?agent=1` automation mode and mobile/coarse viewports.
 */
export function requestGameplayPointerLock(
  targetEl = null,
  { isAgentMode = false, userPointerLock = true, onError = null } = {}
) {
  if (!targetEl && typeof _activePointerLockRequester === 'function') {
    return _activePointerLockRequester();
  }
  if (isAgentMode || !userPointerLock || isMobileOrCoarseViewport()) return false;
  if (typeof document === 'undefined' || !targetEl || typeof targetEl.requestPointerLock !== 'function') {
    onError?.({ reason: 'unsupported', isNotSupported: true, isCooldown: false, isUnsupported: true });
    return false;
  }
  if (document.pointerLockElement === targetEl) return true;
  const reportError = (err) => {
    const name = String(err?.name || '');
    const msg = String(err?.message || '');
    const isNotSupported = name === 'NotSupportedError' || /not supported/i.test(msg);
    onError?.({ reason: name || 'pointerlockerror', error: err, isNotSupported });
  };
  const callPlain = () => {
    try {
      const p2 = targetEl.requestPointerLock();
      if (p2 && typeof p2.catch === 'function') p2.catch((err2) => reportError(err2));
      return true;
    } catch (err2) {
      reportError(err2);
      return false;
    }
  };
  try {
    const p = targetEl.requestPointerLock({ unadjustedMovement: true });
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        const name = String(err?.name || '');
        if (name === 'NotSupportedError' || name === 'TypeError') {
          callPlain();
        } else {
          reportError(err);
        }
      });
    }
    return true;
  } catch (err) {
    const name = String(err?.name || '');
    if (name === 'NotSupportedError' || name === 'TypeError') {
      return callPlain();
    }
    reportError(err);
    return false;
  }
}

export function createInputController({
  renderer,
  audioStudio,
  isAgentMode = false,
  getFlags = () => ({}),
  onCycleMood = () => {},
  onQuickPingToggle = () => {},
  onQuickPingSelect = () => {},
  onAugmentQuickPick = () => {},
  onToggleGuidance = () => {},
  onToggleShoulder = () => {},
  onControllerDisconnected = () => {},
  onPointerLockReleased = () => {},
  onPointerLockChange = () => {},
  onPointerLockError = () => {},
  getAimWorldPoint = null,
  getMuzzleWorldHint = null,
} = {}) {
  const keys = new Set();
  let keybinds = loadKeybinds();
  let activeInputDevice = isMobileOrCoarseViewport() ? 'touch' : 'kbm';
  const callbacks = {
    onToggleGuidance,
    onToggleShoulder,
    onControllerDisconnected,
    onPointerLockReleased,
    onPointerLockChange,
    onPointerLockError,
  };
  const onGamepadDisconnected = () => {
    const flags = getFlags();
    if (!flags.inTitleMode && !flags.isPaused) {
      callbacks.onControllerDisconnected?.();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('gamepaddisconnected', onGamepadDisconnected);
  }
  const aimProviders = {
    getAimWorldPoint,
    getMuzzleWorldHint,
  };
  const mouseState = {
    downLeft: false,
    downRight: false,
    downMiddle: false,
    yawAccum: 0,
    pitchAccum: 0,
    yawDirectAccum: 0,
    pitchDirectAccum: 0,
    dragging: false,
    hasHover: false,
    lastX: 0,
    lastY: 0,
  };
  let wasPointerLocked = false;
  let lastUnlockMs = 0;
  let lastBlurMs = 0;
  let lastErrorEmitMs = 0;
  let pendingUnlockTimer = null;

  let oneShotBoost = false;
  let oneShotSonar = false;
  let oneShotTorpedo = false;
  let oneShotHarpoon = false;
  let oneShotInteract = false;
  let oneShotReleaseTether = false;
  let oneShotFloodlight = false;
  let oneShotParry = false;
  let oneShotOverdrive = false;
  let magLockToggled = false;
  let queuedAugmentPick = null;
  let queuedQuickPing = null;
  let lastLbTapMs = 0;
  // v3 Dive-Bell [F] tap = 'auto' (smart Bank/Descend), hold >= DIVE_BELL_HOLD_MS = 'descend', [B] = explicit 'bank'
  const DIVE_BELL_HOLD_MS = 400;
  let interactHeldSinceMs = null;
  let interactLongFired = false;
  let queuedDiveBellAction = null;

  const prevGamepadButtons = new Set();
  const prevTouchState = { parry: false, overdrive: false, magLock: false, ping: false };

  function triggerGamepadRumble(strong = 0.45, weak = 0.25, durationMs = 140) {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const shake = getFlags().userScreenShake ?? 1.0;
    if (shake <= 0.01) return;
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad) continue;
        if (pad.vibrationActuator && typeof pad.vibrationActuator.playEffect === 'function') {
          pad.vibrationActuator
            .playEffect('dual-rumble', {
              startDelay: 0,
              duration: durationMs,
              strongMagnitude: Math.min(1, strong * shake),
              weakMagnitude: Math.min(1, weak * shake),
            })
            .catch(() => {});
        }
      }
    } catch (_) {}
  }

  function pollGamepadInput() {
    const out = {
      surge: 0,
      strafe: 0,
      heave: 0,
      yawDelta: 0,
      pitchDelta: 0,
      boost: false,
      firePrimary: false,
      fireHarpoon: false,
      reelIn: false,
      fireTorpedo: false,
      fireSonar: false,
      interactBeacon: false,
      parry: false,
      overdrive: false,
      toggleMagLock: false,
      pingType: null,
    };
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return out;
    try {
      const pads = navigator.getGamepads();
      const pad = Array.from(pads || []).find((p) => p && p.connected);
      if (!pad) return out;
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      const axes = pad.axes || [];
      const btns = pad.buttons || [];
      if (axes.some((a) => Math.abs(a) > 0.18) || btns.some((b) => b && (b.pressed || b.value > 0.4))) {
        activeInputDevice = detectControllerFamily(pad.id);
      }
      const pressed = (idx) => !!(btns[idx] && (btns[idx].pressed || btns[idx].value > 0.35));
      const edgePressed = (idx) => {
        const down = pressed(idx);
        const key = `b_${idx}`;
        const was = prevGamepadButtons.has(key);
        if (down) prevGamepadButtons.add(key);
        else prevGamepadButtons.delete(key);
        return down && !was;
      };

      const flags = getFlags();
      const sens = Number(flags.userMouseSensitivity) || 1.0;
      const pitchSign = flags.userInvertPitch ? -1 : 1;

      out.strafe = dz(axes[0] || 0);
      out.surge = -dz(axes[1] || 0);
      out.yawDelta = -dz(axes[2] || 0) * 1.15 * sens;
      out.pitchDelta = -dz(axes[3] || 0) * 0.95 * sens * pitchSign;
      out.heave = (pressed(3) ? 1 : 0) - (pressed(1) ? 1 : 0);
      out.boost = edgePressed(0); // A
      out.interactBeacon = pressed(2); // X

      const lbEdge = edgePressed(4); // LB / L1
      const rbEdge = edgePressed(5); // RB / R1
      const lbDown = pressed(4);
      const rbDown = pressed(5);
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if ((lbDown && rbDown) && (lbEdge || rbEdge)) {
        out.parry = true;
      } else {
        if (lbEdge) {
          if (nowMs - lastLbTapMs <= 260) {
            out.parry = true;
            lastLbTapMs = 0;
          } else {
            lastLbTapMs = nowMs;
            out.fireSonar = true;
          }
        }
        if (rbEdge) out.fireTorpedo = true;
      }

      out.fireHarpoon = edgePressed(6); // LT
      out.reelIn = pressed(6);
      out.firePrimary = pressed(7); // RT
      out.toggleMagLock = edgePressed(10); // L3
      out.overdrive = edgePressed(11); // R3

      // D-Pad 4-way Tactical Quick-Ping
      if (edgePressed(12)) out.pingType = 'attack';
      else if (edgePressed(15)) out.pingType = 'relic';
      else if (edgePressed(13)) out.pingType = 'regroup';
      else if (edgePressed(14)) out.pingType = 'extract';
    } catch (_) {}
    return out;
  }

  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const code = e.code;
    const isRepeat = !!e.repeat;
    keys.add(code);
    activeInputDevice = 'kbm';

    if (code === keybinds.shoulderSwap && !isRepeat) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused && !flags.onboardingActive) {
        e.preventDefault();
        callbacks.onToggleShoulder?.();
      }
    }
    if (code === keybinds.boost || code === 'ShiftLeft' || code === 'ShiftRight') {
      oneShotBoost = true;
      magLockToggled = false;
    }
    if (code === keybinds.sonar) oneShotSonar = true;
    if (code === keybinds.torpedo) oneShotTorpedo = true;
    if (code === keybinds.interact) oneShotInteract = true;
    if (code === 'KeyR') oneShotReleaseTether = true;
    if (code === keybinds.floodlight) oneShotFloodlight = true;
    if (code === keybinds.parry && !isRepeat) oneShotParry = true;
    if (code === keybinds.overdrive && !isRepeat) oneShotOverdrive = true;
    if (code === keybinds.magLock && !isRepeat) magLockToggled = !magLockToggled;
    if (code === keybinds.bankBell && !isRepeat) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused && flags.nearDiveBell) queuedDiveBellAction = 'bank';
    }
    if (code === keybinds.ping && !isRepeat) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused) onQuickPingToggle();
    }
    if (code === keybinds.guidance && !isRepeat) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused) callbacks.onToggleGuidance?.();
    }
    if (!isRepeat && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4')) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused) {
        const idx = Number(code.slice(-1)) - 1;
        if (flags.pingWheelOpen) {
          const pingMap = ['attack', 'relic', 'regroup', 'extract'];
          if (pingMap[idx]) {
            queuedQuickPing = { type: pingMap[idx] };
            onQuickPingSelect(pingMap[idx]);
          }
        } else if (idx <= 2) {
          const handled = onAugmentQuickPick(idx);
          if (handled) queuedAugmentPick = idx;
        }
      }
    }
    if (code === keybinds.moodCycle && !isRepeat) onCycleMood();
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  const getNowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function clearAllHeldInputs() {
    keys.clear();
    mouseState.downLeft = false;
    mouseState.downRight = false;
    mouseState.downMiddle = false;
    mouseState.dragging = false;
    mouseState.hasHover = false;
    mouseState.yawAccum = 0;
    mouseState.pitchAccum = 0;
    mouseState.yawDirectAccum = 0;
    mouseState.pitchDirectAccum = 0;
    oneShotBoost = false;
    oneShotSonar = false;
    oneShotTorpedo = false;
    oneShotHarpoon = false;
    oneShotInteract = false;
    oneShotReleaseTether = false;
    oneShotFloodlight = false;
    oneShotParry = false;
    oneShotOverdrive = false;
    interactHeldSinceMs = null;
    interactLongFired = false;
  }

  function emitPointerLockError({ reason = 'pointerlockerror', isNotSupported = false } = {}) {
    const now = getNowMs();
    if (lastErrorEmitMs > 0 && now - lastErrorEmitMs < 60) return;
    lastErrorEmitMs = now;
    const isCooldown = !isNotSupported && lastUnlockMs > 0 && (now - lastUnlockMs) < 1600;
    const isUnsupported = Boolean(isNotSupported || (!isCooldown && reason === 'SecurityError'));
    callbacks.onPointerLockError?.({ reason, isCooldown, isUnsupported });
  }

  function isBlurOrHidden(now = getNowMs()) {
    const docBlurred =
      typeof document !== 'undefined' &&
      (Boolean(document.hidden) || (typeof document.hasFocus === 'function' && !document.hasFocus()));
    return docBlurred || (lastBlurMs > 0 && now - lastBlurMs < 180);
  }

  function requestLocalPointerLock() {
    if (isAgentMode) return false;
    const flags = getFlags();
    return requestGameplayPointerLock(renderer?.domElement, {
      isAgentMode,
      userPointerLock: flags.userPointerLock !== false,
      onError: ({ reason, isNotSupported } = {}) => emitPointerLockError({ reason, isNotSupported }),
    });
  }

  function exitLocalPointerLock() {
    if (typeof document !== 'undefined' && document.pointerLockElement === renderer?.domElement) {
      try { document.exitPointerLock?.(); } catch (_) {}
    }
  }

  function isPointerLocked() {
    return typeof document !== 'undefined' && document.pointerLockElement === renderer?.domElement;
  }

  _activePointerLockRequester = requestLocalPointerLock;

  const onDocumentPointerLockChange = () => {
    if (pendingUnlockTimer !== null) {
      clearTimeout(pendingUnlockTimer);
      pendingUnlockTimer = null;
    }
    const now = getNowMs();
    const locked = isPointerLocked();
    if (locked) {
      mouseState.yawAccum = 0;
      mouseState.pitchAccum = 0;
      mouseState.yawDirectAccum = 0;
      mouseState.pitchDirectAccum = 0;
      mouseState.hasHover = false;
      callbacks.onPointerLockChange?.(true);
      wasPointerLocked = true;
      return;
    }
    lastUnlockMs = now;
    clearAllHeldInputs();
    callbacks.onPointerLockChange?.(false);
    if (wasPointerLocked && !isAgentMode) {
      const flags = getFlags();
      if (!flags.inTitleMode && !flags.isPaused) {
        if (isBlurOrHidden(now)) {
          callbacks.onPointerLockReleased?.({ reason: 'blur' });
        } else {
          pendingUnlockTimer = setTimeout(() => {
            pendingUnlockTimer = null;
            const f2 = getFlags();
            if (isPointerLocked() || f2.inTitleMode || f2.isPaused) return;
            const blurred = isBlurOrHidden(getNowMs());
            callbacks.onPointerLockReleased?.({ reason: blurred ? 'blur' : 'escape' });
          }, 45);
        }
      }
    }
    wasPointerLocked = false;
  };

  const onDocumentPointerLockError = () => {
    if (isAgentMode) return;
    const flags = getFlags();
    if (flags.inTitleMode || flags.isPaused) return;
    emitPointerLockError({ reason: 'pointerlockerror', isNotSupported: false });
  };

  const onWindowBlur = () => {
    lastBlurMs = getNowMs();
    clearAllHeldInputs();
    if (isAgentMode || isMobileOrCoarseViewport()) return;
    const flags = getFlags();
    if (!flags.inTitleMode && !flags.isPaused && flags.userPointerLock !== false) {
      callbacks.onPointerLockReleased?.({ reason: 'blur' });
    }
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined' || !document.hidden) return;
    lastBlurMs = getNowMs();
    clearAllHeldInputs();
    if (isAgentMode || isMobileOrCoarseViewport()) return;
    const flags = getFlags();
    if (!flags.inTitleMode && !flags.isPaused && flags.userPointerLock !== false) {
      callbacks.onPointerLockReleased?.({ reason: 'blur' });
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('blur', onWindowBlur);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerlockchange', onDocumentPointerLockChange);
    document.addEventListener('pointerlockerror', onDocumentPointerLockError);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  renderer.domElement.addEventListener('pointerdown', (e) => {
    audioStudio.unlock();
    const flags = getFlags();
    if (flags.inTitleMode || flags.isPaused) return;
    // Engage seamless desktop Pointer Lock on canvas click during active play — consume the re-lock click (never shoot/harpoon!)
    if (
      !isAgentMode &&
      flags.userPointerLock !== false &&
      !isMobileOrCoarseViewport() &&
      !isPointerLocked() &&
      e.pointerType === 'mouse'
    ) {
      e.preventDefault();
      requestLocalPointerLock();
      return;
    }
    if (e.button === 0) {
      mouseState.downLeft = true;
      mouseState.dragging = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
    } else if (e.button === 1) {
      e.preventDefault();
      mouseState.downMiddle = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      onQuickPingToggle();
    } else if (e.button === 2) {
      mouseState.downRight = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      oneShotHarpoon = true;
    } else if (e.button === 3) {
      e.preventDefault();
      oneShotParry = true;
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.button === 0) {
      mouseState.downLeft = false;
      mouseState.dragging = false;
    } else if (e.button === 1) {
      mouseState.downMiddle = false;
    } else if (e.button === 2) {
      mouseState.downRight = false;
    }
  });

  window.addEventListener('pointermove', (e) => {
    const flags = getFlags();
    if (flags.inTitleMode || flags.isPaused) return;
    const sens = Number(flags.userMouseSensitivity) || 1.0;
    const pitchSign = flags.userInvertPitch ? -1 : 1;

    if (isPointerLocked()) {
      const mx = Math.max(-220, Math.min(220, e.movementX || 0));
      const my = Math.max(-220, Math.min(220, e.movementY || 0));
      mouseState.yawDirectAccum -= mx * 0.0028 * sens;
      mouseState.pitchDirectAccum -= my * 0.0024 * sens * pitchSign;
    } else if (
      (flags.userPointerLock === false || isAgentMode || isMobileOrCoarseViewport()) &&
      (mouseState.dragging || mouseState.downMiddle || mouseState.downRight)
    ) {
      const dx = e.clientX - mouseState.lastX;
      const dy = e.clientY - mouseState.lastY;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      mouseState.yawDirectAccum -= dx * 0.0036 * sens;
      mouseState.pitchDirectAccum -= dy * 0.0030 * sens * pitchSign;
    }
  });

  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function readLocalControlInput(ui, elapsedSec = 0, demo = { timer: 0, type: null }) {
    const touch = ui?.getTouchControlState() || {};
    const pad = pollGamepadInput();
    const flags = getFlags();
    const pitchSign = flags.userInvertPitch ? -1 : 1;

    // Edge-detect mobile v2 action taps
    const touchParryEdge = !!touch.parry && !prevTouchState.parry;
    const touchOverdriveEdge = !!touch.overdrive && !prevTouchState.overdrive;
    const touchMagLockEdge = !!touch.magLock && !prevTouchState.magLock;
    const touchPingEdge = !!touch.ping && !prevTouchState.ping;
    prevTouchState.parry = !!touch.parry;
    prevTouchState.overdrive = !!touch.overdrive;
    prevTouchState.magLock = !!touch.magLock;
    prevTouchState.ping = !!touch.ping;

    if (pad.toggleMagLock || touchMagLockEdge) magLockToggled = !magLockToggled;
    if (touchPingEdge) onQuickPingToggle();
    if (pad.pingType) {
      queuedQuickPing = { type: pad.pingType };
      onQuickPingSelect(pad.pingType);
    }

    let surge = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let heave = (keys.has('Space') ? 1 : 0) - (keys.has('ControlLeft') || keys.has('KeyC') ? 1 : 0);
    let yawDelta = (keys.has('ArrowLeft') ? 0.85 : 0) - (keys.has('ArrowRight') ? 0.85 : 0);
    let pitchDelta = ((keys.has('ArrowUp') ? 0.7 : 0) - (keys.has('ArrowDown') ? 0.7 : 0)) * pitchSign;

    if (Math.abs(pad.surge) > 0.02) surge = pad.surge;
    if (Math.abs(pad.strafe) > 0.02) strafe = pad.strafe;
    if (Math.abs(pad.heave) > 0.02) heave = pad.heave;
    if (Math.abs(pad.yawDelta) > 0.02) yawDelta += pad.yawDelta;
    if (Math.abs(pad.pitchDelta) > 0.02) pitchDelta += pad.pitchDelta;

    if (Math.abs(touch.surge || 0) > 0.05) surge = touch.surge;
    if (Math.abs(touch.strafe || 0) > 0.05) strafe = touch.strafe;
    if (Math.abs(touch.heave || 0) > 0.05) heave = touch.heave;
    if (Math.abs(touch.yawDelta || 0) > 0.02) yawDelta += touch.yawDelta;
    if (Math.abs(touch.pitchDelta || 0) > 0.02) pitchDelta += touch.pitchDelta;

    yawDelta += mouseState.yawAccum * 16.0;
    pitchDelta += mouseState.pitchAccum * 16.0;
    mouseState.yawAccum = 0;
    mouseState.pitchAccum = 0;

    const yawDirectDelta = Math.max(-0.55, Math.min(0.55, mouseState.yawDirectAccum));
    const pitchDirectDelta = Math.max(-0.55, Math.min(0.55, mouseState.pitchDirectAccum));
    mouseState.yawDirectAccum = 0;
    mouseState.pitchDirectAccum = 0;

    if (demo && demo.timer > 0) {
      if (demo.type === 'move_and_jump') {
        surge = 1.0;
        heave = 0.45;
        yawDelta = 0.55;
        oneShotBoost = true;
      } else if (demo.type === 'heavy_attack_or_special') {
        surge = 0.85;
        strafe = 0.65;
        oneShotHarpoon = true;
        oneShotTorpedo = true;
        oneShotSonar = true;
        oneShotParry = true;
      } else if (demo.type === 'combo_showcase') {
        surge = 1.0;
        yawDelta = Math.sin(elapsedSec * 2.5) * 0.6;
        oneShotBoost = demo.timer > 1.25;
        oneShotSonar = demo.timer > 1.3;
        oneShotParry = demo.timer > 0.9 && demo.timer < 0.98;
      }
    }

    const boostNow = oneShotBoost || !!touch.boost || pad.boost;
    if (boostNow) magLockToggled = false;

    // v3 Dive-Bell gate: suppress continuous interactBeacon spam near a bell; resolve tap vs hold instead
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const interactHeld = keys.has('KeyF') || !!touch.interact || pad.interactBeacon;
    let diveBellAction = queuedDiveBellAction;
    let interactBeacon = oneShotInteract || interactHeld;
    if (flags.nearDiveBell && !flags.inTitleMode) {
      interactBeacon = false;
      if ((oneShotInteract || interactHeld) && interactHeldSinceMs === null) {
        interactHeldSinceMs = nowMs;
        interactLongFired = false;
      }
      if (interactHeldSinceMs !== null) {
        if (interactHeld) {
          if (!interactLongFired && nowMs - interactHeldSinceMs >= DIVE_BELL_HOLD_MS) {
            diveBellAction = 'descend';
            interactLongFired = true;
          }
        } else {
          if (!interactLongFired) diveBellAction = diveBellAction || 'auto';
          interactHeldSinceMs = null;
        }
      }
    } else {
      interactHeldSinceMs = null;
      interactLongFired = false;
    }

    const firePrimaryNow =
      mouseState.downLeft || keys.has('KeyJ') || !!touch.firePrimary || pad.firePrimary || (demo?.timer || 0) > 0;
    // Core-6 contextual Mag-Lock: auto-plant ONLY when firing still with <= 3.5m seabed clearance (never mid-water!)
    const nearSeabedForAutoLock = Number.isFinite(flags.seabedClearanceM)
      ? flags.seabedClearanceM <= 3.5
      : Boolean(flags.isGroundedNearSeabed);
    const contextualMagLock = Boolean(
      flags.canMagLock && nearSeabedForAutoLock && firePrimaryNow && !boostNow &&
      Math.abs(surge) < 0.12 && Math.abs(strafe) < 0.12 && Math.abs(heave) < 0.12
    );

    const rawAimPoint = typeof aimProviders.getAimWorldPoint === 'function' ? aimProviders.getAimWorldPoint() : null;
    const aimWorldPoint =
      Array.isArray(rawAimPoint) && rawAimPoint.length >= 3 && rawAimPoint.every(Number.isFinite)
        ? [rawAimPoint[0], rawAimPoint[1], rawAimPoint[2]]
        : null;
    const muzzleWorldHint = typeof aimProviders.getMuzzleWorldHint === 'function' ? aimProviders.getMuzzleWorldHint() : null;

    const ctrl = {
      surge: Math.max(-1, Math.min(1, surge)),
      strafe: Math.max(-1, Math.min(1, strafe)),
      heave: Math.max(-1, Math.min(1, heave)),
      yawDelta: Math.max(-1.4, Math.min(1.4, yawDelta)),
      pitchDelta: Math.max(-1.4, Math.min(1.4, pitchDelta)),
      yawDirectDelta,
      pitchDirectDelta,
      aimWorldPoint,
      muzzleWorldHint: muzzleWorldHint || null,
      boost: boostNow,
      firePrimary: firePrimaryNow,
      fireHarpoon: oneShotHarpoon || !!touch.fireHarpoon || pad.fireHarpoon,
      reelIn: mouseState.downRight || !!touch.fireHarpoon || pad.reelIn,
      releaseTether: oneShotReleaseTether,
      fireTorpedo: oneShotTorpedo || !!touch.fireTorpedo || pad.fireTorpedo,
      fireSonar: oneShotSonar || !!touch.fireSonar || pad.fireSonar,
      interactBeacon,
      toggleFloodlight: oneShotFloodlight,
      parry: oneShotParry || pad.parry || touchParryEdge,
      magLock: magLockToggled || keys.has('KeyZ'),
      contextualMagLock,
      overdrive: oneShotOverdrive || pad.overdrive || touchOverdriveEdge,
      chooseAugment: queuedAugmentPick,
      ping: queuedQuickPing,
      diveBellAction: diveBellAction || null,
    };

    oneShotBoost = false;
    oneShotSonar = false;
    oneShotTorpedo = false;
    oneShotHarpoon = false;
    oneShotInteract = false;
    oneShotReleaseTether = false;
    oneShotFloodlight = false;
    oneShotParry = false;
    oneShotOverdrive = false;
    queuedAugmentPick = null;
    queuedQuickPing = null;
    queuedDiveBellAction = null;
    return ctrl;
  }

  return {
    readLocalControlInput,
    triggerGamepadRumble,
    requestGameplayPointerLock: requestLocalPointerLock,
    exitGameplayPointerLock: exitLocalPointerLock,
    isPointerLocked,
    clearHeldInputs: clearAllHeldInputs,
    setAimProviders: ({ getAimWorldPoint: gAim, getMuzzleWorldHint: gMuzzle } = {}) => {
      if (gAim !== undefined) aimProviders.getAimWorldPoint = gAim;
      if (gMuzzle !== undefined) aimProviders.getMuzzleWorldHint = gMuzzle;
    },
    setCallbacks: ({
      onToggleGuidance: onGuide,
      onToggleShoulder: onShld,
      onControllerDisconnected: onPadDisc,
      onPointerLockReleased: onRel,
      onPointerLockChange: onChg,
      onPointerLockError: onErr,
    } = {}) => {
      if (typeof onGuide === 'function') callbacks.onToggleGuidance = onGuide;
      if (typeof onShld === 'function') callbacks.onToggleShoulder = onShld;
      if (typeof onPadDisc === 'function') callbacks.onControllerDisconnected = onPadDisc;
      if (typeof onRel === 'function') callbacks.onPointerLockReleased = onRel;
      if (typeof onChg === 'function') callbacks.onPointerLockChange = onChg;
      if (typeof onErr === 'function') callbacks.onPointerLockError = onErr;
    },
    getKeybinds: () => ({ ...keybinds }),
    setKeybind: (action, code) => {
      if (action in DEFAULT_KEYBINDS && typeof code === 'string' && code.length > 0) {
        keybinds[action] = code;
        saveKeybinds(keybinds);
      }
      return { ...keybinds };
    },
    resetKeybinds: () => {
      keybinds = { ...DEFAULT_KEYBINDS };
      saveKeybinds(keybinds);
      return { ...keybinds };
    },
    getActiveInputDevice: () => activeInputDevice,
    queueAugmentPick: (idxOrId) => { queuedAugmentPick = idxOrId; },
    queueQuickPing: (pingObj) => { queuedQuickPing = pingObj; },
    queueDiveBellAction: (action) => { queuedDiveBellAction = action || null; },
    getDiveBellHoldProgress: () =>
      interactHeldSinceMs === null || interactLongFired
        ? 0
        : Math.min(1, ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - interactHeldSinceMs) / DIVE_BELL_HOLD_MS),
    resetToggles: () => {
      magLockToggled = false;
      queuedAugmentPick = null;
      queuedQuickPing = null;
      queuedDiveBellAction = null;
      interactHeldSinceMs = null;
      interactLongFired = false;
      mouseState.yawAccum = 0;
      mouseState.pitchAccum = 0;
      mouseState.yawDirectAccum = 0;
      mouseState.pitchDirectAccum = 0;
    },
    destroy: () => {
      if (pendingUnlockTimer !== null) {
        clearTimeout(pendingUnlockTimer);
        pendingUnlockTimer = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
        window.removeEventListener('blur', onWindowBlur);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('pointerlockchange', onDocumentPointerLockChange);
        document.removeEventListener('pointerlockerror', onDocumentPointerLockError);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (_activePointerLockRequester === requestLocalPointerLock) {
        _activePointerLockRequester = null;
      }
    },
  };
}
