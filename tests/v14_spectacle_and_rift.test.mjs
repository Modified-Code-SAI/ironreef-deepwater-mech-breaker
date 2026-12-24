// Ironreef v14.0: Abyssal Spectacle, Dynamic World Events, Endless Rift,
// Landmark PBR Guards & Save Persistence Unit Tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import {
  V14_RIFT_AFFIXES, V14_WORLD_EVENTS,
  createDefaultV14EventAndRiftState, extractV14SaveData,
  startV14EndlessRift, stepV14EventsAndRift, stopV14EndlessRift, triggerV14WorldEvent,
} from '../src/sim/v14_events_and_rift.mjs';
import { extractV8SaveFromMatchState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';
import { createV14DopamineAudio } from '../src/audio/v14_dopamine_audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('V14-01: Dynamic World Events spawn deterministic packs, complete, and award alloy/rep/loot', () => {
  assert.equal(V14_WORLD_EVENTS.length, 4);
  const st = createMatchState({ seed: 4242, openWorldCampaign: true });
  const tr = triggerV14WorldEvent(st, 'evt_convoy_raid');
  assert.equal(tr.ok, true);
  assert.equal(st.v14Events.activeEvent.spawnIds.length, 3);

  // Eliminate convoy targets -> verify completion event, alloy gain, and world loot drop
  const alloyBefore = st.v13Skills.refinedAlloy;
  for (const sid of st.v14Events.activeEvent.spawnIds) {
    const e = st.enemies.find((x) => x.id === sid);
    assert.ok(e, `Missing convoy target ${sid}`);
    e.alive = false;
    e.hp = 0;
  }
  const evs = [];
  stepV14EventsAndRift(st, 0.1, evs, { isHumanPlay: true });
  assert.equal(st.v14Events.activeEvent, null);
  assert.equal(st.v14Events.totalEventsCleared, 1);
  assert.ok(st.v13Skills.refinedAlloy > alloyBefore);
  assert.ok(evs.some((x) => x.kind === 'v14_event_complete'));
  assert.ok(st.v13Combo.worldLootDrops.length >= 1, 'Convoy completion must drop physical 3D loot');
});

test('V14-02: Endless Abyssal Rift escalates floors, awards bonus skill points every 2 floors & persists', () => {
  assert.equal(V14_RIFT_AFFIXES.length, 5);
  const st = createMatchState({ seed: 7777, openWorldCampaign: true });
  const start = startV14EndlessRift(st, 1);
  assert.equal(start.ok, true);
  assert.equal(st.v14Events.riftActive, true);
  assert.equal(st.v14Events.riftFloor, 1);

  // Clear Floor 1 and Floor 2
  const ptsBefore = st.v13Skills.bonusSkillPoints;
  for (let floor = 1; floor <= 2; floor++) {
    for (const sid of st.v14Events.riftSpawnIds) {
      const e = st.enemies.find((x) => x.id === sid);
      if (e) { e.alive = false; e.hp = 0; }
    }
    const evs = [];
    stepV14EventsAndRift(st, 0.1, evs, { isHumanPlay: true });
    assert.ok(evs.some((x) => x.kind === 'v14_rift_floor_cleared' && x.floor === floor));
  }
  assert.equal(st.v14Events.bestRiftFloor, 2);
  assert.equal(st.v14Events.riftFloor, 3);
  assert.equal(st.v13Skills.bonusSkillPoints, ptsBefore + 1, 'Floor 2 clear must award +1 bonus Skill Point');

  // Round-trip save persistence
  const saved = extractV8SaveFromMatchState(st, null);
  const norm = normalizeV8SaveState(saved);
  assert.equal(norm.v14Events.bestRiftFloor, 2);
  stopV14EndlessRift(st);
  assert.equal(st.v14Events.riftActive, false);
});

test('V14-03: Bioluminescent Bloom event accelerates capacitor regen and weapon cooling safely', () => {
  const st = createMatchState({ seed: 8888, openWorldCampaign: true });
  const lp = st.players[0];
  lp.capacitor = 20;
  lp.weaponHeat = 65;
  const res = triggerV14WorldEvent(st, 'evt_biolum_bloom');
  assert.equal(res.ok, true);
  stepV14EventsAndRift(st, 1.0, [], { isHumanPlay: true });
  assert.ok(lp.capacitor > 30, 'Bloom should accelerate capacitor regen');
  assert.ok(lp.weaponHeat < 60, 'Bloom should accelerate weapon cooling');
});

test('V14-04: Dopamine WebAudio synth is strictly silent & crash-free in headless Node', () => {
  const aud = createV14DopamineAudio(null);
  assert.doesNotThrow(() => {
    aud.playStyleRankUp(3);
    aud.playLootChime('mythic');
    aud.playCinematicBramm();
    aud.playForgeAnvil();
    aud.playCritPing(true);
  });
  assert.deepEqual(extractV14SaveData(createDefaultV14EventAndRiftState(null)), { totalEventsCleared: 0, bestRiftFloor: 0 });
});

test('V14-05: All v14_*.mjs modules stay <= 350 LOC, zero DOM/Math.random in sim, and 3 new portraits exist', () => {
  const files = [
    'src/sim/v14_events_and_rift.mjs',
    'src/world/v14_abyssal_landmarks.mjs',
    'src/ui/v14_combat_popups_and_cinematics.mjs',
    'src/audio/v14_dopamine_audio.mjs',
    'src/app/v14_runtime_controller.mjs',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const loc = src.split(/\r?\n/).length;
    assert.ok(loc <= 350, `${rel} exceeds 350 LOC (${loc})`);
    if (rel.startsWith('src/sim/')) {
      assert.equal(/\b(document|window|Math\.random)\b/.test(src), false, `Zero-DOM violation in ${rel}`);
      assert.equal(/from ['"]three['"]/.test(src), false, `Zero-Three violation in ${rel}`);
    }
  }
  for (const img of ['assets/portraits/char_orlov.png', 'assets/portraits/char_cross.png', 'assets/portraits/char_nyx7.png']) {
    assert.ok(fs.existsSync(path.join(ROOT, img)), `Missing generated portrait ${img}`);
  }
});
