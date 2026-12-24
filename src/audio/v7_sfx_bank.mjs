// Ironreef v7.0 — Mastered 48 kHz Ogg Vorbis SFX Container Bank with
// No-Repeat-Last-3 Randomization (±35 cents / ±1.5 dB), Abyssal Convolver IR Reverb,
// HRTF Panner Cleanup, and live `window.__ironreefAudioTransients` instrumentation.

export const V7_SFX_GROUPS = Object.freeze({
  autocannon: ['autocannon_shot_0', 'autocannon_shot_1', 'autocannon_shot_2'],
  torpedo: ['torpedo_launch_0', 'torpedo_launch_1'],
  harpoon_fire: ['harpoon_fire'],
  harpoon_latch: ['harpoon_latch'],
  harpoon_winch: ['harpoon_winch_loop'],
  breach_rip: ['breach_rip'],
  hit_armor: ['hit_armor_0', 'hit_armor_1', 'hit_armor_2'],
  hit_crit: ['hit_crit'],
  parry: ['parry_clang'],
  hydro_graze: ['hydro_graze'],
  stagger_break: ['stagger_break'],
  enemy_shatter: ['enemy_shatter'],
  mine_beep: ['mine_arm_beep'],
  mine_detonate: ['mine_detonate'],
  player_damage: ['player_damage_thud'],
  footstep: ['footstep_mech_0', 'footstep_mech_1'],
  thruster: ['thruster_burst'],
  sonar_ping: ['sonar_ping'],
  sonar_echo: ['sonar_echo'],
  dive_intro: ['dive_splash_intro'],
  hull_groan: ['hull_crush_groan'],
  repair: ['repair_chime'],
  salvage: ['salvage_pickup'],
  charybdis_roar: ['charybdis_roar'],
  kraken_charge: ['kraken_laser_charge'],
  ui_click: ['ui_click'],
  ui_confirm: ['ui_confirm'],
  ui_deploy: ['ui_deploy'],
});

export function createV7SfxBank(audioCtx, wetBus, dryBus, { baseUrl = './assets/audio/sfx/', sharedReverb = null, voiceBudget = null } = {}) {
  const buffers = new Map();
  const lastPlayed = new Map();
  const lastGroupPlayMs = new Map();
  const GROUP_COOLDOWN_MS = { autocannon: 45, hit_armor: 45, hit_crit: 45, hydro_graze: 55 };
  let loading = false;
  let loaded = false;

  // Avoid double reverb send: when parent IronreefAudioStudio passes sharedReverb,
  // wetBus already routes through wetLowpass -> _abyssReverb, so an extra send would double-wet every hit.
  let reverbSend = null;
  if (!sharedReverb && audioCtx && wetBus && typeof audioCtx.createConvolver === 'function') {
    try {
      const len = Math.floor(audioCtx.sampleRate * 1.4);
      const ir = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        let seed = ch === 0 ? 1337 : 7919;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const n = ((seed / 4294967296) * 2 - 1);
          const env = Math.exp(-i / (audioCtx.sampleRate * 0.42));
          d[i] = n * env * 0.28;
        }
      }
      const conv = audioCtx.createConvolver();
      conv.buffer = ir;
      const sendGain = audioCtx.createGain();
      sendGain.gain.value = 0.22;
      sendGain.connect(conv);
      conv.connect(wetBus);
      reverbSend = sendGain;
    } catch (_) {
      reverbSend = null;
    }
  }

  function recordTransient(groupKey) {
    if (typeof window === 'undefined') return;
    const arr = (window.__ironreefAudioTransients = window.__ironreefAudioTransients || []);
    const nowSec = typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000;
    arr.push({ key: groupKey, t: +nowSec.toFixed(3) });
    if (arr.length > 64) arr.shift();
  }

  function pickVariant(groupKey) {
    const list = V7_SFX_GROUPS[groupKey];
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0];
    const recent = lastPlayed.get(groupKey) || [];
    const pool = list.filter((k) => !recent.includes(k));
    const pick = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : list[Math.floor(Math.random() * list.length)];
    recent.push(pick);
    if (recent.length > Math.min(3, list.length - 1)) recent.shift();
    lastPlayed.set(groupKey, recent);
    return pick;
  }

  async function preloadAll() {
    if (loading || loaded || !audioCtx || typeof fetch !== 'function') return false;
    loading = true;
    const names = Array.from(new Set(Object.values(V7_SFX_GROUPS).flat()));
    let cursor = 0;
    const worker = async () => {
      while (cursor < names.length) {
        const name = names[cursor++];
        try {
          const res = await fetch(`${baseUrl}${name}.ogg`);
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(buf);
          buffers.set(name, decoded);
        } catch (_) {}
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(4, names.length); i++) workers.push(worker());
    await Promise.all(workers);
    loaded = true;
    loading = false;
    return true;
  }

  function play(groupKey, { gain = 0.72, dry = false, worldPos = null, detuneCents = null, delaySec = 0 } = {}) {
    if (!audioCtx || audioCtx.state !== 'running') return false;
    const cdMs = GROUP_COOLDOWN_MS[groupKey] || 0;
    if (cdMs > 0) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prevMs = lastGroupPlayMs.get(groupKey) || 0;
      if (nowMs - prevMs < cdMs) return false;
      lastGroupPlayMs.set(groupKey, nowMs);
    }
    const name = pickVariant(groupKey);
    const buffer = name ? buffers.get(name) : null;
    if (!buffer) return false;
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    // ±35 cents pitch & ±1.5 dB loudness randomization prevents machine-gun fatigue
    const cents = detuneCents != null ? detuneCents : (Math.random() * 70 - 35);
    src.detune.value = cents;
    const dbJitter = 10 ** (((Math.random() * 3.0 - 1.5) / 20));
    const g = audioCtx.createGain();
    g.gain.value = Math.max(0.0, Math.min(1.4, gain * dbJitter));

    let panner = null;
    if (worldPos && !dry && typeof audioCtx.createPanner === 'function') {
      panner = audioCtx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 12;
      panner.maxDistance = 260;
      panner.rolloffFactor = 1.15;
      panner.positionX.value = worldPos[0] || 0;
      panner.positionY.value = worldPos[1] || 0;
      panner.positionZ.value = worldPos[2] || 0;
      src.connect(g);
      g.connect(panner);
      panner.connect(wetBus);
      if (reverbSend) panner.connect(reverbSend);
    } else {
      const target = dry ? (dryBus || wetBus) : wetBus;
      src.connect(g);
      g.connect(target);
      if (!dry && reverbSend) g.connect(reverbSend);
    }

    const startAt = audioCtx.currentTime + Math.max(0, delaySec);
    const vId = voiceBudget?.register?.({
      priority: dry ? 80 : groupKey === 'breach_rip' || groupKey === 'charybdis_roar' || groupKey === 'mine_detonate' ? 90 : 48,
      startedAt: Date.now(),
      stop: () => { try { src.stop(); src.disconnect(); g.disconnect(); if (panner) panner.disconnect(); } catch (_) {} },
    });
    src.onended = () => {
      voiceBudget?.release?.(vId);
      try { src.disconnect(); g.disconnect(); if (panner) panner.disconnect(); } catch (_) {}
    };
    src.start(startAt);
    recordTransient(groupKey);
    return true;
  }

  return {
    preloadAll,
    play,
    isLoaded: () => loaded,
    loadedCount: () => buffers.size,
    dispose: () => {
      buffers.clear();
      lastPlayed.clear();
      lastGroupPlayMs.clear();
      if (reverbSend) { try { reverbSend.disconnect(); } catch (_) {} reverbSend = null; }
    },
  };
}
