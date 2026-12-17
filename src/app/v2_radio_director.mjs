// Zero-Interruption Diegetic Radio Narrative Director for Ironreef v2.0
// Industrial salvage-noir Pelagic Ops Handler ("VALKYRIE-ACTUAL") & rival Hadal Cartel
// ("HADAL INTERCEPT") non-blocking caption queue driven strictly by sim events & telemetry.

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const VANE = Object.freeze({ speaker: 'HANDLER VANE', callsign: 'VALKYRIE-ACTUAL' });
const HADAL = Object.freeze({ speaker: 'CARTEL CHANNEL', callsign: 'HADAL INTERCEPT' });

export const LANDMARK_SCRIPTS = Object.freeze({
  kelp_cathedral: { ...VANE, tone: 'pelagic', priority: 72, dur: 4.4, text: 'Kelp Cathedral Arch ahead. Fronds scatter enemy sonar; check the vault cradle.' },
  dreadnought_reactor: { ...VANE, tone: 'pelagic', priority: 78, dur: 4.6, text: 'Breached Dreadnought Reactor Bay. Hot cores inside, and Cartel mines on the bulkhead.' },
  caldera_ring: { ...VANE, tone: 'alert', priority: 84, dur: 4.8, text: 'Hadopelagic Caldera Ring. Superheated vents on the rim, brine floor below. Stay sharp.' },
});

export const SOS_BEACON_SCRIPTS = Object.freeze([
  { ...VANE, tone: 'pelagic', priority: 82, dur: 4.8, text: 'SOS-01 logged: Carrier Valkyrie sheared its orbital tether. Survivors sealed the aft vaults.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 4.8, text: 'SOS-02 intercept: Pelagic left reactor isotopes down here. Cartel salvage claim stands.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 4.8, text: 'SOS-03 decoded: Kelp Cathedral acoustic shadow hid two rigs for six days before battery fail.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 5.0, text: 'SOS-04 black-box: Dreadnought AI rejected stand-down. Designation logged as KRAKEN-CORE.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 4.8, text: 'SOS-05 intercept: Brine basin eats titanium in seconds, but the 5x relics sit on the lip.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 4.8, text: 'SOS-06 nav log: Thermocline shear hits twenty meters per second. Mag-Lock or ride it.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 5.0, text: 'SOS-07 warning: Project Charybdis woke near the Caldera vents. Carapace resists standard fire.' },
  { ...HADAL, tone: 'hadal', priority: 85, dur: 5.0, text: 'SOS-08 final ping: Lift-Bag acoustic winches light up the trench. We are already closing.' },
]);

const KRAKEN_SCRIPTS = Object.freeze({
  1: { ...VANE, tone: 'alert', priority: 94, dur: 4.8, text: 'AEGIS KRAKEN-CORE awake. Break its three cooling pylons and parry the gold lances.' },
  2: { ...VANE, tone: 'alert', priority: 95, dur: 4.8, text: 'Phase two Containment Grid active. Clear crimson beams and harpoon its mines back.' },
  3: { ...HADAL, tone: 'hadal', priority: 96, dur: 4.8, text: 'Reactor Overload! Leech-Swarmers loose and the Core is cracked open. Burn it down.' },
});

const DIRECT_EVENT_SCRIPTS = Object.freeze({
  leviathan_vortex: { key: 'charybdis_vortex', ...VANE, tone: 'alert', priority: 92, durationSec: 4.2, cooldownSec: 24, text: 'Charybdis Maelstrom pulling! Engage Seabed Mag-Lock or anchor harpoon to basalt.' },
  leviathan_node_break: { key: 'charybdis_node', ...VANE, tone: 'pelagic', priority: 80, durationSec: 3.8, cooldownSec: 18, text: 'Bioluminescent node shattered. Charybdis armor plating is destabilizing.' },
  leviathan_phase_3: { key: 'charybdis_phase_3', ...VANE, tone: 'alert', priority: 95, durationSec: 4.6, once: true, text: 'Charybdis apex enrage! Full trench resonance detected. Finish the core.' },
  brine_damage: { key: 'warn_brine', ...VANE, tone: 'alert', priority: 76, durationSec: 4.0, cooldownSec: 25, localOnly: true, text: 'Corrosive brine contact. Lift above the halocline—5x relics sit safely on the rim.' },
  thermocline_enter: { key: 'warn_thermocline', ...VANE, tone: 'pelagic', priority: 66, durationSec: 4.0, cooldownSec: 28, localOnly: true, text: 'Thermocline shear ribbon ahead. Mag-Lock to hold ground or slingshot with the current.' },
  extraction_complete: { key: 'extraction_done', ...VANE, tone: 'pelagic', priority: 84, durationSec: 4.0, cooldownSec: 20, text: 'Lift-Bag breached surface. Salvage banked at 1.25x. Dive deeper or bring it home.' },
  augment_draft_ready: { key: 'augment_ready_intro', ...VANE, tone: 'pelagic', priority: 58, durationSec: 3.8, once: true, localOnly: true, text: 'Field Augment telemetry ready. Slot an upgrade without slowing down.' },
  vault_ambush: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 4.0, cooldownSec: 36, text: 'Deeper dives mean steeper tolls. Releasing elite interceptors into your sector.' },
  threat_escalated: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 4.0, cooldownSec: 36, text: 'Deeper dives mean steeper tolls. Releasing elite interceptors into your sector.' },
});

function normalizeLandmarkKey(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('kelp') || s.includes('cathedral')) return 'kelp_cathedral';
  if (s.includes('dreadnought') || s.includes('reactor')) return 'dreadnought_reactor';
  if (s.includes('caldera') || s.includes('ring')) return 'caldera_ring';
  return null;
}

function resolveSosIndex(evt) {
  const rawIdx = evt.beaconIndex ?? evt.index ?? evt.slot;
  if (Number.isFinite(rawIdx)) {
    const idx = rawIdx >= 1 && rawIdx <= 8 ? rawIdx - 1 : rawIdx;
    return clamp(Math.floor(idx), 0, SOS_BEACON_SCRIPTS.length - 1);
  }
  const m = String(evt.beaconId || evt.id || evt.codexId || '').match(/(\d+)/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 9 && n <= 16) return n - 9;
    if (n >= 1 && n <= 8) return n - 1;
  }
  return 0;
}

export class V2RadioDirector {
  constructor({ onSquelch = null, audioStudio = null, minGapSec = 1.8 } = {}) {
    this._defaultOnSquelch = onSquelch;
    this._defaultAudioStudio = audioStudio;
    this.minGapSec = Math.max(0.2, Number(minGapSec) || 1.8);
    this.reset();
  }

  reset() {
    this._timeSec = 0;
    this._active = null;
    this._queue = [];
    this._gapTimer = 0;
    this._seenOnce = new Set();
    this._cooldowns = new Map();
    this._parryStreak = 0;
    this._lastParrySec = -99;
    this._lastLandmark = null;
    this._wasInBrine = false;
    this._wasInThermocline = false;
    this._wasExtracting = false;
    this._lastTick = -1;
    this._historyCount = 0;
  }

  _emitSquelch(phase, tone, opts) {
    const cb = opts?.onSquelch || this._defaultOnSquelch;
    if (typeof cb === 'function') { cb(phase, tone); return; }
    const studio = opts?.audioStudio || this._defaultAudioStudio;
    if (studio && typeof studio.playRadioSquelch === 'function') studio.playRadioSquelch(phase, tone);
  }

  enqueue({ key, speaker, callsign, tone = 'pelagic', text, durationSec = 4.2, priority = 50, once = false, cooldownSec = 18 }) {
    if (!key || !text) return false;
    if (once && this._seenOnce.has(key)) return false;
    if (this._timeSec < (this._cooldowns.get(key) || 0)) return false;
    if (this._active?.key === key || this._queue.some((q) => q.key === key)) return false;

    const item = {
      key,
      speaker: speaker || VANE.speaker,
      callsign: callsign || VANE.callsign,
      tone: tone === 'hadal' || tone === 'alert' ? tone : 'pelagic',
      text,
      durationSec: clamp(Number(durationSec) || 4.2, 2.2, 6.5),
      priority: Number(priority) || 50,
      once: Boolean(once),
      cooldownSec: Math.max(0, Number(cooldownSec) || 0),
      queuedAt: this._timeSec,
      elapsed: 0,
    };

    if (this._queue.length >= 3) {
      let lowIdx = 0;
      for (let i = 1; i < this._queue.length; i++) if (this._queue[i].priority < this._queue[lowIdx].priority) lowIdx = i;
      if (item.priority <= this._queue[lowIdx].priority) return false;
      this._queue.splice(lowIdx, 1);
    }
    this._queue.push(item);
    this._queue.sort((a, b) => b.priority - a.priority || a.queuedAt - b.queuedAt);
    return true;
  }

  _ingestEvent(evt, localPlayerId) {
    if (!evt) return;
    const kind = evt.kind || evt.type || '';
    const isLocal = !localPlayerId || !evt.playerId || evt.playerId === localPlayerId;

    const direct = DIRECT_EVENT_SCRIPTS[kind];
    if (direct) {
      if (!direct.localOnly || isLocal) this.enqueue(direct);
      return;
    }

    if (kind === 'landmark_entered' && isLocal) {
      const lmKey = normalizeLandmarkKey(evt.landmarkId || evt.id || evt.name);
      const sc = lmKey ? LANDMARK_SCRIPTS[lmKey] : null;
      if (sc) this.enqueue({ key: `landmark_${lmKey}`, ...sc, durationSec: sc.dur, once: true });
    } else if (kind === 'sos_scanned') {
      const idx = resolveSosIndex(evt);
      const sc = SOS_BEACON_SCRIPTS[idx];
      if (sc) this.enqueue({ key: `sos_beacon_${idx + 1}`, ...sc, durationSec: sc.dur, once: true });
    } else if (kind === 'relic_collected' && isLocal) {
      const tier = Number(evt.tier ?? evt.multiplier ?? (evt.relicType === 'hadal_artifact' ? 5.0 : evt.relicType === 'twilight_relic' ? 2.5 : 1.0));
      if (tier >= 5.0) {
        this.enqueue({
          key: 'relic_hadal_5x', ...HADAL, tone: 'hadal', priority: 88, durationSec: 4.5, cooldownSec: 28,
          text: '5x Hadal Artifact beacon locked. Drop the canister or leave your hull on the shelf.',
        });
      } else if (tier >= 2.5) {
        this.enqueue({
          key: 'relic_twilight_25x', ...VANE, tone: 'pelagic', priority: 74, durationSec: 4.2, cooldownSec: 26,
          text: '2.5x Twilight Relic secured. Payout is rising, and so is Cartel hydrophone traffic.',
        });
      }
    } else if (kind === 'kraken_phase') {
      const phase = clamp(Math.floor(Number(evt.phase) || 1), 1, 3);
      const sc = KRAKEN_SCRIPTS[phase];
      if (sc) this.enqueue({ key: `kraken_phase_${phase}`, ...sc, durationSec: sc.dur, once: true });
    } else if (kind === 'extraction_started' || kind === 'extraction_winch') {
      this.enqueue({
        key: 'extraction_panic_vane', ...VANE, tone: 'alert', priority: 91, durationSec: 4.2, cooldownSec: 32,
        text: 'Lift-Bag winch lit up the whole basin. Hold the tether thirty-five seconds.',
      });
      this.enqueue({
        key: 'extraction_panic_hadal', ...HADAL, tone: 'hadal', priority: 86, durationSec: 4.0, cooldownSec: 35,
        text: 'Acoustic winch detected. All hunter packs converge on that Pelagic payload.',
      });
    } else if (kind === 'overdrive_start' && isLocal) {
      const f = String(evt.frameId || 'breaker').toLowerCase();
      const text = f === 'goliath'
        ? 'Aegis Reactor Shield online. Hold the line through the crossfire.'
        : f === 'specter'
          ? 'Phase-Shift Overclock engaged. Slip their locks and strike the flank.'
          : 'Hyper-Cavitation Overdrive hot. Tear straight through their armor.';
      this.enqueue({ key: 'overdrive_surge', ...VANE, tone: 'pelagic', priority: 70, durationSec: 3.8, cooldownSec: 30, text });
    } else if (kind === 'parry_success' && isLocal) {
      this._parryStreak = this._timeSec - this._lastParrySec <= 14.0 ? this._parryStreak + 1 : 1;
      this._lastParrySec = this._timeSec;
      if (this._parryStreak >= 3) {
        this.enqueue({
          key: 'parry_streak_high', ...HADAL, tone: 'hadal', priority: 78, durationSec: 3.8, cooldownSec: 24,
          text: 'Target deflected three heavy lances in a row! Switch to crimson unblockables!',
        });
      } else if (this._parryStreak === 2) {
        this.enqueue({
          key: 'parry_streak_2', ...VANE, tone: 'pelagic', priority: 68, durationSec: 3.6, cooldownSec: 22,
          text: 'Clean Counter-Pulse streak. Keep riding that capacitor surge.',
        });
      } else {
        this.enqueue({
          key: 'parry_first', ...VANE, tone: 'pelagic', priority: 60, durationSec: 3.6, once: true,
          text: 'Textbook Hydro-Parry. Reflected energy spiked their stagger gauge.',
        });
      }
    }
  }

  _inspectTelemetry(simState, localPlayerId) {
    if (!simState) return;
    const players = Array.isArray(simState.players) ? simState.players : [];
    const lp = players.find((p) => p.id === localPlayerId) || players[0] || simState.player || null;
    if (!lp) return;

    const lmKey = normalizeLandmarkKey(lp.landmarkId || simState.activeLandmark);
    if (lmKey && lmKey !== this._lastLandmark) {
      this._lastLandmark = lmKey;
      const sc = LANDMARK_SCRIPTS[lmKey];
      if (sc) this.enqueue({ key: `landmark_${lmKey}`, ...sc, durationSec: sc.dur, once: true });
    } else if (!lmKey) {
      this._lastLandmark = null;
    }

    const inBrine = Boolean(lp.inBrinePool || (lp.brineStress || 0) > 0.1);
    if (inBrine && !this._wasInBrine) this._ingestEvent({ kind: 'brine_damage', playerId: lp.id }, lp.id);
    this._wasInBrine = inBrine;

    const inThermo = Boolean(lp.inThermocline);
    if (inThermo && !this._wasInThermocline) this._ingestEvent({ kind: 'thermocline_enter', playerId: lp.id }, lp.id);
    this._wasInThermocline = inThermo;

    const extracting = Boolean(Array.isArray(simState.extractions) && simState.extractions.some((e) => e.status === 'active'));
    if (extracting && !this._wasExtracting) this._ingestEvent({ kind: 'extraction_started' }, lp.id);
    this._wasExtracting = extracting;

    const enemies = Array.isArray(simState.enemies) ? simState.enemies : [];
    if (!lp.pos) return;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || !e.pos) continue;
      if (e.archetype !== 'boss_kraken_core' && e.archetype !== 'charybdis_leviathan') continue;
      if (Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]) > 210) continue;
      if (e.archetype === 'boss_kraken_core') {
        this._ingestEvent({ kind: 'kraken_phase', phase: e.phase || 1 }, lp.id);
      } else {
        this.enqueue({
          key: 'charybdis_contact', ...VANE, tone: 'alert', priority: 90, durationSec: 4.6, once: true,
          text: 'Charybdis Leviathan on hydrophones. Crack its glowing carapace nodes first.',
        });
      }
    }
  }

  /** Step non-blocking radio caption queue; returns active caption payload or null. */
  update(simState = null, events = null, dt = 0.016, opts = {}) {
    const stepDt = clamp(Number(dt) || 0, 0, 0.25);
    this._timeSec += stepDt;

    const radioEnabled = opts.radioEnabled !== undefined ? Boolean(opts.radioEnabled) : opts.radioComms !== false;
    const subtitlesEnabled = opts.subtitlesEnabled !== undefined ? Boolean(opts.subtitlesEnabled) : opts.subtitles !== false;
    const localPlayerId = opts.localPlayerId || simState?.localPlayerId || null;

    if (!radioEnabled) {
      this._active = null;
      this._queue.length = 0;
      this._gapTimer = 0;
      return null;
    }

    if (Array.isArray(events)) {
      for (let i = 0; i < events.length; i++) this._ingestEvent(events[i], localPlayerId);
    } else if (simState && simState.tick !== this._lastTick) {
      const evList = simState.events || simState.recentEvents || [];
      for (let i = 0; i < evList.length; i++) this._ingestEvent(evList[i], localPlayerId);
      this._lastTick = simState.tick ?? this._lastTick;
    }
    this._inspectTelemetry(simState, localPlayerId);

    for (let i = this._queue.length - 1; i >= 0; i--) {
      if (this._timeSec - this._queue[i].queuedAt > 7.5) this._queue.splice(i, 1);
    }

    if (this._active) {
      this._active.elapsed += stepDt;
      if (this._active.elapsed >= this._active.durationSec) {
        const finishedTone = this._active.tone;
        this._active = null;
        this._gapTimer = this.minGapSec;
        this._emitSquelch('close', finishedTone, opts);
      }
    } else if (this._gapTimer > 0) {
      this._gapTimer = Math.max(0, this._gapTimer - stepDt);
    }

    if (!this._active && this._gapTimer <= 0 && this._queue.length > 0) {
      const next = this._queue.shift();
      if (next.once) this._seenOnce.add(next.key);
      if (next.cooldownSec > 0) this._cooldowns.set(next.key, this._timeSec + next.cooldownSec);
      this._active = next;
      this._historyCount += 1;
      this._emitSquelch('open', next.tone, opts);
    }

    if (!this._active || !subtitlesEnabled) return null;
    return {
      speaker: this._active.speaker,
      callsign: this._active.callsign,
      tone: this._active.tone,
      text: this._active.text,
      progress01: clamp(this._active.elapsed / Math.max(0.01, this._active.durationSec), 0, 1),
    };
  }
}

export function createV2RadioDirector(opts = {}) {
  return new V2RadioDirector(opts);
}
