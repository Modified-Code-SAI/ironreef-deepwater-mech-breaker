// Pure deterministic Ironreef match simulation stepper, Co-op PvE & 2v2 PvPvE rules,
// sector streaming, asymmetric frame weapon kits, Hydro-Graze, sea mines, Lift-Bag extraction,
// Charybdis 3-phase boss encounters, acoustic propagation, and compact snapshot sync.
// Zero DOM / Zero Three.js dependencies.

import {
  ALLY_REBOOT_HOLD_SEC,
  ALLY_REBOOT_RADIUS_M,
  BLACK_BOX_CODEX,
  BLEEDOUT_RESPAWN_SEC,
  ENEMY_ARCHETYPES,
  EXPEDITION_CONTRACTS,
  EXPEDITION_OPERATIONS,
  EXTRACTION_WINCH_SEC,
  FIXED_DT,
  HARPOON_MAX_RANGE_M,
  HYDRO_GRAZE_CAPACITOR_BONUS,
  HYDRO_GRAZE_RADIUS_M,
  MAG_LOCK_CURRENT_RESIST,
  MATCH_MODES,
  MECH_FRAMES,
  SPEED_OF_SOUND_WATER,
  SQUAD_REINFORCEMENTS_DEFAULT,
  VAULT_CRACK_SEC,
  WINGMAN_MODES,
} from './constants.mjs';
import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import {
  getSectorCoords,
  getSectorFeatures,
  getSectorTacticalEntities,
  sampleOceanWorld,
  sampleSeabedHeight,
  sampleTacticalEnvironment,
} from './world_gen.mjs';
import { buildBasisFromEuler, createMechPhysicsState, stepUnderwaterBody } from './physics.mjs';
import {
  applyCombatHit,
  applySplashDamage,
  computePredictiveAimDir,
  computeSonarEchoDelaySec,
  createAcousticEvent,
  executeHarpoonBreachRip,
  findBestLockTarget,
  segmentSphereHit,
  stepStaggerTimers,
} from './combat.mjs';
import { computeAIMechControl, createEnemyEntity, stepEnemyAI } from './enemies.mjs';
import { computeEffectiveRatedDepthM } from './v11_abyss_and_suit.mjs';
import {
  AUGMENT_DRAFT_THRESHOLDS,
  FIELD_AUGMENTS,
  computeEscalationStage,
  computePlayerAugmentModifiers,
  computeRelicSalvageValue,
  rollFieldAugmentDraft,
} from './v2_augments.mjs';
import {
  DefensiveParryBuffer,
  addOverdriveCharge,
  computeCrossTetherBonus,
  computeHarpoonSlamImpact,
  getOverdriveEffects,
  stepTowedPayload,
  tryActivateOverdrive,
} from './v2_parry_combos.mjs';
import { SOS_SCAN_DURATION_SEC, SOS_SCAN_RADIUS_M } from './v2_landmarks_hazards.mjs';
import { checkKrakenLaserGridHit } from './v2_boss_kraken.mjs';
import {
  DEPTH_SHELVES,
  createDiveBellState,
  getNearestDiveBell,
  getShelfTierForDepth,
  interactDiveBellGate,
  stepDiveBellGates,
} from './v3_tiered_extraction.mjs';
import {
  CURSED_RELIC_TIERS,
  applyCursedRelicSynergy,
  attachCursedRelicToPlayer,
  clearPlayerCursedRelics,
  computeCursedRelicSalvageValue,
  computePlayerCurseModifiers,
} from './v3_cursed_relics.mjs';
import { ELITE_MUTATORS, assignEliteMutator, stepAcousticPackCoordinator } from './v3_pack_ai.mjs';
import {
  EXPEDITION_CHAPTERS,
  canCompleteOperationVictory,
  createExpeditionCampaignState,
  getActiveGuidanceTarget,
  stepExpeditionCampaign,
} from './v4_expedition_campaign.mjs';
import {
  applyRecoveryCancel,
  bufferPlayerControls,
  consumeBufferedAction,
  createActionInputBuffer,
  hasBufferedAction,
} from './input_buffer.mjs';
import {
  AUGMENT_SYNERGY_PAIRS,
  computeActiveSynergies,
} from './v5_synergies_and_progression.mjs';
import {
  createDynamicEventsState,
  detonateTowableReactorCore,
  stepDynamicOceanEvents,
} from './v5_dynamic_events.mjs';
import { applyWorldSnapshotCore, encodeWorldSnapshotCore } from './snapshot_codec.mjs';
import { createOpenWorldCampaignState, stepOpenWorldCampaign } from './v8_open_world_campaign.mjs';
import { computeMechAdvancementModifiers, normalizeCoreUpgrades, normalizeFrameMasteryXp } from './v12_mech_advancements.mjs';
import { applyDifficultyToMatchState, createDefaultV12QuestsState, getDifficultySpec, stepV12SideQuests } from './v12_wayfinding_and_quests.mjs';
import { computeFactionModifiers, createDefaultV13CampaignState, stepV13SovereignCampaign } from './v13_sovereign_campaign.mjs';
import { computeV13ProgressionBonuses, createDefaultV13SkillAndLootState } from './v13_skill_tree_and_loot.mjs';
import { createDefaultComboState, penalizeComboOnHullHit, recordBestiaryKill, recordStyleAction, spawnWorldLootDrop, stepComboDecay, stepWorldLootPickups } from './v13_dopamine_combo_engine.mjs';
import { createDefaultV14EventAndRiftState, stepV14EventsAndRift } from './v14_events_and_rift.mjs';
import { computeV15InfusionBonuses, createDefaultV15CraftingState, evaluateV15MasteryMilestones } from './v15_crafting_and_loadouts.mjs';
import { buildV16WorldColliders } from './v16_world_colliders.mjs';
import {
  createV16CavesAndMiningState,
  normalizeV16Inventory,
  sampleCaveDarkness01,
  stepV16CavesAndMining,
} from './v16_caves_and_mining.mjs';
import {
  computeSightlineSafeSpawnPos,
  createV16AbyssalFaunaState,
  damageV16Fauna,
  stepV16AbyssalFauna,
} from './v16_abyssal_fauna.mjs';
import {
  STEAM_VENT_RADIUS_M,
  addWeaponHeat,
  applyWeaponRecoilImpulse,
  resolvePlayerWeapons,
  stepProjectileUnderwaterPhysics,
  stepWeaponHeatAndVent,
} from './v8_weapon_ballistics.mjs';
import {
  applyBoidsSeparationAndAvoidance,
  createAttackTokenPool,
  createEncounterDirectorState,
  isPointInSiltCloud,
  releaseAttackToken,
  stepAttackTokenPool,
  stepEncounterDirector,
} from './v10_ai_director.mjs';
import {
  applySlotCModuleEffectsOnAction,
  applySynergyOnBreachRip,
  applySynergyPostHitEffects,
  checkCharybdisChargeBite,
  checkKrakenTiltedLaserHit,
  checkProjectileCoverHit,
  escalateEntityPoise,
  getEffectiveHitRadius,
} from './v10_combat_and_boss_polish.mjs';
import { getWorldTierSpec } from './v10_economy_and_endgame.mjs';

const CODEX_UNLOCK_ORDER = Object.keys(BLACK_BOX_CODEX);
const _splashTargetBuf = [];

function isEscortAIWingman(player, state) {
  if (!player || player.isHuman) return false;
  const players = state?.players;
  if (!Array.isArray(players)) return false;
  for (let i = 0; i < players.length; i++) {
    const pl = players[i];
    if (pl && pl.isHuman && pl.team === player.team) return true;
  }
  return false;
}

/**
 * Compute exact 3D gun-barrel muzzle world position for a diver-mech weapon slot.
 * Uses live renderer socket world position (`hint`) when supplied and valid, else
 * deterministic glTF local-space `muzzleOffsets` (+X right, +Y up, -Z forward).
 */
export function resolveMuzzleWorldPos(p, basis, slot = 'primary', hint = null) {
  let hinted = null;
  if (Array.isArray(hint) && hint.length === 3 && hint.every(Number.isFinite)) {
    hinted = hint;
  } else if (hint && typeof hint === 'object') {
    const cand =
      slot === 'primaryAlt'
        ? hint.secondary || hint.primaryAlt || hint.primary
        : hint[slot] || hint.primary;
    if (Array.isArray(cand) && cand.length === 3 && cand.every(Number.isFinite)) {
      hinted = cand;
    }
  }
  if (hinted) {
    const d = Math.hypot(hinted[0] - p.pos[0], hinted[1] - p.pos[1], hinted[2] - p.pos[2]);
    if (d <= 10.0) return [hinted[0], hinted[1], hinted[2]];
  }
  const spec = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
  const offsets = spec.muzzleOffsets || {
    primary: [1.28, 2.72, -1.95],
    primaryAlt: [1.06, 2.68, -1.95],
    harpoon: [-1.24, 2.66, -1.85],
  };
  const off = offsets[slot] || offsets.primary;
  // glTF local -Z is forward along basis.forward
  const fwdDist = -off[2];
  return [
    p.pos[0] + basis.right[0] * off[0] + basis.up[0] * off[1] + basis.forward[0] * fwdDist,
    p.pos[1] + basis.right[1] * off[0] + basis.up[1] * off[1] + basis.forward[1] * fwdDist,
    p.pos[2] + basis.right[2] * off[0] + basis.up[2] * off[1] + basis.forward[2] * fwdDist,
  ];
}

/**
 * Converge shot direction from an offset gun barrel strictly onto the camera-crosshair world target
 * (`aimWorldPoint`). Never silently bends un-aimed primary shots toward an off-axis lockTarget!
 */
export function resolveMuzzleAimDir(muzzlePos, p, basis, projSpeed, lockTarget, aimWorldPoint) {
  if (Array.isArray(aimWorldPoint) && aimWorldPoint.length === 3 && aimWorldPoint.every(Number.isFinite)) {
    const dx = aimWorldPoint[0] - muzzlePos[0];
    const dy = aimWorldPoint[1] - muzzlePos[1];
    const dz = aimWorldPoint[2] - muzzlePos[2];
    const dist = Math.hypot(dx, dy, dz);
    const fwdDot =
      dist > 1e-4 ? (dx * basis.forward[0] + dy * basis.forward[1] + dz * basis.forward[2]) / dist : -1;
    if (dist > 4.0 && fwdDot > 0.15) {
      return [dx / dist, dy / dist, dz / dist];
    }
    return [...basis.forward];
  }
  if (lockTarget && lockTarget.alive !== false && Array.isArray(lockTarget.pos)) {
    return computePredictiveAimDir(muzzlePos, projSpeed, lockTarget.pos, lockTarget.vel || [0, 0, 0], basis.forward);
  }
  return [...basis.forward];
}

function hasMod(player, modId) {
  return Array.isArray(player?.equippedMods) && player.equippedMods.includes(modId);
}


function closestPointToSegmentDistSq(p0, p1, pt) {
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const dz = p1[2] - p0[2];
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-8) {
    const ex = pt[0] - p0[0];
    const ey = pt[1] - p0[1];
    const ez = pt[2] - p0[2];
    return ex * ex + ey * ey + ez * ez;
  }
  const t = clamp(((pt[0] - p0[0]) * dx + (pt[1] - p0[1]) * dy + (pt[2] - p0[2]) * dz) / lenSq, 0, 1);
  const cx = p0[0] + dx * t - pt[0];
  const cy = p0[1] + dy * t - pt[1];
  const cz = p0[2] + dz * t - pt[2];
  return cx * cx + cy * cy + cz * cz;
}

export function createPlayerMech({
  id,
  name,
  frameId = 'breaker',
  team = 'alpha',
  isHuman = false,
  slotIndex = 0,
  spawnPos = [0, -16, 0],
  yaw = 0,
  upgrades = null,
  equippedMods = [],
  equippedPrimaryId = null,
  equippedOrdnanceId = null,
}) {
  const spec = MECH_FRAMES[frameId] || MECH_FRAMES.breaker;
  const normUpgrades = normalizeCoreUpgrades(upgrades);
  const hullBonus = (normUpgrades?.pressure_hull || 0) * 120;
  const phys = createMechPhysicsState(spec.id, spawnPos, yaw);
  return {
    ...phys,
    id,
    name: name || `${spec.codeName}`,
    kind: 'player',
    team,
    isHuman,
    slotIndex,
    alive: true,
    respawnTimer: 0,
    rebootProgress: 0,
    rebootingById: null,
    hp: spec.maxHp + hullBonus,
    maxHp: spec.maxHp + hullBonus,
    resonance: 0,
    maxResonance: spec.maxResonance,
    staggerTimer: 0,
    resonanceDecayTimer: 0,
    hitFlashTimer: 0,
    sonarTaggedTimer: 0,
    burnTimer: 0,
    burnDps: 0,
    burnAttackerId: null,
    burnAttackerTeam: null,
    jammedTimer: 0,
    shieldBrokenTimer: 0,
    radiusM: spec.radiusM,
    primaryCooldown: 0,
    harpoonCooldown: 0,
    torpedoCooldown: 0,
    sonarCooldown: 0,
    primaryFireAnimTimer: 0,
    harpoonAnimTimer: 0,
    barrelSide: 1,
    burstQueue: 0,
    burstTimer: 0,
    floodlightOn: true,
    lockTargetId: null,
    carriedSalvage: 0,
    kills: 0,
    animState: 'idle',
    animPhase: 0,
    forwardVec: [0, 0, -1],
    upgrades: normUpgrades,
    equippedMods: Array.isArray(equippedMods) ? [...equippedMods] : [],
    parryBuffer: new DefensiveParryBuffer(),
    overdriveCharge: 0,
    overdriveTimer: 0,
    overdriveId: null,
    overdriveShieldHp: 0,
    augments: [],
    pendingAugmentDraft: null,
    augmentDraftCount: 0,
    lastLandmarkId: null,
    wasInThermocline: false,
    brineEmitCooldown: 0,
    quickPingCooldown: 0,
    cursedRelics: [],
    curseStacks: 0,
    curseHeatMult: 1.0,
    curseAggroMult: 1.0,
    sonarJammedTimer: 0,
    canBreachRip: false,
    breachRipTargetId: null,
    contextualPrompt: null,
    v3BotRole: null,
    lastInputSeq: 0,
    inputBuffer: createActionInputBuffer(),
    activeSynergies: [],
    parryDirectCoreTimer: 0,
    equippedPrimaryId,
    equippedOrdnanceId,
    weaponHeat: 0,
    overheatedTimer: 0,
    miningBeam: { active: false, targetNodeId: null, targetPos: null, oreId: null, progress01: 0 },
    caveDarkness01: 0,
    steamVentTimer: 0,
  };
}

function loadSectorIntoState(state, sx, sz) {
  const key = `${sx},${sz}`;
  if (state.loadedSectors.has(key)) return false;
  state.loadedSectors.add(key);

  const feats = getSectorFeatures(sx, sz, state.seed);
  const existingVaultIds = new Set(state.salvageVaults.map((v) => v.id));
  for (let f = 0; f < feats.length; f++) {
    const feat = feats[f];
    if (feat.type === 'salvage_vault' && !existingVaultIds.has(feat.id)) {
      existingVaultIds.add(feat.id);
      state.salvageVaults.push({
        id: feat.id,
        pos: [feat.x, feat.y + 1.8, feat.z],
        biomeId: feat.biomeId,
        salvageValue: feat.salvageValue || 320,
        winchProgress: 0,
        winchOwnerTeam: null,
        claimed: false,
        ambush50Spawned: false,
      });
    }
  }

  const tactical = getSectorTacticalEntities(sx, sz, state.seed);

  const existingExtIds = new Set(state.extractions.map((e) => e.id));
  for (let i = 0; i < tactical.extractionZones.length; i++) {
    const ez = tactical.extractionZones[i];
    if (!existingExtIds.has(ez.id)) {
      existingExtIds.add(ez.id);
      state.extractions.push({ ...ez, pos: [...ez.pos] });
    }
  }

  const existingMineIds = new Set(state.seaMines.map((m) => m.id));
  for (let i = 0; i < tactical.seaMines.length; i++) {
    const m = tactical.seaMines[i];
    if (!existingMineIds.has(m.id)) {
      existingMineIds.add(m.id);
      state.seaMines.push({ ...m, pos: [...m.pos] });
    }
  }

  const existingColIds = new Set(state.landmarkColliders.map((c) => c.id));
  for (let i = 0; i < tactical.colliders.length; i++) {
    const c = tactical.colliders[i];
    if (!existingColIds.has(c.id)) {
      existingColIds.add(c.id);
      state.landmarkColliders.push({ ...c, pos: [...c.pos] });
    }
  }

  const existingVentIds = new Set(state.activeVents.map((v) => v.id));
  for (let i = 0; i < tactical.vents.length; i++) {
    const v = tactical.vents[i];
    if (!existingVentIds.has(v.id)) {
      existingVentIds.add(v.id);
      state.activeVents.push({ ...v, pos: [...v.pos] });
    }
  }

  const existingEnemyIds = new Set(state.enemies.map((e) => e.id));
  const soloScale = state.soloEnemyScale || 1.0;
  const maxEnemiesCap = soloScale < 1.0 ? Math.round(36 * soloScale) : 36;
  const maxSectorSpawns =
    soloScale < 1.0
      ? Math.max(1, Math.floor(tactical.enemySpawns.length * soloScale))
      : tactical.enemySpawns.length;
  for (let i = 0; i < Math.min(maxSectorSpawns, tactical.enemySpawns.length); i++) {
    const sp = tactical.enemySpawns[i];
    if (state.v8Campaign?.active && Math.hypot(sp.pos[0] - 14, sp.pos[2]) < 95) continue;
    if (!existingEnemyIds.has(sp.id) && state.enemies.length < maxEnemiesCap) {
      existingEnemyIds.add(sp.id);
      const ent = createEnemyEntity(sp.id, sp.archetype, sp.pos, state._rng, { isElite: sp.isElite });
      if (soloScale < 1.0 && ent.archetype !== 'charybdis_leviathan' && ent.archetype !== 'kraken_core') {
        ent.maxHp = Math.max(80, Math.round(ent.maxHp * soloScale));
        ent.hp = ent.maxHp;
      }
      if ((state.worldTier || 1) > 1) {
        const wt = getWorldTierSpec(state.worldTier);
        ent.maxHp = Math.round(ent.maxHp * wt.enemyHpMult);
        ent.hp = ent.maxHp;
        ent.damageMult = (ent.damageMult || 1.0) * wt.enemyDmgMult;
        ent.salvageMult = (ent.salvageMult || 1.0) * wt.salvageMult;
      }
      ent._v12BaseMaxHp = ent.maxHp;
      ent._v12BaseDmgMult = ent.damageMult || 1.0;
      ent._v12BaseSalvageMult = ent.salvageMult || 1.0;
      if (state.v12Difficulty && state.v12Difficulty !== 'standard') {
        const dSpec = getDifficultySpec(state.v12Difficulty);
        ent.maxHp = Math.max(40, Math.round(ent._v12BaseMaxHp * dSpec.enemyHpMult));
        ent.hp = ent.maxHp;
        ent.damageMult = ent._v12BaseDmgMult * dSpec.enemyDmgMult;
        ent.salvageMult = ent._v12BaseSalvageMult * dSpec.rewardMult;
      }
      state.enemies.push(ent);
    }
  }

  // Merge v2 Hero Landmarks, Dynamic Hazards, Depth Relics, SOS Beacons, and Towable Canisters
  const existingLmIds = new Set(state.heroLandmarks.map((x) => x.id));
  for (let i = 0; i < (tactical.heroLandmarks || []).length; i++) {
    const lm = tactical.heroLandmarks[i];
    if (!existingLmIds.has(lm.id)) {
      existingLmIds.add(lm.id);
      state.heroLandmarks.push(lm);
    }
  }
  const existingThIds = new Set(state.thermoclines.map((x) => x.id));
  for (let i = 0; i < (tactical.thermoclines || []).length; i++) {
    const th = tactical.thermoclines[i];
    if (!existingThIds.has(th.id)) {
      existingThIds.add(th.id);
      state.thermoclines.push(th);
    }
  }
  const existingBpIds = new Set(state.brinePools.map((x) => x.id));
  for (let i = 0; i < (tactical.brinePools || []).length; i++) {
    const bp = tactical.brinePools[i];
    if (!existingBpIds.has(bp.id)) {
      existingBpIds.add(bp.id);
      state.brinePools.push(bp);
    }
  }
  const existingRelicIds = new Set(state.depthRelics.map((x) => x.id));
  for (let i = 0; i < (tactical.depthRelics || []).length; i++) {
    const rl = tactical.depthRelics[i];
    if (!existingRelicIds.has(rl.id)) {
      existingRelicIds.add(rl.id);
      state.depthRelics.push({ ...rl, pos: [...rl.pos] });
    }
  }
  const existingSosIds = new Set(state.sosBeacons.map((x) => x.id));
  for (let i = 0; i < (tactical.sosBeacons || []).length; i++) {
    const sb = tactical.sosBeacons[i];
    if (!existingSosIds.has(sb.id)) {
      existingSosIds.add(sb.id);
      state.sosBeacons.push({ ...sb, pos: [...sb.pos] });
    }
  }
  const existingCanIds = new Set(state.towableCanisters.map((x) => x.id));
  for (let i = 0; i < (tactical.towableCanisters || []).length; i++) {
    const cn = tactical.towableCanisters[i];
    if (!existingCanIds.has(cn.id)) {
      existingCanIds.add(cn.id);
      state.towableCanisters.push({ ...cn, pos: [...cn.pos], vel: [...(cn.vel || [0, 0, 0])] });
    }
  }

  return true;
}

/**
 * Stream any unloaded sectors within (sx±1, sz±1) around all players and cull far idle non-boss enemies.
 */
export function syncStreamedSectors(state) {
  let loadedAny = false;
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    const { sx, sz } = getSectorCoords(p.pos[0], p.pos[2]);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (loadSectorIntoState(state, sx + dx, sz + dz)) {
          loadedAny = true;
        }
      }
    }
  }

  // Cull idle non-boss enemies > 650m from all players when enemy population exceeds 26
  if (state.enemies.length > 26) {
    const kept = [];
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive || e.archetype === 'charybdis_leviathan' || e.archetype === 'kraken_core') {
        kept.push(e);
        continue;
      }
      let minDist = Infinity;
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        const d = Math.hypot(e.pos[0] - pl.pos[0], e.pos[1] - pl.pos[1], e.pos[2] - pl.pos[2]);
        if (d < minDist) minDist = d;
      }
      if (minDist <= 650 || e.animState !== 'patrol') {
        kept.push(e);
      }
    }
    state.enemies = kept;
  }

  return loadedAny;
}

/**
 * Create a complete deterministic match state for Co-op PvE (1-4P) or 2v2 PvPvE.
 */
export function createMatchState({
  mode = 'coop_pve',
  operationId = null,
  seed = 1337,
  roomCode = 'SOLO',
  localPlayerId = 'p1',
  localFrameId = 'breaker',
  upgrades = null,
  playerCount = undefined,
  wingmanMode = undefined,
  contractId = 'black_box_sweep',
  equippedMods = [],
} = {}) {
  const opSpec = operationId && EXPEDITION_OPERATIONS[operationId] ? EXPEDITION_OPERATIONS[operationId] : null;
  const effectiveMode = opSpec ? opSpec.mode : mode;
  const numericSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(seed);
  const rng = mulberry32(numericSeed ^ 0x9e3779b9);
  const modeSpec = MATCH_MODES[effectiveMode] || MATCH_MODES.coop_pve;
  const effectiveContractId = contractId || opSpec?.defaultContractId || 'black_box_sweep';
  const contractSpec = EXPEDITION_CONTRACTS[effectiveContractId] || EXPEDITION_CONTRACTS.black_box_sweep;
  const effectiveTargetSalvage = opSpec ? opSpec.targetSalvage : modeSpec.targetSalvage;

  // v4.0 True Solo Default & Optional Escort-Only AI Wingmen resolution
  const isSoloRoom = roomCode === 'SOLO' && modeSpec.id !== 'pvpve_2v2';
  let resolvedWingmanMode = wingmanMode;
  let totalSlots = 4;
  if (modeSpec.id === 'pvpve_2v2') {
    resolvedWingmanMode = wingmanMode || 'pvpve_2v2';
    totalSlots = clamp(typeof playerCount === 'number' ? playerCount : 4, 2, 4);
  } else if (isSoloRoom) {
    if (wingmanMode === 'solo') {
      resolvedWingmanMode = 'solo';
      totalSlots = 1;
    } else if (wingmanMode === 'escort_1') {
      resolvedWingmanMode = 'escort_1';
      totalSlots = 2;
    } else if (wingmanMode === 'escort_2') {
      resolvedWingmanMode = 'escort_2';
      totalSlots = 3;
    } else if (wingmanMode === 'escort_3') {
      resolvedWingmanMode = 'escort_3';
      totalSlots = 4;
    } else if (typeof playerCount === 'number') {
      totalSlots = clamp(playerCount, 1, 4);
      resolvedWingmanMode =
        totalSlots <= 1 ? 'solo' : totalSlots === 2 ? 'escort_1' : totalSlots === 3 ? 'escort_2' : 'escort_3';
    } else {
      resolvedWingmanMode = 'solo';
      totalSlots = 1;
    }
  } else {
    resolvedWingmanMode = wingmanMode || 'coop';
    totalSlots = clamp(typeof playerCount === 'number' ? playerCount : 4, 1, 4);
  }

  const soloEnemyScale =
    isSoloRoom && resolvedWingmanMode === 'solo'
      ? opSpec?.id === 'op_1_sunlit_shelf' || opSpec?.id === 'op_2_dreadnought_purge'
        ? 0.75
        : opSpec?.id === 'op_3_charybdis_abyss' || opSpec?.id === 'op_4_apex_boss_raid'
          ? 0.80
          : 1.0
      : 1.0;

  const recentEvents = [];
  const state = {
    version: 4,
    mode: modeSpec.id,
    wingmanMode: resolvedWingmanMode,
    soloEnemyScale,
    operationId: opSpec ? opSpec.id : null,
    operation: opSpec
      ? {
          id: opSpec.id,
          code: opSpec.code,
          label: opSpec.label,
          zoneLabel: opSpec.zoneLabel,
          bossRequired: !!opSpec.bossRequired,
          krakenRequired: !!opSpec.krakenRequired,
          dualBossRaid: !!opSpec.dualBossRaid,
          endless: !!opSpec.endless,
          threatScale: opSpec.threatScale || 1.0,
          nextOperationId: opSpec.nextOperationId || null,
        }
      : null,
    threatTier: 1,
    escalation: computeEscalationStage(0, 0, 0),
    roomCode,
    seed: numericSeed,
    tick: 0,
    timeSec: 0,
    hitStopTimer: 0,
    nextEntityId: 100,
    matchStatus: 'active', // 'active' | 'victory' | 'defeat'
    winnerTeam: null,
    teamScores: { alpha: 0, bravo: 0 },
    reinforcements: {
      alpha: SQUAD_REINFORCEMENTS_DEFAULT,
      bravo: SQUAD_REINFORCEMENTS_DEFAULT,
    },
    targetSalvage: effectiveTargetSalvage,
    contract: {
      id: contractSpec.id,
      label: contractSpec.label,
      targetDesc: contractSpec.targetDesc,
      progress: 0,
      goalCount: contractSpec.goalCount,
      completed: false,
      bonusSalvage: contractSpec.bonusSalvage,
    },
    players: [],
    enemies: [],
    projectiles: [],
    salvageVaults: [],
    extractions: [],
    seaMines: [],
    salvageDrops: [],
    decoys: [],
    activeVents: [],
    landmarkColliders: [],
    heroLandmarks: [],
    thermoclines: [],
    brinePools: [],
    depthRelics: [],
    sosBeacons: [],
    towableCanisters: [],
    activePings: [],
    discoveredLandmarks: [],
    loadedSectors: new Set(),
    acousticEvents: [],
    v3Tier: createDiveBellState(numericSeed, opSpec ? opSpec.id : null),
    v3Pack: { hotspotsCount: 0, flankAssignments: 0, tenderAssignments: 0, convergenceOrders: 0, mutatorPulses: 0, lastTick: 0 },
    recentEvents, // drained each frame by renderer & audio engine
    events: recentEvents, // v2.0 contract event bus alias
    stats: {
      whiffVfxCount: 0,
      hitImpactCount: 0,
      audioEventsCount: 0,
      sonarPingsCount: 0,
      breachRipsCount: 0,
      staggerBreaksCount: 0,
      maxDepthReachedM: 0,
      hydroGrazesCount: 0,
      extractionsCount: 0,
      minesDetonatedCount: 0,
      alliesRebootedCount: 0,
      vaultsCrackedCount: 0,
      elitesSlainCount: 0,
      leviathanSlain: false,
      krakenSlain: false,
      parriesCount: 0,
      overdrivesCount: 0,
      augmentsPickedCount: 0,
      relicsCollectedCount: 0,
      sosScannedCount: 0,
      harpoonSlamsCount: 0,
      diveBellsBankedCount: 0,
      diveBellDescentsCount: 0,
      cursedRelicsExtractedCount: 0,
      damageDealt: 0,
      damageTaken: 0,
      codexUnlocked: [],
    },
    _rng: rng,
  };

  // Spawn Diver-Mech slots (True Solo spawns 1 player; escort_1/escort_2 spawn 1-2 leashed wingmen; Co-op/2v2 up to 4)
  // Place wingmen well behind/flanking the staging shelf (+Z) so Title/Mech Bay hero framing stays 100% clean.
  const frameCycle = [localFrameId || 'breaker', 'goliath', 'specter', 'breaker'];
  const anchorX = opSpec?.spawnPos ? opSpec.spawnPos[0] - 14 : 0;
  const anchorZ = opSpec?.spawnPos ? opSpec.spawnPos[2] : 0;
  for (let i = 0; i < totalSlots; i++) {
    const isBravo = modeSpec.id === 'pvpve_2v2' && i >= 2;
    const team = isBravo ? 'bravo' : 'alpha';
    const baseAngle = isBravo ? Math.PI + (i - 2) * 0.45 : i === 0 ? 0 : Math.PI * 0.72 + (i - 1) * 0.36;
    const radius = isBravo ? 210 : i === 0 ? 14 : 28 + i * 10;
    const sx = anchorX + Math.cos(baseAngle) * radius;
    const sz = anchorZ + Math.sin(baseAngle) * radius - (isBravo ? 160 : 0);
    const groundY = sampleSeabedHeight(sx, sz, numericSeed);
    // Keep OP 03/04 deep spawns safely above Specter's 460m crush depth while preserving shelf seabed cover
    const minSafeSpawnY = opSpec?.id === 'op_3_charybdis_abyss' ? -320.0 : opSpec?.id === 'op_4_apex_boss_raid' ? -360.0 : -760.0;
    const sy = Math.min(-12, Math.max(groundY + 12.0, minSafeSpawnY));
    const yaw = isBravo ? 0 : Math.PI * 0.08;
    // Standalone deep operations grant certified pressure-suit baselines; Open-World Campaign starts strictly at Mk I (350m)
    const opSuitTier = !state.v8Campaign?.active
      ? (opSpec?.id === 'op_4_apex_boss_raid' ? 3 : opSpec?.id === 'op_3_charybdis_abyss' ? 2 : 1)
      : 1;

    const mech = createPlayerMech({
      id: i === 0 ? localPlayerId : `slot_${i + 1}`,
      name: i === 0 ? `YOU · ${MECH_FRAMES[frameCycle[i]].codeName}` : `${team === 'bravo' ? 'RIVAL' : 'WING'}-${i + 1}`,
      frameId: frameCycle[i],
      team,
      isHuman: i === 0,
      slotIndex: i,
      spawnPos: [sx, sy, sz],
      yaw,
      upgrades: i === 0 ? upgrades : null,
      equippedMods: i === 0 ? equippedMods : [],
    });
    mech.suitPressureTier = opSuitTier;
    state.players.push(mech);
  }

  // Spawn curated initial deep-sea enemies + 1 migrating CHARYBDIS Trench Leviathan first
  // so hero encounter IDs remain stable and guaranteed
  const enemySpawns = [
    { archetype: 'manta_drone', pos: [26, -24, -68], isElite: false },
    { archetype: 'manta_drone', pos: [-38, -28, -84], isElite: false },
    { archetype: 'dredge_walker', pos: [44, -95, -162], isElite: false },
    { archetype: 'manta_drone', pos: [72, -62, -138], isElite: false },
    { archetype: 'siren_angler', pos: [-54, -145, -190], isElite: false },
    { archetype: 'dredge_walker', pos: [110, -195, -240], isElite: false },
    { archetype: 'siren_angler', pos: [165, -260, -295], isElite: true },
    { archetype: 'charybdis_leviathan', pos: [195, -310, -325], isElite: false },
  ];
  for (let i = 0; i < enemySpawns.length; i++) {
    const sp = enemySpawns[i];
    // Fair solo pack trim on OP 01-02 (skip redundant flanking drone while preserving bosses & core mix)
    if (soloEnemyScale < 1.0 && (i === 3 || i === 5)) continue;
    const groundY = sampleSeabedHeight(sp.pos[0], sp.pos[2], numericSeed);
    const clampedY = Math.min(-12, Math.max(groundY + 5.5, sp.pos[1]));
    const ent = createEnemyEntity(`enemy_${i + 1}`, sp.archetype, [sp.pos[0], clampedY, sp.pos[2]], rng, { isElite: sp.isElite });
    if (soloEnemyScale < 1.0 && ent.archetype !== 'charybdis_leviathan') {
      ent.maxHp = Math.max(80, Math.round(ent.maxHp * soloEnemyScale));
      ent.hp = ent.maxHp;
    }
    state.enemies.push(ent);
  }

  // Spawn curated v2.0 AEGIS KRAKEN-CORE inside Breached Dreadnought Reactor Bay + support pack
  const v2Spawns = [
    { id: 'boss_kraken_1', archetype: 'kraken_core', pos: [82, -182, -204], isElite: false },
    { id: 'enemy_v2_tender_1', archetype: 'shield_tender', pos: [96, -174, -196], isElite: false },
    { id: 'enemy_v2_leech_1', archetype: 'leech_swarmer', pos: [-46, -90, -172], isElite: false },
    { id: 'enemy_v2_leech_2', archetype: 'leech_swarmer', pos: [68, -172, -192], isElite: false },
  ];
  for (let i = 0; i < v2Spawns.length; i++) {
    const sp = v2Spawns[i];
    const groundY = sampleSeabedHeight(sp.pos[0], sp.pos[2], numericSeed);
    const clampedY = Math.min(-16, Math.max(groundY + 8.0, sp.pos[1]));
    const ent = createEnemyEntity(sp.id, sp.archetype, [sp.pos[0], clampedY, sp.pos[2]], rng, { isElite: sp.isElite });
    if (soloEnemyScale < 1.0 && ent.archetype !== 'kraken_core') {
      ent.maxHp = Math.max(60, Math.round(ent.maxHp * soloEnemyScale));
      ent.hp = ent.maxHp;
    }
    state.enemies.push(ent);
  }

  // Load initial core sectors (-1..1, -2..1) and player-adjacent sectors
  for (let sz = -2; sz <= 1; sz++) {
    for (let sx = -1; sx <= 1; sx++) {
      loadSectorIntoState(state, sx, sz);
    }
  }
  syncStreamedSectors(state);

  // On OP 03 (Project Charybdis), guarantee a navigable mid-trench Deep Relic Vault (~240..365m depth)
  // within safe crush-depth margins for all 3 frames (Breaker/Goliath/Specter) and balance solo trench pack pressure.
  if (opSpec?.id === 'op_3_charybdis_abyss') {
    const p0 = state.players[0]?.pos || [152, -268, -286];
    let bestPt = null;
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const vx = Math.round(p0[0] + Math.cos(ang) * 95);
      const vz = Math.round(p0[2] + Math.sin(ang) * 95);
      const gy = sampleSeabedHeight(vx, vz, numericSeed);
      const depth = -gy;
      const score = Math.abs(depth - 290) + (depth > 395 ? (depth - 395) * 4 : 0);
      if (!bestPt || score < bestPt.score) bestPt = { x: vx, y: gy, z: vz, score };
    }
    if (bestPt) {
      const vaultY = Math.max(-385, bestPt.y + 1.8);
      state.salvageVaults.unshift({
        id: 'op3_canyon_relic_vault',
        pos: [bestPt.x, vaultY, bestPt.z],
        biomeId: 'basalt_canyon',
        salvageValue: 780,
        winchProgress: 0,
        winchOwnerTeam: null,
        claimed: false,
        ambush50Spawned: false,
      });
    }
    if (isSoloRoom && resolvedWingmanMode === 'solo') {
      for (let i = 0; i < state.enemies.length; i++) {
        const en = state.enemies[i];
        if (!en || en.archetype !== 'charybdis_leviathan') continue;
        en.maxHp = Math.round(en.maxHp * 0.82);
        en.hp = en.maxHp;
      }
    }
  } else if (opSpec?.id === 'op_4_apex_boss_raid' && isSoloRoom && resolvedWingmanMode === 'solo') {
    // Fair solo scaling on 4P Apex Raid bosses (non-bosses already scaled by soloEnemyScale = 0.80)
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (!en || (en.archetype !== 'charybdis_leviathan' && en.archetype !== 'kraken_core')) continue;
      en.maxHp = Math.round(en.maxHp * 0.82);
      en.hp = en.maxHp;
    }
  }

  // Initialize v4.0 Multi-Stage Connected Expedition Campaign & Guidance state
  state.v4Campaign = createExpeditionCampaignState(opSpec ? opSpec.id : null, numericSeed, state);
  // Initialize v5.0 Dynamic Ocean Events, Destructible Coral Pillars, Reactor Cores & presentation slow-mo timer
  state.v5Events = createDynamicEventsState(numericSeed, opSpec ? opSpec.id : null);
  state.slowMoTimer = 0;
  state.slowMoScale = 1.0;
  // Initialize v8.0 Seamless Open-World Campaign (active when launched from Odyssey campaign mode)
  const opts = arguments[0] || {};
  state.v8Campaign = createOpenWorldCampaignState(numericSeed, opts.savedV8Campaign || null);
  state.v8Campaign.active = Boolean(opts.openWorldCampaign);
  state.v12Quests = createDefaultV12QuestsState(opts.savedV12Quests || opts.savedV8Campaign?.v12Quests || null);
  state.v13Campaign = createDefaultV13CampaignState(opts.savedV13Campaign || opts.savedV8Campaign?.v13Campaign || null);
  state.v13Skills = createDefaultV13SkillAndLootState(opts.savedV13Skills || opts.savedV8Campaign?.v13Skills || null);
  state.v13Combo = createDefaultComboState();
  state.v14Events = createDefaultV14EventAndRiftState(opts.savedV14Events || opts.savedV8Campaign?.v14Events || null);
  state.v15Crafting = createDefaultV15CraftingState(opts.savedV15Crafting || opts.savedV8Campaign?.v15Crafting || null);
  const v16MiningData = createV16CavesAndMiningState(numericSeed);
  const savedCaves = opts.savedV8Campaign?.discoveredCaveIds;
  if (Array.isArray(savedCaves) && savedCaves.length > 0) {
    v16MiningData.discoveredCaveIds = Array.from(new Set(savedCaves.filter((x) => typeof x === 'string')));
    for (let ci = 0; ci < v16MiningData.caves.length; ci++) {
      if (v16MiningData.discoveredCaveIds.includes(v16MiningData.caves[ci].id)) v16MiningData.caves[ci].discovered = true;
    }
  }
  state.v16Caves = v16MiningData.caves;
  state.v16Mining = v16MiningData;
  state.v16Inventory = normalizeV16Inventory(opts.savedV16Inventory || opts.savedV8Campaign?.v16Inventory || null);
  state.v16Fauna = createV16AbyssalFaunaState(numericSeed);
  state.v16Colliders = buildV16WorldColliders(numericSeed, state.v16Caves, state.v3Tier?.diveBells);
  state.v12Difficulty = getDifficultySpec(opts.difficulty || opts.savedV8Campaign?.difficulty || 'standard').id;
  state.frameMasteryXp = normalizeFrameMasteryXp(opts.frameMasteryXp || opts.savedV8Campaign?.frameMasteryXp || null);
  if (state.v8Campaign.active) {
    if (!opts.restoreCheckpoint && state.players[0]) state.players[0].yaw = -0.04;
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (!en || en.archetype === 'kraken_core' || en.archetype === 'charybdis_leviathan') continue;
      const dx = en.pos[0] - 14, dz = en.pos[2];
      const d = Math.hypot(dx, dz);
      if (d < 95) {
        const nx = d > 0.01 ? dx / d : 0.25, nz = d > 0.01 ? dz / d : -0.97;
        en.pos[0] = 14 + nx * 115;
        en.pos[2] = nz * 115;
        const gy = sampleSeabedHeight(en.pos[0], en.pos[2], numericSeed);
        en.pos[1] = Math.min(-12, Math.max(gy + 5.5, en.pos[1]));
      }
    }
  }
  state.worldTier = Math.max(1, Math.min(4, Math.floor(Number(opts.worldTier || opts.savedV8Campaign?.worldTier || 1))));
  state.localPlayerId = localPlayerId;
  const wtSpec = getWorldTierSpec(state.worldTier);
  state.worldTierSpec = wtSpec;
  const rawInv = opts.sinkInventory && typeof opts.sinkInventory === 'object' ? opts.sinkInventory : null;
  state.sinkInventory = {
    repairKits: Math.max(0, Math.round(Number(rawInv?.repairKits) || 0)),
    relicInsurance: Math.max(0, Math.round(Number(rawInv?.relicInsurance) || 0)),
    rerollTokens: Math.max(0, Math.round(Number(rawInv?.rerollTokens) || 0)),
    overclockTier: Math.max(0, Math.min(3, Math.round(Number(rawInv?.overclockTier) || 0))),
    prestigeRank: Math.max(0, Math.round(Number(rawInv?.prestigeRank) || 0)),
  };
  for (let i = 0; i < state.players.length; i++) {
    const pl = state.players[i];
    if (!pl) continue;
    if (pl.id === localPlayerId || pl.isHuman) {
      pl.repairKits = state.sinkInventory.repairKits;
      pl.relicInsurance = state.sinkInventory.relicInsurance;
      pl.rerollTokens = state.sinkInventory.rerollTokens;
      pl.overclockTier = state.sinkInventory.overclockTier;
      pl.prestigeRank = state.sinkInventory.prestigeRank;
    }
  }
  if (state.worldTier > 1) {
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (!en) continue;
      en.maxHp = Math.round(en.maxHp * wtSpec.enemyHpMult);
      en.hp = en.maxHp;
      en.damageMult = (en.damageMult || 1.0) * wtSpec.enemyDmgMult;
      en.salvageMult = (en.salvageMult || 1.0) * wtSpec.salvageMult;
    }
  }
  applyDifficultyToMatchState(state, state.v12Difficulty);
  // Restore mid-dive checkpoint only when explicitly requested with openWorldCampaign
  const ck = opts.savedV8Campaign?.midDiveCheckpoint;
  if (state.v8Campaign.active && opts.restoreCheckpoint && ck && Array.isArray(ck.playerPos) && state.players[0]) {
    state.players[0].pos[0] = Number(ck.playerPos[0]) || state.players[0].pos[0];
    state.players[0].pos[1] = Number(ck.playerPos[1]) || state.players[0].pos[1];
    state.players[0].pos[2] = Number(ck.playerPos[2]) || state.players[0].pos[2];
    if (Number.isFinite(ck.hp) && ck.hp > 0) state.players[0].hp = Math.min(state.players[0].maxHp, ck.hp);
    if (Array.isArray(ck.augments)) state.players[0].augments = ck.augments.slice(0, 24);
    if (Number.isFinite(ck.carriedSalvage)) state.players[0].carriedSalvage = ck.carriedSalvage;
    if (ck.krakenSlain) state.stats.krakenSlain = true;
    if (ck.leviathanSlain) state.stats.leviathanSlain = true;
    if (ck.kestrelDefeated) state.stats.kestrelDefeated = true;
  }

  return state;
}

function pushEvent(state, evt) {
  state.recentEvents.push(evt);
  if (evt.audio) state.stats.audioEventsCount++;
}

function emitAcoustic(state, params) {
  const evt = createAcousticEvent(`ac_${state.nextEntityId++}`, {
    ...params,
    createdAt: state.timeSec,
  });
  state.acousticEvents.push(evt);
  pushEvent(state, { kind: 'acoustic', audio: true, event: evt });
  return evt;
}

function unlockCodexEntry(state, preferredId = null) {
  let targetId = preferredId;
  if (!targetId || state.stats.codexUnlocked.includes(targetId)) {
    targetId = CODEX_UNLOCK_ORDER.find((id) => !state.stats.codexUnlocked.includes(id)) || null;
  }
  if (targetId && !state.stats.codexUnlocked.includes(targetId)) {
    state.stats.codexUnlocked.push(targetId);
    pushEvent(state, { kind: 'codex_unlocked', audio: true, codexId: targetId });
  }
}

function advanceContract(state, contractId, amount = 1, team = 'alpha') {
  if (!state.contract || state.contract.completed || state.contract.id !== contractId) return;
  state.contract.progress = Math.min(state.contract.goalCount, state.contract.progress + amount);
  if (state.contract.progress >= state.contract.goalCount) {
    state.contract.completed = true;
    const rewardTeam = team === 'bravo' ? 'bravo' : 'alpha';
    state.teamScores[rewardTeam] = (state.teamScores[rewardTeam] || 0) + state.contract.bonusSalvage;
    pushEvent(state, {
      kind: 'contract_complete',
      audio: true,
      contractId: state.contract.id,
      bonusSalvage: state.contract.bonusSalvage,
      team: rewardTeam,
    });
  }
}

function spawnAmbushWave(state, centerPos, count = 2, isElite = false) {
  const openWorld = Boolean(state.v8Campaign?.active);
  const lp = openWorld ? (state.players || []).find((p) => p && p.alive && p.isHuman) : null;
  for (let k = 0; k < count; k++) {
    let ex, ey, ez;
    if (lp) {
      const minD = Math.abs(lp.pos[1]) > 220 ? 65 : 95;
      [ex, ey, ez] = computeSightlineSafeSpawnPos(lp.pos, lp.yaw || 0, minD, minD + 30, (state.seed || 1337) + k * 53, state._rng);
    } else {
      const ang = state._rng() * Math.PI * 2;
      const r = 46 + state._rng() * 18;
      ex = centerPos[0] + Math.cos(ang) * r;
      ez = centerPos[2] + Math.sin(ang) * r;
      const world = sampleOceanWorld(ex, ez, state.seed);
      ey = Math.min(-12, Math.max(world.seabedY + 8, centerPos[1] + 4));
    }
    const world = sampleOceanWorld(ex, ez, state.seed);
    const archetype = k % 2 === 0 ? 'manta_drone' : world.depthM > 120 ? 'siren_angler' : 'manta_drone';
    state.enemies.push(
      createEnemyEntity(`ambush_${state.nextEntityId++}`, archetype, [ex, ey, ez], state._rng, { isElite })
    );
  }
}

function spawnEnemyProjectile(state, enemy, dir, projType, telegraphType = null) {
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  const dmgMult = enemy.damageMult || 1.0;
  let speed = spec.projectileSpeedMps;
  let vel = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
  let gravity = 0;
  let splashRadiusM = 0;
  const resolvedTelegraph =
    telegraphType || (projType === 'enemy_mortar' ? 'unblockable' : 'parryable');

  if (projType === 'enemy_mortar') {
    speed = 38;
    gravity = 13.5;
    splashRadiusM = 11.0;
    const upLen = Math.hypot(dir[0], dir[1] + 0.34, dir[2]) || 1;
    vel = [(dir[0] / upLen) * speed, ((dir[1] + 0.34) / upLen) * speed, (dir[2] / upLen) * speed];
  }

  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    type: projType,
    telegraphType: resolvedTelegraph,
    ownerId: enemy.id,
    team: 'wild',
    pos: [
      enemy.pos[0] + dir[0] * (enemy.radiusM + 1.2),
      enemy.pos[1] + dir[1] * (enemy.radiusM + 1.2),
      enemy.pos[2] + dir[2] * (enemy.radiusM + 1.2),
    ],
    prevPos: [enemy.pos[0], enemy.pos[1], enemy.pos[2]],
    vel,
    gravity,
    splashRadiusM,
    damage: spec.damage * dmgMult,
    resonance: spec.resonanceDamage * dmgMult,
    age: 0,
    maxAge: projType === 'enemy_mortar' ? 4.5 : 3.4,
    radius: projType === 'plasma_orb' ? 1.8 : projType === 'kraken_lance' ? 1.1 : projType === 'enemy_mortar' ? 1.15 : 0.7,
    targetId: null,
    _grazedBy: new Set(),
  });
  state.stats.whiffVfxCount++;
  pushEvent(state, { kind: 'projectile_fire', audio: true, type: projType, telegraphType: resolvedTelegraph, pos: [...enemy.pos], ownerId: enemy.id });
}

function maybeTriggerAugmentDraft(state, player) {
  if (!player || !player.alive || player.pendingAugmentDraft) return;
  const idx = player.augmentDraftCount || 0;
  if (idx >= AUGMENT_DRAFT_THRESHOLDS.length) return;
  const teamVal = (state.teamScores[player.team] || 0) + (player.carriedSalvage || 0);
  if (teamVal >= AUGMENT_DRAFT_THRESHOLDS[idx]) {
    const options = rollFieldAugmentDraft(state._rng, player, { depthM: player.depthM || 0, count: 3 });
    if (options.length > 0) {
      player.pendingAugmentDraft = options;
      player.augmentDraftCount = idx + 1;
      pushEvent(state, {
        kind: 'augment_draft_ready',
        type: 'augment_draft_ready',
        audio: true,
        playerId: player.id,
        options,
        draftNumber: player.augmentDraftCount,
      });
    }
  }
}

function applyParrySuccessRewards(state, defender, attacker, parryRes, augMods, { instantReflect = false } = {}) {
  const spec = MECH_FRAMES[defender.frameId] || MECH_FRAMES.breaker;
  const maxCap = spec.maxCapacitor + (augMods?.maxCapBonus || 0);
  defender.capacitor = clamp(defender.capacitor + parryRes.capacitorRefund, 0, maxCap);
  addOverdriveCharge(defender, parryRes.overdriveGain, augMods);
  const curseSyn = applyCursedRelicSynergy(defender, 'parry', {
    target: attacker,
    parryResult: parryRes,
    applyToTarget: !instantReflect,
  });
  state.stats.parriesCount = (state.stats.parriesCount || 0) + 1;
  if (parryRes.hitStopMs > 0 && defender.isHuman) {
    state.hitStopTimer = Math.max(state.hitStopTimer, parryRes.hitStopMs / 1000);
  }

  if (instantReflect && attacker && attacker.alive) {
    const rRes = applyCombatHit(attacker, {
      rawDamage: parryRes.reflectedDamage,
      resonanceImpact: parryRes.resonanceBurst,
      attackerTeam: defender.team,
      attackerId: defender.id,
      hitDir: [0, 0, -1],
      pierceShieldFactor: 1.0,
      directCoreBonus: augMods?.directCoreBonus || 0,
    });
    if (rRes.applied) {
      state.stats.hitImpactCount++;
      if (rRes.staggeredNow) state.stats.staggerBreaksCount++;
      if (rRes.killed && attacker.kind === 'enemy') {
        handleEnemyKilled(state, attacker, defender.id, defender.team);
      }
    }
  }

  // Keystone Mechanic: AEGIS PARRY NOVA (Bastion) — blasts 16m shockwave staggering nearby foes + heals hull!
  const pBon = defender._v13Bonuses;
  if (pBon?.parryHealBonus > 0) defender.hp = Math.min(defender.maxHp, (defender.hp || 0) + pBon.parryHealBonus);
  if (pBon?.parryNovaRadius > 0 && Array.isArray(state.enemies)) {
    const rad = pBon.parryNovaRadius;
    pushEvent(state, { kind: 'v13_parry_nova', playerId: defender.id, pos: [...defender.pos], radius: rad });
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (!en?.alive || en === attacker) continue;
      if (Math.hypot(en.pos[0] - defender.pos[0], en.pos[1] - defender.pos[1], en.pos[2] - defender.pos[2]) <= rad) {
        const nRes = applyCombatHit(en, { rawDamage: 85, resonanceImpact: 65, attackerTeam: defender.team, attackerId: defender.id, hitDir: [0, 0, -1], pierceShieldFactor: 0.8 });
        if (nRes.applied && nRes.killed) handleEnemyKilled(state, en, defender.id, defender.team);
      }
    }
  }
  pushEvent(state, {
    kind: 'parry_success',
    type: 'parry_success',
    audio: true,
    playerId: defender.id,
    attackerId: attacker?.id || null,
    grade: parryRes.grade || 'perfect',
    reflectedDamage: parryRes.reflectedDamage,
    resonanceBurst: parryRes.resonanceBurst,
    curseResonanceBonus: curseSyn.bonusResonance || 0,
    capacitorRefund: parryRes.capacitorRefund,
    hitStopMs: parryRes.hitStopMs,
    pos: [...defender.pos],
  });
}

function getHostileTargetsFor(state, mech) {
  const list = [];
  for (let i = 0; i < state.enemies.length; i++) {
    if (state.enemies[i].alive) list.push(state.enemies[i]);
  }
  if (state.mode === 'pvpve_2v2') {
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.alive && p.team !== mech.team && p.id !== mech.id) list.push(p);
    }
  }
  return list;
}

function handlePlayerDowned(state, player, attackerId, attackerTeam) {
  player.alive = false;
  player.hp = 0;
  player.tether = null;
  player.rebootProgress = 0;
  player.rebootingById = null;
  player.respawnTimer = BLEEDOUT_RESPAWN_SEC;
  clearPlayerCursedRelics(player);

  let dropRatio = 0.5;
  if (player.id === state.localPlayerId && (state.sinkInventory?.relicInsurance || 0) > 0) {
    state.sinkInventory.relicInsurance = Math.max(0, state.sinkInventory.relicInsurance - 1);
    player.relicInsurance = state.sinkInventory.relicInsurance;
    dropRatio = 0.4;
    pushEvent(state, { kind: 'sink_inventory_sync', sinkInventory: { ...state.sinkInventory } });
  } else if (player.id === state.localPlayerId && (player.relicInsurance || 0) > 0) {
    player.relicInsurance = Math.max(0, player.relicInsurance - 1);
    dropRatio = 0.4;
    if (state.sinkInventory) {
      state.sinkInventory.relicInsurance = player.relicInsurance;
      pushEvent(state, { kind: 'sink_inventory_sync', sinkInventory: { ...state.sinkInventory } });
    }
  }
  const dropVal = Math.round((player.carriedSalvage || 0) * dropRatio);
  player.carriedSalvage = Math.max(0, (player.carriedSalvage || 0) - dropVal);
  if (dropVal > 0) {
    const drop = {
      id: `drop_${state.nextEntityId++}`,
      pos: [player.pos[0], player.pos[1], player.pos[2]],
      value: dropVal,
      ownerId: player.id,
      team: player.team,
      age: 0,
      maxAge: 90,
      alive: true,
    };
    state.salvageDrops.push(drop);
    pushEvent(state, { kind: 'salvage_drop', audio: true, dropId: drop.id, pos: [...drop.pos], value: dropVal, ownerId: player.id });
  }

  if (attackerTeam === 'alpha' || attackerTeam === 'bravo') {
    if (attackerTeam !== player.team) {
      state.teamScores[attackerTeam] = (state.teamScores[attackerTeam] || 0) + 180;
    }
  }
}

function handleEnemyKilled(state, enemy, killerId, killerTeam) {
  if (state.tokenPool && enemy?.id) releaseAttackToken(state.tokenPool, enemy.id);
  pushEvent(state, {
    kind: 'enemy_killed', audio: false, enemyId: enemy.id,
    archetype: enemy.archetype, isElite: Boolean(enemy.isElite),
    killerId, killerTeam, pos: [...enemy.pos],
  });
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  const baseReward = spec?.salvageReward || 150;
  const killerRef = (killerTeam === 'alpha' || killerTeam === 'bravo') ? state.players.find((pl) => pl.id === killerId) : null;
  const prestigeMult = 1.0 + (killerRef?.prestigeRank || state.sinkInventory?.prestigeRank || 0) * 0.10;
  const totalReward = Math.round(baseReward * (enemy.salvageMult || 1.0) * prestigeMult);

  if (killerTeam === 'alpha' || killerTeam === 'bravo') {
    const killer = killerRef;
    if (killer) killer.kills++;

    if (enemy.archetype === 'charybdis_leviathan') {
      // Automatic core bounty extraction on Leviathan kill!
      state.teamScores[killerTeam] = (state.teamScores[killerTeam] || 0) + totalReward;
      state.stats.extractionsCount++;
      state.stats.leviathanSlain = true;
      pushEvent(state, {
        kind: 'extraction_complete',
        audio: true,
        zoneId: 'leviathan_core_bounty',
        pos: [...enemy.pos],
        team: killerTeam,
        bankedSalvage: totalReward,
        playerId: killerId,
      });
      advanceContract(state, 'leviathan_bounty', 1, killerTeam);
      advanceContract(state, 'apex_raid_bounty', 1, killerTeam);
      unlockCodexEntry(state, 'log_charybdis');
    } else if (enemy.archetype === 'kraken_core') {
      state.teamScores[killerTeam] = (state.teamScores[killerTeam] || 0) + totalReward;
      state.stats.extractionsCount++;
      state.stats.krakenSlain = true;
      pushEvent(state, {
        kind: 'extraction_complete',
        audio: true,
        zoneId: 'kraken_core_bounty',
        pos: [...enemy.pos],
        team: killerTeam,
        bankedSalvage: totalReward,
        playerId: killerId,
      });
      advanceContract(state, 'apex_raid_bounty', 1, killerTeam);
      unlockCodexEntry(state, 'log_sos_kraken_ai');
    } else {
      const instantShare = Math.round(totalReward * 0.35);
      const cargoShare = totalReward - instantShare;
      state.teamScores[killerTeam] = (state.teamScores[killerTeam] || 0) + instantShare;
      if (killer) {
        killer.carriedSalvage += cargoShare;
      } else {
        state.teamScores[killerTeam] += cargoShare;
      }
      if (enemy.isElite) {
        state.stats.elitesSlainCount = (state.stats.elitesSlainCount || 0) + 1;
        advanceContract(state, 'graveyard_clear', 1, killerTeam);
      }
      state.stats.enemiesSlainCount = (state.stats.enemiesSlainCount || 0) + 1;
    }
  }
}

function applyPostHitEffects(state, target, pr, res) {
  if (!res.applied) return;
  state.stats.hitImpactCount++;
  if (target.kind === 'enemy') {
    state.stats.damageDealt = (state.stats.damageDealt || 0) + (res.damage || 0);
  } else if (target.kind === 'player' && target.slotIndex === 0) {
    state.stats.damageTaken = (state.stats.damageTaken || 0) + (res.damage || 0);
  }
  if (target.kind === 'player' && res.damage > 0) {
    pushEvent(state, {
      kind: 'player_damaged', audio: false, playerId: target.id,
      damage: res.damage, attackerId: pr?.ownerId || null, pos: [...target.pos],
    });
  }
  if (res.staggeredNow && target.kind === 'enemy') {
    state.stats.staggerBreaksCount++;
    escalateEntityPoise(target);
  }
  const attacker = pr?.ownerId ? state.players.find((pl) => pl.id === pr.ownerId) : null;
  if (attacker) {
    const aSpec = MECH_FRAMES[attacker.frameId] || MECH_FRAMES.breaker;
    const aMods = computePlayerAugmentModifiers(attacker);
    applySynergyPostHitEffects({ attacker, target, res, augMods: aMods, maxCap: aSpec.maxCapacitor + aMods.maxCapBonus });
    if (target.kind === 'enemy' && res.damage > 0 && attacker.isHuman) {
      pushEvent(state, {
        kind: 'v14_dmg_number',
        pos: [...target.pos],
        damage: Math.round(res.damage),
        isCrit: Boolean(res.isWeakPoint || res.flankCrit || res.directCore),
        staggeredNow: Boolean(res.staggeredNow),
      });
      // Keystone Mechanic: ARC CHAIN HARPOON (Vanguard) — crits arc resonance lightning to nearby foes!
      const arcHits = Math.floor(attacker._v13Bonuses?.arcChainHits || 0);
      if (arcHits > 0 && (res.isWeakPoint || res.flankCrit || res.directCore) && Array.isArray(state.enemies)) {
        let chained = 0;
        for (let i = 0; i < state.enemies.length && chained < arcHits; i++) {
          const other = state.enemies[i];
          if (!other?.alive || other === target) continue;
          if (Math.hypot(other.pos[0] - target.pos[0], other.pos[1] - target.pos[1], other.pos[2] - target.pos[2]) <= 18) {
            chained++;
            const aRes = applyCombatHit(other, { rawDamage: Math.round(res.damage * 0.45), resonanceImpact: 24, attackerTeam: attacker.team, attackerId: attacker.id, hitDir: [0, 0, -1], pierceShieldFactor: 0.6 });
            if (aRes.applied) {
              pushEvent(state, { kind: 'v13_arc_chain', attackerId: attacker.id, from: [...target.pos], to: [...other.pos] });
              pushEvent(state, { kind: 'v14_dmg_number', pos: [...other.pos], damage: Math.round(aRes.damage), isCrit: true, staggeredNow: Boolean(aRes.staggeredNow) });
              if (aRes.killed) handleEnemyKilled(state, other, attacker.id, attacker.team);
            }
          }
        }
      }
    }
  }
  if (res.staggeredNow && target.kind !== 'enemy') state.stats.staggerBreaksCount++;
  if (res.hitStopMs > 0 && target.kind === 'enemy') {
    target.hitStopTimer = Math.max(target.hitStopTimer || 0, Math.min(0.085, res.hitStopMs / 1000));
  }

  // Burn DoT from Goliath plasma_lance / Thermal Slag Cores
  if (pr.burnDuration > 0 && target.alive) {
    target.burnTimer = Math.max(target.burnTimer || 0, pr.burnDuration);
    target.burnDps = Math.max(target.burnDps || 0, pr.burnDps || 22);
    target.burnAttackerId = pr.ownerId;
    target.burnAttackerTeam = pr.team;
  }

  // EMP jam + shield break from Specter emp_torpedo
  if (pr.empJamSec > 0 && target.alive) {
    target.jammedTimer = Math.max(target.jammedTimer || 0, pr.empJamSec);
    target.shieldBrokenTimer = Math.max(target.shieldBrokenTimer || 0, pr.empJamSec + 0.5);
  }

  if (res.killed) {
    if (target.kind === 'enemy') {
      handleEnemyKilled(state, target, pr.ownerId, pr.team);
    } else if (target.kind === 'player') {
      handlePlayerDowned(state, target, pr.ownerId, pr.team);
    }
  }
}

function detonateSeaMine(state, mine, triggeredBy = 'proximity', attackerTeam = null) {
  if (!mine || !mine.alive) return;
  mine.alive = false;
  mine.triggered = true;
  state.stats.minesDetonatedCount++;

  // Release any player tethered to this mine
  for (let i = 0; i < state.players.length; i++) {
    const pl = state.players[i];
    if (pl.tether && pl.tether.targetType === 'mine' && pl.tether.targetId === mine.id) {
      pl.tether = null;
    }
  }

  const blastCandidates = [...state.enemies, ...state.players];
  const hits = applySplashDamage(mine.pos, mine.blastRadiusM, blastCandidates, {
    rawDamage: mine.damage,
    resonanceImpact: mine.resonance,
    attackerTeam: attackerTeam || 'wild',
    attackerId: triggeredBy,
    hitFriendly: true,
    isTorpedo: true,
    getFrontShield: (t) => (t.archetype === 'dredge_walker' ? ENEMY_ARCHETYPES.dredge_walker.frontShieldReduction : 0),
  });

  for (let i = 0; i < hits.length; i++) {
    const { target, result } = hits[i];
    state.stats.hitImpactCount++;
    if (result.staggeredNow) state.stats.staggerBreaksCount++;
    if (result.hitStopMs > 0) state.hitStopTimer = Math.max(state.hitStopTimer, result.hitStopMs / 1000);
    if (result.killed) {
      if (target.kind === 'enemy') {
        handleEnemyKilled(state, target, triggeredBy, attackerTeam || 'alpha');
      } else if (target.kind === 'player') {
        handlePlayerDowned(state, target, triggeredBy, attackerTeam || 'wild');
      }
    }
  }

  // Chain-reaction arming for nearby sea mines within blastRadius * 1.15
  const chainR = mine.blastRadiusM * 1.15;
  for (let i = 0; i < state.seaMines.length; i++) {
    const other = state.seaMines[i];
    if (!other.alive || other.id === mine.id) continue;
    const d = Math.hypot(other.pos[0] - mine.pos[0], other.pos[1] - mine.pos[1], other.pos[2] - mine.pos[2]);
    if (d <= chainR) {
      other.triggered = true;
      other.armedTimer = Math.max(other.armedTimer || 0, 0.72);
    }
  }

  if (attackerTeam === 'alpha' || attackerTeam === 'bravo') {
    advanceContract(state, 'graveyard_clear', 1, attackerTeam);
  }

  emitAcoustic(state, {
    type: 'torpedo_blast',
    origin: mine.pos,
    radiusM: 540,
    sourceTeam: attackerTeam || 'wild',
    sourceId: mine.id,
    strength: 1.7,
  });
  pushEvent(state, {
    kind: 'mine_detonate',
    audio: true,
    mineId: mine.id,
    pos: [...mine.pos],
    radiusM: mine.blastRadiusM,
    triggeredBy,
  });
  pushEvent(state, {
    kind: 'mine_detonated',
    audio: false,
    mineId: mine.id,
    pos: [...mine.pos],
    radiusM: mine.blastRadiusM,
    triggeredBy,
  });
}

function fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult, control = null, customCfg = null) {
  const spd = customCfg ? customCfg.speedMps : spec.primary.speedMps;
  const dmg = customCfg ? customCfg.damage : spec.primary.damage;
  const res = customCfg ? customCfg.resonance : spec.primary.resonance;
  const rngM = customCfg ? customCfg.rangeM : spec.primary.rangeM;
  const pierce = customCfg ? (customCfg.pierceShieldFactor || 0.25) : 0;
  const muzzlePos = resolveMuzzleWorldPos(p, basis, 'primary', control?.muzzleWorldHint);
  const aimDir = resolveMuzzleAimDir(muzzlePos, p, basis, spd, lockTarget, control?.aimWorldPoint);
  p.primaryFireAnimTimer = 0.42;
  p.animState = 'attack_primary';
  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    type: 'rail_flechette',
    ownerId: p.id,
    team: p.team,
    pos: [...muzzlePos],
    prevPos: [...muzzlePos],
    vel: [aimDir[0] * spd, aimDir[1] * spd, aimDir[2] * spd],
    dragK: customCfg ? customCfg.dragK : 0.0022,
    minSpeedMps: customCfg ? customCfg.minSpeedMps : 68,
    damage: dmg * dmgMult,
    resonance: res * resMult,
    flankCritMult: hasMod(p, 'specter_hunter_rail') ? 1.65 : (customCfg ? customCfg.flankCritMult : 1.35),
    weakPointMult: p._v12Mods?.weakPointMult || 1.0,
    pierceShieldFactor: pierce,
    age: 0,
    maxAge: rngM / spd,
    radius: 0.75,
    targetId: null,
    _grazedBy: null,
  });
  state.stats.whiffVfxCount++;
  pushEvent(state, {
    kind: 'projectile_fire',
    audio: true,
    type: 'rail_flechette',
    pos: [...muzzlePos],
    muzzlePos: [...muzzlePos],
    aimDir: [...aimDir],
    ownerId: p.id,
  });
}

function buildActiveCollidersForMech(state, p) {
  const cols = [];
  for (let i = 0; i < state.landmarkColliders.length; i++) {
    const c = state.landmarkColliders[i];
    const dx = c.pos[0] - p.pos[0];
    const dz = c.pos[2] - p.pos[2];
    if (dx * dx + dz * dz < 65 * 65) cols.push(c);
  }
  if (Array.isArray(state.v16Colliders)) {
    for (let i = 0; i < state.v16Colliders.length; i++) {
      const c = state.v16Colliders[i];
      const maxSpan = (c.lengthM ? c.lengthM * 0.5 : 0) + (c.hz || c.outerHalfW || c.r || 12) + 65;
      const dx = c.x - p.pos[0];
      const dz = c.z - p.pos[2];
      if (dx * dx + dz * dz < maxSpan * maxSpan) cols.push(c);
    }
  }
  // Include Charybdis Leviathan & Kraken-Core as smooth sliding colliders
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive || (e.archetype !== 'charybdis_leviathan' && e.archetype !== 'kraken_core')) continue;
    const dx = e.pos[0] - p.pos[0];
    const dz = e.pos[2] - p.pos[2];
    if (dx * dx + dz * dz < 85 * 85) {
      cols.push({ id: e.id, type: 'boss', pos: e.pos, radiusM: e.radiusM * 0.8 });
    }
  }
  return cols;
}

function detonateCanister(state, can, triggeredBy = 'canister', attackerTeam = 'alpha') {
  if (!can || !can.alive) return;
  can.alive = false;
  can.thrown = false;
  can.towedById = null;
  for (let i = 0; i < state.players.length; i++) {
    const pl = state.players[i];
    if (pl.tether && pl.tether.targetType === 'canister' && pl.tether.targetId === can.id) {
      pl.tether = null;
    }
  }
  const hits = applySplashDamage(can.pos, can.blastRadiusM || 20, state.enemies, {
    rawDamage: can.damage || 240,
    resonanceImpact: can.resonance || 85,
    attackerTeam,
    attackerId: triggeredBy,
    isTorpedo: true,
    pierceShieldFactor: 0.75,
  });
  for (let i = 0; i < hits.length; i++) {
    const { target, result } = hits[i];
    state.stats.hitImpactCount++;
    if (result.staggeredNow) state.stats.staggerBreaksCount++;
    if (result.hitStopMs > 0) state.hitStopTimer = Math.max(state.hitStopTimer, result.hitStopMs / 1000);
    if (result.killed && target.kind === 'enemy') {
      handleEnemyKilled(state, target, triggeredBy, attackerTeam);
    }
  }
  pushEvent(state, {
    kind: 'harpoon_slam',
    type: 'harpoon_slam',
    audio: true,
    attackerId: triggeredBy,
    targetId: hits[0]?.target?.id || null,
    surfaceType: 'reactor_canister',
    surfaceId: can.id,
    damage: can.damage || 240,
    resonance: can.resonance || 85,
    pos: [...can.pos],
  });
}

/**
 * Advance the entire deterministic Ironreef simulation by one fixed step (dt = 1/60).
 * inputMap: { [playerId]: controlObject }
 */
export function stepMatchSimulation(state, inputMap = {}, dt = FIXED_DT) {
  state.recentEvents.length = 0;
  state.tick++;
  state.timeSec += dt;

  // Buffer inputs even during hit-stop micro-freeze so Parry/Boost/Harpoon never feel dropped
  for (let i = 0; i < state.players.length; i++) {
    const bp = state.players[i];
    if (!bp.alive) continue;
    if (!bp.inputBuffer) bp.inputBuffer = createActionInputBuffer();
    const rawCtrl = inputMap[bp.id];
    if (rawCtrl) bufferPlayerControls(bp.inputBuffer, rawCtrl, dt);
    else bufferPlayerControls(bp.inputBuffer, null, dt);
  }

  // Hit-stop micro-freeze preserves visceral impact weight while keeping timers safe (sync prevPos to avoid visual jitter)
  if (state.hitStopTimer > 0) {
    for (let i = 0; i < state.players.length; i++) {
      const pl = state.players[i];
      if (pl?.prevPos) { pl.prevPos[0] = pl.pos[0]; pl.prevPos[1] = pl.pos[1]; pl.prevPos[2] = pl.pos[2]; }
    }
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      if (en?.prevPos) { en.prevPos[0] = en.pos[0]; en.prevPos[1] = en.pos[1]; en.prevPos[2] = en.pos[2]; }
    }
    state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
    return state;
  }

  // Periodically sync streamed sectors around moving players (every 15 ticks or first tick)
  if (state.tick === 1 || state.tick % 15 === 0) {
    syncStreamedSectors(state);
  }

  // Lazy init v10 AI Token Pool & Encounter Director (zero breaking schema impact)
  if (!state.tokenPool) state.tokenPool = createAttackTokenPool();
  if (!state.encounterDirector) state.encounterDirector = createEncounterDirectorState();
  stepAttackTokenPool(state.tokenPool, dt);
  stepEncounterDirector(state.encounterDirector, state.escalation, Math.min(1, state.projectiles.length * 0.08), dt);

  // Zero-GC persistent resolvedControls Map + save prevPos/prevAngles for smooth render interpolation
  if (!state._resolvedControls) state._resolvedControls = new Map();
  const resolvedControls = state._resolvedControls;
  resolvedControls.clear();
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.prevPos) { p.prevPos[0] = p.pos[0]; p.prevPos[1] = p.pos[1]; p.prevPos[2] = p.pos[2]; }
    else p.prevPos = [p.pos[0], p.pos[1], p.pos[2]];
    p.prevYaw = p.yaw; p.prevPitch = p.pitch; p.prevRoll = p.roll;
    const raw = p.alive
      ? inputMap[p.id] || (!p.isHuman ? computeAIMechControl(p, state, dt) : {})
      : {};
    // Ensure ALL 8 buffered actions can execute when ready (never silently dropped)
    const buf = p.inputBuffer;
    const ctrl = (p.alive && buf && buf.timers)
      ? {
          ...raw,
          boost: Boolean(raw.boost || buf.timers.boost > 0),
          parry: Boolean(raw.parry || buf.timers.parry > 0),
          fireHarpoon: Boolean(raw.fireHarpoon || (buf.timers.fireHarpoon > 0 && p.harpoonCooldown <= 0)),
          fireTorpedo: Boolean(raw.fireTorpedo || (buf.timers.fireTorpedo > 0 && p.torpedoCooldown <= 0)),
          fireSonar: Boolean(raw.fireSonar || (buf.timers.fireSonar > 0 && p.sonarCooldown <= 0)),
          overdrive: Boolean(raw.overdrive || (buf.timers.overdrive > 0 && (p.overdriveCharge || 0) >= 100)),
          steamVent: Boolean(raw.steamVent || buf.timers.steamVent > 0),
          hydroLaunch: Boolean(raw.hydroLaunch || buf.timers.hydroLaunch > 0),
        }
      : raw;
    resolvedControls.set(p.id, ctrl);
  }
  for (let i = 0; i < state.enemies.length; i++) {
    const en = state.enemies[i];
    if (!en) continue;
    if (en.prevPos) { en.prevPos[0] = en.pos[0]; en.prevPos[1] = en.pos[1]; en.prevPos[2] = en.pos[2]; }
    else en.prevPos = [en.pos[0], en.pos[1], en.pos[2]];
    en.prevYaw = en.yaw || 0;
  }

  // 1. Step all Diver-Mechs (human inputs or deterministic AI pilots)
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    stepStaggerTimers(p, dt);

    // Burn DoT on players (e.g. 2v2 Goliath plasma cutter)
    if (p.alive && p.burnTimer > 0) {
      p.hp -= (p.burnDps || 18) * dt;
      if (p.hp <= 0) {
        handlePlayerDowned(state, p, p.burnAttackerId, p.burnAttackerTeam || 'wild');
      }
    }

    if (!p.alive) {
      const world = sampleOceanWorld(p.pos[0], p.pos[2], state.seed);
      stepUnderwaterBody(p, {}, world, dt, { alive: false });

      // Check if an alive teammate is holding [F] (interactBeacon) within 18m to Tether Reboot (0 tickets!)
      let activeRescuer = null;
      for (let j = 0; j < state.players.length; j++) {
        const ally = state.players[j];
        if (!ally.alive || ally.id === p.id || ally.team !== p.team) continue;
        const allyCtrl = resolvedControls.get(ally.id);
        if (!allyCtrl?.interactBeacon) continue;
        const d = Math.hypot(ally.pos[0] - p.pos[0], ally.pos[1] - p.pos[1], ally.pos[2] - p.pos[2]);
        if (d <= ALLY_REBOOT_RADIUS_M) {
          activeRescuer = ally;
          break;
        }
      }

      if (activeRescuer) {
        p.rebootingById = activeRescuer.id;
        p.rebootProgress = clamp((p.rebootProgress || 0) + dt / ALLY_REBOOT_HOLD_SEC, 0, 1);
        if (p.rebootProgress >= 1.0) {
          const spec = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
          p.alive = true;
          p.hp = Math.round(p.maxHp * 0.65);
          p.resonance = 0;
          p.staggerTimer = 0;
          p.capacitor = spec.maxCapacitor * 0.6;
          p.rebootProgress = 0;
          p.rebootingById = null;
          p.respawnTimer = 0;
          state.stats.alliesRebootedCount++;
          pushEvent(state, {
            kind: 'ally_rebooted',
            audio: true,
            rescuerId: activeRescuer.id,
            targetId: p.id,
            pos: [...p.pos],
          });
        }
      } else {
        p.rebootingById = null;
        p.rebootProgress = Math.max(0, (p.rebootProgress || 0) - dt * 0.25);
        p.respawnTimer = Math.max(0, p.respawnTimer - dt);
        if (p.respawnTimer <= 0 && (state.reinforcements[p.team] || 0) > 0) {
          state.reinforcements[p.team]--;
          p.alive = true;
          p.hp = p.maxHp;
          p.resonance = 0;
          p.staggerTimer = 0;
          p.capacitor = (MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker).maxCapacitor;
          p.tether = null;
          p.weaponHeat = 0;
          p.overheatedTimer = 0;
          p.burnTimer = 0;
          p.jammedTimer = 0;
          p.sonarTaggedTimer = 0;
          p.shieldBrokenTimer = 0;
          p.burstQueue = 0;
          p.steamVentTimer = 0;
          const rx = p.team === 'bravo' ? -140 : 0;
          const rz = p.team === 'bravo' ? -150 : 0;
          const ry = Math.min(-14, sampleSeabedHeight(rx, rz, state.seed) + 14);
          p.pos = [rx, ry, rz];
          p.prevPos = [rx, ry, rz];
          p.vel = [0, 0, 0];
        }
      }
      continue;
    }

    const control = resolvedControls.get(p.id) || {};
    if (control.toggleFloodlight) p.floodlightOn = !p.floodlightOn;
    if (p.hitStopTimer > 0) {
      if (p.prevPos) { p.prevPos[0] = p.pos[0]; p.prevPos[1] = p.pos[1]; p.prevPos[2] = p.pos[2]; }
      p.hitStopTimer = Math.max(0, p.hitStopTimer - dt);
      continue;
    }

    // v2.0 Step Parry Buffer, Overdrive Surge timer, Augment selection & v3.0 Cursed Relic state
    const augMods = computePlayerAugmentModifiers(p);
    const curseMods = computePlayerCurseModifiers(p);
    p.curseStacks = curseMods.curseStacks;
    p.curseHeatMult = curseMods.acousticHeatMult;
    p.acousticHeatMult = curseMods.acousticHeatMult;
    p.cursedRelicMultiplier = curseMods.highestMultiplier;
    p.curseAggroMult = curseMods.eliteAggroMult;
    p.sonarJammedTimer = Math.max(0, (p.sonarJammedTimer || 0) - dt);
    if (!p.parryBuffer) p.parryBuffer = new DefensiveParryBuffer();
    p.parryBuffer.step(dt);
    p.brineEmitCooldown = Math.max(0, (p.brineEmitCooldown || 0) - dt);
    p.quickPingCooldown = Math.max(0, (p.quickPingCooldown || 0) - dt);

    // Emergency or manual [4] Hard-Sink Repair Kit (+40% max HP)
    const manualHeal = Boolean(control.useRepairKit && p.alive && p.hp > 0 && p.hp < p.maxHp * 0.90 && (p.repairKits || 0) > 0);
    if ((p.alive && p.hp > 0 && p.hp <= p.maxHp * 0.28 && (p.repairKits || 0) > 0) || manualHeal) {
      p.repairKits = Math.max(0, (p.repairKits || 0) - 1);
      p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.40));
      if (state.sinkInventory && p.id === state.localPlayerId) {
        state.sinkInventory.repairKits = p.repairKits;
        pushEvent(state, { kind: 'sink_inventory_sync', sinkInventory: { ...state.sinkInventory } });
      }
      pushEvent(state, { kind: 'repair_kit_used', audio: true, playerId: p.id, pos: [...p.pos], remaining: p.repairKits });
    }
    if (state.sinkInventory && p.id === state.localPlayerId && Number.isFinite(p.rerollTokens) && p.rerollTokens < (state.sinkInventory.rerollTokens || 0)) {
      state.sinkInventory.rerollTokens = Math.max(0, p.rerollTokens);
      pushEvent(state, { kind: 'sink_inventory_sync', sinkInventory: { ...state.sinkInventory } });
    }

    if (p.overdriveTimer > 0) {
      p.overdriveTimer = Math.max(0, p.overdriveTimer - dt);
      if (p.overdriveTimer <= 0) {
        p.overdriveId = null;
        p.overdriveShieldHp = 0;
      }
    }

    // Handle Field Augment 3-card draft pick (chooseAugment: 0|1|2 or augment ID)
    if (control.chooseAugment !== undefined && control.chooseAugment !== null && Array.isArray(p.pendingAugmentDraft) && p.pendingAugmentDraft.length > 0) {
      let chosen = null;
      if (typeof control.chooseAugment === 'number') {
        chosen = p.pendingAugmentDraft[control.chooseAugment] || null;
      } else if (typeof control.chooseAugment === 'string') {
        chosen = p.pendingAugmentDraft.find((a) => a.id === control.chooseAugment) || null;
      }
      if (chosen) {
        if (!Array.isArray(p.augments)) p.augments = [];
        p.augments.push(chosen.id);
        p.pendingAugmentDraft = null;
        state.stats.augmentsPickedCount = (state.stats.augmentsPickedCount || 0) + 1;
        const prevSyn = new Set(Array.isArray(p.activeSynergies) ? p.activeSynergies : []);
        const nextSyns = computeActiveSynergies(p.augments);
        p.activeSynergies = nextSyns.map((s) => s.id);
        pushEvent(state, {
          kind: 'augment_picked',
          type: 'augment_picked',
          audio: true,
          playerId: p.id,
          augmentId: chosen.id,
          name: chosen.name,
          rarity: chosen.rarity,
        });
        for (let sIdx = 0; sIdx < nextSyns.length; sIdx++) {
          const syn = nextSyns[sIdx];
          if (prevSyn.has(syn.id)) continue;
          state.stats.synergiesActivated = (state.stats.synergiesActivated || 0) + 1;
          pushEvent(state, {
            kind: 'synergy_activated',
            type: 'synergy_activated',
            audio: true,
            playerId: p.id,
            synergyId: syn.id,
            label: syn.label,
            rarity: syn.rarity,
            rarityColorHex: syn.colorHex,
            summary: syn.summary,
          });
        }
      }
    }

    // Track active Parry-to-DirectCore synergy window & Mag-Lock regen synergy
    p.parryDirectCoreTimer = Math.max(0, (p.parryDirectCoreTimer || 0) - dt);
    if (p.magLocked && augMods.magLockRegenHpPerSec > 0 && p.hp < p.maxHp) {
      p.hp = clamp(p.hp + augMods.magLockRegenHpPerSec * dt, 1, p.maxHp);
    }

    // v5.0 120ms Input Buffer & Parry/Boost primary-fire recovery cancel
    const wantsParry = Boolean(control.parry || hasBufferedAction(p.inputBuffer, 'parry'));
    const wantsBoost = Boolean(control.boost || hasBufferedAction(p.inputBuffer, 'boost'));
    if (wantsBoost && p.staggerTimer <= 0 && !p.boostExhaustedLock && p.capacitor > 0) {
      const isFreshBoost = !p.isBoosting;
      applyRecoveryCancel(p, p.inputBuffer, 'boost');
      control.boost = true;
      consumeBufferedAction(p.inputBuffer, 'boost');
      if (isFreshBoost) {
        // Slot-C Module: breaker_sonic_ram damages nearby foes when launching a quick-boost
        const ramMod = applySlotCModuleEffectsOnAction(p, 'boost');
        if (ramMod) {
          for (let ei = 0; ei < state.enemies.length; ei++) {
            const en = state.enemies[ei];
            if (!en || !en.alive) continue;
            const d = Math.hypot(en.pos[0] - p.pos[0], en.pos[1] - p.pos[1], en.pos[2] - p.pos[2]);
            if (d <= ramMod.radiusM + (en.radiusM || 2.0)) {
              applyCombatHit(en, { rawDamage: ramMod.damage, resonanceImpact: ramMod.resonance, attackerTeam: p.team, attackerId: p.id, isTorpedo: false });
            }
          }
        }
      }
    }

    // Counter-Pulse Hydro-Parry activation (cancels primary recovery & shatters latched Leech-Swarmers!)
    if (wantsParry && p.staggerTimer <= 0 && p.parryBuffer.tryActivate()) {
      applyRecoveryCancel(p, p.inputBuffer, 'parry');
      consumeBufferedAction(p.inputBuffer, 'parry');
      if (augMods.parryDirectCoreWindowSec > 0) {
        p.parryDirectCoreTimer = augMods.parryDirectCoreWindowSec;
      }
      p.animState = 'parry';
      pushEvent(state, {
        kind: 'parry_activate',
        type: 'parry_activate',
        audio: true,
        playerId: p.id,
        pos: [...p.pos],
      });
      for (let eIdx = 0; eIdx < state.enemies.length; eIdx++) {
        const leech = state.enemies[eIdx];
        if (leech.alive && leech.archetype === 'leech_swarmer' && leech.latchedTargetId === p.id) {
          const pRes = p.parryBuffer.evaluateIncoming({ telegraphType: 'parryable', damage: 40, isDrain: true, augMods });
          leech.hp = 0;
          leech.alive = false;
          leech.latchedTargetId = null;
          handleEnemyKilled(state, leech, p.id, p.team);
          if (pRes.parried) {
            applyParrySuccessRewards(state, p, leech, pRes, augMods, { instantReflect: false });
          }
        }
      }
    }

    // Frame-unique Overdrive Surge activation (at 100% Overdrive charge)
    if (control.overdrive && p.staggerTimer <= 0) {
      const odStart = tryActivateOverdrive(p, augMods, p._v12Mods);
      if (odStart) {
        state.stats.overdrivesCount = (state.stats.overdrivesCount || 0) + 1;
        pushEvent(state, {
          kind: 'overdrive_start',
          type: 'overdrive_start',
          audio: true,
          playerId: p.id,
          frameId: p.frameId,
          overdriveId: odStart.id,
          name: odStart.name,
          durationSec: odStart.durationSec,
          pos: [...p.pos],
        });
      }
    }

    const odEffects = getOverdriveEffects(p);
    if (odEffects.permanentGraze) {
      p.grazeWindowTimer = Math.max(p.grazeWindowTimer || 0, 0.12);
    }

    const env = sampleTacticalEnvironment(p.pos[0], p.pos[1], p.pos[2], state.seed, state.activeVents, {
      thermoclines: state.thermoclines,
      brinePools: state.brinePools,
      heroLandmarks: state.heroLandmarks,
    });
    const world = env.world;
    const ventHeated = env.ventHeated;

    // Cavitation hydro-thrusters cut through opposing Basalt Canyon slipstream shear when actively surging
    // upstream so players never freeze at 0 m/s, while riding WITH or drifting in a slipstream gets full jet push.
    let effSlipstreamVec = env.inSlipstream ? env.slipstreamVec : null;
    if (effSlipstreamVec) {
      const inBossVortex = state.enemies.some(
        (e) =>
          e.alive &&
          e.archetype === 'charybdis_leviathan' &&
          e.vortexTimer > 0 &&
          Math.hypot(e.pos[0] - p.pos[0], e.pos[1] - p.pos[1], e.pos[2] - p.pos[2]) <= 120.0
      );
      const winchingStation =
        Boolean(control.interactBeacon) &&
        (state.salvageVaults.some(
          (v) => !v.claimed && Math.hypot(v.pos[0] - p.pos[0], v.pos[1] - p.pos[1], v.pos[2] - p.pos[2]) <= 22.0
        ) ||
          state.extractions.some(
            (ex) => Math.hypot(ex.pos[0] - p.pos[0], ex.pos[1] - p.pos[1], ex.pos[2] - p.pos[2]) <= 22.0
          ));
      if (inBossVortex || winchingStation) {
        effSlipstreamVec = null;
      }
    }
    if (effSlipstreamVec && (control.surge || 0) > 0.2) {
      const preBasis = buildBasisFromEuler(p.yaw, p.pitch, p.roll);
      const sMag = Math.hypot(effSlipstreamVec[0], effSlipstreamVec[1], effSlipstreamVec[2]) || 1;
      const align =
        (preBasis.forward[0] * effSlipstreamVec[0] +
          preBasis.forward[1] * effSlipstreamVec[1] +
          preBasis.forward[2] * effSlipstreamVec[2]) /
        sMag;
      if (align < -0.15) {
        const oppScale = 0.38;
        effSlipstreamVec = [
          effSlipstreamVec[0] * oppScale,
          effSlipstreamVec[1] * oppScale,
          effSlipstreamVec[2] * oppScale,
        ];
      }
    }

    const fSpecDepth = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
    const suitTier = state.v8Campaign?.suitPressureTier || p.suitPressureTier || 1;
    p.suitPressureTier = suitTier;
    const v12Mods = p.isHuman
      ? computeMechAdvancementModifiers(p.frameId, p.upgrades, state.frameMasteryXp, p.equippedMods, suitTier)
      : null;
    if (v12Mods && p.isHuman && state.v13Skills) {
      const fMods = computeFactionModifiers(state.v13Campaign?.factionRep);
      const b13 = computeV13ProgressionBonuses(state.v13Skills, p.equippedPrimaryId || 'twin_autocannon', fMods);
      const b15Inf = computeV15InfusionBonuses(state.v15Crafting, state.v13Skills);
      const b15Ms = evaluateV15MasteryMilestones(state).bonuses;
      v12Mods.hpBonus += Math.round(b13.hpBonus + b15Inf.hpBonus + b15Ms.hpBonus);
      v12Mods.armorRating += Math.round(b13.armorBonus + b15Inf.armorBonus);
      v12Mods.damageMult = (v12Mods.damageMult || 1) + (b15Inf.damageMult || 0) + (b15Ms.damageMult || 0);
      v12Mods.weakPointMult = (v12Mods.weakPointMult || 1) + (b15Inf.weakPointMult || 0) + (b15Ms.weakPointMult || 0);
      v12Mods.thrustMult = (v12Mods.thrustMult || 1) + (b15Inf.thrustMult || 0) + (b15Ms.thrustMult || 0);
      v12Mods.armorMitigation = v12Mods.armorRating > 0 ? clamp(v12Mods.armorRating / (v12Mods.armorRating + 200), 0, 0.64) : 0;
      v12Mods.depthBonusM += Math.round(b13.depthBonusM);
      v12Mods.thrustMult += b13.thrustMult;
      v12Mods.capBonus += Math.round(b13.capBonus);
      v12Mods.capRegenBonus += b13.capRegenBonus;
      v12Mods.damageMult += b13.damageMult + ((p.magLocked || p.locomotionMode === 'seafloor_walk') ? b13.anchoredDmgMult : 0);
      v12Mods.coolMult += b13.coolMult;
      v12Mods.heatCostMult = Math.max(0.42, v12Mods.heatCostMult - b13.heatCostReduce);
      v12Mods.resonanceMult += b13.resonanceMult;
      v12Mods.breachDamageMult += b13.breachDmgMult;
      v12Mods.breachHealBonus += Math.round(b13.breachHealBonus);
      v12Mods.sonarRangeMult += b13.sonarRangeMult;
      v12Mods.lockRangeBonus += Math.round(b13.lockRangeBonus);
      v12Mods.weakPointMult += b13.weakPointMult;
      v12Mods.overdriveDurationBonus += b13.overdriveDurationBonus;
      v12Mods.overdriveShieldBonus += Math.round(b13.overdriveShieldBonus);
      v12Mods._v13Bonuses = b13;
      p._v13Bonuses = b13;
      if (b13.hullRegenPerSec > 0 && !(p.crushStress > 0.05) && p.hp > 0 && p.hp < p.maxHp) {
        p.hp = clamp(p.hp + b13.hullRegenPerSec * dt, 1, p.maxHp);
      }
    }
    p._v12Mods = v12Mods;
    p.armorMitigation = v12Mods ? v12Mods.armorMitigation : 0;
    const expectedMaxHp = fSpecDepth.maxHp + (v12Mods ? v12Mods.hpBonus : (p.upgrades?.pressure_hull || 0) * 120);
    if (expectedMaxHp !== p.maxHp) {
      const gain = Math.max(0, expectedMaxHp - p.maxHp);
      p.maxHp = expectedMaxHp;
      p.hp = clamp(p.hp + gain, 1, p.maxHp);
    }
    p._openWorldRatedDepthM = computeEffectiveRatedDepthM({
      suitPressureTier: suitTier,
      frameBonusM: fSpecDepth.hullDepthBonusM || 0,
      campaignBonusM: state.v8Campaign?.ratedDepthBonusM || 0,
    });
    const physOut = stepUnderwaterBody(p, control, world, dt, {
      alive: true,
      staggered: p.staggerTimer > 0,
      upgrades: p.upgrades,
      ventHeated,
      slipstreamVec: effSlipstreamVec,
      thermoclineVec: env.inThermocline ? env.thermoclineVec : null,
      inBrinePool: env.inBrinePool,
      brineDps: env.brineDps,
      brineSinkAccel: env.brineSinkAccel,
      inKelpCanopy: env.inKelpCanopy,
      ventScalded: env.ventScalded,
      colliders: buildActiveCollidersForMech(state, p),
      timeSec: state.timeSec,
      hasPhaseCloakMod: hasMod(p, 'specter_phase_cloak'),
      hasAegisBulwarkMod: hasMod(p, 'goliath_aegis_bulwark'),
      augMods,
      overdriveEffects: odEffects,
      curseMods,
      v12Mods,
    });
    p.canMagLock = !!physOut.canMagLock;

    if (physOut.magLockChanged) {
      pushEvent(state, {
        kind: 'mag_lock_toggle',
        type: 'mag_lock_toggle',
        audio: true,
        playerId: p.id,
        locked: physOut.magLocked,
        pos: [...p.pos],
      });
    }

    if (physOut.inThermocline && !p.wasInThermocline) {
      pushEvent(state, {
        kind: 'thermocline_enter',
        type: 'thermocline_enter',
        audio: true,
        playerId: p.id,
        thermoclineId: env.thermoclineId,
        speedMps: Math.hypot(...env.thermoclineVec),
        pos: [...p.pos],
      });
    }
    p.wasInThermocline = !!physOut.inThermocline;

    // Hero Landmark discovery check
    if (env.insideLandmark) {
      if (p.lastLandmarkId !== env.insideLandmark.id) {
        p.lastLandmarkId = env.insideLandmark.id;
        if (!state.discoveredLandmarks.includes(env.insideLandmark.id)) {
          state.discoveredLandmarks.push(env.insideLandmark.id);
        }
        pushEvent(state, {
          kind: 'landmark_entered',
          type: 'landmark_entered',
          audio: true,
          playerId: p.id,
          landmarkId: env.insideLandmark.id,
          landmarkType: env.insideLandmark.landmarkType,
          name: env.insideLandmark.name,
          pos: [...env.insideLandmark.pos],
        });
      }
    } else {
      p.lastLandmarkId = null;
    }

    if (p.depthM > state.stats.maxDepthReachedM) {
      state.stats.maxDepthReachedM = p.depthM;
    }
    p.caveDarkness01 = sampleCaveDarkness01(p.pos, state.v16Caves);

    if (state.v8Campaign?.active && p.isHuman && p.alive && Math.hypot(p.pos[0] - 14, p.pos[2]) < 90 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + 28.0 * dt);
      p._dryDockHealEmitCd = Math.max(0, (p._dryDockHealEmitCd || 0) - dt);
      if (p._dryDockHealEmitCd <= 0) {
        p._dryDockHealEmitCd = 1.25;
        pushEvent(state, { kind: 'v16_hull_repaired', audio: true, playerId: p.id, source: 'dry_dock', pos: [...p.pos] });
      }
    }

    if (physOut.hullScraped) {
      pushEvent(state, {
        kind: 'hull_scrape',
        audio: true,
        playerId: p.id,
        pos: physOut.scrapePos ? [...physOut.scrapePos] : [...p.pos],
      });
    }

    // Apply hydrostatic crush-depth damage & emit throttled caution creak cues
    if (physOut.depthZone === 'caution' || physOut.depthZone === 'crush') {
      if ((p._depthCreakCooldown || 0) <= 0) {
        p._depthCreakCooldown = physOut.depthZone === 'crush' ? 2.8 : 6.0;
        pushEvent(state, { kind: 'hull_stress_creak', audio: true, playerId: p.id, zone: physOut.depthZone, warning: physOut.depthWarning, pos: [...p.pos] });
      } else {
        p._depthCreakCooldown = Math.max(0, p._depthCreakCooldown - dt);
      }
    }
    if (physOut.crushDamagePerSec > 0) {
      if (p.crushStress >= 1.0) {
        p.hp -= physOut.crushDamagePerSec * dt;
        if (p.hp <= 0) {
          handlePlayerDowned(state, p, 'crush_depth', 'wild');
          continue;
        }
      } else {
        p.hp = Math.max(1, p.hp - physOut.crushDamagePerSec * dt);
      }
    }

    // Apply hydrothermal vent core scald (38 DPS inside scaldRadiusM = 6.0m)
    if (physOut.ventScaldDamagePerSec > 0) {
      p.hp -= physOut.ventScaldDamagePerSec * dt;
      if (p.hp <= 0) {
        handlePlayerDowned(state, p, 'vent_scald', 'wild');
        continue;
      }
    }

    // Apply Toxic Brine Pool corrosive DPS (18 DPS base, mitigated by Brine-Coated Plating)
    if (physOut.brineDamagePerSec > 0) {
      p.hp -= physOut.brineDamagePerSec * dt;
      if (p.brineEmitCooldown <= 0) {
        p.brineEmitCooldown = 0.75;
        pushEvent(state, {
          kind: 'brine_damage',
          type: 'brine_damage',
          audio: true,
          playerId: p.id,
          brinePoolId: env.brinePoolId,
          dps: physOut.brineDamagePerSec,
          pos: [...p.pos],
        });
      }
      if (p.hp <= 0) {
        handlePlayerDowned(state, p, 'brine_pool', 'wild');
        continue;
      }
    }

    const basis = buildBasisFromEuler(p.yaw, p.pitch, p.roll);
    p.forwardVec = basis.forward;

    // Update animation state & phase (hold attack_primary / harpoon_cast cleanly across firing windows)
    p.primaryFireAnimTimer = Math.max(0, (p.primaryFireAnimTimer || 0) - dt);
    p.harpoonAnimTimer = Math.max(0, (p.harpoonAnimTimer || 0) - dt);
    p.animPhase += dt * (1.2 + Math.min(3.5, physOut.speed * 0.14));
    if (p.staggerTimer > 0) p.animState = 'hit_stagger';
    else if (p.parryBuffer && (p.parryBuffer.activeTimer > 0 || p.parryBuffer.wardGraceTimer > 0)) p.animState = 'parry';
    else if (p.harpoonAnimTimer > 0) p.animState = 'harpoon_cast';
    else if (p.primaryFireAnimTimer > 0) p.animState = 'attack_primary';
    else if (p.boostActiveTimer > 0) p.animState = 'boost';
    else if (Math.abs(p.roll) > 0.22) p.animState = p.roll > 0 ? 'bank_l' : 'bank_r';
    else if (physOut.speed > 4.5) p.animState = 'move';
    else p.animState = 'idle';

    if (physOut.boostTriggered) {
      state.stats.whiffVfxCount++;
      pushEvent(state, { kind: 'boost_dash', audio: true, playerId: p.id, pos: [...p.pos], dir: [...basis.forward] });
    }
    if (physOut.footstepEvent) {
      pushEvent(state, { kind: 'footstep_seabed', audio: true, playerId: p.id, ...physOut.footstepEvent });
    }
    if (physOut.hydroLaunchEvent) {
      pushEvent(state, { kind: 'hydro_launch', audio: true, playerId: p.id, ...physOut.hydroLaunchEvent });
    }

    // Lock-on target resolution (aligned to camera crosshair ray when provided; tight ~15° cone; jammed 40% when disrupted)
    const hostiles = getHostileTargetsFor(state, p);
    const jamMult = p.sonarJammedTimer > 0 ? 0.6 : 1.0;
    const lockRange = ((hasMod(p, 'specter_hunter_rail') ? 197 : 165) + (augMods.lockRangeBonus || 0) + (v12Mods?.lockRangeBonus || 0)) * jamMult;
    const hasAimRay = Array.isArray(control.aimRayOrigin) && control.aimRayOrigin.length === 3 && Array.isArray(control.aimRayDir) && control.aimRayDir.length === 3;
    const lockOrigin = hasAimRay ? control.aimRayOrigin : p.pos;
    const lockDir = hasAimRay ? control.aimRayDir : basis.forward;
    const lockTarget = findBestLockTarget(lockOrigin, lockDir, hostiles, lockRange, hasAimRay ? 0.965 : 0.72);
    p.lockTargetId = lockTarget ? lockTarget.id : null;

    // Streamlined Core-6 contextual Breach Rip & Dive-Bell / Mag-Lock availability flags
    let ripCandidate = null;
    if (p.tether && p.tether.active && p.tether.targetType === 'entity') {
      const te = hostiles.find((h) => h.id === p.tether.targetId && h.alive && h.staggerTimer > 0);
      if (te && Math.hypot(te.pos[0] - p.pos[0], te.pos[1] - p.pos[1], te.pos[2] - p.pos[2]) < 22.0) ripCandidate = te;
    }
    if (!ripCandidate && lockTarget && lockTarget.alive && lockTarget.staggerTimer > 0) {
      if (Math.hypot(lockTarget.pos[0] - p.pos[0], lockTarget.pos[1] - p.pos[1], lockTarget.pos[2] - p.pos[2]) < 22.0) {
        ripCandidate = lockTarget;
      }
    }
    if (!ripCandidate) {
      let bestRipD = 22.0;
      for (let h = 0; h < hostiles.length; h++) {
        const cand = hostiles[h];
        if (!cand.alive || !(cand.staggerTimer > 0)) continue;
        const d = Math.hypot(cand.pos[0] - p.pos[0], cand.pos[1] - p.pos[1], cand.pos[2] - p.pos[2]);
        if (d < bestRipD) {
          bestRipD = d;
          ripCandidate = cand;
        }
      }
    }
    p.canBreachRip = !!ripCandidate;
    p.breachRipTargetId = ripCandidate ? ripCandidate.id : null;
    const nearBell = getNearestDiveBell(state, p.pos);
    p.nearDiveBell = Boolean(nearBell?.inRange);
    p.contextualPrompt = nearBell?.inRange ? 'DIVE_BELL' : p.canBreachRip ? 'BREACH_RIP' : p.canMagLock ? 'MAG_LOCK' : null;

    // 4-Way Tactical Quick-Ping broadcast ({ type: 'attack'|'extract'|'regroup'|'relic', pos? })
    if (control.ping && p.quickPingCooldown <= 0) {
      const pType = typeof control.ping === 'string' ? control.ping : control.ping.type || 'attack';
      const pPos =
        Array.isArray(control.ping?.pos) && control.ping.pos.length === 3
          ? [...control.ping.pos]
          : lockTarget
            ? [...lockTarget.pos]
            : [p.pos[0] + basis.forward[0] * 36, p.pos[1] + basis.forward[1] * 36, p.pos[2] + basis.forward[2] * 36];
      const pingObj = {
        id: `ping_${state.nextEntityId++}`,
        type: pType,
        team: p.team,
        ownerId: p.id,
        pos: pPos,
        age: 0,
        maxAge: 14.0,
      };
      state.activePings.push(pingObj);
      if (state.activePings.length > 8) state.activePings.shift();
      p.quickPingCooldown = 0.5;
      pushEvent(state, {
        kind: 'quick_ping',
        type: 'quick_ping',
        audio: true,
        pingId: pingObj.id,
        pingType: pType,
        playerId: p.id,
        team: p.team,
        pos: [...pPos],
      });
    }

    // Goliath Aegis Reactor Overdrive Surge thermal aura (22m radius, 36 DPS + 18 res/s)
    if (odEffects.active && odEffects.auraRadiusM > 0) {
      for (let h = 0; h < hostiles.length; h++) {
        const t = hostiles[h];
        if (!t.alive) continue;
        const hd = Math.hypot(t.pos[0] - p.pos[0], t.pos[1] - p.pos[1], t.pos[2] - p.pos[2]);
        if (hd <= odEffects.auraRadiusM) {
          t.hp = Math.max(0, t.hp - odEffects.auraDps * dt);
          if (t.staggerTimer <= 0) {
            t.resonance = clamp((t.resonance || 0) + odEffects.auraResPerSec * dt, 0, t.maxResonance || 100);
          }
          if (t.hp <= 0) {
            t.alive = false;
            if (t.kind === 'enemy') handleEnemyKilled(state, t, p.id, p.team);
          }
        }
      }
    }

    // Cooldowns
    p.primaryCooldown = Math.max(0, p.primaryCooldown - dt);
    p.harpoonCooldown = Math.max(0, p.harpoonCooldown - dt);
    p.torpedoCooldown = Math.max(0, p.torpedoCooldown - dt);
    p.sonarCooldown = Math.max(0, p.sonarCooldown - dt);

    const spec = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
    const v8Weapons = resolvePlayerWeapons(p);
    const heatDt = v12Mods ? dt * v12Mods.coolMult : dt;
    const heatOut = stepWeaponHeatAndVent(p, control, heatDt);
    if (heatOut.steamVentTriggered) {
      pushEvent(state, { kind: 'steam_vent_flush', audio: true, playerId: p.id, pos: [...p.pos] });
      const ventHostiles = getHostileTargetsFor(state, p);
      for (let vh = 0; vh < ventHostiles.length; vh++) {
        const vt = ventHostiles[vh];
        if (!vt?.alive) continue;
        const vd = Math.hypot(vt.pos[0] - p.pos[0], vt.pos[1] - p.pos[1], vt.pos[2] - p.pos[2]);
        if (vd <= STEAM_VENT_RADIUS_M) {
          vt.jammedTimer = Math.max(vt.jammedTimer || 0, 1.8);
          vt.hp = Math.max(0, vt.hp - 28);
          if (vt.hp <= 0) {
            if (vt.kind === 'enemy') { vt.alive = false; handleEnemyKilled(state, vt, p.id, p.team); }
            else if (vt.kind === 'player') { handlePlayerDowned(state, vt, p.id, p.team); }
          }
        }
      }
    }
    const winchTier = p.upgrades?.resonance_winch || 0;
    const overclockMult = 1.0 + (p.overclockTier || 0) * 0.04;
    const dmgMult = (v12Mods ? v12Mods.damageMult : (1.0 + winchTier * 0.09)) * augMods.primaryDamageMult * odEffects.damageMult * overclockMult;
    const resMult = (v12Mods ? v12Mods.resonanceMult : (1.0 + winchTier * 0.12)) * augMods.resonanceMult;
    const fireRateMult = (p.magLocked ? augMods.magLockFireRateMult : 1.0) * odEffects.fireRateMult;

    // Process queued Specter 3-round rail-flechette burst
    if (p.burstQueue > 0 && p.staggerTimer <= 0) {
      p.burstTimer -= dt;
      if (p.burstTimer <= 0) {
        p.burstQueue--;
        p.burstTimer = 0.055;
        const burstPrimCfg = p.equippedPrimaryId ? v8Weapons.primary : null;
        fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult, control, burstPrimCfg);
      }
    }

    // Primary Weapon (LMB) — distinct per mech frame or Hangar-swapped arm, with heat & water-recoil physics
    const primaryCapCost = odEffects.freePrimaryCap ? 0 : spec.primary.capacitorCost;
    const useCustomPrimary = Boolean(p.equippedPrimaryId);
    const primCfg = useCustomPrimary ? v8Weapons.primary : null;
    if (control.firePrimary && p.staggerTimer <= 0 && p.primaryCooldown <= 0 && !(p.overheatedTimer > 0) && p.capacitor >= primaryCapCost) {
      p.capacitor -= primaryCapCost;
      p.primaryFireAnimTimer = 0.42;
      p.animState = 'attack_primary';
      if (!odEffects.freePrimaryCap) {
        addWeaponHeat(p, (primCfg ? primCfg.heatPerShot : v8Weapons.primary.heatPerShot) * (v12Mods?.heatCostMult || 1.0));
      }

      if ((useCustomPrimary && primCfg.id === 'thermal_plasma_lance') || (!useCustomPrimary && p.frameId === 'goliath')) {
        const w = primCfg || v8Weapons.primary;
        p.primaryCooldown = (primCfg ? w.cooldownSec : spec.primary.cooldownSec) / fireRateMult;
        const spd = primCfg ? w.speedMps : spec.primary.speedMps;
        const muzzlePos = resolveMuzzleWorldPos(p, basis, 'primary', control.muzzleWorldHint);
        const aimDir = resolveMuzzleAimDir(muzzlePos, p, basis, spd, lockTarget, control.aimWorldPoint);
        const slagMult = hasMod(p, 'goliath_slag_injector') ? 1.35 : 1.0;
        applyWeaponRecoilImpulse(p, aimDir, w.recoilMps * (p.recoilSpreadMult || 1.0));
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'plasma_lance',
          ownerId: p.id,
          team: p.team,
          pos: [...muzzlePos],
          prevPos: [...muzzlePos],
          vel: [aimDir[0] * spd, aimDir[1] * spd, aimDir[2] * spd],
          dragK: w.dragK,
          minSpeedMps: w.minSpeedMps,
          damage: (primCfg ? w.damage : spec.primary.damage) * dmgMult,
          resonance: (primCfg ? w.resonance : spec.primary.resonance) * resMult,
          weakPointMult: v12Mods?.weakPointMult || 1.0,
          pierceShieldFactor: clamp(0.7 + augMods.shieldPierceBonus, 0, 1),
          directCoreBonus: (augMods.directCoreBonus || 0) + (p.parryDirectCoreTimer > 0 ? 0.25 : 0),
          burnDuration: 3.5,
          burnDps: 22 * slagMult,
          age: 0,
          maxAge: (primCfg ? w.rangeM : spec.primary.rangeM) / spd,
          radius: 1.1,
          targetId: null,
          _grazedBy: null,
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, {
          kind: 'projectile_fire',
          audio: true,
          type: 'plasma_lance',
          pos: [...muzzlePos],
          muzzlePos: [...muzzlePos],
          aimDir: [...aimDir],
          ownerId: p.id,
        });
      } else if ((useCustomPrimary && primCfg.id === 'rail_flechette') || (!useCustomPrimary && p.frameId === 'specter')) {
        p.primaryCooldown = (primCfg ? primCfg.cooldownSec : spec.primary.cooldownSec * 2.8) / fireRateMult;
        p.burstQueue = 2;
        p.burstTimer = 0.055;
        fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult, control, primCfg);
        applyWeaponRecoilImpulse(p, basis.forward, v8Weapons.primary.recoilMps * (p.recoilSpreadMult || 1.0));
        if (odEffects.flankCritMult > 1.0 && state.projectiles.length > 0) {
          state.projectiles[state.projectiles.length - 1].flankCritMult = Math.max(
            state.projectiles[state.projectiles.length - 1].flankCritMult || 1.35,
            odEffects.flankCritMult
          );
        }
      } else {
        // Breaker / Twin alternating cavitation autocannon (+18% fire rate with breaker_twin_overclock)
        const w = primCfg || v8Weapons.primary;
        const baseCd = hasMod(p, 'breaker_twin_overclock')
          ? (primCfg ? w.cooldownSec : spec.primary.cooldownSec) / 1.18
          : (primCfg ? w.cooldownSec : spec.primary.cooldownSec);
        p.primaryCooldown = baseCd / fireRateMult;
        p.barrelSide = -(p.barrelSide || 1);
        const barrelSlot = p.barrelSide > 0 ? 'primary' : 'primaryAlt';
        const spd = primCfg ? w.speedMps : spec.primary.speedMps;
        const muzzlePos = resolveMuzzleWorldPos(p, basis, barrelSlot, control.muzzleWorldHint);
        const aimDir = resolveMuzzleAimDir(muzzlePos, p, basis, spd, lockTarget, control.aimWorldPoint);
        applyWeaponRecoilImpulse(p, aimDir, w.recoilMps * (p.recoilSpreadMult || 1.0));
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'cavitation_bolt',
          ownerId: p.id,
          team: p.team,
          pos: [...muzzlePos],
          prevPos: [...muzzlePos],
          vel: [aimDir[0] * spd, aimDir[1] * spd, aimDir[2] * spd],
          dragK: w.dragK,
          minSpeedMps: w.minSpeedMps,
          damage: (primCfg ? w.damage : spec.primary.damage) * dmgMult,
          resonance: (primCfg ? w.resonance : spec.primary.resonance) * resMult,
          weakPointMult: v12Mods?.weakPointMult || 1.0,
          pierceShieldFactor: augMods.shieldPierceBonus,
          directCoreBonus: (augMods.directCoreBonus || 0) + (p.parryDirectCoreTimer > 0 ? 0.25 : 0),
          age: 0,
          maxAge: (primCfg ? w.rangeM : spec.primary.rangeM) / spd,
          radius: 0.9,
          targetId: null,
          _grazedBy: null,
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, {
          kind: 'projectile_fire',
          audio: true,
          type: 'cavitation_bolt',
          pos: [...muzzlePos],
          muzzlePos: [...muzzlePos],
          aimDir: [...aimDir],
          ownerId: p.id,
        });
      }
    }

    // Tethered Anchor-Harpoon / Tow-Harpoon / Slingshot Grapple & Core-6 Contextual Breach Rip (RMB)
    const runBreachRipOn = (tEntity) => {
      const rip = executeHarpoonBreachRip(p, tEntity, p.upgrades, augMods, v12Mods);
      if (!rip.applied) return false;
      state.stats.hitImpactCount++;
      state.stats.breachRipsCount++;
      state.stats.damageDealt = (state.stats.damageDealt || 0) + (rip.damage || 0);
      if (hasMod(p, 'breaker_breach_siphon')) {
        p.hp = clamp(p.hp + 140, 1, p.maxHp);
        p.capacitor = clamp(p.capacitor + 35, 0, spec.maxCapacitor + augMods.maxCapBonus);
      }
      if (augMods.breachHeal > 0 || (v12Mods?.breachHealBonus || 0) > 0) {
        p.hp = clamp(p.hp + (augMods.breachHeal || 0) + (v12Mods?.breachHealBonus || 0), 1, p.maxHp);
      }
      const curseRip = applyCursedRelicSynergy(p, rip.killed ? 'breach_rip_kill' : 'breach_rip', {
        target: tEntity,
        killed: rip.killed,
        augMods,
        maxCap: spec.maxCapacitor + augMods.maxCapBonus,
      });
      // abyssal_leech: ANY Breach Rip extends active Overdrive Surge
      applySynergyOnBreachRip(p, augMods);
      tEntity.hitStopTimer = Math.max(tEntity.hitStopTimer || 0, Math.min(0.095, rip.hitStopMs / 1000));
      p.hitStopTimer = Math.max(p.hitStopTimer || 0, 0.032);
      if (rip.killed) {
        state.slowMoTimer = 0.18;
        state.slowMoScale = 0.35;
        pushEvent(state, { kind: 'slowmo_trigger', type: 'slowmo_trigger', reason: 'breach_rip_kill', durationSec: 0.18, timeScale: 0.35 });
      }
      p.carriedSalvage += rip.salvageRipped;
      state.teamScores[p.team] = (state.teamScores[p.team] || 0) + rip.salvageRipped;
      if (rip.killed && tEntity.kind === 'enemy') {
        handleEnemyKilled(state, tEntity, p.id, p.team);
      }
      emitAcoustic(state, {
        type: 'breach_rip',
        origin: tEntity.pos,
        radiusM: Math.round(420 * (p.curseHeatMult || 1.0)),
        sourceTeam: p.team,
        sourceId: p.id,
        strength: 1.4,
      });
      pushEvent(state, {
        kind: 'breach_rip',
        audio: true,
        attackerId: p.id,
        targetId: tEntity.id,
        pos: [...tEntity.pos],
        damage: rip.damage,
        salvageRipped: rip.salvageRipped,
        siphonHeal: (hasMod(p, 'breaker_breach_siphon') ? 140 : 0) + (curseRip.bonusHeal || 0),
        curseCapSiphoned: curseRip.capacitorSiphoned || 0,
      });
      return true;
    };

    if (control.fireHarpoon && p.staggerTimer <= 0) {
      if (p.tether && p.tether.active) {
        p.tether.reeling = true;
        if (p.tether.targetType === 'entity') {
          const tEntity = hostiles.find((h) => h.id === p.tether.targetId);
          if (tEntity && tEntity.alive) {
            const d = Math.hypot(tEntity.pos[0] - p.pos[0], tEntity.pos[1] - p.pos[1], tEntity.pos[2] - p.pos[2]);
            if (d < 22.0 && tEntity.staggerTimer > 0) {
              runBreachRipOn(tEntity);
              p.tether = null;
            }
          } else {
            p.tether = null;
          }
        } else if (p.tether.targetType === 'mine') {
          // Tow-Harpoon / Mine-Whip flings towed sea mine toward aim direction (great vs Kraken-Core!)
          const mine = state.seaMines.find((m) => m.id === p.tether.targetId && m.alive);
          if (mine) {
            mine.pos[0] += basis.forward[0] * 14;
            mine.pos[1] += basis.forward[1] * 14;
            mine.pos[2] += basis.forward[2] * 14;
            detonateSeaMine(state, mine, p.id, p.team);
          }
          p.tether = null;
        } else if (p.tether.targetType === 'canister') {
          const can = state.towableCanisters.find((c) => c.id === p.tether.targetId && c.alive);
          if (can) {
            stepTowedPayload(can, p.pos, basis.forward, dt, { release: true, throwSpeedMps: 42.0 });
          }
          p.tether = null;
        } else if (p.tether.targetType === 'reactor_core') {
          const rc = (state.v5Events?.reactorCores || []).find((c) => c.id === p.tether.targetId && c.alive);
          if (rc) {
            rc.pos[0] += basis.forward[0] * 14;
            rc.pos[1] += basis.forward[1] * 10;
            rc.pos[2] += basis.forward[2] * 14;
            detonateTowableReactorCore(state, rc.id, p.team, p.id);
          }
          p.tether = null;
        }
      } else if (ripCandidate && p.harpoonCooldown <= 0 && p.capacitor >= spec.harpoon.capacitorCost) {
        // Core-6 Streamlined Contextual Harpoon Breach Rip directly onto nearby staggered foe!
        p.harpoonCooldown = spec.harpoon.cooldownSec * augMods.harpoonCdMult;
        p.capacitor -= spec.harpoon.capacitorCost;
        p.harpoonAnimTimer = 0.55;
        p.animState = 'harpoon_cast';
        runBreachRipOn(ripCandidate);
      } else if (p.harpoonCooldown <= 0 && p.capacitor >= spec.harpoon.capacitorCost) {
        const harpMod = applySlotCModuleEffectsOnAction(p, 'harpoon');
        const bonusRangeM = harpMod?.rangeBonusM || 0;
        const cdRefund = harpMod?.cdRefundFrac || 0;
        p.harpoonCooldown = spec.harpoon.cooldownSec * augMods.harpoonCdMult * (1 - cdRefund);
        p.capacitor -= spec.harpoon.capacitorCost;
        p.harpoonAnimTimer = 0.55;
        p.animState = 'harpoon_cast';
        const muzzlePos = resolveMuzzleWorldPos(p, basis, 'harpoon', control.muzzleWorldHint);
        const aimDir = resolveMuzzleAimDir(muzzlePos, p, basis, spec.harpoon.speedMps, lockTarget, control.aimWorldPoint);
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'harpoon',
          harpoonKind: p.frameId === 'goliath' ? 'tow' : p.frameId === 'specter' ? 'slingshot' : 'anchor',
          ownerId: p.id,
          team: p.team,
          pos: [...muzzlePos],
          prevPos: [...muzzlePos],
          vel: [aimDir[0] * spec.harpoon.speedMps, aimDir[1] * spec.harpoon.speedMps, aimDir[2] * spec.harpoon.speedMps],
          damage: spec.harpoon.damage * dmgMult,
          resonance: spec.harpoon.resonance * resMult,
          age: 0,
          maxAge: (HARPOON_MAX_RANGE_M + bonusRangeM) / spec.harpoon.speedMps,
          radius: 1.35,
          targetId: lockTarget ? lockTarget.id : null,
          _grazedBy: new Set(),
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, {
          kind: 'projectile_fire',
          audio: true,
          type: 'harpoon',
          pos: [...muzzlePos],
          muzzlePos: [...muzzlePos],
          aimDir: [...aimDir],
          ownerId: p.id,
        });
      }
    }

    // Update active tether anchor if attached to a moving enemy/mech or towed sea-mine
    if (p.tether && p.tether.active) {
      p.tether.age = (p.tether.age || 0) + dt;
      if (p.tether.targetType === 'entity') {
        const tEntity = hostiles.find((h) => h.id === p.tether.targetId);
        if (!tEntity || !tEntity.alive || p.tether.age > 5.5) {
          p.tether = null;
        } else {
          // Harpoon Yank & Physics Wall/Mine Slam Combo!
          const isBoss = tEntity.archetype === 'charybdis_leviathan' || tEntity.archetype === 'kraken_core';
          if (!isBoss && (p.frameId === 'goliath' || p.tether.reeling || control.reelIn)) {
            const dx = p.pos[0] - tEntity.pos[0];
            const dy = p.pos[1] - tEntity.pos[1];
            const dz = p.pos[2] - tEntity.pos[2];
            const d = Math.hypot(dx, dy, dz) || 1;
            const yankRate = p.frameId === 'goliath' ? 24.0 : 20.0;
            if (d > 8.5) {
              const yankStep = yankRate * dt;
              tEntity.pos[0] += (dx / d) * yankStep;
              tEntity.pos[1] += (dy / d) * yankStep * 0.5;
              tEntity.pos[2] += (dz / d) * yankStep;
            }
            const slam = computeHarpoonSlamImpact({
              targetPos: tEntity.pos,
              targetRadius: tEntity.radiusM || 2.0,
              impactSpeedMps: yankRate,
              colliders: state.landmarkColliders,
              seaMines: state.seaMines,
              augMods,
            });
            if (slam.slammed) {
              const sRes = applyCombatHit(tEntity, {
                rawDamage: slam.damage,
                resonanceImpact: slam.resonance,
                attackerTeam: p.team,
                attackerId: p.id,
                isHarpoon: true,
                pierceShieldFactor: 0.75,
                directCoreBonus: augMods.directCoreBonus,
              });
              state.stats.harpoonSlamsCount = (state.stats.harpoonSlamsCount || 0) + 1;
              addOverdriveCharge(p, 16, augMods);
              if (slam.hitStopMs > 0) tEntity.hitStopTimer = Math.max(tEntity.hitStopTimer || 0, Math.min(0.085, slam.hitStopMs / 1000));
              if (slam.surfaceType === 'sea_mine' && slam.mine && slam.mine.alive) {
                detonateSeaMine(state, slam.mine, p.id, p.team);
              }
              if (sRes.killed && tEntity.kind === 'enemy') {
                handleEnemyKilled(state, tEntity, p.id, p.team);
              }
              pushEvent(state, {
                kind: 'harpoon_slam',
                type: 'harpoon_slam',
                audio: true,
                attackerId: p.id,
                targetId: tEntity.id,
                surfaceType: slam.surfaceType,
                surfaceId: slam.surfaceId,
                damage: sRes.damage,
                resonance: slam.resonance,
                pos: [...slam.pos],
              });
              p.tether = null;
            }
          }
          if (p.tether) p.tether.anchorPos = [...tEntity.pos];
        }
      } else if (p.tether.targetType === 'canister') {
        const can = state.towableCanisters.find((c) => c.id === p.tether.targetId && c.alive);
        if (!can || p.tether.age > 8.0) {
          if (can) can.towedById = null;
          p.tether = null;
        } else {
          can.towedById = p.id;
          stepTowedPayload(can, p.pos, basis.forward, dt);
          p.tether.anchorPos = [...can.pos];
        }
      } else if (p.tether.targetType === 'reactor_core') {
        const rc = (state.v5Events?.reactorCores || []).find((c) => c.id === p.tether.targetId && c.alive);
        if (!rc || p.tether.age > 8.0) {
          if (rc) rc.towedByPlayerId = null;
          p.tether = null;
        } else {
          rc.towedByPlayerId = p.id;
          const towTarget = [p.pos[0] + basis.forward[0] * 12, p.pos[1] + basis.forward[1] * 8, p.pos[2] + basis.forward[2] * 12];
          rc.pos[0] += (towTarget[0] - rc.pos[0]) * clamp(dt * 5.0, 0, 1);
          rc.pos[1] += (towTarget[1] - rc.pos[1]) * clamp(dt * 5.0, 0, 1);
          rc.pos[2] += (towTarget[2] - rc.pos[2]) * clamp(dt * 5.0, 0, 1);
          p.tether.anchorPos = [...rc.pos];
        }
      } else if (p.tether.targetType === 'mine') {
        const mine = state.seaMines.find((m) => m.id === p.tether.targetId && m.alive);
        if (!mine || p.tether.age > 5.0) {
          p.tether = null;
        } else {
          const towTarget = [
            p.pos[0] + basis.forward[0] * 14,
            p.pos[1] + basis.forward[1] * 14,
            p.pos[2] + basis.forward[2] * 14,
          ];
          mine.pos[0] += (towTarget[0] - mine.pos[0]) * clamp(dt * 4.5, 0, 1);
          mine.pos[1] += (towTarget[1] - mine.pos[1]) * clamp(dt * 4.5, 0, 1);
          mine.pos[2] += (towTarget[2] - mine.pos[2]) * clamp(dt * 4.5, 0, 1);
          p.tether.anchorPos = [...mine.pos];
        }
      } else if (p.tether.age > 4.5) {
        p.tether = null;
      }
    }

    // Ordnance / Torpedo Salvo (E) — distinct per mech frame or Hangar-swapped pod with 2-stage cold-launch!
    if (control.fireTorpedo && p.staggerTimer <= 0 && p.torpedoCooldown <= 0 && p.capacitor >= spec.torpedo.capacitorCost) {
      const useCustomOrd = Boolean(p.equippedOrdnanceId);
      const ordCfg = v8Weapons.ordnance;
      p.torpedoCooldown = useCustomOrd ? ordCfg.cooldownSec : spec.torpedo.cooldownSec;
      p.capacitor -= spec.torpedo.capacitorCost;
      applyWeaponRecoilImpulse(p, basis.forward, ordCfg.recoilMps);

      if ((useCustomOrd && ordCfg.id === 'depth_charge_mortar') || (!useCustomOrd && p.frameId === 'goliath')) {
        // 3-round gravity-arcing Depth-Charge Mortar (uses custom ordCfg stats when Hangar-equipped + magma module!)
        const slagMod = hasMod(p, 'goliath_slag_injector');
        const magmaMod = applySlotCModuleEffectsOnAction(p, 'mortar');
        const oCount = useCustomOrd ? ordCfg.count : spec.torpedo.count;
        const oSpd = useCustomOrd ? ordCfg.speedMps : spec.torpedo.speedMps;
        const oDmg = useCustomOrd ? ordCfg.damage : spec.torpedo.damage;
        const oRes = useCustomOrd ? ordCfg.resonance : spec.torpedo.resonance;
        const oSplash = (useCustomOrd ? ordCfg.splashRadiusM : spec.torpedo.splashRadiusM) + (magmaMod?.bonusRadiusM || 0);
        const oGrav = useCustomOrd ? (ordCfg.gravityY || 14.5) : 14.5;
        for (let k = 0; k < oCount; k++) {
          const lateral = (k - (oCount - 1) * 0.5) * 2.2;
          const spreadYaw = (k - 1) * 0.08;
          const lx = basis.forward[0] + basis.right[0] * spreadYaw;
          const ly = basis.forward[1] + 0.32;
          const lz = basis.forward[2] + basis.right[2] * spreadYaw;
          const lLen = Math.hypot(lx, ly, lz) || 1;
          state.projectiles.push({
            id: `proj_${state.nextEntityId++}`,
            type: 'depth_mortar',
            ownerId: p.id,
            team: p.team,
            pos: [
              p.pos[0] + basis.right[0] * lateral + basis.forward[0] * 2.4,
              p.pos[1] + 1.8,
              p.pos[2] + basis.right[2] * lateral + basis.forward[2] * 2.4,
            ],
            prevPos: [...p.pos],
            vel: [(lx / lLen) * oSpd, (ly / lLen) * oSpd, (lz / lLen) * oSpd],
            gravity: oGrav,
            speed: oSpd,
            damage: oDmg * dmgMult,
            resonance: oRes * resMult,
            weakPointMult: v12Mods?.weakPointMult || 1.0,
            splashRadiusM: oSplash,
            pierceShieldFactor: 0.45,
            burnDuration: magmaMod ? magmaMod.burnDuration : slagMod ? 3.5 : 0,
            burnDps: magmaMod ? magmaMod.burnDps : slagMod ? 28 : 0,
            age: 0,
            maxAge: 5.5,
            radius: 1.35,
            targetId: null,
            _grazedBy: null,
          });
        }
        state.stats.whiffVfxCount++;
        const ordDirM = resolveMuzzleAimDir(p.pos, p, basis, oSpd, lockTarget, control.aimWorldPoint);
        const ordMuzM = [p.pos[0] + basis.up[0] * 2.4 + ordDirM[0] * 1.4, p.pos[1] + 2.4 + ordDirM[1] * 0.5, p.pos[2] + basis.up[2] * 2.4 + ordDirM[2] * 1.4];
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'depth_mortar', pos: ordMuzM, muzzlePos: ordMuzM, aimDir: ordDirM, ownerId: p.id });
      } else if ((useCustomOrd && ordCfg.id === 'emp_shock_mine') || (!useCustomOrd && p.frameId === 'specter')) {
        // 2-round EMP Resonance Torpedo (uses custom ordCfg stats when Hangar-equipped!)
        const cloakMod = hasMod(p, 'specter_phase_cloak');
        const oCount = useCustomOrd ? ordCfg.count : spec.torpedo.count;
        const oSpd = useCustomOrd ? ordCfg.speedMps : spec.torpedo.speedMps;
        const oDmg = useCustomOrd ? ordCfg.damage : spec.torpedo.damage;
        const oRes = useCustomOrd ? ordCfg.resonance : spec.torpedo.resonance;
        const oSplash = (useCustomOrd ? ordCfg.splashRadiusM : spec.torpedo.splashRadiusM) + (cloakMod ? 4 : 0);
        const oTurn = useCustomOrd ? (ordCfg.homingTurnRate || 2.2) : spec.torpedo.turnRateRad;
        for (let k = 0; k < oCount; k++) {
          const lateral = (k - (oCount - 1) * 0.5) * 2.2;
          const tDir = resolveMuzzleAimDir(p.pos, p, basis, oSpd, lockTarget, control.aimWorldPoint);
          state.projectiles.push({
            id: `proj_${state.nextEntityId++}`,
            type: 'emp_torpedo',
            ownerId: p.id,
            team: p.team,
            pos: [
              p.pos[0] + basis.right[0] * lateral + tDir[0] * 2.5,
              p.pos[1] + basis.up[1] * 1.4,
              p.pos[2] + basis.right[2] * lateral + tDir[2] * 2.5,
            ],
            prevPos: [...p.pos],
            vel: [tDir[0] * oSpd, tDir[1] * oSpd, tDir[2] * oSpd],
            speed: oSpd,
            turnRate: oTurn,
            damage: oDmg * dmgMult,
            resonance: oRes * resMult,
            weakPointMult: v12Mods?.weakPointMult || 1.0,
            splashRadiusM: oSplash,
            empJamSec: cloakMod ? 5.2 : (useCustomOrd ? (ordCfg.empJamSec || 4.0) : 4.0),
            age: 0,
            maxAge: 5.5,
            radius: 1.4,
            targetId: lockTarget ? lockTarget.id : null,
            _grazedBy: null,
          });
        }
        state.stats.whiffVfxCount++;
        const ordDirE = resolveMuzzleAimDir(p.pos, p, basis, oSpd, lockTarget, control.aimWorldPoint);
        const ordMuzE = [p.pos[0] + ordDirE[0] * 1.4, p.pos[1] + 2.4 + ordDirE[1] * 0.5, p.pos[2] + ordDirE[2] * 1.4];
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'emp_torpedo', pos: ordMuzE, muzzlePos: ordMuzE, aimDir: ordDirE, ownerId: p.id });
      } else {
        // Breaker: 2-round homing Siege Torpedo Salvo (uses custom ordCfg stats when Hangar-equipped!)
        const oCount = useCustomOrd ? ordCfg.count : spec.torpedo.count;
        const oSpd = useCustomOrd ? ordCfg.speedMps : spec.torpedo.speedMps;
        const oDmg = useCustomOrd ? ordCfg.damage : spec.torpedo.damage;
        const oRes = useCustomOrd ? ordCfg.resonance : spec.torpedo.resonance;
        const oSplash = useCustomOrd ? ordCfg.splashRadiusM : spec.torpedo.splashRadiusM;
        const oCold = useCustomOrd ? (ordCfg.coldLaunchSec || 0.24) : 0.24;
        for (let k = 0; k < oCount; k++) {
          const lateral = (k - (oCount - 1) * 0.5) * 2.4;
          const coldSpd = 20;
          const tDir = resolveMuzzleAimDir(p.pos, p, basis, oSpd, lockTarget, control.aimWorldPoint);
          state.projectiles.push({
            id: `proj_${state.nextEntityId++}`,
            type: 'torpedo',
            ownerId: p.id,
            team: p.team,
            pos: [
              p.pos[0] + basis.right[0] * lateral + tDir[0] * 2.5,
              p.pos[1] + basis.up[1] * 1.4,
              p.pos[2] + basis.right[2] * lateral + tDir[2] * 2.5,
            ],
            prevPos: [...p.pos],
            vel: [tDir[0] * coldSpd, tDir[1] * coldSpd, tDir[2] * coldSpd],
            coldLaunchSec: oCold,
            stage: 'cold_eject',
            dragK: 0.0012,
            speed: oSpd,
            turnRate: Math.max(2.8, spec.torpedo.turnRateRad || 2.8),
            damage: oDmg * dmgMult,
            resonance: oRes * resMult,
            weakPointMult: v12Mods?.weakPointMult || 1.0,
            splashRadiusM: oSplash,
            age: 0,
            maxAge: 5.5,
            radius: 1.4,
            targetId: lockTarget ? lockTarget.id : null,
            _grazedBy: null,
          });
        }
        state.stats.whiffVfxCount++;
        const ordDirT = resolveMuzzleAimDir(p.pos, p, basis, oSpd, lockTarget, control.aimWorldPoint);
        const ordMuzT = [p.pos[0] + ordDirT[0] * 1.4, p.pos[1] + 2.4 + ordDirT[1] * 0.5, p.pos[2] + ordDirT[2] * 1.4];
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'torpedo', pos: ordMuzT, muzzlePos: ordMuzT, aimDir: ordDirT, ownerId: p.id });
      }
    }

    // Active 3D Sonar / Bathymetric Shock-Pulse / Counter-Sonar Decoy (Q)
    if (control.fireSonar && p.sonarCooldown <= 0 && p.capacitor >= spec.sonar.capacitorCost) {
      p.sonarCooldown = spec.sonar.cooldownSec;
      p.capacitor -= spec.sonar.capacitorCost;
      state.stats.sonarPingsCount++;
      const effSonarRange = Math.round(spec.sonar.radiusM * (v12Mods?.sonarRangeMult || 1.0));
      emitAcoustic(state, {
        type: 'sonar_ping',
        origin: p.pos,
        radiusM: effSonarRange,
        sourceTeam: p.team,
        sourceId: p.id,
        strength: spec.sonar.acousticHeat,
      });

      const echoes = [];
      const tagSec = (hasMod(p, 'breaker_twin_overclock') ? 6.5 : 4.5) + (augMods.sonarTagBonusSec || 0);
      for (let h = 0; h < hostiles.length; h++) {
        const t = hostiles[h];
        const dist = Math.hypot(t.pos[0] - p.pos[0], t.pos[1] - p.pos[1], t.pos[2] - p.pos[2]);
        if (dist <= effSonarRange) {
          // Breaker Sonar Tag: +20% resonance build on tagged targets
          if (p.frameId === 'breaker') {
            t.sonarTaggedTimer = Math.max(t.sonarTaggedTimer || 0, tagSec);
          }
          echoes.push({
            targetId: t.id,
            kind: t.kind,
            pos: [...t.pos],
            distM: dist,
            delaySec: computeSonarEchoDelaySec(dist),
          });
        }
      }
      for (let v = 0; v < state.salvageVaults.length; v++) {
        const vault = state.salvageVaults[v];
        if (vault.claimed) continue;
        const dist = Math.hypot(vault.pos[0] - p.pos[0], vault.pos[1] - p.pos[1], vault.pos[2] - p.pos[2]);
        if (dist <= effSonarRange) {
          echoes.push({
            targetId: vault.id,
            kind: 'salvage_vault',
            pos: [...vault.pos],
            distM: dist,
            delaySec: computeSonarEchoDelaySec(dist),
          });
        }
      }
      pushEvent(state, { kind: 'sonar_echoes', audio: true, sourceId: p.id, origin: [...p.pos], radiusM: effSonarRange, echoes });

      // Goliath Bathymetric Shock-Pulse: clears hostile projectiles in 28m (38m w/ Slag Injector) & rattles enemies
      if (p.frameId === 'goliath') {
        const pulseR = hasMod(p, 'goliath_slag_injector') ? 38.0 : 28.0;
        let clearedCount = 0;
        const keptProjs = [];
        for (let k = 0; k < state.projectiles.length; k++) {
          const pr = state.projectiles[k];
          if (pr.team !== p.team) {
            const d = Math.hypot(pr.pos[0] - p.pos[0], pr.pos[1] - p.pos[1], pr.pos[2] - p.pos[2]);
            if (d <= pulseR) {
              clearedCount++;
              continue;
            }
          }
          keptProjs.push(pr);
        }
        state.projectiles = keptProjs;

        applySplashDamage(p.pos, pulseR, hostiles, {
          rawDamage: 28 * dmgMult,
          resonanceImpact: 26 * resMult,
          attackerTeam: p.team,
          attackerId: p.id,
          pierceShieldFactor: 1.0,
        });
        pushEvent(state, {
          kind: 'shock_pulse',
          audio: true,
          playerId: p.id,
          pos: [...p.pos],
          radiusM: pulseR,
          clearedCount,
        });
      }

      // Specter Counter-Sonar Acoustic Decoy: draws Siren Angler & Drone aggro!
      if (p.frameId === 'specter') {
        const decoy = {
          id: `decoy_${state.nextEntityId++}`,
          pos: [p.pos[0], p.pos[1], p.pos[2]],
          team: p.team,
          ownerId: p.id,
          radiusM: 18,
          age: 0,
          maxAge: 7.5,
          alive: true,
        };
        state.decoys.push(decoy);
        pushEvent(state, {
          kind: 'decoy_deployed',
          audio: true,
          playerId: p.id,
          decoyId: decoy.id,
          pos: [...decoy.pos],
        });
      }
    }

    // Salvage Black-Box Vault cracking (HARD GUARD: Escort AI wingmen NEVER crack vaults!)
    const escortWingman = isEscortAIWingman(p, state);
    if (!escortWingman) {
      for (let v = 0; v < state.salvageVaults.length; v++) {
        const vault = state.salvageVaults[v];
        if (vault.claimed) continue;
        const vd = Math.hypot(vault.pos[0] - p.pos[0], vault.pos[1] - p.pos[1], vault.pos[2] - p.pos[2]);
        if (vd < 24.0) {
          vault.winchOwnerTeam = p.team;
          const prevStep = Math.floor(vault.winchProgress * 4);
          const speedMult = (control.interactBeacon ? 1.6 : 1.0) * (augMods.vaultSpeedMult || 1.0);
          vault.winchProgress = clamp(vault.winchProgress + (dt / VAULT_CRACK_SEC) * speedMult, 0, 1);
          const curStep = Math.floor(vault.winchProgress * 4);
          if (curStep > prevStep) {
            emitAcoustic(state, {
              type: 'salvage_winch',
              origin: vault.pos,
              radiusM: 520,
              sourceTeam: p.team,
              sourceId: p.id,
              strength: 1.2,
            });
          }
          if (vault.winchProgress >= 0.5 && !vault.ambush50Spawned) {
            vault.ambush50Spawned = true;
            spawnAmbushWave(state, vault.pos, 2, vault.biomeId === 'basalt_canyon' || vault.biomeId === 'abyssal_trench' || vault.biomeId === 'hadal_void');
            pushEvent(state, {
              kind: 'vault_ambush',
              audio: true,
              vaultId: vault.id,
              pos: [...vault.pos],
              team: p.team,
            });
          }
          if (vault.winchProgress >= 1.0) {
            vault.claimed = true;
            state.stats.vaultsCrackedCount = (state.stats.vaultsCrackedCount || 0) + 1;
            const vaultPrestige = 1.0 + (p.prestigeRank || state.sinkInventory?.prestigeRank || 0) * 0.10;
            const vaultVal = Math.round(vault.salvageValue * vaultPrestige);
            const instantShare = Math.round(vaultVal * 0.2);
            const cargoShare = vaultVal - instantShare;
            state.teamScores[p.team] = (state.teamScores[p.team] || 0) + instantShare;
            p.carriedSalvage += cargoShare;
            advanceContract(state, 'black_box_sweep', 1, p.team);
            unlockCodexEntry(state);
            maybeTriggerAugmentDraft(state, p);
            pushEvent(state, {
              kind: 'salvage_claimed',
              audio: true,
              playerId: p.id,
              team: p.team,
              value: vault.salvageValue,
              instantValue: instantShare,
              cargoValue: cargoShare,
              pos: [...vault.pos],
            });
            pushEvent(state, {
              kind: 'vault_claimed',
              audio: false,
              playerId: p.id,
              team: p.team,
              salvage: vaultVal,
              value: vault.salvageValue,
              pos: [...vault.pos],
            });
          }
        }
      }
    }

    // Salvage Drop Canister pickup
    for (let d = 0; d < state.salvageDrops.length; d++) {
      const drop = state.salvageDrops[d];
      if (!drop.alive) continue;
      const dist = Math.hypot(drop.pos[0] - p.pos[0], drop.pos[1] - p.pos[1], drop.pos[2] - p.pos[2]);
      if (dist <= 10.0) {
        drop.alive = false;
        p.carriedSalvage += drop.value;
        pushEvent(state, {
          kind: 'salvage_pickup',
          audio: true,
          dropId: drop.id,
          pos: [...drop.pos],
          value: drop.value,
          playerId: p.id,
        });
      }
    }

    // Depth-Tier & v3.0 Cursed Relic pickup (HARD GUARD: Escort AI wingmen NEVER steal relics!)
    if (!escortWingman) {
      for (let r = 0; r < state.depthRelics.length; r++) {
        const relic = state.depthRelics[r];
        if (!relic || relic.collected) continue;
        const dist = Math.hypot(relic.pos[0] - p.pos[0], relic.pos[1] - p.pos[1], relic.pos[2] - p.pos[2]);
        if (dist <= 9.5) {
          relic.collected = true;
          const shelfRelicMult = state.v3Tier?.relicBonusMult || 1.0;
          const val =
            relic.tierId === 'abyssal_heart' || relic.tierId === 'hadal_singularity'
              ? computeCursedRelicSalvageValue(relic.tierId, { escalationStage: state.escalation?.stage || 1, shelfRelicMult, augMods })
              : Math.round(computeRelicSalvageValue(relic.tierId, state.escalation?.stage || 1, augMods) * shelfRelicMult);
          p.carriedSalvage += val;
          const postCurse = attachCursedRelicToPlayer(p, { ...relic, value: val });
          state.stats.relicsCollectedCount = (state.stats.relicsCollectedCount || 0) + 1;
          if (
            state.v4Campaign &&
            (relic.tierId === 'hadal_artifact' || relic.cursedTierId === 'hadal_singularity' || relic.cursedTierId === 'abyssal_heart')
          ) {
            state.v4Campaign.hadalRelicSecured = true;
          }
          addOverdriveCharge(p, 12, augMods);
          emitAcoustic(state, {
            type: 'cursed_relic_beacon',
            origin: relic.pos,
            radiusM: Math.round(340 * postCurse.acousticHeatMult),
            sourceTeam: p.team,
            sourceId: p.id,
            strength: postCurse.acousticHeatMult,
          });
          pushEvent(state, {
            kind: 'relic_collected',
            type: 'relic_collected',
            audio: true,
            playerId: p.id,
            team: p.team,
            relicId: relic.id,
            tierId: relic.tierId,
            multiplier: relic.multiplier,
            value: val,
            cursed: postCurse.isCursed,
            curseStacks: postCurse.curseStacks,
            acousticHeatMult: postCurse.acousticHeatMult,
            pos: [...relic.pos],
          });
          maybeTriggerAugmentDraft(state, p);
        }
      }
    }

    // Physical Dive-Bell Extraction Gate interaction (HARD GUARD: Escort AI may only vote on an active human vote!)
    if (control.diveBellAction) {
      if (!escortWingman || nearBell?.bell?.status === 'voting') {
        interactDiveBellGate(state, p.id, control.diveBellAction);
      }
    } else if (!escortWingman && control.interactBeacon && nearBell?.inRange) {
      const busyWithVaultOrExt =
        state.salvageVaults.some((v) => !v.claimed && Math.hypot(v.pos[0] - p.pos[0], v.pos[1] - p.pos[1], v.pos[2] - p.pos[2]) < 24.0) ||
        state.extractions.some((ex) => ex.status === 'idle' && (p.carriedSalvage || 0) > 0 && Math.hypot(ex.pos[0] - p.pos[0], ex.pos[1] - p.pos[1], ex.pos[2] - p.pos[2]) <= (ex.radiusM || 22.0));
      if (!busyWithVaultOrExt) {
        const bellAction = state.v4Campaign?.extractionUnlocked ? 'bank' : 'auto';
        interactDiveBellGate(state, p.id, bellAction);
      }
    }

    // Physical Wreck SOS Beacon scanning (HARD GUARD: Escort AI wingmen NEVER scan story/SOS beacons!)
    if (!escortWingman) {
      for (let s = 0; s < state.sosBeacons.length; s++) {
        const sb = state.sosBeacons[s];
        if (!sb || sb.scanned) continue;
        const dist = Math.hypot(sb.pos[0] - p.pos[0], sb.pos[1] - p.pos[1], sb.pos[2] - p.pos[2]);
        if (dist <= (sb.radiusM || SOS_SCAN_RADIUS_M) && (control.interactBeacon || control.fireSonar || dist <= 14.0)) {
          const scanRate = control.interactBeacon ? 2.0 : 1.0;
          sb.scanProgress = clamp((sb.scanProgress || 0) + (dt / SOS_SCAN_DURATION_SEC) * scanRate, 0, 1);
          if (sb.scanProgress >= 1.0) {
            sb.scanned = true;
            state.stats.sosScannedCount = (state.stats.sosScannedCount || 0) + 1;
            unlockCodexEntry(state, sb.codexId);
            pushEvent(state, {
              kind: 'sos_scanned',
              type: 'sos_scanned',
              audio: true,
              playerId: p.id,
              beaconId: sb.id,
              codexId: sb.codexId,
              pos: [...sb.pos],
            });
          }
        }
      }
    }
  }

  // 1b. Surface Lift-Bag Extraction Holdouts (35s via interactBeacon, 1.25x cargo multiplier)
  for (let i = 0; i < state.extractions.length; i++) {
    const ex = state.extractions[i];
    if (ex.status === 'cooldown') {
      ex.cooldownSec = Math.max(0, (ex.cooldownSec || 0) - dt);
      if (ex.cooldownSec <= 0) {
        ex.status = 'idle';
        ex.progressSec = 0;
      }
      continue;
    }

    if (ex.status === 'idle') {
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive || (pl.carriedSalvage || 0) <= 0 || isEscortAIWingman(pl, state)) continue;
        const ctrl = resolvedControls.get(pl.id);
        if (!ctrl?.interactBeacon) continue;
        const d = Math.hypot(pl.pos[0] - ex.pos[0], pl.pos[1] - ex.pos[1], pl.pos[2] - ex.pos[2]);
        if (d <= (ex.radiusM || 22.0)) {
          ex.status = 'active';
          ex.ownerTeam = pl.team;
          ex.ownerId = pl.id;
          ex.progressSec = 0;
          ex.lastPingStep = 0;
          ex.ambush50Spawned = false;
          ex.ambush70Spawned = false;
          emitAcoustic(state, {
            type: 'salvage_winch',
            origin: ex.pos,
            radiusM: 640,
            sourceTeam: pl.team,
            sourceId: pl.id,
            strength: 1.5,
          });
          pushEvent(state, {
            kind: 'extraction_started',
            audio: true,
            zoneId: ex.id,
            pos: [...ex.pos],
            team: pl.team,
            durationSec: ex.durationSec,
          });
          pushEvent(state, {
            kind: 'extraction_winch',
            audio: true,
            zoneId: ex.id,
            pos: [...ex.pos],
            team: pl.team,
            progressSec: 0,
            durationSec: ex.durationSec,
          });
          break;
        }
      }
    } else if (ex.status === 'active') {
      const defenders = [];
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive || pl.team !== ex.ownerTeam) continue;
        const d = Math.hypot(pl.pos[0] - ex.pos[0], pl.pos[1] - ex.pos[1], pl.pos[2] - ex.pos[2]);
        if (d <= (ex.radiusM || 22.0) + 10.0) defenders.push(pl);
      }

      if (defenders.length > 0) {
        ex.progressSec += dt;
        const ratio = ex.progressSec / (ex.durationSec || EXTRACTION_WINCH_SEC);
        const pingStep = Math.floor(ratio * 5);
        if (pingStep > (ex.lastPingStep || 0)) {
          ex.lastPingStep = pingStep;
          emitAcoustic(state, {
            type: 'salvage_winch',
            origin: ex.pos,
            radiusM: 640,
            sourceTeam: ex.ownerTeam,
            sourceId: ex.ownerId,
            strength: 1.5,
          });
          pushEvent(state, {
            kind: 'extraction_winch',
            audio: true,
            zoneId: ex.id,
            pos: [...ex.pos],
            team: ex.ownerTeam,
            progressSec: ex.progressSec,
            durationSec: ex.durationSec,
          });
        }
        if (ratio >= 0.35 && !ex.ambush50Spawned) {
          ex.ambush50Spawned = true;
          spawnAmbushWave(state, ex.pos, 2, false);
        }
        if (ratio >= 0.70 && !ex.ambush70Spawned) {
          ex.ambush70Spawned = true;
          spawnAmbushWave(state, ex.pos, 2, true);
        }

        if (ex.progressSec >= (ex.durationSec || EXTRACTION_WINCH_SEC)) {
          let totalCargo = 0;
          let maxAugExtractBonus = 0;
          let maxPrestigeBonus = 0;
          for (let k = 0; k < defenders.length; k++) {
            totalCargo += defenders[k].carriedSalvage || 0;
            defenders[k].carriedSalvage = 0;
            clearPlayerCursedRelics(defenders[k]);
            const dMods = computePlayerAugmentModifiers(defenders[k]);
            if (dMods.extractionMultBonus > maxAugExtractBonus) maxAugExtractBonus = dMods.extractionMultBonus;
            const prb = (defenders[k].prestigeRank || 0) * 0.10;
            if (prb > maxPrestigeBonus) maxPrestigeBonus = prb;
          }
          const banked = Math.round(totalCargo * (1.25 + maxAugExtractBonus) * (1.0 + maxPrestigeBonus));
          state.teamScores[ex.ownerTeam] = (state.teamScores[ex.ownerTeam] || 0) + banked;
          state.stats.extractionsCount++;
          const finishedTeam = ex.ownerTeam;
          const finishedOwner = ex.ownerId;
          ex.status = 'cooldown';
          ex.cooldownSec = 18.0;
          ex.progressSec = 0;
          ex.ownerTeam = null;
          ex.ownerId = null;
          pushEvent(state, {
            kind: 'extraction_complete',
            audio: true,
            zoneId: ex.id,
            pos: [...ex.pos],
            team: finishedTeam,
            bankedSalvage: banked,
            playerId: finishedOwner,
          });
        }
      } else {
        ex.progressSec = Math.max(0, ex.progressSec - dt * 0.35);
        if (ex.progressSec <= 0) {
          ex.status = 'idle';
          ex.ownerTeam = null;
          ex.ownerId = null;
        }
      }
    }
  }

  // 1b2. v3.0 Physical Dive-Bell Extraction Gates (Bank 28s holdout vs Descend escalation)
  stepDiveBellGates(state, dt);

  // 1b2b. v16 Caves & Mineral Mining + Abyssal Megafauna
  stepV16CavesAndMining(state, dt, resolvedControls);
  stepV16AbyssalFauna(state, dt, state.v16Colliders || state.landmarkColliders);

  // 1b3. v4.0 Multi-Stage Expedition Campaign progression (ONLY in legacy Operations mode, never split-brain in Open World)
  if (!state.v8Campaign?.active) {
    stepExpeditionCampaign(state, dt, resolvedControls);
  }

  // 1c. Step Acoustic Decoys & Salvage Drop lifetimes
  const liveDecoys = [];
  for (let i = 0; i < state.decoys.length; i++) {
    const dec = state.decoys[i];
    dec.age += dt;
    if (dec.alive && dec.age < dec.maxAge) {
      liveDecoys.push(dec);
    } else {
      dec.alive = false;
    }
  }
  state.decoys = liveDecoys;

  const liveDrops = [];
  for (let i = 0; i < state.salvageDrops.length; i++) {
    const dr = state.salvageDrops[i];
    dr.age += dt;
    if (dr.alive && dr.age < dr.maxAge) liveDrops.push(dr);
  }
  state.salvageDrops = liveDrops;

  // Step active Quick-Pings & thrown unstable reactor canisters
  const livePings = [];
  for (let i = 0; i < state.activePings.length; i++) {
    const pg = state.activePings[i];
    pg.age = (pg.age || 0) + dt;
    if (pg.age < (pg.maxAge || 14.0)) livePings.push(pg);
  }
  state.activePings = livePings;

  for (let i = 0; i < state.towableCanisters.length; i++) {
    const can = state.towableCanisters[i];
    if (!can || !can.alive || !can.thrown) continue;
    const owner = state.players.find((pl) => pl.id === can.thrownById);
    const stepRes = stepTowedPayload(can, null, null, dt);
    let impactHit = stepRes.detonated;
    if (!impactHit) {
      for (let eIdx = 0; eIdx < state.enemies.length; eIdx++) {
        const en = state.enemies[eIdx];
        if (!en.alive) continue;
        const d = Math.hypot(en.pos[0] - can.pos[0], en.pos[1] - can.pos[1], en.pos[2] - can.pos[2]);
        if (d <= (en.radiusM || 2.5) + (can.radiusM || 2.2) + 1.5) {
          impactHit = true;
          break;
        }
      }
    }
    if (impactHit) {
      detonateCanister(state, can, can.thrownById || 'canister', owner?.team || 'alpha');
    }
  }

  // 1d. Step Tethered Magnetic Sea-Mines (proximity arming + chain-reaction detonation)
  for (let i = 0; i < state.seaMines.length; i++) {
    const mine = state.seaMines[i];
    if (!mine.alive) continue;
    if (!mine.triggered) {
      const trigR = mine.triggerRadiusM || 10.5;
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive) continue;
        // Skip proximity arming against a Goliath actively towing this mine
        if (pl.tether && pl.tether.targetType === 'mine' && pl.tether.targetId === mine.id) continue;
        const d = Math.hypot(pl.pos[0] - mine.pos[0], pl.pos[1] - mine.pos[1], pl.pos[2] - mine.pos[2]);
        if (d <= trigR) {
          mine.triggered = true;
          break;
        }
      }
      if (!mine.triggered) {
        for (let j = 0; j < state.enemies.length; j++) {
          const en = state.enemies[j];
          if (!en.alive) continue;
          const d = Math.hypot(en.pos[0] - mine.pos[0], en.pos[1] - mine.pos[1], en.pos[2] - mine.pos[2]);
          if (d <= trigR * 0.8) {
            mine.triggered = true;
            break;
          }
        }
      }
    }
    if (mine.triggered) {
      mine.armedTimer = (mine.armedTimer || 0) + dt;
      if (mine.armedTimer >= 0.85) {
        detonateSeaMine(state, mine, 'proximity', 'wild');
      }
    }
  }

  // 2. Step all underwater enemies, v3 Acoustic Pack-Tactics & Elite Mutators, Burn DoT, Shield-Tender DR, Charybdis & Kraken-Core
  for (let i = 0; i < state.enemies.length; i++) {
    state.enemies[i].shieldTenderBuffDR = 0;
    state.enemies[i].shieldTenderId = null;
  }
  stepAcousticPackCoordinator(state, dt);
  if (!state._enemyColScratch) state._enemyColScratch = [];
  const enemyCols = state._enemyColScratch;
  enemyCols.length = 0;
  for (let ci = 0; ci < state.landmarkColliders.length; ci++) enemyCols.push(state.landmarkColliders[ci]);
  if (Array.isArray(state.v16Colliders)) {
    for (let ci = 0; ci < state.v16Colliders.length; ci++) enemyCols.push(state.v16Colliders[ci]);
  }
  if (!state._perEnemyColScratch) state._perEnemyColScratch = [];
  const perEnemyCols = state._perEnemyColScratch;
  const isOpenWorld = Boolean(state.v8Campaign?.active);
  const pendingBossEvents = [];
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) {
      e._deadAge = (e._deadAge || 0) + dt;
      continue;
    }
    if (e.burnTimer > 0) {
      e.hp -= (e.burnDps || 22) * dt;
      if (e.hp <= 0) {
        e.hp = 0;
        e.alive = false;
        handleEnemyKilled(state, e, e.burnAttackerId, e.burnAttackerTeam || 'alpha');
        continue;
      }
    }

    // Squad Cross-Tether continuous stagger buildup when 2+ teammates tether same target
    if (e.alive && e.staggerTimer <= 0) {
      const ct = computeCrossTetherBonus(state.players, e.id);
      if (ct.active) {
        e.resonance = clamp((e.resonance || 0) + ct.bonusResonancePerSec * dt, 0, e.maxResonance || 100);
        if (e.resonance >= (e.maxResonance || 100)) {
          e.staggerTimer = 3.5;
          e.resonance = 0;
          state.stats.staggerBreaksCount++;
        }
      }
    }

    perEnemyCols.length = 0;
    const ex = e.pos[0], ez = e.pos[2];
    for (let ci = 0; ci < enemyCols.length; ci++) {
      const col = enemyCols[ci];
      const cx = col.x ?? col.pos?.[0] ?? 0;
      const cz = col.z ?? col.pos?.[2] ?? 0;
      const span = 85 + (col.lengthM ? col.lengthM * 0.5 : 0) + (col.hz || col.outerHalfW || col.r || col.radiusM || 0);
      const dx = cx - ex, dz = cz - ez;
      if (dx * dx + dz * dz <= span * span) perEnemyCols.push(col);
    }

    stepEnemyAI(
      e,
      state.players,
      state.seed,
      dt,
      (enemy, dir, pType, tType) => spawnEnemyProjectile(state, enemy, dir, pType, tType),
      (ac) => emitAcoustic(state, ac),
      {
        decoys: state.decoys,
        allEnemies: state.enemies,
        operationId: state.operationId,
        campaignStageIndex: state.v4Campaign?.stageIndex || 0,
        windupTelegraphs: true,
        tokenPool: state.tokenPool,
        siltClouds: state.v5Events?.siltClouds,
        colliders: perEnemyCols,
        openWorldExplorer: isOpenWorld,
        seed: state.seed,
        rng: state._rng,
        dryDockSafeZone: state.v8Campaign?.active ? { x: 14, z: 0, radiusM: 90 } : null,
        onBossEvent: (evt) => pendingBossEvents.push(evt),
        onLeechDrain: ({ enemy, target, capDrain, hpDamage }) => {
          if (!target || !target.alive) return;
          const tMods = computePlayerAugmentModifiers(target);
          if (target.parryBuffer && (target.parryBuffer.isActive || target.parryBuffer.isWardGrace)) {
            const pRes = target.parryBuffer.evaluateIncoming({ telegraphType: 'parryable', damage: 40, isDrain: true, augMods: tMods });
            enemy.hp = 0;
            enemy.alive = false;
            enemy.latchedTargetId = null;
            handleEnemyKilled(state, enemy, target.id, target.team);
            if (pRes.parried) {
              applyParrySuccessRewards(state, target, enemy, pRes, tMods, { instantReflect: false });
            }
            return;
          }
          target.capacitor = Math.max(0, (target.capacitor || 0) - capDrain);
          target.hp -= hpDamage;
          if (hpDamage > 0) pushEvent(state, { kind: 'player_damaged', audio: false, playerId: target.id, damage: hpDamage, attackerId: enemy.id, pos: [...target.pos] });
          if (target.hp <= 0) {
            handlePlayerDowned(state, target, enemy.id, 'wild');
          }
        },
        onEnemyRamHit: ({ enemy, target, telegraphType }) => {
          if (!target || !target.alive) return;
          const tMods = computePlayerAugmentModifiers(target);
          const ramRes = applyCombatHit(target, {
            rawDamage: 48 * (enemy.damageMult || 1),
            resonanceImpact: 24,
            attackerTeam: 'wild',
            attackerId: enemy.id,
            telegraphType: telegraphType || 'parryable',
            augMods: tMods,
          });
          if (ramRes.parried && ramRes.parryResult) {
            enemy.ramActiveTimer = 0;
            enemy.ramCooldown = 6.0;
            enemy.vel[0] *= -0.7;
            enemy.vel[2] *= -0.7;
            applyParrySuccessRewards(state, target, enemy, ramRes.parryResult, tMods, { instantReflect: true });
          } else {
            if (ramRes.applied && ramRes.damage > 0) pushEvent(state, { kind: 'player_damaged', audio: false, playerId: target.id, damage: ramRes.damage, attackerId: enemy.id, pos: [...target.pos] });
            if (ramRes.killed && target.kind === 'player') {
              handlePlayerDowned(state, target, enemy.id, 'wild');
            }
          }
        },
      }
    );

    // Charybdis Phase 2+ Maelstrom Vortex pull (countered by terrain harpoon anchor OR 85% resisted by Mag-Lock!)
    if (e.alive && e.archetype === 'charybdis_leviathan' && e.vortexTimer > 0) {
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive) continue;
        // Anchoring a harpoon to terrain/basalt arch counters the maelstrom pull!
        if (pl.tether && pl.tether.active && pl.tether.targetType === 'terrain') continue;
        const dx = e.pos[0] - pl.pos[0];
        const dy = e.pos[1] - pl.pos[1];
        const dz = e.pos[2] - pl.pos[2];
        const d = Math.hypot(dx, dy, dz) || 1;
        if (d < 125) {
          const pMods = computePlayerAugmentModifiers(pl);
          const resist = pl.magLocked ? MAG_LOCK_CURRENT_RESIST : (pMods.currentResistBonus || 0);
          const pullAcc = 24.0 * clamp(1.0 - d / 135, 0.2, 1.0) * (1.0 - resist);
          pl.vel[0] += (dx / d) * pullAcc * dt;
          pl.vel[1] += (dy / d) * pullAcc * 0.5 * dt;
          pl.vel[2] += (dz / d) * pullAcc * dt;
        }
      }
    }

    // Charybdis telegraphed charge bite/ram contact hitbox
    if (e.alive && e.archetype === 'charybdis_leviathan') {
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive) continue;
        const bite = checkCharybdisChargeBite(e, pl, dt);
        if (bite) {
          const tMods = computePlayerAugmentModifiers(pl);
          const bRes = applyCombatHit(pl, {
            rawDamage: bite.damage * (e.damageMult || 1),
            resonanceImpact: bite.resonance,
            attackerTeam: 'wild',
            attackerId: e.id,
            hitDir: bite.hitDir,
            telegraphType: bite.telegraphType,
            augMods: tMods,
          });
          if (bRes.parried && bRes.parryResult) {
            applyParrySuccessRewards(state, pl, e, bRes.parryResult, tMods, { instantReflect: true });
          } else {
            if (bRes.applied && bRes.damage > 0) pushEvent(state, { kind: 'player_damaged', audio: false, playerId: pl.id, damage: bRes.damage, attackerId: e.id, pos: [...pl.pos] });
            pl.vel[0] += bite.hitDir[0] * bite.knockback;
            pl.vel[1] += bite.hitDir[1] * bite.knockback * 0.5;
            pl.vel[2] += bite.hitDir[2] * bite.knockback;
            if (bRes.killed) handlePlayerDowned(state, pl, e.id, 'wild');
          }
        }
      }
    }

    // AEGIS KRAKEN-CORE Phase 2+ rotating crimson UNBLOCKABLE Containment Laser Grid (Phase 3 vertical tilt!)
    if (e.alive && e.archetype === 'kraken_core' && e.laserActiveTimer > 0) {
      for (let j = 0; j < state.players.length; j++) {
        const pl = state.players[j];
        if (!pl.alive) continue;
        if (checkKrakenTiltedLaserHit(e, pl.pos, pl.radiusM || 1.65)) {
          const lRes = applyCombatHit(pl, {
            rawDamage: 72 * dt * (e.damageMult || 1),
            resonanceImpact: 14 * dt,
            attackerTeam: 'wild',
            attackerId: e.id,
            telegraphType: 'unblockable',
          });
          if (lRes.applied && lRes.damage > 0) pushEvent(state, { kind: 'player_damaged', audio: false, playerId: pl.id, damage: lRes.damage, attackerId: e.id, pos: [...pl.pos] });
          if (lRes.killed) {
            handlePlayerDowned(state, pl, e.id, 'wild');
          }
        }
      }
    }
  }

  // Handle Charybdis & Kraken-Core phase/escort/mine-volley events
  for (let i = 0; i < pendingBossEvents.length; i++) {
    const be = pendingBossEvents[i];
    if (be.kind === 'leviathan_vortex') {
      pushEvent(state, {
        kind: 'leviathan_vortex',
        audio: true,
        enemyId: be.enemy.id,
        pos: [...be.enemy.pos],
        durationSec: be.durationSec || 5.0,
      });
    } else if (be.kind === 'leviathan_phase_3') {
      pushEvent(state, {
        kind: 'leviathan_phase_3',
        audio: true,
        enemyId: be.enemy.id,
        pos: [...be.enemy.pos],
      });
      spawnAmbushWave(state, be.enemy.pos, 2, true);
    } else if (be.kind === 'kraken_phase') {
      pushEvent(state, {
        kind: 'kraken_phase',
        type: 'kraken_phase',
        audio: true,
        enemyId: be.enemy.id,
        phase: be.phase,
        prevPhase: be.prevPhase,
        pos: [...be.enemy.pos],
      });
    } else if (be.kind === 'kraken_spawn_escorts') {
      const cnt = be.count || 2;
      for (let k = 0; k < cnt; k++) {
        const ang = (k / cnt) * Math.PI * 2 + 0.4;
        const ex = be.enemy.pos[0] + Math.cos(ang) * 24;
        const ez = be.enemy.pos[2] + Math.sin(ang) * 24;
        state.enemies.push(
          createEnemyEntity(`kraken_add_${state.nextEntityId++}`, be.archetype || 'leech_swarmer', [ex, be.enemy.pos[1] + 4, ez], state._rng)
        );
      }
    } else if (be.kind === 'kraken_mine_volley') {
      const cnt = be.count || 4;
      for (let k = 0; k < cnt; k++) {
        const ang = (k / cnt) * Math.PI * 2 + (be.enemy.laserAngle || 0);
        const mx = be.enemy.pos[0] + Math.cos(ang) * 26;
        const mz = be.enemy.pos[2] + Math.sin(ang) * 26;
        state.seaMines.push({
          id: `kraken_mine_${state.nextEntityId++}`,
          pos: [mx, be.enemy.pos[1], mz],
          radiusM: 2.2,
          triggerRadiusM: 10.5,
          blastRadiusM: 20.0,
          damage: 210,
          resonance: 75,
          armedTimer: 0,
          triggered: false,
          alive: true,
        });
      }
    } else if (be.kind === 'pylon_shattered') {
      pushEvent(state, {
        kind: 'pylon_shattered',
        type: 'pylon_shattered',
        audio: true,
        enemyId: be.enemy.id,
        pos: [...be.enemy.pos],
      });
    }
  }

  // 3. Step projectiles with swept-segment CCD, Hydro-Graze, gravity mortars, splash, and Charybdis multi-segment hitboxes
  const survivingProjectiles = [];
  for (let i = 0; i < state.projectiles.length; i++) {
    const pr = state.projectiles[i];
    pr.age += dt;
    if (pr.age >= pr.maxAge) continue;

    pr.prevPos[0] = pr.pos[0];
    pr.prevPos[1] = pr.pos[1];
    pr.prevPos[2] = pr.pos[2];

    // Underwater drag, sink gravity, 2-stage torpedo cold-launch -> ignition & acoustic homing
    const prTargets = pr.team === 'wild' ? state.players : [...state.enemies, ...state.players];
    const projPhys = stepProjectileUnderwaterPhysics(pr, dt, prTargets);
    if (projPhys.ignitedNow) {
      pushEvent(state, { kind: 'torpedo_ignite', audio: true, type: pr.type, pos: [...pr.pos], ownerId: pr.ownerId });
    }

    // Ballistic Cover Check: destructible coral pillars (silt stealth clouds!), reactor cores, solid landmarks
    if (pr.type !== 'harpoon') {
      const coverHit = checkProjectileCoverHit(state, pr);
      if (coverHit?.blocked) {
        pushEvent(state, { kind: 'impact', audio: true, type: pr.type, pos: coverHit.pos, damage: 0, coverKind: coverHit.kind });
        continue;
      }
    }

    // Seabed hit check (harpoons latch onto terrain; mortars/torpedoes detonate AoE splash!)
    if (pr._groundY === undefined || pr.pos[1] < pr._groundY + 14.0 || (state.tick & 3) === 0) {
      pr._groundY = sampleSeabedHeight(pr.pos[0], pr.pos[2], state.seed);
    }
    const groundY = pr._groundY;
    if (pr.pos[1] <= groundY) {
      if (pr.type === 'harpoon') {
        const owner = state.players.find((pl) => pl.id === pr.ownerId);
        if (owner && owner.alive) {
          const restLen = Math.hypot(pr.pos[0] - owner.pos[0], pr.pos[1] - owner.pos[1], pr.pos[2] - owner.pos[2]);
          owner.tether = {
            active: true,
            targetType: 'terrain',
            targetId: null,
            anchorPos: [pr.pos[0], groundY + 0.5, pr.pos[2]],
            restLength: clamp(restLen, 8, HARPOON_MAX_RANGE_M),
            reeling: false,
            age: 0,
          };
          pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, pos: [...owner.tether.anchorPos] });
        }
      } else {
        const impactPos = [pr.pos[0], groundY + 0.4, pr.pos[2]];
        if (pr.splashRadiusM > 0) {
          const splashCandidates = pr.team === 'wild' ? state.players : [...state.enemies, ...(state.mode === 'pvpve_2v2' ? state.players : [])];
          const hits = applySplashDamage(impactPos, pr.splashRadiusM, splashCandidates, {
            rawDamage: pr.damage,
            resonanceImpact: pr.resonance,
            attackerTeam: pr.team,
            attackerId: pr.ownerId,
            isTorpedo: true,
            pierceShieldFactor: pr.pierceShieldFactor || 0,
            getFrontShield: (t) => (t.archetype === 'dredge_walker' ? ENEMY_ARCHETYPES.dredge_walker.frontShieldReduction : 0),
          });
          for (let h = 0; h < hits.length; h++) {
            applyPostHitEffects(state, hits[h].target, pr, hits[h].result);
          }
        }
        pushEvent(state, { kind: 'impact', audio: true, type: pr.type, pos: impactPos, damage: 0 });
      }
      continue;
    }

    // Shootable / Towable Sea-Mine hit check
    let hitMine = null;
    for (let m = 0; m < state.seaMines.length; m++) {
      const mine = state.seaMines[m];
      if (!mine.alive) continue;
      if (segmentSphereHit(pr.prevPos, pr.pos, mine.pos, (mine.radiusM || 2.0) + pr.radius) >= 0) {
        hitMine = mine;
        break;
      }
    }
    if (hitMine) {
      if (pr.type === 'harpoon' && (pr.harpoonKind === 'tow' || pr.harpoonKind === 'anchor' || pr.harpoonKind === 'slingshot')) {
        const owner = state.players.find((pl) => pl.id === pr.ownerId);
        if (owner && owner.alive) {
          owner.tether = {
            active: true,
            targetType: 'mine',
            targetId: hitMine.id,
            anchorPos: [...hitMine.pos],
            restLength: 14,
            reeling: false,
            age: 0,
          };
          pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, targetId: hitMine.id, pos: [...hitMine.pos] });
          continue;
        }
      }
      detonateSeaMine(state, hitMine, pr.ownerId, pr.team);
      continue;
    }

    // Towable unstable reactor canister harpoon latch / shoot detonation
    let hitCanister = null;
    for (let k = 0; k < state.towableCanisters.length; k++) {
      const can = state.towableCanisters[k];
      if (!can.alive) continue;
      if (segmentSphereHit(pr.prevPos, pr.pos, can.pos, (can.radiusM || 2.2) + pr.radius) >= 0) {
        hitCanister = can;
        break;
      }
    }
    if (hitCanister) {
      if (pr.type === 'harpoon') {
        const owner = state.players.find((pl) => pl.id === pr.ownerId);
        if (owner && owner.alive) {
          hitCanister.towedById = owner.id;
          owner.tether = {
            active: true,
            targetType: 'canister',
            targetId: hitCanister.id,
            anchorPos: [...hitCanister.pos],
            restLength: 12,
            reeling: false,
            age: 0,
          };
          pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, targetId: hitCanister.id, pos: [...hitCanister.pos] });
          continue;
        }
      }
      detonateCanister(state, hitCanister, pr.ownerId, pr.team);
      continue;
    }

    // Harpoon latch onto v5 dynamic unstable Reactor Cores
    if (pr.type === 'harpoon' && Array.isArray(state.v5Events?.reactorCores)) {
      let hitRc = null;
      for (let k = 0; k < state.v5Events.reactorCores.length; k++) {
        const rc = state.v5Events.reactorCores[k];
        if (!rc || !rc.alive || !rc.pos) continue;
        if (segmentSphereHit(pr.prevPos, pr.pos, rc.pos, (rc.radiusM || 2.1) + pr.radius) >= 0) {
          hitRc = rc;
          break;
        }
      }
      if (hitRc) {
        const owner = state.players.find((pl) => pl.id === pr.ownerId);
        if (owner && owner.alive) {
          hitRc.towedByPlayerId = owner.id;
          owner.tether = {
            active: true,
            targetType: 'reactor_core',
            targetId: hitRc.id,
            anchorPos: [...hitRc.pos],
            restLength: 12,
            reeling: false,
            age: 0,
          };
          pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, targetId: hitRc.id, pos: [...hitRc.pos] });
          continue;
        }
      }
    }

    // Swept CCD hit check against valid targets (zero-GC candidate iteration + hitbox asymmetry)
    let hitEntity = null;
    let hitSegIndex = -1;
    let hitWeakNode = null;
    const isWildProj = pr.team === 'wild';
    const checkPlayers = isWildProj || state.mode === 'pvpve_2v2';
    const totalCandCount = isWildProj
      ? state.players.length
      : state.enemies.length + (checkPlayers ? state.players.length : 0);

    for (let c = 0; c < totalCandCount; c++) {
      const target = isWildProj
        ? state.players[c]
        : c < state.enemies.length
          ? state.enemies[c]
          : state.players[c - state.enemies.length];
      if (!target || !target.alive || target.id === pr.ownerId || target.team === pr.team) continue;

      // Hydro-Graze boost dodge check against hostile projectiles passing within 4.5m!
      if (target.kind === 'player' && target.grazeWindowTimer > 0 && pr.team !== target.team) {
        const grazeDistSq = closestPointToSegmentDistSq(pr.prevPos, pr.pos, target.pos);
        const grazeOuterR = target.radiusM + HYDRO_GRAZE_RADIUS_M;
        if (grazeDistSq <= grazeOuterR * grazeOuterR) {
          if (!pr._grazedBy) pr._grazedBy = new Set();
          if (!pr._grazedBy.has(target.id)) {
            pr._grazedBy.add(target.id);
            const tSpec = MECH_FRAMES[target.frameId] || MECH_FRAMES.breaker;
            const tMods = computePlayerAugmentModifiers(target);
            target.capacitor = clamp(target.capacitor + HYDRO_GRAZE_CAPACITOR_BONUS, 0, tSpec.maxCapacitor + tMods.maxCapBonus);
            addOverdriveCharge(target, 14, tMods);
            if (pr.targetId === target.id) pr.targetId = null; // break homing lock!
            state.stats.hydroGrazesCount++;
            pushEvent(state, {
              kind: 'hydro_graze',
              audio: true,
              playerId: target.id,
              pos: [...target.pos],
              capacitorBonus: HYDRO_GRAZE_CAPACITOR_BONUS,
            });
          }
          // Perfect Hydro-Graze evades the projectile cleanly during the active boost window
          continue;
        }
      }

      // Check Charybdis Leviathan multi-segment spine & weak-point nodes (closest hit along ray, prioritizing weak nodes)
      if (target.archetype === 'charybdis_leviathan' && Array.isArray(target.segments) && target.segments.length > 1) {
        let bestT = segmentSphereHit(pr.prevPos, pr.pos, target.pos, target.radiusM + pr.radius);
        let bestSeg = bestT >= 0 ? 0 : -1;
        let bestNode = null;
        for (let s = 1; s < target.segments.length; s++) {
          const segPos = target.segments[s];
          const wn = Array.isArray(target.weakNodes) ? target.weakNodes.find((n) => n.alive && n.segIndex === s) : null;
          const segT = segmentSphereHit(pr.prevPos, pr.pos, segPos, (wn ? 5.0 : 4.6) + pr.radius);
          if (segT >= 0 && (bestT < 0 || segT < bestT || (wn && !bestNode && segT <= bestT + 0.2))) {
            bestT = segT;
            bestSeg = s;
            bestNode = wn || null;
          }
        }
        if (bestSeg >= 0) {
          hitEntity = target;
          hitSegIndex = bestSeg;
          hitWeakNode = bestNode;
          break;
        }
        continue;
      }

      // Check Kraken-Core orbiting Thermal Cooling Pylons before main core sphere
      if (target.archetype === 'kraken_core' && Array.isArray(target.coolingPylons)) {
        let hitPylon = null;
        for (let pyIdx = 0; pyIdx < target.coolingPylons.length; pyIdx++) {
          const py = target.coolingPylons[pyIdx];
          if (!py.alive) continue;
          if (segmentSphereHit(pr.prevPos, pr.pos, py.pos, (py.radiusM || 2.8) + pr.radius) >= 0) {
            hitPylon = py;
            break;
          }
        }
        if (hitPylon) {
          hitEntity = target;
          hitSegIndex = hitPylon.idx;
          hitWeakNode = hitPylon;
          break;
        }
      }

      // Check primary sphere with AAA hitbox asymmetry (player hurtbox 0.85x, player shot 1.15x)
      const effTargetR = getEffectiveHitRadius(target, pr.team);
      const tHit = segmentSphereHit(pr.prevPos, pr.pos, target.pos, effTargetR + pr.radius);
      if (tHit >= 0) {
        hitEntity = target;
        hitSegIndex = 0;
        break;
      }
    }

    if (!hitEntity && !isWildProj && Array.isArray(state.v16Fauna)) {
      let hitFauna = null;
      for (let fi = 0; fi < state.v16Fauna.length; fi++) {
        const fa = state.v16Fauna[fi];
        if (!fa || !fa.alive) continue;
        if (segmentSphereHit(pr.prevPos, pr.pos, fa.pos, (fa.radiusM || 3.0) + pr.radius) >= 0) {
          hitFauna = fa;
          break;
        }
      }
      if (hitFauna) {
        damageV16Fauna(state, hitFauna, pr.damage, pr.ownerId);
        pushEvent(state, { kind: 'impact', audio: true, type: pr.type, pos: [...pr.pos], targetId: hitFauna.id, attackerId: pr.ownerId, damage: pr.damage });
        continue;
      }
    }

    if (hitEntity) {
      const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      const hitDir = [pr.vel[0] / vLen, pr.vel[1] / vLen, pr.vel[2] / vLen];
      const frontShield =
        hitEntity.archetype === 'dredge_walker'
          ? ENEMY_ARCHETYPES.dredge_walker.frontShieldReduction
          : hitEntity.kind === 'player' && hasMod(hitEntity, 'goliath_aegis_bulwark')
            ? 0.25
            : 0;

      // Weak-point node break processing on Charybdis spine
      let nodeBrokenNow = false;
      if (hitWeakNode && hitWeakNode.alive) {
        hitWeakNode.hp -= pr.damage * 1.35;
        if (hitWeakNode.hp <= 0) {
          hitWeakNode.hp = 0;
          hitWeakNode.alive = false;
          nodeBrokenNow = true;
          if (hitEntity.archetype === 'kraken_core') {
            pushEvent(state, {
              kind: 'pylon_shattered',
              type: 'pylon_shattered',
              audio: true,
              enemyId: hitEntity.id,
              pos: [...hitWeakNode.pos],
            });
          }
        }
      }

      const defAugMods = hitEntity.kind === 'player' ? computePlayerAugmentModifiers(hitEntity) : null;
      const crossTether = computeCrossTetherBonus(state.players, hitEntity.id);
      const res = applyCombatHit(hitEntity, {
        rawDamage: (pr.damage + (nodeBrokenNow ? 180 : 0)) * crossTether.damageMult,
        resonanceImpact: pr.resonance + (nodeBrokenNow ? 95 : 0),
        attackerTeam: pr.team,
        attackerId: pr.ownerId,
        hitDir,
        isHarpoon: pr.type === 'harpoon',
        isTorpedo: pr.type === 'torpedo' || pr.type === 'emp_torpedo' || pr.type === 'depth_mortar',
        frontShieldReduction: frontShield,
        pierceShieldFactor: pr.pierceShieldFactor || 0,
        flankCritMult: (hitWeakNode ? 1.5 : pr.flankCritMult || 1.0) * (pr.weakPointMult || 1.0),
        isWeakNode: !!hitWeakNode,
        telegraphType: pr.telegraphType || 'parryable',
        directCoreBonus: pr.directCoreBonus || 0,
        crossTetherMult: crossTether.staggerMult,
        augMods: defAugMods,
      });

      // Counter-Pulse Hydro-Parry deflection on incoming parryable hostile projectile/beam!
      if (res.parried && res.parryResult && hitEntity.kind === 'player') {
        const attacker =
          state.enemies.find((e) => e.id === pr.ownerId && e.alive) ||
          state.players.find((pl) => pl.id === pr.ownerId && pl.alive);
        const isBeam = pr.type === 'shock_lance' || pr.type === 'kraken_lance';
        applyParrySuccessRewards(state, hitEntity, attacker, res.parryResult, defAugMods, { instantReflect: isBeam });
        if (!isBeam) {
          // Deflect projectile back toward attacker as friendly high-speed counter-bolt!
          let rx = -hitDir[0];
          let ry = -hitDir[1];
          let rz = -hitDir[2];
          if (attacker) {
            const adx = attacker.pos[0] - hitEntity.pos[0];
            const ady = attacker.pos[1] - hitEntity.pos[1];
            const adz = attacker.pos[2] - hitEntity.pos[2];
            const ad = Math.hypot(adx, ady, adz) || 1;
            rx = adx / ad;
            ry = ady / ad;
            rz = adz / ad;
          }
          const spd = Math.max(95, vLen * 1.35);
          pr.ownerId = hitEntity.id;
          pr.team = hitEntity.team;
          pr.vel = [rx * spd, ry * spd, rz * spd];
          pr.damage = res.parryResult.reflectedDamage;
          pr.resonance = res.parryResult.resonanceBurst;
          pr.age = 0;
          pr.maxAge = 2.6;
          pr.deflected = true;
          survivingProjectiles.push(pr);
          continue;
        }
      }

      if (res.applied) {
        applyPostHitEffects(state, hitEntity, pr, res);

        if (nodeBrokenNow && (hitEntity.segments?.[hitWeakNode.segIndex] || hitWeakNode.pos)) {
          const nPos = hitEntity.segments?.[hitWeakNode.segIndex] || hitWeakNode.pos;
          emitAcoustic(state, {
            type: 'breach_rip',
            origin: nPos,
            radiusM: 600,
            sourceTeam: pr.team,
            sourceId: pr.ownerId,
            strength: 1.8,
          });
          pushEvent(state, {
            kind: 'leviathan_node_break',
            audio: true,
            enemyId: hitEntity.id,
            segIndex: hitWeakNode.segIndex,
            pos: [...nPos],
            attackerId: pr.ownerId,
          });
        }

        // Splash damage around direct hit for Torpedoes, EMP Torpedoes, and Mortars
        if (pr.splashRadiusM > 0) {
          let splashList = state.enemies;
          if (isWildProj) {
            splashList = state.players;
          } else if (checkPlayers) {
            _splashTargetBuf.length = 0;
            for (let si = 0; si < state.enemies.length; si++) _splashTargetBuf.push(state.enemies[si]);
            for (let si = 0; si < state.players.length; si++) _splashTargetBuf.push(state.players[si]);
            splashList = _splashTargetBuf;
          }
          const splashHits = applySplashDamage(pr.pos, pr.splashRadiusM, splashList, {
            rawDamage: pr.damage * 0.75,
            resonanceImpact: pr.resonance * 0.75,
            attackerTeam: pr.team,
            attackerId: pr.ownerId,
            excludeId: hitEntity.id,
            isTorpedo: true,
            pierceShieldFactor: pr.pierceShieldFactor || 0,
            getFrontShield: (t) => (t.archetype === 'dredge_walker' ? ENEMY_ARCHETYPES.dredge_walker.frontShieldReduction : 0),
          });
          for (let h = 0; h < splashHits.length; h++) {
            applyPostHitEffects(state, splashHits[h].target, pr, splashHits[h].result);
          }
        }

        // Attach harpoon tether on hit! (Goliath Tow-Harpoon also shatters Dredge-Walker front shield)
        if (pr.type === 'harpoon' && hitEntity.alive) {
          const owner = state.players.find((pl) => pl.id === pr.ownerId);
          if (owner && owner.alive) {
            if (pr.harpoonKind === 'tow' && hitEntity.archetype === 'dredge_walker') {
              hitEntity.shieldBrokenTimer = Math.max(hitEntity.shieldBrokenTimer || 0, 3.5);
            }
            const dist = Math.hypot(hitEntity.pos[0] - owner.pos[0], hitEntity.pos[1] - owner.pos[1], hitEntity.pos[2] - owner.pos[2]);
            owner.tether = {
              active: true,
              targetType: 'entity',
              targetId: hitEntity.id,
              anchorPos: [...hitEntity.pos],
              restLength: clamp(dist, 6, HARPOON_MAX_RANGE_M),
              reeling: hitEntity.staggerTimer > 0 || pr.harpoonKind === 'tow',
              age: 0,
            };
            pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, targetId: hitEntity.id, pos: [...hitEntity.pos] });
          }
        }

        pushEvent(state, {
          kind: 'impact',
          audio: true,
          type: pr.type,
          pos: [...pr.pos],
          targetId: hitEntity.id,
          attackerId: pr.ownerId,
          damage: res.damage,
          directCore: res.directCore,
          flankCrit: res.flankCrit,
          staggeredNow: res.staggeredNow,
          killed: res.killed,
          segIndex: hitSegIndex,
        });
      }
      continue;
    }

    survivingProjectiles.push(pr);
  }
  state.projectiles = survivingProjectiles;

  // Prune decayed non-boss untagged corpses when enemy population exceeds 24
  if (state.enemies.length > 24) {
    let w = 0;
    for (let i = 0; i < state.enemies.length; i++) {
      const en = state.enemies[i];
      const keep = en.alive || (en._deadAge || 0) <= 6.0 || en.campaignTag || en._v14Tag || en.archetype === 'charybdis_leviathan' || en.archetype === 'kraken_core';
      if (keep) state.enemies[w++] = en;
    }
    state.enemies.length = w;
  }

  // 3b. v8.0 Open-World Campaign + v12.0 Side Quests + v13.0 Sovereign Odyssey + Combo/Loot (AFTER combat so kills/hits consume same tick!)
  if (state.v8Campaign?.active) {
    stepOpenWorldCampaign(state);
    stepV12SideQuests(state, state.recentEvents);
    stepV13SovereignCampaign(state, state.recentEvents);
    stepV14EventsAndRift(state, dt, state.recentEvents, { isHumanPlay: Boolean(state.players.some((x) => x && x.isHuman)) });
  }
  if (state.v13Combo) {
    const humanP = state.players.find((x) => x && x.isHuman && x.alive);
    stepComboDecay(state.v13Combo, dt);
    if (humanP) {
      const b13 = humanP._v12Mods?._v13Bonuses || {};
      const evSnap = state.recentEvents.slice();
      for (let i = 0; i < evSnap.length; i++) {
        const ev = evSnap[i];
        if (!ev) continue;
        if (ev.kind === 'parry_success' && ev.playerId === humanP.id) {
          const r = recordStyleAction(state.v13Combo, 'parry', 'PARRY COUNTER');
          if (b13.parryHealBonus > 0) humanP.hp = clamp(humanP.hp + b13.parryHealBonus, 1, humanP.maxHp);
          if (r?.rankUp) pushEvent(state, { kind: 'v13_style_rank_up', grade: r.tier.grade, title: r.tier.title, mult: r.tier.mult, colorHex: r.tier.colorHex });
        } else if (ev.kind === 'breach_rip' && ev.attackerId === humanP.id) {
          const r = recordStyleAction(state.v13Combo, 'breach_rip', 'BREACH RIP');
          if (r?.rankUp) pushEvent(state, { kind: 'v13_style_rank_up', grade: r.tier.grade, title: r.tier.title, mult: r.tier.mult, colorHex: r.tier.colorHex });
        } else if (ev.kind === 'hydro_graze' && ev.playerId === humanP.id) {
          recordStyleAction(state.v13Combo, 'hydro_graze', 'HYDRO-GRAZE');
        } else if (ev.kind === 'steam_vent_flush' && ev.playerId === humanP.id && b13.ventCapRefund > 0) {
          humanP.capacitor = clamp((humanP.capacitor || 0) + b13.ventCapRefund, 0, humanP.maxCapacitor || 100);
        } else if (ev.kind === 'enemy_killed') {
          if (ev.archetype) recordBestiaryKill(state.v13Combo, ev.archetype);
          const act = ev.archetype === 'kraken_core' || ev.archetype === 'charybdis_leviathan' ? 'boss_kill' : ev.isElite ? 'elite_kill' : 'enemy_kill';
          const r = recordStyleAction(state.v13Combo, act, act === 'boss_kill' ? 'APEX SLAIN' : ev.isElite ? 'ELITE DOWN' : 'TAKEDOWN');
          if (r?.callout) pushEvent(state, { kind: 'v13_killstreak', callout: r.callout, streak: r.killStreak, grade: r.tier.grade });
          if (r?.rankUp) pushEvent(state, { kind: 'v13_style_rank_up', grade: r.tier.grade, title: r.tier.title, mult: r.tier.mult, colorHex: r.tier.colorHex });
          if (state.v8Campaign?.active && Array.isArray(ev.pos)) {
            const drop = spawnWorldLootDrop(state.v13Combo, state.v13Skills, {
              pos: ev.pos, seed: (state.seed || 1337) + state.tick,
              sourceKind: act === 'boss_kill' ? 'boss' : ev.isElite ? 'elite' : 'enemy',
              depthM: Math.max(0, -ev.pos[1]), qualityBonus: b13.lootQualityBonus || 0,
            });
            if (drop) pushEvent(state, { kind: 'v13_loot_spawned', drop });
          }
        } else if (ev.kind === 'player_damaged' && ev.playerId === humanP.id && ev.damage >= 18) {
          penalizeComboOnHullHit(state.v13Combo, ev.damage);
        }
      }
      const picked = stepWorldLootPickups(state.v13Combo, humanP.pos, dt, { magnetRadiusM: 18.0 + (b13.lootMagnetM || 0) });
      for (let i = 0; i < picked.length; i++) {
        const d = picked[i];
        const alloyAmt = Math.max(1, Math.round(d.alloy * (1 + (b13.alloyGainMult || 0))));
        if (state.v13Skills) {
          state.v13Skills.refinedAlloy = (state.v13Skills.refinedAlloy || 0) + alloyAmt;
          state.v13Skills.totalLootCollected = (state.v13Skills.totalLootCollected || 0) + 1;
          if (!state.v13Skills.ownedModIds.includes(d.modId)) state.v13Skills.ownedModIds.push(d.modId);
        }
        recordStyleAction(state.v13Combo, 'loot_pickup', d.rarityLabel);
        pushEvent(state, { kind: 'v13_loot_picked', audio: true, drop: d, alloyGained: alloyAmt, pos: [...humanP.pos] });
      }
    }
  }

  // 4. Advance expanding 1,500 m/s acoustic waves
  const activeAcoustics = [];
  for (let i = 0; i < state.acousticEvents.length; i++) {
    const ac = state.acousticEvents[i];
    ac.ageSec += dt;
    ac.currentRadiusM = Math.min(ac.radiusM, ac.ageSec * SPEED_OF_SOUND_WATER);
    if (ac.ageSec < ac.maxAgeSec) activeAcoustics.push(ac);
  }
  state.acousticEvents = activeAcoustics;

  // 5. Push-your-luck Escalation stage + Endless Abyss threat escalation + Victory/Defeat conditions
  if (state.tick === 1 || state.tick % 30 === 0) {
    state.escalation = computeEscalationStage(
      state.teamScores.alpha || 0,
      state.stats.maxDepthReachedM || 0,
      state.timeSec
    );
  }

  if (state.operation?.endless && state.matchStatus === 'active') {
    const expectedTier = 1 + Math.floor((state.teamScores.alpha || 0) / 1500);
    if (expectedTier > (state.threatTier || 1)) {
      state.threatTier = expectedTier;
      const lp = state.players[0];
      if (lp && lp.alive) {
        spawnAmbushWave(state, lp.pos, Math.min(4, 1 + expectedTier), expectedTier >= 2);
        pushEvent(state, {
          kind: 'threat_escalated',
          audio: true,
          threatTier: state.threatTier,
          pos: [...lp.pos],
        });
      }
    }
  }

  // v5.0 Dynamic Mid-Dive Ocean Events, Destructible Coral Pillars & Reactor Cores
  if (state.v5Events) stepDynamicOceanEvents(state, dt);
  if ((state.slowMoTimer || 0) > 0) {
    state.slowMoTimer = Math.max(0, state.slowMoTimer - dt);
    if (state.slowMoTimer <= 0) state.slowMoScale = 1.0;
  }

  if (state.matchStatus === 'active') {
    // v4.0 Victory Gate: Campaign ops NEVER auto-win on salvage quota; requires voluntary player Dive-Bell extraction!
    // Open-World Campaign (v8) NEVER auto-ends on legacy OP 01 completion rules.
    if (!state.v8Campaign?.active && canCompleteOperationVictory(state)) {
      state.matchStatus = 'victory';
      state.winnerTeam =
        state.mode === 'pvpve_2v2' &&
        (state.teamScores.bravo || 0) >= state.targetSalvage &&
        (state.teamScores.alpha || 0) < state.targetSalvage
          ? 'bravo'
          : 'alpha';
    }
    if (state.matchStatus === 'active' && state.mode === 'coop_pve') {
      const alphaPlayers = state.players.filter((pl) => pl.team === 'alpha');
      const allDown = alphaPlayers.length > 0 && alphaPlayers.every((pl) => !pl.alive);
      if (allDown && (state.reinforcements.alpha || 0) <= 0) {
        state.matchStatus = 'defeat';
        state.winnerTeam = 'wild';
      }
    }
  }

  return state;
}

/**
 * Compact serializable world snapshot for 20 Hz WebRTC RTCDataChannel / BroadcastChannel sync.
 * Backward-compatible with existing snapshot fields (sc, st, w, pl, en, vl) while syncing
 * reinforcements, cargo, extractions, sea mines, salvage drops, contracts, and boss phases.
 */
export function encodeWorldSnapshot(state) {
  return encodeWorldSnapshotCore(state);
}

export function applyWorldSnapshot(state, snap, localPlayerId = null) {
  return applyWorldSnapshotCore(state, snap, localPlayerId, createPlayerMech);
}

export {
  CURSED_RELIC_TIERS,
  DEPTH_SHELVES,
  ELITE_MUTATORS,
  EXPEDITION_CHAPTERS,
  EXTRACTION_WINCH_SEC,
  WINGMAN_MODES,
  canCompleteOperationVictory,
  getActiveGuidanceTarget,
  getNearestDiveBell,
  getShelfTierForDepth,
  interactDiveBellGate,
};
