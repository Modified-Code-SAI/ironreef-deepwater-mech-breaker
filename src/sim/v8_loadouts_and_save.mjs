// Pure deterministic v8.0 Profile Loadout & Open-World Campaign Save Schema Extension.
// Compatible with XR-130 CRC32 atomic save envelopes (v5_save_profile.mjs & v10_save_manager.mjs).
// Zero DOM / Zero Three.js dependencies.

import { FRAME_DEFAULT_WEAPONS, V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from './v8_weapon_ballistics.mjs';
import { normalizeV13CampaignState } from './v13_sovereign_campaign.mjs';
import { createDefaultV13SkillAndLootState } from './v13_skill_tree_and_loot.mjs';
import { extractV14SaveData } from './v14_events_and_rift.mjs';
import { createDefaultV15CraftingState } from './v15_crafting_and_loadouts.mjs';
import { normalizeV16Inventory } from './v16_caves_and_mining.mjs';

function sanitizeVec3(arr) {
  if (!Array.isArray(arr) || arr.length !== 3) return null;
  const x = Number(arr[0]);
  const y = Number(arr[1]);
  const z = Number(arr[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

function normalizeCheckpoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const playerPos = sanitizeVec3(raw.playerPos);
  if (!playerPos) return null;
  return {
    playerPos,
    hp: Number.isFinite(Number(raw.hp)) ? Math.max(1, Math.min(5000, Math.round(Number(raw.hp)))) : null,
    frameId: typeof raw.frameId === 'string' && FRAME_DEFAULT_WEAPONS[raw.frameId] ? raw.frameId : 'breaker',
    augments: Array.isArray(raw.augments) ? raw.augments.filter((a) => typeof a === 'string').slice(0, 24) : [],
    carriedSalvage: Number.isFinite(Number(raw.carriedSalvage)) ? Math.max(0, Math.round(Number(raw.carriedSalvage))) : 0,
    cursedRelics: Array.isArray(raw.cursedRelics) ? raw.cursedRelics.slice(0, 12) : [],
    krakenSlain: Boolean(raw.krakenSlain),
    leviathanSlain: Boolean(raw.leviathanSlain),
    kestrelDefeated: Boolean(raw.kestrelDefeated),
    worldTier: Math.max(1, Math.min(4, Math.floor(Number(raw.worldTier) || 1))),
    seed: Number.isFinite(Number(raw.seed)) ? (Number(raw.seed) >>> 0) : 1337,
  };
}

function normalizeV12QuestsSave(raw) {
  if (!raw || typeof raw !== 'object') return { trackedQuestId: null, completedQuestIds: [], progress: {}, spawnedNamedIds: [] };
  const completedQuestIds = Array.isArray(raw.completedQuestIds)
    ? Array.from(new Set(raw.completedQuestIds.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 48))).slice(0, 16)
    : [];
  const spawnedNamedIds = Array.isArray(raw.spawnedNamedIds)
    ? Array.from(new Set(raw.spawnedNamedIds.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 48))).slice(0, 8)
    : [];
  const progress = {};
  if (raw.progress && typeof raw.progress === 'object') {
    for (const [k, v] of Object.entries(raw.progress).slice(0, 16)) {
      if (k.length > 0 && k.length <= 48 && Number.isFinite(Number(v))) progress[k] = Math.max(0, Math.min(999, Math.floor(Number(v))));
    }
  }
  const trackedQuestId = typeof raw.trackedQuestId === 'string' && raw.trackedQuestId.length > 0 && raw.trackedQuestId.length <= 48 ? raw.trackedQuestId : null;
  return { trackedQuestId, completedQuestIds, progress, spawnedNamedIds };
}

export function createDefaultV8SaveState() {
  return {
    activeMissionIndex: 0,
    activeStepIndex: 0,
    completedMissionIds: [],
    discoveredPoiIds: ['poi_dry_dock'],
    unlockedDiveBellIds: ['dry_dock_hub'],
    unlockedWeaponIds: ['twin_autocannon', 'acoustic_torpedo'],
    unlockedAudioLogIds: ['v8_poi_dock'],
    campaignCompleted: false,
    lastDockedBellId: 'dry_dock_hub',
    customWaypoint: null,
    ratedDepthBonusM: 0,
    suitPressureTier: 1,
    worldTier: 1,
    difficulty: 'standard',
    v12Quests: normalizeV12QuestsSave(null),
    v13Campaign: normalizeV13CampaignState(null),
    v13Skills: createDefaultV13SkillAndLootState(null),
    v14Events: extractV14SaveData(null),
    v15Crafting: createDefaultV15CraftingState(null),
    v16Inventory: normalizeV16Inventory(null),
    discoveredCaveIds: [],
    midDiveCheckpoint: null,
    equippedWeaponsByFrame: {
      breaker: { primary: FRAME_DEFAULT_WEAPONS.breaker.primary, ordnance: FRAME_DEFAULT_WEAPONS.breaker.ordnance },
      goliath: { primary: FRAME_DEFAULT_WEAPONS.goliath.primary, ordnance: FRAME_DEFAULT_WEAPONS.goliath.ordnance },
      specter: { primary: FRAME_DEFAULT_WEAPONS.specter.primary, ordnance: FRAME_DEFAULT_WEAPONS.specter.ordnance },
    },
  };
}

export function normalizeV8SaveState(raw) {
  const def = createDefaultV8SaveState();
  if (!raw || typeof raw !== 'object') return def;
  const srcEq = raw.equippedWeaponsByFrame && typeof raw.equippedWeaponsByFrame === 'object' ? raw.equippedWeaponsByFrame : {};
  const equipped = {};
  for (const frameId of ['breaker', 'goliath', 'specter']) {
    const fDef = FRAME_DEFAULT_WEAPONS[frameId];
    const row = srcEq[frameId] && typeof srcEq[frameId] === 'object' ? srcEq[frameId] : {};
    equipped[frameId] = {
      primary: V8_PRIMARY_WEAPONS[row.primary] ? row.primary : fDef.primary,
      ordnance: V8_ORDNANCE_WEAPONS[row.ordnance] ? row.ordnance : fDef.ordnance,
    };
  }
  const uniq = (arr, fallback, cap = 64) => {
    const out = Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 64) : [...fallback];
    return Array.from(new Set([...fallback, ...out])).slice(0, cap);
  };
  const bonusRaw = Number(raw.ratedDepthBonusM);
  return {
    activeMissionIndex: Math.max(0, Math.min(5, Math.floor(Number(raw.activeMissionIndex) || 0))),
    activeStepIndex: Math.max(0, Math.min(4, Math.floor(Number(raw.activeStepIndex) || 0))),
    completedMissionIds: Array.isArray(raw.completedMissionIds)
      ? Array.from(new Set(raw.completedMissionIds.filter((x) => typeof x === 'string' && x.length <= 64))).slice(0, 16)
      : [],
    discoveredPoiIds: uniq(raw.discoveredPoiIds, ['poi_dry_dock'], 32),
    unlockedDiveBellIds: uniq(raw.unlockedDiveBellIds, ['dry_dock_hub'], 8),
    unlockedWeaponIds: uniq(raw.unlockedWeaponIds, ['twin_autocannon', 'acoustic_torpedo'], 16),
    unlockedAudioLogIds: uniq(raw.unlockedAudioLogIds, ['v8_poi_dock'], 64),
    campaignCompleted: Boolean(raw.campaignCompleted),
    lastDockedBellId: typeof raw.lastDockedBellId === 'string' && raw.lastDockedBellId.length <= 48 ? raw.lastDockedBellId : 'dry_dock_hub',
    customWaypoint: sanitizeVec3(raw.customWaypoint),
    ratedDepthBonusM: Number.isFinite(bonusRaw) ? Math.max(0, Math.min(500, bonusRaw)) : 0,
    suitPressureTier: Math.max(1, Math.min(5, Math.floor(Number(raw.suitPressureTier) || 1))),
    worldTier: Math.max(1, Math.min(4, Math.floor(Number(raw.worldTier) || 1))),
    difficulty: ['explorer', 'standard', 'veteran'].includes(raw.difficulty) ? raw.difficulty : 'standard',
    v12Quests: normalizeV12QuestsSave(raw.v12Quests),
    v13Campaign: normalizeV13CampaignState(raw.v13Campaign),
    v13Skills: createDefaultV13SkillAndLootState(raw.v13Skills),
    v14Events: extractV14SaveData(raw.v14Events),
    v15Crafting: createDefaultV15CraftingState(raw.v15Crafting),
    v16Inventory: normalizeV16Inventory(raw.v16Inventory),
    discoveredCaveIds: Array.isArray(raw.discoveredCaveIds) ? Array.from(new Set(raw.discoveredCaveIds.filter((x) => typeof x === 'string' && x.length <= 64))).slice(0, 16) : [],
    midDiveCheckpoint: normalizeCheckpoint(raw.midDiveCheckpoint),
    equippedWeaponsByFrame: equipped,
  };
}

export function extractV8SaveFromMatchState(state, existingSave = null) {
  const c = state?.v8Campaign;
  if (!c) return null;
  const lp = state?.players?.find((p) => p?.isHuman) || state?.players?.[0];
  const stats = state?.stats || {};
  const midDiveCheckpoint = lp && Array.isArray(lp.pos)
    ? {
        playerPos: [lp.pos[0], lp.pos[1], lp.pos[2]],
        hp: Math.max(1, Math.round(lp.hp || 1)),
        frameId: lp.frameId || 'breaker',
        augments: Array.isArray(lp.augments) ? lp.augments.slice(0, 24) : [],
        carriedSalvage: Math.max(0, Math.round(lp.carriedSalvage || 0)),
        cursedRelics: Array.isArray(lp.cursedRelics) ? lp.cursedRelics.slice(0, 12) : [],
        krakenSlain: Boolean(stats.krakenSlain),
        leviathanSlain: Boolean(stats.leviathanSlain),
        kestrelDefeated: Boolean(stats.kestrelDefeated),
        worldTier: Math.max(1, Math.min(4, Math.floor(Number(state.worldTier) || 1))),
        seed: (state.seed >>> 0) || 1337,
      }
    : existingSave?.midDiveCheckpoint || null;
  return normalizeV8SaveState({
    activeMissionIndex: c.activeMissionIndex,
    activeStepIndex: c.activeStepIndex,
    completedMissionIds: c.completedMissionIds,
    discoveredPoiIds: c.discoveredPoiIds,
    unlockedDiveBellIds: c.unlockedDiveBellIds,
    unlockedWeaponIds: c.unlockedWeaponIds,
    unlockedAudioLogIds: c.unlockedAudioLogIds,
    campaignCompleted: c.campaignCompleted,
    lastDockedBellId: c.lastDockedBellId,
    customWaypoint: c.customWaypoint,
    ratedDepthBonusM: c.ratedDepthBonusM,
    suitPressureTier: Math.max(1, Math.min(5, Math.floor(Number(c.suitPressureTier ?? existingSave?.suitPressureTier) || 1))),
    worldTier: state.worldTier || c.worldTier || existingSave?.worldTier || 1,
    difficulty: state.v12Difficulty || existingSave?.difficulty || 'standard',
    v12Quests: state.v12Quests ? normalizeV12QuestsSave(state.v12Quests) : normalizeV12QuestsSave(existingSave?.v12Quests),
    v13Campaign: state.v13Campaign ? normalizeV13CampaignState(state.v13Campaign) : normalizeV13CampaignState(existingSave?.v13Campaign),
    v13Skills: state.v13Skills ? createDefaultV13SkillAndLootState(state.v13Skills) : createDefaultV13SkillAndLootState(existingSave?.v13Skills),
    v14Events: state.v14Events ? extractV14SaveData(state.v14Events) : extractV14SaveData(existingSave?.v14Events),
    v15Crafting: state.v15Crafting ? createDefaultV15CraftingState(state.v15Crafting) : createDefaultV15CraftingState(existingSave?.v15Crafting),
    v16Inventory: state.v16Inventory ? normalizeV16Inventory(state.v16Inventory) : normalizeV16Inventory(existingSave?.v16Inventory),
    discoveredCaveIds: Array.isArray(state.v16Mining?.discoveredCaveIds) ? [...state.v16Mining.discoveredCaveIds] : Array.isArray(existingSave?.discoveredCaveIds) ? [...existingSave.discoveredCaveIds] : [],
    midDiveCheckpoint,
    equippedWeaponsByFrame: existingSave?.equippedWeaponsByFrame,
  });
}
