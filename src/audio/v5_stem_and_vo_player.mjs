// Ironreef v10.0: Manifest-Gated Lyria-4 5-Stem Music & Unified VO Player.
// Enforces mutual exclusion (explore vs odyssey), MusicDirectorFSM hysteresis,
// 35ms crossfade VO interrupt, +6.5 dB legacy /vo/ trim, +1.5 dB @ 2.2 kHz presence EQ,
// -7 dB music / -4 dB world SFX ducking, node cleanup, and exact-duration audio:caption events.

import { MusicDirectorFSM, computeLegacyVoTrimGain, emitAudioCaptionEvent } from './v10_audio_director.mjs';

const STEM_KEYS = Object.freeze(['explore', 'tension', 'combat', 'boss', 'odyssey']);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class V5StemAndVOPlayer {
  constructor() {
    this.ctx = null;
    this.scoreBus = null;
    this.voBus = null;
    this.voFilter = null;
    this.voPresenceEq = null;
    this.musicDuckNode = null;
    this.worldDuckNode = null;
    this.manifest = null;
    this.stemUrls = new Map();
    this.voUrls = new Map();
    this.stemBuffers = new Map();
    this.voBuffers = new Map();
    this.stemSources = new Map();
    this.stemGains = new Map();
    this.usingStems = false;
    this.activeVoSource = null;
    this.activeVoGain = null;
    this.activeVoKey = null;
    this.fetchCount = 0;
    this._loading = false;
    this._voRequestSeq = 0;
    this.musicFsm = new MusicDirectorFSM();
    this._lastMixSec = 0;
  }

  attach(ctx, { scoreBus = null, dryBus = null, voBus = null, musicDuckNode = null, worldDuckNode = null } = {}) {
    if (!ctx) return;
    this.ctx = ctx;
    this.scoreBus = scoreBus;
    this.musicDuckNode = musicDuckNode;
    this.worldDuckNode = worldDuckNode;

    // 380-3400 Hz radio bandpass + +1.5 dB @ 2.2 kHz vocal intelligibility presence EQ
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const eq = ctx.createBiquadFilter();
    eq.type = 'peaking';
    eq.frequency.value = 2200;
    eq.Q.value = 1.4;
    eq.gain.value = 1.5;
    const voOut = ctx.createGain();
    voOut.gain.value = 0.96;
    hp.connect(lp);
    lp.connect(eq);
    eq.connect(voOut);
    voOut.connect(voBus || dryBus || ctx.destination);
    this.voFilter = hp;
    this.voPresenceEq = eq;
    this.voBus = voOut;
  }

  configureManifest(audioManifest = null) {
    this.manifest = audioManifest || null;
    this.stemUrls.clear();
    this.voUrls.clear();
    if (!audioManifest || typeof audioManifest !== 'object') {
      return { stemsDeclared: 0, voDeclared: 0 };
    }
    const stemsObj = audioManifest.stems && typeof audioManifest.stems === 'object' ? audioManifest.stems : null;
    if (stemsObj) {
      for (const k of STEM_KEYS) {
        if (typeof stemsObj[k] === 'string' && stemsObj[k].length > 0) this.stemUrls.set(k, stemsObj[k]);
      }
    }
    const voObj = audioManifest.vo && typeof audioManifest.vo === 'object' ? audioManifest.vo : null;
    if (voObj) {
      for (const [id, url] of Object.entries(voObj)) {
        if (typeof url === 'string' && url.length > 0) this.voUrls.set(id, url);
      }
    }
    return { stemsDeclared: this.stemUrls.size, voDeclared: this.voUrls.size };
  }

  async loadDeclaredStems(fetchFn = typeof fetch === 'function' ? fetch : null) {
    if (!this.ctx || !fetchFn || this.stemUrls.size === 0 || this._loading) {
      return { loaded: 0, usingStems: this.usingStems };
    }
    this._loading = true;
    let loaded = 0;
    try {
      for (const [key, url] of this.stemUrls.entries()) {
        if (this.stemBuffers.has(key)) { loaded += 1; continue; }
        try {
          this.fetchCount += 1;
          const res = await fetchFn(url);
          if (!res?.ok) continue;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.stemBuffers.set(key, decoded);
          loaded += 1;
        } catch (_) {}
      }
      if (loaded > 0) this._startStemsSynced();
    } finally {
      this._loading = false;
    }
    return { loaded, usingStems: this.usingStems };
  }

  _startStemsSynced() {
    if (!this.ctx || !this.scoreBus || this.stemBuffers.size === 0) return;
    this.stopStems();
    const startAt = this.ctx.currentTime + 0.05;
    for (const [key, buf] of this.stemBuffers.entries()) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = key === 'explore' ? 0.62 : 0.0;
      src.connect(g);
      g.connect(this.scoreBus);
      src.start(startAt);
      this.stemSources.set(key, src);
      this.stemGains.set(key, g);
    }
    this.usingStems = true;
  }

  setMixState({ combatIntensity = 0.1, bossProximity = 0.0, depthM = 20, extractionActive = false, useOdyssey = false } = {}) {
    if (!this.usingStems || !this.ctx || this.stemGains.size === 0) return;
    const now = this.ctx.currentTime;
    const dt = this._lastMixSec > 0 ? Math.min(0.25, Math.max(0.016, now - this._lastMixSec)) : 0.016;
    this._lastMixSec = now;
    this.musicFsm.preferOdysseyExplore = Boolean(useOdyssey);
    this.musicFsm.step(dt, { combatIntensity, bossProximity, extractionActive, depthM });
    const targets = this.musicFsm.getStemTargets({
      bossProximity: clamp01(bossProximity),
      combatIntensity: clamp01(combatIntensity),
      depthM,
      useOdyssey: this.stemGains.has('odyssey') && useOdyssey,
    });
    for (const [key, g] of this.stemGains.entries()) {
      const v = targets[key] ?? 0;
      // Equal-power-feeling smooth crossfade via setTargetAtTime
      g.gain.setTargetAtTime(Math.sqrt(clamp01(v)) * 0.72, now, 0.38);
    }
  }

  async playVoiceOver(clipId, { fetchFn = typeof fetch === 'function' ? fetch : null, speaker = null, text = null, tone = 'pelagic' } = {}) {
    if (!this.ctx || !this.voFilter || !clipId) return false;
    const url = this.voUrls.get(clipId);
    if (!url) return false;
    const reqSeq = ++this._voRequestSeq;

    let buf = this.voBuffers.get(clipId) || null;
    if (!buf) {
      if (!fetchFn) return false;
      try {
        this.fetchCount += 1;
        const res = await fetchFn(url);
        if (!res?.ok) return false;
        const arr = await res.arrayBuffer();
        if (reqSeq !== this._voRequestSeq || !this.ctx) return false;
        buf = await this.ctx.decodeAudioData(arr);
        this.voBuffers.set(clipId, buf);
      } catch (_) {
        return false;
      }
    }
    if (reqSeq !== this._voRequestSeq || !this.ctx || !this.voFilter) return false;

    const now = this.ctx.currentTime;
    // 35ms crossfade interrupt (zero hard pop/click!)
    if (this.activeVoSource && this.activeVoGain) {
      const oldSrc = this.activeVoSource;
      const oldG = this.activeVoGain;
      try {
        oldG.gain.cancelScheduledValues(now);
        oldG.gain.setValueAtTime(Math.max(0.001, oldG.gain.value), now);
        oldG.gain.linearRampToValueAtTime(0.0001, now + 0.035);
        oldSrc.stop(now + 0.04);
      } catch (_) {}
      this.activeVoSource = null;
      this.activeVoGain = null;
    }

    const dur = Math.max(0.35, buf.duration || 2.0);
    // -7 dB music duck (~0.447x) & -4 dB world SFX duck (~0.631x) during acted VO
    if (this.musicDuckNode?.gain) {
      const g = this.musicDuckNode.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.08, g.value), now);
      g.linearRampToValueAtTime(0.447, now + 0.045);
      g.setValueAtTime(0.447, now + dur);
      g.exponentialRampToValueAtTime(1.0, now + dur + 0.35);
    }
    if (this.worldDuckNode?.gain) {
      const wg = this.worldDuckNode.gain;
      wg.cancelScheduledValues(now);
      wg.setValueAtTime(Math.max(0.1, wg.value), now);
      wg.linearRampToValueAtTime(0.631, now + 0.04);
      wg.setValueAtTime(0.631, now + dur);
      wg.exponentialRampToValueAtTime(1.0, now + dur + 0.28);
    }

    const trim = computeLegacyVoTrimGain(url);
    const clipGain = this.ctx.createGain();
    clipGain.gain.setValueAtTime(0.001, now);
    clipGain.gain.linearRampToValueAtTime(Math.min(2.2, trim), now + 0.02);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(clipGain);
    clipGain.connect(this.voFilter);
    src.onended = () => {
      try { src.disconnect(); clipGain.disconnect(); } catch (_) {}
      if (this.activeVoSource === src) {
        this.activeVoSource = null;
        this.activeVoGain = null;
        this.activeVoKey = null;
      }
    };
    src.start(now);
    this.activeVoSource = src;
    this.activeVoGain = clipGain;
    this.activeVoKey = clipId;

    // Broadcast real AudioBuffer duration so subtitles never cut off early (e.g., 10.70s v8_m1_intro!)
    emitAudioCaptionEvent({ clipId, speaker, text, tone, durationSec: dur });
    return true;
  }

  stopActiveVo() {
    this._voRequestSeq += 1;
    if (!this.activeVoSource) return;
    const now = this.ctx?.currentTime || 0;
    try {
      this.activeVoGain?.gain?.linearRampToValueAtTime?.(0.0001, now + 0.03);
      this.activeVoSource.stop(now + 0.035);
    } catch (_) {}
    this.activeVoSource = null;
    this.activeVoGain = null;
    this.activeVoKey = null;
  }

  stopStems() {
    for (const src of this.stemSources.values()) {
      try { src.stop(); src.disconnect(); } catch (_) {}
    }
    for (const g of this.stemGains.values()) {
      try { g.disconnect(); } catch (_) {}
    }
    this.stemSources.clear();
    this.stemGains.clear();
    this.usingStems = false;
  }

  dispose() {
    this.stopActiveVo();
    this.stopStems();
    this.stemBuffers.clear();
    this.voBuffers.clear();
  }
}
