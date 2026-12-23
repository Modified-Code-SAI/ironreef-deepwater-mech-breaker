// Hardened Serverless WebRTC ICE/TURN Builder, 150ms Host Rewind Lag-Compensation Buffer,
// and Mid-Dive Drop-In / Reconnect State Catch-Up Serialization for Ironreef v2.0.
// Pure ES module (zero DOM / Three.js hard dependency; safe in Node tests and browsers).

import { FIELD_AUGMENTS } from '../sim/v2_augments.mjs';
import { DefensiveParryBuffer } from '../sim/v2_parry_combos.mjs';
import { applyWorldSnapshot, encodeWorldSnapshot } from '../sim/sim_step.mjs';
import {
  applyV3TierSnapshot,
  buildTitleQuickRoomLink,
  encodeDiveBellVoteEvent,
  packV3TierSnapshot,
} from './v3_divebell_sync.mjs';

export {
  applyV3TierSnapshot,
  buildTitleQuickRoomLink,
  encodeDiveBellVoteEvent,
  packV3TierSnapshot,
};

export const MAX_LAG_COMP_REWIND_MS = 150;
export const DEFAULT_LAG_COMP_TICKS = 10; // 10 host ticks @ 60 Hz = 166.7ms
export const TURN_STORAGE_KEY = 'ironreef_turn_config_v2';

export const DEFAULT_HARDENED_STUN_SERVERS = Object.freeze([
  Object.freeze({ urls: 'stun:stun.l.google.com:19302' }),
  Object.freeze({ urls: 'stun:stun1.l.google.com:19302' }),
  Object.freeze({ urls: 'stun:stun.cloudflare.com:3478' }),
  Object.freeze({ urls: 'stun:stun.stunprotocol.org:3478' }),
]);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function sanitizeTurnUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 256) return '';
  if (/^(turns?|stuns?):[^\s]+$/i.test(s)) return s;
  if (/^[a-z0-9.-]+(:\d{2,5})(\?transport=(udp|tcp))?$/i.test(s)) return `turn:${s}`;
  return '';
}

function readUrlTurnParams() {
  try {
    if (typeof window === 'undefined' || !window.location?.search) return null;
    const p = new URLSearchParams(window.location.search);
    const url = sanitizeTurnUrl(p.get('turn'));
    return url ? { url, username: String(p.get('turnUser') || '').trim(), credential: String(p.get('turnCred') || '').trim() } : null;
  } catch (_) { return null; }
}

// Session-only memory store for TURN credentials (never persisted plaintext to localStorage).
let _sessionTurnCredential = '';

export function loadSavedTurnConfig() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(TURN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const url = sanitizeTurnUrl(parsed?.url);
    return url ? { url, username: String(parsed?.username || '').trim(), credential: _sessionTurnCredential } : null;
  } catch (_) { return null; }
}

export function saveTurnConfig({ url = '', username = '', credential = '' } = {}) {
  const cleanUrl = sanitizeTurnUrl(url);
  _sessionTurnCredential = cleanUrl ? String(credential || '').trim() : '';
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    if (!cleanUrl) { window.localStorage.removeItem(TURN_STORAGE_KEY); return true; }
    // Security: persist non-secret url/username only; keep TURN credential strictly in session memory.
    window.localStorage.setItem(TURN_STORAGE_KEY, JSON.stringify({ url: cleanUrl, username: String(username || '').trim() }));
    return true;
  } catch (_) { return false; }
}

export function buildHardenedIceServers({ customTurnUrl = '', customTurnUser = '', customTurnCredential = '', readEnv = true } = {}) {
  const servers = DEFAULT_HARDENED_STUN_SERVERS.map((s) => ({ urls: s.urls }));
  let url = sanitizeTurnUrl(customTurnUrl);
  let username = String(customTurnUser || '').trim();
  let credential = String(customTurnCredential || '').trim();
  if (!url && readEnv) {
    const env = readUrlTurnParams() || loadSavedTurnConfig();
    if (env?.url) { url = env.url; username = username || env.username; credential = credential || env.credential; }
  }
  if (url) {
    const entry = { urls: url };
    if (username) entry.username = username;
    if (credential) entry.credential = credential;
    servers.push(entry);
  }
  return servers;
}

export function classifyIceTransport(stats) {
  if (!stats) return 'CONNECTING';
  if (!Array.isArray(stats) && typeof stats.forEach !== 'function' && typeof stats === 'object') {
    const tr = String(stats.transport || '').toLowerCase();
    if (tr === 'broadcast' || tr === 'local' || tr === 'local_tab') return 'LOCAL TAB';
    const types = [stats.candidateType, stats.localCandidateType, stats.remoteCandidateType].filter(Boolean).map((s) => String(s).toLowerCase());
    if (types.includes('relay')) return 'RELAYED TURN';
    if (types.some((t) => t === 'host' || t === 'srflx' || t === 'prflx')) return 'DIRECT P2P';
    return stats.state === 'succeeded' || stats.connected === true ? 'DIRECT P2P' : 'CONNECTING';
  }
  const byId = new Map();
  const pairs = [];
  const ingest = (entry) => {
    if (!entry || typeof entry !== 'object') return;
    if (entry.id) byId.set(entry.id, entry);
    if (entry.type === 'candidate-pair') pairs.push(entry);
  };
  if (typeof stats.forEach === 'function') stats.forEach((e) => ingest(e));
  else if (Array.isArray(stats)) for (let i = 0; i < stats.length; i++) ingest(stats[i]);

  const pair = pairs.find((p) => p.nominated && p.state === 'succeeded') || pairs.find((p) => p.selected && p.state === 'succeeded') || pairs.find((p) => p.state === 'succeeded');
  if (!pair) return 'CONNECTING';
  const lType = String(byId.get(pair.localCandidateId)?.candidateType || pair.localCandidateType || '').toLowerCase();
  const rType = String(byId.get(pair.remoteCandidateId)?.candidateType || pair.remoteCandidateType || '').toLowerCase();
  return lType === 'relay' || rType === 'relay' ? 'RELAYED TURN' : 'DIRECT P2P';
}

export class LagCompHistoryBuffer {
  constructor(maxFrames = DEFAULT_LAG_COMP_TICKS) {
    this.maxFrames = Math.max(2, Math.min(30, Math.floor(maxFrames) || DEFAULT_LAG_COMP_TICKS));
    this.frames = [];
  }
  clear() { this.frames.length = 0; }

  record(simState, timeMs = null) {
    if (!simState) return null;
    const stampMs = Number.isFinite(timeMs) ? timeMs : (simState.timeSec || 0) * 1000;
    const entities = new Map(), players = [], enemies = [];
    const pushList = (src, kind, out, defR) => {
      if (!Array.isArray(src)) return;
      for (let i = 0; i < src.length; i++) {
        const it = src[i];
        if (!it || !it.pos) continue;
        const rec = { id: it.id, kind, pos: [it.pos[0], it.pos[1], it.pos[2]], vel: it.vel ? [it.vel[0], it.vel[1], it.vel[2]] : [0, 0, 0], radiusM: it.radiusM || defR, alive: !!it.alive };
        out.push(rec);
        entities.set(it.id, rec);
      }
    };
    pushList(simState.players, 'player', players, 2.1);
    pushList(simState.enemies, 'enemy', enemies, 2.4);

    const frame = { tick: simState.tick || 0, timeMs: stampMs, players, enemies, entities };
    const last = this.frames[this.frames.length - 1];
    if (last && last.tick === frame.tick && Math.abs(last.timeMs - frame.timeMs) < 1e-4) this.frames[this.frames.length - 1] = frame;
    else {
      this.frames.push(frame);
      if (this.frames.length > this.maxFrames) this.frames.shift();
    }
    return frame;
  }

  rewindEntityPositions(targetTickOrAgoMs = 0, { nowMs = null, mode = 'auto' } = {}) {
    if (this.frames.length === 0) return null;
    const latest = this.frames[this.frames.length - 1], oldest = this.frames[0];
    const refNowMs = Number.isFinite(nowMs) ? nowMs : latest.timeMs;

    let reqAgoMs = 0;
    if (targetTickOrAgoMs && typeof targetTickOrAgoMs === 'object') {
      if (Number.isFinite(targetTickOrAgoMs.targetTick)) {
        const m = this.frames.find((f) => f.tick === targetTickOrAgoMs.targetTick);
        reqAgoMs = m ? Math.max(0, refNowMs - m.timeMs) : Math.max(0, (latest.tick - targetTickOrAgoMs.targetTick) * (1000 / 60));
      } else reqAgoMs = Math.max(0, Number(targetTickOrAgoMs.agoMs ?? targetTickOrAgoMs.halfRttMs ?? 0) || 0);
    } else {
      const num = Math.max(0, Number(targetTickOrAgoMs) || 0);
      const isTick = mode === 'tick' || (mode === 'auto' && Number.isInteger(num) && num > 0 && num >= oldest.tick && num <= latest.tick && latest.tick - num <= 9);
      if (isTick) {
        const m = this.frames.find((f) => f.tick === num);
        reqAgoMs = m ? Math.max(0, refNowMs - m.timeMs) : Math.max(0, (latest.tick - num) * (1000 / 60));
      } else reqAgoMs = num;
    }

    const desiredMs = Math.max(oldest.timeMs, refNowMs - clamp(reqAgoMs, 0, MAX_LAG_COMP_REWIND_MS));
    let f0 = oldest, f1 = latest;
    for (let i = this.frames.length - 1; i >= 0; i--) {
      if (this.frames[i].timeMs <= desiredMs) { f0 = this.frames[i]; f1 = this.frames[Math.min(this.frames.length - 1, i + 1)]; break; }
    }
    const span = f1.timeMs - f0.timeMs;
    const t = span > 1e-4 ? clamp((desiredMs - f0.timeMs) / span, 0, 1) : 0;
    const entities = new Map(), players = [], enemies = [];
    for (const [id, e1] of f1.entities.entries()) {
      const e0 = f0.entities.get(id) || e1;
      const interp = {
        id, kind: e1.kind, radiusM: e1.radiusM, alive: t < 0.5 ? e0.alive : e1.alive, vel: [...e1.vel],
        pos: [e0.pos[0] + (e1.pos[0] - e0.pos[0]) * t, e0.pos[1] + (e1.pos[1] - e0.pos[1]) * t, e0.pos[2] + (e1.pos[2] - e0.pos[2]) * t],
      };
      entities.set(id, interp);
      (interp.kind === 'player' ? players : enemies).push(interp);
    }
    return {
      tick: Math.round(f0.tick + (f1.tick - f0.tick) * t), timeMs: desiredMs,
      rewindMs: Math.round((refNowMs - desiredMs) * 100) / 100, clamped: reqAgoMs > MAX_LAG_COMP_REWIND_MS,
      players, enemies, entities, getEntity: (id) => entities.get(id) || null,
    };
  }

  validateRayHit(origin, dir, maxDist, targetId, agoMsOrTick, radiusPadding = 0.65) {
    const rewound = this.rewindEntityPositions(agoMsOrTick);
    const ent = rewound?.getEntity(targetId);
    if (!ent || !ent.alive) return { hit: false, distance: Infinity, rewoundPos: null, rewindMs: rewound?.rewindMs || 0 };
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len, dy = dir[1] / len, dz = dir[2] / len;
    const proj = clamp((ent.pos[0] - origin[0]) * dx + (ent.pos[1] - origin[1]) * dy + (ent.pos[2] - origin[2]) * dz, 0, Math.max(0, maxDist));
    const dist = Math.hypot(origin[0] + dx * proj - ent.pos[0], origin[1] + dy * proj - ent.pos[1], origin[2] + dz * proj - ent.pos[2]);
    const hitR = (ent.radiusM || 2.0) + Math.max(0, radiusPadding);
    return { hit: dist <= hitR, distance: proj, missDistM: Math.max(0, dist - hitR), rewoundPos: [...ent.pos], rewindMs: rewound.rewindMs };
  }
}

export function serializeMidDiveCatchup(simState) {
  if (!simState) return null;
  return {
    version: 2, kind: 'mid_dive_catchup', tick: simState.tick || 0, timeSec: simState.timeSec || 0,
    mode: simState.mode || 'coop_pve', operationId: simState.operationId || null, seed: simState.seed || 1337, threatTier: simState.threatTier || 1,
    escalation: simState.escalation ? { ...simState.escalation } : { stage: 1, label: 'CALM SHELF' },
    discoveredLandmarks: Array.isArray(simState.discoveredLandmarks) ? [...simState.discoveredLandmarks] : [],
    depthRelics: (simState.depthRelics || []).map((r) => ({ id: r.id, tierId: r.tierId, multiplier: r.multiplier, baseValue: r.baseValue, pos: [...r.pos], collected: !!r.collected, rimHazard: !!r.rimHazard })),
    sosBeacons: (simState.sosBeacons || []).map((s) => ({ id: s.id, codexId: s.codexId, pos: [...s.pos], scanProgress: s.scanProgress || 0, scanned: !!s.scanned, radiusM: s.radiusM || 24 })),
    activePings: (simState.activePings || []).map((g) => ({ id: g.id, type: g.type, team: g.team, ownerId: g.ownerId, pos: [...g.pos], age: g.age || 0, maxAge: g.maxAge || 14.0 })),
    playerV2: (simState.players || []).map((p) => ({
      id: p.id, augments: Array.isArray(p.augments) ? [...p.augments] : [],
      pendingAugmentDraft: Array.isArray(p.pendingAugmentDraft) ? p.pendingAugmentDraft.map((a) => a.id) : null,
      augmentDraftCount: p.augmentDraftCount || 0, overdriveCharge: Math.round(p.overdriveCharge || 0),
      overdriveTimer: p.overdriveTimer || 0, overdriveId: p.overdriveId || null, overdriveShieldHp: p.overdriveShieldHp || 0,
      magLocked: !!p.magLocked, parryBuffer: p.parryBuffer ? p.parryBuffer.serialize() : null,
    })),
    bosses: (simState.enemies || [])
      .filter((e) => e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan')
      .map((b) => ({
        id: b.id, archetype: b.archetype, alive: !!b.alive, hp: b.hp, maxHp: b.maxHp, phase: b.phase || 1,
        coreExposed: !!b.coreExposed, laserAngle: b.laserAngle || 0, laserActiveTimer: b.laserActiveTimer || 0, vortexTimer: b.vortexTimer || 0,
        coolingPylons: Array.isArray(b.coolingPylons) ? b.coolingPylons.map((py) => ({ id: py.id, hp: py.hp, maxHp: py.maxHp, alive: !!py.alive })) : null,
        weakNodes: Array.isArray(b.weakNodes) ? b.weakNodes.map((wn) => ({ hp: wn.hp, maxHp: wn.maxHp, alive: !!wn.alive })) : null,
      })),
    stats: {
      sosScannedCount: simState.stats?.sosScannedCount || 0, relicsCollectedCount: simState.stats?.relicsCollectedCount || 0,
      augmentsPickedCount: simState.stats?.augmentsPickedCount || 0, parriesCount: simState.stats?.parriesCount || 0,
      krakenSlain: !!simState.stats?.krakenSlain, leviathanSlain: !!simState.stats?.leviathanSlain,
      codexUnlocked: Array.isArray(simState.stats?.codexUnlocked) ? [...simState.stats.codexUnlocked] : [],
    },
    snapshot: encodeWorldSnapshot(simState),
    v3: packV3TierSnapshot(simState),
  };
}

export function applyMidDiveCatchup(simState, payload, localPlayerId = null) {
  if (!simState || !payload || typeof payload !== 'object') return simState;
  if (payload.snapshot) applyWorldSnapshot(simState, payload.snapshot, localPlayerId);
  if (typeof payload.tick === 'number') simState.tick = Math.max(simState.tick || 0, payload.tick);
  if (typeof payload.timeSec === 'number') simState.timeSec = Math.max(simState.timeSec || 0, payload.timeSec);
  if (payload.operationId !== undefined) simState.operationId = payload.operationId;
  if (typeof payload.threatTier === 'number') simState.threatTier = payload.threatTier;
  if (payload.escalation && typeof payload.escalation === 'object') simState.escalation = { ...(simState.escalation || {}), ...payload.escalation };
  if (Array.isArray(payload.discoveredLandmarks)) simState.discoveredLandmarks = Array.from(new Set(payload.discoveredLandmarks));
  if (Array.isArray(payload.depthRelics)) {
    if (!Array.isArray(simState.depthRelics)) simState.depthRelics = [];
    for (const src of payload.depthRelics) {
      const ex = simState.depthRelics.find((r) => r.id === src.id);
      if (ex) { ex.collected = !!src.collected; if (Array.isArray(src.pos)) ex.pos = [...src.pos]; }
      else simState.depthRelics.push({ ...src, pos: [...src.pos] });
    }
  }
  if (Array.isArray(payload.sosBeacons)) {
    if (!Array.isArray(simState.sosBeacons)) simState.sosBeacons = [];
    for (const src of payload.sosBeacons) {
      const ex = simState.sosBeacons.find((s) => s.id === src.id);
      if (ex) { ex.scanProgress = src.scanProgress || 0; ex.scanned = !!src.scanned; }
      else simState.sosBeacons.push({ ...src, pos: [...src.pos] });
    }
  }
  if (Array.isArray(payload.activePings)) simState.activePings = payload.activePings.map((g) => ({ ...g, pos: [...g.pos] }));
  if (Array.isArray(payload.playerV2)) {
    for (const pv of payload.playerV2) {
      const p = simState.players?.find((x) => x.id === pv.id);
      if (!p) continue;
      p.augments = Array.isArray(pv.augments) ? [...pv.augments] : [];
      p.augmentDraftCount = pv.augmentDraftCount || 0;
      p.pendingAugmentDraft = Array.isArray(pv.pendingAugmentDraft)
        ? pv.pendingAugmentDraft.map((id) => FIELD_AUGMENTS[id]).filter(Boolean).map((a) => ({ id: a.id, name: a.name, rarity: a.rarity, summary: a.summary }))
        : null;
      p.overdriveCharge = pv.overdriveCharge || 0; p.overdriveTimer = pv.overdriveTimer || 0;
      p.overdriveId = pv.overdriveId || null; p.overdriveShieldHp = pv.overdriveShieldHp || 0; p.magLocked = !!pv.magLocked;
      if (Array.isArray(pv.parryBuffer)) { if (!p.parryBuffer) p.parryBuffer = new DefensiveParryBuffer(); p.parryBuffer.restore(pv.parryBuffer); }
    }
  }
  if (Array.isArray(payload.bosses)) {
    for (const bs of payload.bosses) {
      const b = simState.enemies?.find((e) => e.id === bs.id);
      if (!b) continue;
      b.alive = !!bs.alive; b.hp = bs.hp; b.phase = bs.phase || 1; b.coreExposed = !!bs.coreExposed;
      b.laserAngle = bs.laserAngle || 0; b.laserActiveTimer = bs.laserActiveTimer || 0; b.vortexTimer = bs.vortexTimer || 0;
      if (Array.isArray(bs.coolingPylons) && Array.isArray(b.coolingPylons)) {
        for (let k = 0; k < Math.min(bs.coolingPylons.length, b.coolingPylons.length); k++) { b.coolingPylons[k].hp = bs.coolingPylons[k].hp; b.coolingPylons[k].alive = !!bs.coolingPylons[k].alive; }
      }
      if (Array.isArray(bs.weakNodes) && Array.isArray(b.weakNodes)) {
        for (let k = 0; k < Math.min(bs.weakNodes.length, b.weakNodes.length); k++) { b.weakNodes[k].hp = bs.weakNodes[k].hp; b.weakNodes[k].alive = !!bs.weakNodes[k].alive; }
      }
    }
  }
  if (payload.stats && simState.stats) {
    for (const k of ['sosScannedCount', 'relicsCollectedCount', 'augmentsPickedCount', 'parriesCount']) simState.stats[k] = Math.max(simState.stats[k] || 0, payload.stats[k] || 0);
    simState.stats.krakenSlain = !!(simState.stats.krakenSlain || payload.stats.krakenSlain);
    simState.stats.leviathanSlain = !!(simState.stats.leviathanSlain || payload.stats.leviathanSlain);
    if (Array.isArray(payload.stats.codexUnlocked)) simState.stats.codexUnlocked = Array.from(new Set([...(simState.stats.codexUnlocked || []), ...payload.stats.codexUnlocked]));
  }
  if (payload.v3 || payload.v3Tier) {
    applyV3TierSnapshot(simState, payload.v3 || payload);
  }
  return simState;
}
