// v5.0 Authoritative Netcode Pillars & Lobby State Controller:
//   - InputTickCreditBucket (100ms anti-speedhack burst guard)
//   - ClientPredictionRingBuffer (128-slot unacked input buffer + reconciliation)
//   - LobbyStateController (Ready-Up, EWMA RTT ping/jitter, Host Transfer, Kick, Rejoin grace)
//   - clampHitboxRewindMs (strict <= 250ms max rewind cap)

export const MAX_HITBOX_REWIND_MS = 250;
export const DEFAULT_CREDIT_BUCKET_MS = 100;
export const PREDICTION_RING_CAPACITY = 128;

export function clampHitboxRewindMs(requestedMs = 0, maxMs = MAX_HITBOX_REWIND_MS) {
  const n = Number(requestedMs);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(maxMs, n);
}

/**
 * Host-side Input-Tick Credit Bucket rejecting speedhack bursts exceeding ~100ms jitter allowance.
 */
export class InputTickCreditBucket {
  constructor({ maxCreditMs = DEFAULT_CREDIT_BUCKET_MS, tickMs = 1000 / 60 } = {}) {
    this.maxCreditMs = maxCreditMs;
    this.tickMs = tickMs;
    this._peers = new Map(); // peerId -> { creditMs, lastRefillMs, accepted, rejected }
  }

  allow(peerId, nowMs) {
    const id = String(peerId || '');
    let st = this._peers.get(id);
    if (!st) {
      st = { creditMs: this.maxCreditMs, lastRefillMs: nowMs, accepted: 0, rejected: 0 };
      this._peers.set(id, st);
    }
    const elapsed = Math.max(0, nowMs - st.lastRefillMs);
    st.lastRefillMs = nowMs;
    st.creditMs = Math.min(this.maxCreditMs, st.creditMs + elapsed);
    if (st.creditMs >= this.tickMs * 0.5) {
      st.creditMs = Math.max(0, st.creditMs - this.tickMs);
      st.accepted += 1;
      return true;
    }
    st.rejected += 1;
    return false;
  }

  getStats(peerId) {
    const st = this._peers.get(String(peerId || ''));
    return st ? { creditMs: st.creditMs, accepted: st.accepted, rejected: st.rejected } : { creditMs: this.maxCreditMs, accepted: 0, rejected: 0 };
  }

  remove(peerId) {
    this._peers.delete(String(peerId || ''));
  }
}

/**
 * 128-slot Client-Side Prediction & Server Reconciliation Ring Buffer.
 */
export class ClientPredictionRingBuffer {
  constructor(capacity = PREDICTION_RING_CAPACITY) {
    this.capacity = Math.max(8, capacity | 0);
    this._slots = new Array(this.capacity);
    this._head = 0;
    this._count = 0;
    this._lastSeq = 0;
  }

  push(seq, input, predictedPos = null) {
    this._lastSeq = seq;
    this._slots[this._head] = { seq, input, predictedPos: predictedPos ? [...predictedPos] : null };
    this._head = (this._head + 1) % this.capacity;
    if (this._count < this.capacity) this._count += 1;
  }

  acknowledgeUpTo(ackedSeq) {
    const remaining = [];
    for (let i = 0; i < this._count; i++) {
      const idx = (this._head - this._count + i + this.capacity) % this.capacity;
      const entry = this._slots[idx];
      if (entry && entry.seq > ackedSeq) remaining.push(entry);
    }
    return remaining;
  }

  reconcile(ackedSeq, serverPos, replayStepFn) {
    const pos = [serverPos[0], serverPos[1], serverPos[2]];
    const unacked = this.acknowledgeUpTo(ackedSeq);
    if (typeof replayStepFn === 'function') {
      for (let i = 0; i < unacked.length; i++) {
        const next = replayStepFn(pos, unacked[i].input, unacked[i].seq);
        if (Array.isArray(next)) { pos[0] = next[0]; pos[1] = next[1]; pos[2] = next[2]; }
      }
    }
    return { reconciledPos: pos, replayedCount: unacked.length };
  }

  getSize() {
    return this._count;
  }

  clear() {
    this._slots.fill(null);
    this._head = 0;
    this._count = 0;
  }
}

/**
 * Lobby UX & Session Controller: Ready-Up states, EWMA RTT ping + jitter, Host Transfer, Kick & Rejoin tokens.
 */
export class LobbyStateController {
  constructor(initialHostId = 'p1', { rejoinGraceMs = 45000 } = {}) {
    this.hostId = initialHostId;
    this.rejoinGraceMs = rejoinGraceMs;
    this.members = new Map(); // id -> { id, name, ready, rttMs, jitterMs, kicked, joinedAtMs }
    this.kickedIds = new Set();
    this.disconnectedTokens = new Map(); // rejoinToken -> { id, name, expiresAtMs }
  }

  upsertMember(id, name = id, nowMs = Date.now()) {
    if (this.kickedIds.has(id)) return null;
    const prev = this.members.get(id);
    const entry = prev || { id, name, ready: false, rttMs: 0, jitterMs: 0, kicked: false, joinedAtMs: nowMs };
    entry.name = name || entry.name;
    this.members.set(id, entry);
    return entry;
  }

  setReady(id, ready) {
    const m = this.members.get(id);
    if (!m) return false;
    m.ready = Boolean(ready);
    return true;
  }

  recordRttSample(id, sampleMs) {
    const m = this.members.get(id);
    if (!m || !Number.isFinite(sampleMs) || sampleMs < 0) return;
    if (m.rttMs === 0) {
      m.rttMs = sampleMs;
      m.jitterMs = 0;
    } else {
      const diff = Math.abs(sampleMs - m.rttMs);
      m.rttMs = m.rttMs * 0.8 + sampleMs * 0.2;
      m.jitterMs = m.jitterMs * 0.75 + diff * 0.25;
    }
  }

  transferHost(newHostId, callerId = this.hostId) {
    if (callerId !== this.hostId) return false;
    if (!this.members.has(newHostId)) return false;
    this.hostId = newHostId;
    return true;
  }

  kickMember(targetId, callerId = this.hostId) {
    if (callerId !== this.hostId || targetId === this.hostId) return false;
    const m = this.members.get(targetId);
    if (!m) return false;
    m.kicked = true;
    this.kickedIds.add(targetId);
    this.members.delete(targetId);
    return true;
  }

  markDisconnected(id, token, nowMs = Date.now()) {
    const m = this.members.get(id);
    if (!m) return null;
    this.members.delete(id);
    this.disconnectedTokens.set(token, { id: m.id, name: m.name, expiresAtMs: nowMs + this.rejoinGraceMs });
    if (id === this.hostId && this.members.size > 0) {
      this.hostId = this.members.keys().next().value;
    }
    return this.hostId;
  }

  attemptRejoin(token, nowMs = Date.now()) {
    const tok = this.disconnectedTokens.get(token);
    if (!tok) return null;
    this.disconnectedTokens.delete(token);
    if (nowMs > tok.expiresAtMs) return null;
    return this.upsertMember(tok.id, tok.name, nowMs);
  }

  areAllReady() {
    if (this.members.size === 0) return false;
    for (const m of this.members.values()) if (!m.ready) return false;
    return true;
  }

  snapshot() {
    return {
      hostId: this.hostId,
      allReady: this.areAllReady(),
      members: Array.from(this.members.values()).map((m) => ({
        id: m.id,
        name: m.name,
        ready: m.ready,
        rttMs: Math.round(m.rttMs),
        jitterMs: Math.round(m.jitterMs),
        isHost: m.id === this.hostId,
      })),
    };
  }
}
