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
  MATCH_MODES,
  MECH_FRAMES,
  SPEED_OF_SOUND_WATER,
  SQUAD_REINFORCEMENTS_DEFAULT,
  VAULT_CRACK_SEC,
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

const CODEX_UNLOCK_ORDER = Object.keys(BLACK_BOX_CODEX);

function hasMod(player, modId) {
  return Array.isArray(player?.equippedMods) && player.equippedMods.includes(modId);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round3Vec(v) {
  return [round2(v[0]), round2(v[1]), round2(v[2])];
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
}) {
  const spec = MECH_FRAMES[frameId] || MECH_FRAMES.breaker;
  const hullBonus = (upgrades?.pressure_hull || 0) * 120;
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
    upgrades: upgrades || { pressure_hull: 0, cavitation_jets: 0, resonance_winch: 0 },
    equippedMods: Array.isArray(equippedMods) ? [...equippedMods] : [],
    lastInputSeq: 0,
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
  for (let i = 0; i < tactical.enemySpawns.length; i++) {
    const sp = tactical.enemySpawns[i];
    if (!existingEnemyIds.has(sp.id) && state.enemies.length < 32) {
      existingEnemyIds.add(sp.id);
      state.enemies.push(createEnemyEntity(sp.id, sp.archetype, sp.pos, state._rng, { isElite: sp.isElite }));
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
      if (!e.alive || e.archetype === 'charybdis_leviathan') {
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
  playerCount = 4,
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

  const state = {
    version: 3,
    mode: modeSpec.id,
    operationId: opSpec ? opSpec.id : null,
    operation: opSpec
      ? {
          id: opSpec.id,
          code: opSpec.code,
          label: opSpec.label,
          zoneLabel: opSpec.zoneLabel,
          bossRequired: !!opSpec.bossRequired,
          endless: !!opSpec.endless,
          threatScale: opSpec.threatScale || 1.0,
          nextOperationId: opSpec.nextOperationId || null,
        }
      : null,
    threatTier: 1,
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
    loadedSectors: new Set(),
    acousticEvents: [],
    recentEvents: [], // drained each frame by renderer & audio engine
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
      damageDealt: 0,
      damageTaken: 0,
      codexUnlocked: [],
    },
    _rng: rng,
  };

  // Spawn 4 Diver-Mech slots (1 local human + 3 deterministic AI wingmen/rivals ready for remote hot-join)
  // Place wingmen well behind/flanking the staging shelf (+Z) so Title/Mech Bay hero framing stays 100% clean.
  const frameCycle = [localFrameId || 'breaker', 'goliath', 'specter', 'breaker'];
  const totalSlots = clamp(playerCount, 1, 4);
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
    const sy = Math.min(-12, groundY + 12.0);
    const yaw = isBravo ? 0 : Math.PI * 0.08;

    state.players.push(
      createPlayerMech({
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
      })
    );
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
    const groundY = sampleSeabedHeight(sp.pos[0], sp.pos[2], numericSeed);
    const clampedY = Math.min(-12, Math.max(groundY + 5.5, sp.pos[1]));
    state.enemies.push(
      createEnemyEntity(`enemy_${i + 1}`, sp.archetype, [sp.pos[0], clampedY, sp.pos[2]], rng, { isElite: sp.isElite })
    );
  }

  // Load initial core sectors (-1..1, -2..1) and player-adjacent sectors
  for (let sz = -2; sz <= 1; sz++) {
    for (let sx = -1; sx <= 1; sx++) {
      loadSectorIntoState(state, sx, sz);
    }
  }
  syncStreamedSectors(state);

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
  for (let k = 0; k < count; k++) {
    const ang = state._rng() * Math.PI * 2;
    const r = 46 + state._rng() * 18;
    const ex = centerPos[0] + Math.cos(ang) * r;
    const ez = centerPos[2] + Math.sin(ang) * r;
    const world = sampleOceanWorld(ex, ez, state.seed);
    const ey = Math.min(-12, Math.max(world.seabedY + 8, centerPos[1] + 4));
    const archetype = k % 2 === 0 ? 'manta_drone' : world.depthM > 120 ? 'siren_angler' : 'manta_drone';
    state.enemies.push(
      createEnemyEntity(`ambush_${state.nextEntityId++}`, archetype, [ex, ey, ez], state._rng, { isElite })
    );
  }
}

function spawnEnemyProjectile(state, enemy, dir, projType) {
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  const dmgMult = enemy.damageMult || 1.0;
  let speed = spec.projectileSpeedMps;
  let vel = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
  let gravity = 0;
  let splashRadiusM = 0;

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
    radius: projType === 'plasma_orb' ? 1.8 : projType === 'enemy_mortar' ? 1.15 : 0.7,
    targetId: null,
    _grazedBy: new Set(),
  });
  state.stats.whiffVfxCount++;
  pushEvent(state, { kind: 'projectile_fire', audio: true, type: projType, pos: [...enemy.pos], ownerId: enemy.id });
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

  const dropVal = Math.round((player.carriedSalvage || 0) * 0.5);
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
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  const baseReward = spec?.salvageReward || 150;
  const totalReward = Math.round(baseReward * (enemy.salvageMult || 1.0));

  if (killerTeam === 'alpha' || killerTeam === 'bravo') {
    const killer = state.players.find((pl) => pl.id === killerId);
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
      unlockCodexEntry(state, 'log_charybdis');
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
  if (res.staggeredNow) state.stats.staggerBreaksCount++;
  if (res.hitStopMs > 0) {
    state.hitStopTimer = Math.max(state.hitStopTimer, res.hitStopMs / 1000);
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
}

function fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult) {
  let aimDir = [...basis.forward];
  if (lockTarget) {
    aimDir = computePredictiveAimDir(p.pos, spec.primary.speedMps, lockTarget.pos, lockTarget.vel, basis.forward);
  }
  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    type: 'rail_flechette',
    ownerId: p.id,
    team: p.team,
    pos: [p.pos[0] + aimDir[0] * 2.6, p.pos[1] + aimDir[1] * 2.6, p.pos[2] + aimDir[2] * 2.6],
    prevPos: [...p.pos],
    vel: [aimDir[0] * spec.primary.speedMps, aimDir[1] * spec.primary.speedMps, aimDir[2] * spec.primary.speedMps],
    damage: spec.primary.damage * dmgMult,
    resonance: spec.primary.resonance * resMult,
    flankCritMult: hasMod(p, 'specter_hunter_rail') ? 1.65 : 1.35,
    pierceShieldFactor: 0,
    age: 0,
    maxAge: spec.primary.rangeM / spec.primary.speedMps,
    radius: 0.75,
    targetId: null,
    _grazedBy: new Set(),
  });
  state.stats.whiffVfxCount++;
  pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'rail_flechette', pos: [...p.pos], ownerId: p.id });
}

function buildActiveCollidersForMech(state, p) {
  const cols = [];
  for (let i = 0; i < state.landmarkColliders.length; i++) {
    const c = state.landmarkColliders[i];
    const dx = c.pos[0] - p.pos[0];
    const dz = c.pos[2] - p.pos[2];
    if (dx * dx + dz * dz < 65 * 65) cols.push(c);
  }
  // Include Charybdis Leviathan head + spine segments as smooth sliding colliders
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive || e.archetype !== 'charybdis_leviathan') continue;
    const dx = e.pos[0] - p.pos[0];
    const dz = e.pos[2] - p.pos[2];
    if (dx * dx + dz * dz < 80 * 80) {
      cols.push({ id: e.id, type: 'boss', pos: e.pos, radiusM: e.radiusM * 0.8 });
    }
  }
  return cols;
}

/**
 * Advance the entire deterministic Ironreef simulation by one fixed step (dt = 1/60).
 * inputMap: { [playerId]: controlObject }
 */
export function stepMatchSimulation(state, inputMap = {}, dt = FIXED_DT) {
  state.recentEvents.length = 0;
  state.tick++;
  state.timeSec += dt;

  // Hit-stop micro-freeze preserves visceral impact weight while keeping timers safe
  if (state.hitStopTimer > 0) {
    state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
    return state;
  }

  // Periodically sync streamed sectors around moving players (every 15 ticks or first tick)
  if (state.tick === 1 || state.tick % 15 === 0) {
    syncStreamedSectors(state);
  }

  // Resolve controls once per tick so reboot / extraction interactions can read them cleanly
  const resolvedControls = new Map();
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    const ctrl = p.alive
      ? inputMap[p.id] || (!p.isHuman ? computeAIMechControl(p, state, dt) : {})
      : {};
    resolvedControls.set(p.id, ctrl);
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
          const rx = p.team === 'bravo' ? -140 : 0;
          const rz = p.team === 'bravo' ? -150 : 0;
          const ry = Math.min(-14, sampleSeabedHeight(rx, rz, state.seed) + 14);
          p.pos = [rx, ry, rz];
          p.vel = [0, 0, 0];
        }
      }
      continue;
    }

    const control = resolvedControls.get(p.id) || {};
    if (control.toggleFloodlight) p.floodlightOn = !p.floodlightOn;

    const env = sampleTacticalEnvironment(p.pos[0], p.pos[1], p.pos[2], state.seed, state.activeVents);
    const world = env.world;
    const ventHeated = env.ventHeated;

    const physOut = stepUnderwaterBody(p, control, world, dt, {
      alive: true,
      staggered: p.staggerTimer > 0,
      upgrades: p.upgrades,
      ventHeated,
      slipstreamVec: env.inSlipstream ? env.slipstreamVec : null,
      inKelpCanopy: env.inKelpCanopy,
      ventScalded: env.ventScalded,
      colliders: buildActiveCollidersForMech(state, p),
      hasPhaseCloakMod: hasMod(p, 'specter_phase_cloak'),
      hasAegisBulwarkMod: hasMod(p, 'goliath_aegis_bulwark'),
    });

    if (p.depthM > state.stats.maxDepthReachedM) {
      state.stats.maxDepthReachedM = p.depthM;
    }

    if (physOut.hullScraped) {
      pushEvent(state, {
        kind: 'hull_scrape',
        audio: true,
        playerId: p.id,
        pos: physOut.scrapePos ? [...physOut.scrapePos] : [...p.pos],
      });
    }

    // Apply hydrostatic crush-depth damage (lethal once crushStress >= 1.0!)
    if (physOut.crushDamagePerSec > 0 && !ventHeated) {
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

    const basis = buildBasisFromEuler(p.yaw, p.pitch, p.roll);
    p.forwardVec = basis.forward;

    // Update animation state & phase
    p.animPhase += dt * (1.2 + Math.min(3.5, physOut.speed * 0.14));
    if (p.staggerTimer > 0) p.animState = 'hit_stagger';
    else if (p.boostActiveTimer > 0) p.animState = 'boost';
    else if (Math.abs(p.roll) > 0.22) p.animState = p.roll > 0 ? 'bank_l' : 'bank_r';
    else if (physOut.speed > 4.5) p.animState = 'move';
    else p.animState = 'idle';

    if (physOut.boostTriggered) {
      state.stats.whiffVfxCount++;
      pushEvent(state, { kind: 'boost_dash', audio: true, playerId: p.id, pos: [...p.pos], dir: [...basis.forward] });
    }

    // Lock-on target resolution
    const hostiles = getHostileTargetsFor(state, p);
    const lockRange = hasMod(p, 'specter_hunter_rail') ? 197 : 165;
    const lockTarget = findBestLockTarget(p.pos, basis.forward, hostiles, lockRange);
    p.lockTargetId = lockTarget ? lockTarget.id : null;

    // Cooldowns
    p.primaryCooldown = Math.max(0, p.primaryCooldown - dt);
    p.harpoonCooldown = Math.max(0, p.harpoonCooldown - dt);
    p.torpedoCooldown = Math.max(0, p.torpedoCooldown - dt);
    p.sonarCooldown = Math.max(0, p.sonarCooldown - dt);

    const spec = MECH_FRAMES[p.frameId] || MECH_FRAMES.breaker;
    const winchTier = p.upgrades?.resonance_winch || 0;
    const dmgMult = 1.0 + winchTier * 0.09;
    const resMult = 1.0 + winchTier * 0.12;

    // Process queued Specter 3-round rail-flechette burst
    if (p.burstQueue > 0 && p.staggerTimer <= 0) {
      p.burstTimer -= dt;
      if (p.burstTimer <= 0) {
        p.burstQueue--;
        p.burstTimer = 0.055;
        fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult);
      }
    }

    // Primary Weapon (LMB) — distinct per mech frame!
    if (control.firePrimary && p.staggerTimer <= 0 && p.primaryCooldown <= 0 && p.capacitor >= spec.primary.capacitorCost) {
      p.capacitor -= spec.primary.capacitorCost;
      p.animState = 'attack_primary';

      if (p.frameId === 'goliath') {
        p.primaryCooldown = spec.primary.cooldownSec;
        const aimDir = lockTarget
          ? computePredictiveAimDir(p.pos, spec.primary.speedMps, lockTarget.pos, lockTarget.vel, basis.forward)
          : [...basis.forward];
        const slagMult = hasMod(p, 'goliath_slag_injector') ? 1.35 : 1.0;
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'plasma_lance',
          ownerId: p.id,
          team: p.team,
          pos: [p.pos[0] + aimDir[0] * 2.8, p.pos[1] + aimDir[1] * 2.8, p.pos[2] + aimDir[2] * 2.8],
          prevPos: [...p.pos],
          vel: [aimDir[0] * spec.primary.speedMps, aimDir[1] * spec.primary.speedMps, aimDir[2] * spec.primary.speedMps],
          damage: spec.primary.damage * dmgMult,
          resonance: spec.primary.resonance * resMult,
          pierceShieldFactor: 0.7,
          burnDuration: 3.5,
          burnDps: 22 * slagMult,
          age: 0,
          maxAge: spec.primary.rangeM / spec.primary.speedMps,
          radius: 1.1,
          targetId: null,
          _grazedBy: new Set(),
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'plasma_lance', pos: [...p.pos], ownerId: p.id });
      } else if (p.frameId === 'specter') {
        p.primaryCooldown = spec.primary.cooldownSec * 2.8;
        p.burstQueue = 2;
        p.burstTimer = 0.055;
        fireSpecterFlechette(state, p, basis, lockTarget, spec, dmgMult, resMult);
      } else {
        // Breaker: Twin alternating cavitation autocannon (+18% fire rate with breaker_twin_overclock)
        p.primaryCooldown = hasMod(p, 'breaker_twin_overclock')
          ? spec.primary.cooldownSec / 1.18
          : spec.primary.cooldownSec;
        p.barrelSide = -(p.barrelSide || 1);
        const lateral = p.barrelSide * 1.15;
        const aimDir = lockTarget
          ? computePredictiveAimDir(p.pos, spec.primary.speedMps, lockTarget.pos, lockTarget.vel, basis.forward)
          : [...basis.forward];
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'cavitation_bolt',
          ownerId: p.id,
          team: p.team,
          pos: [
            p.pos[0] + basis.right[0] * lateral + aimDir[0] * 2.6,
            p.pos[1] + basis.right[1] * lateral + aimDir[1] * 2.6,
            p.pos[2] + basis.right[2] * lateral + aimDir[2] * 2.6,
          ],
          prevPos: [...p.pos],
          vel: [aimDir[0] * spec.primary.speedMps, aimDir[1] * spec.primary.speedMps, aimDir[2] * spec.primary.speedMps],
          damage: spec.primary.damage * dmgMult,
          resonance: spec.primary.resonance * resMult,
          age: 0,
          maxAge: spec.primary.rangeM / spec.primary.speedMps,
          radius: 0.9,
          targetId: null,
          _grazedBy: new Set(),
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'cavitation_bolt', pos: [...p.pos], ownerId: p.id });
      }
    }

    // Tethered Anchor-Harpoon / Tow-Harpoon / Slingshot Grapple (RMB)
    if (control.fireHarpoon && p.staggerTimer <= 0) {
      if (p.tether && p.tether.active) {
        p.tether.reeling = true;
        if (p.tether.targetType === 'entity') {
          const tEntity = hostiles.find((h) => h.id === p.tether.targetId);
          if (tEntity && tEntity.alive) {
            const d = Math.hypot(tEntity.pos[0] - p.pos[0], tEntity.pos[1] - p.pos[1], tEntity.pos[2] - p.pos[2]);
            if (d < 22.0 && tEntity.staggerTimer > 0) {
              const rip = executeHarpoonBreachRip(p, tEntity, p.upgrades);
              if (rip.applied) {
                state.stats.hitImpactCount++;
                state.stats.breachRipsCount++;
                state.stats.damageDealt = (state.stats.damageDealt || 0) + (rip.damage || 0);
                if (hasMod(p, 'breaker_breach_siphon')) {
                  p.hp = clamp(p.hp + 140, 1, p.maxHp);
                  p.capacitor = clamp(p.capacitor + 35, 0, spec.maxCapacitor);
                }
                state.hitStopTimer = Math.max(state.hitStopTimer, rip.hitStopMs / 1000);
                p.carriedSalvage += rip.salvageRipped;
                state.teamScores[p.team] = (state.teamScores[p.team] || 0) + rip.salvageRipped;
                if (rip.killed && tEntity.kind === 'enemy') {
                  handleEnemyKilled(state, tEntity, p.id, p.team);
                }
                emitAcoustic(state, {
                  type: 'breach_rip',
                  origin: tEntity.pos,
                  radiusM: 420,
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
                  siphonHeal: hasMod(p, 'breaker_breach_siphon') ? 140 : 0,
                });
              }
              p.tether = null;
            }
          } else {
            p.tether = null;
          }
        } else if (p.tether.targetType === 'mine') {
          // Goliath Tow-Harpoon flings/detonates towed sea mine toward aim direction!
          const mine = state.seaMines.find((m) => m.id === p.tether.targetId && m.alive);
          if (mine) {
            mine.pos[0] += basis.forward[0] * 14;
            mine.pos[1] += basis.forward[1] * 14;
            mine.pos[2] += basis.forward[2] * 14;
            detonateSeaMine(state, mine, p.id, p.team);
          }
          p.tether = null;
        }
      } else if (p.harpoonCooldown <= 0 && p.capacitor >= spec.harpoon.capacitorCost) {
        p.harpoonCooldown = spec.harpoon.cooldownSec;
        p.capacitor -= spec.harpoon.capacitorCost;
        p.animState = 'harpoon_cast';
        const aimDir = lockTarget
          ? computePredictiveAimDir(p.pos, spec.harpoon.speedMps, lockTarget.pos, lockTarget.vel, basis.forward)
          : [...basis.forward];
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'harpoon',
          harpoonKind: p.frameId === 'goliath' ? 'tow' : p.frameId === 'specter' ? 'slingshot' : 'anchor',
          ownerId: p.id,
          team: p.team,
          pos: [p.pos[0] + aimDir[0] * 2.8, p.pos[1] + aimDir[1] * 2.8, p.pos[2] + aimDir[2] * 2.8],
          prevPos: [...p.pos],
          vel: [aimDir[0] * spec.harpoon.speedMps, aimDir[1] * spec.harpoon.speedMps, aimDir[2] * spec.harpoon.speedMps],
          damage: spec.harpoon.damage * dmgMult,
          resonance: spec.harpoon.resonance * resMult,
          age: 0,
          maxAge: HARPOON_MAX_RANGE_M / spec.harpoon.speedMps,
          radius: 1.35,
          targetId: lockTarget ? lockTarget.id : null,
          _grazedBy: new Set(),
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'harpoon', pos: [...p.pos], ownerId: p.id });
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
          // Goliath Tow-Harpoon actively yanks Dredge-Walkers / non-boss enemies toward Goliath!
          if (p.frameId === 'goliath' && tEntity.archetype !== 'charybdis_leviathan') {
            const dx = p.pos[0] - tEntity.pos[0];
            const dy = p.pos[1] - tEntity.pos[1];
            const dz = p.pos[2] - tEntity.pos[2];
            const d = Math.hypot(dx, dy, dz) || 1;
            if (d > 9.0) {
              const yankSpeed = 24.0 * dt;
              tEntity.pos[0] += (dx / d) * yankSpeed;
              tEntity.pos[1] += (dy / d) * yankSpeed * 0.5;
              tEntity.pos[2] += (dz / d) * yankSpeed;
            }
          }
          p.tether.anchorPos = [...tEntity.pos];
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

    // Ordnance / Torpedo Salvo (E) — distinct per mech frame!
    if (control.fireTorpedo && p.staggerTimer <= 0 && p.torpedoCooldown <= 0 && p.capacitor >= spec.torpedo.capacitorCost) {
      p.torpedoCooldown = spec.torpedo.cooldownSec;
      p.capacitor -= spec.torpedo.capacitorCost;

      if (p.frameId === 'goliath') {
        // 3-round gravity-arcing 15m AoE Depth-Charge Mortar
        const slagMod = hasMod(p, 'goliath_slag_injector');
        for (let k = 0; k < spec.torpedo.count; k++) {
          const lateral = (k - (spec.torpedo.count - 1) * 0.5) * 2.2;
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
            vel: [
              (lx / lLen) * spec.torpedo.speedMps,
              (ly / lLen) * spec.torpedo.speedMps,
              (lz / lLen) * spec.torpedo.speedMps,
            ],
            gravity: 14.5,
            speed: spec.torpedo.speedMps,
            damage: spec.torpedo.damage * dmgMult,
            resonance: spec.torpedo.resonance * resMult,
            splashRadiusM: spec.torpedo.splashRadiusM,
            pierceShieldFactor: 0.45,
            burnDuration: slagMod ? 3.5 : 0,
            burnDps: slagMod ? 28 : 0,
            age: 0,
            maxAge: 5.5,
            radius: 1.35,
            targetId: null,
            _grazedBy: new Set(),
          });
        }
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'depth_mortar', pos: [...p.pos], ownerId: p.id });
      } else if (p.frameId === 'specter') {
        // 2-round EMP Resonance Torpedo (12m AoE, or 16m with specter_phase_cloak, jams + breaks shields)
        const cloakMod = hasMod(p, 'specter_phase_cloak');
        for (let k = 0; k < spec.torpedo.count; k++) {
          const lateral = (k - (spec.torpedo.count - 1) * 0.5) * 2.2;
          state.projectiles.push({
            id: `proj_${state.nextEntityId++}`,
            type: 'emp_torpedo',
            ownerId: p.id,
            team: p.team,
            pos: [
              p.pos[0] + basis.right[0] * lateral + basis.forward[0] * 2.5,
              p.pos[1] + basis.up[1] * 1.4,
              p.pos[2] + basis.right[2] * lateral + basis.forward[2] * 2.5,
            ],
            prevPos: [...p.pos],
            vel: [
              basis.forward[0] * spec.torpedo.speedMps,
              basis.forward[1] * spec.torpedo.speedMps,
              basis.forward[2] * spec.torpedo.speedMps,
            ],
            speed: spec.torpedo.speedMps,
            turnRate: spec.torpedo.turnRateRad,
            damage: spec.torpedo.damage * dmgMult,
            resonance: spec.torpedo.resonance * resMult,
            splashRadiusM: cloakMod ? spec.torpedo.splashRadiusM + 4 : spec.torpedo.splashRadiusM,
            empJamSec: cloakMod ? 5.2 : 4.0,
            age: 0,
            maxAge: 5.5,
            radius: 1.4,
            targetId: lockTarget ? lockTarget.id : null,
            _grazedBy: new Set(),
          });
        }
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'emp_torpedo', pos: [...p.pos], ownerId: p.id });
      } else {
        // Breaker: 2-round homing Siege Torpedo Salvo (11m AoE)
        for (let k = 0; k < spec.torpedo.count; k++) {
          const lateral = (k - (spec.torpedo.count - 1) * 0.5) * 2.4;
          state.projectiles.push({
            id: `proj_${state.nextEntityId++}`,
            type: 'torpedo',
            ownerId: p.id,
            team: p.team,
            pos: [
              p.pos[0] + basis.right[0] * lateral + basis.forward[0] * 2.5,
              p.pos[1] + basis.up[1] * 1.4,
              p.pos[2] + basis.right[2] * lateral + basis.forward[2] * 2.5,
            ],
            prevPos: [...p.pos],
            vel: [
              basis.forward[0] * spec.torpedo.speedMps,
              basis.forward[1] * spec.torpedo.speedMps,
              basis.forward[2] * spec.torpedo.speedMps,
            ],
            speed: spec.torpedo.speedMps,
            turnRate: spec.torpedo.turnRateRad,
            damage: spec.torpedo.damage * dmgMult,
            resonance: spec.torpedo.resonance * resMult,
            splashRadiusM: spec.torpedo.splashRadiusM,
            age: 0,
            maxAge: 5.5,
            radius: 1.4,
            targetId: lockTarget ? lockTarget.id : null,
            _grazedBy: new Set(),
          });
        }
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'torpedo', pos: [...p.pos], ownerId: p.id });
      }
    }

    // Active 3D Sonar / Bathymetric Shock-Pulse / Counter-Sonar Decoy (Q)
    if (control.fireSonar && p.sonarCooldown <= 0 && p.capacitor >= spec.sonar.capacitorCost) {
      p.sonarCooldown = spec.sonar.cooldownSec;
      p.capacitor -= spec.sonar.capacitorCost;
      state.stats.sonarPingsCount++;
      emitAcoustic(state, {
        type: 'sonar_ping',
        origin: p.pos,
        radiusM: spec.sonar.radiusM,
        sourceTeam: p.team,
        sourceId: p.id,
        strength: spec.sonar.acousticHeat,
      });

      const echoes = [];
      const tagSec = hasMod(p, 'breaker_twin_overclock') ? 6.5 : 4.5;
      for (let h = 0; h < hostiles.length; h++) {
        const t = hostiles[h];
        const dist = Math.hypot(t.pos[0] - p.pos[0], t.pos[1] - p.pos[1], t.pos[2] - p.pos[2]);
        if (dist <= spec.sonar.radiusM) {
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
        if (dist <= spec.sonar.radiusM) {
          echoes.push({
            targetId: vault.id,
            kind: 'salvage_vault',
            pos: [...vault.pos],
            distM: dist,
            delaySec: computeSonarEchoDelaySec(dist),
          });
        }
      }
      pushEvent(state, { kind: 'sonar_echoes', audio: true, sourceId: p.id, origin: [...p.pos], radiusM: spec.sonar.radiusM, echoes });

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

    // Salvage Black-Box Vault cracking (10s base, 1.6x faster holding interactBeacon, 50% ambush, 20% instant + 80% cargo)
    for (let v = 0; v < state.salvageVaults.length; v++) {
      const vault = state.salvageVaults[v];
      if (vault.claimed) continue;
      const vd = Math.hypot(vault.pos[0] - p.pos[0], vault.pos[1] - p.pos[1], vault.pos[2] - p.pos[2]);
      if (vd < 24.0) {
        vault.winchOwnerTeam = p.team;
        const prevStep = Math.floor(vault.winchProgress * 4);
        const speedMult = control.interactBeacon ? 1.6 : 1.0;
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
          spawnAmbushWave(state, vault.pos, 2, vault.biomeId === 'basalt_canyon' || vault.biomeId === 'hydrothermal_trench');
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
          const instantShare = Math.round(vault.salvageValue * 0.2);
          const cargoShare = vault.salvageValue - instantShare;
          state.teamScores[p.team] = (state.teamScores[p.team] || 0) + instantShare;
          p.carriedSalvage += cargoShare;
          advanceContract(state, 'black_box_sweep', 1, p.team);
          unlockCodexEntry(state);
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
        if (!pl.alive || (pl.carriedSalvage || 0) <= 0) continue;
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
          for (let k = 0; k < defenders.length; k++) {
            totalCargo += defenders[k].carriedSalvage || 0;
            defenders[k].carriedSalvage = 0;
          }
          const banked = Math.round(totalCargo * 1.25);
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

  // 2. Step all underwater enemies, Burn DoT, & migrating Charybdis Leviathan
  const pendingBossEvents = [];
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.alive && e.burnTimer > 0) {
      e.hp -= (e.burnDps || 22) * dt;
      if (e.hp <= 0) {
        e.hp = 0;
        e.alive = false;
        handleEnemyKilled(state, e, e.burnAttackerId, e.burnAttackerTeam || 'alpha');
        continue;
      }
    }

    stepEnemyAI(
      e,
      state.players,
      state.seed,
      dt,
      (enemy, dir, pType) => spawnEnemyProjectile(state, enemy, dir, pType),
      (ac) => emitAcoustic(state, ac),
      {
        decoys: state.decoys,
        onBossEvent: (evt) => pendingBossEvents.push(evt),
      }
    );

    // Charybdis Phase 2+ Maelstrom Vortex pull (countered by terrain harpoon anchor!)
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
          const pullAcc = 24.0 * clamp(1.0 - d / 135, 0.2, 1.0);
          pl.vel[0] += (dx / d) * pullAcc * dt;
          pl.vel[1] += (dy / d) * pullAcc * 0.5 * dt;
          pl.vel[2] += (dz / d) * pullAcc * dt;
        }
      }
    }
  }

  // Handle Charybdis Phase 2 vortex & Phase 3 escort spawn events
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

    // Gravity arc for Depth-Charge Mortars & Dredge-Walker Enemy Mortars
    if (pr.gravity) {
      pr.vel[1] -= pr.gravity * dt;
    }

    // Homing torpedo / EMP torpedo steering
    if ((pr.type === 'torpedo' || pr.type === 'emp_torpedo') && pr.targetId) {
      const target =
        state.enemies.find((e) => e.id === pr.targetId && e.alive) ||
        state.players.find((pl) => pl.id === pr.targetId && pl.alive);
      if (target) {
        const dx = target.pos[0] - pr.pos[0];
        const dy = target.pos[1] - pr.pos[1];
        const dz = target.pos[2] - pr.pos[2];
        const d = Math.hypot(dx, dy, dz) || 1;
        const desired = [(dx / d) * pr.speed, (dy / d) * pr.speed, (dz / d) * pr.speed];
        const steer = clamp((pr.turnRate || 2.4) * dt, 0, 1);
        pr.vel[0] += (desired[0] - pr.vel[0]) * steer;
        pr.vel[1] += (desired[1] - pr.vel[1]) * steer;
        pr.vel[2] += (desired[2] - pr.vel[2]) * steer;
        const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
        pr.vel[0] = (pr.vel[0] / vLen) * pr.speed;
        pr.vel[1] = (pr.vel[1] / vLen) * pr.speed;
        pr.vel[2] = (pr.vel[2] / vLen) * pr.speed;
      }
    }

    pr.pos[0] += pr.vel[0] * dt;
    pr.pos[1] += pr.vel[1] * dt;
    pr.pos[2] += pr.vel[2] * dt;

    // Seabed hit check (harpoons latch onto terrain; mortars/torpedoes detonate AoE splash!)
    const groundY = sampleSeabedHeight(pr.pos[0], pr.pos[2], state.seed);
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
      if (pr.type === 'harpoon' && pr.harpoonKind === 'tow') {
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

    // Swept CCD hit check against valid targets (including Charybdis multi-segment spine & weak nodes)
    let hitEntity = null;
    let hitSegIndex = -1;
    let hitWeakNode = null;
    const candidates =
      pr.team === 'wild'
        ? state.players
        : [...state.enemies, ...(state.mode === 'pvpve_2v2' ? state.players : [])];

    for (let c = 0; c < candidates.length; c++) {
      const target = candidates[c];
      if (!target.alive || target.id === pr.ownerId || target.team === pr.team) continue;

      // Hydro-Graze boost dodge check against hostile projectiles passing within 4.5m!
      if (target.kind === 'player' && target.grazeWindowTimer > 0 && pr.team !== target.team) {
        const grazeDistSq = closestPointToSegmentDistSq(pr.prevPos, pr.pos, target.pos);
        const grazeOuterR = target.radiusM + HYDRO_GRAZE_RADIUS_M;
        if (grazeDistSq <= grazeOuterR * grazeOuterR) {
          if (!pr._grazedBy) pr._grazedBy = new Set();
          if (!pr._grazedBy.has(target.id)) {
            pr._grazedBy.add(target.id);
            const tSpec = MECH_FRAMES[target.frameId] || MECH_FRAMES.breaker;
            target.capacitor = clamp(target.capacitor + HYDRO_GRAZE_CAPACITOR_BONUS, 0, tSpec.maxCapacitor);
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

      // Check primary sphere
      const tHit = segmentSphereHit(pr.prevPos, pr.pos, target.pos, target.radiusM + pr.radius);
      if (tHit >= 0) {
        hitEntity = target;
        hitSegIndex = 0;
        break;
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
        }
      }

      const res = applyCombatHit(hitEntity, {
        rawDamage: pr.damage + (nodeBrokenNow ? 180 : 0),
        resonanceImpact: pr.resonance + (nodeBrokenNow ? 95 : 0),
        attackerTeam: pr.team,
        attackerId: pr.ownerId,
        hitDir,
        isHarpoon: pr.type === 'harpoon',
        isTorpedo: pr.type === 'torpedo' || pr.type === 'emp_torpedo' || pr.type === 'depth_mortar',
        frontShieldReduction: frontShield,
        pierceShieldFactor: pr.pierceShieldFactor || 0,
        flankCritMult: hitWeakNode ? 1.5 : pr.flankCritMult || 1.0,
        isWeakNode: !!hitWeakNode,
      });

      if (res.applied) {
        applyPostHitEffects(state, hitEntity, pr, res);

        if (nodeBrokenNow && hitEntity.segments?.[hitWeakNode.segIndex]) {
          const nPos = hitEntity.segments[hitWeakNode.segIndex];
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
          const splashHits = applySplashDamage(pr.pos, pr.splashRadiusM, candidates, {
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

  // 4. Advance expanding 1,500 m/s acoustic waves
  const activeAcoustics = [];
  for (let i = 0; i < state.acousticEvents.length; i++) {
    const ac = state.acousticEvents[i];
    ac.ageSec += dt;
    ac.currentRadiusM = Math.min(ac.radiusM, ac.ageSec * SPEED_OF_SOUND_WATER);
    if (ac.ageSec < ac.maxAgeSec) activeAcoustics.push(ac);
  }
  state.acousticEvents = activeAcoustics;

  // 5. Endless Abyss threat escalation + match victory & Co-op squad-wipe defeat conditions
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

  if (state.matchStatus === 'active') {
    if (state.operation?.bossRequired) {
      if (state.stats.leviathanSlain) {
        state.matchStatus = 'victory';
        state.winnerTeam = 'alpha';
      }
    } else if (!state.operation?.endless && state.teamScores.alpha >= state.targetSalvage) {
      state.matchStatus = 'victory';
      state.winnerTeam = 'alpha';
    } else if (state.mode === 'pvpve_2v2' && state.teamScores.bravo >= state.targetSalvage) {
      state.matchStatus = 'victory';
      state.winnerTeam = 'bravo';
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
  return {
    t: state.tick,
    s: Number(state.timeSec.toFixed(3)),
    m: state.mode,
    op: state.operationId || null,
    tt: state.threatTier || 1,
    sd: state.seed,
    sc: [state.teamScores.alpha, state.teamScores.bravo],
    rf: [state.reinforcements?.alpha ?? SQUAD_REINFORCEMENTS_DEFAULT, state.reinforcements?.bravo ?? SQUAD_REINFORCEMENTS_DEFAULT],
    st: state.matchStatus,
    w: state.winnerTeam,
    ct: state.contract
      ? {
          id: state.contract.id,
          pr: state.contract.progress,
          g: state.contract.goalCount,
          c: state.contract.completed ? 1 : 0,
        }
      : null,
    pl: state.players.map((p) => ({
      id: p.id,
      nm: p.name,
      fr: p.frameId,
      tm: p.team,
      hu: p.isHuman ? 1 : 0,
      al: p.alive ? 1 : 0,
      p: round3Vec(p.pos),
      v: round3Vec(p.vel),
      r: [Math.round(p.yaw * 1000) / 1000, Math.round(p.pitch * 1000) / 1000, Math.round(p.roll * 1000) / 1000],
      hp: Math.round(p.hp),
      rs: Math.round(p.resonance),
      sg: round2(p.staggerTimer),
      cp: Math.round(p.capacitor),
      cg: Math.round(p.carriedSalvage || 0),
      rb: round2(p.rebootProgress || 0),
      fl: p.floodlightOn ? 1 : 0,
      an: p.animState,
      seq: p.lastInputSeq || 0,
    })),
    en: state.enemies.map((e) => {
      const item = {
        id: e.id,
        ar: e.archetype,
        al: e.alive ? 1 : 0,
        el: e.isElite ? 1 : 0,
        p: round3Vec(e.pos),
        r: [Math.round(e.yaw * 1000) / 1000, Math.round(e.pitch * 1000) / 1000],
        hp: Math.round(e.hp),
        rs: Math.round(e.resonance),
        sg: round2(e.staggerTimer),
        an: e.animState,
      };
      if (e.archetype === 'charybdis_leviathan') {
        item.ph = e.phase || 1;
        item.vx = round2(e.vortexTimer || 0);
        item.wn = (e.weakNodes || []).map((n) => (n.alive ? Math.round(n.hp) : 0));
      }
      return item;
    }),
    vl: state.salvageVaults.map((v) => ({
      id: v.id,
      p: round3Vec(v.pos),
      sv: v.salvageValue,
      wp: round2(v.winchProgress),
      cl: v.claimed ? 1 : 0,
    })),
    ex: (state.extractions || []).map((x) => ({
      id: x.id,
      p: round3Vec(x.pos),
      st: x.status,
      tm: x.ownerTeam,
      pr: round2(x.progressSec || 0),
      du: x.durationSec || EXTRACTION_WINCH_SEC,
    })),
    mn: (state.seaMines || []).map((m) => ({
      id: m.id,
      p: round3Vec(m.pos),
      al: m.alive ? 1 : 0,
      tr: m.triggered ? 1 : 0,
      at: round2(m.armedTimer || 0),
    })),
    dr: (state.salvageDrops || [])
      .filter((d) => d.alive)
      .map((d) => ({
        id: d.id,
        p: round3Vec(d.pos),
        v: d.value,
      })),
  };
}

/**
 * Apply an authoritative host snapshot cleanly onto a client simulation state while
 * preserving local client-side prediction smoothness and instantiating streamed entities.
 */
export function applyWorldSnapshot(state, snap, localPlayerId = null) {
  if (!snap || typeof snap !== 'object') return state;
  state.teamScores.alpha = snap.sc?.[0] ?? state.teamScores.alpha;
  state.teamScores.bravo = snap.sc?.[1] ?? state.teamScores.bravo;
  if (Array.isArray(snap.rf) && state.reinforcements) {
    state.reinforcements.alpha = snap.rf[0] ?? state.reinforcements.alpha;
    state.reinforcements.bravo = snap.rf[1] ?? state.reinforcements.bravo;
  }
  state.matchStatus = snap.st || state.matchStatus;
  state.winnerTeam = snap.w ?? state.winnerTeam;
  if (snap.op !== undefined) state.operationId = snap.op;
  if (typeof snap.tt === 'number') state.threatTier = snap.tt;

  if (snap.ct && state.contract) {
    state.contract.id = snap.ct.id || state.contract.id;
    state.contract.progress = snap.ct.pr ?? state.contract.progress;
    state.contract.goalCount = snap.ct.g ?? state.contract.goalCount;
    state.contract.completed = !!snap.ct.c;
  }

  if (Array.isArray(snap.pl)) {
    for (let i = 0; i < snap.pl.length; i++) {
      const sp = snap.pl[i];
      let p = state.players.find((x) => x.id === sp.id);
      if (!p) {
        p = createPlayerMech({
          id: sp.id,
          name: sp.nm,
          frameId: sp.fr,
          team: sp.tm,
          isHuman: !!sp.hu,
          spawnPos: sp.p,
          yaw: sp.r[0],
        });
        state.players.push(p);
      }
      p.isHuman = !!sp.hu;
      p.alive = !!sp.al;
      p.hp = sp.hp;
      p.resonance = sp.rs;
      p.staggerTimer = sp.sg;
      p.capacitor = sp.cp;
      if (typeof sp.cg === 'number') p.carriedSalvage = sp.cg;
      if (typeof sp.rb === 'number') p.rebootProgress = sp.rb;
      p.floodlightOn = !!sp.fl;
      p.animState = sp.an;

      if (sp.id === localPlayerId) {
        // Soft client-side prediction reconciliation
        const err = Math.hypot(sp.p[0] - p.pos[0], sp.p[1] - p.pos[1], sp.p[2] - p.pos[2]);
        if (err > 14.0) {
          p.pos[0] = sp.p[0];
          p.pos[1] = sp.p[1];
          p.pos[2] = sp.p[2];
        } else if (err > 0.35) {
          p.pos[0] += (sp.p[0] - p.pos[0]) * 0.22;
          p.pos[1] += (sp.p[1] - p.pos[1]) * 0.22;
          p.pos[2] += (sp.p[2] - p.pos[2]) * 0.22;
        }
      } else {
        p.pos[0] = sp.p[0];
        p.pos[1] = sp.p[1];
        p.pos[2] = sp.p[2];
        p.vel[0] = sp.v[0];
        p.vel[1] = sp.v[1];
        p.vel[2] = sp.v[2];
        p.yaw = sp.r[0];
        p.pitch = sp.r[1];
        p.roll = sp.r[2];
      }
    }
  }

  if (Array.isArray(snap.en)) {
    for (let i = 0; i < snap.en.length; i++) {
      const se = snap.en[i];
      let e = state.enemies.find((x) => x.id === se.id);
      if (!e && se.ar && Array.isArray(se.p)) {
        e = createEnemyEntity(se.id, se.ar, se.p, () => 0.5, { isElite: !!se.el });
        state.enemies.push(e);
      }
      if (e) {
        e.alive = !!se.al;
        e.pos[0] = se.p[0];
        e.pos[1] = se.p[1];
        e.pos[2] = se.p[2];
        e.yaw = se.r[0];
        e.pitch = se.r[1];
        e.hp = se.hp;
        e.resonance = se.rs;
        e.staggerTimer = se.sg;
        e.animState = se.an;
        if (typeof se.ph === 'number') e.phase = se.ph;
        if (typeof se.vx === 'number') e.vortexTimer = se.vx;
        if (Array.isArray(se.wn) && Array.isArray(e.weakNodes)) {
          for (let n = 0; n < Math.min(se.wn.length, e.weakNodes.length); n++) {
            e.weakNodes[n].hp = se.wn[n];
            e.weakNodes[n].alive = se.wn[n] > 0;
          }
        }
      }
    }
  }

  if (Array.isArray(snap.vl)) {
    for (let i = 0; i < snap.vl.length; i++) {
      const sv = snap.vl[i];
      let v = state.salvageVaults.find((x) => x.id === sv.id);
      if (!v && Array.isArray(sv.p)) {
        v = {
          id: sv.id,
          pos: [...sv.p],
          biomeId: 'coral_shelf',
          salvageValue: sv.sv || 320,
          winchProgress: 0,
          winchOwnerTeam: null,
          claimed: false,
          ambush50Spawned: false,
        };
        state.salvageVaults.push(v);
      }
      if (v) {
        v.winchProgress = sv.wp;
        v.claimed = !!sv.cl;
      }
    }
  }

  if (Array.isArray(snap.ex)) {
    if (!Array.isArray(state.extractions)) state.extractions = [];
    for (let i = 0; i < snap.ex.length; i++) {
      const sx = snap.ex[i];
      let ex = state.extractions.find((x) => x.id === sx.id);
      if (!ex && Array.isArray(sx.p)) {
        ex = {
          id: sx.id,
          pos: [...sx.p],
          radiusM: 22.0,
          status: sx.st || 'idle',
          ownerTeam: sx.tm || null,
          ownerId: null,
          progressSec: sx.pr || 0,
          durationSec: sx.du || EXTRACTION_WINCH_SEC,
          cooldownSec: 0,
        };
        state.extractions.push(ex);
      } else if (ex) {
        ex.status = sx.st;
        ex.ownerTeam = sx.tm;
        ex.progressSec = sx.pr;
      }
    }
  }

  if (Array.isArray(snap.mn)) {
    if (!Array.isArray(state.seaMines)) state.seaMines = [];
    for (let i = 0; i < snap.mn.length; i++) {
      const sm = snap.mn[i];
      let mn = state.seaMines.find((x) => x.id === sm.id);
      if (!mn && Array.isArray(sm.p)) {
        mn = {
          id: sm.id,
          pos: [...sm.p],
          radiusM: 2.0,
          triggerRadiusM: 10.5,
          blastRadiusM: 18.0,
          damage: 165,
          resonance: 55,
          armedTimer: sm.at || 0,
          triggered: !!sm.tr,
          alive: !!sm.al,
        };
        state.seaMines.push(mn);
      } else if (mn) {
        mn.pos[0] = sm.p[0];
        mn.pos[1] = sm.p[1];
        mn.pos[2] = sm.p[2];
        mn.alive = !!sm.al;
        mn.triggered = !!sm.tr;
        mn.armedTimer = sm.at || 0;
      }
    }
  }

  if (Array.isArray(snap.dr)) {
    state.salvageDrops = snap.dr.map((d) => ({
      id: d.id,
      pos: [...d.p],
      value: d.v,
      age: 0,
      maxAge: 90,
      alive: true,
    }));
  }

  return state;
}

export { EXTRACTION_WINCH_SEC };
