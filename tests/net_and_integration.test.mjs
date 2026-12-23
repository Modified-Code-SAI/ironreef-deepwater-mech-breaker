import test from 'node:test';
import assert from 'node:assert/strict';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { sampleOceanWorld } from '../src/sim/world_gen.mjs';
import {
  DEFAULT_ICE_SERVERS,
  PEER_ID_PREFIX,
  ROOM_CODE_ALPHABET,
  RoomNetcodeManager,
  generateRoomCode,
  normalizeRoomCode,
} from '../src/net/room_netcode.mjs';
import {
  DEFAULT_RECENTER_THRESHOLD_M,
  FloatingOriginManager,
} from '../src/world/floating_origin.mjs';
import {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  buildChunkGeometryData,
  computeDesiredChunkList,
} from '../src/world/ocean_chunk_worker.mjs';
import { computeUnderwaterCutoffHz } from '../src/audio/underwater_audio.mjs';
import { getUpgradeCost, loadIronreefProfile } from '../src/ui/ironreef_ui.mjs';

/**
 * Deterministic in-memory BroadcastChannel bus for local multi-peer testing in Node.
 */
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

/**
 * Deterministic in-memory PeerJS mock validating peer ID namespace & dual DataChannels.
 */
function createMockPeerJsLoader() {
  const registry = new Map();
  const createdPeerIds = [];
  const createdChannels = [];

  class MockEmitter {
    constructor() {
      this._handlers = new Map();
    }
    on(evt, fn) {
      if (!this._handlers.has(evt)) this._handlers.set(evt, new Set());
      this._handlers.get(evt).add(fn);
    }
    once(evt, fn) {
      const wrap = (...args) => {
        this._handlers.get(evt)?.delete(wrap);
        fn(...args);
      };
      this.on(evt, wrap);
    }
    emit(evt, ...args) {
      for (const fn of Array.from(this._handlers.get(evt) || [])) fn(...args);
    }
  }

  class MockConn extends MockEmitter {
    constructor(label, reliable) {
      super();
      this.label = label;
      this.reliable = reliable;
      this.open = false;
      this._remote = null;
    }
    send(data) {
      if (!this.open || !this._remote || !this._remote.open) return;
      const cloned = JSON.parse(JSON.stringify(data));
      queueMicrotask(() => this._remote.emit('data', cloned));
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.emit('close');
      if (this._remote && this._remote.open) {
        this._remote.open = false;
        this._remote.emit('close');
      }
    }
  }

  class MockPeer extends MockEmitter {
    constructor(id, opts) {
      super();
      this.id = id || `client_${registry.size + 1}`;
      this.opts = opts;
      registry.set(this.id, this);
      createdPeerIds.push(this.id);
      queueMicrotask(() => this.emit('open', this.id));
    }
    connect(targetId, opts = {}) {
      const label = opts.label || 'default';
      const reliable = opts.reliable !== false;
      const clientConn = new MockConn(label, reliable);
      const hostConn = new MockConn(label, reliable);
      clientConn._remote = hostConn;
      hostConn._remote = clientConn;
      createdChannels.push({ targetId, label, reliable });

      const hostPeer = registry.get(targetId);
      queueMicrotask(() => {
        if (!hostPeer) {
          this.emit('error', { type: 'peer-unavailable' });
          return;
        }
        clientConn.open = true;
        hostConn.open = true;
        hostPeer.emit('connection', hostConn);
        clientConn.emit('open');
      });
      return clientConn;
    }
    destroy() {
      registry.delete(this.id);
    }
  }

  return {
    loader: async () => MockPeer,
    createdPeerIds,
    createdChannels,
  };
}

function flushMicrotasks(rounds = 6) {
  return new Promise((resolve) => {
    let n = 0;
    const step = () => {
      if (++n >= rounds) resolve();
      else queueMicrotask(step);
    };
    queueMicrotask(step);
  });
}

test('19. Room code generation excludes ambiguous O/0/I/1 and normalizes user input cleanly', () => {
  for (let i = 0; i < 200; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, 4);
    assert.ok(/^[A-Z2-9]{4}$/.test(code), `Invalid code format: ${code}`);
    assert.ok(!/[O0I1]/.test(code), `Ambiguous character in code: ${code}`);
    for (const ch of code) {
      assert.ok(ROOM_CODE_ALPHABET.includes(ch));
    }
  }
  assert.equal(normalizeRoomCode('k7-m4!'), 'K7M4');
  assert.equal(normalizeRoomCode('o0i1xx'), 'QQLL');
  assert.ok(DEFAULT_ICE_SERVERS.some((s) => s.urls.includes('google.com')));
  assert.ok(DEFAULT_ICE_SERVERS.some((s) => s.urls.includes('cloudflare.com')));
});

test('20. Local BroadcastChannel Co-op PvE handshake, AI takeover, input sync, Hermite/Slerp interp & AI hand-off', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 9001, localPlayerId: 'p1', playerCount: 4 });
  const clientState = createMatchState({ mode: 'coop_pve', seed: 9001, localPlayerId: 'slot_2', playerCount: 4 });

  const hostNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const clientNet = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });

  try {
    const hosted = await hostNet.hostRoom({
      roomCode: 'K7M4',
      mode: 'coop_pve',
      seed: 9001,
      frameId: 'breaker',
      playerName: 'ALPHA_HOST',
      matchState: hostState,
    });
    assert.equal(hosted.ok, true);
    assert.equal(hosted.roomCode, 'K7M4');
    assert.equal(hosted.hostPeerId, `${PEER_ID_PREFIX}K7M4`);

    const joined = await clientNet.joinRoom('k7m4', {
      frameId: 'specter',
      playerName: 'WING_CLIENT',
      timeoutMs: 800,
    });
    assert.equal(joined.ok, true);
    assert.equal(joined.mode, 'coop_pve');
    assert.equal(joined.seed, 9001);
    assert.equal(joined.assignedPlayerId, 'slot_2');
    assert.equal(joined.team, 'alpha');

    // Host took over AI slot_2 for the joining human
    const slot2Host = hostState.players.find((p) => p.id === 'slot_2');
    assert.equal(slot2Host.isHuman, true);
    assert.equal(slot2Host.frameId, 'specter');
    assert.equal(slot2Host.name, 'WING_CLIENT');

    clientNet.attachMatchState(clientState);

    // Client streams input -> Host receives it and steps simulation
    const seq1 = clientNet.sendClientInput({ surge: 1.0, yawDelta: 0.35, firePrimary: true }, 1, 1000);
    assert.equal(seq1, 1);
    await flushMicrotasks();

    const remoteInputs = hostNet.getRemoteInputs();
    assert.ok(remoteInputs.slot_2, 'Host should receive client_input for slot_2');
    assert.equal(remoteInputs.slot_2.surge, 1.0);
    assert.equal(remoteInputs.slot_2.firePrimary, true);

    // Step host sim and broadcast multiple snapshots for 100ms Hermite/Slerp buffer
    const t0 = 2000;
    for (let k = 0; k < 4; k++) {
      for (let s = 0; s < 3; s++) {
        stepMatchSimulation(
          hostState,
          { p1: { surge: 0.9, yawDelta: 0.25 }, ...hostNet.getRemoteInputs() },
          FIXED_DT
        );
      }
      hostNet.broadcastWorldSnapshot(hostState, t0 + k * 60, true);
      await flushMicrotasks();
    }

    // Client acknowledged input seq 1 and pruned pendingInputs
    assert.equal(clientNet.pendingInputs.length, 0);

    // Remote peer interpolation returns finite Hermite position & unit quaternion
    const interp = clientNet.sampleInterpolatedPeer('p1', t0 + 220);
    assert.ok(interp, 'Client should interpolate remote host mech p1');
    assert.ok(interp.pos.every(Number.isFinite));
    assert.ok(interp.quat.every(Number.isFinite));
    const qLen = Math.hypot(...interp.quat);
    assert.ok(Math.abs(qLen - 1.0) < 0.01, `Expected unit quaternion, got norm=${qLen}`);

    // Client leaves -> Host hands slot_2 seamlessly back to AI
    clientNet.leaveRoom();
    await flushMicrotasks();
    assert.equal(slot2Host.isHuman, false);
    assert.equal(hostNet.peers.size, 0);
  } finally {
    clientNet.destroy();
    hostNet.destroy();
  }
});

test('21. 2v2 PvPvE room balances Alpha/Bravo squads, enforces 4-player cap, relays reliable events & syncs scores', async () => {
  const channelFactory = createMockChannelFactory();
  const hostState = createMatchState({ mode: 'pvpve_2v2', seed: 2468, localPlayerId: 'p1', playerCount: 4 });
  const receivedEvents = [];

  const hostNet = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onReliableEvent: (type, payload) => receivedEvents.push({ who: 'host', type, payload }),
  });
  const c2 = new RoomNetcodeManager({
    enablePeerJS: false,
    channelFactory,
    onReliableEvent: (type, payload) => receivedEvents.push({ who: 'c2', type, payload }),
  });
  const c3 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const c4 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });
  const c5 = new RoomNetcodeManager({ enablePeerJS: false, channelFactory });

  try {
    await hostNet.hostRoom({ roomCode: 'V9R2', mode: 'pvpve_2v2', seed: 2468, matchState: hostState });

    const j2 = await c2.joinRoom('V9R2', { frameId: 'goliath', playerName: 'BRAVO_1', timeoutMs: 800 });
    const j3 = await c3.joinRoom('V9R2', { frameId: 'specter', playerName: 'ALPHA_2', timeoutMs: 800 });
    const j4 = await c4.joinRoom('V9R2', { frameId: 'breaker', playerName: 'BRAVO_2', timeoutMs: 800 });
    const j5 = await c5.joinRoom('V9R2', { frameId: 'breaker', playerName: 'EXTRA_5', timeoutMs: 800 });

    assert.equal(j2.ok, true);
    assert.equal(j3.ok, true);
    assert.equal(j4.ok, true);
    assert.equal(j5.ok, false);
    assert.equal(j5.reason, 'ROOM_FULL');

    // Teams balanced 2 Alpha vs 2 Bravo
    const alphaHumans = hostState.players.filter((p) => p.isHuman && p.team === 'alpha');
    const bravoHumans = hostState.players.filter((p) => p.isHuman && p.team === 'bravo');
    assert.equal(alphaHumans.length, 2);
    assert.equal(bravoHumans.length, 2);

    // Reliable event relay (c3 -> host -> c2)
    c3.sendReliableEvent('harpoon_breach', { targetId: 'boss_1', salvage: 180 });
    await flushMicrotasks();
    assert.ok(receivedEvents.some((e) => e.who === 'host' && e.type === 'harpoon_breach'));
    assert.ok(receivedEvents.some((e) => e.who === 'c2' && e.type === 'harpoon_breach'));

    // Score sync across 2v2 teams
    const c2State = createMatchState({ mode: 'pvpve_2v2', seed: 2468, localPlayerId: j2.assignedPlayerId, playerCount: 4 });
    c2.attachMatchState(c2State);
    hostState.teamScores.alpha = 510;
    hostState.teamScores.bravo = 475;
    hostNet.broadcastWorldSnapshot(hostState, 5000, true);
    await flushMicrotasks();
    assert.equal(c2State.teamScores.alpha, 510);
    assert.equal(c2State.teamScores.bravo, 475);
  } finally {
    c5.destroy();
    c4.destroy();
    c3.destroy();
    c2.destroy();
    hostNet.destroy();
  }
});

test('22. PeerJS mock dual-channel WebRTC handshake uses namespaced host ID & reliable/unreliable channels', async () => {
  const mockPeer = createMockPeerJsLoader();
  const hostState = createMatchState({ mode: 'coop_pve', seed: 7777, localPlayerId: 'p1', playerCount: 4 });

  // No BroadcastChannel so transport must succeed purely over mocked WebRTC PeerJS
  const noBc = () => null;
  const hostNet = new RoomNetcodeManager({
    enablePeerJS: true,
    peerJsLoader: mockPeer.loader,
    channelFactory: noBc,
  });
  const clientNet = new RoomNetcodeManager({
    enablePeerJS: true,
    peerJsLoader: mockPeer.loader,
    channelFactory: noBc,
  });

  try {
    await hostNet.hostRoom({ roomCode: 'W4X8', mode: 'coop_pve', seed: 7777, matchState: hostState });
    await flushMicrotasks();
    assert.ok(mockPeer.createdPeerIds.includes(`${PEER_ID_PREFIX}W4X8`));

    const joined = await clientNet.joinRoom('W4X8', { frameId: 'goliath', playerName: 'RTC_PEER', timeoutMs: 1000 });
    assert.equal(joined.ok, true);
    assert.equal(joined.transport, 'webrtc');
    assert.ok(mockPeer.createdChannels.some((c) => c.label === 'ironreef-ctrl' && c.reliable === true));
    assert.ok(mockPeer.createdChannels.some((c) => c.label === 'ironreef-state' && c.reliable === false));
  } finally {
    clientNet.destroy();
    hostNet.destroy();
  }
});

test('23. FloatingOriginManager snaps recenter shifts to 64m grid & preserves exact double precision past 50 km', () => {
  const fom = new FloatingOriginManager();
  assert.equal(fom.threshold, DEFAULT_RECENTER_THRESHOLD_M);

  const shifts = [];
  fom.onShift((dx, dy, dz, origin) => shifts.push({ dx, dy, dz, origin }));

  // Within threshold -> no shift
  const r0 = fom.update(300, -40, -250);
  assert.equal(r0.shifted, false);
  assert.equal(shifts.length, 0);

  // Far 50+ km expedition -> snaps cleanly to 64m grid & keeps scene coords tiny
  const farWorld = [52487.35, -312.75, -61214.125];
  const r1 = fom.update(farWorld);
  assert.equal(r1.shifted, true);
  assert.equal(shifts.length, 1);
  assert.equal(Math.abs(r1.dx % 64), 0);
  assert.equal(Math.abs(r1.dz % 64), 0);
  assert.equal(r1.dy, 0);

  const scenePos = fom.worldToSceneVec(farWorld);
  assert.ok(Math.abs(scenePos.x) <= 64, `Scene X should stay Float32-safe, got ${scenePos.x}`);
  assert.ok(Math.abs(scenePos.z) <= 64, `Scene Z should stay Float32-safe, got ${scenePos.z}`);
  assert.equal(scenePos.y, farWorld[1]);

  // Exact round-trip back to double-precision world coordinates
  const roundTrip = fom.sceneToWorldVec(scenePos);
  assert.ok(Math.abs(roundTrip.x - farWorld[0]) < 1e-9);
  assert.ok(Math.abs(roundTrip.y - farWorld[1]) < 1e-9);
  assert.ok(Math.abs(roundTrip.z - farWorld[2]) < 1e-9);
});

test('24. OceanChunkManager 4-ring Quadtree partition tiles exact world area with zero overlap & 4m seam skirts', () => {
  assert.equal(OCEAN_LOD_SPECS.length, 4);
  assert.deepEqual(
    OCEAN_LOD_SPECS.map((s) => s.size),
    [64, 128, 256, 512]
  );

  // Relative asset paths only (zero root /assets/)
  for (const [k, url] of Object.entries(PROP_GLB_PATHS)) {
    assert.ok(url.startsWith('./assets/models/'), `Prop ${k} must use relative ./assets/models/ URL: ${url}`);
  }

  for (const [fx, fz] of [[0, 0], [51420, -48910]]) {
    const leaves = computeDesiredChunkList(fx, fz, { rootRadius: 3 });
    assert.ok(leaves.length > 49, 'Quadtree should subdivide inner rings around focus');

    // Verify exact area coverage: (2*3+1)^2 * 512^2 = 49 * 262144
    const expectedArea = 49 * 512 * 512;
    const actualArea = leaves.reduce((sum, c) => sum + c.size * c.size, 0);
    assert.equal(actualArea, expectedArea);

    // Verify all 4 LOD tiers exist and leaves are sorted nearest-first
    const lodsPresent = new Set(leaves.map((c) => c.lod));
    assert.deepEqual(Array.from(lodsPresent).sort(), [0, 1, 2, 3]);
    for (let i = 1; i < leaves.length; i++) {
      assert.ok(leaves[i].dist >= leaves[i - 1].dist - 1e-9);
    }

    // Build LOD0 geometry chunk & verify 4m vertical seam skirts + exact bathymetry parity
    const nearest = leaves[0];
    const geo = buildChunkGeometryData({ ...nearest, seed: 1337, skirtDepth: 4.0 });
    const stride = nearest.segments + 1;
    const expectedVerts = stride * stride + stride * 4;
    const expectedIndices = nearest.segments * nearest.segments * 6 + nearest.segments * 4 * 6;
    assert.equal(geo.positions.length, expectedVerts * 3);
    assert.equal(geo.normals.length, expectedVerts * 3);
    assert.equal(geo.colors.length, expectedVerts * 3);
    assert.equal(geo.indices.length, expectedIndices);
    assert.ok(geo.positions.every(Number.isFinite));
    assert.ok(geo.normals.every(Number.isFinite));

    // Check center vertex matches sampleOceanWorld height to sub-millimeter
    const mid = Math.floor(nearest.segments / 2);
    const midIdx = (mid * stride + mid) * 3;
    const wx = geo.worldCenterX + geo.positions[midIdx];
    const wz = geo.worldCenterZ + geo.positions[midIdx + 2];
    const sample = sampleOceanWorld(wx, wz, 1337);
    assert.ok(Math.abs(geo.positions[midIdx + 1] - sample.seabedY) < 1e-3);

    // Check first skirt vertex drops exactly 4.0m below north edge vertex 0
    const topY0 = geo.positions[1];
    const skirtY0 = geo.positions[stride * stride * 3 + 1];
    assert.ok(Math.abs(topY0 - skirtY0 - 4.0) < 1e-4);
  }
});

test('25. Underwater audio lowpass depth sweep & UI profile/upgrade helpers operate cleanly in Node', () => {
  const cShallow = computeUnderwaterCutoffHz(20, false, 0);
  const cMid = computeUnderwaterCutoffHz(250, false, 0);
  const cDeep = computeUnderwaterCutoffHz(1200, false, 0);
  assert.ok(cShallow >= 10000, `Expected clear bright shallow audio cutoff >= 10kHz, got ${cShallow}`);
  assert.ok(cMid > cDeep && cShallow > cMid, `Expected monotonic depth roll-off: ${cShallow} > ${cMid} > ${cDeep}`);
  assert.ok(cDeep >= 1650 && cDeep <= 4200, `Expected warm audible abyssal cutoff, got ${cDeep}`);
  assert.ok(computeUnderwaterCutoffHz(15, true, 0) <= 600); // Stagger shock clamps lowpass

  const profile = loadIronreefProfile();
  assert.equal(profile.selectedFrameId, 'breaker');
  assert.equal(profile.fpsOverlay, false);
  assert.ok(getUpgradeCost('pressure_hull', 0) > 0);
  assert.ok(getUpgradeCost('pressure_hull', 2) > getUpgradeCost('pressure_hull', 0));
});
