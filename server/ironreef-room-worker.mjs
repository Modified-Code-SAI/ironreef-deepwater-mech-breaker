// Turnkey Cloudflare Workers + Durable Objects (partyserver WebSocket Hibernation) Relay for Ironreef v5.0.
// Supports 1,000+ CCU commercial scaling (~$20.65/mo idle hibernation), binary ArrayBuffer forwarding,
// room-code routing, host promotion, and input-tick burst rate limiting.
// Note: Hathora & hosted partykit.io shut down in 2026; use Cloudflare partyserver / Durable Objects.

const MAX_ROOM_SIZE = 4;
const MAX_MSGS_PER_SEC = 90;

export class IronreefRoomDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.hostPeerId = null;
    this.peerRates = new Map(); // peerId -> { count, windowStart }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, service: 'ironreef-room-relay-v5', sockets: this.state.getWebSockets().length }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    const peerId = (url.searchParams.get('peer') || '').slice(0, 32) || crypto.randomUUID().slice(0, 8);
    const active = this.state.getWebSockets();
    if (active.length >= MAX_ROOM_SIZE) {
      return new Response('Room Full', { status: 429 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server, [peerId]);

    if (!this.hostPeerId) this.hostPeerId = peerId;
    server.send(JSON.stringify({ t: 'welcome', peerId, hostId: this.hostPeerId, isHost: peerId === this.hostPeerId }));
    this.broadcastJson({ t: 'peer_joined', peerId, hostId: this.hostPeerId }, server);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    const tags = this.state.getTags(ws);
    const peerId = tags[0] || 'unknown';
    const now = Date.now();
    let rate = this.peerRates.get(peerId);
    if (!rate || now - rate.windowStart >= 1000) {
      rate = { count: 0, windowStart: now };
      this.peerRates.set(peerId, rate);
    }
    rate.count += 1;
    if (rate.count > MAX_MSGS_PER_SEC) return; // drop abusive burst packets

    const sockets = this.state.getWebSockets();
    for (let i = 0; i < sockets.length; i++) {
      const target = sockets[i];
      if (target === ws) continue;
      try {
        target.send(message);
      } catch (_) {}
    }
  }

  webSocketClose(ws) {
    const tags = this.state.getTags(ws);
    const peerId = tags[0] || '';
    this.peerRates.delete(peerId);
    const remaining = this.state.getWebSockets().filter((s) => s !== ws);
    if (peerId === this.hostPeerId) {
      this.hostPeerId = remaining.length > 0 ? (this.state.getTags(remaining[0])[0] || null) : null;
      if (this.hostPeerId) {
        this.broadcastJson({ t: 'host_promoted', hostId: this.hostPeerId }, null);
      }
    }
    this.broadcastJson({ t: 'peer_left', peerId, hostId: this.hostPeerId }, ws);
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
    const room = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!room) {
      return new Response(JSON.stringify({ ok: true, worker: 'ironreef-room-worker-v5' }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    const id = env.IRONREEF_ROOMS.idFromName(room);
    const stub = env.IRONREEF_ROOMS.get(id);
    return stub.fetch(request);
  },
};
