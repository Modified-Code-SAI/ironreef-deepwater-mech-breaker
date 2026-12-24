// Serverless 4-Char Room-Code Online Multiplayer Netcode for Ironreef: Deepwater Mech-Breaker
// Dual-resilient transport:
//   1. Primary remote Internet transport via dynamic PeerJS WebRTC DataChannels
//      (unreliable/unordered 20 Hz state snapshots + reliable ordered control/events)
//      with Google & Cloudflare STUN, safe offline/sandboxed try/catch fallback.
//   2. Same-origin fast-path via BroadcastChannel('ironreef-room-' + roomCode)
//      for <5 ms multi-tab local QA & deterministic unit testing.
// Supports 1-4P Co-op PvE ('coop_pve') and 2v2 PvPvE ('pvpve_2v2'),
// Host-authoritative simulation, Client input streaming + prediction reconciliation,
// 100 ms Cubic Hermite + Quaternion Slerp remote interpolation, and AI slot takeover/hand-off.

import { MATCH_MODES, MECH_FRAMES } from '../sim/constants.mjs';
import { applyWorldSnapshot, createPlayerMech, encodeWorldSnapshot } from '../sim/sim_step.mjs';
import {
  DEFAULT_HARDENED_STUN_SERVERS,
  LagCompHistoryBuffer,
  MAX_LAG_COMP_REWIND_MS,
  applyMidDiveCatchup,
  buildHardenedIceServers,
  classifyIceTransport,
  loadSavedTurnConfig,
  saveTurnConfig,
  serializeMidDiveCatchup,
} from './v2_lag_comp_ice.mjs';
import {
  applyV3TierSnapshot,
  applyV4CampaignSnapshot,
  buildTitleQuickRoomLink,
  encodeDiveBellVoteEvent,
  normalizeWingmanMode,
  packV3TierSnapshot,
  packV4CampaignSnapshot,
} from './v3_divebell_sync.mjs';
import {
  decodeBinaryInput,
  decodeBinarySnapshot,
  encodeBinaryInput,
  encodeBinarySnapshot,
} from './binary_codec.mjs';
import {
  decodeBinaryPacket,
  decodeRedundantInputBundle,
  encodeRedundantInputBundle,
  isBinaryIronreefPacket,
} from './v10_netcode_runtime.mjs';
import {
  ClientPredictionRingBuffer,
  InputTickCreditBucket,
  LobbyStateController,
  clampHitboxRewindMs,
} from './lobby_controller.mjs';
import { TransportAdapter, resolveTransportConfig } from './transport_adapter.mjs';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no O/0/I/1
const UTF8_DECODER = new TextDecoder();
export const PEER_ID_PREFIX = 'ironreef-dwmb-v1-';
export const DEFAULT_ICE_SERVERS = DEFAULT_HARDENED_STUN_SERVERS;
export {
  LagCompHistoryBuffer,
  MAX_LAG_COMP_REWIND_MS,
  applyMidDiveCatchup,
  applyV3TierSnapshot,
  applyV4CampaignSnapshot,
  buildHardenedIceServers,
  buildTitleQuickRoomLink,
  classifyIceTransport,
  encodeDiveBellVoteEvent,
  loadSavedTurnConfig,
  normalizeWingmanMode,
  packV3TierSnapshot,
  packV4CampaignSnapshot,
  saveTurnConfig,
  serializeMidDiveCatchup,
  encodeBinarySnapshot,
  decodeBinarySnapshot,
  encodeBinaryInput,
  decodeBinaryInput,
  ClientPredictionRingBuffer,
  InputTickCreditBucket,
  LobbyStateController,
  clampHitboxRewindMs,
  TransportAdapter,
  resolveTransportConfig,
};

const SNAPSHOT_INTERVAL_MS = 50; // 20 Hz host state snapshots
const HEARTBEAT_INTERVAL_MS = 1500;
const PEER_TIMEOUT_MS = 7500;
const MAX_INTERP_BUFFER = 20;
const MAX_EXTRAPOLATION_MS = 120;

function nowClockMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeClientUid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'c_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return 'c_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/**
 * Generate a readable 4-character uppercase alphanumeric room code (excluding O/0/I/1).
 * Example: 'K7M4'
 */
export function generateRoomCode(rng = null) {
  const len = ROOM_CODE_ALPHABET.length;
  let out = '';
  if (typeof rng === 'function') {
    for (let i = 0; i < 4; i++) {
      out += ROOM_CODE_ALPHABET[Math.floor(clamp(rng(), 0, 0.999999) * len)];
    }
    return out;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 4; i++) {
      out += ROOM_CODE_ALPHABET[bytes[i] % len];
    }
    return out;
  }
  for (let i = 0; i < 4; i++) {
    out += ROOM_CODE_ALPHABET[Math.floor(Math.random() * len)];
  }
  return out;
}

/**
 * Sanitize & normalize user-typed room code into 4 valid uppercase characters.
 */
export function normalizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/0/g, 'Q')
    .replace(/[O]/g, 'Q')
    .replace(/[I1]/g, 'L')
    .replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '')
    .slice(0, 4);
}

// ---------------------------------------------------------------------------
// Quaternion & Cubic Hermite Interpolation Helpers (Zero Three.js dependency)
// ---------------------------------------------------------------------------

/**
 * Convert YXZ Euler (yaw around Y, pitch around X, roll around Z) into unit quaternion [x, y, z, w].
 */
function eulerToQuat(yaw, pitch, roll) {
  const cy = Math.cos(yaw * 0.5);
  const sy = Math.sin(yaw * 0.5);
  const cp = Math.cos(pitch * 0.5);
  const sp = Math.sin(pitch * 0.5);
  const cr = Math.cos(roll * 0.5);
  const sr = Math.sin(roll * 0.5);

  // Order: Y (yaw) -> X (pitch) -> Z (roll)
  const x = cy * sp * cr + sy * cp * sr;
  const y = sy * cp * cr - cy * sp * sr;
  const z = cy * cp * sr - sy * sp * cr;
  const w = cy * cp * cr + sy * sp * sr;
  return [x, y, z, w];
}

function slerpQuat(q0, q1, t) {
  let dot = q0[0] * q1[0] + q0[1] * q1[1] + q0[2] * q1[2] + q0[3] * q1[3];
  let bx = q1[0];
  let by = q1[1];
  let bz = q1[2];
  let bw = q1[3];
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    const rx = q0[0] + (bx - q0[0]) * t;
    const ry = q0[1] + (by - q0[1]) * t;
    const rz = q0[2] + (bz - q0[2]) * t;
    const rw = q0[3] + (bw - q0[3]) * t;
    const inv = 1 / (Math.hypot(rx, ry, rz, rw) || 1);
    return [rx * inv, ry * inv, rz * inv, rw * inv];
  }
  const theta0 = Math.acos(clamp(dot, -1, 1));
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sinTheta0;
  const s1 = Math.sin(t * theta0) / sinTheta0;
  return [
    q0[0] * s0 + bx * s1,
    q0[1] * s0 + by * s1,
    q0[2] * s0 + bz * s1,
    q0[3] * s0 + bw * s1,
  ];
}

function quatToEulerYXZ(q) {
  const [x, y, z, w] = q;
  // Rotation matrix elements for YXZ extraction
  const m12 = 2 * (y * z - w * x);
  const m02 = 2 * (x * z + w * y);
  const m22 = 1 - 2 * (x * x + y * y);
  const m10 = 2 * (x * y + w * z);
  const m11 = 1 - 2 * (x * x + z * z);

  const pitch = Math.asin(clamp(-m12, -1, 1));
  let yaw = 0;
  let roll = 0;
  if (Math.abs(m12) < 0.99999) {
    yaw = Math.atan2(m02, m22);
    roll = Math.atan2(m10, m11);
  } else {
    yaw = Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z));
    roll = 0;
  }
  return { yaw, pitch, roll };
}

function cubicHermite(p0, v0, p1, v1, t, dtSec) {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * (v0 * dtSec) + h01 * p1 + h11 * (v1 * dtSec);
}

// ---------------------------------------------------------------------------
// RoomNetcodeManager
// ---------------------------------------------------------------------------

export class RoomNetcodeManager {
  constructor({
    interpolationDelayMs = 100,
    enablePeerJS = true,
    peerJsLoader = null,
    channelFactory = null,
    onRosterChange = null,
    onReliableEvent = null,
    onSnapshotApplied = null,
    onPeerJoined = null,
    onPeerLeft = null,
    onStatusChange = null,
    onHostMigrated = null,
    onIceStatusChange = null,
    onCatchupApplied = null,
    turnConfig = null,
    transportAdapter = null,
    searchStr = undefined,
    relayUrl = '',
  } = {}) {
    this.clientId = makeClientUid();
    this.role = 'offline'; // 'offline' | 'host' | 'client'
    this.roomCode = '';
    this.mode = 'coop_pve';
    this.operationId = 'op_1_sunlit_shelf';
    this.contractId = 'black_box_sweep';
    this.wingmanMode = 'solo';
    this.seed = 1337;
    this.localPlayerId = 'p1';
    this.localFrameId = 'breaker';
    this.localPlayerName = 'DIVER';
    this.localSlotIndex = 0;
    this.localTeam = 'alpha';
    this.matchState = null;

    this.interpolationDelayMs = interpolationDelayMs;
    this.enablePeerJS = enablePeerJS;
    this._peerJsLoader = peerJsLoader;
    this._channelFactory = channelFactory;
    this._turnConfig = turnConfig || null;

    this.callbacks = {
      onRosterChange,
      onReliableEvent,
      onSnapshotApplied,
      onPeerJoined,
      onPeerLeft,
      onStatusChange,
      onHostMigrated,
      onIceStatusChange,
      onCatchupApplied,
    };

    // Transports & v2 ICE / Lag-Comp
    this._bc = null;
    this._peer = null;
    this._peerReady = false;
    this._peerError = null;
    this._transport = 'offline'; // 'offline' | 'broadcast' | 'webrtc' | 'hybrid'
    this._iceStatus = 'OFFLINE'; // 'OFFLINE' | 'LOCAL TAB' | 'DIRECT P2P' | 'RELAYED TURN' | 'CONNECTING'
    this._peerReconnectAttempt = 0;
    this._peerReconnectTimer = null;
    this._handoffRejoinTimer = null;
    this._pendingCatchup = null;
    this._pendingV3Snap = null;
    this.lastMigrationReason = null;
    this.lagCompBuffer = new LagCompHistoryBuffer(10);
    this.creditBucket = new InputTickCreditBucket();
    this.predictionRing = new ClientPredictionRingBuffer(128);
    this.lobby = new LobbyStateController('p1');
    this.transportAdapter = transportAdapter || new TransportAdapter({ searchStr, relayUrl });
    this._relayHostId = null;
    this._lastRelaySnapSeq = 0;
    this._bindTransportAdapter();

    // Connected peers map: peerClientId -> { clientId, playerId, slotIndex, team, name, frameId, transport, reliableConn, unreliableConn, lastSeenMs, pingMs, latestControl, lastSeq }
    this.peers = new Map();
    // Recently timeout-pruned peers (e.g., slow client shader boot) allowed to re-attach seamlessly on valid room heartbeat/input
    this._recentPrunedPeers = new Map();
    // Client-side host WebRTC DataChannels
    this._hostReliableConn = null;
    this._hostUnreliableConn = null;
    this._hostPeerId = null;

    // Client prediction + remote entity interpolation buffers
    this.pendingInputs = [];
    this.interpBuffers = new Map(); // entityId -> Array<{ timeMs, pos, vel, yaw, pitch, roll, quat, animState, alive }>
    this.lastSnapshotTick = 0;
    this._snapSeq = 0;
    this._lastSnapSeq = 0;
    this._lastSnapSenderId = null;
    this.lastSnapshotSentMs = 0;
    this.lastHeartbeatMs = 0;
    this._lastHostPacketAt = 0;
    this.pingMs = 0;
    this.connected = false;
    this._joinResolver = null;
    this._joinRetryTimer = null;
    this._joinTimeoutTimer = null;
    this._heartbeatTimer = null;
    this._inputSeq = 0;
  }

  get isHost() {
    return this.role === 'host';
  }

  attachMatchState(state, { applyCatchup = false } = {}) {
    this.matchState = state || null;
    if (state) {
      if ((state.tick || 0) === 0) this.lagCompBuffer?.clear?.();
      this.mode = state.mode || this.mode;
      this.seed = state.seed ?? this.seed;
      if (state.operationId) this.operationId = state.operationId;
      if (state.wingmanMode) this.wingmanMode = normalizeWingmanMode(state.wingmanMode);
      else state.wingmanMode = this.wingmanMode;
      if (this.role === 'host' && state.players?.[0]) {
        this.localPlayerId = state.players[0].id;
        this.localSlotIndex = 0;
        this.localTeam = state.players[0].team;
      }
      if (this._pendingCatchup && (applyCatchup || (this._pendingCatchup.tick || 0) > 0)) {
        applyMidDiveCatchup(state, this._pendingCatchup, this.localPlayerId);
        this._pendingCatchup = null;
        this._pendingV3Snap = null;
        if (typeof this.callbacks.onCatchupApplied === 'function') {
          this.callbacks.onCatchupApplied(state);
        }
      } else if (this._pendingV3Snap) {
        applyV3TierSnapshot(state, this._pendingV3Snap);
        this._pendingV3Snap = null;
      }
    }
  }

  setTurnConfig({ url = '', username = '', credential = '', persist = true } = {}) {
    this._turnConfig = url ? { customTurnUrl: url, customTurnUser: username, customTurnCredential: credential } : null;
    if (persist) saveTurnConfig({ url, username, credential });
    return this.getIceServers();
  }

  getIceServers() {
    return buildHardenedIceServers(this._turnConfig || {});
  }

  applyPendingCatchup() {
    if (!this.matchState || !this._pendingCatchup) return false;
    applyMidDiveCatchup(this.matchState, this._pendingCatchup, this.localPlayerId);
    this._pendingCatchup = null;
    if (typeof this.callbacks.onCatchupApplied === 'function') {
      this.callbacks.onCatchupApplied(this.matchState);
    }
    return true;
  }

  requestMidDiveCatchup() {
    if (this.role !== 'client' || !this.connected) return false;
    this._sendToHost({ type: 'catchup_request', senderId: this.clientId, clientId: this.clientId }, true);
    return true;
  }

  // -------------------------------------------------------------------------
  // Transport Opening (BroadcastChannel + Safe Dynamic PeerJS WebRTC)
  // -------------------------------------------------------------------------

  _bindTransportAdapter() {
    if (!this.transportAdapter) return;
    this.transportAdapter.onJsonMessage?.((env) => this._handleRelayJson(env));
    this.transportAdapter.onBinaryMessage?.((buf) => this._handleRelayBinary(buf));
    this.transportAdapter.onStateChange?.(() => { this._updateTransportLabel(); this._emitStatus(); });
  }

  _handleRelayJson(envelope) {
    if (!envelope || typeof envelope !== 'object') return;
    if (envelope.t === 'welcome') {
      this._relayHostId = envelope.hostId || null;
      this._iceStatus = 'CLOUD RELAY';
      this._emitStatus();
      return;
    }
    if (envelope.t === 'host_promoted') {
      this._relayHostId = envelope.hostId || null;
      if (this.role === 'client' && envelope.hostId === this.clientId) {
        this._promoteAfterHostTimeout(nowClockMs(), { reason: 'relay_host_promoted', allowLobby: true });
        this._broadcastToClients({
          type: 'roster_sync',
          senderId: this.clientId,
          mode: this.mode,
          operationId: this.operationId,
          contractId: this.contractId,
          wingmanMode: this.wingmanMode,
          seed: this.seed,
          roster: this.getRoster(),
        }, true);
      } else if (this.role === 'client' && this.roomCode) {
        this._sendToHost({
          type: 'join_request',
          senderId: this.clientId,
          clientId: this.clientId,
          frameId: this.localFrameId,
          playerName: this.localPlayerName,
          sentAt: nowClockMs(),
        }, true);
      }
      return;
    }
    if (envelope.t === 'peer_left') {
      if (this.role === 'host' && envelope.peerId && this.peers.has(envelope.peerId)) {
        const peer = this.peers.get(envelope.peerId);
        this.peers.delete(envelope.peerId);
        this._handoffSlotToAI?.(peer.playerId);
        this._emitRoster();
      }
      return;
    }
    if (envelope.from && envelope.raw !== undefined) {
      if (envelope.from === this.clientId) return;
      let inner = envelope.raw;
      if (typeof inner === 'string') {
        try { inner = JSON.parse(inner); } catch (_) { return; }
      }
      if (!inner || typeof inner !== 'object') return;
      inner._verifiedFrom = envelope.from;
      this._handleMessage(inner, 'cloud_relay', null);
      return;
    }
    if (envelope.type && envelope.senderId !== this.clientId) {
      this._handleMessage(envelope, 'cloud_relay', null);
    }
  }

  _handleRelayBinary(buf) {
    if (!buf) return;
    const u8 = buf instanceof ArrayBuffer ? new Uint8Array(buf) : (ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : null);
    if (!u8 || u8.byteLength < 4) return;
    let verifiedFrom = null;
    let payloadBuf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    if (u8.byteLength >= 5 && u8[0] === 0x49 && u8[1] === 0x52 && u8[2] === 0x58) {
      const idLen = u8[3];
      if (4 + idLen <= u8.byteLength) {
        verifiedFrom = UTF8_DECODER.decode(u8.subarray(4, 4 + idLen));
        if (verifiedFrom === this.clientId) return;
        payloadBuf = u8.buffer.slice(u8.byteOffset + 4 + idLen, u8.byteOffset + u8.byteLength);
      }
    }
    if (isBinaryIronreefPacket(payloadBuf)) {
      const dec = decodeBinaryPacket(payloadBuf);
      if (dec?.kind === 'snapshot') {
        this._handleMessage({
          type: 'world_snapshot',
          senderId: verifiedFrom || this._relayHostId || 'relay_host',
          _verifiedFrom: verifiedFrom,
          snapSeq: ++this._lastRelaySnapSeq,
          snapshot: dec.snapshot,
        }, 'cloud_relay', null);
      } else if (dec?.kind === 'input' && this.role === 'host') {
        if (!verifiedFrom) return;
        this._handleMessage({
          type: 'client_input',
          senderId: verifiedFrom,
          clientId: verifiedFrom,
          _verifiedFrom: verifiedFrom,
          seq: dec.seq,
          control: dec.input || dec.control || {},
        }, 'cloud_relay', null);
      }
      return;
    }
    if (this.role === 'host' && verifiedFrom) {
      const frames = decodeRedundantInputBundle(payloadBuf);
      for (let i = 0; i < frames.length; i++) {
        this._handleMessage({
          type: 'client_input',
          senderId: verifiedFrom,
          clientId: verifiedFrom,
          _verifiedFrom: verifiedFrom,
          seq: frames[i].seq,
          control: frames[i].input || frames[i].control || {},
        }, 'cloud_relay', null);
      }
    }
  }

  _openBroadcastChannel(roomCode) {
    this._closeBroadcastChannel();
    const channelName = `ironreef-room-${roomCode}`;
    try {
      if (typeof this._channelFactory === 'function') {
        this._bc = this._channelFactory(channelName);
      } else if (typeof BroadcastChannel !== 'undefined') {
        this._bc = new BroadcastChannel(channelName);
      }
      if (this._bc) {
        this._bc.onmessage = (ev) => {
          const msg = ev?.data ?? ev;
          if (!msg || typeof msg !== 'object') return;
          if (msg.senderId === this.clientId) return;
          this._handleMessage(msg, 'broadcast', null);
        };
      }
    } catch (_) {
      this._bc = null;
    }
  }

  _closeBroadcastChannel() {
    if (this._bc) {
      try {
        this._bc.onmessage = null;
        if (typeof this._bc.close === 'function') this._bc.close();
      } catch (_) {}
      this._bc = null;
    }
  }

  async _loadPeerJSConstructor() {
    if (typeof this._peerJsLoader === 'function') {
      return await this._peerJsLoader();
    }
    // Zero external CDN imports; use self-hosted loader, WebSocket relay, or BroadcastChannel.
    return null;
  }

  async _initPeerJS(peerIdOrUndefined) {
    this._closePeerJS();
    try {
      const PeerCtor = await this._loadPeerJSConstructor();
      if (!PeerCtor) {
        this._peerReady = false;
        return null;
      }
      const peer = new PeerCtor(peerIdOrUndefined, {
        debug: 0,
        config: {
          iceServers: this.getIceServers(),
        },
      });
      this._peer = peer;

      peer.on('error', (err) => {
        // Swallow non-fatal signaling/offline errors cleanly; BroadcastChannel stays live
        this._peerError = err?.type || err?.message || 'peer_error';
        this._peerReady = false;
        const t = String(err?.type || '');
        if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'disconnected') {
          this._schedulePeerReconnect();
        }
      });

      peer.on('disconnected', () => {
        this._peerReady = false;
        this._schedulePeerReconnect();
      });

      peer.on('open', () => {
        this._peerReady = true;
        this._peerReconnectAttempt = 0;
        if (this._peerReconnectTimer) {
          clearTimeout(this._peerReconnectTimer);
          this._peerReconnectTimer = null;
        }
        this._updateTransportLabel();
      });

      if (this.role === 'host') {
        peer.on('connection', (conn) => {
          this._bindHostIncomingConn(conn);
        });
      }
      return peer;
    } catch (err) {
      this._peerError = err?.message || 'peer_init_failed';
      this._peerReady = false;
      return null;
    }
  }

  _schedulePeerReconnect() {
    if (!this.enablePeerJS || this.role === 'offline' || !this.roomCode) return;
    if (this._peerReconnectTimer || this._peerReconnectAttempt >= 6) return;
    const delayMs = Math.min(15000, 1000 * Math.pow(2, this._peerReconnectAttempt));
    this._peerReconnectAttempt++;
    this._peerReconnectTimer = setTimeout(() => {
      this._peerReconnectTimer = null;
      if (this.role === 'offline' || !this.roomCode) return;
      try {
        if (this._peer && !this._peer.destroyed && typeof this._peer.reconnect === 'function') {
          this._peer.reconnect();
        } else {
          this._initPeerJS(this.role === 'host' ? this._hostPeerId : undefined).catch(() => {});
        }
      } catch (_) {}
    }, delayMs);
  }

  async pollIceTransportStatus() {
    if (this.role === 'offline') {
      this._setIceStatus('OFFLINE');
      return this._iceStatus;
    }
    const conns = [];
    if (this._hostReliableConn?.peerConnection) conns.push(this._hostReliableConn.peerConnection);
    for (const p of this.peers.values()) {
      if (p.reliableConn?.peerConnection) conns.push(p.reliableConn.peerConnection);
    }
    for (let i = 0; i < conns.length; i++) {
      const pc = conns[i];
      if (pc && typeof pc.getStats === 'function') {
        try {
          const stats = await pc.getStats();
          const classified = classifyIceTransport(stats);
          if (classified !== 'CONNECTING') {
            this._setIceStatus(classified);
            return classified;
          }
        } catch (_) {}
      }
    }
    const anyOpen =
      !!this._hostReliableConn?.open ||
      Array.from(this.peers.values()).some((p) => p.reliableConn?.open || p.unreliableConn?.open);
    if (anyOpen) this._setIceStatus('DIRECT P2P');
    else if (this._bc) this._setIceStatus('LOCAL TAB');
    else if (this._transport === 'webrtc') this._setIceStatus('CONNECTING');
    return this._iceStatus;
  }

  _setIceStatus(next) {
    if (this._iceStatus === next) return;
    this._iceStatus = next;
    if (typeof this.callbacks.onIceStatusChange === 'function') {
      this.callbacks.onIceStatusChange(next);
    }
    this._emitStatus();
  }

  _closePeerJS() {
    if (this._peerReconnectTimer) {
      clearTimeout(this._peerReconnectTimer);
      this._peerReconnectTimer = null;
    }
    this._peerReconnectAttempt = 0;
    if (this._hostReliableConn) {
      try { this._hostReliableConn.close(); } catch (_) {}
      this._hostReliableConn = null;
    }
    if (this._hostUnreliableConn) {
      try { this._hostUnreliableConn.close(); } catch (_) {}
      this._hostUnreliableConn = null;
    }
    for (const p of this.peers.values()) {
      if (p.reliableConn) {
        try { p.reliableConn.close(); } catch (_) {}
      }
      if (p.unreliableConn) {
        try { p.unreliableConn.close(); } catch (_) {}
      }
    }
    if (this._peer) {
      try { this._peer.destroy(); } catch (_) {}
      this._peer = null;
    }
    this._peerReady = false;
  }

  _bindHostIncomingConn(conn) {
    if (!conn) return;
    const isStateChannel = conn.label === 'ironreef-state' || conn.reliable === false;
    conn.on('data', (msg) => {
      if (msg instanceof ArrayBuffer || ArrayBuffer.isView(msg)) {
        const buf = msg instanceof ArrayBuffer ? msg : msg.buffer.slice(msg.byteOffset, msg.byteOffset + msg.byteLength);
        const owner = Array.from(this.peers.values()).find((p) => p.unreliableConn === conn || p.reliableConn === conn);
        if (!owner) return;
        const bundle = decodeRedundantInputBundle(buf);
        const nowMs = nowClockMs();
        for (let i = 0; i < bundle.length; i++) {
          const item = bundle[i];
          if (item && typeof item.seq === 'number' && item.seq > owner.lastSeq) {
            this._handleMessage(
              { type: 'client_input', senderId: owner.clientId, clientId: owner.clientId, seq: item.seq, control: item.input, sentAt: nowMs },
              'webrtc',
              { conn, isStateChannel }
            );
          }
        }
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      this._handleMessage(msg, 'webrtc', { conn, isStateChannel });
    });
    conn.on('close', () => {
      for (const [cid, peerInfo] of this.peers.entries()) {
        if (peerInfo.reliableConn === conn || peerInfo.unreliableConn === conn) {
          if (peerInfo.reliableConn === conn) peerInfo.reliableConn = null;
          if (peerInfo.unreliableConn === conn) peerInfo.unreliableConn = null;
          if (!peerInfo.reliableConn && !peerInfo.unreliableConn && peerInfo.transport === 'webrtc') {
            this._removePeer(cid);
          }
        }
      }
    });
    conn.on('error', () => {});
  }

  _connectClientPeerJS(hostPeerId) {
    if (!this._peer) return;
    const openDualChannels = () => {
      if (!this._peer || this.role !== 'client') return;
      try {
        // 1. Reliable ordered channel for handshake, seed/mode sync, harpoon/sonar/salvage events
        const ctrlConn = this._peer.connect(hostPeerId, {
          label: 'ironreef-ctrl',
          reliable: true,
          serialization: 'json',
        });
        this._hostReliableConn = ctrlConn;
        ctrlConn.on('open', () => {
          this._updateTransportLabel();
          this._sendToHost(
            {
              type: 'join_request',
              senderId: this.clientId,
              clientId: this.clientId,
              frameId: this.localFrameId,
              playerName: this.localPlayerName,
              sentAt: nowClockMs(),
            },
            true
          );
        });
        ctrlConn.on('data', (msg) => {
          if (msg && typeof msg === 'object') this._handleMessage(msg, 'webrtc', { conn: ctrlConn, isStateChannel: false });
        });
        ctrlConn.on('close', () => {
          if (this._hostReliableConn === ctrlConn) this._hostReliableConn = null;
          this._updateTransportLabel();
        });
        ctrlConn.on('error', () => {});

        // 2. Unreliable/unordered channel for 20 Hz snapshots & client input streaming
        const stateConn = this._peer.connect(hostPeerId, {
          label: 'ironreef-state',
          reliable: false,
          serialization: 'json',
          // PeerJS forwards rtcDataChannel options where supported
          metadata: { ordered: false, maxRetransmits: 0 },
        });
        this._hostUnreliableConn = stateConn;
        stateConn.on('data', (msg) => {
          if (isBinaryIronreefPacket(msg)) {
            const dec = decodeBinaryPacket(msg);
            if (dec?.kind === 'snapshot' && dec.snapshot) {
              this._lastHostPacketAt = nowClockMs();
              this._ingestSnapshot(dec.snapshot, this._lastHostPacketAt);
            }
            return;
          }
          if (msg && typeof msg === 'object') this._handleMessage(msg, 'webrtc', { conn: stateConn, isStateChannel: true });
        });
        stateConn.on('close', () => {
          if (this._hostUnreliableConn === stateConn) this._hostUnreliableConn = null;
        });
        stateConn.on('error', () => {});
      } catch (_) {}
    };

    if (this._peerReady) {
      openDualChannels();
    } else {
      this._peer.once('open', openDualChannels);
    }
  }

  _updateTransportLabel() {
    const hasBc = !!this._bc;
    const hasRelay = Boolean(this.transportAdapter?.isConnected?.());
    const hasRtc = this._peerReady || !!this._hostReliableConn || Array.from(this.peers.values()).some((p) => p.reliableConn || p.unreliableConn);
    if (hasRelay) this._transport = 'cloud_relay';
    else if (hasBc && hasRtc) this._transport = 'hybrid';
    else if (hasRtc) this._transport = 'webrtc';
    else if (hasBc) this._transport = 'broadcast';
    else this._transport = 'offline';

    const anyOpen =
      !!this._hostReliableConn?.open ||
      Array.from(this.peers.values()).some((p) => p.reliableConn?.open || p.unreliableConn?.open);
    if (this.role === 'offline' || this._transport === 'offline') {
      this._iceStatus = 'OFFLINE';
    } else if (!anyOpen && hasBc) {
      this._iceStatus = 'LOCAL TAB';
    } else if (anyOpen && this._iceStatus !== 'RELAYED TURN') {
      this._iceStatus = 'DIRECT P2P';
    } else if (!hasBc && !anyOpen) {
      this._iceStatus = 'CONNECTING';
    }
    this._emitStatus();
  }

  _emitStatus() {
    if (typeof this.callbacks.onStatusChange === 'function') {
      this.callbacks.onStatusChange(this.getStatus());
    }
  }

  _emitRoster() {
    if (typeof this.callbacks.onRosterChange === 'function') {
      this.callbacks.onRosterChange(this.getRoster());
    }
  }

  // -------------------------------------------------------------------------
  // Host & Join Public Flow
  // -------------------------------------------------------------------------

  /**
   * Host an authoritative 1-4P Co-op PvE or 2v2 PvPvE room with a 4-char code.
   */
  async hostRoom({
    roomCode = '',
    mode = 'coop_pve',
    seed = null,
    frameId = 'breaker',
    playerName = 'HOST',
    wingmanMode = 'solo',
    matchState = null,
  } = {}) {
    this.leaveRoom();

    const code = normalizeRoomCode(roomCode) || generateRoomCode();
    const modeSpec = MATCH_MODES[mode] || MATCH_MODES.coop_pve;
    this.role = 'host';
    this.roomCode = code;
    this.mode = modeSpec.id;
    this.wingmanMode = normalizeWingmanMode(wingmanMode || matchState?.wingmanMode || 'solo');
    this.seed = seed != null ? (Number(seed) >>> 0) : ((Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0);
    this.localFrameId = MECH_FRAMES[frameId] ? frameId : 'breaker';
    this.localPlayerName = String(playerName || 'HOST').slice(0, 14);
    this.localSlotIndex = 0;
    this.localTeam = 'alpha';
    this.connected = true;
    this._hostPeerId = `${PEER_ID_PREFIX}${code}`;

    if (matchState) {
      this.attachMatchState(matchState);
      this.matchState.roomCode = code;
      this.matchState.mode = this.mode;
    } else {
      this.localPlayerId = 'p1';
    }

    this._openBroadcastChannel(code);
    if (this.transportAdapter?.getMode?.() === 'cloud_relay') {
      this.transportAdapter.connectCloudRelay(code, this.clientId);
    }
    this._updateTransportLabel();
    this._startHeartbeatLoop();

    // Non-blocking remote WebRTC registration via PeerJS
    this._initPeerJS(this._hostPeerId).catch(() => {});

    this._emitRoster();
    this._emitStatus();

    return {
      ok: true,
      role: 'host',
      roomCode: code,
      hostPeerId: this._hostPeerId,
      mode: this.mode,
      wingmanMode: this.wingmanMode,
      seed: this.seed,
      localPlayerId: this.localPlayerId,
      transport: this._transport,
    };
  }

  /**
   * Join an existing 4-char room code via BroadcastChannel fast-path (<5 ms local)
   * and PeerJS WebRTC DataChannels (remote Internet).
   */
  async joinRoom(rawCode, {
    frameId = 'breaker',
    playerName = 'DIVER',
    timeoutMs = 4500,
  } = {}) {
    const code = normalizeRoomCode(rawCode);
    if (code.length !== 4) {
      return { ok: false, reason: 'INVALID_CODE' };
    }

    this.leaveRoom();
    this.role = 'client';
    this.roomCode = code;
    this.localFrameId = MECH_FRAMES[frameId] ? frameId : 'breaker';
    this.localPlayerName = String(playerName || 'DIVER').slice(0, 14);
    this.connected = false;
    this._hostPeerId = `${PEER_ID_PREFIX}${code}`;

    this._openBroadcastChannel(code);
    if (this.transportAdapter?.getMode?.() === 'cloud_relay') {
      this.transportAdapter.connectCloudRelay(code, this.clientId);
    }
    this._updateTransportLabel();

    const sendJoinReq = () => {
      this._sendToHost(
        {
          type: 'join_request',
          senderId: this.clientId,
          clientId: this.clientId,
          frameId: this.localFrameId,
          playerName: this.localPlayerName,
          sentAt: nowClockMs(),
        },
        true
      );
    };

    // Start remote WebRTC attempt in parallel (non-fatal if offline)
    this._initPeerJS(undefined)
      .then((peer) => {
        if (peer && this.role === 'client') {
          this._connectClientPeerJS(this._hostPeerId);
        }
      })
      .catch(() => {});

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        this._joinResolver = null;
        if (this._joinRetryTimer) {
          clearInterval(this._joinRetryTimer);
          this._joinRetryTimer = null;
        }
        if (this._joinTimeoutTimer) {
          clearTimeout(this._joinTimeoutTimer);
          this._joinTimeoutTimer = null;
        }
        resolve(result);
      };

      this._joinResolver = finish;

      // Immediate BroadcastChannel fast-path handshake (<5 ms between tabs)
      sendJoinReq();
      this._joinRetryTimer = setInterval(() => {
        if (this.connected) {
          clearInterval(this._joinRetryTimer);
          this._joinRetryTimer = null;
          return;
        }
        sendJoinReq();
      }, 220);

      this._joinTimeoutTimer = setTimeout(() => {
        this._joinTimeoutTimer = null;
        if (!settled) {
          this.leaveRoom();
          finish({ ok: false, reason: 'TIMEOUT' });
        }
      }, timeoutMs);
    });
  }

  leaveRoom({ closeRoom = false } = {}) {
    if (this.role === 'client' && this.connected) {
      this._sendToHost({ type: 'leave', senderId: this.clientId, clientId: this.clientId }, true);
    } else if (this.role === 'host' && this.roomCode) {
      if (!closeRoom && this.peers.size > 0) {
        const sortedPeers = Array.from(this.peers.values()).sort((a, b) => (a.slotIndex ?? 99) - (b.slotIndex ?? 99));
        const successor = sortedPeers[0];
        this._broadcastToClients(
          {
            type: 'host_handoff',
            senderId: this.clientId,
            designatedClientId: successor.clientId,
            designatedPlayerId: successor.playerId,
            roomCode: this.roomCode,
            mode: this.mode,
            operationId: this.operationId,
            contractId: this.contractId,
            wingmanMode: this.wingmanMode,
            seed: this.seed,
            v4Campaign: this.matchState?.v4Campaign ? packV4CampaignSnapshot(this.matchState.v4Campaign) : null,
            catchup: this.matchState ? serializeMidDiveCatchup(this.matchState) : null,
          },
          true
        );
      } else {
        this._broadcastToClients({ type: 'host_closed', senderId: this.clientId }, true);
      }
    }

    if (this._joinRetryTimer) {
      clearInterval(this._joinRetryTimer);
      this._joinRetryTimer = null;
    }
    if (this._joinTimeoutTimer) {
      clearTimeout(this._joinTimeoutTimer);
      this._joinTimeoutTimer = null;
    }
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
    if (this._handoffRejoinTimer) {
      clearTimeout(this._handoffRejoinTimer);
      this._handoffRejoinTimer = null;
    }
    if (this._joinResolver) {
      const r = this._joinResolver;
      this._joinResolver = null;
      r({ ok: false, reason: 'CANCELLED' });
    }

    // Restore AI ownership on any host slots if leaving
    if (this.role === 'host' && this.matchState) {
      for (const peerInfo of this.peers.values()) {
        this._handoffSlotToAI(peerInfo.playerId);
      }
    }

    this._closeBroadcastChannel();
    this.transportAdapter?.close?.();
    this._relayHostId = null;
    this._closePeerJS();
    this.peers.clear();
    this._recentPrunedPeers.clear();
    this.pendingInputs.length = 0;
    this.interpBuffers.clear();
    this.lagCompBuffer.clear();
    this.creditBucket?.clear?.();
    this.predictionRing?.clear?.();
    this._pendingCatchup = null;
    this._pendingV3Snap = null;
    this.role = 'offline';
    this.roomCode = '';
    this.connected = false;
    this.lastSnapshotTick = 0;
    this._snapSeq = 0;
    this._lastSnapSeq = 0;
    this._lastSnapSenderId = null;
    this._lastHostPacketAt = 0;
    this.pingMs = 0;
    this._transport = 'offline';
    this._iceStatus = 'OFFLINE';
    this._emitRoster();
    this._emitStatus();
  }

  destroy() {
    this.leaveRoom();
  }

  // -------------------------------------------------------------------------
  // AI Diver-Mech Slot Takeover & Hand-off (Host)
  // -------------------------------------------------------------------------

  _assignSlotForClient(clientId, frameId, playerName) {
    const validFrame = MECH_FRAMES[frameId] ? frameId : 'breaker';
    const existing = this.peers.get(clientId);
    if (existing) {
      existing.frameId = validFrame;
      existing.name = String(playerName || existing.name).slice(0, 14);
      return existing;
    }

    const modeSpec = MATCH_MODES[this.mode] || MATCH_MODES.coop_pve;
    const players = this.matchState?.players || [];

    // Choose an AI-controlled slot to take over (balance alpha/bravo in 2v2 PvPvE)
    let targetSlot = null;
    if (players.length > 0) {
      const aiSlots = players.filter((p) => !p.isHuman && p.id !== this.localPlayerId);
      if (aiSlots.length > 0) {
        if (this.mode === 'pvpve_2v2') {
          const alphaHumans = players.filter((p) => p.isHuman && p.team === 'alpha').length;
          const bravoHumans = players.filter((p) => p.isHuman && p.team === 'bravo').length;
          const preferredTeam = bravoHumans < alphaHumans ? 'bravo' : 'alpha';
          targetSlot = aiSlots.find((p) => p.team === preferredTeam) || aiSlots[0];
        } else {
          targetSlot = aiSlots[0];
        }
      }
    }

    if (targetSlot) {
      const spec = MECH_FRAMES[validFrame];
      targetSlot.isHuman = true;
      targetSlot.frameId = validFrame;
      targetSlot.name = String(playerName || `DIVER-${targetSlot.slotIndex + 1}`).slice(0, 14);
      targetSlot.maxHp = spec.maxHp;
      targetSlot.hp = Math.min(targetSlot.hp, spec.maxHp);
      targetSlot.maxResonance = spec.maxResonance;
      targetSlot.radiusM = spec.radiusM;
      return {
        clientId,
        playerId: targetSlot.id,
        slotIndex: targetSlot.slotIndex,
        team: targetSlot.team,
        name: targetSlot.name,
        frameId: validFrame,
      };
    }

    // Fallback when matchState is attached on a solo host (no AI slot to take over): spawn a live human mech!
    const usedSlots = new Set(players.map((p) => p.slotIndex));
    if (usedSlots.size === 0) usedSlots.add(0);
    for (const p of this.peers.values()) usedSlots.add(p.slotIndex);
    let slotIndex = -1;
    for (let i = 1; i < modeSpec.maxPlayers; i++) {
      if (!usedSlots.has(i)) {
        slotIndex = i;
        break;
      }
    }
    if (slotIndex < 0) return null; // Room full (4/4)

    const team = this.mode === 'pvpve_2v2' && slotIndex >= 2 ? 'bravo' : 'alpha';
    const playerId = `slot_${slotIndex + 1}`;
    const name = String(playerName || `DIVER-${slotIndex + 1}`).slice(0, 14);
    if (this.matchState && Array.isArray(this.matchState.players)) {
      const hostP = this.matchState.players[0];
      const basePos = hostP?.pos || [14, -22, 0];
      const spawnPos = [basePos[0] + (slotIndex % 2 === 0 ? -8 : 8), basePos[1] + 1.0, basePos[2] + 6];
      const newMech = createPlayerMech({
        id: playerId, name, frameId: validFrame, team, isHuman: true,
        slotIndex, spawnPos, yaw: hostP?.yaw || 0,
      });
      this.matchState.players.push(newMech);
    }
    return { clientId, playerId, slotIndex, team, name, frameId: validFrame };
  }

  _handoffSlotToAI(playerId) {
    if (!this.matchState || !Array.isArray(this.matchState.players)) return;
    const p = this.matchState.players.find((x) => x.id === playerId);
    if (!p || p.id === this.localPlayerId) return;
    p.isHuman = false;
    p.name = `${p.team === 'bravo' ? 'RIVAL' : 'WING'}-${(p.slotIndex ?? 1) + 1}`;
  }

  _removePeer(clientId, { explicitLeave = false } = {}) {
    const peerInfo = this.peers.get(clientId);
    if (explicitLeave) {
      this._recentPrunedPeers.delete(clientId);
    }
    if (!peerInfo) return;
    if (!explicitLeave) {
      this._recentPrunedPeers.set(clientId, {
        playerId: peerInfo.playerId,
        slotIndex: peerInfo.slotIndex,
        team: peerInfo.team,
        name: peerInfo.name,
        frameId: peerInfo.frameId,
      });
    }
    if (peerInfo.reliableConn) {
      try { peerInfo.reliableConn.close(); } catch (_) {}
    }
    if (peerInfo.unreliableConn) {
      try { peerInfo.unreliableConn.close(); } catch (_) {}
    }
    this.peers.delete(clientId);
    this._handoffSlotToAI(peerInfo.playerId);
    this._broadcastToClients(
      {
        type: 'roster_sync',
        senderId: this.clientId,
        mode: this.mode,
        seed: this.seed,
        roster: this.getRoster(),
      },
      true
    );
    if (typeof this.callbacks.onPeerLeft === 'function') {
      this.callbacks.onPeerLeft(peerInfo);
    }
    this._emitRoster();
  }

  _reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs) {
    if (this.role !== 'host' || !cid || cid === this.clientId || this.peers.has(cid)) return null;
    if (!msg || msg.roomCode !== this.roomCode) return null;
    const prev = this._recentPrunedPeers.get(cid) || null;
    const claimedIds = new Set(Array.from(this.peers.values()).map((p) => p.playerId));
    let slot = null;
    if (prev && prev.playerId && prev.playerId !== this.localPlayerId && !claimedIds.has(prev.playerId)) {
      slot = {
        clientId: cid,
        playerId: prev.playerId,
        slotIndex: prev.slotIndex ?? 1,
        team: prev.team || 'alpha',
        name: String(msg.playerName || prev.name || 'DIVER').slice(0, 14),
        frameId: MECH_FRAMES[msg.frameId || prev.frameId] ? (msg.frameId || prev.frameId) : 'breaker',
      };
      if (this.matchState && Array.isArray(this.matchState.players)) {
        const pl = this.matchState.players.find((p) => p.id === slot.playerId);
        if (pl) {
          pl.isHuman = true;
          pl.name = slot.name;
          pl.frameId = slot.frameId;
        }
      }
    } else if (msg.playerId && msg.playerId !== this.localPlayerId && !claimedIds.has(msg.playerId)) {
      slot = this._assignSlotForClient(cid, msg.frameId || 'breaker', msg.playerName || 'DIVER');
    }
    if (!slot) return null;
    this._recentPrunedPeers.delete(cid);
    const peerInfo = {
      ...slot,
      transport: viaTransport,
      reliableConn: viaTransport === 'webrtc' && rtcMeta?.conn && !rtcMeta.isStateChannel ? rtcMeta.conn : null,
      unreliableConn: viaTransport === 'webrtc' && rtcMeta?.conn && rtcMeta.isStateChannel ? rtcMeta.conn : null,
      lastSeenMs: nowMs,
      pingMs: viaTransport === 'broadcast' ? 1 : 25,
      latestControl: {},
      lastSeq: 0,
    };
    this.peers.set(cid, peerInfo);
    this._updateTransportLabel();
    this._emitRoster();
    return peerInfo;
  }

  // -------------------------------------------------------------------------
  // Messaging Primitives
  // -------------------------------------------------------------------------

  _sendToPeer(peerInfo, msg, reliable = true) {
    if (this.transportAdapter?.isConnected?.()) {
      this.transportAdapter.sendJson({ ...msg, targetId: peerInfo.clientId });
      return;
    }
    let sentRtc = false;
    const conn = reliable
      ? peerInfo.reliableConn || peerInfo.unreliableConn
      : peerInfo.unreliableConn || peerInfo.reliableConn;
    if (conn && conn.open) {
      try {
        conn.send(msg);
        sentRtc = true;
      } catch (_) {}
    }
    if ((!sentRtc || peerInfo.transport === 'broadcast') && this._bc) {
      try {
        this._bc.postMessage({ ...msg, targetId: peerInfo.clientId });
      } catch (_) {}
    }
  }

  _broadcastToClients(msg, reliable = true) {
    if (this.transportAdapter?.isConnected?.()) {
      this.transportAdapter.sendJson(msg);
      return;
    }
    let needsBc = false;
    for (const peerInfo of this.peers.values()) {
      const conn = reliable
        ? peerInfo.reliableConn || peerInfo.unreliableConn
        : peerInfo.unreliableConn || peerInfo.reliableConn;
      if (conn && conn.open) {
        try {
          conn.send(msg);
          continue;
        } catch (_) {}
      }
      needsBc = true;
    }
    // Always keep same-origin BroadcastChannel fast-path live in hybrid mode for snapshots
    // (client deduplicates identical packets via monotonic snapSeq / tick).
    const forceHybridBc = msg?.type === 'world_snapshot';
    if ((needsBc || forceHybridBc || this.peers.size === 0) && this._bc) {
      try {
        this._bc.postMessage(msg);
      } catch (_) {}
    }
  }

  _sendToHost(msg, reliable = true) {
    if (this.transportAdapter?.isConnected?.()) {
      this.transportAdapter.sendJson(msg);
      return;
    }
    let sentRtc = false;
    const conn = reliable
      ? this._hostReliableConn || this._hostUnreliableConn
      : this._hostUnreliableConn || this._hostReliableConn;
    if (conn && conn.open) {
      try {
        conn.send(msg);
        sentRtc = true;
      } catch (_) {}
    }
    const forceHybridBc = msg?.type === 'client_input';
    if ((!sentRtc || forceHybridBc || this._transport === 'broadcast' || !this.connected) && this._bc) {
      try {
        this._bc.postMessage(msg);
      } catch (_) {}
    }
  }

  // -------------------------------------------------------------------------
  // Inbound Message Dispatch
  // -------------------------------------------------------------------------

  _handleMessage(msg, viaTransport, rtcMeta) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.targetId && msg.targetId !== this.clientId) return;
    if (viaTransport === 'cloud_relay' && msg._verifiedFrom) {
      msg.senderId = msg._verifiedFrom;
      if (this.role === 'host') {
        msg.clientId = msg._verifiedFrom;
      } else if (this.role === 'client' && this._relayHostId && msg._verifiedFrom !== this._relayHostId) {
        const hostOnly =
          msg.type === 'world_snapshot' ||
          msg.type === 'join_ack' ||
          msg.type === 'join_denied' ||
          msg.type === 'roster_sync' ||
          msg.type === 'room_config' ||
          msg.type === 'catchup_sync' ||
          msg.type === 'host_handoff' ||
          msg.type === 'host_closed';
        if (hostOnly) return;
      }
    }

    const nowMs = nowClockMs();

    if (this.role === 'host') {
      switch (msg.type) {
        case 'join_request': {
          const cid = msg.clientId || msg.senderId;
          if (!cid) return;
          const slot = this._assignSlotForClient(cid, msg.frameId, msg.playerName);
          if (!slot) {
            const deny = { type: 'join_denied', senderId: this.clientId, targetId: cid, reason: 'ROOM_FULL' };
            if (this.transportAdapter?.isConnected?.()) {
              this.transportAdapter.sendJson(deny);
            } else if (rtcMeta?.conn?.open) {
              try { rtcMeta.conn.send(deny); } catch (_) {}
            } else if (this._bc) {
              try { this._bc.postMessage(deny); } catch (_) {}
            }
            return;
          }

          let peerInfo = this.peers.get(cid);
          const isNew = !peerInfo;
          if (!peerInfo) {
            peerInfo = {
              ...slot,
              transport: viaTransport,
              reliableConn: null,
              unreliableConn: null,
              lastSeenMs: nowMs,
              pingMs: viaTransport === 'broadcast' ? 1 : 25,
              latestControl: {},
              lastSeq: 0,
            };
            this.peers.set(cid, peerInfo);
          } else {
            peerInfo.lastSeenMs = nowMs;
            peerInfo.frameId = slot.frameId;
            peerInfo.name = slot.name;
          }
          if (viaTransport === 'webrtc' && rtcMeta?.conn) {
            if (rtcMeta.isStateChannel) peerInfo.unreliableConn = rtcMeta.conn;
            else peerInfo.reliableConn = rtcMeta.conn;
            peerInfo.transport = 'webrtc';
          }

          const ack = {
            type: 'join_ack',
            senderId: this.clientId,
            targetId: cid,
            roomCode: this.roomCode,
            mode: this.mode,
            operationId: this.operationId,
            contractId: this.contractId,
            wingmanMode: this.wingmanMode,
            seed: this.seed,
            assignedPlayerId: peerInfo.playerId,
            slotIndex: peerInfo.slotIndex,
            team: peerInfo.team,
            roster: this.getRoster(),
            snapshot: this.matchState ? encodeWorldSnapshot(this.matchState) : null,
            v3: this.matchState ? packV3TierSnapshot(this.matchState) : null,
            catchup: this.matchState ? serializeMidDiveCatchup(this.matchState) : null,
            echoSentAt: msg.sentAt || nowMs,
          };
          this._sendToPeer(peerInfo, ack, true);

          // Notify all peers of updated roster
          this._broadcastToClients(
            {
              type: 'roster_sync',
              senderId: this.clientId,
              mode: this.mode,
              seed: this.seed,
              roster: this.getRoster(),
            },
            true
          );

          if (isNew && typeof this.callbacks.onPeerJoined === 'function') {
            this.callbacks.onPeerJoined(peerInfo);
          }
          this._updateTransportLabel();
          this._emitRoster();
          break;
        }

        case 'client_input': {
          const cid = msg.clientId || msg.senderId;
          const peerInfo = this.peers.get(cid) || this._reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs);
          if (!peerInfo) return;
          peerInfo.lastSeenMs = nowMs;
          if (typeof msg.seq === 'number' && msg.seq <= peerInfo.lastSeq) return;
          if (this.creditBucket && !this.creditBucket.allow?.(cid, nowMs)) {
            return; // anti-speedhack input rate cap
          }
          if (viaTransport === 'webrtc' && rtcMeta?.conn && rtcMeta.isStateChannel) {
            peerInfo.unreliableConn = rtcMeta.conn;
          }
          if (typeof msg.seq === 'number') {
            peerInfo.lastSeq = msg.seq;
            peerInfo.latestControl = msg.control || {};
            if (this.matchState) {
              const pl = this.matchState.players.find((p) => p.id === peerInfo.playerId);
              if (pl) pl.lastInputSeq = msg.seq;
            }
          }
          break;
        }

        case 'reliable_event': {
          const cid = msg.clientId || msg.senderId;
          const peerInfo = this.peers.get(cid) || this._reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs);
          if (peerInfo) peerInfo.lastSeenMs = nowMs;
          if (typeof this.callbacks.onReliableEvent === 'function') {
            this.callbacks.onReliableEvent(msg.eventType, msg.payload, msg.senderId);
          }
          // Relay reliable gameplay events to other clients
          for (const [otherCid, other] of this.peers.entries()) {
            if (otherCid !== cid) {
              this._sendToPeer(other, msg, true);
            }
          }
          break;
        }

        case 'ping': {
          const cid = msg.clientId || msg.senderId;
          const peerInfo = this.peers.get(cid) || this._reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs);
          if (peerInfo) {
            peerInfo.lastSeenMs = nowMs;
            this._sendToPeer(
              peerInfo,
              { type: 'pong', senderId: this.clientId, targetId: peerInfo.clientId, sentAt: msg.sentAt },
              false
            );
          }
          break;
        }

        case 'pong': {
          const cid = msg.clientId || msg.senderId;
          const peerInfo = this.peers.get(cid) || this._reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs);
          if (peerInfo && typeof msg.sentAt === 'number') {
            const rtt = Math.max(1, Math.round(nowMs - msg.sentAt));
            peerInfo.pingMs = peerInfo.pingMs ? Math.round(peerInfo.pingMs * 0.7 + rtt * 0.3) : rtt;
            peerInfo.lastSeenMs = nowMs;
          }
          break;
        }

        case 'catchup_request': {
          const cid = msg.clientId || msg.senderId;
          const peerInfo = this.peers.get(cid) || this._reattachActivePeer(cid, msg, viaTransport, rtcMeta, nowMs);
          if (peerInfo && this.matchState) {
            peerInfo.lastSeenMs = nowMs;
            this._sendToPeer(
              peerInfo,
              {
                type: 'catchup_sync',
                senderId: this.clientId,
                targetId: peerInfo.clientId,
                catchup: serializeMidDiveCatchup(this.matchState),
              },
              true
            );
          }
          break;
        }

        case 'leave': {
          this._removePeer(msg.clientId || msg.senderId, { explicitLeave: true });
          break;
        }
      }
      return;
    }

    if (this.role === 'client') {
      switch (msg.type) {
        case 'join_ack': {
          this.connected = true;
          this._lastHostPacketAt = nowMs;
          this.mode = msg.mode || this.mode;
          if (msg.operationId) this.operationId = msg.operationId;
          if (msg.contractId) this.contractId = msg.contractId;
          if (msg.wingmanMode) this.wingmanMode = normalizeWingmanMode(msg.wingmanMode);
          this.seed = msg.seed ?? this.seed;
          this.localPlayerId = msg.assignedPlayerId || 'slot_2';
          this.localSlotIndex = msg.slotIndex ?? 1;
          this.localTeam = msg.team || 'alpha';
          if (typeof msg.echoSentAt === 'number') {
            this.pingMs = Math.max(1, Math.round(nowMs - msg.echoSentAt));
          }
          this._remoteRoster = Array.isArray(msg.roster) ? msg.roster : [];
          if (msg.catchup) {
            // Always retain catchup so post-join startNewMatch() + applyPendingCatchup() never drops it
            this._pendingCatchup = msg.catchup;
            if (this.matchState) {
              applyMidDiveCatchup(this.matchState, msg.catchup, this.localPlayerId);
              if (typeof this.callbacks.onCatchupApplied === 'function') {
                this.callbacks.onCatchupApplied(this.matchState);
              }
            }
          }
          if (msg.snapshot) {
            this._ingestSnapshot(msg.snapshot, nowMs, msg.v3 || msg.catchup?.v3 || null);
          } else if (msg.v3) {
            if (this.matchState) applyV3TierSnapshot(this.matchState, msg.v3);
            else this._pendingV3Snap = msg.v3;
          }
          this._startHeartbeatLoop();
          this._updateTransportLabel();
          this._emitRoster();

          if (this._joinResolver) {
            const r = this._joinResolver;
            this._joinResolver = null;
            r({
              ok: true,
              role: 'client',
              roomCode: this.roomCode,
              mode: this.mode,
              wingmanMode: this.wingmanMode,
              seed: this.seed,
              assignedPlayerId: this.localPlayerId,
              playerId: this.localPlayerId,
              slotIndex: this.localSlotIndex,
              team: this.localTeam,
              roster: this.getRoster(),
              transport: viaTransport,
            });
          }
          break;
        }

        case 'join_denied': {
          if (this._joinResolver) {
            const r = this._joinResolver;
            this._joinResolver = null;
            r({ ok: false, reason: msg.reason || 'DENIED' });
          }
          break;
        }

        case 'world_snapshot': {
          this._lastHostPacketAt = nowMs;
          if (typeof msg.snapSeq === 'number') {
            if (msg.senderId && msg.senderId !== this._lastSnapSenderId) {
              this._lastSnapSenderId = msg.senderId;
              this._lastSnapSeq = 0;
            }
            if (msg.snapSeq <= this._lastSnapSeq) break;
            this._lastSnapSeq = msg.snapSeq;
          }
          if (msg.snapshot) {
            this._ingestSnapshot(msg.snapshot, nowMs, msg.v3 || msg.snapshot?.v3 || null);
          } else if (msg.v3 && this.matchState) {
            applyV3TierSnapshot(this.matchState, msg.v3);
          }
          break;
        }

        case 'roster_sync': {
          this._lastHostPacketAt = nowMs;
          if (msg.mode) this.mode = msg.mode;
          if (msg.operationId) this.operationId = msg.operationId;
          if (msg.contractId) this.contractId = msg.contractId;
          if (msg.wingmanMode) {
            this.wingmanMode = normalizeWingmanMode(msg.wingmanMode);
            if (this.matchState) this.matchState.wingmanMode = this.wingmanMode;
          }
          if (msg.v4Campaign && this.matchState) {
            applyV4CampaignSnapshot(this.matchState, msg.v4Campaign);
          }
          if (msg.seed != null) this.seed = msg.seed;
          if (Array.isArray(msg.roster)) this._remoteRoster = msg.roster;
          this._emitRoster();
          break;
        }

        case 'reliable_event': {
          this._lastHostPacketAt = nowMs;
          if (msg.eventType === 'room_config' && msg.payload && typeof msg.payload === 'object') {
            if (msg.payload.mode && MATCH_MODES[msg.payload.mode]) this.mode = msg.payload.mode;
            if (msg.payload.operationId) this.operationId = String(msg.payload.operationId);
            if (msg.payload.contractId) this.contractId = String(msg.payload.contractId);
            if (msg.payload.wingmanMode) {
              this.wingmanMode = normalizeWingmanMode(msg.payload.wingmanMode);
              if (this.matchState) this.matchState.wingmanMode = this.wingmanMode;
            }
            if (msg.payload.seed != null) this.seed = Number(msg.payload.seed) >>> 0;
            if (msg.payload.v4Campaign && this.matchState) {
              applyV4CampaignSnapshot(this.matchState, msg.payload.v4Campaign);
            }
          }
          if (typeof this.callbacks.onReliableEvent === 'function') {
            this.callbacks.onReliableEvent(msg.eventType, msg.payload, msg.senderId);
          }
          break;
        }

        case 'ping': {
          this._lastHostPacketAt = nowMs;
          this._sendToHost(
            {
              type: 'pong',
              senderId: this.clientId,
              clientId: this.clientId,
              roomCode: this.roomCode,
              playerId: this.localPlayerId,
              frameId: this.localFrameId,
              playerName: this.localPlayerName,
              sentAt: msg.sentAt,
            },
            false
          );
          break;
        }

        case 'pong': {
          this._lastHostPacketAt = nowMs;
          if (typeof msg.sentAt === 'number') {
            const rtt = Math.max(1, Math.round(nowMs - msg.sentAt));
            this.pingMs = this.pingMs ? Math.round(this.pingMs * 0.7 + rtt * 0.3) : rtt;
            this._emitStatus();
          }
          break;
        }

        case 'catchup_sync': {
          this._lastHostPacketAt = nowMs;
          if (msg.catchup) {
            // Always retain catchup so post-join startNewMatch() + applyPendingCatchup() never drops it
            this._pendingCatchup = msg.catchup;
            if (this.matchState) {
              applyMidDiveCatchup(this.matchState, msg.catchup, this.localPlayerId);
              if (typeof this.callbacks.onCatchupApplied === 'function') {
                this.callbacks.onCatchupApplied(this.matchState);
              }
            }
          }
          break;
        }

        case 'host_handoff': {
          this._lastHostPacketAt = nowMs;
          if (msg.operationId) this.operationId = msg.operationId;
          if (msg.contractId) this.contractId = msg.contractId;
          if (msg.wingmanMode) this.wingmanMode = normalizeWingmanMode(msg.wingmanMode);
          if (msg.mode) this.mode = msg.mode;
          if (msg.catchup) {
            if (this.matchState) {
              applyMidDiveCatchup(this.matchState, msg.catchup, this.localPlayerId);
            } else {
              this._pendingCatchup = msg.catchup;
            }
          }
          if (msg.v4Campaign && this.matchState) {
            applyV4CampaignSnapshot(this.matchState, msg.v4Campaign);
          }
          if (this.matchState && this.wingmanMode) {
            this.matchState.wingmanMode = this.wingmanMode;
          }
          const isSuccessor =
            msg.designatedClientId === this.clientId ||
            (msg.designatedPlayerId && msg.designatedPlayerId === this.localPlayerId);
          if (isSuccessor) {
            this._promoteAfterHostTimeout(nowMs, { reason: 'graceful_handoff', allowLobby: true });
            if (this.enablePeerJS) {
              this._initPeerJS(this._hostPeerId).catch(() => {});
            }
            this._broadcastToClients(
              {
                type: 'roster_sync',
                senderId: this.clientId,
                mode: this.mode,
                operationId: this.operationId,
                contractId: this.contractId,
                wingmanMode: this.wingmanMode,
                v4Campaign: this.matchState?.v4Campaign ? packV4CampaignSnapshot(this.matchState.v4Campaign) : null,
                seed: this.seed,
                roster: this.getRoster(),
              },
              true
            );
          } else {
            // Re-attach cleanly to the newly promoted host
            if (this._handoffRejoinTimer) clearTimeout(this._handoffRejoinTimer);
            this._handoffRejoinTimer = setTimeout(() => {
              this._handoffRejoinTimer = null;
              if (this.role !== 'client' || !this.roomCode) return;
              this._sendToHost(
                {
                  type: 'join_request',
                  senderId: this.clientId,
                  clientId: this.clientId,
                  frameId: this.localFrameId,
                  playerName: this.localPlayerName,
                  sentAt: nowClockMs(),
                },
                true
              );
            }, 60);
          }
          break;
        }

        case 'host_closed': {
          this.leaveRoom();
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 20 Hz Snapshots, Client Input Streaming, & 100 ms Hermite/Slerp Buffer
  // -------------------------------------------------------------------------

  /**
   * Host calls this each frame/tick; throttles broadcast to 20 Hz (50 ms) unless `force=true`.
   */
  broadcastWorldSnapshot(state, nowMs = nowClockMs(), force = false) {
    if (this.role !== 'host' || !state) return false;
    if (this.peers.size > 0 || this.transportAdapter?.isConnected?.()) {
      this.lagCompBuffer.record(state, nowMs);
    }
    if (!force && nowMs - this.lastSnapshotSentMs < SNAPSHOT_INTERVAL_MS) return false;
    this.lastSnapshotSentMs = nowMs;
    const snapshot = encodeWorldSnapshot(state);
    // Deduplicate v3 payload when encodeWorldSnapshot already embeds compact v3t,
    // while always replicating v4Campaign & wingmanMode cleanly at 20 Hz!
    let v3 = null;
    const hasCursed = Array.isArray(state.cursedRelics) && state.cursedRelics.length > 0;
    const hasV4 = Boolean(state.v4Campaign || state.wingmanMode);
    if (!snapshot.v3t) {
      v3 = packV3TierSnapshot(state);
    } else if (hasCursed || hasV4) {
      const fullV3 = packV3TierSnapshot(state);
      v3 = { v: 3 };
      if (hasCursed) {
        v3.cursedRelics = fullV3.cursedRelics;
        v3.players = fullV3.players;
        v3.elites = fullV3.elites;
      }
      if (fullV3.v4Campaign) v3.v4Campaign = fullV3.v4Campaign;
      if (fullV3.wingmanMode) v3.wingmanMode = fullV3.wingmanMode;
    }
    const snapMsg = {
      type: 'world_snapshot',
      senderId: this.clientId,
      sentAt: nowMs,
      snapSeq: ++this._snapSeq,
      snapshot,
      ...(v3 ? { v3 } : {}),
    };
    const binSnap = this.peers.size > 0 || this.transportAdapter?.isConnected?.() ? encodeBinarySnapshot(snapshot) : null;
    if (binSnap && this.transportAdapter?.isConnected?.()) {
      this.transportAdapter.sendBinary(binSnap);
      return true;
    }
    let sentAnyUnreliable = false;
    for (const peerInfo of this.peers.values()) {
      if (binSnap && peerInfo.unreliableConn?.open) {
        try {
          peerInfo.unreliableConn.send(binSnap);
          sentAnyUnreliable = true;
        } catch (_) {}
      }
    }
    if (!sentAnyUnreliable) {
      this._broadcastToClients(snapMsg, false);
    } else if (this._bc) {
      try { this._bc.postMessage(snapMsg); } catch (_) {}
    }
    return true;
  }

  recordLagCompFrame(state, nowMs = nowClockMs()) {
    return this.lagCompBuffer.record(state, nowMs);
  }

  getPeerHalfRttMs(playerIdOrClientId) {
    for (const peer of this.peers.values()) {
      if (peer.playerId === playerIdOrClientId || peer.clientId === playerIdOrClientId) {
        return Math.min(MAX_LAG_COMP_REWIND_MS, Math.max(0, Math.round((peer.pingMs || 0) * 0.5)));
      }
    }
    return 0;
  }

  rewindEntitiesForPeer(playerIdOrClientId, nowMs = null) {
    const halfRttMs = this.getPeerHalfRttMs(playerIdOrClientId);
    return this.lagCompBuffer.rewindEntityPositions(halfRttMs, { nowMs, mode: 'ms' });
  }

  validateLagCompHit(playerIdOrClientId, { origin, dir, maxDist = 200, targetId, radiusPadding = 0.65 } = {}) {
    const halfRttMs = this.getPeerHalfRttMs(playerIdOrClientId);
    return this.lagCompBuffer.validateRayHit(origin, dir, maxDist, targetId, halfRttMs, radiusPadding);
  }

  /**
   * Client streams local controls with monotonic sequence numbers for reconciliation.
   */
  sendClientInput(control, seq = null, nowMs = nowClockMs()) {
    if (this.role !== 'client' || !this.connected) return 0;
    const useSeq = typeof seq === 'number' ? seq : ++this._inputSeq;
    const compactControl = {
      surge: Math.round((control?.surge || 0) * 1000) / 1000,
      strafe: Math.round((control?.strafe || 0) * 1000) / 1000,
      heave: Math.round((control?.heave || 0) * 1000) / 1000,
      yawDelta: Math.round((control?.yawDelta || 0) * 1000) / 1000,
      pitchDelta: Math.round((control?.pitchDelta || 0) * 1000) / 1000,
      yawDirectDelta: Math.round((control?.yawDirectDelta || 0) * 10000) / 10000,
      pitchDirectDelta: Math.round((control?.pitchDirectDelta || 0) * 10000) / 10000,
      aimWorldPoint:
        Array.isArray(control?.aimWorldPoint) && control.aimWorldPoint.length >= 3
          ? [
              Math.round(control.aimWorldPoint[0] * 100) / 100,
              Math.round(control.aimWorldPoint[1] * 100) / 100,
              Math.round(control.aimWorldPoint[2] * 100) / 100,
            ]
          : null,
      boost: !!control?.boost,
      firePrimary: !!control?.firePrimary,
      fireHarpoon: !!control?.fireHarpoon,
      fireTorpedo: !!control?.fireTorpedo,
      fireSonar: !!control?.fireSonar,
      reelIn: !!control?.reelIn,
      releaseTether: !!control?.releaseTether,
      interactBeacon: !!control?.interactBeacon,
      toggleFloodlight: !!control?.toggleFloodlight,
      steamVent: !!control?.steamVent,
      hydroLaunch: !!control?.hydroLaunch,
      parry: !!control?.parry,
      magLock: !!control?.magLock,
      contextualMagLock: !!control?.contextualMagLock,
      overdrive: !!control?.overdrive,
      chooseAugment: control?.chooseAugment !== undefined && control?.chooseAugment !== null ? control.chooseAugment : null,
      diveBellAction: control?.diveBellAction ? String(control.diveBellAction) : null,
      diveBellVote:
        control?.diveBellVote && typeof control.diveBellVote === 'object'
          ? encodeDiveBellVoteEvent(
              this.localPlayerId,
              control.diveBellVote.bellId || '',
              control.diveBellVote.action || 'bank'
            )
          : null,
      ping: control?.ping
        ? typeof control.ping === 'string'
          ? { type: control.ping }
          : {
              type: String(control.ping.type || 'attack'),
              pos: Array.isArray(control.ping.pos) ? control.ping.pos.slice(0, 3) : null,
            }
        : null,
    };

    this.pendingInputs.push({ seq: useSeq, control: compactControl, timeMs: nowMs });
    if (this.pendingInputs.length > 90) {
      this.pendingInputs.splice(0, this.pendingInputs.length - 90);
    }
    this.predictionRing?.push?.(useSeq, compactControl);
    const pkt = {
      type: 'client_input',
      senderId: this.clientId,
      clientId: this.clientId,
      roomCode: this.roomCode,
      playerId: this.localPlayerId,
      frameId: this.localFrameId,
      playerName: this.localPlayerName,
      seq: useSeq,
      control: compactControl,
      sentAt: nowMs,
    };
    if (this.transportAdapter?.isConnected?.()) {
      const bundle = encodeRedundantInputBundle(this.pendingInputs.slice(-3));
      if (bundle) this.transportAdapter.sendBinary(bundle);
      else this.transportAdapter.sendJson(pkt);
      return useSeq;
    }
    this._sendToHost(pkt, false);
    if (this._hostUnreliableConn?.open) {
      try {
        const bundle = encodeRedundantInputBundle(this.pendingInputs.slice(-3));
        if (bundle) this._hostUnreliableConn.send(bundle);
      } catch (_) {}
    }
    return useSeq;
  }

  /**
   * Host reads the latest remote human control inputs keyed by playerId to pass into stepMatchSimulation.
   */
  getRemoteInputs() {
    const out = {};
    if (this.role !== 'host') return out;
    for (const peerInfo of this.peers.values()) {
      if (peerInfo.playerId && peerInfo.latestControl) {
        out[peerInfo.playerId] = { ...peerInfo.latestControl };
        // Consume one-shot edge triggers so a missed packet doesn't repeat sonar/parry/ping/augment/mouse deltas
        peerInfo.latestControl.yawDirectDelta = 0;
        peerInfo.latestControl.pitchDirectDelta = 0;
        peerInfo.latestControl.toggleFloodlight = false;
        peerInfo.latestControl.boost = false;
        peerInfo.latestControl.fireSonar = false;
        peerInfo.latestControl.releaseTether = false;
        peerInfo.latestControl.parry = false;
        peerInfo.latestControl.overdrive = false;
        peerInfo.latestControl.chooseAugment = null;
        peerInfo.latestControl.diveBellAction = null;
        peerInfo.latestControl.diveBellVote = null;
        peerInfo.latestControl.ping = null;
      }
    }
    return out;
  }

  /**
   * Send an ordered reliable gameplay or lobby event (harpoon/sonar/salvage/mode sync).
   */
  sendReliableEvent(eventType, payload = {}) {
    if (this.role === 'offline') return false;
    const msg = {
      type: 'reliable_event',
      senderId: this.clientId,
      clientId: this.clientId,
      eventType,
      payload,
      sentAt: nowClockMs(),
    };
    if (this.role === 'host') {
      this._broadcastToClients(msg, true);
    } else {
      this._sendToHost(msg, true);
    }
    return true;
  }

  sendQuickPing(pingPayload) {
    if (!pingPayload) return false;
    return this.sendReliableEvent('quick_ping', {
      playerId: this.localPlayerId,
      team: this.localTeam,
      pingType: typeof pingPayload === 'string' ? pingPayload : pingPayload.type || pingPayload.pingType || 'attack',
      pos: Array.isArray(pingPayload.pos) ? pingPayload.pos.slice(0, 3) : null,
    });
  }

  sendAugmentPick(choice) {
    if (choice === null || choice === undefined) return false;
    return this.sendReliableEvent('augment_pick', {
      playerId: this.localPlayerId,
      choice,
    });
  }

  sendParryEvent(payload = {}) {
    return this.sendReliableEvent('parry_event', {
      playerId: this.localPlayerId,
      ...payload,
    });
  }

  sendDiveBellVote(bellId, action = 'bank') {
    const evt = encodeDiveBellVoteEvent(this.localPlayerId, bellId, action);
    return this.sendReliableEvent('dive_bell_vote', evt);
  }

  getQuickRoomLink({ baseUrl = '' } = {}) {
    return buildTitleQuickRoomLink({
      roomCode: this.roomCode,
      mode: this.mode,
      opId: this.operationId,
      baseUrl,
    });
  }

  /**
   * Host updates mode/operationId/contractId/wingmanMode/seed/v4Campaign and syncs immediately to all connected clients.
   */
  syncRoomConfig({ mode, seed, operationId, contractId, wingmanMode, v4Campaign } = {}) {
    if (this.role !== 'host') return;
    if (mode && MATCH_MODES[mode]) this.mode = mode;
    if (operationId) this.operationId = String(operationId);
    if (contractId) this.contractId = String(contractId);
    if (wingmanMode) {
      this.wingmanMode = normalizeWingmanMode(wingmanMode);
      if (this.matchState) this.matchState.wingmanMode = this.wingmanMode;
    }
    if (seed != null) this.seed = Number(seed) >>> 0;
    const packedCampaign = v4Campaign
      ? packV4CampaignSnapshot(v4Campaign)
      : this.matchState?.v4Campaign
        ? packV4CampaignSnapshot(this.matchState.v4Campaign)
        : null;
    this._broadcastToClients(
      {
        type: 'roster_sync',
        senderId: this.clientId,
        mode: this.mode,
        operationId: this.operationId,
        contractId: this.contractId,
        wingmanMode: this.wingmanMode,
        ...(packedCampaign ? { v4Campaign: packedCampaign } : {}),
        seed: this.seed,
        roster: this.getRoster(),
      },
      true
    );
    this.sendReliableEvent('room_config', {
      mode: this.mode,
      operationId: this.operationId,
      contractId: this.contractId,
      wingmanMode: this.wingmanMode,
      ...(packedCampaign ? { v4Campaign: packedCampaign } : {}),
      seed: this.seed,
    });
    this._emitRoster();
  }

  _ingestSnapshot(snap, receivedAtMs, v3Snap = null) {
    if (!snap || typeof snap !== 'object') return;
    // Ignore out-of-order stale snapshots from unreliable DataChannel
    if (typeof snap.t === 'number' && snap.t < this.lastSnapshotTick) return;
    this.lastSnapshotTick = snap.t ?? this.lastSnapshotTick;

    // 1. Push remote entities into 100 ms Hermite/Slerp interpolation buffers
    if (Array.isArray(snap.pl)) {
      for (let i = 0; i < snap.pl.length; i++) {
        const sp = snap.pl[i];
        if (sp.id === this.localPlayerId) {
          // Prune acknowledged client-side predicted inputs
          const ackSeq = sp.seq || 0;
          if (ackSeq > 0 && this.pendingInputs.length > 0) {
            this.pendingInputs = this.pendingInputs.filter((inp) => inp.seq > ackSeq);
          }
          continue;
        }
        this._pushInterpSample(sp.id, {
          timeMs: receivedAtMs,
          pos: [sp.p[0], sp.p[1], sp.p[2]],
          vel: [sp.v[0], sp.v[1], sp.v[2]],
          yaw: sp.r[0],
          pitch: sp.r[1],
          roll: sp.r[2],
          quat: eulerToQuat(sp.r[0], sp.r[1], sp.r[2]),
          animState: sp.an,
          alive: !!sp.al,
        });
      }
    }

    if (Array.isArray(snap.en)) {
      for (let i = 0; i < snap.en.length; i++) {
        const se = snap.en[i];
        this._pushInterpSample(se.id, {
          timeMs: receivedAtMs,
          pos: [se.p[0], se.p[1], se.p[2]],
          vel: Array.isArray(se.ev) ? [se.ev[0], se.ev[1], se.ev[2]] : [0, 0, 0],
          yaw: se.r[0],
          pitch: se.r[1],
          roll: 0,
          quat: eulerToQuat(se.r[0], se.r[1], 0),
          animState: se.an,
          alive: !!se.al,
        });
      }
    }

    // 2. Apply authoritative snapshot + soft local prediction reconciliation + v3 Dive-Bell/Relic/Elite sync
    const resolvedV3 = v3Snap || snap.v3 || null;
    if (this.matchState) {
      applyWorldSnapshot(this.matchState, snap, this.localPlayerId);
      if (resolvedV3) {
        applyV3TierSnapshot(this.matchState, resolvedV3);
      }
    } else if (resolvedV3) {
      this._pendingV3Snap = resolvedV3;
    }

    if (typeof this.callbacks.onSnapshotApplied === 'function') {
      this.callbacks.onSnapshotApplied(snap, this.matchState);
    }
  }

  _pushInterpSample(entityId, sample) {
    let buf = this.interpBuffers.get(entityId);
    if (!buf) {
      buf = [];
      this.interpBuffers.set(entityId, buf);
    }
    if (buf.length > 0 && sample.timeMs <= buf[buf.length - 1].timeMs) {
      buf[buf.length - 1] = sample;
    } else {
      buf.push(sample);
      if (buf.length > MAX_INTERP_BUFFER) buf.shift();
    }
  }

  /**
   * Sample a smooth 100 ms delayed Cubic Hermite position + Quaternion Slerp orientation
   * for any remote peer or enemy entity at `renderTimeMs`.
   */
  sampleInterpolatedPeer(playerId, renderTimeMs = nowClockMs()) {
    const buf = this.interpBuffers.get(playerId);
    if (!buf || buf.length === 0) return null;

    const targetTime = renderTimeMs - this.interpolationDelayMs;
    if (buf.length === 1 || targetTime <= buf[0].timeMs) {
      const s = buf[0];
      return {
        pos: [...s.pos],
        vel: [...s.vel],
        yaw: s.yaw,
        pitch: s.pitch,
        roll: s.roll,
        quat: [...s.quat],
        animState: s.animState,
        alive: s.alive,
      };
    }

    const latest = buf[buf.length - 1];
    if (targetTime >= latest.timeMs) {
      const dtMs = clamp(targetTime - latest.timeMs, 0, MAX_EXTRAPOLATION_MS);
      const dtSec = dtMs * 0.001;
      const damp = 0.72;
      return {
        pos: [
          latest.pos[0] + latest.vel[0] * dtSec * damp,
          latest.pos[1] + latest.vel[1] * dtSec * damp,
          latest.pos[2] + latest.vel[2] * dtSec * damp,
        ],
        vel: [...latest.vel],
        yaw: latest.yaw,
        pitch: latest.pitch,
        roll: latest.roll,
        quat: [...latest.quat],
        animState: latest.animState,
        alive: latest.alive,
      };
    }

    // Locate bracketing snapshots s0 <= targetTime <= s1
    let idx = buf.length - 2;
    for (let i = buf.length - 2; i >= 0; i--) {
      if (buf[i].timeMs <= targetTime) {
        idx = i;
        break;
      }
    }
    const s0 = buf[idx];
    const s1 = buf[idx + 1];
    const spanMs = Math.max(1, s1.timeMs - s0.timeMs);
    const t = clamp((targetTime - s0.timeMs) / spanMs, 0, 1);
    const dtSec = spanMs * 0.001;

    // Teleport guard: snap if entity respawned > 45m away between snapshots
    const jumpDist = Math.hypot(s1.pos[0] - s0.pos[0], s1.pos[1] - s0.pos[1], s1.pos[2] - s0.pos[2]);
    let pos;
    if (jumpDist > 45.0) {
      pos = [...s1.pos];
    } else {
      pos = [
        cubicHermite(s0.pos[0], s0.vel[0], s1.pos[0], s1.vel[0], t, dtSec),
        cubicHermite(s0.pos[1], s0.vel[1], s1.pos[1], s1.vel[1], t, dtSec),
        cubicHermite(s0.pos[2], s0.vel[2], s1.pos[2], s1.vel[2], t, dtSec),
      ];
    }

    const vel = [
      s0.vel[0] + (s1.vel[0] - s0.vel[0]) * t,
      s0.vel[1] + (s1.vel[1] - s0.vel[1]) * t,
      s0.vel[2] + (s1.vel[2] - s0.vel[2]) * t,
    ];
    const quat = slerpQuat(s0.quat, s1.quat, t);
    const euler = quatToEulerYXZ(quat);

    return {
      pos,
      vel,
      yaw: euler.yaw,
      pitch: euler.pitch,
      roll: euler.roll,
      quat,
      animState: t < 0.5 ? s0.animState : s1.animState,
      alive: t < 0.5 ? s0.alive : s1.alive,
    };
  }

  // -------------------------------------------------------------------------
  // Heartbeat, Disconnect Watchdog, & Status Inspection
  // -------------------------------------------------------------------------

  _startHeartbeatLoop() {
    if (this._heartbeatTimer) clearInterval(this._heartbeatTimer);
    this._heartbeatTimer = setInterval(() => {
      this.tick(nowClockMs());
    }, HEARTBEAT_INTERVAL_MS);
  }

  _promoteAfterHostTimeout(nowMs = nowClockMs(), { reason = 'timeout', allowLobby = false } = {}) {
    if (this.role !== 'client' || !this.connected || (!this.matchState && !allowLobby)) return false;

    // Close stale host RTC channels if present
    if (this._hostReliableConn) {
      try { this._hostReliableConn.close(); } catch (_) {}
      this._hostReliableConn = null;
    }
    if (this._hostUnreliableConn) {
      try { this._hostUnreliableConn.close(); } catch (_) {}
      this._hostUnreliableConn = null;
    }

    this.role = 'host';
    this.lastMigrationReason = reason;
    this._hostPeerId = `${PEER_ID_PREFIX}${this.roomCode}`;
    this.pingMs = 0;
    this._remoteRoster = [];
    this.pendingInputs.length = 0;
    this.interpBuffers.clear();
    this.lastHeartbeatMs = nowMs;
    this.lastSnapshotSentMs = 0;

    // Hand any dropped remote human slots (including old host) seamlessly to deterministic AI
    // while preserving carriedSalvage, relics, augments, boss phases, pings, and world state.
    if (Array.isArray(this.matchState?.players)) {
      for (let i = 0; i < this.matchState.players.length; i++) {
        const p = this.matchState.players[i];
        if (!p) continue;
        if (p.id === this.localPlayerId) {
          p.isHuman = true;
        } else if (p.isHuman) {
          p.isHuman = false;
        }
      }
    }

    this._updateTransportLabel();
    this._emitRoster();
    this._emitStatus();
    if (typeof this.callbacks.onHostMigrated === 'function') {
      this.callbacks.onHostMigrated({
        newHostId: this.localPlayerId,
        roomCode: this.roomCode,
      });
    }
    return true;
  }

  tick(nowMs = nowClockMs()) {
    if (this.role === 'host') {
      if (nowMs - this.lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
        this.lastHeartbeatMs = nowMs;
        for (const [cid, peerInfo] of Array.from(this.peers.entries())) {
          if (nowMs - peerInfo.lastSeenMs > PEER_TIMEOUT_MS) {
            this._removePeer(cid);
          } else {
            this._sendToPeer(peerInfo, { type: 'ping', senderId: this.clientId, sentAt: nowMs }, false);
          }
        }
      }
    } else if (this.role === 'client' && this.connected) {
      if (
        this.matchState &&
        this._lastHostPacketAt > 0 &&
        nowMs - this._lastHostPacketAt > PEER_TIMEOUT_MS
      ) {
        this._promoteAfterHostTimeout(nowMs);
        return;
      }
      if (nowMs - this.lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
        this.lastHeartbeatMs = nowMs;
        this._sendToHost(
          {
            type: 'ping',
            senderId: this.clientId,
            clientId: this.clientId,
            roomCode: this.roomCode,
            playerId: this.localPlayerId,
            frameId: this.localFrameId,
            playerName: this.localPlayerName,
            sentAt: nowMs,
          },
          false
        );
      }
    }
  }

  getRoster() {
    if (this.role === 'client' && Array.isArray(this._remoteRoster) && this._remoteRoster.length > 0) {
      return this._remoteRoster.map((r) => ({
        ...r,
        isLocal: r.playerId === this.localPlayerId,
      }));
    }

    if (this.matchState && Array.isArray(this.matchState.players)) {
      return this.matchState.players.map((p) => {
        const peer = Array.from(this.peers.values()).find((x) => x.playerId === p.id);
        return {
          slotIndex: p.slotIndex,
          playerId: p.id,
          name: p.name,
          frameId: p.frameId,
          team: p.team,
          isHuman: !!p.isHuman,
          isLocal: p.id === this.localPlayerId,
          pingMs: p.id === this.localPlayerId ? 0 : (peer ? peer.pingMs : 0),
          transport: p.id === this.localPlayerId ? this.role : (peer ? peer.transport : 'ai'),
        };
      });
    }

    const list = [
      {
        slotIndex: 0,
        playerId: this.localPlayerId,
        name: this.localPlayerName,
        frameId: this.localFrameId,
        team: 'alpha',
        isHuman: true,
        isLocal: true,
        pingMs: 0,
        transport: this.role,
      },
    ];
    for (const p of this.peers.values()) {
      list.push({
        slotIndex: p.slotIndex,
        playerId: p.playerId,
        name: p.name,
        frameId: p.frameId,
        team: p.team,
        isHuman: true,
        isLocal: false,
        pingMs: p.pingMs,
        transport: p.transport,
      });
    }
    return list.sort((a, b) => a.slotIndex - b.slotIndex);
  }

  getStatus() {
    return {
      role: this.role,
      roomCode: this.roomCode,
      mode: this.mode,
      operationId: this.operationId,
      contractId: this.contractId,
      wingmanMode: this.wingmanMode,
      seed: this.seed,
      connected: this.connected,
      transport: this._transport,
      iceStatus: this._iceStatus,
      lagCompFrames: this.lagCompBuffer.frames.length,
      lastMigrationReason: this.lastMigrationReason,
      peerCount: this.role === 'host' ? this.peers.size + 1 : (this._remoteRoster?.filter((r) => r.isHuman).length || (this.connected ? 2 : 1)),
      pingMs: this.role === 'host' ? 0 : this.pingMs,
      localPlayerId: this.localPlayerId,
      localTeam: this.localTeam,
    };
  }
}
