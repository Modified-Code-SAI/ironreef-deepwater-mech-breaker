// Pure deterministic 120ms Action Input Buffer & Recovery Cancel Helper.
// Buffers parry, boost, harpoon, torpedo, sonar & overdrive across brief cooldowns/hitstop
// so inputs never feel dropped, and lets Parry/Boost cleanly cancel primary fire recovery.
// Zero DOM / Zero Three.js dependencies.

export const INPUT_BUFFER_WINDOW_SEC = 0.12; // 120ms (~7 ticks @ 60 Hz)

export const BUFFERED_ACTIONS = Object.freeze([
  'parry',
  'boost',
  'fireHarpoon',
  'fireTorpedo',
  'fireSonar',
  'overdrive',
  'steamVent',
  'hydroLaunch',
]);

export function createActionInputBuffer(windowSec = INPUT_BUFFER_WINDOW_SEC) {
  return {
    windowSec,
    timers: {
      parry: 0,
      boost: 0,
      fireHarpoon: 0,
      fireTorpedo: 0,
      fireSonar: 0,
      overdrive: 0,
      steamVent: 0,
      hydroLaunch: 0,
    },
    cancelCount: 0,
  };
}

export function bufferPlayerControls(buf, ctrl, dt = 1 / 60) {
  if (!buf || !buf.timers) return;
  const t = buf.timers;
  for (let i = 0; i < BUFFERED_ACTIONS.length; i++) {
    const key = BUFFERED_ACTIONS[i];
    if (ctrl && ctrl[key]) {
      t[key] = buf.windowSec;
    } else if (t[key] > 0) {
      t[key] = Math.max(0, t[key] - dt);
    }
  }
}

export function hasBufferedAction(buf, action) {
  return Boolean(buf && buf.timers && buf.timers[action] > 0);
}

export function consumeBufferedAction(buf, action) {
  if (!buf || !buf.timers || !(buf.timers[action] > 0)) return false;
  buf.timers[action] = 0;
  return true;
}

/**
 * Returns true if Parry or Boost can immediately cancel primary weapon fire recovery.
 */
export function canCancelRecovery(player, action) {
  if (!player || !player.alive) return false;
  if (action !== 'parry' && action !== 'boost') return false;
  return (player.primaryCooldown || 0) > 0 || (player.primaryFireCooldown || 0) > 0 || (player.primaryFireAnimTimer || 0) > 0;
}

export function applyRecoveryCancel(player, buf, action) {
  if (!canCancelRecovery(player, action)) return false;
  player.primaryCooldown = 0;
  player.primaryFireCooldown = 0;
  player.primaryFireAnimTimer = 0;
  if (buf) buf.cancelCount = (buf.cancelCount || 0) + 1;
  return true;
}
