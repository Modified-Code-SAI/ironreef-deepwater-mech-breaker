// Zero-Interruption Diegetic Radio Narrative Director for Ironreef v4.0
// Industrial salvage-noir Pelagic Ops Handler ("VALKYRIE-ACTUAL") & rival Hadal Cartel
// ("HADAL INTERCEPT") non-blocking caption queue driven strictly by sim events & telemetry,
// including connected 4-chapter deep-sea mystery expedition comms.

import { evaluateReactiveBark, resetBarkCooldowns } from '../sim/v10_economy_and_endgame.mjs';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const VANE = Object.freeze({ speaker: 'HANDLER VANE', callsign: 'VALKYRIE-ACTUAL' });
const HADAL = Object.freeze({ speaker: 'CARTEL CHANNEL', callsign: 'HADAL INTERCEPT' });

export const LANDMARK_SCRIPTS = Object.freeze({
  kelp_cathedral: { ...VANE, tone: 'pelagic', priority: 72, dur: 3.6, text: 'Kelp Cathedral Arch ahead.' },
  dreadnought_reactor: { ...VANE, tone: 'pelagic', priority: 78, dur: 3.6, text: 'Dreadnought Reactor Bay breached.' },
  caldera_ring: { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'Abyssal Citadel. Deep drop ahead.' },
});

export const SOS_BEACON_SCRIPTS = Object.freeze([
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-01: Valkyrie tether sheared.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 3.8, text: 'SOS-02: Cartel salvage claim.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-03: Kelp acoustic shadow.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'SOS-04: KRAKEN-CORE rogue AI.' },
  { ...HADAL, tone: 'hadal', priority: 82, dur: 3.8, text: 'SOS-05: 6x relics on rim.' },
  { ...VANE, tone: 'pelagic', priority: 82, dur: 3.8, text: 'SOS-06: Thermocline shear ahead.' },
  { ...VANE, tone: 'alert', priority: 84, dur: 3.8, text: 'SOS-07: Project Charybdis awake.' },
  { ...HADAL, tone: 'hadal', priority: 85, dur: 3.8, text: 'SOS-08: Winch tracked. Closing.' },
]);

const KRAKEN_SCRIPTS = Object.freeze({
  1: { ...VANE, tone: 'alert', priority: 94, dur: 3.8, text: 'KRAKEN-CORE awake. Break pylons.' },
  2: { ...VANE, tone: 'alert', priority: 95, dur: 3.8, text: 'Containment Grid. Dodge crimson.' },
  3: { ...HADAL, tone: 'hadal', priority: 96, dur: 3.8, text: 'Core exposed. Burn it.' },
});

export const CAMPAIGN_STAGE_SCRIPTS = Object.freeze({
  op_1_sunlit_shelf: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Ping [Q]. Scan Beacon.' },
    { ...VANE, tone: 'pelagic', priority: 86, dur: 3.8, text: 'Decrypt two vaults/SOS logs.' },
    { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Cartel Interceptor at Kelp.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Alpha extraction ready.' },
  ]),
  op_2_dreadnought_purge: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Graveyard Purge. Scan SOS.' },
    { ...HADAL, tone: 'hadal', priority: 86, dur: 3.8, text: 'Reactor mined. Clear clusters.' },
    { ...VANE, tone: 'alert', priority: 92, dur: 3.8, text: 'Kraken-Core surging. Break pylons.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Bravo extraction ready.' },
  ]),
  op_3_charybdis_abyss: Object.freeze([
    { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Charybdis active. Descend -250m.' },
    { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Vault breached. Ambush inbound.' },
    { ...VANE, tone: 'alert', priority: 93, dur: 4.0, text: 'Charybdis awake. Break nodes.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Apex extraction unlocked.' },
  ]),
  op_4_apex_boss_raid: Object.freeze([
    { ...VANE, tone: 'alert', priority: 88, dur: 3.6, text: 'Hadal Showdown. Break Kraken.' },
    { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Kraken down. Charybdis rising.' },
    { ...VANE, tone: 'pelagic', priority: 90, dur: 3.8, text: 'Secure Hadal Relic now.' },
    { ...VANE, tone: 'pelagic', priority: 92, dur: 4.0, text: 'Apex Dive-Bell extraction ready.' },
  ]),
});

const CHAPTER_OP_ALIASES = Object.freeze({
  op_1_sunlit_shelf: 'op_1_sunlit_shelf',
  ch1_reef_reclamation: 'op_1_sunlit_shelf',
  op_2_dreadnought_purge: 'op_2_dreadnought_purge',
  ch2_graveyard_purge: 'op_2_dreadnought_purge',
  op_3_charybdis_abyss: 'op_3_charybdis_abyss',
  ch3_project_charybdis: 'op_3_charybdis_abyss',
  op_4_apex_boss_raid: 'op_4_apex_boss_raid',
  ch4_hadal_showdown: 'op_4_apex_boss_raid',
});

function resolveCampaignOpKey(evt) {
  const candidates = [evt?.opId, evt?.operationId, evt?.chapterId];
  for (let i = 0; i < candidates.length; i++) {
    const k = String(candidates[i] || '').trim().toLowerCase();
    if (k && CHAPTER_OP_ALIASES[k]) return CHAPTER_OP_ALIASES[k];
  }
  return 'op_1_sunlit_shelf';
}

export const CAMPAIGN_STORY_BEATS = Object.freeze({
  beat_ch1_intro: { ...VANE, tone: 'pelagic', priority: 84, dur: 3.4, text: 'Ping [Q]. Scan Beacon.' },
  beat_ch1_survey_scanned: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Survey logged. Vaults marked.' },
  beat_ch1_decrypt: { ...VANE, tone: 'pelagic', priority: 86, dur: 3.8, text: 'Decrypt two vaults/SOS logs.' },
  beat_ch1_contact: { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Cartel Interceptor at Kelp.' },
  beat_ch1_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Alpha extraction ready.' },
  beat_ch2_intro: { ...VANE, tone: 'pelagic', priority: 84, dur: 3.6, text: 'Graveyard Purge. Scan SOS.' },
  beat_ch2_clusters: { ...HADAL, tone: 'hadal', priority: 86, dur: 3.8, text: 'Reactor mined. Clear clusters.' },
  beat_ch2_kraken: { ...VANE, tone: 'alert', priority: 92, dur: 3.8, text: 'Kraken-Core surging. Break pylons.' },
  beat_ch2_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Bravo extraction ready.' },
  beat_ch3_intro: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Charybdis active. Upgrade suit.' },
  beat_ch3_signal_scanned: { ...VANE, tone: 'alert', priority: 88, dur: 3.8, text: 'Abyssal signal locked below.' },
  beat_ch3_vault: { ...HADAL, tone: 'hadal', priority: 88, dur: 3.8, text: 'Vault breached. Ambush inbound.' },
  beat_ch3_boss: { ...VANE, tone: 'alert', priority: 93, dur: 4.0, text: 'Charybdis awake. Break nodes.' },
  beat_ch3_extract: { ...VANE, tone: 'pelagic', priority: 90, dur: 4.0, text: 'Dive-Bell Apex extraction unlocked.' },
  beat_ch4_intro: { ...VANE, tone: 'alert', priority: 88, dur: 3.6, text: 'Hadal Showdown. Break Kraken.' },
  beat_ch4_charybdis: { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Kraken down. Charybdis rising.' },
  beat_ch4_relic: { ...VANE, tone: 'pelagic', priority: 90, dur: 3.8, text: 'Secure Hadal Relic now.' },
  beat_ch4_extract: { ...VANE, tone: 'pelagic', priority: 92, dur: 4.0, text: 'Apex Dive-Bell extraction ready.' },
  armada_signal: { ...VANE, tone: 'pelagic', priority: 83, dur: 3.6, text: 'Valkyrie burst beneath Kelp.' },
  cartel_jam: { ...HADAL, tone: 'hadal', priority: 85, dur: 3.6, text: 'Cartel overriding Pelagic buoys.' },
  kelp_mystery: { ...VANE, tone: 'pelagic', priority: 85, dur: 3.6, text: 'Valkyrie tether was severed.' },
  dreadnought_ai: { ...VANE, tone: 'alert', priority: 87, dur: 3.6, text: 'Kraken-Core sealed the graveyard.' },
  charybdis_origin: { ...VANE, tone: 'alert', priority: 89, dur: 3.8, text: 'Charybdis bio-reactor splice confirmed.' },
  hadal_truth: { ...HADAL, tone: 'hadal', priority: 90, dur: 3.8, text: 'Dive-Bell hot. Move now.' },
});

const DIRECT_EVENT_SCRIPTS = Object.freeze({
  leviathan_vortex: { key: 'charybdis_vortex', ...VANE, tone: 'alert', priority: 92, durationSec: 3.6, cooldownSec: 24, text: 'Maelstrom pull! Mag-Lock now.' },
  leviathan_node_break: { key: 'charybdis_node', ...VANE, tone: 'pelagic', priority: 80, durationSec: 3.4, cooldownSec: 18, text: 'Carapace node shattered.' },
  leviathan_phase_3: { key: 'charybdis_phase_3', ...VANE, tone: 'alert', priority: 95, durationSec: 3.8, once: true, text: 'Charybdis enraged. Finish core.' },
  brine_damage: { key: 'warn_brine', ...VANE, tone: 'alert', priority: 76, durationSec: 3.4, cooldownSec: 25, localOnly: true, text: 'Brine hazard. Ascend now.' },
  thermocline_enter: { key: 'warn_thermocline', ...VANE, tone: 'pelagic', priority: 66, durationSec: 3.4, cooldownSec: 28, localOnly: true, text: 'Thermocline shear. Mag-Lock.' },
  extraction_complete: { key: 'extraction_done', ...VANE, tone: 'pelagic', priority: 84, durationSec: 3.6, cooldownSec: 20, text: 'Salvage banked at 1.25x.' },
  augment_draft_ready: { key: 'augment_ready_intro', ...VANE, tone: 'pelagic', priority: 58, durationSec: 3.4, once: true, localOnly: true, text: 'Field Augment draft ready.' },
  vault_ambush: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 3.6, cooldownSec: 36, text: 'Cartel interceptors inbound.' },
  threat_escalated: { key: 'cartel_escalation', ...HADAL, tone: 'hadal', priority: 75, durationSec: 3.6, cooldownSec: 36, text: 'Cartel threat escalated.' },
});

function clampRadioWords(raw, maxWords = 28) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, maxWords).join(' ');
}

function normalizeLandmarkKey(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('kelp') || s.includes('cathedral')) return 'kelp_cathedral';
  if (s.includes('dreadnought') || s.includes('reactor')) return 'dreadnought_reactor';
  if (s.includes('caldera') || s.includes('citadel') || s.includes('ring')) return 'caldera_ring';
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
    resetBarkCooldowns();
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

    const clampedText = clampRadioWords(text, 28);
    if (!clampedText) return false;
    const item = {
      key,
      speaker: speaker || VANE.speaker,
      callsign: callsign || VANE.callsign,
      tone: tone === 'hadal' || tone === 'alert' ? tone : 'pelagic',
      text: clampedText,
      durationSec: clamp(Number(durationSec) || 3.8, 2.2, 5.5),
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

    if (kind === 'stagger_overload') {
      const b = evaluateReactiveBark('stagger_chain', this._timeSec);
      if (b) this.enqueue(b);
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
      const tier = Number(evt.tier ?? evt.multiplier ?? (evt.relicType === 'hadal_artifact' ? 6.0 : evt.relicType === 'twilight_relic' ? 2.5 : 1.0));
      if (tier >= 5.0) {
        this.enqueue({
          key: 'relic_hadal_6x', ...HADAL, tone: 'hadal', priority: 88, durationSec: 3.8, cooldownSec: 28,
          text: '6x Hadal Relic tracked.',
        });
      } else if (tier >= 2.5) {
        this.enqueue({
          key: 'relic_twilight_25x', ...VANE, tone: 'pelagic', priority: 74, durationSec: 3.6, cooldownSec: 26,
          text: '2.5x Twilight Relic secured.',
        });
      }
    } else if (kind === 'kraken_phase') {
      const phase = clamp(Math.floor(Number(evt.phase) || 1), 1, 3);
      const sc = KRAKEN_SCRIPTS[phase];
      if (sc) this.enqueue({ key: `kraken_phase_${phase}`, ...sc, durationSec: sc.dur, once: true });
    } else if (kind === 'extraction_started' || kind === 'extraction_winch') {
      this.enqueue({
        key: 'extraction_panic_vane', ...VANE, tone: 'alert', priority: 91, durationSec: 3.6, cooldownSec: 32,
        text: 'Winch hot. Hold 35s.',
      });
      this.enqueue({
        key: 'extraction_panic_hadal', ...HADAL, tone: 'hadal', priority: 86, durationSec: 3.6, cooldownSec: 35,
        text: 'Winch detected. Packs converging.',
      });
    } else if (kind === 'overdrive_start' && isLocal) {
      const f = String(evt.frameId || 'breaker').toLowerCase();
      const text = f === 'goliath'
        ? 'Aegis Reactor Shield online.'
        : f === 'specter'
          ? 'Phase-Shift Overclock engaged.'
          : 'Hyper-Cavitation Overdrive hot.';
      this.enqueue({ key: 'overdrive_surge', ...VANE, tone: 'pelagic', priority: 70, durationSec: 3.4, cooldownSec: 30, text });
    } else if (kind === 'campaign_stage_advance') {
      const opKey = resolveCampaignOpKey(evt);
      const scripts = CAMPAIGN_STAGE_SCRIPTS[opKey] || CAMPAIGN_STAGE_SCRIPTS.op_1_sunlit_shelf;
      const idx = clamp(Math.floor(Number(evt.stageIndex ?? 0)), 0, scripts.length - 1);
      const sc = scripts[idx];
      const customText = sc?.text || (typeof evt.text === 'string' && evt.text.trim()) || (typeof evt.storyHint === 'string' && evt.storyHint.trim());
      if (customText) {
        this.enqueue({
          key: `campaign_stage_${opKey}_${idx}`,
          speaker: evt.speaker || sc?.speaker || VANE.speaker,
          callsign: evt.callsign || sc?.callsign || VANE.callsign,
          tone: evt.tone || sc?.tone || 'pelagic',
          priority: sc?.priority || 86,
          durationSec: sc?.dur || 4.8,
          once: true,
          text: customText,
        });
      }
    } else if (kind === 'campaign_story_beat') {
      const opKey = resolveCampaignOpKey(evt);
      const beatId = String(evt.storyBeatId || evt.beatId || evt.id || '');
      const stageIdx = Number.isFinite(evt.stageIndex) ? Math.floor(evt.stageIndex) : null;
      // Avoid queuing a duplicate transmission when campaign_stage_advance just queued this stage on the same tick
      if (stageIdx !== null && stageIdx > 0 && !beatId.endsWith('_scanned')) {
        const stageKey = `campaign_stage_${opKey}_${stageIdx}`;
        if (this._seenOnce.has(stageKey) || this._active?.key === stageKey || this._queue.some((q) => q.key === stageKey)) return;
      }
      const sc = CAMPAIGN_STORY_BEATS[beatId] || null;
      const customText = sc?.text || (typeof evt.text === 'string' && evt.text.trim()) || (typeof evt.message === 'string' && evt.message.trim()) || (typeof evt.storyHint === 'string' && evt.storyHint.trim());
      if (customText) {
        this.enqueue({
          key: `campaign_beat_${beatId || this._historyCount}`,
          speaker: evt.speaker || sc?.speaker || VANE.speaker,
          callsign: evt.callsign || sc?.callsign || VANE.callsign,
          tone: evt.tone || sc?.tone || 'pelagic',
          priority: sc?.priority || 85,
          durationSec: sc?.dur || 4.8,
          once: Boolean(beatId),
          cooldownSec: 16,
          text: customText,
        });
      }
    } else if (kind === 'extraction_unlocked') {
      const opKey = resolveCampaignOpKey(evt);
      const scripts = CAMPAIGN_STAGE_SCRIPTS[opKey] || CAMPAIGN_STAGE_SCRIPTS.op_1_sunlit_shelf;
      const sc = scripts[scripts.length - 1];
      const finalStageKey = `campaign_stage_${opKey}_${scripts.length - 1}`;
      if (this._seenOnce.has(finalStageKey) || this._active?.key === finalStageKey || this._queue.some((q) => q.key === finalStageKey)) return;
      this.enqueue({
        key: `extraction_unlocked_${opKey}`,
        ...(sc || VANE),
        tone: 'pelagic',
        priority: 91,
        durationSec: 5.0,
        once: true,
        text: (typeof evt.text === 'string' && evt.text.trim()) || sc?.text || 'Dive-Bell unlocked. Continue exploring the basin or trigger extraction whenever you are ready.',
      });
    } else if (kind === 'parry_success' && isLocal) {
      this._parryStreak = this._timeSec - this._lastParrySec <= 14.0 ? this._parryStreak + 1 : 1;
      this._lastParrySec = this._timeSec;
      if (this._parryStreak >= 2) {
        const b = evaluateReactiveBark('parry_streak', this._timeSec);
        if (b) this.enqueue(b);
      }
      if (this._parryStreak >= 3) {
        this.enqueue({
          key: 'parry_streak_high', ...HADAL, tone: 'hadal', priority: 78, durationSec: 3.4, cooldownSec: 24,
          text: 'Three parries! Switch crimson.',
        });
      } else if (this._parryStreak === 2) {
        this.enqueue({
          key: 'parry_streak_2', ...VANE, tone: 'pelagic', priority: 68, durationSec: 3.2, cooldownSec: 22,
          text: 'Clean Counter-Pulse streak.',
        });
      } else {
        this.enqueue({
          key: 'parry_first', ...VANE, tone: 'pelagic', priority: 60, durationSec: 3.2, once: true,
          text: 'Hydro-Parry spiked stagger.',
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

    if (lp.alive && lp.maxHp > 0 && lp.hp / lp.maxHp < 0.30) {
      const b = evaluateReactiveBark('low_hull', this._timeSec);
      if (b) this.enqueue(b);
    }
    if ((lp.curseStacks || 0) >= 2) {
      const b = evaluateReactiveBark('relic_high', this._timeSec);
      if (b) this.enqueue(b);
    }

    const enemies = Array.isArray(simState.enemies) ? simState.enemies : [];
    if (!lp.pos) return;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || !e.pos) continue;
      if (e.archetype !== 'kraken_core' && e.archetype !== 'boss_kraken_core' && e.archetype !== 'charybdis_leviathan') continue;
      if (Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]) > 210) continue;
      if ((e.phase || 1) >= 3) {
        const b = evaluateReactiveBark('boss_enrage', this._timeSec);
        if (b) this.enqueue(b);
      }
      if (e.archetype === 'boss_kraken_core' || e.archetype === 'kraken_core') {
        this._ingestEvent({ kind: 'kraken_phase', phase: e.phase || 1 }, lp.id);
      } else {
        this.enqueue({
          key: 'charybdis_contact', ...VANE, tone: 'alert', priority: 90, durationSec: 3.8, once: true,
          text: 'Charybdis spotted. Break nodes.',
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
      const studio = opts?.audioStudio || this._defaultAudioStudio;
      studio?.playVoiceOver?.(next.key, { speaker: next.callsign, text: next.text, tone: next.tone });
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
