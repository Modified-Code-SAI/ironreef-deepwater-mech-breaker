// Ironreef v12.0: Pure Simulation Tests — Mech Suit Upgrades, Chassis Evolutions,
// Continuous Play Rewards, 8 Side Quests, Universal Wayfinding, Difficulty,
// Save Integrity, Multi-Hz Determinism, LOC & Zero-DOM Guards.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  V12_CORE_SYSTEMS,
  V12_CORE_SYSTEM_ORDER,
  V12_FRAME_EVOLUTIONS,
  addFrameMasteryXp,
  computeCoreSystemCost,
  computeFrameMasteryRank,
  computeMechAdvancementModifiers,
  craftWeaponBlueprint,
  equipFrameModule,
  normalizeCoreUpgrades,
  normalizeFrameMasteryXp,
  purchaseCoreSystemUpgrade,
  purchaseFrameModule,
} from '../src/sim/v12_mech_advancements.mjs';
import {
  MAX_PILOT_LEVEL,
  MAX_BOUNTIES_PER_DAY,
  PLAYTIME_SUPPLY_DROP_SEC,
  V12_BOUNTY_CATALOG,
  V12_DAILY_STREAK_REWARDS,
  claimBountyReward,
  claimDailyStreakReward,
  claimLevelReward,
  claimSupplyDrop,
  computeDefeatTelemetryBonus,
  computePilotLevelFromXp,
  countUnclaimedRewards,
  createDefaultV12RewardsState,
  isDailyStreakClaimable,
  normalizeV12RewardsState,
  recordPlayActivity,
} from '../src/sim/v12_rewards_and_progression.mjs';
import {
  V12_DIFFICULTY_PRESETS,
  V12_SIDE_QUESTS,
  applyDifficultyToMatchState,
  createDefaultV12QuestsState,
  getQuestWorldPos,
  resolveUnifiedWaypoint,
  stepV12SideQuests,
} from '../src/sim/v12_wayfinding_and_quests.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { FIXED_DT } from '../src/sim/constants.mjs';
import { sampleSeabedHeight } from '../src/sim/world_gen.mjs';
import { extractV8SaveFromMatchState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { shouldExcludeObjectFromGtao } from '../src/rendering/v12_hdri_gtao_optics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sha256Upper = (rel) =>
  crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').toUpperCase();

test('V12-01. 5 Core Mech Systems, hyperbolic armor EHP, Mastery Ranks 1-5 & blueprint crafting work', () => {
  assert.equal(V12_CORE_SYSTEM_ORDER.length, 5);
  const legacy = normalizeCoreUpgrades({ pressure_hull: 2, cavitation_jets: 1, resonance_winch: 3 });
  assert.equal(legacy.pressure_hull, 2);
  assert.equal(legacy.weapon_core, 0);
  assert.equal(legacy.sonar_optics, 0);

  const prof = { salvageBank: 25000, upgrades: { ...legacy }, frameMasteryXp: {} };
  for (const sysId of V12_CORE_SYSTEM_ORDER) {
    assert.ok(computeCoreSystemCost(sysId, 0) > 0);
    const res = purchaseCoreSystemUpgrade(prof, sysId);
    assert.equal(res.ok, true, `Expected upgrade ok for ${sysId}`);
    assert.equal(res.newTier, legacy[sysId] + 1);
  }
  const poor = { salvageBank: 10, upgrades: {} };
  assert.equal(purchaseCoreSystemUpgrade(poor, 'weapon_core').reason, 'funds');

  // Frame Mastery Rank 1 -> 5 unlocks all evolutions cleanly
  const evo = addFrameMasteryXp(prof, 'breaker', 3100);
  assert.equal(evo.leveledUp, true);
  assert.equal(evo.newRank, 5);
  assert.equal(computeFrameMasteryRank(prof.frameMasteryXp.breaker, 'breaker').unlockedEvolutions.length, 4);
  assert.equal(V12_FRAME_EVOLUTIONS.goliath.length, 4);
  assert.equal(V12_FRAME_EVOLUTIONS.specter.length, 4);

  // Hyperbolic armor never hits 100% immortality even at max upgrades
  const maxed = computeMechAdvancementModifiers(
    'goliath',
    { pressure_hull: 5, cavitation_jets: 5, weapon_core: 5, resonance_winch: 5, sonar_optics: 5 },
    { goliath: 5000 },
    ['goliath_aegis_bulwark'],
    5
  );
  assert.ok(maxed.armorMitigation > 0 && maxed.armorMitigation < 0.60, `Armor must stay capped < 0.60, got ${maxed.armorMitigation}`);
  assert.ok(maxed.damageMult > 1.5 && maxed.coolMult > 1.5 && maxed.sonarRangeMult >= 2.0);
  assert.equal(maxed.thrusterVisualTier, 5);
  assert.ok(maxed.powerRating > 1200);

  // Module purchase/equip + early weapon crafting
  const modRes = purchaseFrameModule(prof, 'breaker_twin_overclock');
  assert.equal(modRes.ok, true);
  assert.equal(equipFrameModule(prof, 'breaker', 'breaker_twin_overclock').ok, true);
  const camp = { unlockedWeaponIds: ['twin_autocannon', 'acoustic_torpedo'] };
  assert.equal(craftWeaponBlueprint(prof, camp, 'thermal_plasma_lance').ok, true);
  assert.ok(camp.unlockedWeaponIds.includes('thermal_plasma_lance'));
  assert.equal(craftWeaponBlueprint(prof, camp, 'thermal_plasma_lance').reason, 'owned');
});

test('V12-02. Continuous play rewards: XP levels 1-25, 3-min Supply Drops, Daily Streak & Bounties', () => {
  assert.equal(MAX_PILOT_LEVEL, 25);
  assert.equal(V12_DAILY_STREAK_REWARDS.length, 7);
  assert.equal(V12_BOUNTY_CATALOG.length, 12);

  const prof = { salvageBank: 400, unlockedLiveries: ['pelagic_standard'], sinkInventory: {}, frameMasteryXp: {} };
  const rew = createDefaultV12RewardsState(12345);
  assert.equal(rew.activeBounties.length, 3);
  assert.equal(isDailyStreakClaimable(rew, '2026-12-23'), true);

  // Active diving fills the 3-minute Supply Drop & levels up Pilot
  const evts = recordPlayActivity(rew, prof, 'diveSec', PLAYTIME_SUPPLY_DROP_SEC + 10, { frameId: 'breaker' });
  assert.equal(rew.supplyDropsReady, 1);
  assert.ok(evts.some((e) => e.kind === 'v12_supply_drop_ready'));
  assert.ok(evts.some((e) => e.kind === 'v12_level_up'));

  const dropRes = claimSupplyDrop(prof, rew, 777);
  assert.equal(dropRes.ok, true);
  assert.ok(dropRes.salvage >= 180 && prof.salvageBank > 400);
  assert.equal(claimSupplyDrop(prof, rew, 777).reason, 'none');

  const lv = computePilotLevelFromXp(rew.pilotXp).level;
  assert.ok(lv >= 2);
  const lvClaim = claimLevelReward(prof, rew, 2);
  assert.equal(lvClaim.ok, true);
  assert.equal(claimLevelReward(prof, rew, 2).reason, 'claimed');

  const daily = claimDailyStreakReward(prof, rew, '2026-12-23');
  assert.equal(daily.ok, true);
  assert.equal(claimDailyStreakReward(prof, rew, '2026-12-23').reason, 'already_claimed');
  assert.equal(rew.streakDay, 2);

  // Force complete first active bounty via activity
  const b0 = rew.activeBounties[0];
  recordPlayActivity(rew, prof, b0.metric, b0.goal, { frameId: 'breaker' });
  assert.equal(b0.completed, true);
  const bClaim = claimBountyReward(prof, rew, b0.id, 99);
  assert.equal(bClaim.ok, true);
  assert.notEqual(rew.activeBounties[0].id, b0.id, 'Claiming a bounty must rotate in a fresh one');

  // Defeat telemetry guarantees zero wasted dives
  const def = computeDefeatTelemetryBonus(1000, 120);
  assert.equal(def.retainedSalvage, 350);
  assert.ok(def.totalCr > 450);

  // Normalize round-trip keeps all progress safe
  const norm = normalizeV8SaveState({ difficulty: 'veteran' });
  assert.equal(norm.difficulty, 'veteran');
  const rNorm = normalizeV12RewardsState(rew);
  assert.equal(rNorm.totalBountiesClaimed, 1);
  assert.equal(countUnclaimedRewards(rew, '2026-12-24') >= 1, true);
});

test('V12-03. Universal Wayfinding, 8 Side Quests & Difficulty presets work cleanly', () => {
  assert.equal(V12_SIDE_QUESTS.length, 8);
  assert.ok(V12_DIFFICULTY_PRESETS.explorer && V12_DIFFICULTY_PRESETS.standard && V12_DIFFICULTY_PRESETS.veteran);

  const st = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1337, openWorldCampaign: true, wingmanMode: 'solo' });
  const lp = st.players[0];

  // Initial M1 step 1 guidance clearly says Press [Q] to Ping Sonar
  const wp1 = resolveUnifiedWaypoint(st, lp);
  assert.equal(wp1.kind, 'objective');
  assert.ok(wp1.plainAction.includes('[Q]'), `Expected plain [Q] cue, got ${wp1.plainAction}`);
  assert.ok(Number.isFinite(wp1.distanceM) && wp1.depthCue.length > 0);

  // Tracking a side quest overrides active waypoint cleanly
  st.v12Quests.trackedQuestId = 'sq_reef_signal';
  const wpSq = resolveUnifiedWaypoint(st, lp);
  assert.equal(wpSq.kind, 'side_quest');
  assert.equal(wpSq.badge, 'SIDE QUEST');

  // Deep side quest flags Suit Upgrade warning when player is Mk I
  st.v12Quests.trackedQuestId = 'sq_floor_survey';
  const wpDeep = resolveUnifiedWaypoint(st, lp);
  assert.ok(wpDeep.suitWarning && wpDeep.suitWarning.includes('[I]'));

  // Stepping onto sq_reef_signal completes it via human discovery
  const qPos = getQuestWorldPos(V12_SIDE_QUESTS[0], 1337);
  lp.pos = [...qPos];
  const done = stepV12SideQuests(st, []);
  assert.ok(done.some((e) => e.questId === 'sq_reef_signal'));
  assert.ok(st.v12Quests.completedQuestIds.includes('sq_reef_signal'));

  // Event-based side quests advance cleanly
  stepV12SideQuests(st, [{ kind: 'parry_success' }, { kind: 'parry_success' }]);
  assert.ok(st.v12Quests.completedQuestIds.includes('sq_parry_trial'));

  // Every side quest sits grounded near sampleSeabedHeight
  for (const q of V12_SIDE_QUESTS) {
    const p = getQuestWorldPos(q, 1337);
    const gy = sampleSeabedHeight(p[0], p[2], 1337);
    assert.ok(p[1] <= Math.max(-14, gy + 4.5), `Side quest ${q.id} floating above seabed`);
  }
});

test('V12-04. 1.0s multi-Hz determinism with v12 upgrades & hover stabilization stays < 0.02m drift', () => {
  const runAtHz = (hz) => {
    const st = createMatchState({
      operationId: 'op_1_sunlit_shelf',
      seed: 1204,
      openWorldCampaign: true,
      wingmanMode: 'solo',
      upgrades: { pressure_hull: 2, cavitation_jets: 2, weapon_core: 2, resonance_winch: 1, sonar_optics: 1 },
    });
    const lp = st.players[0];
    const dt = 1 / hz;
    let acc = 0;
    const ctrl = { [lp.id]: { surge: 0.75, strafe: 0.15, heave: 0, yawDelta: 0.25, pitchDelta: 0 } };
    for (let i = 0; i < hz; i++) {
      acc += dt;
      while (acc >= FIXED_DT - 1e-9) {
        stepMatchSimulation(st, ctrl, FIXED_DT);
        acc -= FIXED_DT;
      }
    }
    return [...lp.pos];
  };
  const p30 = runAtHz(30);
  const p60 = runAtHz(60);
  const p120 = runAtHz(120);
  for (let i = 0; i < 3; i++) {
    assert.ok(Number.isFinite(p60[i]));
    assert.ok(Math.abs(p30[i] - p60[i]) < 0.02);
    assert.ok(Math.abs(p120[i] - p60[i]) < 0.02);
  }
});

test('V12-05. All v12_*.mjs modules stay <= 350 LOC, zero DOM in sim/, and frozen SHA-256 locks intact', () => {
  const walkV12 = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkV12(full);
      else if (/^v12_.*\.mjs$/.test(ent.name)) {
        const src = fs.readFileSync(full, 'utf8');
        const loc = src.split(/\r?\n/).length;
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        assert.ok(loc <= 350, `${rel} exceeded 350 LOC (${loc})`);
        if (rel.startsWith('src/sim/')) {
          const stripped = src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '');
          assert.ok(!/\b(document|window|Math\.random)\b|from\s+['"]three['"]/.test(stripped), `Zero-DOM violation in ${rel}`);
        }
      }
    }
  };
  walkV12(path.join(ROOT, 'src'));
  const contract = JSON.parse(readText('studio/contract.json'));
  for (const [rel, hash] of Object.entries(contract.frozen_playable_mechs_sha256)) {
    assert.equal(sha256Upper(rel), hash, `Frozen SHA-256 modified: ${rel}`);
  }
  assert.equal(JSON.parse(readText('package.json')).version, '7.0.0');
  assert.ok(V12_CORE_SYSTEMS.pressure_hull.maxTier === 5);
  assert.ok(createDefaultV12QuestsState().completedQuestIds.length === 0);
});

test('V12-06. Persistence, all 5 live stats, anti-spam bounty cap & live difficulty rescale', () => {
  const up = normalizeCoreUpgrades({ pressure_hull: 5, cavitation_jets: 5, weapon_core: 5, resonance_winch: 5, sonar_optics: 5 });
  assert.equal(up.pressure_hull, 5); assert.equal(up.weapon_core, 5); assert.equal(up.sonar_optics, 5);
  const mx = normalizeFrameMasteryXp({ breaker: 1234, goliath: 500, specter: 99 });
  assert.equal(mx.breaker, 1234); assert.equal(mx.goliath, 500);

  // Live hpBonus updates maxHp mid-dive + overdriveDurationBonus + overdriveShieldBonus + breachDamageMult + weakPointMult
  const st = createMatchState({
    operationId: 'op_1_sunlit_shelf', seed: 1206, openWorldCampaign: true, wingmanMode: 'solo',
    localFrameId: 'goliath', upgrades: up, frameMasteryXp: { goliath: 3200 },
  });
  const lp = st.players[0];
  const baseMaxHp = lp.maxHp;
  stepMatchSimulation(st, {}, FIXED_DT);
  assert.ok(lp.maxHp > baseMaxHp, `Expected live mastery hpBonus to raise maxHp (${lp.maxHp} vs ${baseMaxHp})`);
  assert.ok(lp._v12Mods.weakPointMult > 1.25 && lp._v12Mods.breachDamageMult > 1.5 && lp._v12Mods.overdriveShieldBonus > 0);
  lp.overdriveCharge = 100;
  stepMatchSimulation(st, { [lp.id]: { overdrive: true } }, FIXED_DT);
  assert.ok(lp.overdriveShieldHp > 160, `Expected Overdrive shield bonus, got ${lp.overdriveShieldHp}`);

  // Anti-spam blocks idle [Q]/[R] spam; allows real hot vent & distant/combat sonar
  const prof = { salvageBank: 0, frameMasteryXp: {} };
  const rew = createDefaultV12RewardsState(42);
  rew.activeBounties = [{ id: 'bt_sonar_4', metric: 'sonar', label: 'Ping', goal: 4, rewardCr: 160, rewardXp: 120, progress: 0, completed: false, claimed: false }];
  assert.equal(recordPlayActivity(rew, prof, 'steamVents', 1, { enforceAntiSpam: true, heatBeforeVent: 10 }).length, 0);
  recordPlayActivity(rew, prof, 'sonar', 1, { enforceAntiSpam: true, simTimeSec: 1, nearEnemy: false, movedSinceSonarM: 0 });
  assert.equal(rew.activeBounties[0].progress, 0);
  recordPlayActivity(rew, prof, 'sonar', 1, { enforceAntiSpam: true, simTimeSec: 15, nearEnemy: true, movedSinceSonarM: 0 });
  assert.equal(rew.activeBounties[0].progress, 1);

  // Daily bounty cap enforced
  assert.equal(MAX_BOUNTIES_PER_DAY, 12);
  rew.bountyDayKeyUtc = '2026-12-23'; rew.bountiesClaimedToday = 12; rew.activeBounties[0].completed = true;
  assert.equal(claimBountyReward(prof, rew, 'bt_sonar_4', 99, '2026-12-23').reason, 'daily_cap');

  // Live difficulty rescaling preserves HP ratio cleanly
  const en = st.enemies.find((e) => e.alive);
  en.hp = Math.round(en.maxHp * 0.5);
  applyDifficultyToMatchState(st, 'veteran');
  const vetMax = en.maxHp;
  applyDifficultyToMatchState(st, 'explorer');
  assert.ok(en.maxHp < vetMax && Math.abs(en.hp / en.maxHp - 0.5) < 0.08);
});

test('V12-07. v12Quests save round-trip, difficulty idempotency, Dry-Dock safe-zone, bounty cap badge & _lastSonarCreditSec strip', () => {
  // 1. v12Quests round-trips cleanly through extract -> normalize -> createDefault (zero re-farm exploit)
  const st = createMatchState({ operationId: 'op_1_sunlit_shelf', seed: 1207, openWorldCampaign: true, wingmanMode: 'solo', difficulty: 'veteran' });
  st.v12Quests.completedQuestIds.push('sq_reef_signal');
  st.v12Quests.trackedQuestId = 'sq_kelp_sweep';
  st.v12Quests.progress.sq_kelp_sweep = 2;
  const extracted = extractV8SaveFromMatchState(st, null);
  const normSave = normalizeV8SaveState(extracted);
  const restored = createDefaultV12QuestsState(normSave.v12Quests);
  assert.equal(normSave.difficulty, 'veteran');
  assert.deepEqual(restored.completedQuestIds, ['sq_reef_signal']);
  assert.equal(restored.trackedQuestId, 'sq_kelp_sweep');
  assert.equal(restored.progress.sq_kelp_sweep, 2);

  // 2. Repeated mid-dive difficulty toggles never compound multipliers
  const en0 = st.enemies.find((e) => e.alive);
  const vetHp = en0.maxHp;
  applyDifficultyToMatchState(st, 'standard');
  const stdHp = en0.maxHp;
  applyDifficultyToMatchState(st, 'veteran');
  assert.equal(en0.maxHp, vetHp);
  applyDifficultyToMatchState(st, 'veteran');
  assert.equal(en0.maxHp, vetHp);
  assert.ok(stdHp < vetHp);

  // 3. Dry-Dock 90m sanctuary keeps campaign spawn safe from instant lethal ambush
  const lp = st.players[0];
  const startHp = lp.hp;
  for (let i = 0; i < 180; i++) stepMatchSimulation(st, {}, FIXED_DT);
  assert.equal(lp.hp, startHp, `Expected 0 ambush damage inside Dry-Dock sanctuary after 3s, got ${lp.hp}/${startHp}`);
  assert.ok(st.enemies.every((e) => e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan' || Math.hypot(e.pos[0] - 14, e.pos[2]) >= 85));

  // 4. countUnclaimedRewards suppresses completed bounties at 12/12 cap & normalize strips _lastSonarCreditSec
  const rew = createDefaultV12RewardsState(77);
  rew._lastSonarCreditSec = 999.5;
  rew.lastStreakClaimDate = '2026-12-23';
  rew.bountyDayKeyUtc = '2026-12-23';
  rew.bountiesClaimedToday = MAX_BOUNTIES_PER_DAY;
  rew.activeBounties[0].completed = true;
  assert.equal(countUnclaimedRewards(rew, '2026-12-23'), 0);
  const cleanRew = normalizeV12RewardsState(rew);
  assert.equal('_lastSonarCreditSec' in cleanRew, false);

  // 5. Claim rewards emit level-up/mastery events cleanly
  const prof = { salvageBank: 0, frameMasteryXp: {} };
  rew.pilotXp = 175;
  rew.lastStreakClaimDate = null;
  const dRes = claimDailyStreakReward(prof, rew, '2026-12-23', 'breaker');
  assert.equal(dRes.ok, true);
  assert.ok(Array.isArray(dRes.events) && dRes.events.some((e) => e.kind === 'v12_level_up'));
  assert.ok(prof.frameMasteryXp.breaker > 0);

  // 6. kill_named quest NEVER auto-completes if boss was culled/missing (requires enemy_killed event or alive===false)
  st.v12Quests.spawnedNamedIds.push('vex_07_lieutenant');
  st.enemies = st.enemies.filter((e) => e.id !== 'vex_07_lieutenant');
  stepV12SideQuests(st, []);
  assert.equal(st.v12Quests.completedQuestIds.includes('sq_cartel_lieutenant'), false);
  stepV12SideQuests(st, [{ kind: 'enemy_killed', enemyId: 'vex_07_lieutenant' }]);
  assert.equal(st.v12Quests.completedQuestIds.includes('sq_cartel_lieutenant'), true);
});

test('V12-08. Real local Radiance HDRIs parse cleanly via HDRLoader, GTAO exclusion guards VFX/cutouts, and PBR Toksvig AA is wired', () => {
  const loader = new HDRLoader();
  loader.setDataType(THREE.FloatType);
  for (const rel of ['assets/hdri/pelagic_snell_reef_1k.hdr', 'assets/hdri/abyssal_trench_biolum_1k.hdr']) {
    const raw = fs.readFileSync(path.join(ROOT, rel));
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const parsed = loader.parse(ab);
    assert.equal(parsed.width, 1024, `${rel} width must be 1024`);
    assert.equal(parsed.height, 512, `${rel} height must be 512`);
    const data = parsed.data;
    let peak = 0;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      assert.ok(Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && r >= 0 && g >= 0 && b >= 0, `${rel} invalid pixel at ${i}`);
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum > peak) peak = lum;
      sum += lum;
      count++;
    }
    const mean = sum / count;
    assert.ok(peak > 10.0, `${rel} peak HDR luminance must exceed 10.0, got ${peak}`);
    assert.ok(mean > 0.15 && mean < 3.0, `${rel} mean luminance out of balanced range: ${mean}`);
    // Verify seamless equirectangular left/right azimuth wrap
    let maxSeamDiff = 0;
    for (let y = 0; y < parsed.height; y++) {
      const i0 = (y * parsed.width) * 4;
      const i1 = (y * parsed.width + parsed.width - 1) * 4;
      const d = Math.max(Math.abs(data[i0] - data[i1]), Math.abs(data[i0 + 1] - data[i1 + 1]), Math.abs(data[i0 + 2] - data[i1 + 2]));
      if (d > maxSeamDiff) maxSeamDiff = d;
    }
    assert.ok(maxSeamDiff < 0.08 * peak, `${rel} equirectangular seam diff too high: ${maxSeamDiff} (peak=${peak})`);
  }

  // GTAO exclusion rules prevent dark halos on transparent/VFX/alpha-cutout foliage
  const solidMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  assert.equal(shouldExcludeObjectFromGtao(solidMesh), false);
  const transpMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
  assert.equal(shouldExcludeObjectFromGtao(transpMesh), true);
  const noDepthMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ depthWrite: false }));
  assert.equal(shouldExcludeObjectFromGtao(noDepthMesh), true);
  const cutoutMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ alphaTest: 0.5 }));
  assert.equal(shouldExcludeObjectFromGtao(cutoutMesh), true);
  const taggedMatMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ userData: { excludeFromGtao: true } }));
  assert.equal(shouldExcludeObjectFromGtao(taggedMatMesh), true);
  assert.equal(shouldExcludeObjectFromGtao(new THREE.Points()), true);
  assert.equal(shouldExcludeObjectFromGtao(new THREE.Line()), true);
  const vfxGroup = new THREE.Group();
  vfxGroup.userData.isVFX = true;
  assert.equal(shouldExcludeObjectFromGtao(vfxGroup), true);

  // Shader PBR micro-variation + Toksvig AA + zero unguarded pow()
  const uwSrc = readText('src/rendering/underwater_shader.mjs');
  const roughHooks = (uwSrc.match(/#include <roughnessmap_fragment>/g) || []).length;
  assert.ok(roughHooks >= 6, `Expected roughnessmap_fragment across terrain, props, and actors (found ${roughHooks})`);
  assert.ok(uwSrc.includes('dFdx(vUwWorldNormal)'), 'Missing Toksvig world-normal derivatives');
  assert.ok(readText('src/rendering/v12_hdri_gtao_optics.mjs').includes('HDRLoader'), 'Must use HDRLoader (not deprecated RGBELoader)');
  assert.ok(!readText('src/rendering/v12_hdri_gtao_optics.mjs').includes('RGBELoader'), 'Deprecated RGBELoader must not be used');
});
