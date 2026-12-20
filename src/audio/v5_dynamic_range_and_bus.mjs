// Ironreef v5.0: Audio Dynamic Range Presets (Full Cinema / Night Mode / Headphones / TV Speakers)
// and Priority-Stealing Voice Pool Budget (strictly <= 32 concurrent spatial voices).

export const AUDIO_DYNAMIC_RANGE_ORDER = Object.freeze([
  'full_cinema',
  'night_mode',
  'headphones',
  'tv_speakers',
]);

export const AUDIO_DYNAMIC_RANGE_PRESETS = Object.freeze({
  full_cinema: Object.freeze({
    id: 'full_cinema',
    label: 'FULL CINEMA',
    thresholdDb: -10,
    kneeDb: 8,
    ratio: 3.0,
    attackSec: 0.008,
    releaseSec: 0.18,
    makeupGain: 1.0,
    hpfHz: 20,
  }),
  night_mode: Object.freeze({
    id: 'night_mode',
    label: 'NIGHT MODE',
    thresholdDb: -24,
    kneeDb: 18,
    ratio: 8.5,
    attackSec: 0.004,
    releaseSec: 0.14,
    makeupGain: 1.32,
    hpfHz: 35,
  }),
  headphones: Object.freeze({
    id: 'headphones',
    label: 'HEADPHONES',
    thresholdDb: -14,
    kneeDb: 12,
    ratio: 4.0,
    attackSec: 0.006,
    releaseSec: 0.16,
    makeupGain: 1.06,
    hpfHz: 20,
  }),
  tv_speakers: Object.freeze({
    id: 'tv_speakers',
    label: 'TV SPEAKERS',
    thresholdDb: -18,
    kneeDb: 14,
    ratio: 6.0,
    attackSec: 0.005,
    releaseSec: 0.15,
    makeupGain: 1.18,
    hpfHz: 95,
  }),
});

export function normalizeDynamicRangePreset(presetId) {
  const key = String(presetId || '').trim().toLowerCase();
  return AUDIO_DYNAMIC_RANGE_PRESETS[key] ? key : 'full_cinema';
}

function setAudioParam(param, value, now) {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, now, 0.03);
  } else {
    param.value = value;
  }
}

export function applyDynamicRangePreset(
  ctx,
  { compressor = null, makeupGain = null, speakerHpf = null } = {},
  presetId = 'full_cinema'
) {
  const id = normalizeDynamicRangePreset(presetId);
  const spec = AUDIO_DYNAMIC_RANGE_PRESETS[id];
  const now = ctx?.currentTime ?? 0;

  if (compressor) {
    setAudioParam(compressor.threshold, spec.thresholdDb, now);
    setAudioParam(compressor.knee, spec.kneeDb, now);
    setAudioParam(compressor.ratio, spec.ratio, now);
    setAudioParam(compressor.attack, spec.attackSec, now);
    setAudioParam(compressor.release, spec.releaseSec, now);
  }
  if (makeupGain) {
    setAudioParam(makeupGain.gain, spec.makeupGain, now);
  }
  if (speakerHpf) {
    setAudioParam(speakerHpf.frequency, spec.hpfHz, now);
  }
  return spec;
}

/**
 * Deterministic voice budget pool capping simultaneous spatial SFX voices at <= 32.
 * Steals the lowest-priority oldest active voice when capacity is reached.
 */
export class VoicePoolBudget {
  constructor(maxVoices = 32) {
    this.maxVoices = Math.max(1, Math.min(32, Math.floor(maxVoices) || 32));
    this._voices = [];
    this._seq = 0;
    this.stolenCount = 0;
  }

  register({ id = null, priority = 50, startedAt = Date.now(), stop = null } = {}) {
    const voiceId = id ?? `v_${++this._seq}`;
    if (this._voices.length >= this.maxVoices) {
      let victimIdx = 0;
      for (let i = 1; i < this._voices.length; i++) {
        const cur = this._voices[i];
        const best = this._voices[victimIdx];
        if (cur.priority < best.priority || (cur.priority === best.priority && cur.startedAt < best.startedAt)) {
          victimIdx = i;
        }
      }
      const [victim] = this._voices.splice(victimIdx, 1);
      this.stolenCount += 1;
      if (typeof victim?.stop === 'function') {
        try { victim.stop(); } catch (_) {}
      }
    }
    const entry = {
      id: voiceId,
      priority: Number.isFinite(priority) ? priority : 50,
      startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
      stop,
    };
    this._voices.push(entry);
    return voiceId;
  }

  release(id) {
    const idx = this._voices.findIndex((v) => v.id === id);
    if (idx >= 0) {
      this._voices.splice(idx, 1);
      return true;
    }
    return false;
  }

  getActiveCount() {
    return this._voices.length;
  }

  clear() {
    for (const v of this._voices) {
      if (typeof v?.stop === 'function') {
        try { v.stop(); } catch (_) {}
      }
    }
    this._voices.length = 0;
  }
}
