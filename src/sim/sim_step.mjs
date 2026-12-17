// Pure deterministic Ironreef match simulation stepper, Co-op PvE & 2v2 PvPvE rules,
// acoustic propagation, and compact multiplayer snapshot serialization.
// Zero DOM / Zero Three.js dependencies.

import {
  ENEMY_ARCHETYPES,
  EXTRACTION_WINCH_SEC,
  FIXED_DT,
  HARPOON_MAX_RANGE_M,
  MATCH_MODES,
  MECH_FRAMES,
  SPEED_OF_SOUND_WATER,
} from './constants.mjs';
import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from './world_gen.mjs';
import { buildBasisFromEuler, createMechPhysicsState, stepUnderwaterBody } from './physics.mjs';
import {
  applyCombatHit,
  computeSonarEchoDelaySec,
  createAcousticEvent,
  executeHarpoonBreachRip,
  findBestLockTarget,
  segmentSphereHit,
  stepStaggerTimers,
} from './combat.mjs';
import { computeAIMechControl, createEnemyEntity, stepEnemyAI } from './enemies.mjs';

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
    hp: spec.maxHp + hullBonus,
    maxHp: spec.maxHp + hullBonus,
    resonance: 0,
    maxResonance: spec.maxResonance,
    staggerTimer: 0,
    resonanceDecayTimer: 0,
    hitFlashTimer: 0,
    radiusM: spec.radiusM,
    primaryCooldown: 0,
    harpoonCooldown: 0,
    torpedoCooldown: 0,
    sonarCooldown: 0,
    floodlightOn: true,
    lockTargetId: null,
    carriedSalvage: 0,
    kills: 0,
    animState: 'idle',
    animPhase: 0,
    forwardVec: [0, 0, -1],
    upgrades: upgrades || { pressure_hull: 0, cavitation_jets: 0, resonance_winch: 0 },
    lastInputSeq: 0,
  };
}

/**
 * Create a complete deterministic match state for Co-op PvE (1-4P) or 2v2 PvPvE.
 */
export function createMatchState({
  mode = 'coop_pve',
  seed = 1337,
  roomCode = 'SOLO',
  localPlayerId = 'p1',
  localFrameId = 'breaker',
  upgrades = null,
  playerCount = 4,
} = {}) {
  const numericSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(seed);
  const rng = mulberry32(numericSeed ^ 0x9e3779b9);
  const modeSpec = MATCH_MODES[mode] || MATCH_MODES.coop_pve;

  const state = {
    version: 1,
    mode: modeSpec.id,
    roomCode,
    seed: numericSeed,
    tick: 0,
    timeSec: 0,
    hitStopTimer: 0,
    nextEntityId: 100,
    matchStatus: 'active', // 'active' | 'victory' | 'defeat'
    winnerTeam: null,
    teamScores: { alpha: 0, bravo: 0 },
    targetSalvage: modeSpec.targetSalvage,
    players: [],
    enemies: [],
    projectiles: [],
    salvageVaults: [],
    extractions: [],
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
    },
    _rng: rng,
  };

  // Spawn 4 Diver-Mech slots (1 local human + 3 deterministic AI wingmen/rivals ready for remote hot-join)
  const frameCycle = [localFrameId || 'breaker', 'goliath', 'specter', 'breaker'];
  const totalSlots = clamp(playerCount, 1, 4);
  for (let i = 0; i < totalSlots; i++) {
    const isBravo = modeSpec.id === 'pvpve_2v2' && i >= 2;
    const team = isBravo ? 'bravo' : 'alpha';
    const baseAngle = isBravo ? Math.PI + (i - 2) * 0.45 : i * 0.45;
    const radius = isBravo ? 210 : 14 + i * 8;
    const sx = Math.cos(baseAngle) * radius;
    const sz = Math.sin(baseAngle) * radius - (isBravo ? 160 : 0);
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
      })
    );
  }

  // Populate initial Black-Box Salvage Vaults from nearby sectors (-1..1, -2..1)
  const seenVaultIds = new Set();
  for (let sz = -2; sz <= 1; sz++) {
    for (let sx = -1; sx <= 1; sx++) {
      const feats = getSectorFeatures(sx, sz, numericSeed);
      for (let f = 0; f < feats.length; f++) {
        const feat = feats[f];
        if (feat.type === 'salvage_vault' && !seenVaultIds.has(feat.id)) {
          seenVaultIds.add(feat.id);
          state.salvageVaults.push({
            id: feat.id,
            pos: [feat.x, feat.y + 1.8, feat.z],
            biomeId: feat.biomeId,
            salvageValue: feat.salvageValue || 320,
            winchProgress: 0,
            winchOwnerTeam: null,
            claimed: false,
          });
        }
      }
    }
  }

  // Spawn complementary deep-sea enemies + 1 migrating CHARYBDIS Trench Leviathan
  const enemySpawns = [
    { archetype: 'manta_drone', pos: [26, -24, -68] },
    { archetype: 'manta_drone', pos: [-38, -28, -84] },
    { archetype: 'dredge_walker', pos: [44, -95, -162] },
    { archetype: 'manta_drone', pos: [72, -62, -138] },
    { archetype: 'siren_angler', pos: [-54, -145, -190] },
    { archetype: 'dredge_walker', pos: [110, -195, -240] },
    { archetype: 'siren_angler', pos: [165, -260, -295] },
    { archetype: 'charybdis_leviathan', pos: [195, -310, -325] },
  ];
  for (let i = 0; i < enemySpawns.length; i++) {
    const sp = enemySpawns[i];
    const groundY = sampleSeabedHeight(sp.pos[0], sp.pos[2], numericSeed);
    const clampedY = Math.min(-12, Math.max(groundY + 5.5, sp.pos[1]));
    state.enemies.push(createEnemyEntity(`enemy_${i + 1}`, sp.archetype, [sp.pos[0], clampedY, sp.pos[2]], rng));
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

function spawnEnemyProjectile(state, enemy, dir, projType) {
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  const speed = spec.projectileSpeedMps;
  state.projectiles.push({
    id: `proj_${state.nextEntityId++}`,
    type: projType,
    ownerId: enemy.id,
    team: 'wild',
    pos: [enemy.pos[0] + dir[0] * (enemy.radiusM + 1.2), enemy.pos[1] + dir[1] * (enemy.radiusM + 1.2), enemy.pos[2] + dir[2] * (enemy.radiusM + 1.2)],
    prevPos: [enemy.pos[0], enemy.pos[1], enemy.pos[2]],
    vel: [dir[0] * speed, dir[1] * speed, dir[2] * speed],
    damage: spec.damage,
    resonance: spec.resonanceDamage,
    age: 0,
    maxAge: 3.4,
    radius: projType === 'plasma_orb' ? 1.8 : 0.7,
    targetId: null,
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

  // 1. Step all Diver-Mechs (human inputs or deterministic AI pilots)
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    stepStaggerTimers(p, dt);

    if (!p.alive) {
      p.respawnTimer -= dt;
      const world = sampleOceanWorld(p.pos[0], p.pos[2], state.seed);
      stepUnderwaterBody(p, {}, world, dt, { alive: false });
      if (p.respawnTimer <= 0) {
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
      continue;
    }

    const control = inputMap[p.id] || (!p.isHuman ? computeAIMechControl(p, state, dt) : {});
    if (control.toggleFloodlight) p.floodlightOn = !p.floodlightOn;

    const world = sampleOceanWorld(p.pos[0], p.pos[2], state.seed);

    // Check thermal vent proximity (recharges capacitor & eases crush stress in deep trenches)
    const ventHeated = world.biomeId === 'hydrothermal_trench' && Math.abs(p.pos[1] - world.seabedY) < 28;

    const physOut = stepUnderwaterBody(p, control, world, dt, {
      alive: true,
      staggered: p.staggerTimer > 0,
      upgrades: p.upgrades,
      ventHeated,
    });

    if (p.depthM > state.stats.maxDepthReachedM) {
      state.stats.maxDepthReachedM = p.depthM;
    }

    // Apply hydrostatic crush-depth damage when diving beyond rated crush depth without vent thermal relief
    if (physOut.crushDamagePerSec > 0 && !ventHeated) {
      p.hp = Math.max(1, p.hp - physOut.crushDamagePerSec * dt); // clamp to 1 during passive crush warning unless hit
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
    const lockTarget = findBestLockTarget(p.pos, basis.forward, hostiles);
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

    // Primary Cavitation Weapon (LMB)
    if (control.firePrimary && p.staggerTimer <= 0 && p.primaryCooldown <= 0 && p.capacitor >= spec.primary.capacitorCost) {
      p.primaryCooldown = spec.primary.cooldownSec;
      p.capacitor -= spec.primary.capacitorCost;
      p.animState = 'attack_primary';
      let aimDir = [...basis.forward];
      if (lockTarget) {
        const ldx = lockTarget.pos[0] - p.pos[0];
        const ldy = lockTarget.pos[1] - p.pos[1];
        const ldz = lockTarget.pos[2] - p.pos[2];
        const ld = Math.hypot(ldx, ldy, ldz) || 1;
        // Soft aim assist toward locked target
        aimDir = [ldx / ld, ldy / ld, ldz / ld];
      }
      state.projectiles.push({
        id: `proj_${state.nextEntityId++}`,
        type: 'cavitation_bolt',
        ownerId: p.id,
        team: p.team,
        pos: [p.pos[0] + aimDir[0] * 2.6, p.pos[1] + aimDir[1] * 2.6, p.pos[2] + aimDir[2] * 2.6],
        prevPos: [...p.pos],
        vel: [aimDir[0] * spec.primary.speedMps, aimDir[1] * spec.primary.speedMps, aimDir[2] * spec.primary.speedMps],
        damage: spec.primary.damage * dmgMult,
        resonance: spec.primary.resonance * resMult,
        age: 0,
        maxAge: spec.primary.rangeM / spec.primary.speedMps,
        radius: 0.9,
        targetId: null,
      });
      state.stats.whiffVfxCount++;
      pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'cavitation_bolt', pos: [...p.pos], ownerId: p.id });
    }

    // Tethered Anchor-Harpoon & Breach Rip (RMB)
    if (control.fireHarpoon && p.staggerTimer <= 0) {
      if (p.tether && p.tether.active) {
        // Trigger high-speed Reel-In or Breach Rip on tethered target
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
                state.hitStopTimer = Math.max(state.hitStopTimer, rip.hitStopMs / 1000);
                p.carriedSalvage += rip.salvageRipped;
                state.teamScores[p.team] = (state.teamScores[p.team] || 0) + rip.salvageRipped;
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
                });
              }
              p.tether = null;
            }
          } else {
            p.tether = null;
          }
        }
      } else if (p.harpoonCooldown <= 0 && p.capacitor >= spec.harpoon.capacitorCost) {
        p.harpoonCooldown = spec.harpoon.cooldownSec;
        p.capacitor -= spec.harpoon.capacitorCost;
        p.animState = 'harpoon_cast';
        let aimDir = [...basis.forward];
        if (lockTarget) {
          const ldx = lockTarget.pos[0] - p.pos[0];
          const ldy = lockTarget.pos[1] - p.pos[1];
          const ldz = lockTarget.pos[2] - p.pos[2];
          const ld = Math.hypot(ldx, ldy, ldz) || 1;
          aimDir = [ldx / ld, ldy / ld, ldz / ld];
        }
        state.projectiles.push({
          id: `proj_${state.nextEntityId++}`,
          type: 'harpoon',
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
        });
        state.stats.whiffVfxCount++;
        pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'harpoon', pos: [...p.pos], ownerId: p.id });
      }
    }

    // Update active tether anchor if attached to a moving enemy/mech
    if (p.tether && p.tether.active) {
      p.tether.age = (p.tether.age || 0) + dt;
      if (p.tether.targetType === 'entity') {
        const tEntity = hostiles.find((h) => h.id === p.tether.targetId);
        if (!tEntity || !tEntity.alive || p.tether.age > 5.5) {
          p.tether = null;
        } else {
          p.tether.anchorPos = [...tEntity.pos];
        }
      } else if (p.tether.age > 4.5) {
        p.tether = null;
      }
    }

    // Supercavitation Siege Torpedo Salvo (E)
    if (control.fireTorpedo && p.staggerTimer <= 0 && p.torpedoCooldown <= 0 && p.capacitor >= spec.torpedo.capacitorCost) {
      p.torpedoCooldown = spec.torpedo.cooldownSec;
      p.capacitor -= spec.torpedo.capacitorCost;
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
        });
      }
      state.stats.whiffVfxCount++;
      pushEvent(state, { kind: 'projectile_fire', audio: true, type: 'torpedo', pos: [...p.pos], ownerId: p.id });
    }

    // Active 3D Sonar Pulse (Q) — reveals silhouettes & returns 2*dist/1500 echo pings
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

      // Compute directional echo returns for audio/HUD
      const echoes = [];
      for (let h = 0; h < hostiles.length; h++) {
        const t = hostiles[h];
        const dist = Math.hypot(t.pos[0] - p.pos[0], t.pos[1] - p.pos[1], t.pos[2] - p.pos[2]);
        if (dist <= spec.sonar.radiusM) {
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
    }

    // Salvage Black-Box Vault cracking & Surface Lift-Bag Extraction
    for (let v = 0; v < state.salvageVaults.length; v++) {
      const vault = state.salvageVaults[v];
      if (vault.claimed) continue;
      const vd = Math.hypot(vault.pos[0] - p.pos[0], vault.pos[1] - p.pos[1], vault.pos[2] - p.pos[2]);
      if (vd < 24.0) {
        vault.winchOwnerTeam = p.team;
        const prevStep = Math.floor(vault.winchProgress * 4);
        vault.winchProgress = clamp(vault.winchProgress + dt / 8.0, 0, 1);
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
        if (vault.winchProgress >= 1.0) {
          vault.claimed = true;
          p.carriedSalvage += vault.salvageValue;
          state.teamScores[p.team] = (state.teamScores[p.team] || 0) + vault.salvageValue;
          pushEvent(state, {
            kind: 'salvage_claimed',
            audio: true,
            playerId: p.id,
            team: p.team,
            value: vault.salvageValue,
            pos: [...vault.pos],
          });
        }
      }
    }
  }

  // 2. Step all underwater enemies & migrating Charybdis Leviathan
  for (let i = 0; i < state.enemies.length; i++) {
    stepEnemyAI(
      state.enemies[i],
      state.players,
      state.seed,
      dt,
      (enemy, dir, pType) => spawnEnemyProjectile(state, enemy, dir, pType),
      (ac) => emitAcoustic(state, ac)
    );
  }

  // 3. Step projectiles with swept-segment CCD collision & torpedo water-drag steering
  const survivingProjectiles = [];
  for (let i = 0; i < state.projectiles.length; i++) {
    const pr = state.projectiles[i];
    pr.age += dt;
    if (pr.age >= pr.maxAge) continue;

    pr.prevPos[0] = pr.pos[0];
    pr.prevPos[1] = pr.pos[1];
    pr.prevPos[2] = pr.pos[2];

    // Homing torpedo steering
    if (pr.type === 'torpedo' && pr.targetId) {
      const target =
        state.enemies.find((e) => e.id === pr.targetId && e.alive) ||
        state.players.find((pl) => pl.id === pr.targetId && pl.alive);
      if (target) {
        const dx = target.pos[0] - pr.pos[0];
        const dy = target.pos[1] - pr.pos[1];
        const dz = target.pos[2] - pr.pos[2];
        const d = Math.hypot(dx, dy, dz) || 1;
        const desired = [(dx / d) * pr.speed, (dy / d) * pr.speed, (dz / d) * pr.speed];
        const steer = clamp(pr.turnRate * dt, 0, 1);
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

    // Seabed hit check (harpoons latch onto terrain for slingshot swinging!)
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
        pushEvent(state, { kind: 'impact', audio: true, type: pr.type, pos: [pr.pos[0], groundY, pr.pos[2]], damage: 0 });
      }
      continue;
    }

    // Swept CCD hit check against valid targets
    let hitEntity = null;
    const candidates = pr.team === 'wild' ? state.players : [...state.enemies, ...(state.mode === 'pvpve_2v2' ? state.players : [])];
    for (let c = 0; c < candidates.length; c++) {
      const target = candidates[c];
      if (!target.alive || target.id === pr.ownerId || target.team === pr.team) continue;
      const tHit = segmentSphereHit(pr.prevPos, pr.pos, target.pos, target.radiusM + pr.radius);
      if (tHit >= 0) {
        hitEntity = target;
        break;
      }
    }

    if (hitEntity) {
      const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
      const hitDir = [pr.vel[0] / vLen, pr.vel[1] / vLen, pr.vel[2] / vLen];
      const frontShield = hitEntity.archetype === 'dredge_walker' ? ENEMY_ARCHETYPES.dredge_walker.frontShieldReduction : 0;
      const res = applyCombatHit(hitEntity, {
        rawDamage: pr.damage,
        resonanceImpact: pr.resonance,
        attackerTeam: pr.team,
        attackerId: pr.ownerId,
        hitDir,
        isHarpoon: pr.type === 'harpoon',
        isTorpedo: pr.type === 'torpedo',
        frontShieldReduction: frontShield,
      });

      if (res.applied) {
        state.stats.hitImpactCount++;
        if (res.staggeredNow) state.stats.staggerBreaksCount++;
        if (res.hitStopMs > 0) {
          state.hitStopTimer = Math.max(state.hitStopTimer, res.hitStopMs / 1000);
        }

        // Attach harpoon tether on hit!
        if (pr.type === 'harpoon' && hitEntity.alive) {
          const owner = state.players.find((pl) => pl.id === pr.ownerId);
          if (owner && owner.alive) {
            const dist = Math.hypot(hitEntity.pos[0] - owner.pos[0], hitEntity.pos[1] - owner.pos[1], hitEntity.pos[2] - owner.pos[2]);
            owner.tether = {
              active: true,
              targetType: 'entity',
              targetId: hitEntity.id,
              anchorPos: [...hitEntity.pos],
              restLength: clamp(dist, 6, HARPOON_MAX_RANGE_M),
              reeling: hitEntity.staggerTimer > 0,
              age: 0,
            };
            pushEvent(state, { kind: 'harpoon_latch', audio: true, ownerId: owner.id, targetId: hitEntity.id, pos: [...hitEntity.pos] });
          }
        }

        // Award kill salvage & respawn timer
        if (res.killed) {
          if (hitEntity.kind === 'enemy') {
            const reward = ENEMY_ARCHETYPES[hitEntity.archetype]?.salvageReward || 150;
            if (pr.team === 'alpha' || pr.team === 'bravo') {
              state.teamScores[pr.team] = (state.teamScores[pr.team] || 0) + reward;
              const killer = state.players.find((pl) => pl.id === pr.ownerId);
              if (killer) {
                killer.kills++;
                killer.carriedSalvage += reward;
              }
            }
          } else if (hitEntity.kind === 'player') {
            hitEntity.respawnTimer = 6.0;
            const drop = Math.round(hitEntity.carriedSalvage * 0.5);
            hitEntity.carriedSalvage -= drop;
            if (pr.team === 'alpha' || pr.team === 'bravo') {
              state.teamScores[pr.team] = (state.teamScores[pr.team] || 0) + 180 + drop;
            }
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
          staggeredNow: res.staggeredNow,
          killed: res.killed,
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

  // 5. Check match victory condition
  if (state.matchStatus === 'active') {
    if (state.teamScores.alpha >= state.targetSalvage) {
      state.matchStatus = 'victory';
      state.winnerTeam = 'alpha';
    } else if (state.mode === 'pvpve_2v2' && state.teamScores.bravo >= state.targetSalvage) {
      state.matchStatus = 'victory';
      state.winnerTeam = 'bravo';
    }
  }

  return state;
}

/**
 * Compact serializable world snapshot for 20 Hz WebRTC RTCDataChannel / BroadcastChannel sync.
 */
export function encodeWorldSnapshot(state) {
  return {
    t: state.tick,
    s: Number(state.timeSec.toFixed(3)),
    m: state.mode,
    sd: state.seed,
    sc: [state.teamScores.alpha, state.teamScores.bravo],
    st: state.matchStatus,
    w: state.winnerTeam,
    pl: state.players.map((p) => ({
      id: p.id,
      nm: p.name,
      fr: p.frameId,
      tm: p.team,
      hu: p.isHuman ? 1 : 0,
      al: p.alive ? 1 : 0,
      p: [Math.round(p.pos[0] * 100) / 100, Math.round(p.pos[1] * 100) / 100, Math.round(p.pos[2] * 100) / 100],
      v: [Math.round(p.vel[0] * 100) / 100, Math.round(p.vel[1] * 100) / 100, Math.round(p.vel[2] * 100) / 100],
      r: [Math.round(p.yaw * 1000) / 1000, Math.round(p.pitch * 1000) / 1000, Math.round(p.roll * 1000) / 1000],
      hp: Math.round(p.hp),
      rs: Math.round(p.resonance),
      sg: Math.round(p.staggerTimer * 100) / 100,
      cp: Math.round(p.capacitor),
      fl: p.floodlightOn ? 1 : 0,
      an: p.animState,
      seq: p.lastInputSeq || 0,
    })),
    en: state.enemies.map((e) => ({
      id: e.id,
      ar: e.archetype,
      al: e.alive ? 1 : 0,
      p: [Math.round(e.pos[0] * 100) / 100, Math.round(e.pos[1] * 100) / 100, Math.round(e.pos[2] * 100) / 100],
      r: [Math.round(e.yaw * 1000) / 1000, Math.round(e.pitch * 1000) / 1000],
      hp: Math.round(e.hp),
      rs: Math.round(e.resonance),
      sg: Math.round(e.staggerTimer * 100) / 100,
      an: e.animState,
    })),
    vl: state.salvageVaults.map((v) => ({
      id: v.id,
      wp: Math.round(v.winchProgress * 100) / 100,
      cl: v.claimed ? 1 : 0,
    })),
  };
}

/**
 * Apply an authoritative host snapshot cleanly onto a client simulation state while
 * preserving local client-side prediction smoothness.
 */
export function applyWorldSnapshot(state, snap, localPlayerId = null) {
  if (!snap || typeof snap !== 'object') return state;
  state.teamScores.alpha = snap.sc?.[0] ?? state.teamScores.alpha;
  state.teamScores.bravo = snap.sc?.[1] ?? state.teamScores.bravo;
  state.matchStatus = snap.st || state.matchStatus;
  state.winnerTeam = snap.w ?? state.winnerTeam;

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
      const e = state.enemies.find((x) => x.id === se.id);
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
      }
    }
  }

  if (Array.isArray(snap.vl)) {
    for (let i = 0; i < snap.vl.length; i++) {
      const sv = snap.vl[i];
      const v = state.salvageVaults.find((x) => x.id === sv.id);
      if (v) {
        v.winchProgress = sv.wp;
        v.claimed = !!sv.cl;
      }
    }
  }

  return state;
}

export { EXTRACTION_WINCH_SEC };
