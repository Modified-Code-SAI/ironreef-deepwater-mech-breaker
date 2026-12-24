// Ironreef v8.0: 4-Layer Underwater Weapon Sound Mixer, Movement/Ocean Foley &
// Canyon-Scaled Acoustic Echo Engine. Strictly respects <= 32 voice cap & PannerNode cleanup.

export const V8_SFX_KEYS = Object.freeze([
  'cockpit_autocannon_0', 'cockpit_autocannon_1', 'cockpit_autocannon_2',
  'cockpit_plasma_0', 'cockpit_plasma_1', 'cockpit_rail_0', 'cockpit_rail_1',
  'cockpit_torpedo_eject', 'wet_sub_thump', 'cavitation_fizz', 'torpedo_ignite',
  'steam_vent_flush',
  'footstep_sand_0', 'footstep_sand_1', 'footstep_sand_2',
  'footstep_sand_3', 'footstep_sand_4', 'footstep_sand_5',
  'footstep_rock_0', 'footstep_rock_1', 'footstep_rock_2',
  'footstep_steel_0', 'footstep_steel_1', 'footstep_steel_2',
  'hit_heavy_0', 'hit_heavy_1', 'hit_heavy_2', 'hit_crit_heavy',
  'hit_organic_0', 'hit_organic_1', 'hit_organic_2',
  'mining_beam_pulse', 'ore_shatter_0', 'ore_shatter_1',
  'dive_bell_ascent', 'heal_repair_chime',
  'hydro_launch_surge', 'whale_distant_call_0', 'whale_distant_call_1',
  'surface_wave_lap', 'ui_deck_open', 'ui_deck_close', 'ui_map_ping', 'ui_fast_travel',
]);

const FOOTSTEP_POOLS = Object.freeze({
  sand: ['footstep_sand_0', 'footstep_sand_1', 'footstep_sand_2', 'footstep_sand_3', 'footstep_sand_4', 'footstep_sand_5'],
  rock: ['footstep_rock_0', 'footstep_rock_1', 'footstep_rock_2'],
  steel: ['footstep_steel_0', 'footstep_steel_1', 'footstep_steel_2'],
});

function resolveFootstepSurface(surface) {
  const s = String(surface || 'sand').toLowerCase();
  if (s === 'rock' || s === 'stone' || s === 'basalt' || s === 'coral' || s === 'cave') return 'rock';
  if (s === 'steel' || s === 'metal' || s === 'wreck' || s === 'hull' || s === 'dock' || s === 'deck') return 'steel';
  return 'sand';
}

export function createV8LayeredAudio(audioCtx, wetBus, dryBus, { baseUrl = './assets/audio/sfx_v8/', uiBus = null, voiceBudget = null } = {}) {
  const buffers = new Map();
  const lastPlayed = new Map();
  let activeVoices = 0;
  const MAX_VOICES = 28;
  let loading = false;
  let loaded = false;

  function pick(keys, groupKey, historyLen = 3) {
    if (!keys.length) return null;
    if (keys.length === 1) return keys[0];
    const recent = lastPlayed.get(groupKey) || [];
    const pool = keys.filter((k) => !recent.includes(k));
    const choice = pool[Math.floor(Math.random() * pool.length)] || keys[0];
    recent.push(choice);
    const maxHist = Math.min(historyLen, keys.length - 1);
    while (recent.length > maxHist) recent.shift();
    lastPlayed.set(groupKey, recent);
    return choice;
  }

  function recordTransient(key) {
    if (typeof window === 'undefined') return;
    const arr = (window.__ironreefAudioTransients = window.__ironreefAudioTransients || []);
    const nowSec = typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000;
    arr.push({ key, t: +nowSec.toFixed(3), layer: 'v8' });
    if (arr.length > 64) arr.shift();
  }

  async function preloadAll() {
    if (loading || loaded || !audioCtx || typeof fetch !== 'function') return false;
    loading = true;
    let cursor = 0;
    const worker = async () => {
      while (cursor < V8_SFX_KEYS.length) {
        const name = V8_SFX_KEYS[cursor++];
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
    for (let i = 0; i < Math.min(4, V8_SFX_KEYS.length); i++) workers.push(worker());
    await Promise.all(workers);
    loaded = true;
    loading = false;
    return true;
  }

  function playOne(name, { gain = 0.65, dry = false, ui = false, delaySec = 0, detuneCents = null, worldPos = null, pitchJitterCents = 30, gainJitterDb = 1.2 } = {}) {
    if (!audioCtx || audioCtx.state !== 'running' || activeVoices >= MAX_VOICES) return false;
    const buf = buffers.get(name);
    if (!buf) return false;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.detune.value = detuneCents != null ? detuneCents : (Math.random() * 2 - 1) * pitchJitterCents;
    const g = audioCtx.createGain();
    const jitter = 10 ** (((Math.random() * 2 - 1) * gainJitterDb) / 20);
    g.gain.value = Math.max(0, Math.min(1.25, gain * jitter));

    let panner = null;
    if (worldPos && !dry && typeof audioCtx.createPanner === 'function') {
      panner = audioCtx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 12;
      panner.maxDistance = 260;
      panner.positionX.value = worldPos[0] || 0;
      panner.positionY.value = worldPos[1] || 0;
      panner.positionZ.value = worldPos[2] || 0;
      src.connect(g); g.connect(panner); panner.connect(wetBus || audioCtx.destination);
    } else {
      const targetBus = ui ? (uiBus || dryBus) : dry ? (dryBus || uiBus) : wetBus;
      src.connect(g); g.connect(targetBus || audioCtx.destination);
    }

    activeVoices++;
    const vId = voiceBudget?.register?.({
      priority: dry ? 72 : 50,
      startedAt: Date.now(),
      stop: () => { try { src.stop(); src.disconnect(); g.disconnect(); if (panner) panner.disconnect(); } catch (_) {} },
    });
    src.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
      voiceBudget?.release?.(vId);
      try { src.disconnect(); g.disconnect(); if (panner) panner.disconnect(); } catch (_) {}
    };
    src.start(audioCtx.currentTime + Math.max(0, delaySec));
    recordTransient(name);
    return true;
  }

  /**
   * 4-Layer Underwater Weapon Sound Architecture:
   * (1) Dry Cockpit Mechanical Breech -> (2) Wet Exterior Sub-Bass Thump ->
   * (3) Cavitation Bubble Fizz -> (4) Canyon-Scaled Delayed Acoustic Echo Tail.
   */
  function play4LayerWeaponShot(weaponType = 'cavitation_bolt', worldPos = null, canyonFactor = 0.35) {
    const isPlasma = weaponType === 'plasma_lance';
    const isRail = weaponType === 'rail_flechette';
    const isTorp = weaponType === 'torpedo' || weaponType === 'emp_torpedo' || weaponType === 'depth_mortar';

    const cockpitKey = isTorp
      ? 'cockpit_torpedo_eject'
      : isPlasma
        ? pick(['cockpit_plasma_0', 'cockpit_plasma_1'], 'cp_plasma')
        : isRail
          ? pick(['cockpit_rail_0', 'cockpit_rail_1'], 'cp_rail')
          : pick(['cockpit_autocannon_0', 'cockpit_autocannon_1', 'cockpit_autocannon_2'], 'cp_ac');

    // Layer 1: crisp dry cockpit mechanical transient
    playOne(cockpitKey, { gain: isTorp ? 0.62 : 0.44, dry: true });
    // Layer 2: wet sub-bass exterior hydro-thump
    playOne('wet_sub_thump', { gain: isPlasma ? 0.72 : isTorp ? 0.65 : 0.48, dry: false, worldPos });
    // Layer 3: cavitation bubble fizz
    playOne('cavitation_fizz', { gain: isRail ? 0.56 : 0.36, dry: false, delaySec: 0.025, worldPos });
    // Layer 4: canyon-scaled delayed echo bounce
    if (canyonFactor > 0.12) {
      const echoDelay = 0.14 + Math.min(0.28, canyonFactor * 0.24);
      playOne('wet_sub_thump', { gain: 0.18 * canyonFactor, dry: false, delaySec: echoDelay, detuneCents: -260, worldPos });
    }
  }

  function playFootstep(pos, intensity = 0.8, surface = 'sand') {
    const surf = resolveFootstepSurface(surface);
    const pool = FOOTSTEP_POOLS[surf] || FOOTSTEP_POOLS.sand;
    let choice = pick(pool, `step_${surf}`, 3);
    if (!buffers.has(choice) && surf !== 'sand') {
      choice = pick(FOOTSTEP_POOLS.sand, 'step_sand', 3);
    }
    return playOne(choice, {
      gain: 0.44 * intensity,
      worldPos: pos,
      pitchJitterCents: 84, // ±5% pitch variation
      gainJitterDb: 1.5, // ±1.5 dB loudness variation
    });
  }

  function playHitImpact(kind = 'heavy', pos = null, intensity = 0.85) {
    if (kind === 'crit') return playOne('hit_crit_heavy', { gain: 0.78 * intensity, worldPos: pos, pitchJitterCents: 45, gainJitterDb: 1.2 });
    if (kind === 'organic') {
      return playOne(pick(['hit_organic_0', 'hit_organic_1', 'hit_organic_2'], 'hit_org', 2), {
        gain: 0.68 * intensity, worldPos: pos, pitchJitterCents: 55, gainJitterDb: 1.4,
      });
    }
    return playOne(pick(['hit_heavy_0', 'hit_heavy_1', 'hit_heavy_2'], 'hit_hvy', 2), {
      gain: 0.70 * intensity, worldPos: pos, pitchJitterCents: 55, gainJitterDb: 1.4,
    });
  }

  return {
    preloadAll,
    playOne,
    play4LayerWeaponShot,
    playFootstep,
    playHitImpact,
    playMiningPulse: (pos, intensity = 0.7) => playOne('mining_beam_pulse', { gain: 0.48 * intensity, worldPos: pos, pitchJitterCents: 45 }),
    playOreShatter: (pos, intensity = 0.85) => playOne(pick(['ore_shatter_0', 'ore_shatter_1'], 'ore_shatter', 1), { gain: 0.62 * intensity, worldPos: pos, pitchJitterCents: 55 }),
    playDiveBellAscent: (pos) => playOne('dive_bell_ascent', { gain: 0.64, worldPos: pos, pitchJitterCents: 20 }),
    playHealChime: (pos) => playOne('heal_repair_chime', { gain: 0.56, dry: !pos, worldPos: pos, pitchJitterCents: 20 }),
    playHydroLaunch: (pos) => playOne('hydro_launch_surge', { gain: 0.58, worldPos: pos }),
    playSteamVent: (pos) => playOne('steam_vent_flush', { gain: 0.66, dry: false, worldPos: pos }),
    playTorpedoIgnite: (pos) => playOne('torpedo_ignite', { gain: 0.68, worldPos: pos }),
    playWhaleCall: (pos) => playOne(pick(['whale_distant_call_0', 'whale_distant_call_1'], 'whale'), { gain: 0.38, worldPos: pos }),
    playDeckOpen: () => playOne('ui_deck_open', { gain: 0.45, dry: true, ui: true }),
    playDeckClose: () => playOne('ui_deck_close', { gain: 0.40, dry: true, ui: true }),
    playMapPing: () => playOne('ui_map_ping', { gain: 0.44, dry: true, ui: true }),
    playFastTravel: () => playOne('ui_fast_travel', { gain: 0.56, dry: true, ui: true }),
    isLoaded: () => loaded,
    loadedCount: () => buffers.size,
    dispose: () => { buffers.clear(); lastPlayed.clear(); },
  };
}
