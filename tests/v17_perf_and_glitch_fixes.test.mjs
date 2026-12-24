import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { clamp } from '../src/sim/prng.mjs';
import { FixedTimestepEngine } from '../src/engine/aaa_gameplay_physics_audio.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { createDefaultV15CraftingState } from '../src/sim/v15_crafting_and_loadouts.mjs';
import { V8_PRIMARY_WEAPONS, V8_ORDNANCE_WEAPONS } from '../src/sim/v8_weapon_ballistics.mjs';
import { createEnemyEntity } from '../src/sim/enemies.mjs';
import { stepKrakenCore } from '../src/sim/v2_boss_kraken.mjs';
import { extractV8SaveFromMatchState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';
import { createV16CavesAndMiningState } from '../src/sim/v16_caves_and_mining.mjs';
import { resolveWorldCollisions3D } from '../src/sim/v16_world_colliders.mjs';
import { V12_SIDE_QUESTS, getQuestWorldPos, stepV12SideQuests } from '../src/sim/v12_wayfinding_and_quests.mjs';
import { stepV13SovereignCampaign } from '../src/sim/v13_sovereign_campaign.mjs';
import { V12_GTAO_TIER_SPECS } from '../src/rendering/v12_hdri_gtao_optics.mjs';
import { createSharedCausticLutTexture } from '../src/rendering/caustic_lut.mjs';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/binary_codec.mjs';
import { RoomNetcodeManager } from '../src/net/room_netcode.mjs';
import { IronreefAudioStudio } from '../src/audio/underwater_audio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('V17-01. All v5..v16 modules strictly <= 350 LOC', () => {
  const dirs = ['src/app', 'src/audio', 'src/rendering', 'src/sim', 'src/ui', 'src/world', 'src/net'];
  const violations = [];
  for (const rel of dirs) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    for (const name of fs.readdirSync(abs)) {
      if (!/^v(5|6|7|8|9|1[0-9])_.*\.mjs$/.test(name)) continue;
      const lines = fs.readFileSync(path.join(abs, name), 'utf8').split(/\r?\n/).length;
      if (lines > 350) violations.push(`${rel}/${name}: ${lines}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('V17-02. Caustic LUT is seamless 256x256 and GTAO tier specs increase with quality', () => {
  const lut = createSharedCausticLutTexture(256);
  assert.equal(lut.image.width, 256);
  assert.equal(lut.image.height, 256);
  const d = lut.image.data;
  assert.equal(d.length, 256 * 256 * 4);
  // Tileable seam check: seam column gradient must not exceed interior ridge gradient
  let seamMax = 0;
  let interiorMax = 0;
  for (let y = 0; y < 256; y++) {
    const a = d[(y * 256) * 4];
    const b = d[(y * 256 + 255) * 4];
    seamMax = Math.max(seamMax, Math.abs(a - b));
    for (let x = 0; x < 255; x++) {
      interiorMax = Math.max(interiorMax, Math.abs(d[(y * 256 + x) * 4] - d[(y * 256 + x + 1) * 4]));
    }
  }
  assert.ok(seamMax <= interiorMax, `Expected smooth caustic seam, seamMax=${seamMax} > interiorMax=${interiorMax}`);
  lut.dispose();

  const b = V12_GTAO_TIER_SPECS.balanced;
  const h = V12_GTAO_TIER_SPECS.high;
  const u = V12_GTAO_TIER_SPECS.ultra;
  assert.ok(b.samples <= h.samples && h.samples <= u.samples, 'GTAO samples must not be inverted');
  assert.ok(b.aoScale <= h.aoScale && h.aoScale <= u.aoScale, 'GTAO aoScale must not be inverted');
  assert.ok(b.maxPixels <= h.maxPixels && h.maxPixels <= u.maxPixels, 'GTAO maxPixels must not be inverted');
});

test('V17-03. clamp(NaN) and FixedTimestepEngine NaN/accumulator guards', () => {
  assert.equal(clamp(NaN, 5, 10), 5);
  assert.equal(clamp(Infinity, 5, 10), 5);
  assert.equal(clamp(7, 5, 10), 7);

  const eng = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
  let ticks = 0;
  eng.step(NaN, () => { ticks++; });
  assert.equal(ticks, 0);
  eng.accumulator = 5.0; // simulate massive stall
  eng.step(0.016, () => { ticks++; });
  assert.equal(ticks, 8, 'Should cap substeps at 8');
  assert.ok(eng.accumulator <= eng.fixedDt * 2.0 + 1e-6, 'Excess accumulator must be clamped');
});

test('V17-04. Same-tick enemy_killed feeds combo bestiary & Steam Vent sets alive=false', () => {
  const st = createMatchState({ seed: 1337, openWorldCampaign: true });
  const lp = st.players[0];
  const m = createEnemyEntity('v17_vent_manta', 'manta_drone', [lp.pos[0] + 4, lp.pos[1], lp.pos[2]], st._rng);
  m.hp = 10;
  st.enemies.push(m);
  lp.weaponHeat = 85;
  stepMatchSimulation(st, { [lp.id]: { steamVent: true } }, FIXED_DT);
  assert.equal(m.alive, false, 'Steam Vent kill must mark vt.alive = false');
  assert.ok(st.recentEvents.some((e) => e.kind === 'enemy_killed' && e.enemyId === 'v17_vent_manta'));
  assert.ok(st.v13Combo.bestiaryKills.manta_drone >= 1, 'Combo bestiary must record same-tick enemy_killed');
});

test('V17-05. Shallow Rift Kraken-Core stays above seabed instead of clamping to -95m', () => {
  const boss = createEnemyEntity('v17_rift_kraken', 'kraken_core', [14, -22, -20], () => 0.5);
  boss.homePos = [14, -22, -20];
  stepKrakenCore(boss, null, null, FIXED_DT, null, null, { seed: 1337 });
  assert.ok(boss.pos[1] > -50, `Shallow Kraken must not clamp to -95m (got y=${boss.pos[1]})`);
});

test('V17-06. v15 default loadout presets use valid v8 weapon IDs', () => {
  const c = createDefaultV15CraftingState();
  for (const p of c.presets) {
    assert.ok(V8_PRIMARY_WEAPONS[p.primaryId], `Invalid primaryId: ${p.primaryId}`);
    assert.ok(V8_ORDNANCE_WEAPONS[p.ordnanceId], `Invalid ordnanceId: ${p.ordnanceId}`);
  }
});

test('V17-07. discoveredCaveIds save/load round-trip and named boss reload respawn', () => {
  const st = createMatchState({ seed: 1337, openWorldCampaign: true });
  st.v16Mining.discoveredCaveIds = ['cave_coral_grotto', 'cave_kelp_tunnel'];
  const saved = extractV8SaveFromMatchState(st);
  assert.deepEqual(saved.discoveredCaveIds, ['cave_coral_grotto', 'cave_kelp_tunnel']);
  const norm = normalizeV8SaveState(saved);
  assert.deepEqual(norm.discoveredCaveIds, ['cave_coral_grotto', 'cave_kelp_tunnel']);

  const st2 = createMatchState({ seed: 1337, openWorldCampaign: true, savedV8Campaign: norm });
  assert.deepEqual(st2.v16Mining.discoveredCaveIds, ['cave_coral_grotto', 'cave_kelp_tunnel']);
  assert.equal(st2.v16Caves[0].discovered, true);

  // Named boss reload respawn without softlock
  const vexQuest = V12_SIDE_QUESTS.find((q) => q.id === 'sq_cartel_lieutenant');
  st2.v12Quests.spawnedNamedIds = ['vex_07_lieutenant'];
  st2.enemies = st2.enemies.filter((e) => e.id !== 'vex_07_lieutenant');
  st2.players[0].pos = getQuestWorldPos(vexQuest, 1337);
  stepV12SideQuests(st2, []);
  assert.ok(st2.enemies.some((e) => e.id === 'vex_07_lieutenant' && e.alive), 'Missing named side-quest boss must respawn on reload');

  st2.v13Campaign.spawnedBossIds = ['apex_manta_prime'];
  st2.v13Campaign.trackedHuntId = 'apex_manta_prime';
  st2.enemies = st2.enemies.filter((e) => e.id !== 'apex_manta_prime');
  // Test v13 campaign step does not crash with empty spawned enemies
  stepV13SovereignCampaign(st2, []);
});

test('V17-08. All 6 cave networks have zero blocked centerline points for 1.7m mech', () => {
  const st = createV16CavesAndMiningState(1337);
  const cols = st.caves.flatMap((c) => c.segments.map((s) => ({ kind: 'hollow_tunnel', ...s })));
  for (const c of st.caves) {
    let blocked = 0;
    for (const s of c.segments) {
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      for (let t = -s.lengthM * 0.45; t <= s.lengthM * 0.45; t += 2) {
        const p = [s.x + fx * t, s.y + 3.0, s.z + fz * t];
        const p0 = [...p];
        resolveWorldCollisions3D(p, [0, 0, 0], 1.7, cols, { seabedY: s.y });
        if (Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]) > 0.05) blocked++;
      }
    }
    assert.equal(blocked, 0, `Cave ${c.id} has ${blocked} blocked centerline points`);
  }
});

test('V17-09. Audio Sound Radar emits accurate directional relAngleRad', () => {
  const studio = new IronreefAudioStudio();
  let captured = null;
  const origWin = globalThis.window;
  globalThis.window = {
    dispatchEvent: (ev) => { captured = ev.detail; },
  };
  try {
    studio.updateListener([0, -20, 0], [0, 0, -1], [0, 1, 0]);
    studio._emitRadar('explosion', [50, -20, 0], 1.0); // directly right (+X)
    assert.ok(captured && Math.abs(captured.relAngleRad - Math.PI / 2) < 0.05, `Expected +90deg right, got ${captured?.relAngleRad}`);
    studio._emitRadar('weapon', [0, -20, -50], 0.75); // straight ahead (-Z)
    assert.ok(Math.abs(captured.relAngleRad) < 0.05, `Expected 0deg ahead, got ${captured?.relAngleRad}`);
  } finally {
    globalThis.window = origWin;
  }
});

test('V17-10. Binary codec survives truncated/malformed JSON metadata safely', () => {
  const st = createMatchState({ seed: 1337, wingmanMode: 'solo' });
  const bin = encodeBinarySnapshot({
    t: 1, s: 0.1, sd: 1337, sc: [10, 0], rf: [3, 3], st: 'active', w: null,
    m: 'coop_pve', wm: 'solo', tt: 1, es: 1, sm: 0,
    op: 'op_1_sunlit_shelf', pl: [], en: [], vl: [],
  });
  const u8 = new Uint8Array(bin);
  // Corrupt the last byte inside JSON metadata tail
  u8[u8.byteLength - 1] = 0x7b; // '{'
  const decoded = decodeBinarySnapshot(bin);
  assert.ok(decoded && decoded.t === 1, 'Corrupt metadata tail must return base snapshot instead of throwing');
  void st;
});

test('V17-11. Solo-host RoomNetcode spawns live mech for joining client & deduplicates before creditBucket', () => {
  const host = new RoomNetcodeManager({ enablePeerJS: false });
  const st = createMatchState({ seed: 1337, wingmanMode: 'solo' });
  host.role = 'host';
  host.roomCode = 'ABCD';
  host.attachMatchState(st);
  assert.equal(st.players.length, 1);

  const slot = host._assignSlotForClient('peer_2', 'goliath', 'WING2');
  assert.ok(slot && slot.playerId === 'slot_2');
  assert.equal(st.players.length, 2, 'Joining solo host must spawn a live mech');
  assert.equal(st.players[1].isHuman, true);

  let allowCalls = 0;
  host.creditBucket = { allow: () => { allowCalls++; return true; }, clear: () => {} };
  host.peers.set('peer_2', { ...slot, lastSeq: 10, latestControl: {}, lastSeenMs: 0, pingMs: 1 });
  host._handleMessage({ type: 'client_input', senderId: 'peer_2', clientId: 'peer_2', seq: 9, control: { surge: 1 } }, 'broadcast', null);
  assert.equal(allowCalls, 0, 'Duplicate/old seq packets must be dropped BEFORE creditBucket');
  host._handleMessage({ type: 'client_input', senderId: 'peer_2', clientId: 'peer_2', seq: 11, control: { surge: 1 } }, 'broadcast', null);
  assert.equal(allowCalls, 1, 'New seq packet must invoke creditBucket once');
  host.leaveRoom();
});
