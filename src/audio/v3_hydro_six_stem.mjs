// Ironreef v3.0: Abyssal Descent — 6th Adaptive Music Stem & Tactile Wet/Dry Foley
// Deep-Shelf Pressure Ostinato (D-Phrygian arpeggio + brass swell), Wet Exterior Dive-Bell /
// Cursed Relic Hum / Elite Telegraph foley, and strict Dry Cockpit Glass-Blade UI foley.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const DEEP_SHELF_PHRYGIAN_HZ = Object.freeze([
  73.42, 110.0, 146.83, 155.56, 146.83, 110.0, 87.31, 77.78,
  73.42, 116.54, 146.83, 174.61, 155.56, 130.81, 110.0, 77.78,
]);

const DEEP_SHELF_BRASS_DYADS = Object.freeze([
  [73.42, 110.0], [77.78, 116.54], [87.31, 130.81], [73.42, 155.56],
]);

export function normalizeShelfTier(shelfTier = 1, depthM = 20) {
  if (typeof shelfTier === 'string') {
    const s = shelfTier.toUpperCase();
    if (s.includes('3') || s.includes('HADAL')) return 3;
    if (s.includes('2') || s.includes('TWILIGHT') || s.includes('DREADNOUGHT')) return 2;
    if (s.includes('1') || s.includes('SHALLOW') || s.includes('CORAL')) return 1;
  }
  const n = Number(shelfTier);
  if (Number.isFinite(n) && n >= 1) return clamp(Math.round(n), 1, 3);
  const d = Math.max(0, Number(depthM) || 0);
  return d >= 285 ? 3 : d >= 125 ? 2 : 1;
}

/** Target gain [0..0.84] for Stem 6 (Deep-Shelf Pressure Ostinato) across Twilight/Dive-Bell/Hadal. */
export function computeDeepShelfStemGain({
  depthM = 20, shelfTier = 1, diveBellActive = false, curseStacks = 0,
  bossProximity = 0, combatIntensity = 0, descentCount = 0,
} = {}) {
  const depth = Math.max(0, Number(depthM) || 0);
  const shelf = Math.max(normalizeShelfTier(shelfTier, depth), depth >= 285 ? 3 : depth >= 125 ? 2 : 1);
  const stacks = Math.max(0, Number(curseStacks) || 0);
  const boss = clamp(Number(bossProximity) || 0, 0, 1);
  const combat = clamp(Number(combatIntensity) || 0, 0, 1);
  const descents = Math.max(0, Number(descentCount) || 0);
  if (shelf <= 1 && depth < 110 && !diveBellActive && stacks <= 0 && descents <= 0 && boss < 0.35) return 0.0;

  let gain = shelf >= 3 || depth >= 285
    ? 0.42 + clamp((depth - 285) / 220, 0, 1) * 0.14
    : shelf === 2 || depth >= 110
      ? 0.22 + clamp((depth - 110) / 175, 0, 1) * 0.20
      : 0.0;
  if (diveBellActive) gain += 0.26;
  if (stacks > 0) gain += Math.min(0.22, stacks * 0.055);
  gain += boss * 0.24 + combat * 0.12 + Math.min(0.14, descents * 0.05);
  return Math.round(clamp(gain, 0, 0.84) * 1000) / 1000;
}

function makeNoiseBuf(ctx) {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;
  try {
    const len = Math.max(1024, Math.floor((ctx.sampleRate || 44100) * 0.6));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    return buf;
  } catch (_) { return null; }
}

export function createV3HydroSixStem(ctx, buses = {}) {
  const wetBus = buses?.wetExterior || buses?.wet || null;
  const dryBus = buses?.dryCockpit || buses?.dry || null;
  const scoreBus = buses?.score || buses?.music || wetBus || null;
  const makePanner = typeof buses?.makeSpatialPanner === 'function' ? buses.makeSpatialPanner : null;
  const duckFn = typeof buses?.triggerPriorityDuck === 'function' ? buses.triggerPriorityDuck : null;
  const noiseBuf = buses?.noiseBuf || makeNoiseBuf(ctx);

  let stemNode = null;
  if (ctx && scoreBus && typeof ctx.createGain === 'function') {
    stemNode = buses?.stems?.deepShelfOstinato || ctx.createGain();
    if (!buses?.stems?.deepShelfOstinato) {
      stemNode.gain.value = 0.0;
      stemNode.connect(scoreBus);
      if (buses?.stems && typeof buses.stems === 'object') buses.stems.deepShelfOstinato = stemNode;
    }
  }

  const state = {
    shelfTier: 1, depthM: 20, curseStacks: 0, diveBellActive: false,
    bossProximity: 0, combatIntensity: 0, descentCount: 0,
    stemGain: 0.0, humGain: 0.0, cursePhase: 0.0,
  };
  let humOscA = null, humOscB = null, humFilter = null, humGainNode = null, disposed = false;

  const wetDest = (pos, maxDist = 280) => (!wetBus ? null : pos && makePanner ? makePanner(pos, wetBus, maxDist) : wetBus);

  const makeEnv = (t0, dur, peak, atk = 0.006) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0008, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.001, peak), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + Math.max(atk + 0.01, dur));
    return g;
  };

  const tone = (dest, { type = 'sine', f0, f1 = null, start, dur, peak, atk = 0.006, flt = null }) => {
    if (!ctx || !dest || disposed) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(18, f0), start);
    if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(18, f1), start + dur);
    const env = makeEnv(start, dur, peak, atk);
    if (flt) {
      const bq = ctx.createBiquadFilter();
      bq.type = flt.type || 'bandpass';
      bq.frequency.setValueAtTime(Math.max(20, flt.freq || 1000), start);
      if (flt.end) bq.frequency.exponentialRampToValueAtTime(Math.max(20, flt.end), start + dur);
      if (flt.Q) bq.Q.value = flt.Q;
      osc.connect(bq); bq.connect(env);
    } else osc.connect(env);
    env.connect(dest); osc.start(start); osc.stop(start + dur + 0.025);
  };

  const noise = (dest, { start, dur, peak, atk = 0.004, type = 'bandpass', f0 = 1400, f1 = null, Q = 1.6, rate = 1.0 }) => {
    if (!ctx || !dest || !noiseBuf || disposed) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.playbackRate.value = rate;
    const bq = ctx.createBiquadFilter();
    bq.type = type; bq.Q.value = Q;
    bq.frequency.setValueAtTime(Math.max(30, f0), start);
    if (f1 !== null) bq.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + dur);
    const env = makeEnv(start, dur, peak, atk);
    src.connect(bq); bq.connect(env); env.connect(dest);
    src.start(start); src.stop(start + dur + 0.025);
  };

  function ensureHumNodes() {
    if (humGainNode || !ctx || !wetBus || disposed) return Boolean(humGainNode);
    humOscA = ctx.createOscillator(); humOscA.type = 'sine'; humOscA.frequency.value = 38.89;
    humOscB = ctx.createOscillator(); humOscB.type = 'triangle'; humOscB.frequency.value = 55.0;
    humFilter = ctx.createBiquadFilter(); humFilter.type = 'lowpass'; humFilter.frequency.value = 128; humFilter.Q.value = 1.4;
    humGainNode = ctx.createGain(); humGainNode.gain.value = 0.0;
    humOscA.connect(humFilter); humOscB.connect(humFilter); humFilter.connect(humGainNode); humGainNode.connect(wetBus);
    humOscA.start(); humOscB.start();
    return true;
  }

  /** Wet Exterior: subtle deep sub-harmonic pulse while carrying Cursed Relics. */
  function updateCurseResonanceHum(curseStacks = 0, dt = 0.016) {
    const stacks = Math.max(0, Number(curseStacks) || 0);
    state.curseStacks = stacks;
    if (stacks <= 0) {
      state.humGain = 0.0;
      if (humGainNode && ctx && !disposed) humGainNode.gain.setTargetAtTime(0.0, ctx.currentTime, 0.18);
      return 0.0;
    }
    const stepDt = clamp(Number(dt) || 0.016, 0, 0.25);
    state.cursePhase = (state.cursePhase + stepDt * (0.85 + Math.min(stacks, 6) * 0.32)) % 1.0;
    const pulse = 0.68 + 0.32 * Math.sin(state.cursePhase * Math.PI * 2);
    state.humGain = Math.round(clamp(0.032 + stacks * 0.024, 0, 0.175) * pulse * 10000) / 10000;
    if (ensureHumNodes() && ctx) {
      const now = ctx.currentTime;
      humOscA.frequency.setTargetAtTime(38.89 + Math.min(stacks, 6) * 0.65, now, 0.15);
      humOscB.frequency.setTargetAtTime(55.0 + Math.sin(state.cursePhase * Math.PI * 2) * 1.4, now, 0.15);
      humFilter.frequency.setTargetAtTime(112 + stacks * 16, now, 0.15);
      humGainNode.gain.setTargetAtTime(state.humGain, now, 0.09);
    }
    return state.humGain;
  }

  function setShelfAndCurseIntensity(paramsOrShelf = {}, curseStacksArg = undefined, extra = undefined) {
    const o = paramsOrShelf && typeof paramsOrShelf === 'object'
      ? paramsOrShelf
      : { ...(extra && typeof extra === 'object' ? extra : {}), shelfTier: paramsOrShelf, curseStacks: curseStacksArg };
    if (o.depthM !== undefined) state.depthM = Math.max(0, Number(o.depthM) || 0);
    if (o.shelfTier !== undefined || o.currentShelf !== undefined) state.shelfTier = normalizeShelfTier(o.shelfTier ?? o.currentShelf, state.depthM);
    else if (o.depthM !== undefined) state.shelfTier = normalizeShelfTier(null, state.depthM);
    if (o.curseStacks !== undefined) state.curseStacks = Math.max(0, Number(o.curseStacks) || 0);
    if (o.diveBellActive !== undefined) state.diveBellActive = Boolean(o.diveBellActive);
    if (o.bossProximity !== undefined) state.bossProximity = clamp(Number(o.bossProximity) || 0, 0, 1);
    if (o.combatIntensity !== undefined) state.combatIntensity = clamp(Number(o.combatIntensity) || 0, 0, 1);
    if (o.descentCount !== undefined) state.descentCount = Math.max(0, Number(o.descentCount) || 0);

    state.stemGain = computeDeepShelfStemGain(state);
    if (stemNode && ctx && !disposed) stemNode.gain.setTargetAtTime(state.stemGain, ctx.currentTime, 0.24);
    updateCurseResonanceHum(state.curseStacks, o.dt ?? 0.016);
    return { ...state };
  }

  /** 6th Adaptive Music Stem step (340ms grid): pulsing D-Phrygian arpeggio + deep brass dyad swell. */
  function stepDeepShelfStem(step, now) {
    if (!ctx || !stemNode || disposed || state.stemGain < 0.04) return;
    const t = typeof now === 'number' ? now : ctx.currentTime;
    const idx = ((step | 0) % 16 + 16) % 16;
    const noteHz = DEEP_SHELF_PHRYGIAN_HZ[idx];
    const urgent = state.diveBellActive || state.shelfTier >= 3 || state.bossProximity >= 0.45;
    if (urgent || idx % 2 === 0) {
      tone(stemNode, {
        type: 'triangle', f0: noteHz, f1: noteHz * (idx % 4 === 3 ? 0.985 : 1.0), start: t,
        dur: urgent ? 0.25 : 0.34, peak: idx % 4 === 0 ? 0.165 : 0.105, atk: 0.014,
        flt: { type: 'lowpass', freq: 340 + state.combatIntensity * 380 + (urgent ? 180 : 0), end: 210, Q: 2.2 },
      });
    }
    if (idx % (urgent ? 4 : 8) === 0) {
      const dyad = DEEP_SHELF_BRASS_DYADS[(idx >> 2) % DEEP_SHELF_BRASS_DYADS.length];
      for (let i = 0; i < dyad.length; i++) {
        tone(stemNode, {
          type: i === 0 ? 'sawtooth' : 'triangle', f0: dyad[i], f1: dyad[i] * 0.992, start: t,
          dur: urgent ? 1.25 : 1.95, peak: i === 0 ? 0.115 : 0.075, atk: 0.24,
          flt: { type: 'lowpass', freq: 190, end: urgent ? 580 : 420, Q: 1.8 },
        });
      }
    }
  }

  /** Wet Exterior: hydraulic pressure-lock clank + compressed ballast hiss on Bank/Descend. */
  function playDiveBellLock(action = 'bank', worldPos = null) {
    const out = wetDest(worldPos, 340);
    if (!ctx || !out || disposed) return;
    const now = ctx.currentTime;
    const mode = String(action || 'bank').toLowerCase();
    const isDescend = mode === 'descend' || mode === 'push';
    const isVote = mode === 'vote' || mode === 'cancel';
    if (!isVote && duckFn) duckFn(-5, 0.012, 0.38);

    const clankHz = isDescend ? 235 : isVote ? 340 : 295;
    tone(out, { type: 'square', f0: clankHz, f1: clankHz * 0.36, start: now, dur: isVote ? 0.09 : 0.17, peak: isVote ? 0.22 : 0.38, atk: 0.003, flt: { type: 'bandpass', freq: clankHz * 2.1, end: clankHz * 0.9, Q: 3.8 } });
    if (!isVote) {
      tone(out, { type: 'triangle', f0: isDescend ? 370 : 490, f1: isDescend ? 115 : 220, start: now + 0.065, dur: 0.20, peak: 0.34, atk: 0.004, flt: { type: 'bandpass', freq: 720, end: 290, Q: 3.2 } });
      tone(out, { type: 'sine', f0: isDescend ? 94 : 118, f1: isDescend ? 30 : 44, start: now + 0.02, dur: isDescend ? 0.48 : 0.34, peak: isDescend ? 0.62 : 0.48, atk: 0.006 });
    }
    noise(out, { start: now + (isVote ? 0.02 : 0.09), dur: isDescend ? 0.66 : isVote ? 0.15 : 0.48, peak: isVote ? 0.18 : 0.36, atk: 0.018, f0: isDescend ? 1650 : 2200, f1: isDescend ? 280 : 540, Q: 1.7, rate: isDescend ? 0.78 : 1.05 });
  }

  /** Wet Exterior: Gold parryable vs Crimson unblockable Elite/Boss telegraph warning chirp. */
  function playEliteTelegraphChirp(unblockable = false, worldPos = null) {
    const out = wetDest(worldPos, 300);
    if (!ctx || !out || disposed) return;
    const now = ctx.currentTime;
    if (!unblockable) {
      tone(out, { type: 'triangle', f0: 1318.51, f1: 1975.53, start: now, dur: 0.14, peak: 0.28, atk: 0.004 });
      tone(out, { type: 'sine', f0: 2637.02, f1: 2960.0, start: now + 0.035, dur: 0.19, peak: 0.19, atk: 0.004 });
      return;
    }
    for (let p = 0; p < 2; p++) {
      const t0 = now + p * 0.095;
      tone(out, { type: 'sawtooth', f0: 932.33, f1: 440.0, start: t0, dur: 0.088, peak: 0.30, atk: 0.003, flt: { type: 'bandpass', freq: 1180, end: 520, Q: 3.4 } });
      tone(out, { type: 'square', f0: 659.25, f1: 311.13, start: t0, dur: 0.085, peak: 0.18, atk: 0.003, flt: { type: 'bandpass', freq: 920, Q: 2.8 } });
    }
  }

  /** Dry Cockpit UI foley: micro high-pass sonar hover tick (strictly dry bus). */
  function playGlassBladeHover() {
    if (!ctx || !dryBus || disposed) return;
    tone(dryBus, { type: 'sine', f0: 3450, f1: 4380, start: ctx.currentTime, dur: 0.026, peak: 0.055, atk: 0.002, flt: { type: 'highpass', freq: 2200, Q: 0.9 } });
  }

  /** Dry Cockpit UI foley: tactile dual-harmonic Glass-Blade lock chime (strictly dry bus). */
  function playGlassBladeConfirm() {
    if (!ctx || !dryBus || disposed) return;
    const now = ctx.currentTime;
    tone(dryBus, { type: 'triangle', f0: 1760, f1: 2637.02, start: now, dur: 0.072, peak: 0.105, atk: 0.003, flt: { type: 'highpass', freq: 1200, Q: 0.8 } });
    tone(dryBus, { type: 'sine', f0: 3520, f1: 3520, start: now + 0.024, dur: 0.095, peak: 0.075, atk: 0.003, flt: { type: 'highpass', freq: 1600, Q: 0.8 } });
  }

  /** Dry Cockpit UI foley: clean pressurized tab toggle click (strictly dry bus). */
  function playTabSwitch() {
    if (!ctx || !dryBus || disposed) return;
    const now = ctx.currentTime;
    noise(dryBus, { start: now, dur: 0.022, peak: 0.08, atk: 0.001, f0: 2900, f1: 1850, Q: 3.2 });
    tone(dryBus, { type: 'triangle', f0: 2340, f1: 1620, start: now + 0.006, dur: 0.036, peak: 0.085, atk: 0.002, flt: { type: 'highpass', freq: 1100, Q: 0.9 } });
  }

  /** Dry Cockpit UI foley: crisp Mission Guidance [H] toggle chirp (strictly dry bus). */
  function playGuidanceToggle(enabled = true) {
    if (!ctx || !dryBus || disposed) return;
    const now = ctx.currentTime;
    if (enabled) {
      tone(dryBus, { type: 'sine', f0: 1960, f1: 2637.02, start: now, dur: 0.055, peak: 0.095, atk: 0.002, flt: { type: 'highpass', freq: 1200, Q: 0.8 } });
      tone(dryBus, { type: 'triangle', f0: 2960, f1: 3520, start: now + 0.042, dur: 0.075, peak: 0.08, atk: 0.002, flt: { type: 'highpass', freq: 1500, Q: 0.8 } });
    } else {
      tone(dryBus, { type: 'sine', f0: 2480, f1: 1560, start: now, dur: 0.068, peak: 0.085, atk: 0.002, flt: { type: 'highpass', freq: 1100, Q: 0.8 } });
    }
  }

  /** Dynamic Exploration-to-Combat Hydrophone Mix: lush harmonic discovery swell on stage advance, landmarks & SOS logs. */
  function playDiscoverySwell(kind = 'stage', worldPos = null) {
    if (!ctx || disposed) return;
    const now = ctx.currentTime;
    const mode = String(kind || 'stage').toLowerCase();
    const wetOut = wetDest(worldPos, 320);
    const isExtract = mode.includes('extract');
    const isLandmark = mode.includes('landmark');
    const isSos = mode.includes('sos') || mode.includes('story');

    if ((isExtract || mode.includes('stage')) && duckFn) duckFn(-4, 0.018, 0.65);

    // Warm underwater D-Dorian / Lydian harmonic swell pad on Wet Exterior
    const padNotes = isExtract
      ? [293.66, 440.0, 587.33, 880.0]
      : isLandmark
        ? [220.0, 329.63, 440.0]
        : isSos
          ? [293.66, 440.0, 659.25]
          : [293.66, 440.0, 587.33, 739.99];
    if (wetOut) {
      for (let i = 0; i < padNotes.length; i++) {
        const t0 = now + i * (isLandmark ? 0.14 : 0.085);
        tone(wetOut, {
          type: i === 0 ? 'triangle' : 'sine',
          f0: padNotes[i],
          f1: padNotes[i] * 1.004,
          start: t0,
          dur: isLandmark ? 1.65 : isExtract ? 1.45 : 1.15,
          peak: (isLandmark ? 0.12 : 0.15) / (1 + i * 0.22),
          atk: isLandmark ? 0.34 : 0.14,
          flt: { type: 'lowpass', freq: isLandmark ? 860 : 1280, end: 420, Q: 1.2 },
        });
      }
    }

    // Crisp crystalline Dry Cockpit harmonic shimmer (unfiltered 2-5 kHz presence)
    if (dryBus) {
      const shimmer = isExtract ? [1174.66, 1760.0, 2349.32] : isSos ? [1318.51, 1975.53] : isLandmark ? [880.0, 1318.51] : [1174.66, 1479.98, 1760.0];
      for (let i = 0; i < shimmer.length; i++) {
        const t0 = now + 0.04 + i * 0.068;
        tone(dryBus, {
          type: 'sine',
          f0: shimmer[i],
          start: t0,
          dur: 0.42 + i * 0.08,
          peak: isLandmark ? 0.065 : 0.10,
          atk: 0.012,
        });
      }
    }
  }

  /** Spatial gun-muzzle mechanical percussion (breech/bolt click) + pressurized hydraulic recoil cue. */
  function playMuzzleMechanics(weaponType = 'cavitation_bolt', worldPos = null) {
    const out = wetDest(worldPos, 210);
    if (!ctx || !out || disposed) return;
    const now = ctx.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;
    const wt = String(weaponType || 'cavitation_bolt').toLowerCase();

    const isHeavy = wt === 'plasma_lance' || wt === 'depth_mortar' || wt === 'torpedo' || wt === 'emp_torpedo';
    const isRail = wt === 'rail_flechette';
    const isHarpoon = wt === 'harpoon';

    // Layer 1: Crisp metallic breech/bolt percussion transient
    const boltHz = isRail ? 2450 : isHarpoon ? 640 : isHeavy ? 520 : 1280;
    tone(out, {
      type: isRail ? 'square' : 'triangle',
      f0: boltHz * jitter,
      f1: boltHz * 0.34 * jitter,
      start: now,
      dur: isHeavy ? 0.062 : 0.038,
      peak: isHeavy ? 0.34 : 0.24,
      atk: 0.002,
      flt: { type: 'bandpass', freq: boltHz * 1.4, end: boltHz * 0.6, Q: 3.4 },
    });

    // Layer 2: Hydraulic recoil piston thump & damping cushion
    tone(out, {
      type: 'sine',
      f0: (isHeavy ? 132 : isHarpoon ? 148 : 168) * jitter,
      f1: isHeavy ? 38 : 54,
      start: now + 0.004,
      dur: isHeavy ? 0.135 : 0.082,
      peak: isHeavy ? 0.44 : 0.30,
      atk: 0.003,
    });

    // Layer 3: Brief muzzle barrel cavitation vent burst
    noise(out, {
      start: now,
      dur: isHeavy ? 0.085 : 0.048,
      peak: isHeavy ? 0.24 : 0.16,
      atk: 0.002,
      f0: isRail ? 3400 : isHeavy ? 1450 : 2350,
      f1: isHeavy ? 340 : 620,
      Q: 1.9,
      rate: jitter,
    });
  }

  function dispose() {
    disposed = true;
    for (const n of [humOscA, humOscB]) if (n) { try { n.stop(); n.disconnect(); } catch (_) {} }
    for (const n of [humFilter, humGainNode, stemNode]) if (n) { try { n.disconnect(); } catch (_) {} }
    humOscA = humOscB = humFilter = humGainNode = null;
  }

  return {
    stemNode, setShelfAndCurseIntensity, stepDeepShelfStem,
    playDiveBellLock, updateCurseResonanceHum, playEliteTelegraphChirp,
    playGlassBladeHover, playGlassBladeConfirm, playTabSwitch,
    playGuidanceToggle, playDiscoverySwell, playMuzzleMechanics,
    getState: () => ({ ...state, attached: Boolean(ctx && !disposed) }),
    dispose,
  };
}
