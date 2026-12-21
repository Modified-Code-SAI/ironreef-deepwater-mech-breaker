// Pure deterministic v8.0 Profile Loadout & Open-World Campaign Save Schema Extension.
// Backward-compatible with XR-130 CRC32 atomic save envelopes (v5_save_profile.mjs).
// Zero DOM / Zero Three.js dependencies.

import { FRAME_DEFAULT_WEAPONS, V8_ORDNANCE_WEAPONS, V8_PRIMARY_WEAPONS } from './v8_weapon_ballistics.mjs';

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
  const uniq = (arr, fallback) => {
    const out = Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.length > 0) : [...fallback];
    return Array.from(new Set([...fallback, ...out]));
  };
  return {
    activeMissionIndex: Math.max(0, Math.min(5, Math.floor(Number(raw.activeMissionIndex) || 0))),
    activeStepIndex: Math.max(0, Math.min(4, Math.floor(Number(raw.activeStepIndex) || 0))),
    completedMissionIds: Array.isArray(raw.completedMissionIds) ? raw.completedMissionIds.filter((x) => typeof x === 'string') : [],
    discoveredPoiIds: uniq(raw.discoveredPoiIds, ['poi_dry_dock']),
    unlockedDiveBellIds: uniq(raw.unlockedDiveBellIds, ['dry_dock_hub']),
    unlockedWeaponIds: uniq(raw.unlockedWeaponIds, ['twin_autocannon', 'acoustic_torpedo']),
    unlockedAudioLogIds: uniq(raw.unlockedAudioLogIds, ['v8_poi_dock']),
    campaignCompleted: Boolean(raw.campaignCompleted),
    lastDockedBellId: typeof raw.lastDockedBellId === 'string' ? raw.lastDockedBellId : 'dry_dock_hub',
    customWaypoint: Array.isArray(raw.customWaypoint) && raw.customWaypoint.length === 3 ? raw.customWaypoint.map(Number) : null,
    ratedDepthBonusM: Math.max(0, Math.min(400, Number(raw.ratedDepthBonusM) || 0)),
    equippedWeaponsByFrame: equipped,
  };
}

export function extractV8SaveFromMatchState(state) {
  const c = state?.v8Campaign;
  if (!c) return null;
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
  });
}
