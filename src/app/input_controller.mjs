// Ironreef: Unified KB/M, Opt-In Pointer Lock, HTML5 Dual-Stick Gamepad + Rumble & Touch Input Controller.

export function createInputController({
  renderer,
  audioStudio,
  isAgentMode = false,
  getFlags = () => ({}),
  onCycleMood = () => {},
} = {}) {
  const keys = new Set();
  const mouseState = {
    downLeft: false,
    downRight: false,
    downMiddle: false,
    yawAccum: 0,
    pitchAccum: 0,
    dragging: false,
    hasHover: false,
    lastX: 0,
    lastY: 0,
  };

  let oneShotBoost = false;
  let oneShotSonar = false;
  let oneShotTorpedo = false;
  let oneShotHarpoon = false;
  let oneShotInteract = false;
  let oneShotReleaseTether = false;
  let oneShotFloodlight = false;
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
    };
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return out;
    try {
      const pads = navigator.getGamepads();
      const pad = Array.from(pads || []).find((p) => p && p.connected);
      if (!pad) return out;
      const dz = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
      const axes = pad.axes || [];
      const btns = pad.buttons || [];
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
      out.fireSonar = edgePressed(4); // LB
      out.fireTorpedo = edgePressed(5); // RB
      out.fireHarpoon = edgePressed(6); // LT
      out.reelIn = pressed(6);
      out.firePrimary = pressed(7); // RT
    } catch (_) {}
    return out;
  }

  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const code = e.code;
    keys.add(code);

    if (code === 'ShiftLeft' || code === 'ShiftRight') oneShotBoost = true;
    if (code === 'KeyQ') oneShotSonar = true;
    if (code === 'KeyE') oneShotTorpedo = true;
    if (code === 'KeyF') oneShotInteract = true;
    if (code === 'KeyR') oneShotReleaseTether = true;
    if (code === 'KeyL') oneShotFloodlight = true;
    if (code === 'KeyT') onCycleMood();
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  renderer.domElement.addEventListener('pointerdown', (e) => {
    audioStudio.unlock();
    const flags = getFlags();
    if (flags.inTitleMode || flags.isPaused) return;
    if (e.button === 0) {
      mouseState.downLeft = true;
      mouseState.dragging = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      if (
        !isAgentMode &&
        flags.userPointerLock &&
        document.pointerLockElement !== renderer.domElement &&
        e.pointerType === 'mouse'
      ) {
        try {
          const p = renderer.domElement.requestPointerLock?.();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
    } else if (e.button === 1) {
      mouseState.downMiddle = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
    } else if (e.button === 2) {
      mouseState.downRight = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      oneShotHarpoon = true;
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

    if (document.pointerLockElement === renderer.domElement) {
      mouseState.yawAccum -= e.movementX * 0.0045 * sens;
      mouseState.pitchAccum -= e.movementY * 0.0038 * sens * pitchSign;
    } else if (mouseState.dragging || mouseState.downMiddle || mouseState.downRight) {
      const dx = e.clientX - mouseState.lastX;
      const dy = e.clientY - mouseState.lastY;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
      mouseState.yawAccum -= dx * 0.0055 * sens;
      mouseState.pitchAccum -= dy * 0.0045 * sens * pitchSign;
    } else if (e.pointerType === 'mouse' && !isAgentMode) {
      if (mouseState.hasHover) {
        const dx = e.clientX - mouseState.lastX;
        const dy = e.clientY - mouseState.lastY;
        mouseState.yawAccum -= dx * 0.0032 * sens;
        mouseState.pitchAccum -= dy * 0.0026 * sens * pitchSign;
      }
      mouseState.hasHover = true;
      mouseState.lastX = e.clientX;
      mouseState.lastY = e.clientY;
    }
  });

  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  function readLocalControlInput(ui, elapsedSec = 0, demo = { timer: 0, type: null }) {
    const touch = ui?.getTouchControlState() || {};
    const pad = pollGamepadInput();
    const flags = getFlags();
    const pitchSign = flags.userInvertPitch ? -1 : 1;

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
      } else if (demo.type === 'combo_showcase') {
        surge = 1.0;
        yawDelta = Math.sin(elapsedSec * 2.5) * 0.6;
        oneShotBoost = demo.timer > 1.25;
        oneShotSonar = demo.timer > 1.3;
      }
    }

    const ctrl = {
      surge: Math.max(-1, Math.min(1, surge)),
      strafe: Math.max(-1, Math.min(1, strafe)),
      heave: Math.max(-1, Math.min(1, heave)),
      yawDelta: Math.max(-1.4, Math.min(1.4, yawDelta)),
      pitchDelta: Math.max(-1.4, Math.min(1.4, pitchDelta)),
      boost: oneShotBoost || !!touch.boost || pad.boost,
      firePrimary:
        mouseState.downLeft || keys.has('KeyJ') || !!touch.firePrimary || pad.firePrimary || (demo?.timer || 0) > 0,
      fireHarpoon: oneShotHarpoon || !!touch.fireHarpoon || pad.fireHarpoon,
      reelIn: mouseState.downRight || !!touch.fireHarpoon || pad.reelIn,
      releaseTether: oneShotReleaseTether,
      fireTorpedo: oneShotTorpedo || !!touch.fireTorpedo || pad.fireTorpedo,
      fireSonar: oneShotSonar || !!touch.fireSonar || pad.fireSonar,
      interactBeacon: oneShotInteract || keys.has('KeyF') || !!touch.interact || pad.interactBeacon,
      toggleFloodlight: oneShotFloodlight,
    };

    oneShotBoost = false;
    oneShotSonar = false;
    oneShotTorpedo = false;
    oneShotHarpoon = false;
    oneShotInteract = false;
    oneShotReleaseTether = false;
    oneShotFloodlight = false;
    return ctrl;
  }

  return {
    readLocalControlInput,
    triggerGamepadRumble,
  };
}
