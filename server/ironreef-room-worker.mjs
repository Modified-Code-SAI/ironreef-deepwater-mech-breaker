// Hardened Cloudflare Workers + Durable Objects (partyserver WebSocket Hibernation) Relay v10.0.
// Survives DO Hibernation via serializeAttachment()/storage, enforces byte caps, Origin/room checks,
// duplicate peerId rejection, server-stamped sender framing, ping/pong eviction & webSocketError cleanup.

const MAX_ROOM_SIZE = 4;
const MAX_MSGS_PER_SEC = 90;
const MAX_BINARY_BYTES = 16384;
const MAX_TEXT_BYTES = 131072;
const HEARTBEAT_TIMEOUT_MS = 25000;
const ALARM_INTERVAL_MS = 10000;
const ROOM_RE = /^[A-HJ-NP-Z2-9]{4}$/;
const UTF8_ENCODER = new TextEncoder();

export class IronreefRoomDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.hostPeerId = null;
    this._hostWritten = false;
    this.peerRates = new Map();
    if (typeof state.blockConcurrencyWhile === 'function') {
      state.blockConcurrencyWhile(async () => {
        const stored = (await state.storage?.get?.('hostPeerId')) || null;
        if (!this._hostWritten) this.hostPeerId = stored;
      });
    }
  }

  _originAllowed(request) {
    const allowed = this.env?.ALLOWED_ORIGINS;
    if (!allowed) return true;
    const origin = request.headers.get('Origin') || '';
    const list = String(allowed).split(',').map((s) => s.trim()).filter(Boolean);
    return list.length === 0 || list.includes(origin);
  }

  async _setHost(peerId) {
    this._hostWritten = true;
    this.hostPeerId = peerId || null;
    try {
      if (this.hostPeerId) await this.state.storage?.put?.('hostPeerId', this.hostPeerId);
      else await this.state.storage?.delete?.('hostPeerId');
    } catch (_) {}
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, service: 'ironreef-room-relay-v10', sockets: this.state.getWebSockets().length }), {
        headers: { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' },
      });
    }
    if (!this._originAllowed(request)) {
      return new Response('Forbidden Origin', { status: 403 });
    }

    const peerId = (url.searchParams.get('peer') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || crypto.randomUUID().slice(0, 8);
    const active = this.state.getWebSockets();
    if (active.length >= MAX_ROOM_SIZE) {
      return new Response('Room Full', { status: 429 });
    }
    for (let i = 0; i < active.length; i++) {
      const att = active[i].deserializeAttachment?.() || {};
      const tag = this.state.getTags(active[i])[0];
      if (tag === peerId || att.peerId === peerId) {
        return new Response('Duplicate Peer ID', { status: 409 });
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server, [peerId]);
    server.serializeAttachment?.({ peerId, joinedAt: Date.now(), lastPongAt: Date.now() });
    try {
      const curAlarm = await this.state.storage?.getAlarm?.();
      if (!curAlarm) await this.state.storage?.setAlarm?.(Date.now() + ALARM_INTERVAL_MS);
    } catch (_) {}

    if (!this.hostPeerId) await this._setHost(peerId);
    server.send(JSON.stringify({ t: 'welcome', peerId, hostId: this.hostPeerId, isHost: peerId === this.hostPeerId }));
    this.broadcastJson({ t: 'peer_joined', peerId, hostId: this.hostPeerId }, server);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    const att = ws.deserializeAttachment?.() || {};
    const peerId = att.peerId || this.state.getTags(ws)[0] || 'unknown';
    const isBinary = message instanceof ArrayBuffer || ArrayBuffer.isView(message);
    const byteLen = isBinary ? message.byteLength : UTF8_ENCODER.encode(String(message || '')).byteLength;
    if ((isBinary && byteLen > MAX_BINARY_BYTES) || (!isBinary && byteLen > MAX_TEXT_BYTES)) return;

    const now = Date.now();
    let rate = this.peerRates.get(peerId);
    if (!rate || now - rate.windowStart >= 1000) {
      rate = { count: 0, windowStart: now };
      this.peerRates.set(peerId, rate);
    }
    rate.count += 1;
    if (rate.count > MAX_MSGS_PER_SEC) return;

    if (!isBinary && (message === 'ping' || message === 'pong')) {
      ws.serializeAttachment?.({ ...att, peerId, lastPongAt: now });
      if (message === 'ping') { try { ws.send('pong'); } catch (_) {} }
      return;
    }
    if (!isBinary) {
      try {
        const parsed = JSON.parse(String(message));
        if (parsed?.type === 'heartbeat') ws.serializeAttachment?.({ ...att, peerId, lastPongAt: now });
      } catch (_) {}
    }

    // Server-frame JSON and binary envelopes with authenticated sender peerId so clients cannot spoof host/peer
    let outPayload;
    if (isBinary) {
      const srcU8 = message instanceof ArrayBuffer ? new Uint8Array(message) : new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
      const idBytes = UTF8_ENCODER.encode(peerId).subarray(0, 32);
      const framed = new Uint8Array(4 + idBytes.byteLength + srcU8.byteLength);
      framed[0] = 0x49; framed[1] = 0x52; framed[2] = 0x58; framed[3] = idBytes.byteLength;
      framed.set(idBytes, 4);
      framed.set(srcU8, 4 + idBytes.byteLength);
      outPayload = framed.buffer;
    } else {
      outPayload = JSON.stringify({ from: peerId, raw: String(message) });
    }
    const sockets = this.state.getWebSockets();
    for (let i = 0; i < sockets.length; i++) {
      const target = sockets[i];
      if (target === ws) continue;
      try { target.send(outPayload); } catch (_) {}
    }
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment?.() || {};
    const peerId = att.peerId || this.state.getTags(ws)[0] || '';
    this.peerRates.delete(peerId);
    const remaining = this.state.getWebSockets().filter((s) => s !== ws);
    if (peerId === this.hostPeerId) {
      const nextHost = remaining.length > 0
        ? ((remaining[0].deserializeAttachment?.()?.peerId) || this.state.getTags(remaining[0])[0] || null)
        : null;
      await this._setHost(nextHost);
      if (this.hostPeerId) this.broadcastJson({ t: 'host_promoted', hostId: this.hostPeerId }, null);
    }
    this.broadcastJson({ t: 'peer_left', peerId, hostId: this.hostPeerId }, ws);
  }

  async alarm() {
    const now = Date.now();
    const sockets = this.state.getWebSockets();
    let evicted = 0;
    for (let i = 0; i < sockets.length; i++) {
      const ws = sockets[i];
      const att = ws.deserializeAttachment?.() || {};
      const last = Number(att.lastPongAt || att.joinedAt || 0);
      if (last > 0 && now - last > HEARTBEAT_TIMEOUT_MS) {
        evicted += 1;
        try { ws.close?.(1001, 'heartbeat_timeout'); } catch (_) {}
        await this.webSocketClose(ws);
      }
    }
    const remaining = this.state.getWebSockets();
    if (remaining.length > 0 || (sockets.length > 0 && evicted < sockets.length)) {
      try { await this.state.storage?.setAlarm?.(now + ALARM_INTERVAL_MS); } catch (_) {}
    }
  }

  broadcastJson(obj, skipWs = null) {
    const raw = JSON.stringify(obj);
    const sockets = this.state.getWebSockets();
    for (let i = 0; i < sockets.length; i++) {
      const s = sockets[i];
      if (s === skipWs) continue;
      try { s.send(raw); } catch (_) {}
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const room = (url.searchParams.get('room') || '').toUpperCase().trim();
    if (!room) {
      return new Response(JSON.stringify({ ok: true, worker: 'ironreef-room-worker-v10' }), {
        headers: { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' },
      });
    }
    if (!ROOM_RE.test(room)) {
      return new Response('Invalid Room Code', { status: 400 });
    }
    const id = env.IRONREEF_ROOMS.idFromName(room);
    const stub = env.IRONREEF_ROOMS.get(id);
    return stub.fetch(request);
  },
};
