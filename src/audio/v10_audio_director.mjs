// Ironreef v10.0: Broadcast Audio Director — Perceptual Taper, Music Hysteresis FSM,
// -2.0 dBTP Soft-Clip Limiter, Distance Water Absorption, 3-Sample Seabed Occlusion,
// Surface Footstep Profiles, Tinnitus Notch, Unified VO Queue & Caption/Radar Event Bus.
// Safe in headless Node (zero mandatory DOM / WebAudio globals).

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Perceptual hybrid taper: smooth quiet end, punchy responsive upper range. */
export function taperGain(x01) {
  const x = clamp(Number(x01) || 0, 0, 1);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return Math.pow(x, 1.35);
}

/**
 * Configure tinnitus filter with an exact 0.00 dB unity bypass when freqHz <= 0.
 * Never use notch with tiny Q (which creates a broadband -34..-60 dB kill filter!).
 */
export function configureTinnitusFilter(filter, freqHz = 0, now = 0) {
  if (!filter) return { type: 'peaking', frequency: 4000, Q: 1.0, gain: 0.0 };
  const f = Number(freqHz) || 0;
  const active = f > 0;
  const spec = active
    ? { type: 'notch', frequency: f, Q: 8.0, gain: 0.0 }
    : { type: 'peaking', frequency: 4000, Q: 1.0, gain: 0.0 };
  filter.type = spec.type;
  if (filter.frequency?.setTargetAtTime && Number.isFinite(now) && now > 0) {
    filter.frequency.setTargetAtTime(spec.frequency, now, 0.02);
    filter.Q.setTargetAtTime(spec.Q, now, 0.02);
    filter.gain.setTargetAtTime(spec.gain, now, 0.02);
  } else {
    if (filter.frequency) filter.frequency.value = spec.frequency;
    if (filter.Q) filter.Q.value = spec.Q;
    if (filter.gain) filter.gain.value = spec.gain;
  }
  return spec;
}

/** Exact RBJ Audio EQ Cookbook magnitude response (dB) at fHz for filter verification. */
export function evaluateBiquadMagnitudeDb(spec, fHz, sampleRate = 48000) {
  const f0 = Math.max(10, Number(spec?.frequency) || 4000);
  const Q = Math.max(0.0001, Number(spec?.Q) || 1.0);
  const gainDb = Number(spec?.gain) || 0;
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * Q);
  const A = Math.pow(10, gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (spec?.type === 'notch') {
    b0 = 1; b1 = -2 * cosw0; b2 = 1;
    a0 = 1 + alpha; a1 = -2 * cosw0; a2 = 1 - alpha;
  } else if (spec?.type === 'peaking') {
    b0 = 1 + alpha * A; b1 = -2 * cosw0; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cosw0; a2 = 1 - alpha / A;
  }
  const w = (2 * Math.PI * fHz) / sampleRate;
  const cw = Math.cos(w), sw = Math.sin(w);
  const c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * cw + b2 * c2;
  const ni = -(b1 * sw + b2 * s2);
  const dr = a0 + a1 * cw + a2 * c2;
  const di = -(a1 * sw + a2 * s2);
  const mag = Math.hypot(nr, ni) / Math.max(1e-12, Math.hypot(dr, di));
  return 20 * Math.log10(Math.max(1e-12, mag));
}

export const TINNITUS_NOTCH_OPTIONS = Object.freeze([0, 2500, 4000, 6000]);

export function createSoftClipLimiterCurve(ceilingDb = -2.0, size = 2048) {
  const n = Math.max(256, size | 0);
  const curve = new Float32Array(n);
  const ceiling = Math.pow(10, ceilingDb / 20); // ~0.7943 for -2.0 dBTP
  const kneeStart = ceiling * 0.72;
  const kneeRange = Math.max(0.05, ceiling - kneeStart);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    if (ax <= kneeStart) {
      curve[i] = x;
    } else {
      const over = (ax - kneeStart) / kneeRange;
      curve[i] = Math.sign(x) * (kneeStart + kneeRange * Math.tanh(over));
    }
  }
  return curve;
}

export function computeWaterAbsorptionCutoffHz(distM = 0, depthCutoffHz = 2600) {
  const d = Math.max(0, Number(distM) || 0);
  const absorb = 8200 * Math.pow(650 / 8200, clamp(d / 260, 0, 1));
  return Math.round(Math.min(Math.max(320, depthCutoffHz || 2600), absorb));
}

export function computeSeabedOcclusionGain(listenerPos, sourcePos, sampleSeabedFn, seed = 1337) {
  if (!listenerPos || !sourcePos || typeof sampleSeabedFn !== 'function') return 1.0;
  const dx = sourcePos[0] - listenerPos[0];
  const dy = sourcePos[1] - listenerPos[1];
  const dz = sourcePos[2] - listenerPos[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 14) return 1.0;
  let hits = 0;
  for (let s = 1; s <= 3; s++) {
    const t = s * 0.25;
    const sx = listenerPos[0] + dx * t;
    const sy = listenerPos[1] + dy * t;
    const sz = listenerPos[2] + dz * t;
    if (sy < sampleSeabedFn(sx, sz, seed) - 0.5) hits += 1;
  }
  if (hits === 0) return 1.0;
  if (hits === 1) return 0.66;
  return 0.38;
}

export const SURFACE_FOOTSTEP_PROFILES = Object.freeze({
  coral_shelf: Object.freeze({ filterHz: 1180, q: 1.6, gain: 0.92, detuneCents: 140 }),
  kelp_forest: Object.freeze({ filterHz: 680, q: 1.2, gain: 0.78, detuneCents: -90 }),
  sunken_wreck: Object.freeze({ filterHz: 1840, q: 3.4, gain: 1.08, detuneCents: 280 }),
  basalt_canyon: Object.freeze({ filterHz: 940, q: 2.2, gain: 1.0, detuneCents: -180 }),
  abyssal_trench: Object.freeze({ filterHz: 780, q: 2.4, gain: 0.96, detuneCents: -240 }),
  hadal_void: Object.freeze({ filterHz: 620, q: 2.6, gain: 0.92, detuneCents: -310 }),
  hydrothermal_trench: Object.freeze({ filterHz: 760, q: 2.5, gain: 0.95, detuneCents: -260 }),
});

/**
 * Music Director Hysteresis FSM:
 *   States: 'EXPLORE' | 'TENSION' | 'COMBAT' | 'COOLDOWN'
 *   Fast attack (0.4s) into COMBAT, long hold (7.5s) before relaxing out of COMBAT.
 */
export class MusicDirectorFSM {
  constructor() {
    this.state = 'EXPLORE';
    this.pendingState = null;
    this.pendingTimer = 0;
    this.holdTimer = 0;
    this.preferOdysseyExplore = false;
  }

  step(dt, { combatIntensity = 0, bossProximity = 0, extractionActive = false, depthM = 20 } = {}) {
    const safeDt = clamp(Number(dt) || 0.016, 0, 0.25);
    const threat = Math.max(combatIntensity, bossProximity * 0.95, extractionActive ? 0.85 : 0);
    const desired =
      threat >= 0.50 || bossProximity >= 0.35
        ? 'COMBAT'
        : threat >= 0.24 || depthM >= 180
          ? 'TENSION'
          : 'EXPLORE';

    if (this.state === 'COMBAT') {
      if (desired === 'COMBAT') {
        this.holdTimer = 7.5;
      } else {
        this.holdTimer -= safeDt;
        if (this.holdTimer <= 0) {
          this.state = 'COOLDOWN';
          this.holdTimer = 4.0;
        }
      }
      return this.state;
    }

    if (this.state === 'COOLDOWN') {
      if (desired === 'COMBAT') {
        this.state = 'COMBAT';
        this.holdTimer = 7.5;
      } else {
        this.holdTimer -= safeDt;
        if (this.holdTimer <= 0) this.state = desired;
      }
      return this.state;
    }

    if (desired !== this.state) {
      if (this.pendingState !== desired) {
        this.pendingState = desired;
        this.pendingTimer = 0;
      }
      this.pendingTimer += safeDt;
      const enterThreshold = desired === 'COMBAT' ? 0.4 : 1.2;
      if (this.pendingTimer >= enterThreshold) {
        this.state = desired;
        this.pendingState = null;
        this.pendingTimer = 0;
        if (desired === 'COMBAT') this.holdTimer = 7.5;
      }
    } else {
      this.pendingState = null;
      this.pendingTimer = 0;
    }
    return this.state;
  }

  getStemTargets({ bossProximity = 0, combatIntensity = 0, depthM = 20, useOdyssey = null } = {}) {
    const pickOdyssey = useOdyssey !== null ? Boolean(useOdyssey) : this.preferOdysseyExplore;
    if (this.state === 'COMBAT') {
      const bossW = clamp(bossProximity > 0.22 ? bossProximity * 1.15 : 0, 0, 1);
      return {
        boss: bossW,
        combat: clamp(0.75 + combatIntensity * 0.25, 0, 1) * (1 - bossW * 0.45),
        tension: 0.22 * (1 - bossW * 0.5),
        explore: 0,
        odyssey: 0,
      };
    }
    if (this.state === 'TENSION' || this.state === 'COOLDOWN') {
      return {
        boss: 0,
        combat: this.state === 'COOLDOWN' ? 0.16 : 0,
        tension: clamp(0.55 + Math.max(0, depthM - 120) / 450, 0.35, 0.85),
        explore: pickOdyssey ? 0 : 0.20,
        odyssey: pickOdyssey ? 0.22 : 0,
      };
    }
    // Mutually exclusive calm explore bed (NEVER stack mono odyssey atop stereo explore!)
    return {
      boss: 0,
      combat: 0,
      tension: 0,
      explore: pickOdyssey ? 0 : 0.62,
      odyssey: pickOdyssey ? 0.66 : 0,
    };
  }
}

export function emitAudioCaptionEvent(detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('audio:caption', { detail }));
  } catch (_) {}
}

export function emitSoundRadarEvent(detail) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('audio:radar', { detail }));
  } catch (_) {}
}

export function computeLegacyVoTrimGain(url) {
  const s = String(url || '').toLowerCase();
  // Legacy assets/audio/vo/ clips average -23.1 LUFS vs vo_v8/ at -16.8 LUFS -> +6.5 dB trim!
  if (s.includes('/vo/') && !s.includes('/vo_v8/')) {
    return Math.pow(10, 6.5 / 20); // ~2.1135x
  }
  return 1.0;
}

export function registerSpatialVoice(voiceBudget, { priority = 45, stop = null } = {}) {
  if (!voiceBudget || typeof voiceBudget.register !== 'function') return null;
  return voiceBudget.register({ priority, startedAt: Date.now(), stop });
}

export function releaseSpatialVoice(voiceBudget, voiceId) {
  if (!voiceBudget || !voiceId || typeof voiceBudget.release !== 'function') return;
  voiceBudget.release(voiceId);
}
