// Procedural Web Audio v2.0 Biome Acoustic Ecology, Combat Foley & 5th Adaptive Score Stem
// Attaches cleanly into IronreefAudioStudio's 4 buses (Wet Exterior, Dry Cockpit, Priority Impact,
// Adaptive Score) with zero external audio files and safe headless/Node imports.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const EXTRACTION_OSTINATO_HZ = [
  587.33, 622.25, 587.33, 880.0, 698.46, 622.25, 587.33, 440.0,
  587.33, 622.25, 698.46, 932.33, 880.0, 698.46, 622.25, 587.33,
];

/** Resolve biome hydrophone weights [0..1] from biomeId (supports sunken_wreck & sunken_dreadnought) and depthM. */
export function resolveBiomeAcousticWeights(biomeId = null, depthM = 20) {
  const id = typeof biomeId === 'string' ? biomeId.toLowerCase() : '';
  if (id === 'coral_shelf') return { reef: 1.0, bulkhead: 0.0, abyss: 0.0 };
  if (id === 'kelp_forest') return { reef: 0.72, bulkhead: 0.14, abyss: 0.04 };
  if (id === 'sunken_wreck' || id === 'sunken_dreadnought') return { reef: 0.10, bulkhead: 0.96, abyss: 0.16 };
  if (id === 'basalt_canyon') return { reef: 0.0, bulkhead: 0.76, abyss: 0.48 };
  if (id === 'hydrothermal_trench') return { reef: 0.0, bulkhead: 0.24, abyss: 1.0 };
  const d = Math.max(0, Number(depthM) || 0);
  return {
    reef: clamp(1.0 - (d - 45) / 100, 0, 1),
    bulkhead: d < 90 ? clamp((d - 45) / 80, 0, 1) : d <= 310 ? 1.0 : clamp(1.0 - (d - 310) / 160, 0.2, 1),
    abyss: clamp((d - 220) / 210, 0, 1),
  };
}

/** Compute target gain [0..0.85] for Stem 5 (Extraction Panic / Relic Resonance tension ostinato). */
export function computeExtractionStemGain({
  extractionActive = false, relicTier = 1.0, bossPhase = 0, combatIntensity = 0, escalationStage = 0,
} = {}) {
  const tier = Math.max(1.0, Number(relicTier) || 1.0);
  const phase = Math.max(0, Number(bossPhase) || 0);
  if (!extractionActive && tier < 2.5 && phase < 2) return 0.0;
  let g = 0.22 + (extractionActive ? 0.36 : 0);
  g += tier >= 5.0 ? 0.30 : tier >= 2.5 ? 0.18 : 0;
  g += phase >= 3 ? 0.32 : phase >= 2 ? 0.20 : 0;
  return clamp(g + clamp(combatIntensity, 0, 1) * 0.14 + Math.min(0.12, Math.max(0, Number(escalationStage) || 0) * 0.03), 0, 0.85);
}

export class V2AcousticEcology {
  constructor(studio = null) {
    this.studio = studio;
    this.ctx = this.submix = this._noiseBuf = null;
    this.attached = this.extractionActive = false;
    this.weights = { reef: 1.0, bulkhead: 0.0, abyss: 0.0 };
    this.extractionStemGain = 0.0;
    this.relicTier = 1.0;
    this.bossPhase = 0;
    this._continuousSources = [];
    this._nodes = {};
    this._timers = { shrimp: 0, bulkhead: 0, whale: 0, rivet: 0, brine: 0 };
  }

  attach(ctx, submix, noiseBuf) {
    if (!ctx || !submix || this.attached) return false;
    this.ctx = ctx;
    this.submix = submix;
    this._noiseBuf = noiseBuf || null;
    if (!submix.stems.extractionTension) {
      const stem5 = ctx.createGain();
      stem5.gain.value = 0.0;
      stem5.connect(submix.score);
      submix.stems.extractionTension = stem5;
    }
    const ambDest = this.studio?._duckGainAmbience || submix.ambience || submix.wetExterior;
    if (this._noiseBuf) {
      const brine = this._makeBed('bandpass', 3600, 1.8, submix.wetExterior);
      const thermo = this._makeBed('bandpass', 185, 1.4, submix.wetExterior);
      this._nodes = {
        reefGain: this._makeBed('bandpass', 2900, 1.2, ambDest).gain,
        bulkheadGain: this._makeBed('bandpass', 128, 3.8, ambDest).gain,
        abyssGain: this._makeBed('lowpass', 62, 1.1, ambDest).gain,
        brineGain: brine.gain, brineFilter: brine.filter,
        thermoGain: thermo.gain, thermoFilter: thermo.filter,
      };
    }
    const now = ctx.currentTime;
    this._timers = { shrimp: now + 0.15, bulkhead: now + 3.2, whale: now + 5.0, rivet: now + 0.8, brine: now };
    this.attached = true;
    return true;
  }

  _makeBed(filterType, freq, q, dest) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0;
    src.connect(filter); filter.connect(gain); gain.connect(dest);
    src.start();
    this._continuousSources.push(src);
    return { src, filter, gain };
  }

  _panner(worldPos, bus, maxDist = 260) {
    return this.studio?._makeSpatialPanner && worldPos ? this.studio._makeSpatialPanner(worldPos, bus, maxDist) : bus;
  }

  _env(start, dur, peak, atk = 0.008) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0008, start);
    g.gain.linearRampToValueAtTime(peak, start + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);
    return g;
  }

  _tone(dest, { type = 'sine', f0, f1 = null, start, dur, peak, atk = 0.008, flt = null }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(18, f0), start);
    if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), start + dur);
    const g = this._env(start, dur, peak, atk);
    if (flt) {
      const bq = this.ctx.createBiquadFilter();
      bq.type = flt.type || 'bandpass';
      bq.frequency.setValueAtTime(flt.freq || 800, start);
      if (flt.end) bq.frequency.exponentialRampToValueAtTime(flt.end, start + dur);
      bq.Q.value = flt.Q || 2.0;
      osc.connect(bq); bq.connect(g);
    } else osc.connect(g);
    g.connect(dest); osc.start(start); osc.stop(start + dur + 0.025);
  }

  _noise(dest, { start, dur, peak, atk = 0.006, type = 'bandpass', f0 = 1200, f1 = null, Q = 1.8, rate = 1.0 }) {
    if (!this._noiseBuf || !this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf; src.playbackRate.value = rate;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type; flt.Q.value = Q;
    flt.frequency.setValueAtTime(Math.max(40, f0), start);
    if (f1 !== null) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), start + dur);
    const g = this._env(start, dur, peak, atk);
    src.connect(flt); flt.connect(g); g.connect(dest);
    src.start(start); src.stop(start + dur + 0.025);
  }

  /** Modulate biome hydrophone beds, hazard foley, micro-transients, and 5th adaptive score stem. */
  updateBiomeEcology({
    biomeId = null, depthM = 20, crushStress = 0, inBrinePool = false, brineIntensity = 0,
    inThermocline = false, thermoclineSpeedMps = 0, extractionActive = false,
    relicTier = 1.0, bossPhase = 0, combatIntensity = 0, escalationStage = 0,
  } = {}) {
    this.weights = resolveBiomeAcousticWeights(biomeId, depthM);
    this.relicTier = Math.max(1.0, Number(relicTier) || 1.0);
    this.bossPhase = Math.max(0, Number(bossPhase) || 0);
    this.extractionActive = Boolean(extractionActive);
    this.extractionStemGain = computeExtractionStemGain({
      extractionActive: this.extractionActive, relicTier: this.relicTier, bossPhase: this.bossPhase, combatIntensity, escalationStage,
    });
    if (!this.attached || !this.ctx || !this.submix) return;

    const now = this.ctx.currentTime;
    const w = this.weights;
    this._nodes.reefGain?.gain.setTargetAtTime(w.reef * 0.042, now, 0.35);
    this._nodes.bulkheadGain?.gain.setTargetAtTime(w.bulkhead * 0.085, now, 0.45);
    this._nodes.abyssGain?.gain.setTargetAtTime(w.abyss * 0.14, now, 0.50);

    const brineAmt = inBrinePool ? Math.max(0.65, clamp(brineIntensity, 0, 1)) : clamp(brineIntensity, 0, 1);
    this._nodes.brineGain?.gain.setTargetAtTime(brineAmt * 0.24, now, 0.12);
    this._nodes.brineFilter?.frequency.setTargetAtTime(2800 + brineAmt * 2100, now, 0.14);

    const shear01 = clamp(inThermocline ? Math.max(0.45, (Number(thermoclineSpeedMps) || 15) / 20) : (Number(thermoclineSpeedMps) || 0) / 22, 0, 1);
    this._nodes.thermoGain?.gain.setTargetAtTime(shear01 * 0.28, now, 0.14);
    this._nodes.thermoFilter?.frequency.setTargetAtTime(140 + shear01 * 230, now, 0.14);
    this.submix.stems.extractionTension?.gain.setTargetAtTime(this.extractionStemGain, now, 0.24);

    // Ecological micro-events: snapping shrimp, bulkhead groans, infrasound whales, hull rivet-pops
    if (w.reef > 0.12 && now >= this._timers.shrimp) {
      const bus = this.studio?._duckGainAmbience || this.submix.ambience;
      for (let i = 0, n = Math.random() < 0.35 ? 2 : 1; i < n; i++) {
        this._noise(bus, { start: now + i * (0.018 + Math.random() * 0.032), dur: 0.008 + Math.random() * 0.008, peak: (0.045 + Math.random() * 0.055) * w.reef, atk: 0.001, f0: 2900 + Math.random() * 3400, Q: 4.2 + Math.random() * 3.0, rate: 1.1 + Math.random() * 0.5 });
      }
      this._timers.shrimp = now + (0.08 + Math.random() * 0.26) / Math.max(0.35, w.reef);
    }
    if (w.bulkhead > 0.20 && now >= this._timers.bulkhead) {
      const f = 68 + Math.random() * 48;
      this._tone(this.submix.wetExterior, { type: 'sawtooth', f0: f, f1: f * (0.76 + Math.random() * 0.12), start: now, dur: 1.9 + Math.random() * 1.4, peak: 0.11 * w.bulkhead, atk: 0.42, flt: { freq: 185 + Math.random() * 140, end: 110, Q: 7.5 } });
      this._timers.bulkhead = now + 4.4 + Math.random() * 4.8;
    }
    if (w.abyss > 0.25 && now >= this._timers.whale) {
      const dur = 3.2 + Math.random() * 1.8;
      const f0 = 38 + Math.random() * 18;
      this._tone(this.submix.wetExterior, { type: 'sine', f0, f1: f0 * 0.68, start: now, dur, peak: 0.22 * w.abyss, atk: 0.85 });
      this._tone(this.submix.wetExterior, { type: 'triangle', f0: f0 * 1.5, f1: f0 * 1.02, start: now + 0.18, dur: dur * 0.85, peak: 0.09 * w.abyss, atk: 0.65, flt: { type: 'lowpass', freq: 160, Q: 1.4 } });
      this._timers.whale = now + 7.5 + Math.random() * 6.5;
    }
    const stress = clamp(crushStress, 0, 1);
    if (stress > 0.08 && now >= this._timers.rivet) {
      const f0 = 1550 + Math.random() * 1450;
      this._tone(this.submix.dryCockpit, { type: 'triangle', f0, f1: f0 * 0.42, start: now, dur: 0.048, peak: 0.11 + stress * 0.12, atk: 0.002, flt: { freq: f0, Q: 5.5 } });
      this._noise(this.submix.wetExterior, { start: now, dur: 0.065, peak: 0.14 * stress, atk: 0.002, f0: 2100, f1: 620, Q: 3.0 });
      this._timers.rivet = now + Math.max(0.28, 1.85 - stress * 1.35 + Math.random() * 0.35);
    }
  }

  playBrineSizzleBurst(worldPos = null) {
    if (!this.attached || !this.ctx || !this.submix || this.ctx.currentTime < this._timers.brine) return;
    const now = this.ctx.currentTime;
    this._timers.brine = now + 0.35;
    this._noise(this._panner(worldPos, this.submix.wetExterior, 140), { start: now, dur: 0.24, peak: 0.28, atk: 0.012, f0: 4400, f1: 1850, Q: 2.2 });
  }

  /** 5th Adaptive Score Stem step callback synchronized to IronreefAudioStudio's 340ms beat grid. */
  stepExtractionStem(step, now) {
    if (!this.attached || !this.ctx || !this.submix?.stems?.extractionTension || this.extractionStemGain < 0.04) return;
    const stemOut = this.submix.stems.extractionTension;
    const noteHz = EXTRACTION_OSTINATO_HZ[step % EXTRACTION_OSTINATO_HZ.length];
    const urgent = this.extractionActive || this.bossPhase >= 2;
    if (urgent || step % 2 === 0) {
      this._tone(stemOut, { type: this.relicTier >= 2.5 ? 'sine' : 'triangle', f0: noteHz, start: now, dur: urgent ? 0.22 : 0.36, peak: step % 4 === 0 ? 0.16 : 0.095, flt: { freq: urgent ? 1350 : 1850, Q: 2.0 } });
    }
    if (this.relicTier >= 2.5 && step % 4 === 2) {
      this._tone(stemOut, { type: 'sine', f0: noteHz * 2.0, start: now, dur: 0.52, peak: this.relicTier >= 5.0 ? 0.11 : 0.07, atk: 0.018 });
    }
  }

  // --- Tactile v2.0 Combat & UX DSP Synthesis Cues (100% Procedural) ---

  playCounterParry(worldPos = null, isDeflect = true) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    if (!isDeflect) {
      this._tone(this._panner(worldPos, this.submix.wetExterior, 180), { type: 'sine', f0: 420, f1: 980, start: now, dur: 0.16, peak: 0.24 });
      this._tone(this.submix.dryCockpit, { type: 'triangle', f0: 1620, f1: 2180, start: now, dur: 0.075, peak: 0.14 });
      return;
    }
    this.studio?.triggerPriorityDuck(-6, 0.010, 0.30);
    const out = this._panner(worldPos, this.submix.priorityImpact, 360);
    for (const [f, pk, d] of [[587.33, 0.36, 0.62], [880.0, 0.28, 0.54], [1408.0, 0.22, 0.44], [2112.0, 0.14, 0.34]]) {
      this._tone(out, { type: 'triangle', f0: f, f1: f * 0.985, start: now, dur: d, peak: pk, atk: 0.003 });
    }
    this._tone(out, { type: 'sine', f0: 155, f1: 36, start: now, dur: 0.22, peak: 0.62, atk: 0.004 });
    this._noise(out, { start: now, dur: 0.16, peak: 0.46, atk: 0.002, f0: 3200, f1: 580, Q: 1.5 });
    this._tone(this.submix.dryCockpit, { type: 'sine', f0: 1760, f1: 2349.32, start: now + 0.02, dur: 0.20, peak: 0.20 });
  }

  playOverdrive(frameId = 'breaker', worldPos = null) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    this.studio?.triggerPriorityDuck(-6, 0.012, 0.48);
    const out = this._panner(worldPos, this.submix.priorityImpact, 420);
    const base = frameId === 'goliath' ? 72 : frameId === 'specter' ? 132 : 98;
    this._tone(out, { type: 'sawtooth', f0: base, f1: base * 5.4, start: now, dur: 0.78, peak: 0.38, atk: 0.06, flt: { type: 'lowpass', freq: 420, end: 2400, Q: 2.2 } });
    this._tone(out, { type: 'sine', f0: base * 0.65, f1: base * 1.4, start: now, dur: 0.68, peak: 0.56, atk: 0.04 });
    this._noise(out, { start: now, dur: 0.85, peak: 0.42, atk: 0.08, f0: 320, f1: 2200, Q: 1.6 });
    this._tone(this.submix.dryCockpit, { type: 'triangle', f0: 880, f1: 1760, start: now + 0.10, dur: 0.32, peak: 0.18 });
  }

  playMagLock(engaged = true, worldPos = null) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const out = this._panner(worldPos, this.submix.wetExterior, 180);
    if (engaged) {
      this._tone(out, { type: 'sine', f0: 118, f1: 32, start: now, dur: 0.22, peak: 0.58, atk: 0.004 });
      this._tone(out, { type: 'square', f0: 640, f1: 290, start: now + 0.012, dur: 0.09, peak: 0.22, flt: { freq: 920, Q: 4.0 } });
      this._tone(this.submix.dryCockpit, { type: 'triangle', f0: 1180, f1: 1560, start: now + 0.02, dur: 0.08, peak: 0.15 });
    } else {
      this._tone(out, { type: 'triangle', f0: 540, f1: 190, start: now, dur: 0.14, peak: 0.26 });
      this._tone(this.submix.dryCockpit, { type: 'sine', f0: 1420, f1: 880, start: now, dur: 0.07, peak: 0.11 });
    }
  }

  playHarpoonSlam(worldPos = null, isMine = false, intensity = 1.0) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const amp = clamp(intensity, 0.35, 1.5);
    this.studio?.triggerPriorityDuck(-6, 0.010, 0.34);
    const out = this._panner(worldPos, this.submix.priorityImpact, 380);
    this._tone(out, { type: 'sine', f0: isMine ? 136 : 112, f1: 26, start: now, dur: 0.36, peak: 0.72 * amp, atk: 0.005 });
    this._tone(out, { type: 'sawtooth', f0: isMine ? 490 : 340, f1: 115, start: now, dur: 0.24, peak: 0.34 * amp, flt: { freq: 780, end: 260, Q: 3.4 } });
    this._noise(out, { start: now, dur: isMine ? 0.42 : 0.28, peak: 0.48 * amp, f0: 1900, f1: 240, Q: 1.4 });
  }

  playRelicChime(tier = 1.0, worldPos = null) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const t = Number(tier) || 1.0;
    const notes = t >= 5.0 ? [587.33, 880, 1174.66, 1479.98, 1760] : t >= 2.5 ? [587.33, 698.46, 880, 1318.51] : [587.33, 880, 1174.66];
    if (t >= 5.0) this.studio?.triggerPriorityDuck(-4, 0.015, 0.42);
    const wet = this._panner(worldPos, this.submix.wetExterior, 240);
    notes.forEach((f, i) => {
      const t0 = now + i * 0.068;
      this._tone(this.submix.dryCockpit, { type: 'sine', f0: f, start: t0, dur: 0.48 + i * 0.08, peak: 0.16, atk: 0.006 });
      this._tone(wet, { type: 'triangle', f0: f * 0.5, start: t0, dur: 0.42, peak: 0.12, atk: 0.01 });
    });
  }

  playAugmentPick(rarity = 'common') {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const r = String(rarity || 'common').toLowerCase();
    const chord = r === 'relic' ? [293.66, 440, 587.33, 739.99, 880] : r === 'abyssal' ? [293.66, 440, 659.25, 739.99] : [523.25, 659.25, 783.99];
    chord.forEach((f, i) => this._tone(this.submix.dryCockpit, {
      type: i < 2 ? 'triangle' : 'sine', f0: f, start: now + i * 0.036, dur: r === 'relic' ? 0.62 : 0.36, peak: 0.14, atk: 0.012,
    }));
  }

  playQuickPing(type = 'attack', worldPos = null) {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const k = String(type || 'attack').toLowerCase();
    const seq = k === 'extract' ? [[980, 1860, 0.16]] : k === 'regroup' ? [[1174.66, 1174.66, 0.07], [1567.98, 1567.98, 0.12]]
      : k === 'relic' ? [[1760, 2637, 0.14]] : [[1960, 1480, 0.065], [1960, 1480, 0.085]];
    const wet = this._panner(worldPos, this.submix.wetExterior, 320);
    seq.forEach(([f0, f1, dur], i) => {
      const t0 = now + i * 0.078;
      this._tone(this.submix.dryCockpit, { type: 'triangle', f0, f1, start: t0, dur, peak: 0.15, atk: 0.004 });
      if (worldPos) this._tone(wet, { type: 'sine', f0, f1, start: t0, dur: dur * 1.25, peak: 0.22, atk: 0.006 });
    });
  }

  playRadioSquelch(phase = 'open', tone = 'pelagic') {
    if (!this.attached || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const isClose = phase === 'close';
    const k = String(tone || 'pelagic').toLowerCase();
    const dry = this.submix.dryCockpit;
    this._noise(dry, { start: now, dur: isClose ? 0.032 : 0.048, peak: k === 'hadal' ? 0.14 : 0.09, atk: 0.002, f0: k === 'hadal' ? 1180 : 1850, Q: k === 'hadal' ? 2.4 : 1.4 });
    if (isClose) {
      this._tone(dry, { type: 'sine', f0: 1520, f1: 1080, start: now, dur: 0.055, peak: 0.10 });
    } else if (k === 'alert') {
      this._tone(dry, { type: 'square', f0: 1860, start: now + 0.015, dur: 0.045, peak: 0.09, flt: { freq: 1900, Q: 2.2 } });
      this._tone(dry, { type: 'square', f0: 2220, start: now + 0.072, dur: 0.052, peak: 0.09, flt: { freq: 2100, Q: 2.2 } });
    } else if (k === 'hadal') {
      this._tone(dry, { type: 'sawtooth', f0: 940, f1: 710, start: now + 0.018, dur: 0.08, peak: 0.09, flt: { freq: 1100, Q: 3.0 } });
    } else {
      this._tone(dry, { type: 'triangle', f0: 1420, f1: 1780, start: now + 0.016, dur: 0.068, peak: 0.11 });
    }
  }

  dispose() {
    for (const src of this._continuousSources) { try { src.stop(); src.disconnect(); } catch (_) {} }
    this._continuousSources = [];
    this._nodes = {};
    this.ctx = this.submix = this._noiseBuf = null;
    this.attached = false;
  }
}
