// Ironreef v5.0: Harding <= 3 Hz Flash Guard, Dynamic Multi-Device Input Glyphs
// (Desktop KBM / Xbox / DualSense), and Interactive Keybind Remapper.

import { DEFAULT_KEYBINDS, formatKeyCodeLabel } from '../../app/keybinds.mjs';
import { t } from '../../i18n/index.mjs';

/**
 * Photosensitive safety guard enforcing <= 3 flashes per rolling 1000ms window
 * (Harding / ITU-R BT.1702 ceiling), or <= 1 flash/sec with <= 0.32 alpha cap
 * when reducedFlash or prefers-reduced-motion is active.
 */
export class HardingFlashGuard {
  constructor({ reducedFlash = false, maxPerSec = 3, windowMs = 1000 } = {}) {
    this.reducedFlash = Boolean(reducedFlash);
    this.maxPerSec = Math.max(1, Math.min(3, Math.floor(maxPerSec) || 3));
    this.windowMs = windowMs;
    this.timestamps = [];
    this.suppressedCount = 0;
  }

  setReducedFlash(enabled) {
    this.reducedFlash = Boolean(enabled);
  }

  _prune(nowMs) {
    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
  }

  _prefersReducedMotion() {
    try {
      return Boolean(
        typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch (_) {
      return false;
    }
  }

  tryFlash(nowMs = Date.now(), requestedAlpha = 0.65) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    this._prune(now);
    const reduced = this.reducedFlash || this._prefersReducedMotion();
    const limit = reduced ? 1 : this.maxPerSec;
    if (this.timestamps.length >= limit) {
      this.suppressedCount += 1;
      return { allowed: false, alpha: 0, remaining: 0, reduced };
    }
    this.timestamps.push(now);
    const alphaCap = reduced ? 0.32 : 0.85;
    const alpha = Math.max(0, Math.min(alphaCap, Number(requestedAlpha) || 0.55));
    return {
      allowed: true,
      alpha,
      remaining: Math.max(0, limit - this.timestamps.length),
      reduced,
    };
  }

  getState(nowMs = Date.now()) {
    this._prune(Number.isFinite(nowMs) ? nowMs : Date.now());
    const reduced = this.reducedFlash || this._prefersReducedMotion();
    return {
      recentCount: this.timestamps.length,
      limit: reduced ? 1 : this.maxPerSec,
      suppressedCount: this.suppressedCount,
      reducedFlash: reduced,
    };
  }
}

const PAD_GLYPHS = Object.freeze({
  xbox: Object.freeze({
    firePrimary: 'RT',
    fireHarpoon: 'LT',
    sonar: 'LB',
    torpedo: 'RB',
    parry: 'LB+RB',
    overdrive: 'R3',
    interact: 'X',
    boost: 'A',
    magLock: 'L3',
    shoulderSwap: 'TAB',
    ping: 'D-PAD',
    guidance: 'VIEW',
    floodlight: 'D-DN',
  }),
  dualsense: Object.freeze({
    firePrimary: 'R2',
    fireHarpoon: 'L2',
    sonar: 'L1',
    torpedo: 'R1',
    parry: 'L1+R1',
    overdrive: 'R3',
    interact: 'SQ',
    boost: 'X',
    magLock: 'L3',
    shoulderSwap: 'TAB',
    ping: 'D-PAD',
    guidance: 'OPT',
    floodlight: 'D-DN',
  }),
  deck: Object.freeze({
    firePrimary: 'R2',
    fireHarpoon: 'L2',
    sonar: 'L1',
    torpedo: 'R1',
    parry: 'L1+R1',
    overdrive: 'R3',
    interact: 'X',
    boost: 'A',
    magLock: 'L4',
    shoulderSwap: 'R4',
    ping: 'D-PAD',
    guidance: 'MENU',
    floodlight: 'D-DN',
  }),
  touch: Object.freeze({
    firePrimary: 'FIR',
    fireHarpoon: 'HRP',
    sonar: 'Q',
    torpedo: 'E',
    parry: 'PRY',
    overdrive: 'OVR',
    interact: 'ACT',
    boost: 'BST',
    magLock: 'MAG',
    shoulderSwap: 'CAM',
    ping: 'PNG',
    guidance: 'NAV',
    floodlight: 'LGT',
  }),
});

export function getActionGlyph(action, deviceFamily = 'kbm', customKeybinds = null) {
  const family = String(deviceFamily || 'kbm').toLowerCase();
  if (family === 'xbox' || family === 'dualsense' || family === 'deck' || family === 'touch') {
    return PAD_GLYPHS[family][action] || PAD_GLYPHS.xbox[action] || String(action).toUpperCase();
  }
  if (action === 'firePrimary') return 'LMB';
  if (action === 'fireHarpoon') return 'RMB';
  const binds = customKeybinds || DEFAULT_KEYBINDS;
  const code = binds[action] ?? DEFAULT_KEYBINDS[action];
  return code ? formatKeyCodeLabel(code) : String(action).toUpperCase();
}

const SKILL_SLOT_ACTIONS = Object.freeze([
  'firePrimary',
  'fireHarpoon',
  'sonar',
  'torpedo',
  'parry',
  'overdrive',
]);

export function syncHudInputGlyphs(hudEl, deviceFamily = 'kbm', customKeybinds = null) {
  if (!hudEl) return false;
  const family = String(deviceFamily || 'kbm').toLowerCase();
  if (hudEl.dataset) hudEl.dataset.inputDevice = family;
  for (let i = 0; i < SKILL_SLOT_ACTIONS.length; i++) {
    const slot = hudEl.querySelector?.(`#ir-slot-${i} .ir-skill-key`);
    if (slot) slot.textContent = getActionGlyph(SKILL_SLOT_ACTIONS[i], family, customKeybinds);
  }
  return true;
}

const REBIND_ACTIONS = Object.freeze([
  ['forward', 'controls.forward'],
  ['backward', 'controls.backward'],
  ['left', 'controls.left'],
  ['right', 'controls.right'],
  ['ascend', 'controls.ascend'],
  ['dive', 'controls.dive'],
  ['boost', 'controls.boost'],
  ['sonar', 'controls.sonar'],
  ['torpedo', 'controls.torpedo'],
  ['parry', 'controls.parry'],
  ['overdrive', 'controls.overdrive'],
  ['magLock', 'controls.magLock'],
  ['interact', 'controls.interact'],
  ['bankBell', 'controls.bankBell'],
  ['ping', 'controls.ping'],
  ['guidance', 'controls.guidance'],
  ['shoulderSwap', 'controls.shoulderSwap'],
  ['floodlight', 'controls.floodlight'],
  ['steamVent', 'controls.steamVent'],
  ['releaseTether', 'controls.releaseTether'],
  ['anchorBrace', 'controls.anchorBrace'],
  ['openMap', 'controls.openMap'],
  ['openJournal', 'controls.openJournal'],
  ['commandDeck', 'controls.commandDeck'],
  ['moodCycle', 'controls.moodCycle'],
]);

let activeKeybindListener = null;

export function renderKeybindControlsPanel(
  container,
  keybinds = DEFAULT_KEYBINDS,
  { deviceFamily = 'kbm', onRebind = null, onReset = null, onUiSound = () => {} } = {}
) {
  if (!container) return;
  if (activeKeybindListener && typeof window !== 'undefined') {
    window.removeEventListener('keydown', activeKeybindListener, true);
    activeKeybindListener = null;
  }

  const binds = { ...DEFAULT_KEYBINDS, ...(keybinds || {}) };
  const rowsHtml = REBIND_ACTIONS.map(([act, i18nKey]) => {
    const label = t(i18nKey);
    const glyph = formatKeyCodeLabel(binds[act]);
    return `<div class="ir-ctrl-row"><span>${label}</span><button type="button" class="ir-rebind-btn" data-rebind-action="${act}" data-listening="false">${glyph}</button></div>`;
  }).join('');

  container.innerHTML =
    rowsHtml +
    `<button type="button" class="ir-btn ir-btn-sm" id="ir-rebind-reset" style="margin-top:4px;border-left-color:#F59E0B;"><span>${t('options.resetBinds')}</span><span>${deviceFamily === 'kbm' ? 'R' : ''}</span></button>`;

  container.querySelectorAll('.ir-rebind-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.rebindAction;
      if (!action || typeof window === 'undefined') return;
      onUiSound('tab');
      if (activeKeybindListener) {
        window.removeEventListener('keydown', activeKeybindListener, true);
        activeKeybindListener = null;
      }
      container.querySelectorAll('.ir-rebind-btn').forEach((b) => {
        b.dataset.listening = 'false';
        const a = b.dataset.rebindAction;
        if (a) b.textContent = formatKeyCodeLabel(binds[a]);
      });
      btn.dataset.listening = 'true';
      btn.textContent = t('options.pressAnyKey');

      const captureKey = (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.removeEventListener('keydown', captureKey, true);
        activeKeybindListener = null;
        btn.dataset.listening = 'false';
        if (e.code === 'Escape') {
          onUiSound('back');
          btn.textContent = formatKeyCodeLabel(binds[action]);
          return;
        }
        const newCode = e.code;
        const prevCode = binds[action];
        // Swap on duplicate physical key assignment
        for (const otherAct of Object.keys(DEFAULT_KEYBINDS)) {
          if (otherAct !== action && binds[otherAct] === newCode) {
            binds[otherAct] = prevCode;
            if (typeof onRebind === 'function') onRebind(otherAct, prevCode);
          }
        }
        binds[action] = newCode;
        if (typeof onRebind === 'function') onRebind(action, newCode);
        onUiSound('confirm');
        renderKeybindControlsPanel(container, binds, { deviceFamily, onRebind, onReset, onUiSound });
      };

      activeKeybindListener = captureKey;
      window.addEventListener('keydown', captureKey, true);
    });
  });

  container.querySelector('#ir-rebind-reset')?.addEventListener('click', () => {
    onUiSound('confirm');
    const resetResult = typeof onReset === 'function' ? onReset() : { ...DEFAULT_KEYBINDS };
    renderKeybindControlsPanel(container, resetResult || DEFAULT_KEYBINDS, {
      deviceFamily,
      onRebind,
      onReset,
      onUiSound,
    });
  });
}
