// Ironreef v14.0: Adaptive Dopamine Harmonic WebAudio Engine.
// Pure WebAudio synthesis routed through audioStudio.submix.dryCockpit
// (strictly silent & safe in headless Node or suspended AudioContext; <= 200 LOC).

const PENTATONIC_HZ = Object.freeze([261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0]);

export function createV14DopamineAudio(audioStudio = null) {
  function getCtx() {
    const ctx = audioStudio?.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    return ctx;
  }
  function getDest(ctx) {
    return audioStudio?.submix?.dryCockpit || ctx.destination;
  }

  function playNote(ctx, dest, { freq = 440, delay = 0, dur = 0.22, gain = 0.11, type = 'triangle', bend = 1.0 } = {}) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (bend !== 1.0) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * bend), t0 + dur * 0.8);
    g.gain.setValueAtTime(0.0008, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0006, t0 + dur);
    osc.connect(g);
    g.connect(dest);
    osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  function playStyleRankUp(rankIndex = 1) {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const dest = getDest(ctx);
      const base = Math.min(PENTATONIC_HZ.length - 3, Math.max(0, Math.floor(rankIndex)));
      playNote(ctx, dest, { freq: PENTATONIC_HZ[base], delay: 0.0, dur: 0.20, gain: 0.11, type: 'triangle' });
      playNote(ctx, dest, { freq: PENTATONIC_HZ[base + 1], delay: 0.06, dur: 0.24, gain: 0.12, type: 'triangle' });
      playNote(ctx, dest, { freq: PENTATONIC_HZ[base + 2], delay: 0.12, dur: 0.34, gain: 0.13, type: 'sine' });
    } catch (_) {}
  }

  function playLootChime(rarityId = 'common') {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const dest = getDest(ctx);
      const isMythic = rarityId === 'mythic';
      const isSov = rarityId === 'sovereign';
      const notes = isMythic ? [523.25, 659.25, 783.99, 1046.5] : isSov ? [440, 587.33, 880] : [392, 523.25];
      notes.forEach((f, idx) => {
        playNote(ctx, dest, { freq: f, delay: idx * 0.055, dur: isMythic ? 0.42 : 0.28, gain: isMythic ? 0.13 : 0.10, type: idx % 2 === 0 ? 'sine' : 'triangle' });
      });
    } catch (_) {}
  }

  function playCinematicBramm() {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const dest = getDest(ctx);
      playNote(ctx, dest, { freq: 72, delay: 0.0, dur: 0.85, gain: 0.16, type: 'sawtooth', bend: 0.78 });
      playNote(ctx, dest, { freq: 144, delay: 0.02, dur: 0.78, gain: 0.11, type: 'triangle', bend: 0.92 });
      playNote(ctx, dest, { freq: 587.33, delay: 0.14, dur: 0.55, gain: 0.07, type: 'sine', bend: 1.03 });
    } catch (_) {}
  }

  function playForgeAnvil() {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const dest = getDest(ctx);
      playNote(ctx, dest, { freq: 640, delay: 0.0, dur: 0.18, gain: 0.12, type: 'square', bend: 1.18 });
      playNote(ctx, dest, { freq: 960, delay: 0.04, dur: 0.28, gain: 0.10, type: 'triangle', bend: 1.06 });
    } catch (_) {}
  }

  function playCritPing(isBreach = false) {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const dest = getDest(ctx);
      // Warm damped sub-thump + low-harmonic tactile click (zero upward Pong chirp)
      playNote(ctx, dest, { freq: isBreach ? 148 : 132, delay: 0, dur: 0.065, gain: isBreach ? 0.10 : 0.075, type: 'sine', bend: 0.38 });
      playNote(ctx, dest, { freq: isBreach ? 420 : 340, delay: 0, dur: 0.032, gain: isBreach ? 0.055 : 0.042, type: 'sine', bend: 0.72 });
    } catch (_) {}
  }

  return { playStyleRankUp, playLootChime, playCinematicBramm, playForgeAnvil, playCritPing };
}
