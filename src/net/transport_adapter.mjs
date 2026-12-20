// Pluggable Dual-Mode Multiplayer Transport Adapter (v5.0).
//   - Default 'webrtc_p2p': Free zero-setup WebRTC DataChannels + BroadcastChannel fast-path (GitHub Pages)
//   - Optional 'cloud_relay': wss:// Cloudflare partyserver Durable Objects / WebTransport relay (Commercial)

export function resolveTransportConfig(searchStr = '', envRelayUrl = '') {
  const params = new URLSearchParams(searchStr || '');
  const relayUrl = (params.get('relay') || envRelayUrl || '').trim();
  const isSafeRelay = /^wss:\/\//i.test(relayUrl) || /^https:\/\//i.test(relayUrl) || /^ws:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(relayUrl);
  if (relayUrl && isSafeRelay) {
    return {
      mode: 'cloud_relay',
      relayUrl,
      supportsBinary: true,
      supportsWebTransport: typeof globalThis.WebTransport === 'function' && /^https:\/\//i.test(relayUrl),
    };
  }
  return {
    mode: 'webrtc_p2p',
    relayUrl: null,
    supportsBinary: true,
    supportsWebTransport: false,
  };
}

export class TransportAdapter {
  constructor(config = {}) {
    this.config = config.mode ? config : resolveTransportConfig(config.searchStr || '', config.relayUrl || '');
    this._ws = null;
    this._connected = false;
    this._onBinary = null;
    this._onJson = null;
    this._onState = null;
  }

  onBinaryMessage(fn) { this._onBinary = fn; }
  onJsonMessage(fn) { this._onJson = fn; }
  onStateChange(fn) { this._onState = fn; }

  getMode() { return this.config.mode; }
  isConnected() { return this._connected; }

  connectCloudRelay(roomCode, peerId) {
    if (this.config.mode !== 'cloud_relay' || !this.config.relayUrl) return false;
    if (typeof WebSocket !== 'function') return false;
    try {
      const sep = this.config.relayUrl.includes('?') ? '&' : '?';
      const url = `${this.config.relayUrl}${sep}room=${encodeURIComponent(roomCode)}&peer=${encodeURIComponent(peerId)}`;
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        this._connected = true;
        this._onState?.({ connected: true, mode: 'cloud_relay' });
      };
      ws.onmessage = (evt) => {
        if (evt.data instanceof ArrayBuffer) {
          this._onBinary?.(evt.data);
        } else if (typeof evt.data === 'string') {
          try { this._onJson?.(JSON.parse(evt.data)); } catch (_) {}
        }
      };
      ws.onclose = () => {
        this._connected = false;
        this._onState?.({ connected: false, mode: 'cloud_relay' });
      };
      ws.onerror = () => {
        this._connected = false;
      };
      this._ws = ws;
      return true;
    } catch (_) {
      return false;
    }
  }

  sendBinary(arrayBuffer) {
    if (this._ws && this._connected && this._ws.readyState === 1) {
      this._ws.send(arrayBuffer);
      return true;
    }
    return false;
  }

  sendJson(payload) {
    if (this._ws && this._connected && this._ws.readyState === 1) {
      this._ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  close() {
    this._connected = false;
    if (this._ws) {
      try { this._ws.close(); } catch (_) {}
      this._ws = null;
    }
  }
}
