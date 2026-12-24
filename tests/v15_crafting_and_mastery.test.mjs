// Ironreef v15.0: Relic Synthesizer, Mod Infusion, Loadout Presets,
// Career Mastery Milestones, 40-Log Story Archive & 3-Ending Epilogue Unit Tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createMatchState } from '../src/sim/sim_step.mjs';
import { extractV8SaveFromMatchState, normalizeV8SaveState } from '../src/sim/v8_loadouts_and_save.mjs';
import {
  V15_MASTERY_MILESTONES, computeV15InfusionBonuses, createDefaultV15CraftingState,
  evaluateV15MasteryMilestones, infuseRelicMod, saveLoadoutPreset, synthesizeTargetedRelicMod,
} from '../src/sim/v15_crafting_and_loadouts.mjs';
import { V15_EPILOGUE_ENDINGS, V15_EXPANSION_LOGS, buildV15SagaProgressSummary } from '../src/sim/v15_story_codex_and_epilogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('V15-01: Targeted Orlov Relic Synthesis forges slot-matched Rare+ relics and advances pity', () => {
  const st = createMatchState({ seed: 1501, openWorldCampaign: true });
  const prof = { salvageBank: 2500 };
  st.v13Skills.refinedAlloy = 200;
  const r1 = synthesizeTargetedRelicMod(st.v15Crafting, st.v13Skills, prof, 'chassis', { seed: 1501 });
  assert.equal(r1.ok, true);
  assert.equal(r1.mod.slot, 'chassis');
  assert.ok(['rare', 'abyssal', 'sovereign', 'mythic'].includes(r1.mod.rarity));
  assert.ok(st.v13Skills.ownedModIds.includes(r1.mod.id));
  assert.equal(st.v15Crafting.synthCount, 1);
});

test('V15-02: Relic Mod Infusion upgrades owned mod Lv 1 -> Lv 3 (+50% stats) and saves cleanly', () => {
  const st = createMatchState({ seed: 1502, openWorldCampaign: true });
  const prof = { salvageBank: 3000 };
  st.v13Skills.refinedAlloy = 120;
  st.v13Skills.equippedRelicMods.weapon = 'mod_cryo_barrel';

  const i1 = infuseRelicMod(st.v15Crafting, st.v13Skills, prof, 'mod_cryo_barrel');
  assert.equal(i1.ok, true);
  assert.equal(i1.newInfusionTier, 1);
  const i2 = infuseRelicMod(st.v15Crafting, st.v13Skills, prof, 'mod_cryo_barrel');
  assert.equal(i2.ok, true);
  assert.equal(i2.newInfusionTier, 2);
  const i3 = infuseRelicMod(st.v15Crafting, st.v13Skills, prof, 'mod_cryo_barrel');
  assert.equal(i3.ok, false);
  assert.equal(i3.reason, 'maxed');

  const bon = computeV15InfusionBonuses(st.v15Crafting, st.v13Skills);
  assert.ok(bon.coolMult > 0.04, 'Lv 3 Infused Cryo Barrel should add bonus cooling');

  const pRes = saveLoadoutPreset(st.v15Crafting, 1, {
    frameId: 'goliath', primaryId: 'plasma_lance', ordnanceId: 'depth_mortar',
    equippedRelicMods: st.v13Skills.equippedRelicMods,
  });
  assert.equal(pRes.ok, true);
  const saved = normalizeV8SaveState(extractV8SaveFromMatchState(st, null));
  assert.equal(saved.v15Crafting.modInfusions.mod_cryo_barrel, 2);
  assert.equal(saved.v15Crafting.presets[1].frameId, 'goliath');
});

test('V15-03: Career Mastery Milestones and 5-Act 18-Chapter Epilogue Saga resolve accurately', () => {
  assert.equal(V15_MASTERY_MILESTONES.length, 8);
  assert.equal(V15_EXPANSION_LOGS.length, 12);
  assert.equal(Object.keys(V15_EPILOGUE_ENDINGS).length, 3);

  const mockSnap = {
    v8Campaign: { completedMissionIds: ['m1_first_light', 'm2_kelp_jammer', 'm3_carrier_bow', 'm4_reactor_kraken', 'm5_abyss_4', 'm6_charybdis_throne'] },
    v13Campaign: {
      completedExpansionIds: ['m7_tether_truth', 'm8_chasm_biolum', 'm9_cartel_lures', 'm10_nyx_archive'],
      completedHuntIds: ['hunt_reef_stalker', 'hunt_kelp_phantom', 'hunt_wreck_juggernaut'],
      decisions: { dec_singularity_ending: 'ending_sanctuary' },
    },
    v13Skills: { ownedModIds: ['a', 'b', 'c', 'd', 'e', 'f'] },
    v14Events: { bestRiftFloor: 4, totalEventsCleared: 3 },
    v13Combo: { bestiaryKills: { a: 1, b: 1, c: 1, d: 1, e: 1 } },
  };
  const ms = evaluateV15MasteryMilestones(mockSnap);
  assert.equal(ms.unlockedCount, 7);
  assert.ok(ms.bonuses.damageMult >= 0.06 && ms.bonuses.hpBonus >= 40 && ms.bonuses.salvageMult >= 0.10);

  const saga = buildV15SagaProgressSummary(mockSnap.v8Campaign, mockSnap.v13Campaign);
  assert.equal(saga.completedCount, 10);
  assert.equal(saga.totalChapters, 18);
  assert.equal(saga.acts.length, 5);
  assert.equal(saga.ending.id, 'ending_sanctuary');
  assert.ok(saga.unlockedLogs.length >= 4);
});

test('V15-04: All v15_*.mjs modules stay <= 350 LOC with zero DOM/Three/Math.random in src/sim/', () => {
  const files = [
    'src/sim/v15_crafting_and_loadouts.mjs',
    'src/sim/v15_story_codex_and_epilogue.mjs',
    'src/ui/v15_boss_hud_and_vignette.mjs',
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
});
