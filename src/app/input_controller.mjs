// Ironreef: Unified Desktop KB/M, Pointer Lock & HTML5 Dual-Stick Gamepad + Rumble Input Controller.
// v7.0 removes all mobile/touch paths in favor of precision desktop steering and gun-barrel convergence.

import {
  DEFAULT_KEYBINDS,
  detectControllerFamily,
  loadKeybinds,
  saveKeybinds,
} from './keybinds.mjs';

export const MIN_MOUSE_SENSITIVITY = 0.10;
export const MAX_MOUSE_SENSITIVITY = 2.50;
export const MOUSE_POINTER_LOCK_YAW_RAD_PER_PX = 0.00115;
export const MOUSE_POINTER_LOCK_PITCH_RAD_PER_PX = 0.00105;
export const MOUSE_DRAG_YAW_RAD_PER_PX = 0.0016;
export const MOUSE_DRAG_PITCH_RAD_PER_PX = 0.0014;

export function clampMouseSensitivity(raw, fallback = 1.0) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const clamped = Math.max(MIN_MOUSE_SENSITIVITY, Math.min(MAX_MOUSE_SENSITIVITY, n));
  return Math.round(clamped * 20) / 20;
}

export function filterPointerLockDelta(rawX, rawY, filterState, nowMs) {
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
    return { dx: 0, dy: 0, rejected: true };
  }
  if (rawX === 0 && rawY === 0) {
    return { dx: 0, dy: 0, rejected: false };
  }
  const mag = Math.hypot(rawX, rawY);
  const sinceLockMs = nowMs - (filterState.lastLockAcquiredMs ?? -1e9);
  const dtMs = nowMs - (filterState.lastMoveTimeMs ?? -1e9);

  // Post-lock warp guard: reject Chromium cursor-to-center teleport spikes
  if (sinceLockMs >= 0 && sinceLockMs < 80 && mag > 120) {
    return { dx: 0, dy: 0, rejected: true };
  }
  // Hard teleport spike guard
  if (Math.abs(rawX) > 260 || Math.abs(rawY) > 260) {
    return { dx: 0, dy: 0, rejected: true };
  }
  // Isolated recenter-glitch guard
  const decayedRecent = dtMs > 0 && dtMs < 250
    ? (filterState.recentMoveMag || 0) * Math.exp(-dtMs / 45)
    : 0;
  if (mag > 130 && decayedRecent < 25 && dtMs >= 0 && dtMs < 40) {
    return { dx: 0, dy: 0, rejected: true };
  }

  const dx = Math.max(-110, Math.min(110, rawX));
  const dy = Math.max(-110, Math.min(110, rawY));
  filterState.recentMoveMag = decayedRecent * 0.55 + Math.hypot(dx, dy) * 0.45;
  filterState.lastMoveTimeMs = nowMs;
  return { dx, dy, rejected: false };
}

let _activePointerLockRequester = null;

/**
 * Request gameplay Pointer Lock for desktop mouse users.
 * Strictly bypassed in `?agent=1` automation mode.
 */
export function requestGameplayPointerLock(
  targetEl = null,
  { isAgentMode = false, userPointerLock = true, onError = null } = {}
) {
  if (!targetEl && typeof _activePointerLockRequester === 'function') {
    return _activePointerLockRequester();
  }
  if (isAgentMode || !userPointerLock) return false;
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
  getPointerFlags = null,
  onCycleMood = () => {},
  onQuickPingToggle = () => {},
  onQuickPingSelect = () => {},
  onAugmentQuickPick = () => {},
  onToggleGuidance = () => {},
  onToggleShoulder = () => {},
  onToggleCommandDeck = () => {},
  onControllerDisconnected = () => {},
  onPointerLockReleased = () => {},
  onPointerLockChange = () => {},
  onPointerLockError = () => {},
  getAimWorldPoint = null,
  getAimRay = null,
  getMuzzleWorldHint = null,
} = {}) {
  const keys = new Set();
  let keysLocked = false;
  let glyphOverride = null;
  let lastDeviceSwitchMs = 0;
  let keybinds = loadKeybinds();
  let activeInputDevice = 'kbm';
  const callbacks = {
    onToggleGuidance,
    onToggleShoulder,
    onToggleCommandDeck,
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
    getAimRay,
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
    hasDragOrigin: false,
    hasHover: false,
    lastX: 0,
    lastY: 0,
  };
  const pointerFilterState = {
    lastLockAcquiredMs: -1e9,
    lastMoveTimeMs: -1e9,
    recentMoveMag: 0,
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
  let oneShotSteamVent = false;
  let oneShotHydroLaunch = false;
  let oneShotRepairKit = false;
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
      let pad = null;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i].connected) { pad = pads[i]; break; }
        }
      }
      if (!pad) return out;
      const dz = (v) => {
        const av = Math.abs(v);
        if (av < 0.14) return 0;
        const n = Math.min(1, (av - 0.14) / (0.95 - 0.14));
        return Math.sign(v) * n * n; // radial deadzone + quadratic precision curve
      };
      const axes = pad.axes || [];
      const btns = pad.buttons || [];
      const nowGlyphMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!glyphOverride && (axes.some((a) => Math.abs(a) > 0.25) || btns.some((b) => b && (b.pressed || b.value > 0.45)))) {
        const fam = detectControllerFamily(pad.id);
        if (fam !== activeInputDevice && nowGlyphMs - lastDeviceSwitchMs >= 180) {
          activeInputDevice = fam;
          lastDeviceSwitchMs = nowGlyphMs;
        }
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
      const sens = clampMouseSensitivity(flags.userMouseSensitivity, 1.0);
      const pitchSign = flags.userInvertPitch ? -1 : 1;

      out.strafe = dz(axes[0] || 0);
      out.surge = -dz(axes[1] || 0);
      out.yawDelta = -dz(axes[2] || 0) * 1.15 * sens;
      out.pitchDelta = -dz(axes[3] || 0) * 0.95 * sens * pitchSign;
      out.heave = (pressed(3) ? 1 : 0) - (pressed(1) ? 1 : 0);
      out.boost = pressed(0); // A (v16 continuous hold-to-boost)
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

  const onKeyDown = (e) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
    const code = e.code;
    const isRepeat = !!e.repeat;
    const flags = getFlags();
    const gameplayBlocked = Boolean(flags.inTitleMode || flags.isPaused || flags.deckOpen || flags.cinematicFrozen);
    keys.add(code);
    if (!glyphOverride && !gameplayBlocked) {
      const nowG = getNowMs();
      if (activeInputDevice !== 'kbm' && nowG - lastDeviceSwitchMs >= 180) {
        activeInputDevice = 'kbm';
        lastDeviceSwitchMs = nowG;
      }
    }

    if (code === keybinds.openMap && !isRepeat) {
      if (!flags.inTitleMode) { e.preventDefault(); callbacks.onToggleCommandDeck?.('map'); }
    }
    if (code === keybinds.openJournal && !isRepeat) {
      if (!flags.inTitleMode) { e.preventDefault(); callbacks.onToggleCommandDeck?.('journal'); }
    }
    if (code === 'KeyI' && !isRepeat) {
      if (!flags.inTitleMode) { e.preventDefault(); callbacks.onToggleCommandDeck?.('hangar'); }
    }
    if (code === 'KeyK' && !isRepeat) {
      if (!flags.inTitleMode) { e.preventDefault(); callbacks.onToggleCommandDeck?.('rewards'); }
    }
    if (code === keybinds.commandDeck && !isRepeat) {
      if (!flags.inTitleMode) { e.preventDefault(); callbacks.onToggleCommandDeck?.('map'); }
    }
    if (gameplayBlocked) return;

    if (code === keybinds.shoulderSwap && !isRepeat) {
      if (!flags.onboardingActive) {
        e.preventDefault();
        callbacks.onToggleShoulder?.();
      }
    }
    if (code === keybinds.boost || code === 'ShiftLeft' || code === 'ShiftRight') {
      if (!isRepeat) oneShotBoost = true;
      magLockToggled = false;
    }
    if (code === keybinds.repairKit && !isRepeat) {
      oneShotRepairKit = true;
    }
    if (code === keybinds.sonar && !isRepeat) oneShotSonar = true;
    if (code === keybinds.torpedo && !isRepeat) oneShotTorpedo = true;
    if (code === keybinds.interact) oneShotInteract = true;
    if (code === keybinds.releaseTether && !isRepeat) oneShotReleaseTether = true;
    if (code === keybinds.steamVent && !isRepeat) oneShotSteamVent = true;
    if (code === keybinds.ascend && !isRepeat) oneShotHydroLaunch = true;
    if (code === keybinds.floodlight && !isRepeat) oneShotFloodlight = true;
    if (code === keybinds.parry && !isRepeat) oneShotParry = true;
    if (code === keybinds.overdrive && !isRepeat) oneShotOverdrive = true;
    if ((code === keybinds.magLock || code === keybinds.anchorBrace) && !isRepeat) magLockToggled = !magLockToggled;
    if (code === keybinds.bankBell && !isRepeat) {
      if (flags.nearDiveBell) queuedDiveBellAction = 'bank';
    }
    if (code === keybinds.ping && !isRepeat) {
      onQuickPingToggle();
    }
    if (code === keybinds.guidance && !isRepeat) {
      callbacks.onToggleGuidance?.();
    }
    if (!isRepeat && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4')) {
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
        } else if (idx === 3) {
          oneShotRepairKit = true;
        }
      }
    }
    if (code === keybinds.moodCycle && !isRepeat) {
      const allowDebugMood = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
      if (allowDebugMood) onCycleMood();
    }
  };

  const onKeyUp = (e) => {
    keys.delete(e.code);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const getNowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function clearAllHeldInputs() {
    keys.clear();
    mouseState.downLeft = false;
    mouseState.downRight = false;
    mouseState.downMiddle = false;
    mouseState.dragging = false;
    mouseState.hasDragOrigin = false;
    mouseState.hasHover = false;
    mouseState.yawAccum = 0;
    mouseState.pitchAccum = 0;
    mouseState.yawDirectAccum = 0;
    mouseState.pitchDirectAccum = 0;
    pointerFilterState.recentMoveMag = 0;
    oneShotBoost = false;
    oneShotSonar = false;
    oneShotTorpedo = false;
    oneShotHarpoon = false;
    oneShotInteract = false;
    oneShotReleaseTether = false;
    oneShotFloodlight = false;
    oneShotParry = false;
    oneShotOverdrive = false;
    oneShotSteamVent = false;
    oneShotHydroLaunch = false;
    oneShotRepairKit = false;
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
      pointerFilterState.lastLockAcquiredMs = now;
      pointerFilterState.lastMoveTimeMs = -1e9;
      pointerFilterState.recentMoveMag = 0;
      callbacks.onPointerLockChange?.(true);
      wasPointerLocked = true;
      return;
    }
    lastUnlockMs = now;
    clearAllHeldInputs();
    callbacks.onPointerLockChange?.(false);
    if (wasPointerLocked && !isAgentMode) {
      const flags = getPointerFlags ? getPointerFlags() : getFlags();
      if (!flags.inTitleMode && !flags.isPaused && !flags.cinematicFrozen && !flags.deckOpen) {
        if (isBlurOrHidden(now)) {
          callbacks.onPointerLockReleased?.({ reason: 'blur' });
        } else {
          pendingUnlockTimer = setTimeout(() => {
            pendingUnlockTimer = null;
            const f2 = getPointerFlags ? getPointerFlags() : getFlags();
            if (isPointerLocked() || f2.inTitleMode || f2.isPaused || f2.cinematicFrozen || f2.deckOpen) return;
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
    if (isAgentMode) return;
    const flags = getFlags();
    if (!flags.inTitleMode && !flags.isPaused && flags.userPointerLock !== false) {
      callbacks.onPointerLockReleased?.({ reason: 'blur' });
    }
  };

  const onVisibilityChange = () => {
    if (typeof document === 'undefined' || !document.hidden) return;
    lastBlurMs = getNowMs();
    clearAllHeldInputs();
    if (isAgentMode) return;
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

  const onCanvasPointerDown = (e) => {
    audioStudio.unlock();
    const flags = getPointerFlags ? getPointerFlags() : getFlags();
    if (flags.inTitleMode || flags.isPaused || flags.deckOpen || flags.cinematicFrozen) return;
    // Engage seamless desktop Pointer Lock on canvas click during active play — unless bypassed or disabled
    if (
      !isAgentMode &&
      flags.userPointerLock !== false &&
      !flags.lockShieldBypassed &&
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
      mouseState.hasDragOrigin = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
    } else if (e.button === 1) {
      e.preventDefault();
      mouseState.downMiddle = true;
      mouseState.hasDragOrigin = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      onQuickPingToggle();
    } else if (e.button === 2) {
      mouseState.downRight = true;
      mouseState.hasDragOrigin = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      oneShotHarpoon = true;
    } else if (e.button === 3) {
      e.preventDefault();
      oneShotParry = true;
    }
  };

  const onWindowPointerUp = (e) => {
    if (e.button === 0) {
      mouseState.downLeft = false;
      mouseState.dragging = false;
    } else if (e.button === 1) {
      mouseState.downMiddle = false;
    } else if (e.button === 2) {
      mouseState.downRight = false;
    }
    if (!mouseState.dragging && !mouseState.downMiddle && !mouseState.downRight) {
      mouseState.hasDragOrigin = false;
    }
  };

  const onWindowPointerMove = (e) => {
    const flags = getPointerFlags ? getPointerFlags() : getFlags();
    if (flags.inTitleMode || flags.isPaused || flags.deckOpen || flags.cinematicFrozen) return;
    const fovScale = Number.isFinite(flags.userFov)
      ? Math.tan((Math.max(48, Math.min(92, flags.userFov)) * Math.PI) / 360) / Math.tan((62 * Math.PI) / 360)
      : 1.0;
    const userSens = clampMouseSensitivity(flags.userMouseSensitivity, 1.0);
    const sens = userSens * fovScale;
    const pitchSign = flags.userInvertPitch ? -1 : 1;

    if (isPointerLocked()) {
      const filtered = filterPointerLockDelta(e.movementX || 0, e.movementY || 0, pointerFilterState, getNowMs());
      if (!filtered.rejected) {
        mouseState.yawDirectAccum -= filtered.dx * MOUSE_POINTER_LOCK_YAW_RAD_PER_PX * sens;
        mouseState.pitchDirectAccum -= filtered.dy * MOUSE_POINTER_LOCK_PITCH_RAD_PER_PX * sens * pitchSign;
      }
    } else if (
      (flags.userPointerLock === false || flags.lockShieldBypassed || isAgentMode) &&
      (mouseState.dragging || mouseState.downMiddle || mouseState.downRight)
    ) {
      if (!mouseState.hasDragOrigin) {
        mouseState.lastX = e.clientX;
        mouseState.lastY = e.clientY;
        mouseState.hasDragOrigin = true;
        return;
      }
      const dx = Math.max(-110, Math.min(110, e.clientX - mouseState.lastX));
      const dy = Math.max(-110, Math.min(110, e.clientY - mouseState.lastY));
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      mouseState.yawDirectAccum -= dx * MOUSE_DRAG_YAW_RAD_PER_PX * sens;
      mouseState.pitchDirectAccum -= dy * MOUSE_DRAG_PITCH_RAD_PER_PX * sens * pitchSign;
    }
  };

  const onCanvasContextMenu = (e) => e.preventDefault();

  renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointermove', onWindowPointerMove);
  renderer.domElement.addEventListener('contextmenu', onCanvasContextMenu);

  function readLocalControlInput(_ui, elapsedSec = 0, demo = { timer: 0, type: null }) {
    const pad = pollGamepadInput();
    const flags = getFlags();
    const pitchSign = flags.userInvertPitch ? -1 : 1;

    if (pad.toggleMagLock) magLockToggled = !magLockToggled;
    if (pad.pingType) {
      queuedQuickPing = { type: pad.pingType };
      onQuickPingSelect(pad.pingType);
    }

    let surge = (keys.has(keybinds.forward) ? 1 : 0) - (keys.has(keybinds.backward) ? 1 : 0);
    let strafe = (keys.has(keybinds.right) ? 1 : 0) - (keys.has(keybinds.left) ? 1 : 0);
    let heave = (keys.has(keybinds.ascend) ? 1 : 0) - (keys.has(keybinds.dive) ? 1 : 0);
    let yawDelta = (keys.has('ArrowLeft') ? 0.85 : 0) - (keys.has('ArrowRight') ? 0.85 : 0);
    let pitchDelta = ((keys.has('ArrowUp') ? 0.7 : 0) - (keys.has('ArrowDown') ? 0.7 : 0)) * pitchSign;

    if (Math.abs(pad.surge) > 0.02) surge = pad.surge;
    if (Math.abs(pad.strafe) > 0.02) strafe = pad.strafe;
    if (Math.abs(pad.heave) > 0.02) heave = pad.heave;
    if (Math.abs(pad.yawDelta) > 0.02) yawDelta += pad.yawDelta;
    if (Math.abs(pad.pitchDelta) > 0.02) pitchDelta += pad.pitchDelta;

    yawDelta += mouseState.yawAccum * 16.0;
    pitchDelta += mouseState.pitchAccum * 16.0;
    mouseState.yawAccum = 0;
    mouseState.pitchAccum = 0;

    const yawDirectDelta = Math.max(-0.35, Math.min(0.35, mouseState.yawDirectAccum));
    const pitchDirectDelta = Math.max(-0.35, Math.min(0.35, mouseState.pitchDirectAccum));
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

    const boostHeld = keys.has(keybinds.boost) || keys.has('ShiftLeft') || keys.has('ShiftRight') || pad.boost;
    const boostNow = boostHeld || oneShotBoost;
    if (boostNow) magLockToggled = false;

    // v3/v16 Dive-Bell & Mining gate: only suppress interactBeacon when Dive-Bell is the active prompt
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const interactHeld = keys.has(keybinds.interact) || pad.interactBeacon;
    const nearOreNode = Boolean(flags.nearOreNode);
    const mineNow = Boolean((interactHeld && !flags.nearDiveBell) || (nearOreNode && mouseState.downRight));
    let diveBellAction = queuedDiveBellAction;
    let interactBeacon = oneShotInteract || interactHeld;
    if (flags.nearDiveBell && !flags.inTitleMode && !nearOreNode) {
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
      mouseState.downLeft || pad.firePrimary || (demo?.timer || 0) > 0;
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
    const rawAimRay = typeof aimProviders.getAimRay === 'function' ? aimProviders.getAimRay() : null;

    const ctrl = {
      surge: Math.max(-1, Math.min(1, surge)),
      strafe: Math.max(-1, Math.min(1, strafe)),
      heave: Math.max(-1, Math.min(1, heave)),
      yawDelta: Math.max(-1.4, Math.min(1.4, yawDelta)),
      pitchDelta: Math.max(-1.4, Math.min(1.4, pitchDelta)),
      yawDirectDelta,
      pitchDirectDelta,
      aimWorldPoint,
      aimRayOrigin: rawAimRay?.origin ? [...rawAimRay.origin] : null,
      aimRayDir: rawAimRay?.dir ? [...rawAimRay.dir] : null,
      muzzleWorldHint: muzzleWorldHint || null,
      boost: boostNow,
      boostHeld,
      firePrimary: firePrimaryNow,
      fireHarpoon: (oneShotHarpoon || pad.fireHarpoon) && !nearOreNode,
      reelIn: (mouseState.downRight || pad.reelIn) && !nearOreNode,
      releaseTether: oneShotReleaseTether,
      fireTorpedo: oneShotTorpedo || pad.fireTorpedo,
      fireSonar: oneShotSonar || pad.fireSonar,
      interactBeacon,
      mine: mineNow,
      toggleFloodlight: oneShotFloodlight,
      parry: oneShotParry || pad.parry,
      magLock: magLockToggled || keys.has(keybinds.magLock) || keys.has(keybinds.anchorBrace),
      contextualMagLock,
      overdrive: oneShotOverdrive || pad.overdrive,
      steamVent: oneShotSteamVent,
      hydroLaunch: oneShotHydroLaunch,
      useRepairKit: oneShotRepairKit,
      chooseAugment: queuedAugmentPick,
      ping: queuedQuickPing,
      diveBellAction: diveBellAction || null,
      _oneShotInteractFired: oneShotInteract,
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
    oneShotSteamVent = false;
    oneShotHydroLaunch = false;
    oneShotRepairKit = false;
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
    requeueUnconsumedLookDelta: (yawDelta = 0, pitchDelta = 0) => {
      if (Number.isFinite(yawDelta)) mouseState.yawDirectAccum += yawDelta;
      if (Number.isFinite(pitchDelta)) mouseState.pitchDirectAccum += pitchDelta;
    },
    requeueUnconsumedOneShots: (ctrl) => {
      if (!ctrl) return;
      if (ctrl.fireSonar) oneShotSonar = true;
      if (ctrl.fireTorpedo) oneShotTorpedo = true;
      if (ctrl.fireHarpoon) oneShotHarpoon = true;
      if (ctrl._oneShotInteractFired) oneShotInteract = true;
      if (ctrl.releaseTether) oneShotReleaseTether = true;
      if (ctrl.toggleFloodlight) oneShotFloodlight = true;
      if (ctrl.parry) oneShotParry = true;
      if (ctrl.overdrive) oneShotOverdrive = true;
      if (ctrl.steamVent) oneShotSteamVent = true;
      if (ctrl.hydroLaunch) oneShotHydroLaunch = true;
      if (ctrl.useRepairKit) oneShotRepairKit = true;
      if (ctrl.chooseAugment !== null && ctrl.chooseAugment !== undefined) queuedAugmentPick = ctrl.chooseAugment;
      if (ctrl.ping) queuedQuickPing = ctrl.ping;
      if (ctrl.diveBellAction) queuedDiveBellAction = ctrl.diveBellAction;
    },
    getPendingLookDelta: () => ({
      yaw: Math.max(-0.35, Math.min(0.35, mouseState.yawDirectAccum)),
      pitch: Math.max(-0.35, Math.min(0.35, mouseState.pitchDirectAccum)),
    }),
    setAimProviders: ({ getAimWorldPoint: gAim, getAimRay: gRay, getMuzzleWorldHint: gMuzzle } = {}) => {
      if (gAim !== undefined) aimProviders.getAimWorldPoint = gAim;
      if (gRay !== undefined) aimProviders.getAimRay = gRay;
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
    getActiveInputDevice: () => glyphOverride || activeInputDevice,
    setGlyphOverride: (fam) => {
      glyphOverride = !fam || fam === 'auto' ? null : String(fam).toLowerCase();
      return glyphOverride || activeInputDevice;
    },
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
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('pointerup', onWindowPointerUp);
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
        window.removeEventListener('blur', onWindowBlur);
      }
      if (renderer?.domElement) {
        renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
        renderer.domElement.removeEventListener('contextmenu', onCanvasContextMenu);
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
