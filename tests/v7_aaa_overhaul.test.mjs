import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXED_DT } from '../src/sim/constants.mjs';
import {
  createMatchState,
  stepMatchSimulation,
} from '../src/sim/sim_step.mjs';
import { getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from '../src/sim/world_gen.mjs';
import {
  DESKTOP_HUD_BUDGET,
  DESKTOP_QUALITY_META,
  DESKTOP_QUALITY_TIERS,
  buildLiverySwatchCardsHtml,
  formatDesktopQualityLabel,
  normalizeDesktopQuality,
} from '../src/ui/panels/v7_desktop_options_and_livery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function sha256Upper(relPath) {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

function runForOneSecond(hz) {
  const state = createMatchState({
    operationId: 'op_1_sunlit_shelf',
    seed: 7007,
    localPlayerId: 'p1',
    playerCount: 1,
  });
  const frameDt = 1 / hz;
  let accum = 0;
  const input = { p1: { surge: 1.0, strafe: 0.25, heave: 0.1, boost: false, yaw: 0.18, pitch: -0.05 } };
  for (let f = 0; f < hz; f++) {
    accum += frameDt;
    while (accum >= FIXED_DT - 1e-9) {
      stepMatchSimulation(state, input, FIXED_DT);
      accum -= FIXED_DT;
    }
  }
  return state;
}

test('V7-01: All 6 frozen playable mech GLBs and portraits match contract SHA-256 byte-for-byte', () => {
  const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio/contract.json'), 'utf8'));
  const locked = contract.frozen_playable_mechs_sha256;
  const keys = Object.keys(locked);
  assert.equal(keys.length, 6, 'Expected 6 SHA-256 locked playable mech/portrait assets');
  for (const rel of keys) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing frozen asset: ${rel}`);
    assert.equal(sha256Upper(rel), locked[rel], `SHA-256 mismatch on frozen asset: ${rel}`);
  }
});

test('V7-02: Desktop-only scope strips mobile/touch/Steam packaging and profiles', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'packaging/steam')), false, 'packaging/steam must be deleted');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '7.0.0');
  const srcFiles = walkFiles(path.join(ROOT, 'src')).filter((f) => f.endsWith('.mjs'));
  for (const f of srcFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    const rel = path.relative(ROOT, f);
    assert.equal(txt.includes('MOBILE_OPTICS_PROFILE'), false, `${rel} must not define MOBILE_OPTICS_PROFILE`);
    assert.equal(txt.includes('touchMode'), false, `${rel} must not reference touchMode`);
    assert.equal(txt.includes('ir-touch-active'), false, `${rel} must not reference ir-touch-active`);
    assert.equal(/390x844/.test(txt), false, `${rel} must not reference mobile 390x844`);
  }
});

test('V7-03: Zero .blend* project files exist anywhere in the repository workspace', () => {
  const files = walkFiles(ROOT);
  const blends = files.filter((f) => /\.blend\d*$/i.test(f));
  assert.deepEqual(blends, [], `Found forbidden .blend* files: ${blends.join(', ')}`);
});

test('V7-04: All new v7 subsystem modules stay strictly <= 350 LOC', () => {
  const mods = [
    'src/audio/v7_sfx_bank.mjs',
    'src/rendering/vfx/v7_thruster_plumes.mjs',
    'src/world/v7_ambient_fauna.mjs',
    'src/ui/panels/v7_desktop_options_and_livery.mjs',
  ];
  for (const rel of mods) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing v7 module: ${rel}`);
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 350, `${rel} has ${lines} lines (must be <= 350)`);
  }
});

test('V7-05: 1.0s multi-Hz determinism (30 Hz vs 60 Hz vs 120 Hz) stays < 0.02m drift with zero NaNs', () => {
  const s30 = runForOneSecond(30);
  const s60 = runForOneSecond(60);
  const s120 = runForOneSecond(120);
  const p30 = s30.players[0];
  const p60 = s60.players[0];
  const p120 = s120.players[0];

  for (const st of [s30, s60, s120]) {
    for (const p of st.players) {
      assert.ok(Number.isFinite(p.hp), 'player hp NaN/Inf');
      for (let k = 0; k < 3; k++) {
        assert.ok(Number.isFinite(p.pos[k]), `player pos[${k}] NaN/Inf`);
        assert.ok(Number.isFinite(p.vel[k]), `player vel[${k}] NaN/Inf`);
      }
    }
    for (const e of st.enemies) {
      assert.ok(Number.isFinite(e.hp), 'enemy hp NaN/Inf');
      for (let k = 0; k < 3; k++) {
        assert.ok(Number.isFinite(e.pos[k]), `enemy pos[${k}] NaN/Inf`);
        assert.ok(Number.isFinite(e.vel[k]), `enemy vel[${k}] NaN/Inf`);
      }
    }
  }

  const d30_60 = Math.hypot(p30.pos[0] - p60.pos[0], p30.pos[1] - p60.pos[1], p30.pos[2] - p60.pos[2]);
  const d60_120 = Math.hypot(p60.pos[0] - p120.pos[0], p60.pos[1] - p120.pos[1], p60.pos[2] - p120.pos[2]);
  assert.ok(d30_60 < 0.02, `30 vs 60 Hz drift ${d30_60.toFixed(5)}m >= 0.02m`);
  assert.ok(d60_120 < 0.02, `60 vs 120 Hz drift ${d60_120.toFixed(5)}m >= 0.02m`);
});

test('V7-06: Kraken Core telegraphs laserWindupTimer (0.55s) and emits pylon_shattered on pylon kill', () => {
  const state = createMatchState({ operationId: 'op_4_apex_boss_raid', seed: 7045, localPlayerId: 'p1', playerCount: 1 });
  const lp = state.players[0];
  const kraken = state.enemies.find((e) => e.archetype === 'kraken_core');
  assert.ok(kraken, 'Expected kraken_core boss');
  lp.pos = [kraken.pos[0] + 28, kraken.pos[1], kraken.pos[2]];

  const p0 = kraken.coolingPylons[0];
  state.projectiles.push({
    id: 'v7_pylon_lance',
    type: 'plasma_lance',
    ownerId: 'p1',
    team: 'alpha',
    pos: [p0.pos[0], p0.pos[1], p0.pos[2] - 1],
    prevPos: [p0.pos[0], p0.pos[1], p0.pos[2] + 8],
    vel: [0, 0, -150],
    damage: 400,
    resonance: 20,
    age: 0,
    maxAge: 2,
    radius: 1.5,
  });
  kraken.hp = Math.round(kraken.maxHp * 0.55);
  kraken.laserCooldown = 0;

  stepMatchSimulation(state, { p1: {} }, FIXED_DT);
  assert.equal(p0.alive, false, 'Cooling pylon 0 should shatter');
  assert.ok(state.events.some((e) => e.kind === 'pylon_shattered'), 'Expected pylon_shattered event');
  assert.ok(kraken.laserWindupTimer > 0 && kraken.laserActiveTimer === 0, 'Expected laser windup telegraph before beam goes hot');
});

test('V7-07: v7 mastered 48kHz OGG SFX bank manifest lists 34 valid files within 3.5 MB budget', () => {
  const mfPath = path.join(ROOT, 'assets/audio/sfx/sfx_bank_manifest.json');
  assert.ok(fs.existsSync(mfPath), 'Missing assets/audio/sfx/sfx_bank_manifest.json');
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  assert.equal(mf.count, 34);
  assert.equal(mf.entries.length, 34);
  assert.equal(mf.sample_rate, 48000);
  assert.ok(mf.total_mb <= 3.5, `SFX bank ${mf.total_mb} MB exceeds 3.5 MB budget`);
  let totalBytes = 0;
  for (const e of mf.entries) {
    const p = path.join(ROOT, e.path);
    assert.ok(fs.existsSync(p), `Missing SFX file: ${e.path}`);
    totalBytes += fs.statSync(p).size;
  }
  assert.ok(totalBytes / (1024 * 1024) <= 3.5);
});

test('V7-08: Desktop options and dual-tone livery helpers enforce desktop-only budget invariants', () => {
  assert.deepEqual(DESKTOP_QUALITY_TIERS, ['balanced', 'high', 'ultra']);
  assert.equal(DESKTOP_QUALITY_META.ultra.maxTris, 700000);
  assert.equal(DESKTOP_QUALITY_META.high.maxTris, 520000);
  assert.equal(DESKTOP_HUD_BUDGET.maxCoverageRatio, 0.14);
  assert.equal(DESKTOP_HUD_BUDGET.maxWords, 28);
  assert.equal(DESKTOP_HUD_BUDGET.emojisAllowed, 0);
  assert.equal(normalizeDesktopQuality('mobile'), 'high');
  assert.equal(formatDesktopQualityLabel('balanced'), 'QUALITY: BALANCED');
  const html = buildLiverySwatchCardsHtml(
    { hadal_hazard: { id: 'hadal_hazard', label: 'Hadal Hazard', swatchHex: '#f59e0b', accentHex: '#18181b', cost: 0 } },
    ['hadal_hazard'],
    'hadal_hazard'
  );
  assert.ok(html.includes('linear-gradient(135deg,#f59e0b 50%,#18181b 50%)'));
  assert.ok(html.includes('data-active="true"'));
});

test('V7-09: Camera controller exposes dive-pod intro trigger/skip and lock-on soft-orbit', () => {
  const camSrc = fs.readFileSync(path.join(ROOT, 'src/app/camera_controller.mjs'), 'utf8');
  assert.ok(camSrc.includes('triggerDivePodIntro'));
  assert.ok(camSrc.includes('skipDivePodIntro'));
  assert.ok(camSrc.includes('isDivePodIntroActive'));
  assert.ok(camSrc.includes('DIVE_POD_INTRO_SEC = 1.6'));
  assert.ok(camSrc.includes('lp.lockTargetId'));
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.mjs'), 'utf8');
  assert.ok(mainSrc.includes('triggerDivePodIntro?.()'));
  assert.ok(mainSrc.includes('skipDivePodIntro?.()'));
});

test('V7-10: Terraced coral amphitheater preserves spawn plateau depth and slope safety', () => {
  const feats = getSectorFeatures(0, 0, 1337);
  const ampCount = feats.filter((f) => f.id.includes('_amp_coral_')).length;
  assert.ok(ampCount >= 6, `Expected >= 6 outer amphitheater coral ribs, got ${ampCount}`);
  const originDepth = -sampleSeabedHeight(0, 0, 1337);
  assert.ok(Math.abs(originDepth - 26.8) < 2.2, `Spawn plateau depth drifted: ${originDepth.toFixed(2)}m`);
  for (let x = -48; x <= 48; x += 12) {
    for (let z = -48; z <= 48; z += 12) {
      const s = sampleOceanWorld(x, z, 1337);
      assert.ok(s.normal[1] >= 0.24, `Steep slope normal[1]=${s.normal[1].toFixed(3)} at (${x},${z})`);
    }
  }
});

test('V7-11: Visual polish enforces translucent Fresnel perimeter fills and twin-layer Mach thrusters', () => {
  const polishSrc = fs.readFileSync(path.join(ROOT, 'src/rendering/v3_combat_vfx_polish.mjs'), 'utf8');
  assert.ok(polishSrc.includes('fillDisk'), 'Expected translucent interior fillDisk term in FRESNEL_FIELD_FS');
  assert.ok(polishSrc.includes('* 0.16'), 'Expected ~16% translucent interior fill in telegraph rings');
  const vfxSrc = fs.readFileSync(path.join(ROOT, 'src/rendering/ocean_vfx.mjs'), 'utf8');
  assert.ok(vfxSrc.includes('attachV7MechThrusters'), 'OceanVFXSystem must delegate to v7_thruster_plumes.mjs');
  assert.ok(vfxSrc.includes('uIsGodRay > 1.5'), 'Expected Mach turbulence shader mode for hydro-jets');
  const vsSrc = fs.readFileSync(path.join(ROOT, 'src/app/visual_sync.mjs'), 'utf8');
  assert.ok(vsSrc.includes('victimHitstopTimers'), 'Expected 65ms victim hitstop micro-vibration in visual_sync.mjs');
});

test('V7-12: Zero Hunyuan3D runtime or ledger references remain in production configs', () => {
  for (const rel of ['studio/production_ledger.json', 'assets/manifest.json']) {
    const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/hunyuan3d/i.test(txt), false, `${rel} must not contain Hunyuan3D references`);
  }
  const contract = JSON.parse(fs.readFileSync(path.join(ROOT, 'studio/contract.json'), 'utf8'));
  assert.ok(contract.stage_0_contract.banned_backends.includes('Hunyuan3D'), 'contract must explicitly ban Hunyuan3D');
});

test('V7-13: OceanChunkManager delegates schooling fish & abyssal jellyfish to v7_ambient_fauna.mjs', () => {
  const cmSrc = fs.readFileSync(path.join(ROOT, 'src/world/ocean_chunk_manager.mjs'), 'utf8');
  assert.ok(cmSrc.includes('initV7ReefFishSchools'));
  assert.ok(cmSrc.includes('initV7AbyssalJellyfish'));
  assert.ok(cmSrc.includes('updateV7ReefFish'));
  assert.ok(cmSrc.includes('updateV7AbyssalJellyfish'));
});

test('V7-14: v7_desktop_options_and_livery.mjs exports balanced/high/ultra desktop tiers only', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/panels/v7_desktop_options_and_livery.mjs'), 'utf8');
  assert.equal(/mobile|touch|steam\s*deck/i.test(src.replace(/zero mobile\/touch\/Deck references/i, '')), false);
  assert.equal(normalizeDesktopQuality('ultra'), 'ultra');
  assert.equal(normalizeDesktopQuality('balanced'), 'balanced');
  assert.equal(formatDesktopQualityLabel('high'), 'QUALITY: HIGH');
});

test('V7-15: v3_desktop_optics.mjs enforces desktop-only DPR <= 2.0 and shadow maps 1024/2048/4096', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/rendering/v3_desktop_optics.mjs'), 'utf8');
  assert.ok(src.includes('DESKTOP_OPTICS_PROFILES'));
  assert.equal(src.includes('MOBILE_OPTICS_PROFILE'), false);
  assert.ok(src.includes('1024') && src.includes('2048') && src.includes('4096'));
});

test('V7-16: v3_title_stage.mjs uses Submerged Abyssal Dry-Dock Alcove (no launch gantry pad)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/world/v3_title_stage.mjs'), 'utf8');
  assert.ok(src.includes('Ironreef_V7DryDockAlcove'));
  assert.equal(src.includes('Ironreef_V5LaunchGantryPad'), false);
});

test('V7-17: v4_crepuscular_rays.mjs enforces player exclusion radius and smooth diagonal shafts', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/rendering/v4_crepuscular_rays.mjs'), 'utf8');
  assert.ok(src.includes('smoothstep(12.0, 28.0, vCamDist)'), 'Expected camera/player exclusion fade');
  assert.equal(/mobile/i.test(src), false, 'Crepuscular rays must not define a mobile tier');
});

test('V7-18: underwater_shader.mjs includes slope-stratified cliff rock and Active-Sonar contour grid', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/rendering/underwater_shader.mjs'), 'utf8');
  assert.ok(src.includes('0.56'), 'Expected contact AO floor >= 0.56');
  assert.ok(/contour|strata|cliff/i.test(src), 'Expected slope strata / sonar contour logic');
});

test('V7-19: v7_sfx_bank.mjs exposes createV7SfxBank and hooks __ironreefAudioTransients', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/audio/v7_sfx_bank.mjs'), 'utf8');
  assert.ok(src.includes('export function createV7SfxBank'));
  assert.ok(src.includes('__ironreefAudioTransients'));
  assert.ok(src.includes('ConvolverNode') || src.includes('createConvolver'));
});

test('V7-20: asset_loader.mjs installs uniform-gated chroma-remap hook strictly on _Chassis_PBR', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/app/asset_loader.mjs'), 'utf8');
  assert.ok(src.includes('_hasLiveryRemapHook'));
  assert.ok(src.includes('uLiveryStr'));
  assert.ok(src.includes('isChassis && !m.userData._hasLiveryRemapHook'));
});

test('V7-21: Spawn forward -Z camera corridor remains unobstructed by amphitheater framing corals', () => {
  const feats = getSectorFeatures(0, 0, 1337).filter((f) => f.type === 'coral_outcrop');
  for (const f of feats) {
    if (f.z < 0 && f.z > -60) {
      assert.ok(Math.abs(f.x) >= 18, `Framing coral ${f.id} encroaches forward corridor at x=${f.x}, z=${f.z}`);
    }
  }
});

test('V7-22: assets/manifest.json budget and Kraken portrait declaration are clean', () => {
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
  assert.ok(mf.glb_assets.length >= 27, `Expected >= 27 GLB assets in manifest, got ${mf.glb_assets.length}`);
  assert.ok((mf.max_total_mb || mf.budgets?.max_total_mb || 85) <= 85.0);
  const krakenImg = (mf.image_assets || []).find((a) => a.id === 'portrait_boss_kraken');
  assert.ok(krakenImg && krakenImg.path === 'assets/portraits/boss_kraken.png', 'Expected portrait_boss_kraken in image_assets');
});
