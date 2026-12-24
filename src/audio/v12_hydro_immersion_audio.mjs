// Ironreef v12.0: Procedural Underwater Immersion Audio & Celebratory Chimes.
// Velocity-coupled hydrophone water-rush bed routed into wetExterior bus +
// crisp WebAudio harmonic cues for upgrades, rewards, quests, level-ups & waypoint tracking.

export function createV12HydroImmersionAudio(audioCtx, wetBus, dryBus) {
  let rushGain = null;
  let rushFilter = null;
  let rushSrc = null;
  let initialized = false;
  let lastDepthTier = 0;

  function ensureHydroRushBed() {
    if (initialized || !audioCtx || typeof audioCtx.createBuffer !== 'function') return;
    initialized = true;
    try {
      const len = audioCtx.sampleRate * 2;
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = (Math.random() * 2 - 1) * 0.45;
        lastOut = (lastOut + 0.04 * white) / 1.04;
        data[i] = lastOut * 2.8;
      }
      rushSrc = audioCtx.createBufferSource();
      rushSrc.buffer = buf;
      rushSrc.loop = true;
      rushFilter = audioCtx.createBiquadFilter();
      rushFilter.type = 'lowpass';
      rushFilter.frequency.value = 180;
      rushGain = audioCtx.createGain();
      rushGain.gain.value = 0.0001;
      rushSrc.connect(rushFilter);
      rushFilter.connect(rushGain);
      rushGain.connect(wetBus || audioCtx.destination);
      rushSrc.start();
    } catch (_) {}
  }

  function playTone(freqStart, freqEnd, durSec = 0.22, gainPeak = 0.14, delaySec = 0, type = 'triangle') {
    if (!audioCtx || audioCtx.state !== 'running') return;
    try {
      const now = audioCtx.currentTime + delaySec;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durSec);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gainPeak, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
      osc.connect(g);
      g.connect(dryBus || audioCtx.destination);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(now);
      osc.stop(now + durSec + 0.03);
    } catch (_) {}
  }

  function playCreak(depthM) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const filt = audioCtx.createBiquadFilter();
      const g = audioCtx.createGain();
      osc.type = 'sawtooth';
      const base = depthM > 800 ? 64 : 88;
      osc.frequency.setValueAtTime(base * 1.18, now);
      osc.frequency.exponentialRampToValueAtTime(base * 0.68, now + 1.35);
      filt.type = 'bandpass';
      filt.frequency.value = 190;
      filt.Q.value = 4.2;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
      osc.connect(filt); filt.connect(g); g.connect(wetBus || audioCtx.destination);
      osc.onended = () => { try { osc.disconnect(); filt.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(now);
      osc.stop(now + 1.5);
    } catch (_) {}
  }

  return {
    update(speedMps = 0, depthM = 0, active = true) {
      if (!audioCtx || audioCtx.state !== 'running') return;
      ensureHydroRushBed();
      if (rushGain && rushFilter) {
        const targetG = active ? Math.min(0.11, 0.012 + speedMps * 0.0032) : 0.0001;
        const targetHz = active ? Math.min(760, 160 + speedMps * 24) : 160;
        rushGain.gain.setTargetAtTime(targetG, audioCtx.currentTime, 0.12);
        rushFilter.frequency.setTargetAtTime(targetHz, audioCtx.currentTime, 0.14);
      }
      const tier = depthM >= 1000 ? 3 : depthM >= 500 ? 2 : depthM >= 200 ? 1 : 0;
      if (tier > lastDepthTier && active) {
        lastDepthTier = tier;
        playCreak(depthM);
      } else if (tier < lastDepthTier) {
        lastDepthTier = tier;
      }
    },
    playUpgradeChime: () => { playTone(392, 587, 0.16, 0.13, 0); playTone(587, 784, 0.26, 0.14, 0.09); },
    playRewardChime: () => { playTone(523, 659, 0.14, 0.13, 0); playTone(659, 784, 0.16, 0.13, 0.08); playTone(784, 1046, 0.30, 0.14, 0.16); },
    playQuestComplete: () => { playTone(440, 554, 0.16, 0.12, 0); playTone(554, 659, 0.18, 0.12, 0.10); playTone(659, 880, 0.36, 0.15, 0.20); },
    playLevelUp: () => { playTone(330, 440, 0.16, 0.14, 0); playTone(440, 554, 0.18, 0.14, 0.09); playTone(554, 659, 0.20, 0.14, 0.18); playTone(659, 880, 0.42, 0.16, 0.28); },
    playCoachTick: () => playTone(660, 880, 0.10, 0.10, 0, 'sine'),
    dispose: () => { try { rushSrc?.stop(); rushSrc?.disconnect(); rushFilter?.disconnect(); rushGain?.disconnect(); } catch (_) {} },
  };
}
