// Zero-GC-friendly Binary Wire Codec for Ironreef v5.0 (ArrayBuffer + DataView).
// Protocol: Magic 0x4952 ('IR'), version 5. Supports 24-byte client inputs and compact binary
// snapshots with mm/cm/mrad quantization (~55-75% smaller than JSON with 100% lossless metadata tail).

export const IRONREEF_NET_MAGIC = 0x4952;
export const IRONREEF_NET_PROTO = 5;
export const MSG_BINARY_SNAPSHOT = 0x01;
export const MSG_BINARY_INPUT = 0x02;
export const MSG_LOBBY_CONTROL = 0x03;

const TEXT_ENC = new TextEncoder();
const TEXT_DEC = new TextDecoder();

const FRAMES = ['breaker', 'goliath', 'specter'];
const ENEMY_ARCH = ['manta_drone', 'dredge_walker', 'siren_angler', 'leech_swarmer', 'shield_tender', 'charybdis_leviathan', 'kraken_core'];
const STATUSES = ['active', 'victory', 'defeat'];
const WINNERS = [null, 'alpha', 'bravo', 'wild'];
const MODES = ['coop_pve', 'pvpve_2v2'];
const WINGMEN = ['solo', 'escort_1', 'escort_2'];

const clampI16 = (v) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v | 0);
const clampU16 = (v) => (v < 0 ? 0 : v > 65535 ? 65535 : v | 0);
const clampU8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const clampI32 = (v) => (v < -2147483648 ? -2147483648 : v > 2147483647 ? 2147483647 : v | 0);

/**
 * Encode client control state into an exact 24-byte ArrayBuffer frame.
 */
export function encodeBinaryInput(seq, input = {}) {
  const buf = new ArrayBuffer(24);
  const dv = new DataView(buf);
  dv.setUint16(0, IRONREEF_NET_MAGIC, true);
  dv.setUint8(2, IRONREEF_NET_PROTO);
  dv.setUint8(3, MSG_BINARY_INPUT);
  dv.setUint32(4, seq >>> 0, true);

  let flags = 0;
  if (input.firePrimary) flags |= 1 << 0;
  if (input.fireHarpoon) flags |= 1 << 1;
  if (input.reelIn) flags |= 1 << 2;
  if (input.boost) flags |= 1 << 3;
  if (input.parry) flags |= 1 << 4;
  if (input.fireSonar) flags |= 1 << 5;
  if (input.fireTorpedo) flags |= 1 << 6;
  if (input.overdrive) flags |= 1 << 7;
  if (input.magLock) flags |= 1 << 8;
  if (input.interactBeacon) flags |= 1 << 9;
  if (input.releaseTether) flags |= 1 << 10;
  if (input.toggleFloodlight) flags |= 1 << 11;
  if (input.steamVent) flags |= 1 << 12;
  if (input.hydroLaunch) flags |= 1 << 13;
  if (input.contextualMagLock) flags |= 1 << 14;
  if (input.ping) flags |= 1 << 15;
  dv.setUint16(8, flags, true);

  dv.setInt16(10, clampI16(Math.round((Number(input.surge) || 0) * 1000)), true);
  dv.setInt16(12, clampI16(Math.round((Number(input.strafe) || 0) * 1000)), true);
  dv.setInt16(14, clampI16(Math.round((Number(input.heave) || 0) * 1000)), true);
  dv.setInt16(16, clampI16(Math.round((Number(input.yawDelta) || 0) * 1000)), true);
  dv.setInt16(18, clampI16(Math.round((Number(input.pitchDelta) || 0) * 1000)), true);
  dv.setInt16(20, clampI16(Math.round((Number(input.yawDirectDelta) || 0) * 1000)), true);
  dv.setInt16(22, clampI16(Math.round((Number(input.pitchDirectDelta) || 0) * 1000)), true);
  return buf;
}

export function decodeBinaryInput(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 24) return null;
  const dv = new DataView(arrayBuffer);
  if (dv.getUint16(0, true) !== IRONREEF_NET_MAGIC || dv.getUint8(3) !== MSG_BINARY_INPUT) return null;
  const flags = dv.getUint16(8, true);
  return {
    proto: dv.getUint8(2),
    seq: dv.getUint32(4, true),
    input: {
      firePrimary: !!(flags & (1 << 0)),
      fireHarpoon: !!(flags & (1 << 1)),
      reelIn: !!(flags & (1 << 2)),
      boost: !!(flags & (1 << 3)),
      parry: !!(flags & (1 << 4)),
      fireSonar: !!(flags & (1 << 5)),
      fireTorpedo: !!(flags & (1 << 6)),
      overdrive: !!(flags & (1 << 7)),
      magLock: !!(flags & (1 << 8)),
      interactBeacon: !!(flags & (1 << 9)),
      releaseTether: !!(flags & (1 << 10)),
      toggleFloodlight: !!(flags & (1 << 11)),
      steamVent: !!(flags & (1 << 12)),
      hydroLaunch: !!(flags & (1 << 13)),
      contextualMagLock: !!(flags & (1 << 14)),
      hasPing: !!(flags & (1 << 15)),
      surge: dv.getInt16(10, true) / 1000,
      strafe: dv.getInt16(12, true) / 1000,
      heave: dv.getInt16(14, true) / 1000,
      yawDelta: dv.getInt16(16, true) / 1000,
      pitchDelta: dv.getInt16(18, true) / 1000,
      yawDirectDelta: dv.getInt16(20, true) / 1000,
      pitchDirectDelta: dv.getInt16(22, true) / 1000,
    },
  };
}

function encodeMetaExtras(snap, players, enemies) {
  const plExtra = [];
  let hasPlExtra = false;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const ex = {};
    if (p.nm) ex.n = p.nm;
    if (p.an && p.an !== 'idle') ex.a = p.an;
    if (p.rb) ex.r = p.rb;
    if (Array.isArray(p.au) && p.au.length) ex.u = p.au;
    if (Array.isArray(p.sy) && p.sy.length) ex.y = p.sy;
    if (p.ad) ex.d = p.ad;
    if (p.pb) ex.b = p.pb;
    if (Array.isArray(p.cr) && p.cr.length) ex.c = p.cr;
    if (Object.keys(ex).length) { hasPlExtra = true; plExtra.push([i, ex]); }
  }
  const enExtra = [];
  let hasEnExtra = false;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const ex = {};
    if (e.an && e.an !== 'idle') ex.a = e.an;
    if (e.tg) ex.t = e.tg;
    if (e.em) ex.m = e.em;
    if (e.td) ex.d = e.td;
    if (e.lt) ex.l = e.lt;
    if (e.vx) ex.v = e.vx;
    if (e.la) ex.la = e.la;
    if (e.lz) ex.lz = e.lz;
    if (Array.isArray(e.wn)) ex.wn = e.wn;
    if (Array.isArray(e.py)) ex.py = e.py;
    if (Array.isArray(e.ev)) ex.ev = e.ev;
    if (Object.keys(ex).length) { hasEnExtra = true; enExtra.push([i, ex]); }
  }
  const meta = {};
  if (snap.op) meta.op = snap.op;
  if (snap.ct) meta.ct = snap.ct;
  if (hasPlExtra) meta.pe = plExtra;
  if (hasEnExtra) meta.ee = enExtra;
  if (snap.vl?.length) meta.vl = snap.vl.map((v) => [v.id, v.p, v.sv, v.wp, v.cl]);
  if (snap.ex?.length) meta.ex = snap.ex.map((x) => [x.id, x.p, x.st, x.tm, x.pr, x.du]);
  if (snap.mn?.length) meta.mn = snap.mn.map((m) => [m.id, m.p, m.al, m.tr, m.at]);
  if (snap.dr?.length) meta.dr = snap.dr.map((d) => [d.id, d.p, d.v]);
  if (snap.rl?.length) meta.rl = snap.rl.map((r) => [r.id, r.t, r.p, r.c]);
  if (snap.sb?.length) meta.sb = snap.sb.map((s) => [s.id, s.cx, s.p, s.sp, s.sc]);
  if (snap.pg?.length) meta.pg = snap.pg.map((g) => [g.id, g.ty, g.tm, g.ow, g.p, g.ag]);
  if (snap.dl?.length) meta.dl = snap.dl;
  if (snap.v3t) meta.v3t = snap.v3t;
  if (snap.v4c) meta.v4c = snap.v4c;
  if (snap.v5e) meta.v5e = snap.v5e;
  return Object.keys(meta).length ? TEXT_ENC.encode(JSON.stringify(meta)) : null;
}

export function encodeBinarySnapshot(snap) {
  const players = Array.isArray(snap?.pl) ? snap.pl : [];
  const enemies = Array.isArray(snap?.en) ? snap.en : [];
  const plIdBytes = players.map((p) => TEXT_ENC.encode(String(p.id || '')));
  const enIdBytes = enemies.map((e) => TEXT_ENC.encode(String(e.id || '')));
  const metaBytes = encodeMetaExtras(snap, players, enemies);

  let size = 36 + (metaBytes ? 4 + metaBytes.byteLength : 0);
  for (let i = 0; i < players.length; i++) size += 1 + plIdBytes[i].byteLength + 44;
  for (let i = 0; i < enemies.length; i++) size += 1 + enIdBytes[i].byteLength + 22;

  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  dv.setUint16(0, IRONREEF_NET_MAGIC, true);
  dv.setUint8(2, IRONREEF_NET_PROTO);
  dv.setUint8(3, MSG_BINARY_SNAPSHOT);
  dv.setUint32(4, (snap.t || 0) >>> 0, true);
  dv.setUint32(8, Math.round((snap.s || 0) * 1000) >>> 0, true);
  dv.setUint32(12, (snap.sd || 0) >>> 0, true);
  dv.setUint32(16, (snap.sc?.[0] || 0) >>> 0, true);
  dv.setUint32(20, (snap.sc?.[1] || 0) >>> 0, true);
  dv.setUint8(24, (clampU8(snap.rf?.[0] ?? 3) & 0x0f) | ((clampU8(snap.rf?.[1] ?? 3) & 0x0f) << 4));
  const stIdx = Math.max(0, STATUSES.indexOf(snap.st || 'active'));
  const wIdx = Math.max(0, WINNERS.indexOf(snap.w ?? null));
  const mIdx = Math.max(0, MODES.indexOf(snap.m || 'coop_pve'));
  const wmIdx = Math.max(0, WINGMEN.indexOf(snap.wm || 'solo'));
  dv.setUint8(25, (stIdx & 3) | ((wIdx & 3) << 2) | ((mIdx & 3) << 4) | ((wmIdx & 3) << 6));
  dv.setUint8(26, (clampU8(snap.tt || 1) & 0x0f) | ((clampU8(snap.es || 1) & 0x0f) << 4));
  dv.setUint8(27, clampU8(Math.round((snap.sm || 0) * 100)));
  dv.setUint16(28, clampU16(players.length), true);
  dv.setUint16(30, clampU16(enemies.length), true);
  dv.setUint32(32, metaBytes ? metaBytes.byteLength >>> 0 : 0, true);

  let off = 36;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const idb = plIdBytes[i];
    dv.setUint8(off++, clampU8(idb.byteLength));
    u8.set(idb, off); off += idb.byteLength;
    const fIdx = Math.max(0, FRAMES.indexOf(p.fr || 'breaker'));
    const pFlags = (fIdx & 3) | (p.tm === 'bravo' ? 4 : 0) | (p.hu ? 8 : 0) | (p.al ? 16 : 0) | (p.fl ? 32 : 0) | (p.ml ? 64 : 0);
    dv.setUint8(off++, pFlags);
    dv.setInt32(off, clampI32(Math.round((p.p?.[0] || 0) * 1000)), true); off += 4;
    dv.setInt32(off, clampI32(Math.round((p.p?.[1] || 0) * 1000)), true); off += 4;
    dv.setInt32(off, clampI32(Math.round((p.p?.[2] || 0) * 1000)), true); off += 4;
    dv.setInt16(off, clampI16(Math.round((p.v?.[0] || 0) * 100)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((p.v?.[1] || 0) * 100)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((p.v?.[2] || 0) * 100)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((p.r?.[0] || 0) * 1000)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((p.r?.[1] || 0) * 1000)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((p.r?.[2] || 0) * 1000)), true); off += 2;
    dv.setUint16(off, clampU16(p.hp || 0), true); off += 2;
    dv.setUint16(off, clampU16(p.cp || 0), true); off += 2;
    dv.setUint8(off++, clampU8(p.rs || 0));
    dv.setUint16(off, clampU16(Math.round((p.sg || 0) * 100)), true); off += 2;
    dv.setUint32(off, clampI32(Math.round(p.cg || 0)) >>> 0, true); off += 4;
    dv.setUint8(off++, clampU8(p.od?.[0] || 0));
    dv.setUint16(off, clampU16(Math.round((p.od?.[1] || 0) * 100)), true); off += 2;
    dv.setUint8(off++, clampU8(p.cs || 0));
    dv.setUint8(off++, clampU8(Math.round((p.pf || 0) * 100)));
    dv.setUint8(off++, clampU8(Math.round((p.hf || 0) * 100)));
    dv.setUint16(off, (p.seq || 0) & 0xffff, true); off += 2;
  }

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const idb = enIdBytes[i];
    dv.setUint8(off++, clampU8(idb.byteLength));
    u8.set(idb, off); off += idb.byteLength;
    const arIdx = Math.max(0, ENEMY_ARCH.indexOf(e.ar || 'manta_drone'));
    const eFlags = (arIdx & 7) | (e.al ? 8 : 0) | (e.el ? 16 : 0) | ((Math.min(3, e.ph || 0) & 3) << 5) | (e.ce ? 128 : 0);
    dv.setUint8(off++, eFlags);
    dv.setInt32(off, clampI32(Math.round((e.p?.[0] || 0) * 1000)), true); off += 4;
    dv.setInt32(off, clampI32(Math.round((e.p?.[1] || 0) * 1000)), true); off += 4;
    dv.setInt32(off, clampI32(Math.round((e.p?.[2] || 0) * 1000)), true); off += 4;
    dv.setInt16(off, clampI16(Math.round((e.r?.[0] || 0) * 1000)), true); off += 2;
    dv.setInt16(off, clampI16(Math.round((e.r?.[1] || 0) * 1000)), true); off += 2;
    dv.setUint16(off, clampU16(e.hp || 0), true); off += 2;
    dv.setUint8(off++, clampU8(e.rs || 0));
    dv.setUint16(off, clampU16(Math.round((e.sg || 0) * 100)), true); off += 2;
  }

  if (metaBytes) {
    dv.setUint32(off, metaBytes.byteLength >>> 0, true); off += 4;
    u8.set(metaBytes, off);
  }
  return buf;
}

export function decodeBinarySnapshot(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength < 36) return null;
  const dv = new DataView(arrayBuffer);
  const u8 = new Uint8Array(arrayBuffer);
  if (dv.getUint16(0, true) !== IRONREEF_NET_MAGIC || dv.getUint8(3) !== MSG_BINARY_SNAPSHOT) return null;

  const rf = dv.getUint8(24);
  const statusBits = dv.getUint8(25);
  const tierBits = dv.getUint8(26);
  const plCount = dv.getUint16(28, true);
  const enCount = dv.getUint16(30, true);
  const metaLen = dv.getUint32(32, true);

  let off = 36;
  const pl = [];
  for (let i = 0; i < plCount; i++) {
    const idLen = dv.getUint8(off++);
    const id = TEXT_DEC.decode(u8.subarray(off, off + idLen)); off += idLen;
    const f = dv.getUint8(off++);
    const px = dv.getInt32(off, true) / 1000, py = dv.getInt32(off + 4, true) / 1000, pz = dv.getInt32(off + 8, true) / 1000;
    const vx = dv.getInt16(off + 12, true) / 100, vy = dv.getInt16(off + 14, true) / 100, vz = dv.getInt16(off + 16, true) / 100;
    const yaw = dv.getInt16(off + 18, true) / 1000, pitch = dv.getInt16(off + 20, true) / 1000, roll = dv.getInt16(off + 22, true) / 1000;
    const hp = dv.getUint16(off + 24, true), cp = dv.getUint16(off + 26, true);
    const rs = dv.getUint8(off + 28), sg = dv.getUint16(off + 29, true) / 100;
    const cg = dv.getUint32(off + 31, true), odChg = dv.getUint8(off + 35), odT = dv.getUint16(off + 36, true) / 100;
    const cs = dv.getUint8(off + 38), pf = dv.getUint8(off + 39) / 100, hf = dv.getUint8(off + 40) / 100;
    const seq = dv.getUint16(off + 41, true);
    off += 43;
    pl.push({
      id, nm: id, fr: FRAMES[f & 3] || 'breaker', tm: (f & 4) ? 'bravo' : 'alpha',
      hu: (f & 8) ? 1 : 0, al: (f & 16) ? 1 : 0, fl: (f & 32) ? 1 : 0, ml: (f & 64) ? 1 : 0,
      p: [px, py, pz], v: [vx, vy, vz], r: [yaw, pitch, roll],
      hp, cp, rs, sg, cg, rb: 0, od: [odChg, odT], au: [], sy: [], ad: null, pb: null, cs, cr: [],
      an: 'idle', pf, hf, seq,
    });
  }

  const en = [];
  for (let i = 0; i < enCount; i++) {
    const idLen = dv.getUint8(off++);
    const id = TEXT_DEC.decode(u8.subarray(off, off + idLen)); off += idLen;
    const f = dv.getUint8(off++);
    const px = dv.getInt32(off, true) / 1000, py = dv.getInt32(off + 4, true) / 1000, pz = dv.getInt32(off + 8, true) / 1000;
    const yaw = dv.getInt16(off + 12, true) / 1000, pitch = dv.getInt16(off + 14, true) / 1000;
    const hp = dv.getUint16(off + 16, true), rs = dv.getUint8(off + 18), sg = dv.getUint16(off + 19, true) / 100;
    off += 21;
    const item = { id, ar: ENEMY_ARCH[f & 7] || 'manta_drone', al: (f & 8) ? 1 : 0, el: (f & 16) ? 1 : 0, p: [px, py, pz], r: [yaw, pitch], hp, rs, sg, an: 'idle' };
    const ph = (f >> 5) & 3;
    if (ph > 0) item.ph = ph;
    if (f & 128) item.ce = 1;
    en.push(item);
  }

  const snap = {
    t: dv.getUint32(4, true),
    s: dv.getUint32(8, true) / 1000,
    sd: dv.getUint32(12, true),
    sc: [dv.getUint32(16, true), dv.getUint32(20, true)],
    rf: [rf & 0x0f, (rf >> 4) & 0x0f],
    st: STATUSES[statusBits & 3] || 'active',
    w: WINNERS[(statusBits >> 2) & 3] ?? null,
    m: MODES[(statusBits >> 4) & 3] || 'coop_pve',
    wm: WINGMEN[(statusBits >> 6) & 3] || 'solo',
    tt: tierBits & 0x0f,
    es: (tierBits >> 4) & 0x0f,
    sm: dv.getUint8(27) / 100,
    op: null, ct: null, pl, en, vl: [], ex: [], mn: [], dr: [], rl: [], sb: [], pg: [], dl: [], v3t: null, v4c: null, v5e: null,
  };

  if (metaLen > 0 && off + 4 <= arrayBuffer.byteLength) {
    const ml = dv.getUint32(off, true); off += 4;
    if (off + ml > arrayBuffer.byteLength) return snap;
    let meta = null;
    try { meta = JSON.parse(TEXT_DEC.decode(u8.subarray(off, off + ml))); } catch (_) { return snap; }
    if (!meta || typeof meta !== 'object') return snap;
    if (meta.op) snap.op = meta.op; if (meta.ct) snap.ct = meta.ct;
    if (Array.isArray(meta.pe)) for (const [idx, ex] of meta.pe) {
      const p = snap.pl[idx]; if (!p) continue;
      if (ex.n) p.nm = ex.n; if (ex.a) p.an = ex.a; if (ex.r) p.rb = ex.r; if (ex.u) p.au = ex.u;
      if (ex.y) p.sy = ex.y; if (ex.d) p.ad = ex.d; if (ex.b) p.pb = ex.b; if (ex.c) p.cr = ex.c;
    }
    if (Array.isArray(meta.ee)) for (const [idx, ex] of meta.ee) {
      const e = snap.en[idx]; if (!e) continue;
      if (ex.a) e.an = ex.a; if (ex.t) e.tg = ex.t; if (ex.m) e.em = ex.m; if (ex.d) e.td = ex.d;
      if (ex.l) e.lt = ex.l; if (ex.v) e.vx = ex.v; if (ex.la) e.la = ex.la; if (ex.lz) e.lz = ex.lz;
      if (ex.wn) e.wn = ex.wn; if (ex.py) e.py = ex.py; if (ex.ev) e.ev = ex.ev;
    }
    if (meta.vl) snap.vl = meta.vl.map(([id, p, sv, wp, cl]) => ({ id, p, sv, wp, cl }));
    if (meta.ex) snap.ex = meta.ex.map(([id, p, st, tm, pr, du]) => ({ id, p, st, tm, pr, du }));
    if (meta.mn) snap.mn = meta.mn.map(([id, p, al, tr, at]) => ({ id, p, al, tr, at }));
    if (meta.dr) snap.dr = meta.dr.map(([id, p, v]) => ({ id, p, v }));
    if (meta.rl) snap.rl = meta.rl.map(([id, t, p, c]) => ({ id, t, p, c }));
    if (meta.sb) snap.sb = meta.sb.map(([id, cx, p, sp, sc]) => ({ id, cx, p, sp, sc }));
    if (meta.pg) snap.pg = meta.pg.map(([id, ty, tm, ow, p, ag]) => ({ id, ty, tm, ow, p, ag }));
    if (meta.dl) snap.dl = meta.dl; if (meta.v3t) snap.v3t = meta.v3t; if (meta.v4c) snap.v4c = meta.v4c; if (meta.v5e) snap.v5e = meta.v5e;
  }
  return snap;
}
