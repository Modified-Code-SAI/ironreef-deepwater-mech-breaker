// Physical event.code Keybinding Registry & Active Input Device / Glyph Family Detector (v5.0).
// Supports desktop KBM, Xbox & DualSense glyph auto-swap + persisted custom rebinds.

export const DEFAULT_KEYBINDS = Object.freeze({
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  ascend: 'Space',
  dive: 'ControlLeft',
  boost: 'ShiftLeft',
  sonar: 'KeyQ',
  torpedo: 'KeyE',
  parry: 'KeyX',
  overdrive: 'KeyV',
  magLock: 'KeyZ',
  interact: 'KeyF',
  bankBell: 'KeyB',
  ping: 'KeyG',
  guidance: 'KeyH',
  shoulderSwap: 'Tab',
  floodlight: 'KeyL',
  moodCycle: 'KeyT',
  steamVent: 'KeyR',
  releaseTether: 'KeyU',
  anchorBrace: 'KeyC',
  openMap: 'KeyM',
  openJournal: 'KeyJ',
  commandDeck: 'Backquote',
  repairKit: 'Digit4',
});

const STORAGE_KEY = 'ironreef_keybinds_v5';

export function loadKeybinds() {
  const binds = { ...DEFAULT_KEYBINDS };
  if (typeof localStorage === 'undefined') return binds;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return binds;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const k of Object.keys(DEFAULT_KEYBINDS)) {
        if (typeof parsed[k] === 'string' && parsed[k].length > 0 && parsed[k].length <= 24) {
          binds[k] = parsed[k];
        }
      }
    }
  } catch (_) {}
  return binds;
}

export function saveKeybinds(binds) {
  if (typeof localStorage === 'undefined') return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(binds)); } catch (_) {}
}

export function detectControllerFamily(gamepadId = '') {
  const id = String(gamepadId || '').toLowerCase();
  if (!id) return 'xbox';
  if (id.includes('steam') || id.includes('valve') || id.includes('deck') || id.includes('28de')) return 'deck';
  if (id.includes('dualsense') || id.includes('dualshock') || id.includes('sony') || id.includes('054c') || id.includes('playstation')) return 'dualsense';
  return 'xbox';
}

export function formatKeyCodeLabel(code, layoutMap = null) {
  if (!code) return '';
  if (layoutMap && typeof layoutMap.get === 'function') {
    const mapped = layoutMap.get(code);
    if (mapped) return String(mapped).toUpperCase();
  }
  return String(code)
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^ControlLeft$/, 'CTRL')
    .replace(/^ShiftLeft$/, 'SHIFT')
    .replace(/^Space$/, 'SPACE')
    .replace(/^Tab$/, 'TAB')
    .toUpperCase();
}
