// Ironreef v5.0 Milestone 4 Verification Suite:
// XR-130 Atomic CRC32 Saves, Day-1 i18n Pseudo/RTL, Anti-Overlap HUD Solver,
// Harding <= 3 Hz Flash Guard, Multi-Device Input Glyphs, 4 Audio Dynamic Range Presets,
// <= 32 Voice Budget Pool, Manifest-Gated Stem/VO Player, and 32:9/Deck Styles.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  crc32Hex,
  exportProfileJson,
  importProfileJson,
  loadProfileVerified,
  saveProfileAtomic,
} from '../src/ui/panels/v5_save_profile.mjs';
import {
  V5_HUD_POLISH_CSS,
  resolveHudMarkerOverlaps,
} from '../src/ui/panels/v5_hud_layout_solver.mjs';
import {
  HardingFlashGuard,
  getActionGlyph,
} from '../src/ui/panels/v5_accessibility_and_input_glyphs.mjs';
import {
  applyDocumentDirection,
  getAllLocaleKeys,
  getLocaleTable,
  initI18n,
  t,
} from '../src/i18n/index.mjs';
import {
  AUDIO_DYNAMIC_RANGE_ORDER,
  AUDIO_DYNAMIC_RANGE_PRESETS,
  VoicePoolBudget,
  applyDynamicRangePreset,
} from '../src/audio/v5_dynamic_range_and_bus.mjs';
import { V5StemAndVOPlayer } from '../src/audio/v5_stem_and_vo_player.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockStorage() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('UI5-01: XR-130 CRC32 atomic saves round-trip, recover from .bak on corruption, and verify export/import', () => {
  const storage = createMockStorage();
  const key = 'ironreef_profile_v1';
  assert.equal(crc32Hex('123456789'), 'cbf43926');

  // First save writes v5 envelope
  assert.equal(saveProfileAtomic(storage, key, { salvageBank: 500, selectedFrameId: 'breaker' }), true);
  // Second save backs up first save to .bak before updating primary
  assert.equal(saveProfileAtomic(storage, key, { salvageBank: 1200, selectedFrameId: 'goliath' }), true);
  assert.ok(storage.getItem(`${key}.bak`));

  const clean = loadProfileVerified(storage, key);
  assert.equal(clean.recoveredFromBackup, false);
  assert.equal(clean.rawProfile.salvageBank, 1200);

  // Tamper primary payload to trigger CRC mismatch -> must recover .bak transparently
  const tampered = JSON.parse(storage.getItem(key));
  tampered.data.salvageBank = 999999;
  storage.setItem(key, JSON.stringify(tampered));
  const recovered = loadProfileVerified(storage, key);
  assert.equal(recovered.recoveredFromBackup, true);
  assert.equal(recovered.rawProfile.salvageBank, 500);

  // Legacy plain v4 JSON migrates cleanly
  const legacyStore = createMockStorage();
  legacyStore.setItem(key, JSON.stringify({ salvageBank: 777, selectedFrameId: 'specter' }));
  const migrated = loadProfileVerified(legacyStore, key);
  assert.equal(migrated.version, 4);
  assert.equal(migrated.rawProfile.salvageBank, 777);

  // Export & import validation + tamper rejection
  const exported = exportProfileJson({ salvageBank: 880, selectedFrameId: 'breaker' });
  const okImport = importProfileJson(exported);
  assert.equal(okImport.ok, true);
  assert.equal(okImport.data.salvageBank, 880);

  const badObj = JSON.parse(exported);
  badObj.data.salvageBank = 99999;
  assert.equal(importProfileJson(JSON.stringify(badObj)).ok, false);
});

test('UI5-02: Day-1 i18n maintains en-US/pseudo key parity, >= 1.35x expansion, and RTL direction parsing', () => {
  const enKeys = getAllLocaleKeys('en-US');
  const pseudoKeys = getAllLocaleKeys('pseudo');
  assert.deepEqual(pseudoKeys.sort(), enKeys.sort(), 'pseudo.json keys must exactly match en-US.json');

  const enTbl = getLocaleTable('en-US');
  const pseudoTbl = getLocaleTable('pseudo');
  let enLen = 0;
  let psLen = 0;
  for (const k of enKeys) {
    enLen += enTbl[k].length;
    psLen += pseudoTbl[k].length;
  }
  const ratio = psLen / enLen;
  assert.ok(ratio >= 1.35, `pseudo expansion ratio must be >= 1.35, got ${ratio.toFixed(2)}`);

  const init = initI18n('?lang=pseudo&dir=rtl');
  assert.equal(init.locale, 'pseudo');
  assert.equal(init.dir, 'rtl');
  assert.ok(t('title.deploy').startsWith('[!!!'));

  const mockDoc = { documentElement: { lang: '', dir: '', dataset: {} } };
  applyDocumentDirection(mockDoc);
  assert.equal(mockDoc.documentElement.lang, 'en-XA');
  assert.equal(mockDoc.documentElement.dir, 'rtl');

  initI18n('');
});

test('UI5-03: resolveHudMarkerOverlaps separates BELL [F] marker from active MINE DETONATED toast and siblings', () => {
  const markers = [
    { id: 'bell', origIndex: 0, x: 640, y: 600, width: 88, height: 58 },
    { id: 'vault', origIndex: 1, x: 642, y: 602, width: 88, height: 58 },
  ];
  const obstacles = [{ x: 640, y: 600, width: 210, height: 34 }];
  const resolved = resolveHudMarkerOverlaps(markers, obstacles, {
    width: 1280,
    height: 720,
    minX: 36,
    maxX: 1150,
    minY: 88,
    maxY: 610,
  });

  const overlaps = (a, b) =>
    Math.abs(a.x - b.x) < (a.width + b.width) * 0.5 &&
    Math.abs(a.y - b.y) < (a.height + b.height) * 0.5;

  assert.equal(overlaps(resolved[0], obstacles[0]), false, 'marker 0 must clear toast obstacle');
  assert.equal(overlaps(resolved[1], obstacles[0]), false, 'marker 1 must clear toast obstacle');
  assert.equal(overlaps(resolved[0], resolved[1]), false, 'sibling markers must not overlap');
});

test('UI5-04: HardingFlashGuard enforces <= 3 flashes/sec normally and <= 1 flash/sec capped in reducedFlash mode', () => {
  const guard = new HardingFlashGuard({ reducedFlash: false, maxPerSec: 3 });
  assert.equal(guard.tryFlash(1000, 0.8).allowed, true);
  assert.equal(guard.tryFlash(1200, 0.8).allowed, true);
  assert.equal(guard.tryFlash(1400, 0.8).allowed, true);
  const fourth = guard.tryFlash(1600, 0.8);
  assert.equal(fourth.allowed, false);
  assert.equal(guard.tryFlash(2050, 0.8).allowed, true, 'rolling window must free oldest slot after 1000ms');

  guard.setReducedFlash(true);
  const rGuard = new HardingFlashGuard({ reducedFlash: true, maxPerSec: 3 });
  const firstRed = rGuard.tryFlash(5000, 0.9);
  assert.equal(firstRed.allowed, true);
  assert.ok(firstRed.alpha <= 0.32, 'reducedFlash must cap alpha <= 0.32');
  assert.equal(rGuard.tryFlash(5400, 0.9).allowed, false);
});

test('UI5-05: getActionGlyph returns distinct KBM, Xbox, DualSense, Deck, and custom rebound glyphs', () => {
  assert.equal(getActionGlyph('sonar', 'kbm', { sonar: 'KeyR' }), 'R');
  assert.equal(getActionGlyph('sonar', 'xbox'), 'LB');
  assert.equal(getActionGlyph('sonar', 'dualsense'), 'L1');
  assert.equal(getActionGlyph('magLock', 'deck'), 'L4');
  assert.equal(getActionGlyph('firePrimary', 'dualsense'), 'R2');
  assert.equal(getActionGlyph('firePrimary', 'xbox'), 'RT');
});

test('UI5-06: AUDIO_DYNAMIC_RANGE_PRESETS configures all 4 presets including tv_speakers 95 Hz HPF', () => {
  assert.deepEqual([...AUDIO_DYNAMIC_RANGE_ORDER], ['full_cinema', 'night_mode', 'headphones', 'tv_speakers']);
  assert.equal(AUDIO_DYNAMIC_RANGE_PRESETS.tv_speakers.hpfHz, 95);

  const comp = {
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
  };
  const makeup = { gain: { value: 1 } };
  const hpf = { frequency: { value: 20 } };

  applyDynamicRangePreset({ currentTime: 1.0 }, { compressor: comp, makeupGain: makeup, speakerHpf: hpf }, 'tv_speakers');
  assert.equal(hpf.frequency.value, 95);
  assert.equal(comp.threshold.value, -18);

  applyDynamicRangePreset({ currentTime: 2.0 }, { compressor: comp, makeupGain: makeup, speakerHpf: hpf }, 'night_mode');
  assert.equal(comp.ratio.value, 8.5);
  assert.ok(makeup.gain.value > 1.25);
});

test('UI5-07: VoicePoolBudget strictly caps concurrent spatial voices at <= 32 via priority stealing', () => {
  const pool = new VoicePoolBudget(32);
  let lowStopped = false;
  pool.register({ id: 'low_old', priority: 10, startedAt: 1, stop: () => { lowStopped = true; } });
  for (let i = 0; i < 31; i++) {
    pool.register({ id: `hi_${i}`, priority: 80, startedAt: 10 + i });
  }
  assert.equal(pool.getActiveCount(), 32);
  pool.register({ id: 'boss_roar', priority: 100, startedAt: 500 });
  assert.equal(pool.getActiveCount(), 32);
  assert.equal(lowStopped, true, 'lowest-priority oldest voice must be stolen');
  assert.equal(pool.stolenCount, 1);
});

test('UI5-08: V5StemAndVOPlayer performs ZERO fetches without manifest declarations', async () => {
  const player = new V5StemAndVOPlayer();
  let calls = 0;
  const mockFetch = async () => { calls += 1; return { ok: false }; };
  player.configureManifest(null);
  const res = await player.loadDeclaredStems(mockFetch);
  assert.equal(res.loaded, 0);
  assert.equal(res.usingStems, false);
  assert.equal(calls, 0);

  const decl = player.configureManifest({
    stems: { explore: './assets/audio/music/explore.ogg', boss: './assets/audio/music/boss.ogg' },
    vo: { ch1_intro: './assets/audio/vo/ch1_intro.ogg' },
  });
  assert.deepEqual(decl, { stemsDeclared: 2, voDeclared: 1 });
  assert.equal(player.fetchCount, 0);
});

test('UI5-09: ironreef_ui.mjs mounts inside #hud-safezone and V5 CSS enforces Deck 12px, 150ms trail, 210/140ms modals, and RTL', () => {
  const uiSrc = readText('src/ui/ironreef_ui.mjs');
  assert.ok(uiSrc.includes("getElementById('hud-safezone')"), 'HUD must mount inside #hud-safezone');
  assert.ok(uiSrc.includes('resolveHudMarkerOverlaps'), 'HUD markers must run anti-overlap solver');
  assert.ok(uiSrc.includes('flashGuard.tryFlash'), 'hit vignette flashes must pass through HardingFlashGuard');
  assert.ok(V5_HUD_POLISH_CSS.includes('150ms'), 'missing 150ms delayed ghost damage bar');
  assert.ok(V5_HUD_POLISH_CSS.includes('210ms') && V5_HUD_POLISH_CSS.includes('140ms'), 'missing 210/140ms modal transitions');
  assert.ok(V5_HUD_POLISH_CSS.includes('font-size: 12px'), 'missing >= 12px Deck typography floor');
  assert.ok(V5_HUD_POLISH_CSS.includes('rgba(13, 10, 18'), 'missing #0D0A12 obsidian-indigo surface tokens');
  assert.ok(V5_HUD_POLISH_CSS.includes('[dir="rtl"]'), 'missing RTL mirroring rules');
});

test('UI5-10: all new Milestone 4 modules stay <= 350 lines', () => {
  for (const rel of [
    'src/i18n/index.mjs',
    'src/ui/panels/v5_save_profile.mjs',
    'src/ui/panels/v5_hud_layout_solver.mjs',
    'src/ui/panels/v5_accessibility_and_input_glyphs.mjs',
    'src/audio/v5_dynamic_range_and_bus.mjs',
    'src/audio/v5_stem_and_vo_player.mjs',
  ]) {
    const lines = readText(rel).split(/\r?\n/).length;
    assert.ok(lines <= 350, `${rel} is ${lines} lines (> 350 limit)`);
  }
});
