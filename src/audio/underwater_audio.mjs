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

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function toVec3Obj(p) {
  if (!p) return null;
  if (Array.isArray(p)) return { x: p[0] || 0, y: p[1] || 0, z: p[2] || 0 };
  return { x: p.x || 0, y: p.y || 0, z: p.z || 0 };
}

/**
 * Compute depth- & hull-coupled wet exterior lowpass cutoff frequency (Hz):
 *   0-55m (Sunlit Coral)        -> 2600 Hz
 *   55-250m (Kelp -> Wrecks)    -> 2600 Hz -> 750 Hz
 *   250-500m+ (Canyon -> Abyss) -> 750 Hz -> 360 Hz
 *   Hull Stagger Shock          -> clamps down to 360 Hz
 */
export function computeUnderwaterCutoffHz(depthM = 0, staggered = false, crushStress = 0) {
  if (staggered) return 360;
  const d = Math.max(0, depthM);
  let hz;
  if (d <= 55) {
    hz = 2600;
  } else if (d <= 250) {
    const t = (d - 55) / (250 - 55);
    hz = 2600 * Math.pow(750 / 2600, t);
  } else if (d <= 500) {
    const t = (d - 250) / (500 - 250);
    hz = 750 * Math.pow(360 / 750, t);
  } else {
    hz = 360;
  }
  if (crushStress > 0) {
    hz = Math.max(360, hz * (1 - clamp(crushStress, 0, 1) * 0.35));
  }
  return Math.round(hz);
}

export class IronreefAudioStudio {
  constructor() {
    this.base = new AAAProceduralAudioStudio();
    this.ctx = null;
    this.unlocked = false;
    this.masterVolume = 0.85;
    this.depthM = 20;
    this.combatIntensity = 0.12;
    this.bossProximity = 0.0;
    this.staggered = false;
    this.crushStress = 0;
    this.speedMps = 0;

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
    this._whizbyCooldownMap = new Map();
    this._activeEchoTimeouts = new Set();
  }

  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }

    const ok = this.base.unlock();
    if (!ok || !this.base.ctx) return false;

    // Stop base generic music timer so Ironreef's 4-stem deep-ocean score owns the music bus
    if (this.base._musicTimer) {
      clearInterval(this.base._musicTimer);
      this.base._musicTimer = null;
    }

    const ctx = this.base.ctx;
    this.ctx = ctx;

    // Master volume trim feeding base dynamics compressor
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.masterVolume;
    masterGain.connect(this.base.buses.master);
    this._masterGain = masterGain;

    // Sidechain ducking wrappers for ambience & music (-6 dB = 0.5012 linear)
    const duckAmb = ctx.createGain();
    duckAmb.gain.value = 1.0;
    duckAmb.connect(masterGain);
    this._duckGainAmbience = duckAmb;

    const duckMusic = ctx.createGain();
    duckMusic.gain.value = 1.0;
    duckMusic.connect(masterGain);
    this._duckGainMusic = duckMusic;

    // Procedural Underwater Abyssal Convolution Reverb (2.35s low-passed cavernous decay)
    const reverb = ctx.createConvolver();
    const rate = ctx.sampleRate;
    const irLen = Math.floor(rate * 2.35);
    const ir = ctx.createBuffer(2, irLen, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / irLen;
        const white = Math.random() * 2.0 - 1.0;
        // One-pole lowpass softens high frequencies inside water reverb tail
        prev = prev * 0.84 + white * 0.16;
        data[i] = prev * Math.pow(1.0 - t, 2.35) * 0.65;
      }
    }
    reverb.buffer = ir;
    this._abyssReverb = reverb;

    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.42;
    reverb.connect(reverbReturn);
    reverbReturn.connect(masterGain);

    // -----------------------------------------------------------------------
    // 4 Dedicated Submix Buses
    // -----------------------------------------------------------------------
    // 1. Wet Exterior Bus (depth- & hull-coupled lowpass 2600 -> 750 -> 360 Hz + abyssal reverb)
    const wetExterior = ctx.createGain();
    wetExterior.gain.value = 0.92;
    const wetLowpass = ctx.createBiquadFilter();
    wetLowpass.type = 'lowpass';
    wetLowpass.frequency.value = 2600;
    wetLowpass.Q.value = 0.85;
    wetExterior.connect(wetLowpass);
    wetLowpass.connect(masterGain);
    wetLowpass.connect(reverb);
    this._wetLowpass = wetLowpass;

    // 2. Dry Cockpit Bus (unfiltered crisp 2-6 kHz telemetry, lock-on clicks, pressure alerts, UI)
    const dryCockpit = ctx.createGain();
    dryCockpit.gain.value = 0.72;
    dryCockpit.connect(masterGain);

    // 3. Priority Impact Bus (heavy explosions, Breach Rips, active sonar ping -> bypasses extreme mud, sends subtle reverb)
    const priorityImpact = ctx.createGain();
    priorityImpact.gain.value = 0.96;
    const priorityReverbSend = ctx.createGain();
    priorityReverbSend.gain.value = 0.24;
    priorityImpact.connect(masterGain);
    priorityImpact.connect(priorityReverbSend);
    priorityReverbSend.connect(reverb);

    // 4. Adaptive 4-Stem Deep-Ocean Score Bus + Underwater Ambience Bus (both sidechain-ducked)
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 0.48;
    ambienceBus.connect(wetLowpass);
    ambienceBus.connect(duckAmb);

    const scoreMaster = ctx.createGain();
    scoreMaster.gain.value = 0.46;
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
      priorityImpact,
      ambience: ambienceBus,
      score: scoreMaster,
      stems,
    };

    this._initContinuousLoops();
    this._startAdaptiveDeepOceanScore();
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

  setMasterVolume(vol01) {
    this.masterVolume = clamp(Number(vol01) || 0, 0, 1);
    if (this._masterGain && this.ctx) {
      this._masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  updateListener(pos, forward = [0, 0, -1], up = [0, 1, 0]) {
    const p = toVec3Obj(pos);
    const f = toVec3Obj(forward);
    const u = toVec3Obj(up);
    if (p) this.base.updateListener(p, f || { x: 0, y: 0, z: -1 }, u || { x: 0, y: 1, z: 0 });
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
  } = {}) {
    this.depthM = Math.max(0, depthM);
    this.speedMps = Math.max(0, speedMps);
    this.crushStress = clamp(crushStress, 0, 1);
    this.staggered = !!staggered;
    this.combatIntensity = clamp(combatIntensity, 0, 1);
    this.bossProximity = clamp(bossProximity, 0, 1);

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

    // 3. Crossfade 4-stem adaptive deep-ocean score by depth & combat intensity
    const depth01 = clamp(this.depthM / 460, 0, 1);
    const tension = clamp(Math.max(this.combatIntensity, this.bossProximity * 0.9), 0, 1);

    // Stem 1: Abyssal Sub-Drone rises deeper in the ocean
    this.submix.stems.subDrone.gain.setTargetAtTime(0.32 + depth01 * 0.52 + tension * 0.18, now, 0.25);
    // Stem 2: Bioluminescent Pad lush in sunlit/mid-water, eerie lower gain in high combat
    this.submix.stems.biolumPad.gain.setTargetAtTime(0.48 * (1.0 - tension * 0.35), now, 0.25);
    // Stem 3: Sonar Pulse Ostinato engages above 0.20 tension or deeper than 140m
    const ostGain = clamp((tension - 0.12) * 1.15 + depth01 * 0.22, 0, 0.72);
    this.submix.stems.sonarOstinato.gain.setTargetAtTime(ostGain, now, 0.22);
    // Stem 4: Leviathan Brass/Percussion surges in heavy combat or Leviathan boss encounters
    const brassGain = clamp((tension - 0.45) * 1.7 + this.bossProximity * 0.55, 0, 0.85);
    this.submix.stems.leviathanBrass.gain.setTargetAtTime(brassGain, now, 0.22);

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

  _makeSpatialPanner(worldPos, targetBus, maxDist = 240) {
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
    panner.connect(targetBus);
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

    // Schedule physically delayed directional HRTF echoes
    if (!Array.isArray(echoes)) return;
    const maxEchoes = Math.min(echoes.length, 14);
    for (let i = 0; i < maxEchoes; i++) {
      const echo = echoes[i];
      if (!echo || !echo.pos) continue;
      const delaySec =
        typeof echo.delaySec === 'number'
          ? clamp(echo.delaySec, 0.03, 3.0)
          : clamp((2.0 * (echo.distM || 50)) / SPEED_OF_SOUND_WATER, 0.03, 3.0);
      this._scheduleSonarEcho(echo, now + delaySec);
    }
  }

  _scheduleSonarEcho(echo, startTime) {
    if (!this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const echoOut = this._makeSpatialPanner(echo.pos, this.submix.wetExterior, 550);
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
   * 3-layer metallic underwater impact:
   *  Layer 1: Sub-water pressure thump
   *  Layer 2: Randomized-EQ metallic hull clang (Lyra anti-fatigue +/- 5 dB Peaking EQ)
   *  Layer 3: Cavitation bubble & debris hiss tail
   */
  playUnderwaterImpact(archetype = 'metallic_hit', worldPos = null, intensity = 1.0) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = clamp(intensity, 0.2, 1.5);
    const jitter = 0.90 + Math.random() * 0.20;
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

    // Randomized peaking EQ (+/- 5 dB) to prevent repetitive ear fatigue
    const randEq = ctx.createBiquadFilter();
    randEq.type = 'peaking';
    randEq.frequency.value = 480 + Math.random() * 1900;
    randEq.Q.value = 1.5;
    randEq.gain.value = (Math.random() - 0.5) * 10.0;
    randEq.connect(out);

    // Layer 1: Sub-water pressure thump
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    const subStart = archetype === 'breach_rip' ? 145 : isPriority ? 118 : 102;
    const subDur = isPriority ? 0.55 : 0.22;
    subOsc.frequency.setValueAtTime(subStart * jitter, now);
    subOsc.frequency.exponentialRampToValueAtTime(26, now + subDur);
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.001, now);
    subEnv.gain.linearRampToValueAtTime(0.68 * amp, now + 0.008);
    subEnv.gain.exponentialRampToValueAtTime(0.001, now + subDur + 0.04);
    subOsc.connect(subEnv);
    subEnv.connect(randEq);
    subOsc.start(now);
    subOsc.stop(now + subDur + 0.06);

    // Layer 2: Metallic hull modal clang (dual inharmonic ratios)
    const clangA = ctx.createOscillator();
    const clangB = ctx.createOscillator();
    clangA.type = 'triangle';
    clangB.type = 'square';
    const baseMetal = archetype === 'breach_rip' ? 520 : archetype === 'stagger_break' ? 680 : 390;
    clangA.frequency.setValueAtTime(baseMetal * jitter, now);
    clangA.frequency.exponentialRampToValueAtTime(baseMetal * 0.55 * jitter, now + 0.24);
    clangB.frequency.setValueAtTime(baseMetal * 1.414 * jitter, now);
    clangB.frequency.exponentialRampToValueAtTime(baseMetal * 0.82 * jitter, now + 0.20);
    const clangBp = ctx.createBiquadFilter();
    clangBp.type = 'bandpass';
    clangBp.frequency.value = baseMetal * 1.6;
    clangBp.Q.value = 3.6;
    const clangEnv = ctx.createGain();
    clangEnv.gain.setValueAtTime(0.32 * amp, now);
    clangEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    clangA.connect(clangBp);
    clangB.connect(clangBp);
    clangBp.connect(clangEnv);
    clangEnv.connect(randEq);
    clangA.start(now);
    clangB.start(now);
    clangA.stop(now + 0.30);
    clangB.stop(now + 0.30);

    // Layer 3: Cavitation bubble burst & underwater shock hiss
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.base._noiseBuf;
    nSrc.playbackRate.value = 0.85 + Math.random() * 0.3;
    const nLp = ctx.createBiquadFilter();
    nLp.type = 'lowpass';
    nLp.frequency.setValueAtTime(isPriority ? 2100 : 1250, now);
    nLp.frequency.exponentialRampToValueAtTime(190, now + (isPriority ? 0.65 : 0.25));
    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.45 * amp, now);
    nEnv.gain.exponentialRampToValueAtTime(0.001, now + (isPriority ? 0.68 : 0.28));
    nSrc.connect(nLp);
    nLp.connect(nEnv);
    nEnv.connect(randEq);
    nSrc.start(now);
    nSrc.stop(now + (isPriority ? 0.72 : 0.32));
  }

  /**
   * Lyra-style 3D HRTF Doppler Projectile / Torpedo Pass-By Whizby Cue.
   */
  playProjectileWhizby(worldPos = null, speedMps = 45.0, projectileId = null) {
    if (!this.unlocked || !this.ctx) return;
    if (projectileId) {
      const now = this.ctx.currentTime;
      const last = this._whizbyCooldownMap.get(projectileId) || 0;
      if (now - last < 0.45) return;
      this._whizbyCooldownMap.set(projectileId, now);
      if (this._whizbyCooldownMap.size > 64) this._whizbyCooldownMap.clear();
    }
    const p = toVec3Obj(worldPos);
    this.base.playProjectileWhizby(p, speedMps);
  }

  playWeaponFire(type = 'cavitation_bolt', worldPos = null) {
    if (!this.unlocked || !this.ctx || !this.submix) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const out = this._makeSpatialPanner(worldPos, this.submix.wetExterior, 180);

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

    this._scoreTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.submix) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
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
    }, 340);
  }

  // -------------------------------------------------------------------------
  // Direct Integration Hook for src/sim/sim_step.mjs `state.recentEvents`
  // -------------------------------------------------------------------------

  processSimEvents(recentEvents = [], listenerPos = null, enemies = []) {
    if (!this.unlocked || !Array.isArray(recentEvents) || recentEvents.length === 0) return;
    const enemyMap = new Map();
    for (let i = 0; i < enemies.length; i++) {
      enemyMap.set(enemies[i].id, enemies[i]);
    }

    for (let i = 0; i < recentEvents.length; i++) {
      const evt = recentEvents[i];
      if (!evt || !evt.audio) continue;

      switch (evt.kind) {
        case 'sonar_echoes': {
          const enriched = (evt.echoes || []).map((ec) => {
            const en = enemyMap.get(ec.targetId);
            return en ? { ...ec, archetype: en.archetype } : ec;
          });
          this.playSonarPing(evt.origin, enriched);
          break;
        }
        case 'breach_rip':
          this.playUnderwaterImpact('breach_rip', evt.pos, 1.35);
          break;
        case 'impact': {
          const arch = evt.staggeredNow
            ? 'stagger_break'
            : evt.type === 'torpedo'
              ? 'torpedo'
              : 'metallic_hit';
          this.playUnderwaterImpact(arch, evt.pos, evt.directCore || evt.killed ? 1.25 : 0.85);
          break;
        }
        case 'projectile_fire':
          this.playWeaponFire(evt.type, evt.pos);
          break;
        case 'harpoon_latch':
          this.playHarpoonLatch(evt.pos);
          break;
        case 'boost_dash':
          this.playBoostDash(evt.pos);
          break;
        case 'salvage_claimed':
          this.playSalvageClaimed(evt.pos);
          break;
        default:
          break;
      }
    }
  }

  dispose() {
    if (this._scoreTimer) {
      clearInterval(this._scoreTimer);
      this._scoreTimer = null;
    }
    for (const id of this._activeEchoTimeouts) clearTimeout(id);
    this._activeEchoTimeouts.clear();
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
