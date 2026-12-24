// Procedural 3D Spatial Underwater & Sonar Audio Studio for Ironreef: Deepwater Mech-Breaker
// Wraps AAAProceduralAudioStudio (../engine/aaa_gameplay_physics_audio.mjs) with:
//   - 4 submix buses: Wet Exterior (depth/hull lowpass 2600->750->360 Hz + abyssal reverb),
//     Dry Cockpit (unfiltered 2-6 kHz telemetry/UI), Priority Impact (-6 dB sidechain ducking
//     12ms attack / 280ms release), and 4-Stem Adaptive Deep-Ocean Score.
//   - 3D HRTF Active Sonar (1.85->2.3 kHz ping + 2*dist/1500 physically delayed directional echoes
//     pitched distinctly for Leviathans, Rival Mechs, and Salvage Vaults).
//   - Continuous velocity-coupled cavitation thruster wash, pressurized hull stress groans,
//     Lyra-style Doppler projectile whizbys, and 3-layer randomized-EQ underwater metallic impacts.

import { AAAProceduralAudioStudio } from '../engine/aaa_gameplay_physics_audio.mjs';
import { SPEED_OF_SOUND_WATER } from '../sim/constants.mjs';
import {
  V2AcousticEcology,
  computeExtractionStemGain,
  resolveBiomeAcousticWeights,
} from './v2_acoustic_ecology.mjs';
import {
  computeDeepShelfStemGain,
  createV3HydroSixStem,
  normalizeShelfTier,
} from './v3_hydro_six_stem.mjs';
import {
  VoicePoolBudget,
  applyDynamicRangePreset,
  normalizeDynamicRangePreset,
} from './v5_dynamic_range_and_bus.mjs';
import { V5StemAndVOPlayer } from './v5_stem_and_vo_player.mjs';
import { createV7SfxBank } from './v7_sfx_bank.mjs';
import {
  computeSeabedOcclusionGain,
  computeWaterAbsorptionCutoffHz,
  configureTinnitusFilter,
  createSoftClipLimiterCurve,
  emitSoundRadarEvent,
  registerSpatialVoice,
  releaseSpatialVoice,
  taperGain,
} from './v10_audio_director.mjs';

export {
  computeDeepShelfStemGain,
  computeExtractionStemGain,
  createV3HydroSixStem,
  resolveBiomeAcousticWeights,
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function toVec3Obj(p) {
  if (!p) return null;
  if (Array.isArray(p)) return { x: p[0] || 0, y: p[1] || 0, z: p[2] || 0 };
  return { x: p.x || 0, y: p.y || 0, z: p.z || 0 };
}

/**
 * Compute depth- & hull-coupled wet exterior lowpass cutoff frequency (Hz) for 0..1850m abyss:
 *   0m (Surface / Coral Shelf)     -> 12000 Hz
 *   350m (Dreadnought Drop-off)    -> 4800 Hz
 *   850m (Midnight Abyssal Chasm)  -> 2400 Hz
 *   1850m (Hadopelagic Trench)     -> 1650 Hz (rich & eerie, never muffled mud)
 *   Hull Stagger Shock             -> clamps down to 520 Hz temporarily
 */
export function computeUnderwaterCutoffHz(depthM = 0, staggered = false, crushStress = 0) {
  if (staggered) return 520;
  const d = Math.max(0, depthM);
  let hz;
  if (d <= 350) {
    const t = d / 350;
    hz = 12000 * Math.pow(4800 / 12000, t);
  } else if (d <= 850) {
    const t = (d - 350) / 500;
    hz = 4800 * Math.pow(2400 / 4800, t);
  } else if (d <= 1850) {
    const t = (d - 850) / 1000;
    hz = 2400 * Math.pow(1650 / 2400, t);
  } else {
    hz = 1650;
  }
  if (crushStress > 0) {
    hz = Math.max(680, hz * (1 - clamp(crushStress, 0, 1) * 0.30));
  }
  return Math.round(hz);
}

export class IronreefAudioStudio {
  constructor() {
    this.base = new AAAProceduralAudioStudio();
    this.ctx = null;
    this.unlocked = false;
    this.masterVolume = 0.85;
    this.musicVolume = 0.72;
    this.sfxVolume = 0.90;
    this.voVolume = 0.92;
    this.uiVolume = 0.85;
    this.ambienceVolume = 0.78;
    this.monoDownmix = false;
    this.tinnitusNotchHz = 0;
    this.pausedDuck = false;
    this._sampleSeabedFn = null;
    this._worldSeed = 1337;
    this._listenerPos = [0, -20, 0];
    this._listenerForward = [0, 0, -1];
    this._worldDuckGain = null;
    this._voMusicDuckGain = null;
    this._voWorldDuckGain = null;
    this._externalVoAudio = null;
    this._uiBus = null;
    this._voBus = null;
    this._tinnitusFilter = null;
    this._sfxLimiter = null;
    this._pauseFilter = null;
    this._nextNoteTime = 0;
    this.dynamicRangePreset = 'full_cinema';
    this.voiceBudget = new VoicePoolBudget(32);
    this.v5Player = new V5StemAndVOPlayer();
    this.v7Sfx = null;
    this._dynCompressor = null;
    this._dynMakeupGain = null;
    this._speakerHpf = null;
    this._visibilityHandler = null;
    this.depthM = 20;
    this.combatIntensity = 0.12;
    this.bossProximity = 0.0;
    this.extractionActive = false;
    this.staggered = false;
    this.crushStress = 0;
    this.speedMps = 0;
    this.biomeId = null;
    this.relicTier = 1.0;
    this.bossPhase = 0;
    this.inBrinePool = false;
    this.inThermocline = false;
    this.thermoclineSpeedMps = 0;
    this.escalationStage = 0;
    this.shelfTier = 1;
    this.curseStacks = 0;
    this.diveBellActive = false;
    this.descentCount = 0;
    this.deepShelfStemGain = 0;
    this.ecology = new V2AcousticEcology(this);
    this.v3Hydro = null;

    // 4 submix buses + ducking + wet filter
    this.submix = null;
    this._masterGain = null;
    this._wetLowpass = null;
    this._abyssReverb = null;
    this._duckGainAmbience = null;
    this._duckGainMusic = null;

    // Continuous procedural nodes
    this._thrusterGain = null;
    this._thrusterFilter = null;
    this._thrusterHumOsc = null;
    this._thrusterHumGain = null;
    this._subDroneOscA = null;
    this._subDroneOscB = null;
    this._subDroneGain = null;
    this._oceanBedGain = null;

    // Timers & cooldown throttles
    this._scoreTimer = null;
    this._scoreStep = 0;
    this._nextGroanTime = 0;
    this._nextPressureAlertTime = 0;
    this._nextHullScrapeTime = 0;
    this._whizbyCooldownMap = new Map();
    this._activeEchoTimeouts = new Set();
  }

  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }

    const ok = this.base.unlock({ skipLegacySetup: true });
    if (!ok || !this.base.ctx) return false;

    // Stop base generic music timer so Ironreef's 4-stem deep-ocean score owns the music bus
    if (this.base._musicTimer) {
      clearInterval(this.base._musicTimer);
      this.base._musicTimer = null;
    }

    const ctx = this.base.ctx;
    this.ctx = ctx;

    // Master volume trim -> -2.0 dBTP soft-clip limiter -> Tinnitus filter (true 0 dB bypass when off) -> v5 DRC -> speaker HPF -> output gain -> destination (NO double master compression!)
    const masterGain = ctx.createGain();
    const sfxLimiter = ctx.createWaveShaper();
    sfxLimiter.curve = createSoftClipLimiterCurve(-2.0, 2048);
    sfxLimiter.oversample = '2x';
    const tinnitusFilter = ctx.createBiquadFilter();
    configureTinnitusFilter(tinnitusFilter, this.tinnitusNotchHz, 0);
    const dynComp = ctx.createDynamicsCompressor();
    const dynMakeup = ctx.createGain();
    dynMakeup.gain.value = 1.0;
    const speakerHpf = ctx.createBiquadFilter();
    speakerHpf.type = 'highpass';
    speakerHpf.frequency.value = 20;
    speakerHpf.Q.value = 0.707;
    const outputBus = ctx.createGain();
    outputBus.gain.value = 1.0;
    masterGain.connect(sfxLimiter);
    sfxLimiter.connect(tinnitusFilter);
    tinnitusFilter.connect(dynComp);
    dynComp.connect(dynMakeup);
    dynMakeup.connect(speakerHpf);
    speakerHpf.connect(outputBus);
    outputBus.connect(ctx.destination);
    this._masterGain = masterGain;
    this._outputBus = outputBus;
    this._sfxLimiter = sfxLimiter;
    this._tinnitusFilter = tinnitusFilter;
    this._dynCompressor = dynComp;
    this._dynMakeupGain = dynMakeup;
    this._speakerHpf = speakerHpf;
    if (this.monoDownmix) {
      outputBus.channelCountMode = 'explicit';
      outputBus.channelCount = 1;
    }
    applyDynamicRangePreset(ctx, { compressor: dynComp, makeupGain: dynMakeup, speakerHpf }, this.dynamicRangePreset);

    // Sidechain ducking wrappers for ambience, world SFX & music
    const duckAmb = ctx.createGain();
    duckAmb.gain.value = 1.0;
    duckAmb.connect(masterGain);
    this._duckGainAmbience = duckAmb;

    const worldDuck = ctx.createGain();
    worldDuck.gain.value = 1.0;
    const voWorldDuck = ctx.createGain();
    voWorldDuck.gain.value = 1.0;
    worldDuck.connect(voWorldDuck);
    voWorldDuck.connect(masterGain);
    this._worldDuckGain = worldDuck;
    this._voWorldDuckGain = voWorldDuck;

    const duckMusic = ctx.createGain();
    duckMusic.gain.value = 1.0;
    const voMusicDuck = ctx.createGain();
    voMusicDuck.gain.value = 1.0;
    const pauseFilter = ctx.createBiquadFilter();
    pauseFilter.type = 'lowpass';
    pauseFilter.frequency.value = 20000;
    duckMusic.connect(voMusicDuck);
    voMusicDuck.connect(pauseFilter);
    pauseFilter.connect(masterGain);
    this._duckGainMusic = duckMusic;
    this._voMusicDuckGain = voMusicDuck;
    this._pauseFilter = pauseFilter;

    // Procedural Underwater Abyssal Convolution Reverb (deferred off first user-gesture frame => 0ms input hitch!)
    const reverb = ctx.createConvolver();
    this._abyssReverb = reverb;
    const populateReverbIR = () => {
      if (!this._abyssReverb || this.ctx !== ctx) return;
      try {
        const rate = ctx.sampleRate || 48000;
        const irLen = Math.floor(rate * 1.45);
        const ir = ctx.createBuffer(2, irLen, rate);
        const invLen = 1 / Math.max(1, irLen);
        for (let ch = 0; ch < 2; ch++) {
          const data = ir.getChannelData(ch);
          let prev = 0;
          for (let i = 0; i < irLen; i++) {
            const d = 1.0 - i * invLen;
            const white = Math.random() * 2.0 - 1.0;
            prev = prev * 0.84 + white * 0.16;
            data[i] = prev * (d * d * d) * 0.65;
          }
        }
        reverb.buffer = ir;
      } catch (_) {}
    };
    if (typeof setTimeout === 'function') setTimeout(populateReverbIR, 48);
    else populateReverbIR();

    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.42;
    reverb.connect(reverbReturn);
    reverbReturn.connect(masterGain);

    // -----------------------------------------------------------------------
    // 4 Dedicated Submix Buses
    // -----------------------------------------------------------------------
    // 1. Wet Exterior Bus (depth- & hull-coupled lowpass 12000 -> 4800 -> 2400 -> 1650 Hz + abyssal reverb + VO duck)
    const wetExterior = ctx.createGain();
    const wetLowpass = ctx.createBiquadFilter();
    wetLowpass.type = 'lowpass';
    wetLowpass.frequency.value = 12000;
    wetLowpass.Q.value = 0.72;
    wetExterior.connect(wetLowpass);
    wetLowpass.connect(worldDuck);
    wetLowpass.connect(reverb);
    this._wetLowpass = wetLowpass;

    // 2. Dry Cockpit Bus + dedicated UI & VO buses
    const dryCockpit = ctx.createGain();
    dryCockpit.connect(masterGain);

    const uiBus = ctx.createGain();
    uiBus.connect(masterGain);
    this._uiBus = uiBus;

    const voBus = ctx.createGain();
    voBus.connect(masterGain);
    this._voBus = voBus;

    // v7.0 Mastered 48 kHz Ogg Vorbis SFX Foley Bank (shares single _abyssReverb + VoicePoolBudget!)
    this.v7Sfx = createV7SfxBank(ctx, wetExterior, dryCockpit, {
      sharedReverb: reverb,
      voiceBudget: this.voiceBudget,
    });
    this.v7Sfx.preloadAll().catch(() => {});

    // 3. Priority Impact Bus (heavy explosions, Breach Rips, active sonar ping -> bypasses extreme mud, sends subtle reverb)
    const priorityImpact = ctx.createGain();
    const priorityReverbSend = ctx.createGain();
    priorityReverbSend.gain.value = 0.24;
    priorityImpact.connect(masterGain);
    priorityImpact.connect(priorityReverbSend);
    priorityReverbSend.connect(reverb);

    // 4. Adaptive 4-Stem Deep-Ocean Score Bus + Underwater Ambience Bus (single clean path -> wetLowpass -> worldDuck)
    const ambienceBus = ctx.createGain();
    ambienceBus.connect(wetLowpass);

    const scoreMaster = ctx.createGain();
    scoreMaster.connect(duckMusic);

    const makeStem = (initialGain) => {
      const g = ctx.createGain();
      g.gain.value = initialGain;
      g.connect(scoreMaster);
      return g;
    };

    const stems = {
      subDrone: makeStem(0.55),
      biolumPad: makeStem(0.45),
      sonarOstinato: makeStem(0.05),
      leviathanBrass: makeStem(0.0),
    };

    this.submix = {
      wetExterior,
      dryCockpit,
      uiBus,
      voBus,
      priorityImpact,
      ambience: ambienceBus,
      score: scoreMaster,
      stems,
    };
    this._applyBusGains(ctx.currentTime, true);

    this.ecology.attach(ctx, this.submix, this.base._noiseBuf);
    this.v5Player.attach(ctx, {
      scoreBus: this.submix.score,
      dryBus: this.submix.dryCockpit,
      voBus: this.submix.voBus,
      musicDuckNode: this._voMusicDuckGain,
      worldDuckNode: this._voWorldDuckGain,
    });
    if (this.v5Player.stemUrls.size > 0) {
      this.v5Player.loadDeclaredStems().catch(() => {});
    }
    this.v3Hydro = createV3HydroSixStem(ctx, {
      ...this.submix,
      noiseBuf: this.base._noiseBuf,
      makeSpatialPanner: (pos, bus, maxD) => this._makeSpatialPanner(pos, bus, maxD),
      triggerPriorityDuck: (db, atk, rel) => this.triggerPriorityDuck(db, atk, rel),
    });
    this.v3Hydro.setShelfAndCurseIntensity({
      depthM: this.depthM,
      shelfTier: this.shelfTier,
      curseStacks: this.curseStacks,
      diveBellActive: this.diveBellActive,
      bossProximity: this.bossProximity,
      combatIntensity: this.combatIntensity,
      descentCount: this.descentCount,
    });
    this._initContinuousLoops();
    this._startAdaptiveDeepOceanScore();
    if (typeof document !== 'undefined' && !this._visibilityHandler) {
      this._visibilityHandler = () => {
        if (!this.ctx) return;
        if (document.hidden) {
          if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
        } else if (this.unlocked && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this._visibilityHandler);
    }
    this.unlocked = true;
    return true;
  }

  _initContinuousLoops() {
    const ctx = this.ctx;
    const noiseBuf = this.base._noiseBuf;
    if (!ctx || !noiseBuf) return;

    // Continuous velocity-coupled cavitation thruster wash
    const washSrc = ctx.createBufferSource();
    washSrc.buffer = noiseBuf;
    washSrc.loop = true;

    const washBp = ctx.createBiquadFilter();
    washBp.type = 'bandpass';
    washBp.frequency.value = 340;
    washBp.Q.value = 1.1;

    const washGain = ctx.createGain();
    washGain.gain.value = 0.015;

    washSrc.connect(washBp);
    washBp.connect(washGain);
    washGain.connect(this.submix.wetExterior);
    washSrc.start();

    this._thrusterFilter = washBp;
    this._thrusterGain = washGain;

    // Hydro-jet turbine hum paired with cavitation wash
    const humOsc = ctx.createOscillator();
    humOsc.type = 'triangle';
    humOsc.frequency.value = 68;
    const humLp = ctx.createBiquadFilter();
    humLp.type = 'lowpass';
    humLp.frequency.value = 180;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.01;
    humOsc.connect(humLp);
    humLp.connect(humGain);
    humGain.connect(this.submix.wetExterior);
    humOsc.start();
    this._thrusterHumOsc = humOsc;
    this._thrusterHumGain = humGain;

    // Deep-sea current & pressure bed
    const bedSrc = ctx.createBufferSource();
    bedSrc.buffer = noiseBuf;
    bedSrc.loop = true;
    const bedLp = ctx.createBiquadFilter();
    bedLp.type = 'lowpass';
    bedLp.frequency.value = 220;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.14;
    bedSrc.connect(bedLp);
    bedLp.connect(bedGain);
    bedGain.connect(this._duckGainAmbience);
    bedSrc.start();
    this._oceanBedGain = bedGain;

    // Stem 1: Continuous Abyssal Sub-Drone (detuned D1 + A1 harmonic breath)
    const droneA = ctx.createOscillator();
    const droneB = ctx.createOscillator();
    droneA.type = 'sine';
    droneB.type = 'triangle';
    droneA.frequency.value = 36.71; // D1
    droneB.frequency.value = 55.0; // A1
    const droneLp = ctx.createBiquadFilter();
    droneLp.type = 'lowpass';
    droneLp.frequency.value = 130;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.22;
    droneA.connect(droneLp);
    droneB.connect(droneLp);
    droneLp.connect(droneGain);
    droneGain.connect(this.submix.stems.subDrone);
    droneA.start();
    droneB.start();
    this._subDroneOscA = droneA;
    this._subDroneOscB = droneB;
    this._subDroneGain = droneGain;
  }

  /**
   * Priority Impact Sidechain Ducking: -6 dB (0.501x), 12 ms attack, 280 ms release
   * on ambience & adaptive score buses so Breach Rips, explosions, and Sonar Pings cut cleanly.
   */
  triggerPriorityDuck(duckDb = -6, attackSec = 0.012, releaseSec = 0.28) {
    if (!this.ctx || !this._duckGainAmbience || !this._duckGainMusic) return;
    const now = this.ctx.currentTime;
    const targetLinear = Math.pow(10, duckDb / 20); // -6 dB ~= 0.5012
    for (const node of [this._duckGainAmbience, this._duckGainMusic]) {
      const g = node.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.05, g.value), now);
      g.linearRampToValueAtTime(targetLinear, now + attackSec);
      g.exponentialRampToValueAtTime(1.0, now + attackSec + releaseSec);
    }
  }

  _applyBusGains(now = 0, immediate = false) {
    const setG = (node, val) => {
      if (!node?.gain) return;
      if (immediate || !this.ctx) node.gain.value = val;
      else node.gain.setTargetAtTime(val, now, 0.04);
    };
    const m = taperGain(this.masterVolume);
    const s = taperGain(this.sfxVolume);
    const mu = taperGain(this.musicVolume) * (this.pausedDuck ? 0.398 : 1.0);
    const vo = taperGain(this.voVolume);
    const ui = taperGain(this.uiVolume);
    const am = taperGain(this.ambienceVolume);
    setG(this._masterGain, 1.05 * m);
    if (this.submix) {
      setG(this.submix.wetExterior, 1.15 * s);
      setG(this.submix.dryCockpit, 0.92 * s);
      setG(this.submix.priorityImpact, 1.15 * s);
      setG(this.submix.score, 0.78 * mu);
      setG(this.submix.ambience, 0.72 * am);
    }
    setG(this._voBus, 1.20 * vo);
    setG(this._uiBus, 0.90 * ui);
  }

  setMasterVolume(vol01) {
    this.masterVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setMusicVolume(vol01) {
    this.musicVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setSfxVolume(vol01) {
    this.sfxVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setVoVolume(vol01) {
    this.voVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setUiVolume(vol01) {
    this.uiVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setAmbienceVolume(vol01) {
    this.ambienceVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this.ctx) this._applyBusGains(this.ctx.currentTime, false);
  }

  setMonoDownmix(enabled) {
    this.monoDownmix = Boolean(enabled);
    if (this._outputBus) {
      this._outputBus.channelCountMode = this.monoDownmix ? 'explicit' : 'max';
      if (this.monoDownmix) this._outputBus.channelCount = 1;
    }
    if (this.base?.buses?.master) {
      this.base.buses.master.channelCountMode = this.monoDownmix ? 'explicit' : 'max';
      if (this.monoDownmix) this.base.buses.master.channelCount = 1;
    }
  }

  setTinnitusNotch(freqHz = 0) {
    const f = Number(freqHz) || 0;
    this.tinnitusNotchHz = f;
    if (this._tinnitusFilter && this.ctx) {
      configureTinnitusFilter(this._tinnitusFilter, f, this.ctx.currentTime);
    }
  }

  setPausedDuck(paused = false) {
    this.pausedDuck = Boolean(paused);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this._pauseFilter) this._pauseFilter.frequency.setTargetAtTime(this.pausedDuck ? 1200 : 20000, now, 0.08);
    this._applyBusGains(now, false);
  }

  getAudioDiagnostics() {
    return {
      unlocked: this.unlocked,
      state: this.ctx?.state || 'none',
      tinnitusType: this._tinnitusFilter?.type || (this.tinnitusNotchHz > 0 ? 'notch' : 'peaking'),
      tinnitusFreqHz: this._tinnitusFilter?.frequency?.value ?? (this.tinnitusNotchHz || 4000),
      tinnitusQ: this._tinnitusFilter?.Q?.value ?? (this.tinnitusNotchHz > 0 ? 8.0 : 1.0),
      tinnitusGainDb: this._tinnitusFilter?.gain?.value ?? 0,
      masterGain: this._masterGain?.gain?.value ?? 1.05 * taperGain(this.masterVolume),
      sfxGain: this.submix?.priorityImpact?.gain?.value ?? 1.15 * taperGain(this.sfxVolume),
      musicGain: this.submix?.score?.gain?.value ?? 0.78 * taperGain(this.musicVolume),
      voGain: this._voBus?.gain?.value ?? 1.20 * taperGain(this.voVolume),
      ambienceGain: this.submix?.ambience?.gain?.value ?? 0.72 * taperGain(this.ambienceVolume),
      wetCutoffHz: this._wetLowpass?.frequency?.value ?? computeUnderwaterCutoffHz(this.depthM, this.staggered, this.crushStress),
    };
  }

  setSeabedSampler(fn, seed = 1337) {
    this._sampleSeabedFn = typeof fn === 'function' ? fn : null;
    this._worldSeed = seed || 1337;
  }

  setDynamicRangePreset(presetId = 'full_cinema') {
    this.dynamicRangePreset = normalizeDynamicRangePreset(presetId);
    return applyDynamicRangePreset(
      this.ctx,
      {
        compressor: this._dynCompressor,
        makeupGain: this._dynMakeupGain,
        speakerHpf: this._speakerHpf,
      },
      this.dynamicRangePreset
    );
  }

  getDynamicRangePreset() {
    return this.dynamicRangePreset;
  }

  loadAudioManifest(audioManifest = null) {
    const res = this.v5Player.configureManifest(audioManifest);
    if (this.ctx && res.stemsDeclared > 0) {
      this.v5Player.loadDeclaredStems().catch(() => {});
    }
    return res;
  }

  playVoiceOver(clipId, opts = {}) {
    if (!this.unlocked || !this.ctx) return Promise.resolve(false);
    return this.v5Player.playVoiceOver(clipId, opts);
  }

  playExternalVoUrl(url, vol = 0.9) {
    this.stopExternalVo();
    if (!url || this.muted || typeof Audio === 'undefined') return false;
    try {
      const a = new Audio(url);
      a.volume = clamp((Number(vol) || 0.9) * taperGain(this.masterVolume) * taperGain(this.voVolume), 0, 1);
      this._externalVoAudio = a;
      a.addEventListener('ended', () => { if (this._externalVoAudio === a) this._externalVoAudio = null; }, { once: true });
      a.play().catch(() => {});
      return true;
    } catch (_) {
      return false;
    }
  }

  stopExternalVo() {
    if (!this._externalVoAudio) return;
    try { this._externalVoAudio.pause(); this._externalVoAudio.src = ''; } catch (_) {}
    this._externalVoAudio = null;
  }

  /**
   * Dry cockpit crisp target lock-on acquisition double-chirp.
   */
  playLockAcquired() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freqs = [1560, 2340];
    for (let i = 0; i < freqs.length; i++) {
      const t0 = now + i * 0.042;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t0);
      const g = ctxGainEnv(ctx, t0, 0.14, 0.055);
      osc.connect(g);
      g.connect(this.submix.dryCockpit);
      osc.start(t0);
      osc.stop(t0 + 0.065);
    }
  }

  /**
   * Tactical AAA dry-cockpit hitmarker: super-tight (22-38 ms) muffled percussive
   * micro-thump + crisp high-passed ~2800 Hz tactile click (-14 dBFS), never arcade Pong.
   * Supports both (isCrit, isKill) and ({ crit, kill, combo }).
   */
  playHitmarker(isCritOrOpts = false, isKillArg = false) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const isObj = isCritOrOpts && typeof isCritOrOpts === 'object';
    const isCrit = isObj ? Boolean(isCritOrOpts.crit ?? isCritOrOpts.isCrit) : Boolean(isCritOrOpts);
    const isKill = isObj ? Boolean(isCritOrOpts.kill ?? isCritOrOpts.isKill) : Boolean(isKillArg);
    const combo = isObj ? clamp(Number(isCritOrOpts.combo) || 0, 0, 12) : 0;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Muffled percussive micro-thump (115 -> 44 Hz over 26-38 ms)
    const thumpDur = isKill ? 0.038 : isCrit ? 0.030 : 0.024;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isCrit ? 142 : 118, now);
    sub.frequency.exponentialRampToValueAtTime(44, now + thumpDur);
    const subG = ctxGainEnv(ctx, now, (isCrit ? 0.16 : 0.11) + combo * 0.004, thumpDur);
    sub.connect(subG);
    subG.connect(this.submix.dryCockpit);
    sub.start(now);
    sub.stop(now + thumpDur + 0.012);

    // 2. Crisp ~2800 Hz filtered-noise tactile click (-14 dBFS nominal)
    const noiseBuf = this.base?._noiseBuf;
    if (noiseBuf) {
      const clickDur = isCrit ? 0.028 : 0.022;
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      nSrc.playbackRate.value = isCrit ? 1.12 : 0.96;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isCrit ? 3050 : 2750;
      bp.Q.value = 1.15;
      const nG = ctxGainEnv(ctx, now, isCrit ? 0.19 : 0.14, clickDur);
      nSrc.connect(bp);
      bp.connect(nG);
      nG.connect(this.submix.dryCockpit);
      nSrc.start(now);
      nSrc.stop(now + clickDur + 0.01);
    }

    // 3. Kill confirm: weighty low chest follow-through thump (zero arcade chime)
    if (isKill) {
      const t1 = now + 0.032;
      const kSub = ctx.createOscillator();
      kSub.type = 'sine';
      kSub.frequency.setValueAtTime(98, t1);
      kSub.frequency.exponentialRampToValueAtTime(36, t1 + 0.048);
      const kG = ctxGainEnv(ctx, t1, 0.18, 0.052);
      kSub.connect(kG);
      kG.connect(this.submix.dryCockpit);
      kSub.start(t1);
      kSub.stop(t1 + 0.062);
    }
  }

  /**
   * Operation Victory brass & sonar-bell triumphant fanfare.
   */
  playVictoryFanfare() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-6, 0.015, 1.1);
    const notes = [293.66, 369.99, 440.0, 587.33, 880.0]; // D major heroic climb
    notes.forEach((freq, i) => {
      const t0 = now + i * 0.11;
      const osc = ctx.createOscillator();
      osc.type = i < 3 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.20, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + (i === notes.length - 1 ? 1.35 : 0.55));
      osc.connect(g);
      g.connect(this.submix.dryCockpit);
      osc.start(t0);
      osc.stop(t0 + 1.45);
    });
  }

  /**
   * Operation Defeat deep abyssal hull-loss foghorn descent.
   */
  playDefeatHorn() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-7, 0.015, 1.2);
    const freqs = [146.83, 110.0, 73.42];
    freqs.forEach((f, idx) => {
      const t0 = now + idx * 0.24;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.82, t0 + 0.65);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.24, t0 + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.72);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.submix.priorityImpact);
      osc.start(t0);
      osc.stop(t0 + 0.78);
    });
  }

  updateListener(pos, forward = [0, 0, -1], up = [0, 1, 0]) {
    if (Array.isArray(pos)) this._listenerPos = pos;
    if (Array.isArray(forward)) {
      const fl = Math.hypot(forward[0] || 0, forward[2] || 0);
      if (fl > 1e-4) this._listenerForward = [(forward[0] || 0) / fl, 0, (forward[2] || 0) / fl];
    }
    const p = toVec3Obj(pos);
    const f = toVec3Obj(forward);
    const u = toVec3Obj(up);
    if (p) this.base.updateListener(p, f || { x: 0, y: 0, z: -1 }, u || { x: 0, y: 1, z: 0 });
  }

  _emitRadar(kind, pos, strength = 0.75) {
    if (!pos) return;
    const dx = (pos[0] || 0) - (this._listenerPos[0] || 0);
    const dz = (pos[2] || 0) - (this._listenerPos[2] || 0);
    const fx = this._listenerForward[0] || 0;
    const fz = this._listenerForward[2] ?? -1;
    const fwdDot = dx * fx + dz * fz;
    const rightDot = dx * (-fz) + dz * fx;
    const relAngleRad = Math.atan2(rightDot, fwdDot);
    emitSoundRadarEvent({ kind, pos, strength, relAngleRad });
  }

  /**
   * Frame-by-frame continuous underwater audio modulation:
   *  - Sweeps Wet Exterior lowpass (2600 -> 750 -> 360 Hz) by depth & hull stagger
   *  - Crossfades 4-stem adaptive deep-ocean score by depth & combat intensity
   *  - Drives velocity-coupled cavitation thruster wash
   *  - Triggers pressurized hull stress groans & dry pressure alerts when crushStress > 0
   */
  updateEnvironment({
    depthM = 20,
    speedMps = 0,
    boostActive = false,
    crushStress = 0,
    staggered = false,
    combatIntensity = 0.15,
    bossProximity = 0.0,
    extractionActive = false,
    biomeId = null,
    relicTier = 1.0,
    bossPhase = 0,
    inBrinePool = false,
    brineIntensity = 0,
    inThermocline = false,
    thermoclineSpeedMps = 0,
    escalationStage = 0,
    shelfTier = undefined,
    curseStacks = undefined,
    diveBellActive = undefined,
    descentCount = undefined,
    dt = 0.016,
  } = {}) {
    this.depthM = Math.max(0, depthM);
    this.speedMps = Math.max(0, speedMps);
    this.crushStress = clamp(crushStress, 0, 1);
    this.staggered = !!staggered;
    this.combatIntensity = clamp(combatIntensity, 0, 1);
    this.bossProximity = clamp(bossProximity, 0, 1);
    this.extractionActive = Boolean(extractionActive);
    if (biomeId !== null && biomeId !== undefined) this.biomeId = biomeId;
    this.relicTier = Math.max(1.0, Number(relicTier) || 1.0);
    if (bossPhase !== undefined) this.bossPhase = Math.max(0, Number(bossPhase) || 0);
    if (inBrinePool !== undefined) this.inBrinePool = Boolean(inBrinePool);
    if (inThermocline !== undefined) this.inThermocline = Boolean(inThermocline);
    if (thermoclineSpeedMps !== undefined) this.thermoclineSpeedMps = Math.max(0, Number(thermoclineSpeedMps) || 0);
    if (escalationStage !== undefined) this.escalationStage = Math.max(0, Number(escalationStage) || 0);

    // Always update pure v2 ecology weights & 5th-stem target gain (safe no-op for audio nodes when headless)
    this.updateBiomeEcology({
      biomeId,
      depthM: this.depthM,
      crushStress: this.crushStress,
      inBrinePool: this.inBrinePool,
      brineIntensity,
      inThermocline: this.inThermocline,
      thermoclineSpeedMps: this.thermoclineSpeedMps,
      extractionActive: this.extractionActive,
      relicTier: this.relicTier,
      bossPhase: this.bossPhase,
      combatIntensity: this.combatIntensity,
      escalationStage: this.escalationStage,
    });

    this.setShelfAndCurseIntensity({
      depthM: this.depthM,
      shelfTier: shelfTier !== undefined ? shelfTier : this.shelfTier,
      curseStacks: curseStacks !== undefined ? curseStacks : this.curseStacks,
      diveBellActive: diveBellActive !== undefined ? diveBellActive : this.diveBellActive,
      bossProximity: this.bossProximity,
      combatIntensity: this.combatIntensity,
      descentCount: descentCount !== undefined ? descentCount : this.descentCount,
      dt,
    });

    if (!this.unlocked || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;

    // 1. Depth- & hull-coupled Wet Exterior lowpass
    const cutoffHz = computeUnderwaterCutoffHz(this.depthM, this.staggered, this.crushStress);
    this._wetLowpass.frequency.setTargetAtTime(cutoffHz, now, 0.14);

    // 2. Velocity-coupled cavitation thruster wash & turbine hum
    const speed01 = clamp(this.speedMps / 34.0, 0, 1);
    const boostAdd = boostActive ? 0.24 : 0;
    this._thrusterGain.gain.setTargetAtTime(0.012 + speed01 * 0.18 + boostAdd, now, 0.06);
    this._thrusterFilter.frequency.setTargetAtTime(280 + speed01 * 1250 + (boostActive ? 650 : 0), now, 0.06);
    this._thrusterHumOsc.frequency.setTargetAtTime(56 + speed01 * 92 + (boostActive ? 44 : 0), now, 0.06);
    this._thrusterHumGain.gain.setTargetAtTime(0.01 + speed01 * 0.065 + (boostActive ? 0.04 : 0), now, 0.06);

    // 3. Dynamic Exploration-to-Combat Hydrophone Mix across 4 core stems
    const depth01 = clamp(this.depthM / 460, 0, 1);
    const extBoost = this.extractionActive ? 0.72 : 0.0;
    const tension = clamp(Math.max(this.combatIntensity, this.bossProximity * 0.9, extBoost), 0, 1);
    const calmExplore = 1.0 - clamp((tension - 0.16) / 0.42, 0, 1);

    // Stem 1: Abyssal Sub-Drone mutes smoothly when real Lyria-4 stems are playing (zero drone clash!)
    if (this._subDroneGain) {
      this._subDroneGain.gain.setTargetAtTime(this.v5Player?.usingStems ? 0.0 : 0.22, now, 0.32);
    }
    this.submix.stems.subDrone.gain.setTargetAtTime(0.28 + depth01 * 0.54 + tension * 0.18, now, 0.28);
    // Stem 2: Bioluminescent Pad stays warm & serene during calm exploration, ducks smoothly in combat
    this.submix.stems.biolumPad.gain.setTargetAtTime(0.42 + calmExplore * 0.14 - tension * 0.18, now, 0.28);
    // Stem 3: Sonar Pulse Ostinato sleeps silently during calm sunlit exploration, ramps organically into combat
    const ostGain = clamp((tension - 0.18) * 1.18 + Math.max(0, depth01 - 0.30) * 0.26 + (this.extractionActive ? 0.24 : 0), 0, 0.78);
    this.submix.stems.sonarOstinato.gain.setTargetAtTime(ostGain, now, 0.24);
    // Stem 4: Leviathan Brass/Percussion surges in heavy combat, boss encounters, or active extraction holdout
    const brassGain = clamp((tension - 0.44) * 1.72 + this.bossProximity * 0.55 + (this.extractionActive ? 0.30 : 0), 0, 0.88);
    this.submix.stems.leviathanBrass.gain.setTargetAtTime(brassGain, now, 0.24);

    // 4. Pressurized hull stress groans & dry cockpit warning when crushStress > 0
    if (this.crushStress > 0.02) {
      if (now >= this._nextGroanTime) {
        this._playHullStressGroan(this.crushStress);
        this._nextGroanTime = now + (2.6 - this.crushStress * 1.45);
      }
      if (this.crushStress > 0.25 && now >= this._nextPressureAlertTime) {
        this.playPressureAlert(this.crushStress);
        this._nextPressureAlertTime = now + (1.6 - this.crushStress * 0.7);
      }
    }
  }

  // -------------------------------------------------------------------------
  // v2.0 Procedural Acoustic Ecology, 5th Stem Mixing & Tactile Combat/UX Cues
  // -------------------------------------------------------------------------

  updateBiomeEcology(params = {}) {
    const merged = {
      biomeId: params.biomeId ?? null,
      depthM: params.depthM ?? this.depthM,
      crushStress: params.crushStress ?? this.crushStress,
      inBrinePool: params.inBrinePool ?? this.inBrinePool,
      brineIntensity: params.brineIntensity ?? 0,
      inThermocline: params.inThermocline ?? this.inThermocline,
      thermoclineSpeedMps: params.thermoclineSpeedMps ?? this.thermoclineSpeedMps,
      extractionActive: params.extractionActive ?? this.extractionActive,
      relicTier: params.relicTier ?? this.relicTier,
      bossPhase: params.bossPhase ?? this.bossPhase,
      combatIntensity: params.combatIntensity ?? this.combatIntensity,
      escalationStage: params.escalationStage ?? this.escalationStage,
    };
    if (params.biomeId) this.biomeId = params.biomeId;
    this.ecology.updateBiomeEcology(merged);
    this.v5Player.setMixState({
      combatIntensity: merged.combatIntensity,
      bossProximity: merged.bossPhase > 0 ? Math.min(1, 0.45 + merged.bossPhase * 0.25) : this.bossProximity,
      depthM: merged.depthM,
      extractionActive: merged.extractionActive,
    });
    return {
      weights: this.ecology.weights,
      extractionStemGain: this.ecology.extractionStemGain,
    };
  }

  playCounterParry(worldPos = null, isDeflect = true) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playCounterParry(worldPos, isDeflect);
  }

  playOverdrive(frameId = 'breaker', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playOverdrive(frameId, worldPos);
  }

  playMagLock(engaged = true, worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playMagLock(engaged, worldPos);
  }

  playHarpoonSlam(worldPos = null, isMine = false, intensity = 1.0) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playHarpoonSlam(worldPos, isMine, intensity);
  }

  playRelicChime(tier = 1.0, worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playRelicChime(tier, worldPos);
  }

  playAugmentPick(rarity = 'common') {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playAugmentPick(rarity);
  }

  playQuickPing(type = 'attack', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playQuickPing(type, worldPos);
  }

  playRadioSquelch(phase = 'open', tone = 'pelagic') {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    this.ecology.playRadioSquelch(phase, tone);
  }

  // -------------------------------------------------------------------------
  // v3.0 6th Adaptive Stem (Deep-Shelf Pressure Ostinato) & Tactile Foley
  // -------------------------------------------------------------------------

  setShelfAndCurseIntensity(paramsOrShelf = {}, curseStacksArg = undefined, extra = undefined) {
    const opts =
      paramsOrShelf && typeof paramsOrShelf === 'object'
        ? paramsOrShelf
        : { ...(extra && typeof extra === 'object' ? extra : {}), shelfTier: paramsOrShelf, curseStacks: curseStacksArg };
    const depthM = opts.depthM !== undefined ? Math.max(0, Number(opts.depthM) || 0) : this.depthM;
    const shelfTier =
      opts.shelfTier !== undefined || opts.currentShelf !== undefined
        ? normalizeShelfTier(opts.shelfTier ?? opts.currentShelf, depthM)
        : normalizeShelfTier(null, depthM);
    const curseStacks = opts.curseStacks !== undefined ? Math.max(0, Number(opts.curseStacks) || 0) : this.curseStacks;
    const diveBellActive = opts.diveBellActive !== undefined ? Boolean(opts.diveBellActive) : this.diveBellActive;
    const bossProximity = opts.bossProximity !== undefined ? clamp(Number(opts.bossProximity) || 0, 0, 1) : this.bossProximity;
    const combatIntensity = opts.combatIntensity !== undefined ? clamp(Number(opts.combatIntensity) || 0, 0, 1) : this.combatIntensity;
    const descentCount = opts.descentCount !== undefined ? Math.max(0, Number(opts.descentCount) || 0) : this.descentCount;

    this.depthM = depthM;
    this.shelfTier = shelfTier;
    this.curseStacks = curseStacks;
    this.diveBellActive = diveBellActive;
    this.descentCount = descentCount;

    const merged = {
      depthM,
      shelfTier,
      curseStacks,
      diveBellActive,
      bossProximity,
      combatIntensity,
      descentCount,
      dt: opts.dt ?? 0.016,
    };
    if (this.v3Hydro) {
      const st = this.v3Hydro.setShelfAndCurseIntensity(merged);
      this.deepShelfStemGain = st.stemGain;
      return { ...st, deepShelfStemGain: st.stemGain };
    }
    this.deepShelfStemGain = computeDeepShelfStemGain(merged);
    return {
      ...merged,
      stemGain: this.deepShelfStemGain,
      deepShelfStemGain: this.deepShelfStemGain,
      humGain: 0,
    };
  }

  playDiveBellLock(action = 'bank', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix || !this.v3Hydro) return;
    this.v3Hydro.playDiveBellLock(action, worldPos);
  }

  playEliteTelegraph(unblockable = false, worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix || !this.v3Hydro) return;
    this.v3Hydro.playEliteTelegraphChirp(Boolean(unblockable), worldPos);
  }

  /** v4.0 Harmonic discovery swell on expedition stage advance, landmarks, SOS beacons & extraction unlock. */
  playDiscoverySwell(kind = 'stage', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    if (this.v3Hydro?.playDiscoverySwell) {
      this.v3Hydro.playDiscoverySwell(kind, worldPos);
    }
  }

  /** v4.0 Dry cockpit Mission Guidance [H] toggle chirp. */
  playGuidanceToggle(enabled = true) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    if (this.v3Hydro?.playGuidanceToggle) {
      this.v3Hydro.playGuidanceToggle(Boolean(enabled));
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(enabled ? 1960 : 2480, now);
    osc.frequency.exponentialRampToValueAtTime(enabled ? 2960 : 1560, now + 0.06);
    const g = ctxGainEnv(this.ctx, now, 0.09, 0.07);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  _makeSpatialPanner(worldPos, targetBus, maxDist = 240, ttlSec = 2.6) {
    const p = toVec3Obj(worldPos);
    if (!p || !this.ctx) return targetBus;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 5.0;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 0.85;
    panner.positionX.value = p.x;
    panner.positionY.value = p.y;
    panner.positionZ.value = p.z;

    // Distance water absorption LPF + 3-sample seabed ridge occlusion
    const dist = Math.hypot(p.x - this._listenerPos[0], p.y - this._listenerPos[1], p.z - this._listenerPos[2]);
    const depthCut = computeUnderwaterCutoffHz(this.depthM, this.staggered, this.crushStress);
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = computeWaterAbsorptionCutoffHz(dist, Math.max(depthCut, 2400));
    const occGain = this.ctx.createGain();
    occGain.gain.value = computeSeabedOcclusionGain(this._listenerPos, [p.x, p.y, p.z], this._sampleSeabedFn, this._worldSeed);
    panner.connect(lpf);
    lpf.connect(occGain);
    occGain.connect(targetBus);

    const vId = registerSpatialVoice(this.voiceBudget, {
      priority: 40,
      stop: () => { try { panner.disconnect(); lpf.disconnect(); occGain.disconnect(); } catch (_) {} },
    });
    if (typeof setTimeout === 'function' && ttlSec > 0) {
      const tid = setTimeout(() => {
        this._activeEchoTimeouts.delete(tid);
        releaseSpatialVoice(this.voiceBudget, vId);
        try { panner.disconnect(); lpf.disconnect(); occGain.disconnect(); } catch (_) {}
      }, Math.min(4000, Math.round(ttlSec * 1000)));
      this._activeEchoTimeouts.add(tid);
    }
    return panner;
  }

  // -------------------------------------------------------------------------
  // 3D HRTF Active Sonar + Physically Delayed Directional Echoes (2*dist/1500)
  // -------------------------------------------------------------------------

  /**
   * Emits a 1.85 kHz -> 2.3 kHz metallic sonar ping and schedules directional HRTF echo
   * returns timed by echo.delaySec (2 * dist / 1500) pitched distinctly for:
   *   - Leviathans (low resonant thrum)
   *   - Rival Mechs (sharp metallic return)
   *   - Salvage Vaults (harmonic double-chirp)
   */
  playSonarPing(originPos = null, echoes = []) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    this.triggerPriorityDuck(-6, 0.012, 0.28);

    const out = this._makeSpatialPanner(originPos, this.submix.priorityImpact, 450);

    // Primary metallic active sonar ping (1.85 kHz -> 2.3 kHz upward chirp + ringing harmonic)
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(1850, now);
    osc1.frequency.exponentialRampToValueAtTime(2300, now + 0.14);
    osc2.frequency.setValueAtTime(3700, now);
    osc2.frequency.exponentialRampToValueAtTime(4600, now + 0.14);

    const pingEnv = this.ctx.createGain();
    pingEnv.gain.setValueAtTime(0.001, now);
    pingEnv.gain.linearRampToValueAtTime(0.42, now + 0.012);
    pingEnv.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);

    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.value = 0.16;

    osc1.connect(pingEnv);
    osc2.connect(overtoneGain);
    overtoneGain.connect(pingEnv);
    pingEnv.connect(out);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.76);
    osc2.stop(now + 0.76);

    // Schedule physically delayed directional HRTF echoes (capped to 4 strongest echoes!)
    if (!Array.isArray(echoes)) return;
    const maxEchoes = Math.min(echoes.length, 4);
    for (let i = 0; i < maxEchoes; i++) {
      const echo = echoes[i];
      if (!echo || !echo.pos) continue;
      const delaySec =
        typeof echo.delaySec === 'number'
          ? clamp(echo.delaySec, 0.03, 3.0)
          : clamp((2.0 * (echo.distM || 50)) / SPEED_OF_SOUND_WATER, 0.03, 3.0);
      this._scheduleSonarEcho(echo, now + delaySec, delaySec);
    }
  }

  _scheduleSonarEcho(echo, startTime, delaySec = 0.25) {
    if (!this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const echoOut = this._makeSpatialPanner(echo.pos, this.submix.wetExterior, 550, Math.min(4.0, delaySec + 1.0));
    const distAtten = clamp(1.0 - (echo.distM || 60) / 480, 0.18, 0.88);
    const kind = String(echo.kind || '');
    const idStr = String(echo.targetId || '');
    const isLeviathan =
      kind === 'boss' ||
      echo.archetype === 'charybdis_leviathan' ||
      idStr.includes('leviathan') ||
      idStr.includes('charybdis');

    if (isLeviathan) {
      // Leviathan: low resonant abyssal thrum
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      osc.type = 'sawtooth';
      sub.type = 'sine';
      osc.frequency.setValueAtTime(148, startTime);
      osc.frequency.exponentialRampToValueAtTime(86, startTime + 0.65);
      sub.frequency.setValueAtTime(74, startTime);
      sub.frequency.exponentialRampToValueAtTime(48, startTime + 0.65);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(0.45 * distAtten, startTime + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, startTime + 0.72);
      osc.connect(lp);
      sub.connect(lp);
      lp.connect(g);
      g.connect(echoOut);
      osc.start(startTime);
      sub.start(startTime);
      osc.stop(startTime + 0.75);
      sub.stop(startTime + 0.75);
    } else if (kind === 'salvage_vault') {
      // Salvage Vault: harmonic double-chirp
      const freqs = [1180, 1770];
      for (let k = 0; k < 2; k++) {
        const t0 = startTime + k * 0.085;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freqs[k], t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.28 * distAtten, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.16);
        osc.connect(g);
        g.connect(echoOut);
        osc.start(t0);
        osc.stop(t0 + 0.18);
      }
    } else if (kind === 'player') {
      // Rival Mech: sharp metallic sonar return
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2480, startTime);
      osc.frequency.exponentialRampToValueAtTime(2120, startTime + 0.22);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2300;
      bp.Q.value = 5.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(0.36 * distAtten, startTime + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.28);
      osc.connect(bp);
      bp.connect(g);
      g.connect(echoOut);
      osc.start(startTime);
      osc.stop(startTime + 0.30);
    } else {
      // Hostile construct return
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1620, startTime);
      osc.frequency.exponentialRampToValueAtTime(1440, startTime + 0.20);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(0.26 * distAtten, startTime + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.24);
      osc.connect(g);
      g.connect(echoOut);
      osc.start(startTime);
      osc.stop(startTime + 0.26);
    }
  }

  // -------------------------------------------------------------------------
  // 3-Layer Randomized-EQ Underwater Metallic Impacts, Whizbys, & Foley
  // -------------------------------------------------------------------------

  /**
   * 3-layer weighty underwater impact (broadband hydro-snap + damped sub-punch + cavitation collapse).
   * Used as procedural fallback when OGG banks aren't loaded or for non-OGG heavy impacts.
   */
  playUnderwaterImpact(archetype = 'metallic_hit', worldPos = null, intensity = 1.0) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = clamp(intensity, 0.2, 1.5);
    const jitter = 0.92 + Math.random() * 0.16;
    const isPriority =
      archetype === 'breach_rip' ||
      archetype === 'torpedo' ||
      archetype === 'explosion' ||
      archetype === 'stagger_break';

    if (isPriority) {
      this.triggerPriorityDuck(-6, 0.012, 0.28);
    }

    const bus = isPriority ? this.submix.priorityImpact : this.submix.wetExterior;
    const out = this._makeSpatialPanner(worldPos, bus, isPriority ? 360 : 200);

    // Subtle randomized low-Q EQ (+/- 3.5 dB) to prevent repetitive ear fatigue
    const randEq = ctx.createBiquadFilter();
    randEq.type = 'peaking';
    randEq.frequency.value = 380 + Math.random() * 950;
    randEq.Q.value = 1.0;
    randEq.gain.value = (Math.random() - 0.5) * 7.0;
    randEq.connect(out);

    // Layer 2 Body: chest-thumping damped sub-water pressure punch (no ringing tonal oscillators)
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    const subStart = archetype === 'breach_rip' ? 142 : isPriority ? 124 : 112;
    const subDur = isPriority ? 0.32 : 0.16;
    subOsc.frequency.setValueAtTime(subStart * jitter, now);
    subOsc.frequency.exponentialRampToValueAtTime(34, now + subDur);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.001, now);
    subEnv.gain.linearRampToValueAtTime(0.72 * amp, now + 0.006);
    subEnv.gain.exponentialRampToValueAtTime(0.001, now + subDur + 0.02);
    subOsc.connect(subEnv);
    subEnv.connect(randEq);
    subOsc.start(now);
    subOsc.stop(now + subDur + 0.04);

    if (this.base?._noiseBuf) {
      // Layer 1 Transient (0-28 ms): punchy broadband impact crack + damped hydro-snap
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.base._noiseBuf;
      crackSrc.playbackRate.value = jitter;
      const crackBp = ctx.createBiquadFilter();
      crackBp.type = 'bandpass';
      crackBp.frequency.value = (isPriority ? 1450 : 1200) * jitter;
      crackBp.Q.value = 0.85;
      const crackEnv = ctx.createGain();
      crackEnv.gain.setValueAtTime(0.46 * amp, now);
      crackEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      crackSrc.connect(crackBp);
      crackBp.connect(crackEnv);
      crackEnv.connect(randEq);
      crackSrc.start(now);
      crackSrc.stop(now + 0.036);

      // Layer 3 Tail: turbulent cavitation bubble collapse & muffled hull thud
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.base._noiseBuf;
      nSrc.playbackRate.value = 0.78 + Math.random() * 0.24;
      const nLp = ctx.createBiquadFilter();
      nLp.type = 'lowpass';
      nLp.frequency.setValueAtTime(isPriority ? 1650 : 980, now);
      nLp.frequency.exponentialRampToValueAtTime(160, now + (isPriority ? 0.45 : 0.22));
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.42 * amp, now);
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + (isPriority ? 0.48 : 0.24));
      nSrc.connect(nLp);
      nLp.connect(nEnv);
      nEnv.connect(randEq);
      nSrc.start(now);
      nSrc.stop(now + (isPriority ? 0.52 : 0.26));
    }
  }

  /**
   * Lyra-style 3D HRTF Doppler Projectile / Torpedo Pass-By Whizby Cue.
   */
  playProjectileWhizby(worldPos = null, speedMps = 45.0, projectileId = null) {
    if (!this.unlocked || !this.ctx || !this.submix?.wetExterior) return;
    const now = this.ctx.currentTime;
    if (projectileId) {
      const last = this._whizbyCooldownMap.get(projectileId) || 0;
      if (now - last < 0.45) return;
      this._whizbyCooldownMap.set(projectileId, now);
      if (this._whizbyCooldownMap.size > 64) this._whizbyCooldownMap.clear();
    }
    const noiseBuf = this._noiseBuf || this.base?._noiseBuf;
    if (!noiseBuf) return;
    const speedFactor = Math.max(0.7, Math.min(2.2, speedMps / 28.0));
    const jitter = 0.90 + Math.random() * 0.20;
    const dur = Math.max(0.14, 0.28 / speedFactor);
    const out = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 145);
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = noiseBuf;
    nSrc.playbackRate.value = speedFactor * jitter;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.8;
    bp.frequency.setValueAtTime(2400 * speedFactor * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(520 * jitter, now + dur);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(0.36, now + dur * 0.36);
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    nSrc.connect(bp); bp.connect(env); env.connect(out);
    nSrc.start(now); nSrc.stop(now + dur + 0.03);
  }

  playHullStressCreak(isCrush = false) {
    if (!this.unlocked || !this.ctx || !this.submix?.dryCockpit) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isCrush ? 76 : 64, now);
    osc.frequency.exponentialRampToValueAtTime(isCrush ? 36 : 44, now + (isCrush ? 0.85 : 0.65));
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(isCrush ? 340 : 220, now);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(isCrush ? 0.24 : 0.13, now + 0.12);
    env.gain.exponentialRampToValueAtTime(0.0008, now + (isCrush ? 0.90 : 0.70));
    osc.connect(lp); lp.connect(env); env.connect(this.submix.dryCockpit);
    osc.start(now); osc.stop(now + (isCrush ? 0.95 : 0.74));
  }

  playWeaponFire(type = 'cavitation_bolt', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const out = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 195);

    // Layer crisp spatial gun-muzzle mechanical bolt percussion + hydraulic recoil cushion
    this.v3Hydro?.playMuzzleMechanics?.(type, worldPos);

    if (type === 'plasma_lance') {
      // Superheated low-mid plasma boil + resonant upward-to-downward sweep
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(360 * jitter, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(108 * jitter, now + 0.24);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(540 * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(1250 * jitter, now + 0.08);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.25);
      bp.Q.value = 3.2;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.46, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(bp);
      bp.connect(env);
      env.connect(out);
      osc.start(now);
      osc.stop(now + 0.30);

      if (this.base._noiseBuf) {
        const boil = ctx.createBufferSource();
        boil.buffer = this.base._noiseBuf;
        const boilBp = ctx.createBiquadFilter();
        boilBp.type = 'bandpass';
        boilBp.frequency.setValueAtTime(920, now);
        boilBp.Q.value = 2.4;
        const boilEnv = ctx.createGain();
        boilEnv.gain.setValueAtTime(0.28, now);
        boilEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        boil.connect(boilBp);
        boilBp.connect(boilEnv);
        boilEnv.connect(out);
        boil.start(now);
        boil.stop(now + 0.24);
      }
      return;
    }

    if (type === 'rail_flechette') {
      // Sharp supersonic transient snap + electromagnetic rail crack
      const snap = ctx.createOscillator();
      snap.type = 'square';
      snap.frequency.setValueAtTime(3350 * jitter, now);
      snap.frequency.exponentialRampToValueAtTime(520 * jitter, now + 0.055);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 2100;
      hp.Q.value = 2.6;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.36, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      snap.connect(hp);
      hp.connect(env);
      env.connect(out);
      snap.start(now);
      snap.stop(now + 0.085);

      if (this.base._noiseBuf) {
        const crack = ctx.createBufferSource();
        crack.buffer = this.base._noiseBuf;
        const crackBp = ctx.createBiquadFilter();
        crackBp.type = 'bandpass';
        crackBp.frequency.value = 3200;
        crackBp.Q.value = 1.8;
        const crackEnv = ctx.createGain();
        crackEnv.gain.setValueAtTime(0.32, now);
        crackEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
        crack.connect(crackBp);
        crackBp.connect(crackEnv);
        crackEnv.connect(out);
        crack.start(now);
        crack.stop(now + 0.055);
      }
      return;
    }

    if (type === 'depth_mortar' || type === 'enemy_mortar') {
      // Deep pneumatic tube launch thump + pressurized water expulsion
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(142 * jitter, now);
      thump.frequency.exponentialRampToValueAtTime(40, now + 0.22);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.62, now + 0.01);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      thump.connect(env);
      env.connect(out);
      thump.start(now);
      thump.stop(now + 0.28);

      if (this.base._noiseBuf) {
        const puff = ctx.createBufferSource();
        puff.buffer = this.base._noiseBuf;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(460, now);
        lp.frequency.exponentialRampToValueAtTime(130, now + 0.20);
        const pEnv = ctx.createGain();
        pEnv.gain.setValueAtTime(0.34, now);
        pEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        puff.connect(lp);
        lp.connect(pEnv);
        pEnv.connect(out);
        puff.start(now);
        puff.stop(now + 0.24);
      }
      return;
    }

    if (type === 'emp_torpedo') {
      // Electric downward sweep + sub-bass pulse
      const zapA = ctx.createOscillator();
      const zapB = ctx.createOscillator();
      zapA.type = 'sawtooth';
      zapB.type = 'square';
      zapA.frequency.setValueAtTime(1020 * jitter, now);
      zapA.frequency.exponentialRampToValueAtTime(175, now + 0.28);
      zapB.frequency.setValueAtTime(1045 * jitter, now);
      zapB.frequency.exponentialRampToValueAtTime(160, now + 0.28);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.28);
      bp.Q.value = 3.0;
      const zEnv = ctx.createGain();
      zEnv.gain.setValueAtTime(0.001, now);
      zEnv.gain.linearRampToValueAtTime(0.38, now + 0.012);
      zEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      zapA.connect(bp);
      zapB.connect(bp);
      bp.connect(zEnv);
      zEnv.connect(out);
      zapA.start(now);
      zapB.start(now);
      zapA.stop(now + 0.32);
      zapB.stop(now + 0.32);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(84, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.26);
      const sEnv = ctx.createGain();
      sEnv.gain.setValueAtTime(0.45, now);
      sEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      sub.connect(sEnv);
      sEnv.connect(out);
      sub.start(now);
      sub.stop(now + 0.30);
      return;
    }

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    if (type === 'harpoon') {
      // Heavy pneumatic hydraulic launch + chain snap
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(290 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(64, now + 0.22);
      env.gain.setValueAtTime(0.48, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    } else if (type === 'torpedo') {
      // Supercavitation tube ignition whoosh
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(340 * jitter, now + 0.18);
      env.gain.setValueAtTime(0.44, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    } else {
      // Twin cavitation autocannon punch
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420 * jitter, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.085);
      env.gain.setValueAtTime(0.28, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    osc.connect(lp);
    lp.connect(env);
    env.connect(out);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  playHarpoonLatch(worldPos = null) {
    this.playUnderwaterImpact('metallic_hit', worldPos, 0.85);
  }

  playBoostDash(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const out = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 140);
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.base._noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(280, now + 0.38);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
    nSrc.connect(bp);
    bp.connect(g);
    g.connect(out);
    nSrc.start(now);
    nSrc.stop(now + 0.42);
  }

  playSalvageClaimed(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Crisp dry cockpit confirmation triad
    const notes = [880, 1174.66, 1760];
    notes.forEach((f, idx) => {
      const t0 = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.22, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(g);
      g.connect(this.submix.dryCockpit);
      osc.start(t0);
      osc.stop(t0 + 0.25);
    });
    if (worldPos) {
      this.playUnderwaterImpact('metallic_hit', worldPos, 0.55);
    }
  }

  _playHullStressGroan(stress01) {
    if (!this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const fStart = 95 + Math.random() * 45;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.linearRampToValueAtTime(fStart * 0.72, now + 0.85);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(240 + stress01 * 180, now);
    bp.Q.value = 6.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * clamp(stress01, 0.2, 1), now + 0.22);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(bp);
    bp.connect(g);
    g.connect(this.submix.wetExterior);
    osc.start(now);
    osc.stop(now + 1.0);
  }

  // -------------------------------------------------------------------------
  // Dry Cockpit Telemetry & UI Foley (Crisp Unfiltered 2-6 kHz)
  // -------------------------------------------------------------------------

  playLockOnClick() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2950, now);
    osc.frequency.exponentialRampToValueAtTime(4200, now + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.048);
  }

  playPressureAlert(severity01 = 0.6) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2400 + severity01 * 800, now);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3100;
    hp.Q.value = 3.0;
    const g = ctxGainEnv(this.ctx, now, 0.12 * clamp(severity01, 0.3, 1), 0.09);
    osc.connect(hp);
    hp.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playUiHover() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    if (this.v3Hydro) {
      this.v3Hydro.playGlassBladeHover();
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2400, now);
    osc.frequency.exponentialRampToValueAtTime(3200, now + 0.025);
    const g = ctxGainEnv(this.ctx, now, 0.06, 0.032);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.038);
  }

  playUiConfirm() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    if (this.v3Hydro) {
      this.v3Hydro.playGlassBladeConfirm();
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2100, now);
    osc.frequency.exponentialRampToValueAtTime(4400, now + 0.065);
    const g = ctxGainEnv(this.ctx, now, 0.11, 0.075);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playTabSwitch() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    if (this.v3Hydro) {
      this.v3Hydro.playTabSwitch();
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(2340, now);
    osc.frequency.exponentialRampToValueAtTime(1620, now + 0.036);
    const g = ctxGainEnv(this.ctx, now, 0.085, 0.04);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  playUiBack() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2800, now);
    osc.frequency.exponentialRampToValueAtTime(1650, now + 0.055);
    const g = ctxGainEnv(this.ctx, now, 0.08, 0.062);
    osc.connect(g);
    g.connect(this.submix.dryCockpit);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // -------------------------------------------------------------------------
  // Overhaul Tactical Combat, Extraction, Boss & Radio Synthesis Cues
  // -------------------------------------------------------------------------

  /**
   * Crisp harmonic dry-cockpit Hydro-Graze evasion chime (1480 Hz -> 2220 Hz).
   */
  playHydroGraze() {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.setValueAtTime(1480, now);
    oscA.frequency.exponentialRampToValueAtTime(2220, now + 0.09);
    const gA = ctxGainEnv(ctx, now, 0.24, 0.22);
    oscA.connect(gA);
    gA.connect(this.submix.dryCockpit);
    oscA.start(now);
    oscA.stop(now + 0.24);

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(2220, now + 0.045);
    oscB.frequency.exponentialRampToValueAtTime(2960, now + 0.14);
    const gB = ctxGainEnv(ctx, now + 0.045, 0.16, 0.20);
    oscB.connect(gB);
    gB.connect(this.submix.dryCockpit);
    oscB.start(now + 0.045);
    oscB.stop(now + 0.26);
  }

  /**
   * Massive underwater sea-mine detonation: 48 Hz -> 18 Hz sub-bass shockwave,
   * -8 dB priority duck, and roaring cavitation explosion on priorityImpact bus.
   */
  playMineDetonate(worldPos = null, intensity = 1.25) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = clamp(intensity, 0.4, 1.6);

    this.triggerPriorityDuck(-8, 0.010, 0.42);
    const out = this._makeSpatialPanner(worldPos, this.submix.priorityImpact, 460);

    // Sub-bass pressure shockwave (48 Hz -> 18 Hz)
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(48, now);
    sub.frequency.exponentialRampToValueAtTime(18, now + 0.85);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.001, now);
    subEnv.gain.linearRampToValueAtTime(0.88 * amp, now + 0.014);
    subEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.98);
    sub.connect(subEnv);
    subEnv.connect(out);
    sub.start(now);
    sub.stop(now + 1.02);

    // Metallic mine casing blast overtone
    const metal = ctx.createOscillator();
    metal.type = 'sawtooth';
    metal.frequency.setValueAtTime(165, now);
    metal.frequency.exponentialRampToValueAtTime(42, now + 0.35);
    const mlp = ctx.createBiquadFilter();
    mlp.type = 'lowpass';
    mlp.frequency.value = 520;
    const mEnv = ctx.createGain();
    mEnv.gain.setValueAtTime(0.36 * amp, now);
    mEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.40);
    metal.connect(mlp);
    mlp.connect(mEnv);
    mEnv.connect(out);
    metal.start(now);
    metal.stop(now + 0.42);

    // Cavitation roar tail
    if (this.base._noiseBuf) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.base._noiseBuf;
      nSrc.playbackRate.value = 0.72;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1650, now);
      lp.frequency.exponentialRampToValueAtTime(120, now + 1.05);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.64 * amp, now);
      nEnv.gain.exponentialRampToValueAtTime(0.001, now + 1.12);
      nSrc.connect(lp);
      lp.connect(nEnv);
      nEnv.connect(out);
      nSrc.start(now);
      nSrc.stop(now + 1.15);
    }
  }

  /**
   * Surface Lift-Bag Extraction Winch: heavy metallic cable ratchet + rising transponder ping.
   */
  playExtractionWinch(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const wetOut = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 280);

    // 3 heavy metallic cable ratchet clicks
    for (let k = 0; k < 3; k++) {
      const t0 = now + k * 0.085;
      const clack = ctx.createOscillator();
      clack.type = 'square';
      clack.frequency.setValueAtTime(240 + k * 35, t0);
      clack.frequency.exponentialRampToValueAtTime(95, t0 + 0.045);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 680;
      bp.Q.value = 4.2;
      const g = ctxGainEnv(ctx, t0, 0.34, 0.055);
      clack.connect(bp);
      bp.connect(g);
      g.connect(wetOut);
      clack.start(t0);
      clack.stop(t0 + 0.065);
    }

    // Rising dry-cockpit extraction transponder ping
    const ping = ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(920, now + 0.14);
    ping.frequency.exponentialRampToValueAtTime(1640, now + 0.34);
    const pg = ctxGainEnv(ctx, now + 0.14, 0.22, 0.32);
    ping.connect(pg);
    pg.connect(this.submix.dryCockpit);
    ping.start(now + 0.14);
    ping.stop(now + 0.48);
  }

  /**
   * Extraction Complete: triumphant pressurized cockpit seal + harmonic chord on dryCockpit & priorityImpact.
   */
  playExtractionComplete(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-5, 0.015, 0.45);

    // Pressurized airlock seal hiss
    if (this.base._noiseBuf) {
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.base._noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850, now);
      bp.frequency.exponentialRampToValueAtTime(620, now + 0.34);
      bp.Q.value = 2.0;
      const hg = ctxGainEnv(ctx, now, 0.18, 0.36);
      hiss.connect(bp);
      bp.connect(hg);
      hg.connect(this.submix.dryCockpit);
      hiss.start(now);
      hiss.stop(now + 0.38);
    }

    // Triumphant D-major9 chord swell
    const chord = [293.66, 440.0, 587.33, 739.99, 880.0];
    for (let i = 0; i < chord.length; i++) {
      const t0 = now + i * 0.045;
      const osc = ctx.createOscillator();
      osc.type = i < 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i], t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.92);
      osc.connect(g);
      g.connect(this.submix.dryCockpit);
      osc.start(t0);
      osc.stop(t0 + 0.96);
    }

    if (worldPos) {
      const out = this._makeSpatialPanner(worldPos, this.submix.priorityImpact, 320);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(110, now);
      sub.frequency.exponentialRampToValueAtTime(55, now + 0.36);
      const sg = ctxGainEnv(ctx, now, 0.34, 0.42);
      sub.connect(sg);
      sg.connect(out);
      sub.start(now);
      sub.stop(now + 0.45);
    }
  }

  /**
   * Ally Tether Rebooted: rising hydro-turbine & capacitor restart sweep + cockpit green-light chime.
   */
  playAllyRebooted(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const wetOut = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 220);

    const turb = ctx.createOscillator();
    turb.type = 'sawtooth';
    turb.frequency.setValueAtTime(115, now);
    turb.frequency.exponentialRampToValueAtTime(860, now + 0.48);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(380, now);
    lp.frequency.exponentialRampToValueAtTime(1900, now + 0.48);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(0.30, now + 0.12);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    turb.connect(lp);
    lp.connect(tg);
    tg.connect(wetOut);
    turb.start(now);
    turb.stop(now + 0.58);

    // Dry cockpit confirmation double-chirp
    const notes = [1046.5, 1567.98];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + 0.32 + i * 0.08;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t0);
      const g = ctxGainEnv(ctx, t0, 0.18, 0.16);
      osc.connect(g);
      g.connect(this.submix.dryCockpit);
      osc.start(t0);
      osc.stop(t0 + 0.18);
    }
  }

  /**
   * Brief metallic bandpass hull-grind scrape against wrecks/canyon rock.
   */
  playHullScrape(worldPos = null, intensity = 0.85) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (now < this._nextHullScrapeTime) return;
    this._nextHullScrapeTime = now + 0.22;

    const amp = clamp(intensity, 0.2, 1.3);
    const out = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 140);

    const grind = ctx.createOscillator();
    grind.type = 'sawtooth';
    grind.frequency.setValueAtTime(185 + Math.random() * 65, now);
    grind.frequency.linearRampToValueAtTime(112, now + 0.18);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.19);
    bp.Q.value = 4.6;

    const g = ctxGainEnv(ctx, now, 0.26 * amp, 0.21);
    grind.connect(bp);
    bp.connect(g);
    g.connect(out);
    grind.start(now);
    grind.stop(now + 0.23);

    if (this.base._noiseBuf) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.base._noiseBuf;
      const nBp = ctx.createBiquadFilter();
      nBp.type = 'bandpass';
      nBp.frequency.value = 1350;
      nBp.Q.value = 3.5;
      const ng = ctxGainEnv(ctx, now, 0.22 * amp, 0.18);
      nSrc.connect(nBp);
      nBp.connect(ng);
      ng.connect(out);
      nSrc.start(now);
      nSrc.stop(now + 0.20);
    }
  }

  /**
   * Charybdis Maelstrom Vortex: deep 36 Hz whirlpool rumble & swirling abyssal current roar.
   */
  playLeviathanVortex(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-5, 0.020, 0.55);
    const out = this._makeSpatialPanner(worldPos, this.submix.priorityImpact, 520);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(36, now);
    sub.frequency.linearRampToValueAtTime(42, now + 0.75);
    sub.frequency.linearRampToValueAtTime(32, now + 1.65);

    const over = ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.setValueAtTime(54, now);
    over.frequency.linearRampToValueAtTime(63, now + 0.85);
    over.frequency.linearRampToValueAtTime(48, now + 1.65);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.64, now + 0.28);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
    sub.connect(lp);
    over.connect(lp);
    lp.connect(g);
    g.connect(out);
    sub.start(now);
    over.start(now);
    sub.stop(now + 1.80);
    over.stop(now + 1.80);

    if (this.base._noiseBuf) {
      const swirl = ctx.createBufferSource();
      swirl.buffer = this.base._noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(220, now);
      bp.frequency.linearRampToValueAtTime(560, now + 0.85);
      bp.frequency.exponentialRampToValueAtTime(160, now + 1.70);
      bp.Q.value = 1.9;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.38, now + 0.25);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 1.72);
      swirl.connect(bp);
      bp.connect(ng);
      ng.connect(out);
      swirl.start(now);
      swirl.stop(now + 1.76);
    }
  }

  /**
   * Charybdis Weak Node Break: crystalline carapace shatter + priority impact duck.
   */
  playLeviathanNodeBreak(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-7, 0.012, 0.36);
    const out = this._makeSpatialPanner(worldPos, this.submix.priorityImpact, 460);

    // Sub-bass carapace rupture
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(132, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.48);
    const sg = ctxGainEnv(ctx, now, 0.72, 0.54);
    sub.connect(sg);
    sg.connect(out);
    sub.start(now);
    sub.stop(now + 0.58);

    // Crystalline glass-chitin shatter cluster
    const shards = [1880, 2640, 3420, 4180];
    for (let i = 0; i < shards.length; i++) {
      const t0 = now + i * 0.028;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(shards[i], t0);
      osc.frequency.exponentialRampToValueAtTime(shards[i] * 0.76, t0 + 0.26);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = shards[i];
      bp.Q.value = 6.5;
      const g = ctxGainEnv(ctx, t0, 0.26, 0.28);
      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(t0);
      osc.stop(t0 + 0.30);
    }
  }

  /**
   * Charybdis Phase 3 Enrage: multi-harmonic abyssal boss roar + priority duck.
   */
  playLeviathanPhase3(worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.triggerPriorityDuck(-7, 0.014, 0.58);
    const out = this._makeSpatialPanner(worldPos, this.submix.priorityImpact, 600);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(740, now);
    lp.frequency.linearRampToValueAtTime(420, now + 0.65);
    lp.frequency.exponentialRampToValueAtTime(155, now + 1.85);
    lp.Q.value = 3.2;

    const masterEnv = ctx.createGain();
    masterEnv.gain.setValueAtTime(0.001, now);
    masterEnv.gain.linearRampToValueAtTime(0.68, now + 0.14);
    masterEnv.gain.exponentialRampToValueAtTime(0.001, now + 1.92);
    lp.connect(masterEnv);
    masterEnv.connect(out);

    const harmonics = [46.0, 69.2, 92.5, 139.0];
    for (let i = 0; i < harmonics.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(harmonics[i] * 1.12, now);
      osc.frequency.exponentialRampToValueAtTime(harmonics[i] * 0.68, now + 1.85);
      const hg = ctx.createGain();
      hg.gain.value = 0.32 / (i + 1);
      osc.connect(hg);
      hg.connect(lp);
      osc.start(now);
      osc.stop(now + 1.95);
    }
  }

  /**
   * Handler Vane Tactical Radio Dispatch: bandpass-filtered (550-2400 Hz) walkie-talkie
   * squelch chirp on the `dryCockpit` bus.
   */
  playRadioDispatch(urgency = 'info') {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const level = String(urgency || 'info').toLowerCase();

    // 550-2400 Hz tactical radio bandpass chain (HPF 550 Hz -> LPF 2400 Hz)
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = 550;
    hpf.Q.value = 0.8;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 2400;
    lpf.Q.value = 0.9;

    hpf.connect(lpf);
    lpf.connect(this.submix.dryCockpit);

    // Opening radio static squelch burst
    if (this.base._noiseBuf) {
      const sq = ctx.createBufferSource();
      sq.buffer = this.base._noiseBuf;
      const sqGain = ctxGainEnv(ctx, now, 0.14, 0.065);
      sq.connect(sqGain);
      sqGain.connect(hpf);
      sq.start(now);
      sq.stop(now + 0.075);
    }

    // Carrier squelch chirp pitched by urgency ('info' | 'warning' | 'critical')
    const tones =
      level === 'critical'
        ? [1760, 1320, 1760]
        : level === 'warning'
          ? [1480, 1180]
          : [1320, 1680];

    for (let i = 0; i < tones.length; i++) {
      const t0 = now + 0.025 + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = level === 'critical' ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(tones[i], t0);
      const g = ctxGainEnv(ctx, t0, 0.13, 0.048);
      osc.connect(g);
      g.connect(hpf);
      osc.start(t0);
      osc.stop(t0 + 0.055);
    }
  }

  // -------------------------------------------------------------------------
  // 4-Stem Adaptive Deep-Ocean Score Scheduler
  // -------------------------------------------------------------------------

  _startAdaptiveDeepOceanScore() {
    if (this._scoreTimer || !this.ctx) return;
    // D Phrygian / Dorian deep-sea scale
    const padChords = [
      [146.83, 220.0, 261.63], // Dm7
      [130.81, 196.0, 246.94], // Cmaj7
      [116.54, 174.61, 220.0], // Bbmaj7
      [110.0, 164.81, 220.0], // A5
    ];
    const ostinatoFreqs = [73.42, 73.42, 87.31, 73.42, 98.0, 82.41, 73.42, 65.41];
    const brassFreqs = [146.83, 155.56, 130.81, 110.0];

    this._nextNoteTime = this.ctx.currentTime + 0.05;
    const LOOKAHEAD_SEC = 0.12;
    const STEP_SEC = 0.34;
    this._scoreTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.submix || this.pausedDuck) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (this.v5Player?.usingStems) { this._nextNoteTime = this.ctx.currentTime + 0.05; return; }
      const ctx = this.ctx;
      if (this._nextNoteTime < ctx.currentTime - 0.5) this._nextNoteTime = ctx.currentTime + 0.04;
      while (this._nextNoteTime < ctx.currentTime + LOOKAHEAD_SEC) {
        const now = this._nextNoteTime;
        this._nextNoteTime += STEP_SEC;
        const step = this._scoreStep++ % 16;

      // Stem 2: Bioluminescent Pad (every 8 steps = ~2.8s lush shimmer)
      if (step % 8 === 0) {
        const chord = padChords[(step >> 3) % padChords.length];
        for (let i = 0; i < chord.length; i++) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = chord[i] * (this.depthM > 250 ? 1.0 : 2.0);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 520 + (1 - clamp(this.depthM / 450, 0, 1)) * 780;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.085, now + 0.65);
          g.gain.exponentialRampToValueAtTime(0.001, now + 2.75);
          osc.connect(lp);
          lp.connect(g);
          g.connect(this.submix.stems.biolumPad);
          osc.start(now);
          osc.stop(now + 2.85);
        }
      }

      // Stem 3: Sonar Pulse Ostinato (syncopated pulsing eighth-note hydrophone bass)
      if (this.submix.stems.sonarOstinato.gain.value > 0.03) {
        const note = ostinatoFreqs[step % ostinatoFreqs.length];
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(note * 2, now);
        osc.frequency.exponentialRampToValueAtTime(note, now + 0.14);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 460 + this.combatIntensity * 650;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(step % 2 === 0 ? 0.19 : 0.11, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.submix.stems.sonarOstinato);
        osc.start(now);
        osc.stop(now + 0.27);
      }

      // Stem 4: Leviathan Brass & Abyssal War-Percussion
      if (this.submix.stems.leviathanBrass.gain.value > 0.05) {
        if (step % 4 === 0) {
          // Deep metallic war-taiko hit
          const kick = ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(110, now);
          kick.frequency.exponentialRampToValueAtTime(34, now + 0.28);
          const kg = ctx.createGain();
          kg.gain.setValueAtTime(0.32, now);
          kg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
          kick.connect(kg);
          kg.connect(this.submix.stems.leviathanBrass);
          kick.start(now);
          kick.stop(now + 0.36);
        }
        if (step % 8 === 0) {
          // Low Leviathan foghorn brass swell
          const bFreq = brassFreqs[(step >> 2) % brassFreqs.length];
          const br = ctx.createOscillator();
          br.type = 'sawtooth';
          br.frequency.value = bFreq;
          const blp = ctx.createBiquadFilter();
          blp.type = 'lowpass';
          blp.frequency.setValueAtTime(220, now);
          blp.frequency.linearRampToValueAtTime(720, now + 0.75);
          blp.frequency.exponentialRampToValueAtTime(260, now + 1.9);
          const bg = ctx.createGain();
          bg.gain.setValueAtTime(0.001, now);
          bg.gain.linearRampToValueAtTime(0.16, now + 0.45);
          bg.gain.exponentialRampToValueAtTime(0.001, now + 2.0);
          br.connect(blp);
          blp.connect(bg);
          bg.connect(this.submix.stems.leviathanBrass);
          br.start(now);
          br.stop(now + 2.1);
        }
      }

      // Stem 5: Extraction Panic / Relic Resonance tension ostinato
      this.ecology.stepExtractionStem(step, now);

      // Stem 6: Deep-Shelf Pressure Ostinato (D-Phrygian Twilight/Dive-Bell/Hadal bridge)
      this.v3Hydro?.stepDeepShelfStem(step, now);
      }
    }, 50);
  }

  // -------------------------------------------------------------------------
  // Direct Integration Hook for src/sim/sim_step.mjs `state.recentEvents`
  // -------------------------------------------------------------------------

  processSimEvents(recentEvents = [], listenerPos = null, enemies = [], localPlayerId = null) {
    if (!this.unlocked || !Array.isArray(recentEvents) || recentEvents.length === 0) return;
    const enemyMap = new Map();
    for (let i = 0; i < enemies.length; i++) {
      enemyMap.set(enemies[i].id, enemies[i]);
    }

    for (let i = 0; i < recentEvents.length; i++) {
      const evt = recentEvents[i];
      if (!evt || evt.audio === false) continue;

      switch (evt.kind || evt.type) {
        case 'sonar_echoes': {
          this.v7Sfx?.play?.('sonar_ping', { gain: 0.56, dry: true });
          const enriched = (evt.echoes || []).map((ec) => {
            const en = enemyMap.get(ec.targetId);
            return en ? { ...ec, archetype: en.archetype } : ec;
          });
          this.playSonarPing(evt.origin, enriched);
          break;
        }
        case 'breach_rip':
          this.v7Sfx?.play?.('breach_rip', { gain: 0.85, worldPos: evt.pos });
          this.playUnderwaterImpact('breach_rip', evt.pos, 1.35);
          break;
        case 'impact': {
          const isHeavy = evt.type === 'torpedo' || evt.type === 'emp_torpedo' || evt.type === 'depth_mortar' || evt.type === 'enemy_mortar';
          let played = false;
          if (evt.staggeredNow) {
            played = Boolean(this.v7Sfx?.play?.('stagger_break', { gain: 0.88, worldPos: evt.pos }));
          } else if (evt.killed) {
            played = Boolean(this.v7Sfx?.play?.('enemy_shatter', { gain: 0.78, worldPos: evt.pos }));
          } else if (evt.directCore) {
            played = Boolean(
              (isHeavy && this.v8Layered?.playHitImpact?.('crit', evt.pos, 0.95))
              || this.v7Sfx?.play?.('hit_crit', { gain: 0.76, worldPos: evt.pos })
            );
          } else if (evt.organic) {
            played = Boolean(
              this.v8Layered?.playHitImpact?.('organic', evt.pos, 0.85)
              || this.v7Sfx?.play?.('hit_armor', { gain: 0.56, worldPos: evt.pos })
            );
          } else if (isHeavy) {
            played = Boolean(
              this.v8Layered?.playHitImpact?.('heavy', evt.pos, 0.90)
              || this.v7Sfx?.play?.('hit_armor', { gain: 0.68, worldPos: evt.pos })
            );
          } else {
            played = Boolean(this.v7Sfx?.play?.('hit_armor', { gain: 0.54, worldPos: evt.pos }));
          }
          // Only invoke procedural fallback when OGG banks did not play (never stack!)
          if (!played) {
            const arch = evt.staggeredNow ? 'stagger_break' : isHeavy ? 'torpedo' : 'metallic_hit';
            this.playUnderwaterImpact(arch, evt.pos, evt.directCore || evt.killed ? 1.15 : 0.85);
          }
          break;
        }
        case 'projectile_fire': {
          // Deduplicate weapon firing: never stack OGG bank + procedural synth!
          const pPos = evt.muzzlePos || evt.pos;
          const handledByV8 = Boolean(this.v8Layered?.isLoaded?.() && localPlayerId && evt.ownerId === localPlayerId);
          if (!handledByV8) {
            let playedV7 = false;
            if (evt.type === 'torpedo' || evt.type === 'emp_torpedo') playedV7 = Boolean(this.v7Sfx?.play?.('torpedo', { gain: 0.68, worldPos: pPos }));
            else if (evt.type === 'harpoon') playedV7 = Boolean(this.v7Sfx?.play?.('harpoon_fire', { gain: 0.72, worldPos: pPos }));
            else playedV7 = Boolean(this.v7Sfx?.play?.('autocannon', { gain: 0.56, worldPos: pPos }));
            if (!playedV7) this.playWeaponFire(evt.type, pPos);
          }
          if (evt.team === 'wild' && pPos) this._emitRadar('weapon', pPos, 0.75);
          break;
        }
        case 'harpoon_latch':
          this.v7Sfx?.play?.('harpoon_latch', { gain: 0.72, worldPos: evt.pos });
          this.playHarpoonLatch(evt.pos);
          break;
        case 'boost_dash':
          this.v7Sfx?.play?.('thruster', { gain: 0.64, worldPos: evt.pos });
          this.playBoostDash(evt.pos);
          break;
        case 'salvage_claimed':
        case 'salvage_pickup':
          this.v7Sfx?.play?.('salvage', { gain: 0.62, dry: true });
          this.playSalvageClaimed(evt.pos);
          break;
        case 'hydro_graze':
          this.v7Sfx?.play?.('hydro_graze', { gain: 0.68, dry: true });
          this.playHydroGraze();
          break;
        case 'mine_detonate':
        case 'reactor_core_detonated':
          this.v7Sfx?.play?.('mine_detonate', { gain: 0.90, worldPos: evt.pos });
          this.playMineDetonate(evt.pos, evt.intensity ?? 1.25);
          this._emitRadar('explosion', evt.pos, 1.0);
          break;
        case 'pillar_shattered':
        case 'pylon_shattered':
          this.v7Sfx?.play?.('enemy_shatter', { gain: 0.86, worldPos: evt.pos });
          this.playLeviathanNodeBreak(evt.pos);
          break;
        case 'shock_pulse':
          this.v7Sfx?.play?.('thruster', { gain: 0.80, worldPos: evt.pos });
          this.playHarpoonSlam(evt.pos, false, 1.0);
          break;
        case 'synergy_activated':
        case 'contract_complete':
        case 'codex_unlocked':
        case 'v8_mission_complete':
          this.v7Sfx?.play?.('repair', { gain: 0.72, dry: true });
          this.playDiscoverySwell('stage', evt.pos);
          break;
        case 'v8_poi_discovered':
        case 'v8_bell_unlocked':
          this.v7Sfx?.play?.('ui_confirm', { gain: 0.65, dry: true });
          this.playDiscoverySwell('landmark', evt.pos);
          break;
        case 'ocean_event_started':
        case 'ocean_event_ended':
          this.playDiscoverySwell('sos', evt.pos);
          break;
        case 'kraken_mine_volley':
          this.v7Sfx?.play?.('mine_beep', { gain: 0.80, worldPos: evt.pos });
          this._emitRadar('boss', evt.pos, 0.95);
          break;
        case 'decoy_deployed':
          this.v7Sfx?.play?.('sonar_echo', { gain: 0.65, worldPos: evt.pos });
          break;
        case 'damage_taken':
          this.v7Sfx?.play?.('player_damage', { gain: 0.78, dry: true });
          break;
        case 'dive_bell_bank_start':
        case 'dive_bell_bank_complete':
          this.playDiveBellLock(evt.kind === 'dive_bell_bank_complete' ? 'bank' : 'bank', evt.pos);
          if (evt.kind === 'dive_bell_bank_complete') this.playExtractionComplete(evt.pos);
          break;
        case 'cursed_relic_pickup':
          this.playRelicChime(evt.multiplier ?? evt.tier ?? 4.0, evt.pos);
          break;
        case 'extraction_winch':
        case 'extraction_started':
          this.playExtractionWinch(evt.pos);
          break;
        case 'extraction_complete':
          this.playExtractionComplete(evt.pos);
          break;
        case 'vault_ambush':
        case 'threat_escalated':
          this.playRadioDispatch('warning');
          break;
        case 'ally_rebooted':
          this.playAllyRebooted(evt.pos);
          break;
        case 'hull_scrape':
          this.playHullScrape(evt.pos, evt.intensity ?? 0.85);
          break;
        case 'hull_stress_creak':
          this.playHullStressCreak(evt.zone === 'crush');
          break;
        case 'leviathan_vortex':
          this.playLeviathanVortex(evt.pos || evt.origin);
          break;
        case 'leviathan_node_break':
          this.playLeviathanNodeBreak(evt.pos);
          break;
        case 'leviathan_phase_3':
          this.v7Sfx?.play?.('charybdis_roar', { gain: 0.92, worldPos: evt.pos || evt.origin });
          this.playLeviathanPhase3(evt.pos || evt.origin);
          break;
        case 'radio_dispatch':
          this.playRadioDispatch(evt.urgency || 'info');
          break;
        case 'parry_success':
          this.v7Sfx?.play?.('parry', { gain: 0.86, dry: true });
          this.playCounterParry(evt.pos, true);
          break;
        case 'parry_activate':
          this.playCounterParry(evt.pos, false);
          break;
        case 'overdrive_start':
          this.playOverdrive(evt.frameId || 'breaker', evt.pos);
          break;
        case 'mag_lock_toggle':
          this.playMagLock(evt.engaged ?? evt.active ?? true, evt.pos);
          break;
        case 'harpoon_slam':
          this.playHarpoonSlam(evt.pos, Boolean(evt.isMine || evt.mineHit), evt.intensity ?? 1.1);
          break;
        case 'relic_collected': {
          const rTier = evt.tier ?? evt.multiplier ?? (evt.relicType === 'hadal_artifact' ? 5.0 : evt.relicType === 'twilight_relic' ? 2.5 : 1.0);
          this.playRelicChime(rTier, evt.pos);
          break;
        }
        case 'augment_picked':
          this.playAugmentPick(evt.rarity || 'common');
          break;
        case 'quick_ping':
          this.playQuickPing(evt.pingType || evt.pingKind || (evt.kind ? evt.type : 'attack') || 'attack', evt.pos);
          break;
        case 'brine_damage':
          this.ecology.playBrineSizzleBurst(evt.pos);
          break;
        case 'sos_scanned':
          this.playDiscoverySwell('sos', evt.pos);
          this.playQuickPing('relic', evt.pos);
          break;
        case 'campaign_stage_advance':
          this.playDiscoverySwell('stage', evt.pos);
          break;
        case 'campaign_story_beat':
          this.playDiscoverySwell('story', evt.pos);
          break;
        case 'extraction_unlocked':
          this.playDiscoverySwell('extraction', evt.pos);
          break;
        case 'landmark_entered':
          this.playDiscoverySwell('landmark', evt.pos);
          break;
        case 'kraken_phase':
          if ((evt.phase || 1) >= 3) this.playLeviathanPhase3(evt.pos || evt.origin);
          else if ((evt.phase || 1) === 2) this.playLeviathanNodeBreak(evt.pos || evt.origin);
          break;
        case 'dive_bell_lock':
        case 'dive_bell_bank':
        case 'dive_bell_started':
        case 'dive_bell_banked':
        case 'dive_bell_descend':
        case 'dive_bell_vote': {
          const act =
            evt.action ||
            (evt.kind === 'dive_bell_descend' ? 'descend' : evt.kind === 'dive_bell_vote' ? 'vote' : 'bank');
          this.playDiveBellLock(evt.kind === 'dive_bell_vote' ? 'vote' : act, evt.pos);
          if (evt.kind === 'dive_bell_banked') this.playExtractionComplete(evt.pos);
          break;
        }
        case 'elite_telegraph':
        case 'boss_telegraph':
          this.v7Sfx?.play?.('kraken_charge', { gain: 0.58, worldPos: evt.pos });
          this.playEliteTelegraph(Boolean(evt.unblockable || evt.isUnblockable || evt.telegraphFlag === 'unblockable'), evt.pos);
          this._emitRadar('telegraph', evt.pos, 1.0);
          break;
        case 'cursed_relic_collected':
          this.playRelicChime(evt.multiplier ?? evt.tier ?? 4.0, evt.pos);
          break;
        default:
          break;
      }
    }
  }

  dispose() {
    if (this._visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
      this._visibilityHandler = null;
    }
    if (this._scoreTimer) {
      clearInterval(this._scoreTimer);
      this._scoreTimer = null;
    }
    for (const id of this._activeEchoTimeouts) clearTimeout(id);
    this._activeEchoTimeouts.clear();
    this.stopExternalVo();
    this.ecology.dispose();
    this.v5Player.dispose();
    this.v7Sfx?.dispose?.();
    this.v8Layered?.dispose?.();
    this.voiceBudget.clear();
    if (this.v3Hydro) {
      this.v3Hydro.dispose();
      this.v3Hydro = null;
    }
    if (this.ctx) {
      try { this.ctx.close(); } catch (_) {}
      this.ctx = null;
    }
    this.unlocked = false;
  }
}

function ctxGainEnv(ctx, now, peak, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(peak, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
  return g;
}
