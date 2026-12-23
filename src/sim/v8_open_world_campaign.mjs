// Pure deterministic v8.0 "Abyssal Odyssey" Seamless Open-World Campaign Controller.
// Manages mission progression, human-only POI discovery, Dive-Bell fast-travel & custom waypoints.
// Zero DOM / Zero Three.js dependencies.

import { clamp, hashStringSeed } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { createEnemyEntity } from './enemies.mjs';
import { assignEliteMutator } from './v3_pack_ai.mjs';
import { normalizeLegacyPoiId } from './v11_abyss_and_suit.mjs';
import {
  V8_CABLE_TRAILS,
  V8_CHARACTERS,
  V8_DIVE_BELLS,
  V8_STORY_MISSIONS,
  V8_WORLD_POIS,
} from './v8_campaign_data.mjs';

export { V8_CABLE_TRAILS, V8_CHARACTERS, V8_DIVE_BELLS, V8_STORY_MISSIONS, V8_WORLD_POIS };

const r1 = (n) => Math.round(n * 10) / 10;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function findPoiById(poiId) {
  const normId = normalizeLegacyPoiId(poiId);
  return V8_WORLD_POIS.find((p) => p.id === normId) || null;
}

export function getPoiWorldPos(poi, seed = 1337) {
  if (!poi) return [14, -24, 0];
  const gy = sampleSeabedHeight(poi.pos[0], poi.pos[2], seed);
  return [poi.pos[0], r1(Math.min(-14, gy + 2.8)), poi.pos[2]];
}

export function createOpenWorldCampaignState(seed = 1337, saved = null) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(seed || 1337);
  const completed = Array.isArray(saved?.completedMissionIds) ? [...saved.completedMissionIds] : [];
  const discovered = Array.isArray(saved?.discoveredPoiIds) ? [...saved.discoveredPoiIds] : ['poi_dry_dock'];
  if (!discovered.includes('poi_dry_dock')) discovered.push('poi_dry_dock');
  const bells = Array.isArray(saved?.unlockedDiveBellIds) ? [...saved.unlockedDiveBellIds] : ['dry_dock_hub'];
  if (!bells.includes('dry_dock_hub')) bells.push('dry_dock_hub');
  const weapons = Array.isArray(saved?.unlockedWeaponIds)
    ? [...saved.unlockedWeaponIds]
    : ['twin_autocannon', 'acoustic_torpedo'];
  const logs = Array.isArray(saved?.unlockedAudioLogIds) ? [...saved.unlockedAudioLogIds] : ['v8_poi_dock'];
  const missionIdx = clamp(Number(saved?.activeMissionIndex) || 0, 0, V8_STORY_MISSIONS.length - 1);
  return {
    active: true,
    seed: numSeed,
    activeMissionIndex: missionIdx,
    activeStepIndex: clamp(Number(saved?.activeStepIndex) || 0, 0, 3),
    stepProgress: 0,
    completedMissionIds: completed,
    discoveredPoiIds: discovered,
    unlockedDiveBellIds: bells,
    unlockedWeaponIds: weapons,
    unlockedAudioLogIds: logs,
    campaignCompleted: Boolean(saved?.campaignCompleted || completed.length >= V8_STORY_MISSIONS.length),
    lastDockedBellId: saved?.lastDockedBellId || 'dry_dock_hub',
    customWaypoint: Array.isArray(saved?.customWaypoint) && saved.customWaypoint.length === 3 ? [...saved.customWaypoint] : null,
    ratedDepthBonusM: Number(saved?.ratedDepthBonusM) || 0,
    suitPressureTier: Math.max(1, Math.min(5, Math.floor(Number(saved?.suitPressureTier) || 1))),
    introLineEmitted: false,
    baselineKills: 0,
    baselineElites: 0,
    emittedStepIds: [],
  };
}

function emitStoryComms(state, speakerId, voKey, text, priority = 88) {
  const ch = V8_CHARACTERS[speakerId] || V8_CHARACTERS.vane;
  state.recentEvents?.push({
    kind: 'v8_story_comms',
    type: 'v8_story_comms',
    audio: true,
    speakerId: ch.id,
    speaker: ch.name,
    callsign: ch.callsign,
    portraitUrl: ch.portraitPath,
    accentHex: ch.accentHex,
    voKey,
    text,
    priority,
    durationSec: 5.4,
  });
  if (state.stats) state.stats.audioEventsCount = (state.stats.audioEventsCount || 0) + 1;
}

export function unlockDiveBellFastTravel(state, bellId) {
  const camp = state?.v8Campaign;
  if (!camp || !bellId || !V8_DIVE_BELLS[bellId]) return false;
  if (camp.unlockedDiveBellIds.includes(bellId)) return false;
  camp.unlockedDiveBellIds.push(bellId);
  state.recentEvents?.push({ kind: 'v8_bell_unlocked', audio: true, bellId, label: V8_DIVE_BELLS[bellId].label });
  return true;
}

export function fastTravelToDiveBell(state, player, bellId) {
  const camp = state?.v8Campaign;
  const bell = V8_DIVE_BELLS[bellId];
  if (!camp || !player || !bell) return false;
  if (!camp.unlockedDiveBellIds.includes(bellId)) return false;
  const gy = sampleSeabedHeight(bell.pos[0], bell.pos[2], state.seed || camp.seed);
  player.pos[0] = bell.pos[0];
  player.pos[1] = Math.max(gy + 4.2, bell.pos[1] + 4.0);
  player.pos[2] = bell.pos[2];
  player.vel[0] = 0; player.vel[1] = 0; player.vel[2] = 0;
  player.tether = null;
  camp.lastDockedBellId = bellId;
  state.recentEvents?.push({ kind: 'v8_fast_travel', audio: true, bellId, pos: [...player.pos], label: bell.label });
  return true;
}

export function setCustomMapWaypoint(state, posOrNull) {
  const camp = state?.v8Campaign;
  if (!camp) return null;
  if (!Array.isArray(posOrNull) || posOrNull.length < 2) {
    camp.customWaypoint = null;
    return null;
  }
  const x = Number(posOrNull[0]) || 0;
  const z = Number(posOrNull[2] ?? posOrNull[1]) || 0;
  const y = posOrNull.length === 3 && Number.isFinite(Number(posOrNull[1]))
    ? Number(posOrNull[1])
    : sampleSeabedHeight(x, z, state.seed || camp.seed) + 4.0;
  camp.customWaypoint = [r1(x), r1(y), r1(z)];
  return camp.customWaypoint;
}

export function discoverWorldPoi(state, poiId, player = null) {
  const normId = normalizeLegacyPoiId(poiId);
  const camp = state?.v8Campaign;
  const poi = findPoiById(normId);
  if (!camp || !poi) return false;
  if (camp.discoveredPoiIds.includes(normId)) return false;
  camp.discoveredPoiIds.push(normId);
  if (poi.voKey && !camp.unlockedAudioLogIds.includes(poi.voKey)) camp.unlockedAudioLogIds.push(poi.voKey);
  if (poi.blueprintId && !camp.unlockedWeaponIds.includes(poi.blueprintId)) camp.unlockedWeaponIds.push(poi.blueprintId);
  if (poi.codexId && state.stats?.codexUnlocked && !state.stats.codexUnlocked.includes(poi.codexId)) {
    state.stats.codexUnlocked.push(poi.codexId);
  }
  if (player && poi.rewardSalvage > 0) {
    player.carriedSalvage = (player.carriedSalvage || 0) + poi.rewardSalvage;
  }
  state.recentEvents?.push({
    kind: 'v8_poi_discovered', audio: true, poiId: poi.id, name: poi.name,
    codexId: poi.codexId || null,
    blueprintId: poi.blueprintId, rewardSalvage: poi.rewardSalvage, pos: [...poi.pos],
  });
  emitStoryComms(state, poi.speakerId || 'vane', poi.voKey, `${poi.logTitle}: ${poi.logText}`, 84);
  return true;
}

function isStepComplete(state, camp, step) {
  if (!step) return false;
  const stats = state.stats || {};
  if (step.kind === 'sonar_ping') return (stats.sonarPingsCount || 0) >= (step.goalCount || 1);
  if (step.kind === 'discover_poi') return camp.discoveredPoiIds.includes(step.targetPoiId);
  if (step.kind === 'kill_elite_or_enemies') {
    const elitesGained = (stats.elitesSlainCount || 0) - (camp.baselineElites || 0);
    const killsGained = (stats.enemiesSlainCount || 0) - (camp.baselineKills || 0);
    return elitesGained >= 1 || killsGained >= 3;
  }
  if (step.kind === 'kill_boss') {
    if (step.targetArchetype === 'kraken_core') return Boolean(stats.krakenSlain);
    if (step.targetArchetype === 'charybdis_leviathan') return Boolean(stats.leviathanSlain);
  }
  return false;
}

export function stepOpenWorldCampaign(state) {
  const camp = state?.v8Campaign;
  if (!camp || !camp.active) return null;
  const players = state.players || [];

  for (let i = 0; i < V8_WORLD_POIS.length; i++) {
    const poi = V8_WORLD_POIS[i];
    if (camp.discoveredPoiIds.includes(poi.id)) continue;
    const pPos = getPoiWorldPos(poi, state.seed || camp.seed);
    for (let j = 0; j < players.length; j++) {
      const pl = players[j];
      if (!pl || !pl.alive || !pl.isHuman) continue;
      if (dist3(pl.pos, pPos) <= poi.discoveryRadiusM) {
        discoverWorldPoi(state, poi.id, pl);
        break;
      }
    }
  }

  if (camp.campaignCompleted) return camp;
  const mission = V8_STORY_MISSIONS[camp.activeMissionIndex];
  if (!mission) return camp;
  const step = mission.steps[camp.activeStepIndex];
  if (step && !camp.emittedStepIds.includes(step.id)) {
    camp.emittedStepIds.push(step.id);
    if (step.kind === 'kill_elite_or_enemies') {
      camp.baselineKills = state.stats?.enemiesSlainCount || 0;
      camp.baselineElites = state.stats?.elitesSlainCount || 0;
      if (step.id === 'm2_s3_elite' && Array.isArray(state.enemies) && !state.enemies.some((e) => e.id === 'kestrel_vanguard')) {
        const kvPos = getPoiWorldPos(findPoiById('poi_kelp_cathedral'), state.seed || camp.seed);
        const kv = createEnemyEntity('kestrel_vanguard', 'manta_drone', [kvPos[0] + 10, kvPos[1] + 5, kvPos[2] - 8], state._rng, { isElite: true });
        assignEliteMutator(kv, 'overcharged_capacitor');
        kv.useMutatorWindup = true;
        kv.campaignTag = 'kestrel_vanguard';
        state.enemies.push(kv);
      }
    }
    if (step.id === 'm6_s1_caldera' && Array.isArray(state.enemies) && !state.enemies.some((e) => e.id === 'kestrel_rival')) {
      const cp = getPoiWorldPos(findPoiById('poi_hadal_throne'), state.seed || camp.seed);
      const kr = createEnemyEntity('kestrel_rival', 'siren_angler', [cp[0] - 18, cp[1] + 8, cp[2] + 12], state._rng, { isElite: true });
      assignEliteMutator(kr, 'sonar_jammer');
      kr.useMutatorWindup = true;
      kr.campaignTag = 'kestrel_rival';
      state.enemies.push(kr);
    }
    if (step.voKey && !camp.unlockedAudioLogIds.includes(step.voKey)) camp.unlockedAudioLogIds.push(step.voKey);
    emitStoryComms(state, step.speakerId, step.voKey, step.dialogueText, 90);
  }

  if (step && isStepComplete(state, camp, step)) {
    if (camp.activeStepIndex < mission.steps.length - 1) {
      camp.activeStepIndex += 1;
      camp.stepProgress = 0;
    } else {
      if (!camp.completedMissionIds.includes(mission.id)) camp.completedMissionIds.push(mission.id);
      const u = mission.unlocks || {};
      if (u.diveBellId) unlockDiveBellFastTravel(state, u.diveBellId);
      if (u.weaponBlueprintId && !camp.unlockedWeaponIds.includes(u.weaponBlueprintId)) camp.unlockedWeaponIds.push(u.weaponBlueprintId);
      if (u.hullTierBonus > 0) camp.ratedDepthBonusM += u.hullTierBonus;
      state.recentEvents?.push({
        kind: 'v8_mission_complete', audio: true, missionId: mission.id, title: mission.title,
        rewardSalvage: mission.rewardSalvage, unlocks: { ...u },
      });
      if (camp.activeMissionIndex < V8_STORY_MISSIONS.length - 1) {
        camp.activeMissionIndex += 1;
        camp.activeStepIndex = 0;
        camp.stepProgress = 0;
      } else {
        camp.campaignCompleted = true;
      }
    }
  }
  return camp;
}

export function getActiveV8Guidance(state, player = null) {
  const camp = state?.v8Campaign;
  const p = player || state?.players?.[0] || { pos: [14, -22, 0] };
  const origin = p.pos || [14, -22, 0];
  const mission = V8_STORY_MISSIONS[clamp(camp?.activeMissionIndex || 0, 0, V8_STORY_MISSIONS.length - 1)];
  const step = mission.steps[clamp(camp?.activeStepIndex || 0, 0, mission.steps.length - 1)];
  if (camp?.customWaypoint) {
    const wp = camp.customWaypoint;
    return {
      isCustomWaypoint: true,
      chapterCode: 'WAYPOINT',
      chapterTitle: 'Custom Exploration Marker',
      stageTitle: 'Custom Sonar Ping',
      shortLabel: 'Swim to pinned exploration waypoint',
      missionId: mission.id,
      stepId: step?.id || '',
      worldPos: [...wp],
      distanceM: r1(dist3(origin, wp)),
      verticalDeltaM: r1(wp[1] - origin[1]),
      extractionReady: false,
    };
  }
  const poi = findPoiById(step?.targetPoiId);
  const wp = poi ? getPoiWorldPos(poi, state?.seed || 1337) : [14, -22, 0];
  return {
    isCustomWaypoint: false,
    chapterCode: `${mission.act} · ${mission.code}`,
    chapterTitle: mission.title,
    stageTitle: mission.title,
    shortLabel: camp?.campaignCompleted ? 'Free-Roam: Explore all biomes & POIs' : (step?.label || mission.title),
    missionId: mission.id,
    stepId: step?.id || '',
    worldPos: wp,
    distanceM: r1(dist3(origin, wp)),
    verticalDeltaM: r1(wp[1] - origin[1]),
    extractionReady: Boolean(camp?.campaignCompleted),
    storyHint: mission.summary,
  };
}
