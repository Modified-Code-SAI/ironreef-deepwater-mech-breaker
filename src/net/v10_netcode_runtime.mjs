// Ironreef v10.0: Zero-CDN Binary Netcode Helpers — 3-Tick Redundant Input Bundles,
// Binary Snapshot Envelope Detection, and Prediction Reconciliation Support.

import {
  IRONREEF_NET_MAGIC,
  MSG_BINARY_INPUT,
  MSG_BINARY_SNAPSHOT,
  decodeBinaryInput,
  decodeBinarySnapshot,
  encodeBinaryInput,
  encodeBinarySnapshot,
} from './binary_codec.mjs';

export function isBinaryIronreefPacket(msg) {
  if (!(msg instanceof ArrayBuffer) && !ArrayBuffer.isView(msg)) return false;
  const buf = msg instanceof ArrayBuffer ? msg : msg.buffer.slice(msg.byteOffset, msg.byteOffset + msg.byteLength);
  if (buf.byteLength < 4) return false;
  const dv = new DataView(buf);
  return dv.getUint16(0, true) === IRONREEF_NET_MAGIC;
}

export function decodeBinaryPacket(msg) {
  const buf = msg instanceof ArrayBuffer ? msg : msg.buffer.slice(msg.byteOffset, msg.byteOffset + msg.byteLength);
  if (buf.byteLength < 4) return null;
  const dv = new DataView(buf);
  if (dv.getUint16(0, true) !== IRONREEF_NET_MAGIC) return null;
  const kind = dv.getUint8(3);
  if (kind === MSG_BINARY_INPUT) {
    const dec = decodeBinaryInput(buf);
    return dec ? { kind: 'input', ...dec } : null;
  }
  if (kind === MSG_BINARY_SNAPSHOT) {
    const snap = decodeBinarySnapshot(buf);
    return snap ? { kind: 'snapshot', snapshot: snap } : null;
  }
  return null;
}

/**
 * Pack up to 3 most recent client inputs (3-tick redundant input bundling) so a single
 * dropped UDP/DataChannel packet never drops an input edge.
 */
export function encodeRedundantInputBundle(history = []) {
  const count = Math.min(3, history.length);
  if (count <= 0) return null;
  if (count === 1) return encodeBinaryInput(history[0].seq, history[0].control);
  const out = new Uint8Array(2 + count * 24);
  out[0] = 0x52; // 'R' redundant bundle header
  out[1] = count;
  for (let i = 0; i < count; i++) {
    const rec = history[history.length - count + i];
    out.set(new Uint8Array(encodeBinaryInput(rec.seq, rec.control)), 2 + i * 24);
  }
  return out.buffer;
}

export function decodeRedundantInputBundle(buf) {
  if (!(buf instanceof ArrayBuffer)) return [];
  const u8 = new Uint8Array(buf);
  if (u8.byteLength >= 26 && u8[0] === 0x52 && u8[1] >= 1 && u8[1] <= 3) {
    const count = u8[1];
    const out = [];
    for (let i = 0; i < count; i++) {
      const off = 2 + i * 24;
      if (off + 24 > buf.byteLength) break;
      const dec = decodeBinaryInput(buf.slice(off, off + 24));
      if (dec) out.push(dec);
    }
    return out;
  }
  const single = decodeBinaryInput(buf);
  return single ? [single] : [];
}

export { encodeBinarySnapshot, decodeBinarySnapshot, encodeBinaryInput, decodeBinaryInput };
