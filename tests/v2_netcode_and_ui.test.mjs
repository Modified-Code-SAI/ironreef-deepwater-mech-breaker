// Ironreef v2.0 Netcode, Lag-Comp, Onboarding & Tactical UI Unit Tests (18 deterministic tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatchState } from '../src/sim/sim_step.mjs';
import { FIELD_AUGMENTS } from '../src/sim/v2_augments.mjs';
import {
  DEFAULT_HARDENED_STUN_SERVERS, LagCompHistoryBuffer, MAX_LAG_COMP_REWIND_MS,
  applyMidDiveCatchup, buildHardenedIceServers, classifyIceTransport, saveTurnConfig, serializeMidDiveCatchup,
} from '../src/net/v2_lag_comp_ice.mjs';
import { RoomNetcodeManager } from '../src/net/room_netcode.mjs';
import {
  COLORBLIND_PRESETS, QUICK_PING_META, QUICK_PING_TYPES, applyColorblindPreset, applyHudScale,
  countHudWords, createV2TacticalOverlays, formatAugmentCard, sanitizeNoEmoji,
} from '../src/ui/v2_tactical_overlays.mjs';
import { ONBOARDING_MAX_DURATION_SEC, ONBOARDING_STEPS, ONBOARDING_STORAGE_KEY, V2OnboardingTour } from '../src/ui/v2_onboarding_tour.mjs';
import { loadIronreefProfile, saveIronreefProfile } from '../src/ui/ironreef_ui.mjs';
const EMOJI_RE = /\p{Extended_Pictographic}/u;
const flush = (n = 8) => new Promise((r) => { let i = 0; const s = () => (++i >= n ? r() : queueMicrotask(s)); queueMicrotask(s); });

function mockBus() {
  const buses = new Map();
  return (name) => {
    if (!buses.has(name)) buses.set(name, new Set());
    const peers = buses.get(name);
    const ch = {
      name, onmessage: null,
      postMessage(d) { const c = JSON.parse(JSON.stringify(d)); for (const o of Array.from(peers)) if (o !== ch && typeof o.onmessage === 'function') queueMicrotask(() => o.onmessage?.({ data: c })); },
      close() { peers.delete(ch); ch.onmessage = null; },
    };
    peers.add(ch);
    return ch;
  };
}

function withEnv(searchStr, fn) {
  const prev = globalThis.window;
  const store = new Map();
  globalThis.window = {
    location: { search: searchStr || '' },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
  };
  try { return fn(store); }
  finally { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; }
}

function seedV2State(state) {
  state.tick = 180; state.timeSec = 3.0; state.teamScores.alpha = 1420;
  state.escalation = { stage: 3, label: 'PRESSURE SURGE', threatMult: 1.32, rewardMult: 1.3 };
  state.discoveredLandmarks = ['lm_kelp_cathedral_core', 'lm_dreadnought_bay_core'];
  const p1 = state.players.find((p) => p.id === 'p1') || state.players[0];
  p1.augments = ['cryo_cavitation', 'overcharged_parry'];
  p1.pendingAugmentDraft = [FIELD_AUGMENTS.relic_siphon_winch, FIELD_AUGMENTS.slingshot_mine_whip, FIELD_AUGMENTS.hadal_resonance_lance];
  p1.overdriveCharge = 82; p1.magLocked = true;
  if (state.depthRelics?.[0]) state.depthRelics[0].collected = true;
  if (state.sosBeacons?.[0]) { state.sosBeacons[0].scanned = true; state.sosBeacons[0].scanProgress = 1; }
  state.activePings = [{ id: 'ping_77', type: 'relic', team: 'alpha', ownerId: 'p1', pos: [42, -95, -140], age: 1.2, maxAge: 14 }];
  const k = state.enemies.find((e) => e.archetype === 'kraken_core');
  if (k) {
    k.phase = 2; k.hp = 1850; k.coreExposed = false;
    if (k.coolingPylons?.[0]) { k.coolingPylons[0].hp = 0; k.coolingPylons[0].alive = false; }
    if (k.coolingPylons?.[1]) { k.coolingPylons[1].hp = 240; k.coolingPylons[1].alive = true; }
  }
  state.stats.sosScannedCount = 1; state.stats.relicsCollectedCount = 2;
}

test('N01. buildHardenedIceServers provides 4 multi-STUN endpoints + explicit custom TURN relay', () => {
  const base = buildHardenedIceServers({ readEnv: false });
  assert.equal(base.length, DEFAULT_HARDENED_STUN_SERVERS.length);
  const urls = base.map((s) => s.urls);
  for (const u of ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.stunprotocol.org:3478']) assert.ok(urls.includes(u));
  const t = buildHardenedIceServers({ customTurnUrl: 'turn:relay.ironreef.test:3478?transport=udp', customTurnUser: 'pilot', customTurnCredential: 'sec-tok', readEnv: false });
  assert.equal(t.length, 5); assert.equal(t[4].urls, 'turn:relay.ironreef.test:3478?transport=udp'); assert.equal(t[4].username, 'pilot'); assert.equal(t[4].credential, 'sec-tok');
});

test('N02. buildHardenedIceServers reads ?turn= URL params & localStorage fallback cleanly and ignores invalid URLs', () => {
  withEnv('?turn=turns:edge.relay.net:5349&turnUser=reef&turnCred=tok1', () => {
    const s = buildHardenedIceServers();
    assert.equal(s.length, 5); assert.equal(s[4].urls, 'turns:edge.relay.net:5349'); assert.equal(s[4].username, 'reef');
  });
  withEnv('', () => {
    saveTurnConfig({ url: 'relay.saved.org:3478', username: 'savedU', credential: 'savedP' });
    const s = buildHardenedIceServers();
    assert.equal(s.length, 5); assert.equal(s[4].urls, 'turn:relay.saved.org:3478');
    assert.equal(buildHardenedIceServers({ customTurnUrl: 'javascript:alert(1)', readEnv: false }).length, 4);
  });
});

test('N03. classifyIceTransport distinguishes LOCAL TAB, DIRECT P2P, RELAYED TURN, and CONNECTING', () => {
  assert.equal(classifyIceTransport(null), 'CONNECTING');
  assert.equal(classifyIceTransport({ transport: 'broadcast' }), 'LOCAL TAB');
  assert.equal(classifyIceTransport({ candidateType: 'srflx' }), 'DIRECT P2P');
  assert.equal(classifyIceTransport({ remoteCandidateType: 'relay' }), 'RELAYED TURN');
  assert.equal(classifyIceTransport(new Map([
    ['lc1', { id: 'lc1', type: 'local-candidate', candidateType: 'srflx' }],
    ['rc1', { id: 'rc1', type: 'remote-candidate', candidateType: 'prflx' }],
    ['cp1', { id: 'cp1', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'lc1', remoteCandidateId: 'rc1' }],
  ])), 'DIRECT P2P');
  assert.equal(classifyIceTransport([
    { id: 'lc2', type: 'local-candidate', candidateType: 'relay' },
    { id: 'rc2', type: 'remote-candidate', candidateType: 'host' },
    { id: 'cp2', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'lc2', remoteCandidateId: 'rc2' },
  ]), 'RELAYED TURN');
});

test('N04. LagCompHistoryBuffer keeps 10-tick ring buffer and interpolates rewound entity positions accurately', () => {
  const buf = new LagCompHistoryBuffer(10);
  for (let i = 1; i <= 14; i++) {
    buf.record({ tick: 100 + i, timeSec: (i * 16.6667) / 1000, players: [{ id: 'p1', pos: [i * 2, -20, 0], vel: [120, 0, 0], radiusM: 2.0, alive: true }], enemies: [{ id: 'e1', pos: [i * 10, -25, -40], vel: [600, 0, 0], radiusM: 2.5, alive: true }] }, i * 16.6667);
  }
  assert.equal(buf.frames.length, 10); assert.equal(buf.frames[0].tick, 105); assert.equal(buf.frames[9].tick, 114);
  const rew = buf.rewindEntityPositions(50, { mode: 'ms' });
  assert.equal(rew.clamped, false);
  assert.ok(Math.abs(rew.getEntity('e1').pos[0] - 110) < 0.25);
});

test('N05. LagCompHistoryBuffer clamps rewind strictly <= 150ms and validates rewound ray hits', () => {
  const buf = new LagCompHistoryBuffer(10);
  for (let i = 0; i < 10; i++) buf.record({ tick: 200 + i, timeSec: i * 0.0166667, players: [], enemies: [{ id: 'e_fast', pos: [i * 5, -20, -30], vel: [300, 0, 0], radiusM: 2.0, alive: true }] }, 1000 + i * 16.6667);
  const c = buf.rewindEntityPositions(400, { mode: 'ms' });
  assert.equal(c.clamped, true); assert.ok(c.rewindMs <= MAX_LAG_COMP_REWIND_MS + 0.1);
  assert.equal(buf.validateRayHit([15, -20, 0], [0, 0, -1], 60, 'e_fast', 100).hit, true); assert.equal(buf.validateRayHit([15, -20, 0], [0, 0, -1], 60, 'e_fast', 0).hit, false);
});

test('N06. serializeMidDiveCatchup & applyMidDiveCatchup preserve relics, augments, drafts, Kraken pylons, pings & SOS', () => {
  const host = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  seedV2State(host);
  const client = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  applyMidDiveCatchup(client, serializeMidDiveCatchup(host), 'slot_2');
  const cp1 = client.players.find((p) => p.id === 'p1');
  assert.equal(client.operationId, 'op_4_apex_boss_raid'); assert.equal(client.escalation.stage, 3);
  assert.deepEqual(cp1.augments, ['cryo_cavitation', 'overcharged_parry']); assert.equal(cp1.pendingAugmentDraft.length, 3);
  assert.equal(cp1.overdriveCharge, 82); assert.equal(cp1.magLocked, true);
  assert.equal(client.depthRelics[0].collected, true); assert.equal(client.sosBeacons[0].scanned, true);
  assert.equal(client.activePings[0].type, 'relic'); assert.ok(client.discoveredLandmarks.includes('lm_dreadnought_bay_core'));
  const ck = client.enemies.find((e) => e.archetype === 'kraken_core');
  assert.equal(ck.phase, 2); assert.equal(ck.coolingPylons[0].alive, false); assert.equal(ck.coolingPylons[1].hp, 240);
});

test('N07. Mid-dive drop-in join over BroadcastChannel auto-syncs v2 catch-up state on attachMatchState', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  seedV2State(hostState);
  const clientState = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const cNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  try {
    await hNet.hostRoom({ roomCode: 'C4T2', mode: 'coop_pve', seed: 4409, matchState: hostState });
    assert.equal(hNet.isHost, true); assert.equal(cNet.isHost, false);
    // Simulate client having an initial throwaway matchState before joinRoom, then recreating on join
    cNet.attachMatchState(createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, localPlayerId: 'p1', playerCount: 4 }));
    assert.equal((await cNet.joinRoom('C4T2', { frameId: 'specter', timeoutMs: 800 })).ok, true);
    cNet.attachMatchState(clientState); cNet.applyPendingCatchup();
    assert.equal(clientState.escalation.stage, 3); assert.equal(clientState.teamScores.alpha, 1420);
    assert.deepEqual(clientState.players.find((p) => p.id === 'p1').augments, ['cryo_cavitation', 'overcharged_parry']);
    assert.equal(clientState.activePings[0].type, 'relic');
    assert.equal(clientState.enemies.find((e) => e.archetype === 'kraken_core').phase, 2);
  } finally { cNet.destroy(); hNet.destroy(); }
});

test('N08. Explicit requestMidDiveCatchup syncs late host state mutations onto connected client', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const cNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  try {
    await hNet.hostRoom({ roomCode: 'R3C9', mode: 'coop_pve', seed: 4409, matchState: hostState });
    await cNet.joinRoom('R3C9', { frameId: 'goliath', timeoutMs: 800 });
    cNet.attachMatchState(clientState);
    seedV2State(hostState);
    assert.equal(cNet.requestMidDiveCatchup(), true);
    await flush(10);
    assert.equal(clientState.sosBeacons[0].scanned, true); assert.equal(clientState.escalation.stage, 3);
  } finally { cNet.destroy(); hNet.destroy(); }
});

test('N09. Graceful <3s host-leave handoff immediately promotes successor & preserves v2 relics/augments/boss/pings', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const migrations = [];
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const cNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory, onHostMigrated: (m) => migrations.push(m) });
  try {
    await hNet.hostRoom({ roomCode: 'H8N2', mode: 'coop_pve', seed: 4409, matchState: hostState });
    await cNet.joinRoom('H8N2', { frameId: 'breaker', timeoutMs: 800 });
    cNet.attachMatchState(clientState);
    seedV2State(hostState);
    const t0 = performance.now();
    hNet.leaveRoom();
    await flush(10);
    assert.equal(cNet.role, 'host'); assert.equal(cNet.isHost, true); assert.equal(cNet.lastMigrationReason, 'graceful_handoff');
    assert.equal(cNet.getStatus().iceStatus, 'LOCAL TAB'); assert.ok(performance.now() - t0 < 3000); assert.equal(migrations.length, 1);
    assert.equal(clientState.players.find((p) => p.id === 'p1').isHuman, false); assert.equal(clientState.players.find((p) => p.id === 'slot_2').isHuman, true);
    assert.equal(clientState.depthRelics[0].collected, true); assert.equal(clientState.activePings[0].type, 'relic');
    assert.deepEqual(clientState.players.find((p) => p.id === 'p1').augments, ['cryo_cavitation', 'overcharged_parry']);
    assert.equal(clientState.enemies.find((e) => e.archetype === 'kraken_core').phase, 2);
  } finally { cNet.destroy(); hNet.destroy(); }
});

test('N10. Silent host crash 7.5s timeout failover preserves v2 relics, augments, boss phases & pings', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 4409, localPlayerId: 'p1', playerCount: 4 });
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const cNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  try {
    await hNet.hostRoom({ roomCode: 'T7M5', mode: 'coop_pve', seed: 4409, matchState: hostState });
    await cNet.joinRoom('T7M5', { frameId: 'breaker', timeoutMs: 800 });
    cNet.attachMatchState(clientState);
    seedV2State(hostState);
    hNet.broadcastWorldSnapshot(hostState, 2000, true);
    await flush();
    hNet._closeBroadcastChannel();
    if (hNet._heartbeatTimer) clearInterval(hNet._heartbeatTimer);
    cNet.tick(cNet._lastHostPacketAt + 7600);
    assert.equal(cNet.role, 'host'); assert.equal(cNet.lastMigrationReason, 'timeout');
    assert.equal(clientState.depthRelics[0].collected, true); assert.equal(clientState.activePings[0].type, 'relic');
    assert.deepEqual(clientState.players.find((p) => p.id === 'p1').augments, ['cryo_cavitation', 'overcharged_parry']);
    assert.equal(clientState.enemies.find((e) => e.archetype === 'kraken_core').phase, 2);
  } finally { cNet.destroy(); hNet.destroy(); }
});

test('N11. Quick-Ping, Augment-Pick, Parry events & v2 controls relay cleanly over BroadcastChannel', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 4 });
  const ev = [];
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory, onReliableEvent: (t, p) => ev.push({ to: 'host', t, p }) });
  const c2 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory, onReliableEvent: (t, p) => ev.push({ to: 'c2', t, p }) });
  const c3 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory, onReliableEvent: (t, p) => ev.push({ to: 'c3', t, p }) });
  try {
    await hNet.hostRoom({ roomCode: 'P4N6', mode: 'coop_pve', seed: 1337, matchState: hostState });
    await c2.joinRoom('P4N6', { frameId: 'breaker', timeoutMs: 800 });
    await c3.joinRoom('P4N6', { frameId: 'specter', timeoutMs: 800 });
    c2.sendQuickPing({ type: 'extract', pos: [10, -30, -50] });
    c2.sendAugmentPick(1);
    c2.sendParryEvent({ pos: [5, -20, -10], success: true });
    c2.sendClientInput({ surge: 0.8, parry: true, magLock: true, overdrive: true, chooseAugment: 2, ping: { type: 'attack', pos: [1, -10, -20] } }, 1, 1000);
    await flush(10);
    assert.ok(ev.some((e) => e.to === 'host' && e.t === 'quick_ping' && e.p.pingType === 'extract'));
    assert.ok(ev.some((e) => e.to === 'c3' && e.t === 'quick_ping' && e.p.pingType === 'extract'));
    assert.ok(ev.some((e) => e.to === 'c3' && e.t === 'augment_pick' && e.p.choice === 1) && ev.some((e) => e.to === 'c3' && e.t === 'parry_event' && e.p.success === true));
    const i1 = hNet.getRemoteInputs();
    assert.equal(i1.slot_2.parry, true); assert.equal(i1.slot_2.magLock, true); assert.equal(i1.slot_2.overdrive, true);
    assert.equal(i1.slot_2.chooseAugment, 2); assert.equal(i1.slot_2.ping.type, 'attack');
    const i2 = hNet.getRemoteInputs();
    assert.equal(i2.slot_2.parry, false); assert.equal(i2.slot_2.magLock, true); assert.equal(hNet.getStatus().iceStatus, 'LOCAL TAB');
  } finally { c3.destroy(); c2.destroy(); hNet.destroy(); }
});

test('N12. Host per-peer RTT clamping & validateLagCompHit work end-to-end on RoomNetcodeManager', async () => {
  const channelFactory = mockBus();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 1337, localPlayerId: 'p1', playerCount: 4 });
  const hNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const c2 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  try {
    await hNet.hostRoom({ roomCode: 'L4G9', mode: 'coop_pve', seed: 1337, matchState: hostState });
    await c2.joinRoom('L4G9', { frameId: 'breaker', timeoutMs: 800 });
    const peer = Array.from(hNet.peers.values())[0];
    peer.pingMs = 120; assert.equal(hNet.getPeerHalfRttMs('slot_2'), 60);
    peer.pingMs = 500; assert.equal(hNet.getPeerHalfRttMs('slot_2'), 150);
    peer.pingMs = 100;
    const e0 = hostState.enemies[0];
    for (let i = 0; i < 8; i++) { hostState.tick = i + 1; e0.pos = [i * 4, -20, -30]; hNet.recordLagCompFrame(hostState, 1000 + i * 16.6667); }
    assert.equal(hNet.validateLagCompHit('slot_2', { origin: [16, -20, 0], dir: [0, 0, -1], maxDist: 60, targetId: e0.id }).hit, true);
  } finally { c2.destroy(); hNet.destroy(); }
});

test('N13. V2OnboardingTour respects ?agent=1 opt-out, <=6 words/step, 0 emojis & localStorage persistence', () => {
  assert.equal(ONBOARDING_STEPS.length, 5); assert.equal(ONBOARDING_MAX_DURATION_SEC, 60);
  for (const s of ONBOARDING_STEPS) { assert.equal(EMOJI_RE.test(s.label), false); assert.ok(countHudWords(s.label) <= 6); }
  withEnv('', (store) => {
    const aTour = new V2OnboardingTour({ isAgentMode: true });
    assert.equal(aTour.shouldAutoRun(), false); assert.equal(aTour.start({ force: false }), false);
    const pTour = new V2OnboardingTour({ isAgentMode: false });
    assert.equal(pTour.shouldAutoRun(), true); assert.equal(pTour.start({ force: false }), true);
    pTour.skip();
    assert.equal(store.get(ONBOARDING_STORAGE_KEY), '1'); assert.equal(pTour.shouldAutoRun(), false);
  });
});

test('N14. V2OnboardingTour progresses cleanly through all 5 micro-steps from live sim events', () => {
  withEnv('', (store) => {
    const sim = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, localPlayerId: 'p1', playerCount: 1 });
    const done = []; let finished = null;
    const tour = new V2OnboardingTour({ isAgentMode: false, onStepComplete: (s) => done.push(s.id), onTourFinish: (info) => { finished = info; } });
    tour.start({ force: true, simState: sim, localPlayerId: 'p1' });
    assert.equal(tour.getState().currentStep.id, 'boost_dive');
    tour.update(sim, [{ kind: 'boost_dash', playerId: 'p1' }], 0.1);
    tour.update(sim, [{ kind: 'acoustic', event: { type: 'sonar_ping' } }], 0.1);
    tour.update(sim, [{ kind: 'parry_activate', playerId: 'p1' }], 0.1);
    tour.update(sim, [{ kind: 'salvage_claimed', playerId: 'p1' }], 0.1);
    tour.update(sim, [{ kind: 'extraction_started', team: 'alpha' }], 0.1);
    assert.equal(tour.getState().active, false); assert.equal(tour.getState().completed, true);
    assert.deepEqual(done, ['boost_dive', 'sonar_ping', 'counter_parry', 'crack_vault', 'lift_extract']);
    assert.equal(finished?.completed, true); assert.equal(store.get(ONBOARDING_STORAGE_KEY), '1');
  });
});

test('N15. v2_tactical_overlays enforces zero emojis, colorblind presets, HUD scale clamping & <=28 HUD word budget', () => {
  assert.deepEqual(QUICK_PING_TYPES, ['attack', 'relic', 'regroup', 'extract']);
  for (const k of QUICK_PING_TYPES) { assert.equal(EMOJI_RE.test(QUICK_PING_META[k].label), false); assert.equal(countHudWords(QUICK_PING_META[k].label), 1); }
  for (const m of ['default', 'deuteranopia', 'protanopia', 'tritanopia']) { assert.ok(COLORBLIND_PRESETS[m]); assert.equal(EMOJI_RE.test(COLORBLIND_PRESETS[m].label), false); }
  for (const [idx, aug] of Object.values(FIELD_AUGMENTS).entries()) {
    const c = formatAugmentCard(aug, idx % 3);
    assert.equal(EMOJI_RE.test(c.title), false); assert.equal(EMOJI_RE.test(c.statChip), false); assert.ok(countHudWords(c.title) <= 3);
  }
  assert.equal(sanitizeNoEmoji('ALPHA 400 🚀🔥'), 'ALPHA 400');
  assert.equal(applyHudScale(null, 0.5), 0.85); assert.equal(applyHudScale(null, 2.0), 1.15);
  const el = { dataset: {}, style: { setProperty: () => {} } };
  assert.equal(applyColorblindPreset(el, 'deuteranopia').id, 'deuteranopia'); assert.equal(el.dataset.cbMode, 'deuteranopia');
});

test('N16. Tactical overlays Field Augment draft auto-picks on timeout in multiplayer & Quick-Ping emits cleanly', () => {
  const picked = [], pings = [];
  const ov = createV2TacticalOverlays({ hudEl: null, autoPickTimeoutSec: 2.0, onChooseAugment: (idx, aug) => picked.push({ idx, id: aug.id }), onQuickPing: (p) => pings.push(p) });
  const fp = { pendingAugmentDraft: [FIELD_AUGMENTS.cryo_cavitation, FIELD_AUGMENTS.overcharged_parry, FIELD_AUGMENTS.hadal_resonance_lance] };
  ov.update({ player: fp, dt: 1.0 }); assert.equal(ov.hasPendingDraft(), true);
  ov.update({ player: fp, dt: 1.2 }); assert.equal(picked.length, 1); assert.equal(picked[0].id, 'cryo_cavitation');
  ov.openPingWheel(); assert.equal(ov.isPingWheelOpen(), true);
  assert.equal(ov.selectPingType('relic'), true); assert.deepEqual(pings, [{ type: 'relic' }]);
});

test('N17. Profile persistence round-trips v2 access/comfort toggles (colorblind, motionBlur, subtitles, hudScale)', () => {
  withEnv('', () => {
    const d = loadIronreefProfile();
    assert.equal(d.colorblindMode, 'default'); assert.equal(d.motionBlur, 0.5); assert.equal(d.subtitles, true); assert.equal(d.hudScale, 1.0);
    saveIronreefProfile({ ...d, colorblindMode: 'tritanopia', motionBlur: 0.0, subtitles: false, hudScale: 1.15 });
    const l = loadIronreefProfile();
    assert.equal(l.colorblindMode, 'tritanopia'); assert.equal(l.motionBlur, 0.0); assert.equal(l.subtitles, false); assert.equal(l.hudScale, 1.15);
    saveIronreefProfile({ colorblindMode: 'bogus', motionBlur: 9, hudScale: 3 });
    const s = loadIronreefProfile();
    assert.equal(s.colorblindMode, 'default'); assert.equal(s.motionBlur, 0.5); assert.equal(s.hudScale, 1.0);
  });
});

test('N18. Static invariants: 0 emojis in UI modules, v2 blades/controls wired, and boot skips eager background streaming', () => {
  const uiSrc = fs.readFileSync(new URL('../src/ui/ironreef_ui.mjs', import.meta.url), 'utf8');
  const ovSrc = fs.readFileSync(new URL('../src/ui/v2_tactical_overlays.mjs', import.meta.url), 'utf8');
  const obSrc = fs.readFileSync(new URL('../src/ui/v2_onboarding_tour.mjs', import.meta.url), 'utf8');
  const mainSrc = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
  assert.equal(EMOJI_RE.test(uiSrc), false); assert.equal(EMOJI_RE.test(ovSrc), false); assert.equal(EMOJI_RE.test(obSrc), false);
  assert.ok(ovSrc.includes('aaa-reticle') && uiSrc.includes('ir-btn-training') && uiSrc.includes('TRAINING DIVE') && uiSrc.includes('ir-mode-raid') && uiSrc.includes('4P APEX RAID'));
  assert.ok(uiSrc.includes('ir-ice-status-pill') && uiSrc.includes('ir-turn-drawer') && uiSrc.includes('CODEX_PAGE_SIZE'));
  assert.equal(mainSrc.includes('streamRemainingAssetsInBackground('), false);
  assert.ok(mainSrc.includes('streamBiomeAssetsForDepth') && mainSrc.includes('syncHeroLandmarks'));
});
