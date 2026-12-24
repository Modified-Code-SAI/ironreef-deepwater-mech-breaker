// Ironreef v12.0: Universal Wayfinding, 8 Open-World Side Quests & Difficulty Presets.
// Makes objectives unmistakable for ages 7-85 without removing fair challenge.
// Pure deterministic simulation (Zero DOM / Three.js / Math.random).

import { sampleSeabedHeight } from './world_gen.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';
import { V8_STORY_MISSIONS, V8_WORLD_POIS, findPoiById, getPoiWorldPos } from './v8_open_world_campaign.mjs';
import { resolveV13ActiveWaypoint } from './v13_sovereign_campaign.mjs';
import { clamp } from './prng.mjs';
import { computeSightlineSafeSpawnPos } from './v16_abyssal_fauna.mjs';

export const V12_DIFFICULTY_PRESETS = Object.freeze({
  explorer: Object.freeze({ id: 'explorer', label: 'EXPLORER', desc: 'Forgiving hull damage & wider parry timing. Full story & upgrades.', enemyDmgMult: 0.75, enemyHpMult: 0.90, parryGraceBonusSec: 0.08, rewardMult: 1.0 }),
  standard: Object.freeze({ id: 'standard', label: 'STANDARD', desc: 'Balanced underwater mech challenge & full progression.', enemyDmgMult: 1.0, enemyHpMult: 1.0, parryGraceBonusSec: 0.0, rewardMult: 1.0 }),
  veteran: Object.freeze({ id: 'veteran', label: 'VETERAN', desc: 'Tougher deep-sea foes with +30% Salvage Credits & XP.', enemyDmgMult: 1.25, enemyHpMult: 1.25, parryGraceBonusSec: 0.0, rewardMult: 1.30 }),
});

export function getDifficultySpec(difficultyId = 'standard') {
  return V12_DIFFICULTY_PRESETS[difficultyId] || V12_DIFFICULTY_PRESETS.standard;
}

export function applyDifficultyToMatchState(state, difficultyId = 'standard') {
  const spec = getDifficultySpec(difficultyId);
  if (!state) return spec;
  state.v12Difficulty = spec.id;
  if (Array.isArray(state.enemies)) {
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (!en) continue;
      if (en._v12BaseMaxHp == null) { en._v12BaseMaxHp = en.maxHp; en._v12BaseDmgMult = en.damageMult || 1; en._v12BaseSalvageMult = en.salvageMult || 1; }
      const ratio = en.maxHp > 0 ? en.hp / en.maxHp : 1;
      en.maxHp = Math.max(40, Math.round(en._v12BaseMaxHp * spec.enemyHpMult));
      if (en.alive) en.hp = Math.max(1, Math.min(en.maxHp, Math.round(en.maxHp * ratio)));
      en.damageMult = en._v12BaseDmgMult * spec.enemyDmgMult;
      en.salvageMult = en._v12BaseSalvageMult * spec.rewardMult;
    }
  }
  return spec;
}

export const V12_SIDE_QUESTS = Object.freeze([
  Object.freeze({ id: 'sq_reef_signal', title: 'Reef Signal Recovery', biomeLabel: 'Coral Shelf', kind: 'discover_area', pos: [52, -42], radiusM: 32, requiredSuitTier: 1, rewardCr: 280, rewardXp: 160, rewardRepairKits: 1, plainAction: 'Swim to the Reef Signal Beacon', howToHint: 'Look for the glowing Teal Beacon east of Dry-Dock' }),
  Object.freeze({ id: 'sq_kelp_sweep', title: 'Kelp Cartel Sweep', biomeLabel: 'Kelp Forest', kind: 'kill_count', goalCount: 3, pos: [-16, -118], radiusM: 55, requiredSuitTier: 1, rewardCr: 360, rewardXp: 210, rewardRepairKits: 0, plainAction: 'Defeat 3 Cartel Drones', howToHint: 'Left-Click to fire · Press [Q] to highlight targets' }),
  Object.freeze({ id: 'sq_parry_trial', title: 'Shield Parry Mastery', biomeLabel: 'Any Biome', kind: 'parry_count', goalCount: 2, pos: [24, -84], radiusM: 0, requiredSuitTier: 1, rewardCr: 340, rewardXp: 220, rewardRepairKits: 1, plainAction: 'Block 2 Enemy Attacks with Parry [X]', howToHint: 'Tap [X] when an enemy attack flashes gold' }),
  Object.freeze({ id: 'sq_breach_salvage', title: 'Harpoon Breach Salvager', biomeLabel: 'Any Biome', kind: 'breach_count', goalCount: 2, pos: [62, -162], radiusM: 0, requiredSuitTier: 1, rewardCr: 400, rewardXp: 240, rewardRepairKits: 0, plainAction: 'Rip 2 Staggered Enemies with Harpoon', howToHint: 'Fill enemy yellow bar, then press Right-Click' }),
  Object.freeze({ id: 'sq_mine_clear', title: 'Graveyard Mine Sweeper', biomeLabel: 'Dreadnought Graveyard', kind: 'mine_count', goalCount: 3, pos: [74, -188], radiusM: 60, requiredSuitTier: 1, rewardCr: 440, rewardXp: 250, rewardRepairKits: 1, plainAction: 'Shoot 3 Sea-Mines near the Wreck', howToHint: 'Shoot mines from afar to blast enemies nearby' }),
  Object.freeze({ id: 'sq_cartel_lieutenant', title: 'Bounty: Lieutenant VEX-07', biomeLabel: 'Midnight Chasm', kind: 'kill_named', spawnId: 'vex_07_lieutenant', pos: [188, -365], radiusM: 75, requiredSuitTier: 2, rewardCr: 680, rewardXp: 360, rewardRepairKits: 2, plainAction: 'Defeat Cartel Lieutenant VEX-07', howToHint: 'Upgrade to Mk II Suit in Hangar [I] for safe depth' }),
  Object.freeze({ id: 'sq_observatory_survey', title: 'Abyssal Observatory Survey', biomeLabel: 'Abyssal Trench', kind: 'discover_area', pos: [425, -520], radiusM: 48, requiredSuitTier: 3, rewardCr: 820, rewardXp: 420, rewardRepairKits: 1, plainAction: 'Reach the Sunken Observatory (-960m)', howToHint: 'Upgrade to Mk III Suit in Hangar [I] before diving' }),
  Object.freeze({ id: 'sq_floor_survey', title: 'Bottom of the World', biomeLabel: 'Hadopelagic Void', kind: 'discover_area', pos: [735, -1135], radiusM: 60, requiredSuitTier: 5, rewardCr: 1500, rewardXp: 700, rewardRepairKits: 2, plainAction: 'Reach the Abyssal Floor (-1,740m)', howToHint: 'Requires Mk V Sovereign Suit in Hangar [I]' }),
]);

export function createDefaultV12QuestsState(saved = null) {
  const completed = Array.isArray(saved?.completedQuestIds) ? [...saved.completedQuestIds] : [];
  const prog = saved?.progress && typeof saved.progress === 'object' ? { ...saved.progress } : {};
  return {
    trackedQuestId: typeof saved?.trackedQuestId === 'string' ? saved.trackedQuestId : null,
    completedQuestIds: completed,
    progress: prog,
    spawnedNamedIds: Array.isArray(saved?.spawnedNamedIds) ? [...saved.spawnedNamedIds] : [],
    spawnedPoiPatrols: [],
  };
}

export function getQuestWorldPos(quest, seed = 1337) {
  if (!quest?.pos) return [14, -22, 0];
  const gy = sampleSeabedHeight(quest.pos[0], quest.pos[1], seed);
  return [quest.pos[0], Math.round(Math.min(-14, gy + 3.5) * 10) / 10, quest.pos[1]];
}

export function stepV12SideQuests(state, frameEvents = []) {
  const qs = state?.v12Quests;
  if (!qs || !state?.v8Campaign?.active) return [];
  const emitted = [];
  const seed = state.seed || 1337;
  const humans = (state.players || []).filter((p) => p && p.alive && p.isHuman);
  if (humans.length === 0) return emitted;
  const hp = humans[0];

  // Lightweight event counters for side-quest progress
  let killDelta = 0, parryDelta = 0, breachDelta = 0, mineDelta = 0;
  const killedIds = new Set();
  for (let i = 0; i < frameEvents.length; i++) {
    const ev = frameEvents[i];
    if (!ev) continue;
    if (ev.kind === 'enemy_killed') { killDelta += 1; if (ev.enemyId) killedIds.add(ev.enemyId); }
    else if (ev.kind === 'parry_success') parryDelta += 1;
    else if (ev.kind === 'breach_rip') breachDelta += 1;
    else if (ev.kind === 'mine_detonated') mineDelta += 1;
  }

  for (let i = 0; i < V12_SIDE_QUESTS.length; i++) {
    const q = V12_SIDE_QUESTS[i];
    if (qs.completedQuestIds.includes(q.id)) continue;
    const qp = getQuestWorldPos(q, seed);
    const d = Math.hypot(hp.pos[0] - qp[0], hp.pos[1] - qp[1], hp.pos[2] - qp[2]);

    let done = false;
    if (q.kind === 'discover_area') {
      if (d <= q.radiusM) done = true;
    } else if (q.kind === 'kill_count') {
      if (killDelta > 0) qs.progress[q.id] = (qs.progress[q.id] || 0) + killDelta;
      if ((qs.progress[q.id] || 0) >= q.goalCount) done = true;
    } else if (q.kind === 'parry_count') {
      if (parryDelta > 0) qs.progress[q.id] = (qs.progress[q.id] || 0) + parryDelta;
      if ((qs.progress[q.id] || 0) >= q.goalCount) done = true;
    } else if (q.kind === 'breach_count') {
      if (breachDelta > 0) qs.progress[q.id] = (qs.progress[q.id] || 0) + breachDelta;
      if ((qs.progress[q.id] || 0) >= q.goalCount) done = true;
    } else if (q.kind === 'mine_count') {
      if (mineDelta > 0) qs.progress[q.id] = (qs.progress[q.id] || 0) + mineDelta;
      if ((qs.progress[q.id] || 0) >= q.goalCount) done = true;
    } else if (q.kind === 'kill_named') {
      const existingNamed = Array.isArray(state.enemies) ? state.enemies.find((e) => e.id === q.spawnId) : null;
      if (d <= q.radiusM && !existingNamed && Array.isArray(state.enemies)) {
        if (!qs.spawnedNamedIds.includes(q.spawnId)) qs.spawnedNamedIds.push(q.spawnId);
        const boss = createEnemyEntity(q.spawnId, 'dredge_walker', [qp[0], qp[1] + 2.5, qp[2]], state._rng, { isElite: true });
        assignEliteMutator(boss, 'brine_carapace');
        boss.maxHp = Math.round(boss.maxHp * 1.45);
        boss.hp = boss.maxHp;
        boss.useMutatorWindup = true;
        boss.campaignTag = q.spawnId;
        state.enemies.push(boss);
      }
      if (qs.spawnedNamedIds.includes(q.spawnId)) {
        const target = (state.enemies || []).find((e) => e.id === q.spawnId);
        if (killedIds.has(q.spawnId) || Boolean(target && !target.alive)) done = true;
      }
    }

    if (done) {
      qs.completedQuestIds.push(q.id);
      if (qs.trackedQuestId === q.id) qs.trackedQuestId = null;
      const evt = {
        kind: 'v12_side_quest_complete',
        audio: true,
        questId: q.id,
        title: q.title,
        rewardCr: q.rewardCr,
        rewardXp: q.rewardXp,
        rewardRepairKits: q.rewardRepairKits || 0,
      };
      state.recentEvents?.push(evt);
      emitted.push(evt);
    }
  }

  // 1-time ambient campaign guard patrols near major POIs (scaled by difficulty; V8-02 safe)
  if (!Array.isArray(qs.spawnedPoiPatrols)) qs.spawnedPoiPatrols = [];
  if (Array.isArray(state.enemies)) {
    const diff = getDifficultySpec(state.v12Difficulty);
    const patrolDefs = [
      ['poi_outpost_solis', 'manta_drone', 1],
      ['poi_carrier_bow', 'dredge_walker', 2],
      ['poi_station_abyss4', 'dredge_walker', 2],
    ];
    for (let i = 0; i < patrolDefs.length; i++) {
      const [poiId, arch, baseCount] = patrolDefs[i];
      if (qs.spawnedPoiPatrols.includes(poiId)) continue;
      const poi = findPoiById(poiId);
      if (!poi) continue;
      const wp = getPoiWorldPos(poi, seed);
      if (Math.hypot(hp.pos[0] - wp[0], hp.pos[2] - wp[2]) <= 75) {
        qs.spawnedPoiPatrols.push(poiId);
        const count = diff.id === 'veteran' ? baseCount + 1 : baseCount;
        for (let k = 0; k < count; k++) {
          const minD = Math.abs(hp.pos[1]) > 220 ? 65 : 95;
          const sp = computeSightlineSafeSpawnPos(hp.pos, hp.yaw || 0, minD, minD + 26, seed + k * 37, state._rng);
          const e = createEnemyEntity(`v12_patrol_${poiId}_${k}`, arch, sp, state._rng, { isElite: diff.id === 'veteran' && k === 0 });
          e._v12BaseMaxHp = e.maxHp;
          e._v12BaseDmgMult = e.damageMult || 1;
          e._v12BaseSalvageMult = e.salvageMult || 1;
          e.maxHp = Math.max(40, Math.round(e._v12BaseMaxHp * diff.enemyHpMult));
          e.hp = e.maxHp;
          e.damageMult = e._v12BaseDmgMult * diff.enemyDmgMult;
          e.salvageMult = e._v12BaseSalvageMult * diff.rewardMult;
          e.campaignTag = `patrol_${poiId}`;
          state.enemies.push(e);
        }
      }
    }
  }
  return emitted;
}

function buildDepthCue(vDeltaM) {
  const dv = Math.round(Number(vDeltaM) || 0);
  if (dv > 8) return `UP ${dv}M`;
  if (dv < -8) return `DOWN ${Math.abs(dv)}M`;
  return 'LEVEL';
}

export function resolveUnifiedWaypoint(state, player = null) {
  const camp = state?.v8Campaign;
  const p = player || state?.players?.[0] || { pos: [14, -22, 0] };
  const origin = p.pos || [14, -22, 0];
  const seed = state?.seed || camp?.seed || 1337;
  const ratedM = Math.max(100, Math.round(Number(p.effectiveRatedDepthM ?? p._openWorldRatedDepthM) || 350));

  const finalize = (item) => {
    const wp = item.worldPos;
    const distanceM = Math.round(Math.hypot(wp[0] - origin[0], wp[1] - origin[1], wp[2] - origin[2]));
    const verticalDeltaM = Math.round(wp[1] - origin[1]);
    const targetDepthM = Math.max(0, Math.round(-wp[1]));
    const suitWarning = targetDepthM > ratedM + 10
      ? `Upgrade Suit Hull [I] before diving to -${targetDepthM}M`
      : null;
    return { ...item, distanceM, verticalDeltaM, depthCue: buildDepthCue(verticalDeltaM), targetDepthM, suitWarning };
  };

  if (camp?.customWaypoint) {
    return finalize({
      id: 'custom_pin',
      kind: 'custom',
      badge: 'CUSTOM PIN',
      title: 'Map Marker',
      plainAction: 'Swim to Your Pinned Spot',
      howToHint: 'Right-click on Map [M] anytime to clear pin',
      worldPos: [...camp.customWaypoint],
      accentHex: '#38BDF8',
      progressText: '',
      requiredSuitTier: 1,
    });
  }

  const qs = state?.v12Quests;
  if (qs?.trackedQuestId && !qs.completedQuestIds?.includes(qs.trackedQuestId)) {
    const q = V12_SIDE_QUESTS.find((x) => x.id === qs.trackedQuestId);
    if (q) {
      const cur = qs.progress?.[q.id] || 0;
      return finalize({
        id: q.id,
        kind: 'side_quest',
        badge: 'SIDE QUEST',
        title: q.title,
        plainAction: q.plainAction,
        howToHint: q.howToHint,
        worldPos: getQuestWorldPos(q, seed),
        accentHex: '#2DD4BF',
        progressText: q.goalCount ? `${Math.min(q.goalCount, cur)}/${q.goalCount}` : '',
        requiredSuitTier: q.requiredSuitTier || 1,
      });
    }
  }

  const v13Wp = resolveV13ActiveWaypoint(state, p);
  if (v13Wp && v13Wp.badge === 'APEX HUNT') return v13Wp;

  if (camp?.active && !camp.campaignCompleted) {
    const mission = V8_STORY_MISSIONS[clamp(camp.activeMissionIndex || 0, 0, V8_STORY_MISSIONS.length - 1)];
    const step = mission.steps[clamp(camp.activeStepIndex || 0, 0, mission.steps.length - 1)];
    const poi = findPoiById(step?.targetPoiId);
    const wp = poi ? getPoiWorldPos(poi, seed) : [14, -22, 0];
    let plainAction = step?.label || mission.title;
    let howToHint = 'Follow the Gold Star & Glowing Sonar Trail [Q]';
    if (step?.kind === 'sonar_ping') {
      plainAction = 'Press [Q] to Ping Sonar';
      howToHint = 'Sends a glowing path to your next goal';
    } else if (step?.kind === 'discover_poi' && poi) {
      plainAction = `Swim to ${poi.name}`;
      howToHint = 'Follow the Gold Star · Press [Q] for a trail';
    } else if (step?.kind === 'kill_elite_or_enemies') {
      plainAction = "Defeat Kestrel's Vanguard";
      howToHint = 'Left-Click Fire · Tap [X] on Gold Flash to Parry';
    } else if (step?.kind === 'kill_boss') {
      plainAction = step.targetArchetype === 'kraken_core' ? 'Defeat AEGIS KRAKEN-CORE' : 'Defeat Charybdis Leviathan';
      howToHint = step.targetArchetype === 'kraken_core' ? 'Break its 3 glowing cooling pylons first' : 'Aim for glowing core nodes & dodge red rings';
    }
    return finalize({
      id: step?.id || mission.id,
      kind: step?.kind === 'kill_boss' ? 'boss' : 'objective',
      badge: `${mission.act} · ${mission.code}`,
      title: mission.title,
      plainAction,
      howToHint,
      worldPos: wp,
      accentHex: step?.kind === 'kill_boss' ? '#F43F5E' : '#F59E0B',
      progressText: `${camp.activeStepIndex + 1}/${mission.steps.length}`,
      requiredSuitTier: mission.recommendedDepthM > 1050 ? 4 : mission.recommendedDepthM > 450 ? 2 : 1,
    });
  }

  // Acts IV-V (Chapters 7-18) seamless campaign continuation after M6!
  if (v13Wp) return v13Wp;

  // Post-campaign exploration: point toward next undiscovered landmark
  const discovered = new Set(camp?.discoveredPoiIds || []);
  const nextPoi = V8_WORLD_POIS.find((x) => !discovered.has(x.id));
  if (nextPoi) {
    return finalize({
      id: nextPoi.id,
      kind: 'exploration',
      badge: 'EXPLORE',
      title: nextPoi.name,
      plainAction: `Discover ${nextPoi.name}`,
      howToHint: 'Keep exploring to earn XP, credits & relics',
      worldPos: getPoiWorldPos(nextPoi, seed),
      accentHex: '#22D3EE',
      progressText: `${discovered.size}/${V8_WORLD_POIS.length}`,
      requiredSuitTier: nextPoi.depthM > 1500 ? 5 : nextPoi.depthM > 1050 ? 4 : nextPoi.depthM > 650 ? 3 : nextPoi.depthM > 350 ? 2 : 1,
    });
  }

  return finalize({
    id: 'free_roam',
    kind: 'exploration',
    badge: 'FREE ROAM',
    title: 'Abyssal Champion',
    plainAction: 'Explore & Hunt Bounties [K]',
    howToHint: 'Try Higher World Tiers in OPS [M]',
    worldPos: [14, -22, 0],
    accentHex: '#5EEAD4',
    progressText: `${V8_WORLD_POIS.length}/${V8_WORLD_POIS.length}`,
    requiredSuitTier: 1,
  });
}
