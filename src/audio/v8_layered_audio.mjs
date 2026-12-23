// Ironreef v8.0: 4-Layer Underwater Weapon Sound Mixer, Movement/Ocean Foley &
// Canyon-Scaled Acoustic Echo Engine. Strictly respects <= 32 voice cap & PannerNode cleanup.

export const V8_SFX_KEYS = Object.freeze([
  'cockpit_autocannon_0', 'cockpit_autocannon_1', 'cockpit_autocannon_2',
  'cockpit_plasma_0', 'cockpit_plasma_1', 'cockpit_rail_0', 'cockpit_rail_1',
  'cockpit_torpedo_eject', 'wet_sub_thump', 'cavitation_fizz', 'torpedo_ignite',
  'steam_vent_flush', 'footstep_sand_0', 'footstep_sand_1', 'footstep_sand_2',
  'hydro_launch_surge', 'whale_distant_call_0', 'whale_distant_call_1',
  'surface_wave_lap', 'ui_deck_open', 'ui_deck_close', 'ui_map_ping', 'ui_fast_travel',
]);

export function createV8LayeredAudio(audioCtx, wetBus, dryBus, { baseUrl = './assets/audio/sfx_v8/', uiBus = null, voiceBudget = null } = {}) {
  const buffers = new Map();
  const lastPlayed = new Map();
  let activeVoices = 0;
  const MAX_VOICES = 28;
  let loading = false;
  let loaded = false;

  function pick(keys, groupKey) {
    if (!keys.length) return null;
    if (keys.length === 1) return keys[0];
    const recent = lastPlayed.get(groupKey) || [];
    const pool = keys.filter((k) => !recent.includes(k));
    const choice = pool[Math.floor(Math.random() * pool.length)] || keys[0];
    recent.push(choice);
    if (recent.length > Math.min(2, keys.length - 1)) recent.shift();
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
    await Promise.all(V8_SFX_KEYS.map(async (name) => {
      try {
        const res = await fetch(`${baseUrl}${name}.ogg`);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(buf);
        buffers.set(name, decoded);
      } catch (_) {}
    }));
    loaded = true;
    loading = false;
    return true;
  }

  function playOne(name, { gain = 0.65, dry = false, delaySec = 0, detuneCents = null, worldPos = null } = {}) {
    if (!audioCtx || audioCtx.state !== 'running' || activeVoices >= MAX_VOICES) return false;
    const buf = buffers.get(name);
    if (!buf) return false;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.detune.value = detuneCents != null ? detuneCents : (Math.random() * 60 - 30);
    const g = audioCtx.createGain();
    const jitter = 10 ** ((Math.random() * 2.4 - 1.2) / 20);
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
      src.connect(g); g.connect((dry ? (uiBus || dryBus) : wetBus) || audioCtx.destination);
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

  return {
    preloadAll,
    playOne,
    play4LayerWeaponShot,
    playFootstep: (pos, intensity = 0.8) => playOne(pick(['footstep_sand_0', 'footstep_sand_1', 'footstep_sand_2'], 'step'), { gain: 0.42 * intensity, worldPos: pos }),
    playHydroLaunch: (pos) => playOne('hydro_launch_surge', { gain: 0.58, worldPos: pos }),
    playSteamVent: (pos) => playOne('steam_vent_flush', { gain: 0.66, dry: false, worldPos: pos }),
    playTorpedoIgnite: (pos) => playOne('torpedo_ignite', { gain: 0.68, worldPos: pos }),
    playWhaleCall: (pos) => playOne(pick(['whale_distant_call_0', 'whale_distant_call_1'], 'whale'), { gain: 0.38, worldPos: pos }),
    playDeckOpen: () => playOne('ui_deck_open', { gain: 0.45, dry: true }),
    playDeckClose: () => playOne('ui_deck_close', { gain: 0.40, dry: true }),
    playMapPing: () => playOne('ui_map_ping', { gain: 0.44, dry: true }),
    playFastTravel: () => playOne('ui_fast_travel', { gain: 0.56, dry: true }),
    isLoaded: () => loaded,
    loadedCount: () => buffers.size,
  };
}
