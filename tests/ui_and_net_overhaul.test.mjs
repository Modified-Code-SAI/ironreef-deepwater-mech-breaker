import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import {
  IRONREEF_SVG_ICONS,
  getUpgradeCost,
  loadIronreefProfile,
  saveIronreefProfile,
} from '../src/ui/ironreef_ui.mjs';
import {
  PEER_ID_PREFIX,
  RoomNetcodeManager,
} from '../src/net/room_netcode.mjs';

function createMockChannelFactory() {
  const buses = new Map();
  return function channelFactory(name) {
    if (!buses.has(name)) buses.set(name, new Set());
    const peers = buses.get(name);
    const ch = {
      name,
      onmessage: null,
      postMessage(data) {
        const cloned = JSON.parse(JSON.stringify(data));
        for (const other of Array.from(peers)) {
          if (other === ch) continue;
          if (typeof other.onmessage === 'function') {
            queueMicrotask(() => {
              if (typeof other.onmessage === 'function') {
                other.onmessage({ data: cloned });
              }
            });
          }
        }
      },
      close() {
        peers.delete(ch);
        ch.onmessage = null;
      },
    };
    peers.add(ch);
    return ch;
  };
}

function flushMicrotasks(rounds = 8) {
  return new Promise((resolve) => {
    let n = 0;
    const step = () => {
      if (++n >= rounds) resolve();
      else queueMicrotask(step);
    };
    queueMicrotask(step);
  });
}

function withMockStorage(fn) {
  const prevWindow = globalThis.window;
  const store = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
  };
  try {
    return fn(store);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
}

test('1. loadIronreefProfile returns all default overhaul fields & stays backward-compatible', () => {
  const profile = loadIronreefProfile();
  assert.equal(profile.salvageBank, 450);
  assert.equal(profile.selectedFrameId, 'breaker');
  assert.equal(profile.selectedContractId, 'black_box_sweep');
  assert.deepEqual(profile.upgrades, {
    pressure_hull: 0,
    cavitation_jets: 0,
    weapon_core: 0,
    resonance_winch: 0,
    sonar_optics: 0,
  });
  assert.deepEqual(profile.unlockedMods, {});
  assert.deepEqual(profile.unlockedCodex, ['log_armada']);
  assert.equal(profile.screenShake, 1.0);
  assert.equal(profile.fov, 62);
  assert.equal(profile.radioComms, true);
  assert.equal(profile.pointerLock, true);
  assert.equal(profile.fpsOverlay, false);
});

test('2. saveIronreefProfile & loadIronreefProfile round-trip new settings and sanitize invalid data', () => {
  withMockStorage(() => {
    const saved = saveIronreefProfile({
      salvageBank: 1250,
      selectedFrameId: 'goliath',
      selectedContractId: 'leviathan_bounty',
      upgrades: { pressure_hull: 2, cavitation_jets: 1, resonance_winch: 9 },
      unlockedMods: { breaker_twin_overclock: true, invalid_mod: true },
      unlockedCodex: ['log_charybdis', 'log_fake'],
      screenShake: 0.5,
      fov: 76,
      radioComms: false,
      pointerLock: true,
      quality: 'ultra',
      volume: 0.5,
      highVisibility: true,
    });
    assert.equal(saved, true);

    const loaded = loadIronreefProfile();
    assert.equal(loaded.salvageBank, 1250);
    assert.equal(loaded.selectedFrameId, 'goliath');
    assert.equal(loaded.selectedContractId, 'leviathan_bounty');
    assert.equal(loaded.upgrades.pressure_hull, 2);
    assert.equal(loaded.upgrades.resonance_winch, 5); // clamped to v12 max tier 5
    assert.deepEqual(loaded.unlockedMods, { breaker_twin_overclock: true });
    assert.ok(loaded.unlockedCodex.includes('log_armada'));
    assert.ok(loaded.unlockedCodex.includes('log_charybdis'));
    assert.ok(!loaded.unlockedCodex.includes('log_fake'));
    assert.equal(loaded.screenShake, 0.5);
    assert.equal(loaded.fov, 76);
    assert.equal(loaded.radioComms, false);
    assert.equal(loaded.pointerLock, true);

    // Invalid shake/fov/contract fall back cleanly to safe defaults
    saveIronreefProfile({
      selectedContractId: 'nope',
      screenShake: 9.9,
      fov: 120,
      pointerLock: 'yes',
    });
    const sanitized = loadIronreefProfile();
    assert.equal(sanitized.selectedContractId, 'black_box_sweep');
    assert.equal(sanitized.screenShake, 1.0);
    assert.equal(sanitized.fov, 62);
    assert.equal(sanitized.pointerLock, true); // v4 default pointerLock boolean fallback
  });
});

test('3. getUpgradeCost scales monotonically and IRONREEF_SVG_ICONS contains zero emojis', () => {
  for (const id of ['pressure_hull', 'cavitation_jets', 'resonance_winch']) {
    const c0 = getUpgradeCost(id, 0);
    const c1 = getUpgradeCost(id, 1);
    const c2 = getUpgradeCost(id, 2);
    const c3 = getUpgradeCost(id, 3);
    assert.ok(c0 > 0 && c1 > c0 && c2 > c1 && c3 > c2, `Expected monotonic costs for ${id}`);
  }
  assert.equal(getUpgradeCost('unknown_upgrade', 0), 9999);

  const emojiRe = /\p{Extended_Pictographic}/u;
  const keys = Object.keys(IRONREEF_SVG_ICONS);
  assert.ok(keys.length >= 4);
  for (const k of keys) {
    const svg = IRONREEF_SVG_ICONS[k];
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${k} must be inline SVG`);
    assert.equal(emojiRe.test(svg), false, `${k} must contain zero emojis`);
  }
});

test('4. ironreef_ui.mjs fixes .ir-ctx-prompt CSS syntax bug with zero orphaned rules', () => {
  const src = fs.readFileSync(new URL('../src/ui/ironreef_ui.mjs', import.meta.url), 'utf8');
  const ctxMatch = src.match(/\.ir-ctx-prompt\s*\{([\s\S]*?)\}/);
  assert.ok(ctxMatch, 'Expected .ir-ctx-prompt rule in stylesheet');
  const block = ctxMatch[1];
  assert.ok(block.includes('opacity: 0;'), '.ir-ctx-prompt must hide cleanly at opacity: 0 when idle');
  assert.ok(block.includes('pointer-events: none;'), '.ir-ctx-prompt must set pointer-events: none');
  assert.ok(block.includes('transition: opacity 0.18s ease;'), '.ir-ctx-prompt must fade smoothly');
  assert.ok(!block.includes('@media'), '@media block must not be pasted inside .ir-ctx-prompt');
  // Verify no orphaned font-weight rule immediately after @media block
  assert.equal(/@media\s*\(max-width:\s*640px\)\s*\{\s*\.ir-ctx-prompt[\s\S]*?\}\s*\}\s*font-weight:/.test(src), false);
});

test('5. joinRoom resolves with both assignedPlayerId and playerId alias', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 4102, localPlayerId: 'p1', playerCount: 4 });
  const hostNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const clientNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });

  try {
    await hostNet.hostRoom({
      roomCode: 'M8P2',
      mode: 'coop_pve',
      seed: 4102,
      matchState: hostState,
    });

    const joined = await clientNet.joinRoom('M8P2', {
      frameId: 'breaker',
      playerName: 'DIVER_2',
      timeoutMs: 800,
    });

    assert.equal(joined.ok, true);
    assert.equal(joined.assignedPlayerId, 'slot_2');
    assert.equal(joined.playerId, 'slot_2');
    assert.equal(joined.playerId, joined.assignedPlayerId);
    assert.equal(joined.roomCode, 'M8P2');
    assert.equal(joined.mode, 'coop_pve');
    assert.equal(joined.seed, 4102);
  } finally {
    clientNet.destroy();
    hostNet.destroy();
  }
});

test('6. Client tracks _lastHostPacketAt and does not promote before PEER_TIMEOUT_MS', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 5100, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ mode: 'coop_pve', seed: 5100, localPlayerId: 'slot_2', playerCount: 4 });

  let migratedCount = 0;
  const hostNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const clientNet = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onHostMigrated: () => { migratedCount++; },
  });

  try {
    await hostNet.hostRoom({ roomCode: 'H3N9', mode: 'coop_pve', seed: 5100, matchState: hostState });
    const joined = await clientNet.joinRoom('H3N9', { frameId: 'specter', timeoutMs: 800 });
    assert.equal(joined.ok, true);
    clientNet.attachMatchState(clientState);

    assert.ok(clientNet._lastHostPacketAt > 0, '_lastHostPacketAt should be recorded on join_ack');

    // Within timeout window (e.g. +3000ms) client remains a client
    clientNet.tick(clientNet._lastHostPacketAt + 3000);
    assert.equal(clientNet.role, 'client');
    assert.equal(migratedCount, 0);

    // Snapshot refreshes _lastHostPacketAt
    const prevStamp = clientNet._lastHostPacketAt;
    hostNet.broadcastWorldSnapshot(hostState, 1000, true);
    await flushMicrotasks();
    assert.ok(clientNet._lastHostPacketAt >= prevStamp);
    assert.equal(clientNet.role, 'client');
  } finally {
    clientNet.destroy();
    hostNet.destroy();
  }
});

test('7. Graceful host-disconnect promotes client to host, hands host mech to AI, preserves matchState, and fires onHostMigrated', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 6200, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ mode: 'coop_pve', seed: 6200, localPlayerId: 'p1', playerCount: 4 });

  const migrations = [];
  const hostNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const clientNet = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onHostMigrated: (info) => migrations.push(info),
  });

  try {
    await hostNet.hostRoom({ roomCode: 'R7K5', mode: 'coop_pve', seed: 6200, matchState: hostState });
    const joined = await clientNet.joinRoom('R7K5', { frameId: 'goliath', playerName: 'RESCUER', timeoutMs: 800 });
    assert.equal(joined.ok, true);
    assert.equal(joined.playerId, 'slot_2');

    // Populate rich in-match overhaul state on clientState before host goes dark
    const hostSlotOnClient = clientState.players.find((p) => p.id === 'p1');
    const localSlotOnClient = clientState.players.find((p) => p.id === 'slot_2');
    hostSlotOnClient.isHuman = true;
    hostSlotOnClient.carriedSalvage = 380;
    localSlotOnClient.isHuman = true;
    localSlotOnClient.carriedSalvage = 520;
    clientState.reinforcements = { alpha: 2, bravo: 3 };
    clientState.extractions = [{ id: 'ext_0_0_shelf', state: 'active', progress: 0.62 }];
    clientState.seaMines = [{ id: 'mine_1', armed: true, detonated: false }];

    clientNet.attachMatchState(clientState);

    // Simulate ungraceful host drop (stop host without sending host_closed)
    hostNet._closeBroadcastChannel();
    if (hostNet._heartbeatTimer) clearInterval(hostNet._heartbeatTimer);

    // Advance clock past PEER_TIMEOUT_MS (+8000ms)
    const nowMs = clientNet._lastHostPacketAt;
    clientNet.tick(nowMs + 8000);

    assert.equal(clientNet.role, 'host');
    assert.equal(clientNet._hostPeerId, `${PEER_ID_PREFIX}R7K5`);
    assert.equal(hostSlotOnClient.isHuman, false, 'Dropped host slot must seamlessly hand off to AI');
    assert.equal(localSlotOnClient.isHuman, true, 'Promoted local client must remain human');

    // Verify all tactical extraction state is preserved intact
    assert.equal(hostSlotOnClient.carriedSalvage, 380);
    assert.equal(localSlotOnClient.carriedSalvage, 520);
    assert.deepEqual(clientState.reinforcements, { alpha: 2, bravo: 3 });
    assert.equal(clientState.extractions[0].progress, 0.62);
    assert.equal(clientState.seaMines.length, 1);

    // Verify callback fired with exact payload
    assert.equal(migrations.length, 1);
    assert.deepEqual(migrations[0], { newHostId: 'slot_2', roomCode: 'R7K5' });
    assert.equal(clientNet.getStatus().role, 'host');
  } finally {
    clientNet.destroy();
    hostNet.destroy();
  }
});

test('8. BroadcastChannel snapshot round-trip preserves player slots, interactBeacon input, and reliable event relay', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 7331, localPlayerId: 'p1', playerCount: 4 });
  const c2State = createMatchState({ mode: 'coop_pve', seed: 7331, localPlayerId: 'p1', playerCount: 4 });

  const relayed = [];
  const hostNet = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onReliableEvent: (type, payload) => relayed.push({ dst: 'host', type, payload }),
  });
  const c2 = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onReliableEvent: (type, payload) => relayed.push({ dst: 'c2', type, payload }),
  });
  const c3 = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onReliableEvent: (type, payload) => relayed.push({ dst: 'c3', type, payload }),
  });

  try {
    await hostNet.hostRoom({ roomCode: 'D4W6', mode: 'coop_pve', seed: 7331, matchState: hostState });
    const j2 = await c2.joinRoom('D4W6', { frameId: 'breaker', playerName: 'P2', timeoutMs: 800 });
    const j3 = await c3.joinRoom('D4W6', { frameId: 'specter', playerName: 'P3', timeoutMs: 800 });
    assert.equal(j2.ok, true);
    assert.equal(j3.ok, true);
    assert.equal(j2.playerId, 'slot_2');
    assert.equal(j3.playerId, 'slot_3');

    c2.attachMatchState(c2State);

    // Stream interactBeacon input from c2 to host
    c2.sendClientInput({ surge: 0.5, interactBeacon: true }, 1, 2000);
    await flushMicrotasks();
    const remoteInputs = hostNet.getRemoteInputs();
    assert.equal(remoteInputs.slot_2.interactBeacon, true);
    assert.equal(remoteInputs.slot_2.surge, 0.5);

    // Step host simulation and round-trip snapshot
    hostState.teamScores.alpha = 840;
    stepMatchSimulation(hostState, { p1: { surge: 0.7 } }, FIXED_DT);
    hostNet.broadcastWorldSnapshot(hostState, 3000, true);
    await flushMicrotasks();

    assert.equal(c2State.players.length, 4);
    assert.equal(c2State.teamScores.alpha, 840);
    assert.ok(c2State.players.some((p) => p.id === 'p1'));
    assert.ok(c2State.players.some((p) => p.id === 'slot_2'));
    assert.ok(c2State.players.some((p) => p.id === 'slot_3'));

    // Reliable event relay: c2 -> host -> c3
    c2.sendReliableEvent('lift_bag_launched', { zoneId: 'ext_0_0_shelf', cargo: 420 });
    await flushMicrotasks();
    assert.ok(relayed.some((e) => e.dst === 'host' && e.type === 'lift_bag_launched' && e.payload.cargo === 420));
    assert.ok(relayed.some((e) => e.dst === 'c3' && e.type === 'lift_bag_launched' && e.payload.cargo === 420));
  } finally {
    c3.destroy();
    c2.destroy();
    hostNet.destroy();
  }
});

test('9. Promoted host after timeout can immediately broadcast authoritative snapshots and accept a new client', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 8442, localPlayerId: 'p1', playerCount: 4 });
  const c2State = createMatchState({ mode: 'coop_pve', seed: 8442, localPlayerId: 'p1', playerCount: 4 });
  const c3State = createMatchState({ mode: 'coop_pve', seed: 8442, localPlayerId: 'p1', playerCount: 4 });

  const oldHost = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const promotedHost = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const lateJoiner = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });

  try {
    await oldHost.hostRoom({ roomCode: 'Z9B3', mode: 'coop_pve', seed: 8442, matchState: hostState });
    const j2 = await promotedHost.joinRoom('Z9B3', { frameId: 'breaker', playerName: 'PILOT_2', timeoutMs: 800 });
    assert.equal(j2.ok, true);
    promotedHost.attachMatchState(c2State);

    // Drop old host silently and promote c2
    oldHost._closeBroadcastChannel();
    if (oldHost._heartbeatTimer) clearInterval(oldHost._heartbeatTimer);
    promotedHost.tick(promotedHost._lastHostPacketAt + 8200);
    assert.equal(promotedHost.role, 'host');

    // Late joiner connects seamlessly to the newly promoted host
    const j3 = await lateJoiner.joinRoom('Z9B3', { frameId: 'goliath', playerName: 'LATE_3', timeoutMs: 800 });
    assert.equal(j3.ok, true);
    assert.equal(j3.playerId, j3.assignedPlayerId);
    lateJoiner.attachMatchState(c3State);

    c2State.teamScores.alpha = 1120;
    const sent = promotedHost.broadcastWorldSnapshot(c2State, 9000, true);
    assert.equal(sent, true);
    await flushMicrotasks();
    assert.equal(c3State.teamScores.alpha, 1120);
  } finally {
    lateJoiner.destroy();
    promotedHost.destroy();
    oldHost.destroy();
  }
});
