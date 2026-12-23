// Ironreef v10.0: Comprehensive Non-Visual AAA Certification Unit Tests
// Verifies Saves, AI Director/Tokens, Combat Polish, Economy/Pity/World Tiers,
// Binary Netcode (24-byte input + enemy velocity), Focus/Subtitles, Security & LOC locks.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildPortableExportPayload,
  readAtomicEnvelope,
  writeAtomicEnvelope,
} from '../src/sim/v10_save_manager.mjs';
import {
  applyBoidsSeparationAndAvoidance,
  createAttackTokenPool,
  createEncounterDirectorState,
  shouldFreezeTelegraphAim,
  stepAttackTokenPool,
  stepEncounterDirector,
  tryAcquireAttackToken,
} from '../src/sim/v10_ai_director.mjs';
import {
  checkCharybdisChargeBite,
  checkKrakenTiltedLaserHit,
  computeCappedDamageMultiplier,
  escalateEntityPoise,
  getEffectiveHitRadius,
} from '../src/sim/v10_combat_and_boss_polish.mjs';
import {
  advanceWorldTier,
  computePolynomialUpgradeCost,
  computeTagSetBonuses,
  evaluateReactiveBark,
  getHardSinkCost,
  purchaseHardSink,
  resetBarkCooldowns,
  rollAugmentDraftV10,
  simulateEconomyMonteCarlo,
} from '../src/sim/v10_economy_and_endgame.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { IronreefRoomDurableObject } from '../server/ironreef-room-worker.mjs';
import { RoomNetcodeManager } from '../src/net/room_netcode.mjs';
import { escapeHtml } from '../src/ui/v8_story_journal.mjs';
import { loadV8OdysseySave, saveV8OdysseySave } from '../src/app/v8_runtime_bridge.mjs';
import { FIELD_AUGMENTS, FIELD_AUGMENT_IDS } from '../src/sim/v2_augments.mjs';
import { mulberry32 } from '../src/sim/prng.mjs';
import { encodeBinaryInput, decodeBinaryInput, encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/binary_codec.mjs';
import { decodeRedundantInputBundle, encodeRedundantInputBundle } from '../src/net/v10_netcode_runtime.mjs';
import { ModalFocusStack, paginateSubtitleLines, wrapSubtitleLines } from '../src/ui/v10_focus_and_gamepad_nav.mjs';
import { DEFAULT_KEYBINDS } from '../src/app/keybinds.mjs';
import { getActionGlyph } from '../src/ui/panels/v5_accessibility_and_input_glyphs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

test('V10-01. All v10_*.mjs modules stay strictly <= 350 LOC and zero DOM in sim/', () => {
  const walk = (d, out = []) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (e.isFile() && /^v10_.*\.mjs$/.test(e.name)) out.push(p);
    }
    return out;
  };
  const files = walk(path.join(ROOT, 'src'));
  assert.ok(files.length >= 6, `Expected >= 6 v10 modules, found ${files.length}`);
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const loc = src.split(/\r?\n/).length;
    assert.ok(loc <= 350, `${path.relative(ROOT, f)} exceeds 350 LOC (${loc})`);
    if (f.includes(`${path.sep}sim${path.sep}`)) {
      assert.equal(/\b(document|window|Math\.random)\b|from\s+['"]three['"]/.test(src), false, `Forbidden DOM/Three/Math.random in ${f}`);
    }
  }
});

test('V10-02. Atomic CRC32 save envelope classifies ok/empty/damaged/newer cleanly', () => {
  const ls = makeMemStorage();
  assert.equal(readAtomicEnvelope(ls, 'k').status, 'empty');
  assert.equal(writeAtomicEnvelope(ls, 'k', { salvageBank: 900, nanVal: NaN, infVal: Infinity }), true);
  const ok = readAtomicEnvelope(ls, 'k');
  assert.equal(ok.status, 'ok');
  assert.equal(ok.data.salvageBank, 900);
  ls.setItem('k', ls.getItem('k').replace('900', '901'));
  assert.equal(readAtomicEnvelope(ls, 'k').status, 'damaged');
  const exportJson = JSON.parse(buildPortableExportPayload({ salvageBank: 500 }, { completedMissionIds: ['m1_first_light'] }));
  assert.equal(exportJson.app, 'ironreef');
  assert.equal(exportJson.v, 5);
  assert.equal(typeof exportJson.crc32, 'string');
  assert.ok(exportJson.crc32.length === 8);
});

test('V10-03. AI Attack Token Pool enforces 2 melee + 2 ranged cap & elite cost 2', () => {
  const pool = createAttackTokenPool(2, 2);
  assert.equal(tryAcquireAttackToken(pool, 'm1', 'melee'), true);
  assert.equal(tryAcquireAttackToken(pool, 'm2', 'melee'), true);
  assert.equal(tryAcquireAttackToken(pool, 'm3', 'melee'), false);
  stepAttackTokenPool(pool, 3.6);
  assert.equal(tryAcquireAttackToken(pool, 'e1', 'melee', { isElite: true }), true);
  assert.equal(tryAcquireAttackToken(pool, 'm4', 'melee'), false);

  const dir = createEncounterDirectorState();
  for (let i = 0; i < 60; i++) stepEncounterDirector(dir, { threatMult: 1.2 }, 1.2, 0.5);
  assert.ok(['SUSTAIN_PEAK', 'PEAK_FADE', 'RELAX', 'BUILD_UP'].includes(dir.phase));
  assert.equal(shouldFreezeTelegraphAim(0.18, 0.7), true);
  assert.equal(shouldFreezeTelegraphAim(0.50, 0.7), false);

  const a = { alive: true, pos: [0, -20, 0], vel: [0, 0, 0], radiusM: 2 };
  const b = { alive: true, pos: [1, -20, 0], vel: [0, 0, 0], radiusM: 2 };
  const out = applyBoidsSeparationAndAvoidance(a, [a, b], null, 1 / 60);
  assert.ok(out[0] < 0, 'Boids separation must push overlapping actors apart');
});

test('V10-04. Combat polish: hitbox asymmetry, poise escalation, capped buckets & boss anti-cheese', () => {
  assert.ok(getEffectiveHitRadius({ kind: 'player', team: 'alpha', radiusM: 2.0 }, 'wild') < 2.0);
  assert.ok(getEffectiveHitRadius({ kind: 'enemy', team: 'wild', radiusM: 2.0 }, 'alpha') > 2.0);

  const boss = { kind: 'enemy', archetype: 'kraken_core', isElite: true, alive: true, pos: [0, -100, 0], radiusM: 6, maxResonance: 100, laserActiveTimer: 2, laserAngle: 0, phase: 3 };
  escalateEntityPoise(boss);
  assert.equal(boss.maxResonance, 125);
  for (let i = 0; i < 6; i++) escalateEntityPoise(boss);
  assert.equal(boss.maxResonance, 200);

  const mult = computeCappedDamageMultiplier({ additivePrimaryBonus: 0.4, winchBonus: 0.2, curseBonus: 0.9, overdriveMult: 1.4, directCoreMult: 2.2, flankOrWeakMult: 1.35 });
  assert.ok(Number.isFinite(mult) && mult > 1 && mult < 30);

  assert.equal(checkKrakenTiltedLaserHit(boss, [30, 0 - 100 + Math.sin(0) * 0.21 * 30, 0], 1.65), true);
  assert.equal(checkKrakenTiltedLaserHit(boss, [30, -70, 0], 1.65), false);

  const chary = { alive: true, animState: 'charge', pos: [0, -200, 0], radiusM: 8.5, phase: 3 };
  const player = { alive: true, pos: [7, -200, 0], radiusM: 1.65 };
  const bite = checkCharybdisChargeBite(chary, player, 1 / 60);
  assert.equal(bite?.damage, 68);
  assert.equal(checkCharybdisChargeBite(chary, player, 1 / 60), null, 'Bite must obey cooldown');
});

test('V10-05. Polynomial economy, hard sinks, Monte Carlo, PRD/pity & World Tiers I-IV', () => {
  const c0 = computePolynomialUpgradeCost(220, 0);
  const c1 = computePolynomialUpgradeCost(220, 1);
  const c2 = computePolynomialUpgradeCost(220, 2);
  const c3 = computePolynomialUpgradeCost(220, 3);
  assert.ok(c0 < c1 && c1 < c2 && c2 < c3);

  const mc = simulateEconomyMonteCarlo(120, 42);
  assert.equal(mc.softCapWarning, false);

  const prof = { salvageBank: 5000 };
  assert.equal(purchaseHardSink(prof, 'REPAIR_KIT_PACK').ok, true);
  assert.equal(prof.sinkInventory.repairKits, 2);
  assert.equal(purchaseHardSink(prof, 'WEAPON_OVERCLOCK_TIER').ok, true);
  assert.equal(prof.sinkInventory.overclockTier, 1);

  const rng = mulberry32(99);
  const p = { augments: [], _draftCount: 2, _relicPityMisses: 2, depthM: 25 };
  const draft = rollAugmentDraftV10(rng, p, FIELD_AUGMENTS, FIELD_AUGMENT_IDS, { depthM: 25, count: 3 });
  assert.equal(draft.some((d) => d.rarity === 'relic'), true, 'Draft #3 must guarantee at least 1 Relic card');

  const tags = computeTagSetBonuses(['sonar_echo_baffles', 'singularity_prism_lens'], FIELD_AUGMENTS);
  assert.equal(tags.activeTags2pc.includes('sonar'), true);

  assert.equal(advanceWorldTier(1, false), 1);
  assert.equal(advanceWorldTier(1, true), 2);
  assert.equal(advanceWorldTier(4, true), 4);

  resetBarkCooldowns();
  assert.ok(evaluateReactiveBark('low_hull', 10));
  assert.equal(evaluateReactiveBark('low_hull', 15), null);
  assert.ok(evaluateReactiveBark('low_hull', 35));
});

test('V10-06. Exact 24-byte binary input packs v8 flags & redundant 3-tick bundles round-trip', () => {
  const buf = encodeBinaryInput(42, { firePrimary: true, steamVent: true, hydroLaunch: true, contextualMagLock: true, ping: { type: 'attack' }, surge: 0.75 });
  assert.equal(buf.byteLength, 24);
  const dec = decodeBinaryInput(buf);
  assert.equal(dec.seq, 42);
  assert.equal(dec.input.steamVent, true);
  assert.equal(dec.input.hydroLaunch, true);
  assert.equal(dec.input.contextualMagLock, true);
  assert.equal(dec.input.hasPing, true);
  assert.ok(Math.abs(dec.input.surge - 0.75) < 0.002);

  const bundle = encodeRedundantInputBundle([
    { seq: 1, control: { surge: 0.2 } },
    { seq: 2, control: { surge: 0.5 } },
    { seq: 3, control: { surge: 0.9, steamVent: true } },
  ]);
  const list = decodeRedundantInputBundle(bundle);
  assert.equal(list.length, 3);
  assert.equal(list[2].input.steamVent, true);

  const snapBuf = encodeBinarySnapshot({
    t: 120, s: 2.0, sd: 1337, sc: [100, 0], rf: [3, 3], st: 'active', w: null, m: 'coop_pve', wm: 'solo',
    pl: [{ id: 'p1', fr: 'breaker', tm: 'alpha', hu: 1, al: 1, p: [0, -20, 0], v: [1, 0, -2], r: [0, 0, 0], hp: 500, cp: 80 }],
    en: [{ id: 'e1', ar: 'manta_drone', al: 1, p: [10, -20, -30], r: [0, 0], hp: 100, ev: [2.5, 0, -1.2] }],
  });
  const snapDec = decodeBinarySnapshot(snapBuf);
  assert.deepEqual(snapDec.en[0].ev, [2.5, 0, -1.2]);
});

test('V10-07. Zero external CDN imports, keybind parity, XAG subtitle wrap & security headers', () => {
  const netSrc = fs.readFileSync(path.join(ROOT, 'src/net/room_netcode.mjs'), 'utf8');
  assert.equal(netSrc.includes('esm.sh'), false, 'External CDN import esm.sh must be removed');

  assert.ok(DEFAULT_KEYBINDS.releaseTether && DEFAULT_KEYBINDS.releaseTether !== DEFAULT_KEYBINDS.steamVent);
  assert.equal(getActionGlyph('parry', 'xbox'), 'LB+RB');
  assert.equal(getActionGlyph('overdrive', 'dualsense'), 'R3');

  const lines = wrapSubtitleLines('Welcome back to the shelf diver Carrier IX went dark seventy two hours ago and we need sonar', 40, 2);
  assert.ok(lines.length <= 2 && lines.every((l) => l.length <= 40));

  const headers = fs.readFileSync(path.join(ROOT, 'public/_headers'), 'utf8');
  assert.ok(headers.includes('X-Content-Type-Options: nosniff'));
  assert.ok(headers.includes('Referrer-Policy: no-referrer'));
  assert.ok(headers.includes('Content-Security-Policy:'));

  const workerSrc = fs.readFileSync(path.join(ROOT, 'server/ironreef-room-worker.mjs'), 'utf8');
  assert.ok(workerSrc.includes('serializeAttachment') && workerSrc.includes('webSocketError') && workerSrc.includes('MAX_BINARY_BYTES'));
  assert.ok(headers.includes('Cache-Control: no-cache, no-store, must-revalidate'));
  assert.ok(headers.includes('Content-Type: application/wasm'));
  assert.ok(headers.includes('Content-Type: audio/ogg'));
});

test('V10-08. Hard Sinks seed into createMatchState, auto-repair at low HP, scale costs, and sync decrements', () => {
  const prof = { salvageBank: 6000, sinkInventory: { repairKits: 2, relicInsurance: 1, rerollTokens: 3, overclockTier: 2, prestigeRank: 1 } };
  assert.equal(getHardSinkCost(prof, 'WEAPON_OVERCLOCK_TIER'), 850 + 2 * 650);
  const st = createMatchState({ mode: 'coop_pve', seed: 1337, sinkInventory: prof.sinkInventory, worldTier: 2 });
  assert.equal(st.worldTier, 2);
  assert.equal(st.players[0].repairKits, 2);
  assert.equal(st.players[0].overclockTier, 2);
  assert.equal(st.players[0].prestigeRank, 1);
  assert.equal(st.players[0].rerollTokens, 3);
  assert.equal(st.players[0].relicInsurance, 1);

  st.players[0].hp = Math.round(st.players[0].maxHp * 0.20);
  const evs = stepMatchSimulation(st, {}, 1 / 60).events || [];
  assert.equal(st.players[0].repairKits, 1);
  assert.equal(st.sinkInventory.repairKits, 1);
  assert.ok(st.players[0].hp > st.players[0].maxHp * 0.50);
  assert.equal(evs.some((e) => e.kind === 'sink_inventory_sync' && e.sinkInventory.repairKits === 1), true);

  // AI wingman KO must NOT consume local player's Relic Insurance
  const stEscort = createMatchState({ mode: 'coop_pve', seed: 1337, playerCount: 3, wingmanMode: 'escort', sinkInventory: { repairKits: 0, relicInsurance: 1, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 } });
  const wing = stEscort.players.find((p) => !p.isHuman && p.id !== stEscort.localPlayerId);
  assert.ok(wing);
  wing.hp = 1;
  wing.carriedSalvage = 200;
  wing.crushStress = 1.0;
  stepMatchSimulation(stEscort, {}, 1 / 60);
  assert.equal(stEscort.sinkInventory.relicInsurance, 1, 'AI wingman KO must not consume local player insurance');
});

test('V10-09. Subtitle pagination preserves every word, escapeHtml sanitizes markup, ModalFocusStack skips text inputs', () => {
  const full = 'Welcome back to the shelf diver Carrier IX went dark seventy two hours ago and we need sonar readings before the trench storm arrives';
  const pages = paginateSubtitleLines(full, 40, 2);
  assert.ok(pages.length >= 2);
  assert.equal(pages.flat().join(' '), full);
  assert.ok(pages.flat().every((l) => l.length <= 40));

  assert.equal(escapeHtml(`<img src=x onerror="alert('1')">&`), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');

  const stack = new ModalFocusStack();
  stack._stack.push({ id: 'm1', rootEl: { querySelectorAll: () => [] }, restoreEl: null, onClose: () => {} });
  let prevented = false;
  stack._handleKeyDown({ key: 'ArrowLeft', target: { tagName: 'INPUT', type: 'search' }, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
});

test('V10-10. Worker relay enforces UTF-8 byte cap, alarm eviction, and RoomNetcode unwraps envelopes & host_promoted', async () => {
  let closed = false;
  let storedHost = 'peerA';
  const sent = [];
  const fakeWs = {
    _att: { peerId: 'peerA', joinedAt: Date.now() - 60000, lastPongAt: Date.now() - 60000 },
    deserializeAttachment() { return this._att; },
    serializeAttachment(a) { this._att = a; },
    send(m) { sent.push(m); },
    close() { closed = true; },
  };
  const fakeWs2 = {
    _att: { peerId: 'peerB', joinedAt: Date.now(), lastPongAt: Date.now() },
    deserializeAttachment() { return this._att; },
    serializeAttachment(a) { this._att = a; },
    send(m) { sent.push(m); },
    close() {},
  };
  const fakeState = {
    blockConcurrencyWhile: (fn) => fn(),
    getWebSockets: () => (closed ? [fakeWs2] : [fakeWs, fakeWs2]),
    getTags: (ws) => [ws._att.peerId],
    storage: {
      get: async () => storedHost,
      put: async (_, v) => { storedHost = v; },
      delete: async () => { storedHost = null; },
      getAlarm: async () => null,
      setAlarm: async () => {},
    },
  };
  const dob = new IronreefRoomDurableObject(fakeState, {});
  dob.hostPeerId = 'peerA';
  // 40000 4-byte emoji chars = 160000 UTF-8 bytes > MAX_TEXT_BYTES (131072), though UTF-16 length is 80000!
  dob.webSocketMessage(fakeWs2, '🌊'.repeat(40000));
  assert.equal(sent.length, 0, 'Multi-byte UTF-8 message > 131072 bytes must be dropped');

  await dob.alarm();
  assert.equal(closed, true);
  assert.equal(storedHost, 'peerB');
  assert.equal(sent.some((m) => typeof m === 'string' && m.includes('"host_promoted"') && m.includes('peerB')), true);

  const mockAdapter = {
    _onJson: null, _onBin: null, _onState: null, _sentJson: [], _sentBin: [],
    onJsonMessage(fn) { this._onJson = fn; },
    onBinaryMessage(fn) { this._onBin = fn; },
    onStateChange(fn) { this._onState = fn; },
    getMode: () => 'cloud_relay',
    isConnected: () => true,
    connectCloudRelay: () => true,
    sendJson(m) { this._sentJson.push(m); return true; },
    sendBinary(b) { this._sentBin.push(b); return true; },
    close() {},
  };
  const net = new RoomNetcodeManager({ transportAdapter: mockAdapter });
  net.role = 'client';
  net.roomCode = 'ABCD';
  net.connected = true;
  net.clientId = 'peerB';
  net.matchState = createMatchState({ mode: 'coop_pve', seed: 1337 });
  net._handleRelayJson({ t: 'host_promoted', hostId: 'peerB' });
  assert.equal(net.role, 'host');
  assert.equal(mockAdapter._sentJson.some((m) => m.type === 'roster_sync'), true);

  // Full end-to-end authenticated Worker relay: JSON join_request -> join_ack, IRX binary input -> host latestControl, anti-spoof
  const makeRelayAdapter = (peerId, sockets) => ({
    _onJson: null, _onBin: null, _onState: null,
    onJsonMessage(fn) { this._onJson = fn; },
    onBinaryMessage(fn) { this._onBin = fn; },
    onStateChange(fn) { this._onState = fn; },
    getMode: () => 'cloud_relay',
    isConnected: () => true,
    connectCloudRelay: () => true,
    sendJson(m) { relayDob.webSocketMessage(sockets[peerId], JSON.stringify(m)); return true; },
    sendBinary(b) { relayDob.webSocketMessage(sockets[peerId], b); return true; },
    close() {},
  });
  const wsMap = {};
  let relayDob;
  const hostAd = makeRelayAdapter('hostPeer', wsMap);
  const cliAd = makeRelayAdapter('cliPeer', wsMap);
  const hostNet = new RoomNetcodeManager({ transportAdapter: hostAd });
  const cliNet = new RoomNetcodeManager({ transportAdapter: cliAd });
  hostNet.clientId = 'hostPeer';
  cliNet.clientId = 'cliPeer';
  hostNet.role = 'host'; hostNet.roomCode = 'WXYZ'; hostNet.connected = true;
  hostNet.matchState = createMatchState({ mode: 'coop_pve', seed: 1337, playerCount: 4 });
  cliNet.role = 'client'; cliNet.roomCode = 'WXYZ'; cliNet.connected = true; cliNet._relayHostId = 'hostPeer';
  wsMap.hostPeer = {
    _att: { peerId: 'hostPeer', joinedAt: Date.now(), lastPongAt: Date.now() },
    deserializeAttachment() { return this._att; },
    serializeAttachment(a) { this._att = a; },
    send(m) { if (typeof m === 'string') hostAd._onJson?.(JSON.parse(m)); else hostAd._onBin?.(m); },
    close() {},
  };
  wsMap.cliPeer = {
    _att: { peerId: 'cliPeer', joinedAt: Date.now(), lastPongAt: Date.now() },
    deserializeAttachment() { return this._att; },
    serializeAttachment(a) { this._att = a; },
    send(m) { if (typeof m === 'string') cliAd._onJson?.(JSON.parse(m)); else cliAd._onBin?.(m); },
    close() {},
  };
  relayDob = new IronreefRoomDurableObject({
    blockConcurrencyWhile: () => {},
    getWebSockets: () => [wsMap.hostPeer, wsMap.cliPeer],
    getTags: (ws) => [ws._att.peerId],
    storage: { get: async () => 'hostPeer', put: async () => {}, delete: async () => {}, getAlarm: async () => null, setAlarm: async () => {} },
  }, {});
  relayDob.hostPeerId = 'hostPeer';

  try {
    cliNet._sendToHost({ type: 'join_request', senderId: 'cliPeer', clientId: 'cliPeer', frameId: 'breaker', playerName: 'DIVER2' }, true);
    assert.equal(hostNet.peers.has('cliPeer'), true, 'Host must accept relayed join_request');
    assert.equal(cliNet.localPlayerId, hostNet.peers.get('cliPeer').playerId, 'Client must receive join_ack via _sendToPeer over relay');

    cliNet.sendClientInput({ surge: 0.75, steamVent: true }, 7);
    const peerRec = hostNet.peers.get('cliPeer');
    assert.equal(peerRec.lastSeq, 7, 'Host must decode IRX-framed binary input seq');
    assert.ok(Math.abs((peerRec.latestControl?.surge || 0) - 0.75) < 0.01);
    assert.equal(peerRec.latestControl?.steamVent, true);

    // Spoofed clientId on relayed JSON input is forced to _verifiedFrom ('cliPeer')
    hostNet._handleRelayJson({ from: 'cliPeer', raw: JSON.stringify({ type: 'client_input', senderId: 'otherVictim', clientId: 'otherVictim', seq: 9, control: { surge: -0.5 } }) });
    assert.equal(hostNet.peers.get('cliPeer').lastSeq, 9);
    assert.ok(Math.abs((hostNet.peers.get('cliPeer').latestControl?.surge || 0) + 0.5) < 0.01);

    // Spoofed world_snapshot from non-host peer is rejected by client
    const prevTick = cliNet.lastSnapshotTick;
    cliNet._handleRelayJson({ from: 'roguePeer', raw: JSON.stringify({ type: 'world_snapshot', senderId: 'hostPeer', snapSeq: 999, snapshot: { t: 999 } }) });
    assert.equal(cliNet.lastSnapshotTick, prevTick, 'Client must reject spoofed host-only snapshot from non-host peer');
  } finally {
    net.leaveRoom({ closeRoom: true });
    hostNet.leaveRoom({ closeRoom: true });
    cliNet.leaveRoom();
  }
});

test('V10-11. Legacy ironreef_v8_odyssey_v1 migrates into ironreef_profile_v1 with zero dual-writes', () => {
  const ls = makeMemStorage();
  writeAtomicEnvelope(ls, 'ironreef_profile_v1', { salvageBank: 777, selectedFrameId: 'goliath' });
  writeAtomicEnvelope(ls, 'ironreef_v8_odyssey_v1', { completedMissionIds: ['m1_first_light'], worldTier: 2 });
  ls.setItem('ironreef_v8_odyssey_v1.bak', ls.getItem('ironreef_v8_odyssey_v1'));

  const loaded = loadV8OdysseySave(ls);
  assert.deepEqual(loaded.completedMissionIds, ['m1_first_light']);
  assert.equal(loaded.worldTier, 2);
  assert.equal(ls.getItem('ironreef_v8_odyssey_v1'), null);
  assert.equal(ls.getItem('ironreef_v8_odyssey_v1.bak'), null);

  const migratedProf = readAtomicEnvelope(ls, 'ironreef_profile_v1').data;
  assert.equal(migratedProf.salvageBank, 777);
  assert.deepEqual(migratedProf.v8Campaign.completedMissionIds, ['m1_first_light']);
  assert.equal(migratedProf.v8Campaign.worldTier, 2);

  saveV8OdysseySave({ ...loaded, completedMissionIds: ['m1_first_light', 'm2_cartel_relay'], worldTier: 3 }, ls);
  assert.equal(ls.getItem('ironreef_v8_odyssey_v1'), null);
  assert.equal(ls.getItem('ironreef_v8_odyssey_v1.bak'), null);
  const updatedProf = readAtomicEnvelope(ls, 'ironreef_profile_v1').data;
  assert.equal(updatedProf.salvageBank, 777);
  assert.deepEqual(updatedProf.v8Campaign.completedMissionIds, ['m1_first_light', 'm2_cartel_relay']);
  assert.equal(updatedProf.v8Campaign.worldTier, 3);
});
