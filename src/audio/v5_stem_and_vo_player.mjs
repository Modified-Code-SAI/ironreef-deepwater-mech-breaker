// Ironreef v5.0: Manifest-Gated Lyria-4 4-Stem Music & Gemini 3.8 TTS Radio VO Player.
// Strictly performs ZERO network fetches unless URLs are explicitly present in audioManifest
// so development/public builds stay 100% free of 404 console errors until Milestone 5 populates stems.

const STEM_KEYS = Object.freeze(['explore', 'tension', 'combat', 'boss', 'odyssey']);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class V5StemAndVOPlayer {
  constructor() {
    this.ctx = null;
    this.scoreBus = null;
    this.voBus = null;
    this.voFilter = null;
    this.musicDuckNode = null;
    this.manifest = null;
    this.stemUrls = new Map();
    this.voUrls = new Map();
    this.stemBuffers = new Map();
    this.voBuffers = new Map();
    this.stemSources = new Map();
    this.stemGains = new Map();
    this.usingStems = false;
    this.activeVoSource = null;
    this.fetchCount = 0;
    this._loading = false;
  }

  attach(ctx, { scoreBus = null, dryBus = null, musicDuckNode = null } = {}) {
    if (!ctx) return;
    this.ctx = ctx;
    this.scoreBus = scoreBus;
    this.musicDuckNode = musicDuckNode;

    // 380-3400 Hz radio bandpass for acted VO comms
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const voGain = ctx.createGain();
    voGain.gain.value = 0.92;
    hp.connect(lp);
    lp.connect(voGain);
    voGain.connect(dryBus || ctx.destination);
    this.voFilter = hp;
    this.voBus = voGain;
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
        if (typeof stemsObj[k] === 'string' && stemsObj[k].length > 0) {
          this.stemUrls.set(k, stemsObj[k]);
        }
      }
    }
    const voObj = audioManifest.vo && typeof audioManifest.vo === 'object' ? audioManifest.vo : null;
    if (voObj) {
      for (const [id, url] of Object.entries(voObj)) {
        if (typeof url === 'string' && url.length > 0) {
          this.voUrls.set(id, url);
        }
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
        if (this.stemBuffers.has(key)) {
          loaded += 1;
          continue;
        }
        try {
          this.fetchCount += 1;
          const res = await fetchFn(url);
          if (!res?.ok) continue;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.stemBuffers.set(key, decoded);
          loaded += 1;
        } catch (_) {
          // Graceful fallback to procedural score if decode or fetch fails
        }
      }
      if (loaded > 0) {
        this._startStemsSynced();
      }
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
      g.gain.value = key === 'explore' ? 0.85 : 0.0;
      src.connect(g);
      g.connect(this.scoreBus);
      src.start(startAt);
      this.stemSources.set(key, src);
      this.stemGains.set(key, g);
    }
    this.usingStems = true;
  }

  setMixState({ combatIntensity = 0.1, bossProximity = 0.0, depthM = 20, extractionActive = false } = {}) {
    if (!this.usingStems || !this.ctx || this.stemGains.size === 0) return;
    const boss = clamp01(bossProximity);
    const combat = clamp01(combatIntensity);
    const tension = clamp01(Math.max(extractionActive ? 0.85 : 0, (depthM - 90) / 260, combat * 0.55));
    const targets = {
      boss: boss > 0.25 ? boss : 0,
      combat: combat * (1 - boss * 0.55),
      tension: tension * (1 - Math.max(combat, boss) * 0.5),
      explore: clamp01(1 - Math.max(combat * 0.75, boss * 0.9, tension * 0.4)) * 0.55,
      odyssey: clamp01(1 - Math.max(combat * 0.85, boss * 0.95, tension * 0.65)) * 0.62,
    };
    const now = this.ctx.currentTime;
    for (const [key, g] of this.stemGains.entries()) {
      g.gain.setTargetAtTime(targets[key] ?? 0, now, 0.35);
    }
  }

  async playVoiceOver(clipId, { fetchFn = typeof fetch === 'function' ? fetch : null } = {}) {
    if (!this.ctx || !this.voFilter || !clipId) return false;
    const url = this.voUrls.get(clipId);
    if (!url) return false; // Manifest-gated: zero speculative fetches

    let buf = this.voBuffers.get(clipId) || null;
    if (!buf) {
      if (!fetchFn) return false;
      try {
        this.fetchCount += 1;
        const res = await fetchFn(url);
        if (!res?.ok) return false;
        const arr = await res.arrayBuffer();
        buf = await this.ctx.decodeAudioData(arr);
        this.voBuffers.set(clipId, buf);
      } catch (_) {
        return false;
      }
    }

    if (this.activeVoSource) {
      try { this.activeVoSource.stop(); } catch (_) {}
      this.activeVoSource = null;
    }

    const now = this.ctx.currentTime;
    const dur = Math.max(0.25, buf.duration || 2.0);
    // -4 dB music duck (~0.631x) during acted VO line
    if (this.musicDuckNode?.gain) {
      const g = this.musicDuckNode.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.1, g.value), now);
      g.linearRampToValueAtTime(0.631, now + 0.04);
      g.setValueAtTime(0.631, now + dur);
      g.exponentialRampToValueAtTime(1.0, now + dur + 0.32);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.voFilter);
    src.onended = () => {
      if (this.activeVoSource === src) this.activeVoSource = null;
    };
    src.start(now);
    this.activeVoSource = src;
    return true;
  }

  stopStems() {
    for (const src of this.stemSources.values()) {
      try { src.stop(); } catch (_) {}
    }
    this.stemSources.clear();
    this.stemGains.clear();
    this.usingStems = false;
  }

  dispose() {
    this.stopStems();
    if (this.activeVoSource) {
      try { this.activeVoSource.stop(); } catch (_) {}
      this.activeVoSource = null;
    }
    this.stemBuffers.clear();
    this.voBuffers.clear();
  }
}
