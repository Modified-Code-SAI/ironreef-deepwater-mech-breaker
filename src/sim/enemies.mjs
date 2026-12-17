// Pure deterministic 3D underwater enemy AI, Charybdis Leviathan spine solver,
// and tactical AI Diver-Mech squadmate/rival controller. Zero DOM / Zero Three.js.

import { ENEMY_ARCHETYPES, MECH_CEILING_Y, MECH_FRAMES } from './constants.mjs';
import { clamp } from './prng.mjs';
import { sampleOceanWorld } from './world_gen.mjs';
import { stepStaggerTimers } from './combat.mjs';

export function createEnemyEntity(id, archetypeId, spawnPos, rng, { isElite = false } = {}) {
  const spec = ENEMY_ARCHETYPES[archetypeId] || ENEMY_ARCHETYPES.manta_drone;
  const rand = typeof rng === 'function' ? rng : () => 0.5;
  const segments = [];
  if (spec.segmentCount) {
    for (let i = 0; i < spec.segmentCount; i++) {
      segments.push([spawnPos[0], spawnPos[1], spawnPos[2] + i * 3.4]);
    }
  }
  const maxHp = Math.round(spec.maxHp * (isElite ? 1.55 : 1.0));
  const maxResonance = Math.round(spec.maxResonance * (isElite ? 1.3 : 1.0));
  const yaw = rand() * Math.PI * 2;
  const fireCooldown = 1.0 + rand() * 1.5;
  const roarCooldown = 8.0 + rand() * 6.0;
  const patrolAngle = rand() * Math.PI * 2;
  const animPhase = rand() * Math.PI * 2;

  const entity = {
    id,
    kind: 'enemy',
    archetype: spec.id,
    team: 'wild',
    alive: true,
    isElite: !!isElite,
    damageMult: isElite ? 1.35 : 1.0,
    salvageMult: isElite ? 1.75 : 1.0,
    pos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    vel: [0, 0, 0],
    yaw,
    pitch: 0,
    roll: 0,
    forwardVec: [0, 0, -1],
    hp: maxHp,
    maxHp,
    resonance: 0,
    maxResonance,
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
    fireCooldown,
    telegraphTimer: 0,
    telegraphDir: [0, 0, -1],
    ramTelegraphTimer: 0,
    ramActiveTimer: 0,
    ramCooldown: 4.0 + (patrolAngle / (Math.PI * 2)) * 2.5,
    ramDir: [0, 0, -1],
    mortarCounter: 0,
    roarCooldown,
    patrolAngle,
    homePos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    animState: 'swim',
    animPhase,
    segments,
    lastAttackerId: null,
    lastAttackerTeam: null,
  };

  if (spec.id === 'charybdis_leviathan') {
    entity.phase = 1;
    entity.vortexTimer = 0;
    entity.vortexCooldown = 10.0;
    entity.phase3EscortsSpawned = false;
    entity.weakNodes = [
      { segIndex: 2, hp: 260, maxHp: 260, alive: true },
      { segIndex: 4, hp: 260, maxHp: 260, alive: true },
      { segIndex: 6, hp: 260, maxHp: 260, alive: true },
    ];
  }

  return entity;
}

/**
 * Step a hostile underwater creature/mech (Manta-Drone, Dredge-Walker, Siren Angler, or Charybdis Leviathan).
 */
export function stepEnemyAI(enemy, players, worldSeed, dt, spawnProjectileFn, emitAcousticFn, extraCtx = {}) {
  if (!enemy.alive) return;
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  stepStaggerTimers(enemy, dt);

  // Charybdis 3-phase threshold updates (1 -> 2 at <=65%, 2 -> 3 at <=30%)
  if (enemy.archetype === 'charybdis_leviathan') {
    const hpRatio = enemy.hp / (enemy.maxHp || 1);
    if (hpRatio <= 0.30) {
      enemy.phase = 3;
    } else if (hpRatio <= 0.65) {
      enemy.phase = Math.max(enemy.phase || 1, 2);
    } else {
      enemy.phase = enemy.phase || 1;
    }

    if (enemy.phase >= 3 && !enemy.phase3EscortsSpawned) {
      enemy.phase3EscortsSpawned = true;
      if (emitAcousticFn) {
        emitAcousticFn({
          type: 'leviathan_phase_3',
          origin: enemy.pos,
          radiusM: 760,
          sourceTeam: 'wild',
          sourceId: enemy.id,
          strength: 2.0,
        });
      }
      if (extraCtx.onBossEvent) {
        extraCtx.onBossEvent({ kind: 'leviathan_phase_3', enemy });
      }
    }
  }

  // Find closest target: Siren Anglers and Manta Drones prioritize active acoustic decoys!
  let target = null;
  const baseAggro = enemy.archetype === 'charybdis_leviathan' ? 320 : 175;
  let bestDist = baseAggro;

  if (
    Array.isArray(extraCtx.decoys) &&
    extraCtx.decoys.length > 0 &&
    (enemy.archetype === 'siren_angler' || enemy.archetype === 'manta_drone' || enemy.archetype === 'dredge_walker')
  ) {
    let bestDecoyDist = baseAggro + 25;
    for (let i = 0; i < extraCtx.decoys.length; i++) {
      const dec = extraCtx.decoys[i];
      if (!dec || !dec.alive) continue;
      const d = Math.hypot(dec.pos[0] - enemy.pos[0], dec.pos[1] - enemy.pos[1], dec.pos[2] - enemy.pos[2]);
      if (d < bestDecoyDist) {
        bestDecoyDist = d;
        target = dec;
      }
    }
  }

  if (!target) {
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive) continue;
      const d = Math.hypot(p.pos[0] - enemy.pos[0], p.pos[1] - enemy.pos[1], p.pos[2] - enemy.pos[2]);
      // Kelp canopy provides 45% shorter enemy detection radius
      const effectiveAggro = p.inKelpCanopy ? baseAggro * 0.55 : baseAggro;
      if (d < effectiveAggro && d < bestDist) {
        bestDist = d;
        target = p;
      }
    }
  }

  enemy.animPhase += dt * (enemy.staggerTimer > 0 ? 0.6 : 2.6);

  if (enemy.staggerTimer > 0) {
    // Staggered enemies drift slowly with exposed cores
    enemy.vel[0] *= Math.max(0, 1 - dt * 3.5);
    enemy.vel[1] *= Math.max(0, 1 - dt * 3.5);
    enemy.vel[2] *= Math.max(0, 1 - dt * 3.5);
    enemy.pos[0] += enemy.vel[0] * dt;
    enemy.pos[1] += enemy.vel[1] * dt;
    enemy.pos[2] += enemy.vel[2] * dt;
    enemy.animState = 'stagger';
    return;
  }

  const world = sampleOceanWorld(enemy.pos[0], enemy.pos[2], worldSeed);
  let desiredVel = [0, 0, 0];
  let ramBurstActive = false;

  if (target) {
    const dx = target.pos[0] - enemy.pos[0];
    const dy = target.pos[1] - enemy.pos[1];
    const dz = target.pos[2] - enemy.pos[2];
    const dist = Math.hypot(dx, dy, dz) || 1;
    const dirX = dx / dist;
    const dirY = dy / dist;
    const dirZ = dz / dist;

    // Face target smoothly
    const desiredYaw = Math.atan2(-dirX, -dirZ);
    let yawErr = desiredYaw - enemy.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    enemy.yaw += clamp(yawErr, -2.2 * dt, 2.2 * dt);
    enemy.pitch = clamp(Math.asin(clamp(dirY, -0.85, 0.85)), -0.75, 0.75);

    if (enemy.archetype === 'manta_drone') {
      // Aggressive 3D flanker with periodic 0.7s ram telegraph -> 0.45s high-speed 28 m/s ram
      enemy.ramCooldown = Math.max(0, (enemy.ramCooldown || 0) - dt);
      if (enemy.ramTelegraphTimer > 0) {
        enemy.ramTelegraphTimer = Math.max(0, enemy.ramTelegraphTimer - dt);
        enemy.ramDir = [dirX, dirY, dirZ];
        desiredVel = [-dirX * 3.5, dirY * 2.0, -dirZ * 3.5];
        enemy.animState = 'ram_telegraph';
        if (enemy.ramTelegraphTimer <= 0) {
          enemy.ramActiveTimer = 0.45;
        }
      } else if (enemy.ramActiveTimer > 0) {
        enemy.ramActiveTimer = Math.max(0, enemy.ramActiveTimer - dt);
        const rd = enemy.ramDir || [dirX, dirY, dirZ];
        desiredVel = [rd[0] * 28.0, rd[1] * 28.0, rd[2] * 28.0];
        ramBurstActive = true;
        enemy.animState = 'ram_attack';
        if (enemy.ramActiveTimer <= 0) {
          enemy.ramCooldown = 5.5;
        }
      } else if (dist < 56 && enemy.ramCooldown <= 0 && !(enemy.jammedTimer > 0)) {
        enemy.ramTelegraphTimer = 0.7;
        enemy.ramDir = [dirX, dirY, dirZ];
        desiredVel = [-dirX * 3.5, dirY * 2.0, -dirZ * 3.5];
        enemy.animState = 'ram_telegraph';
      } else {
        enemy.patrolAngle += dt * 1.45;
        const orbX = -dirZ * Math.cos(enemy.patrolAngle * 0.5) * 0.85;
        const orbZ = dirX * Math.cos(enemy.patrolAngle * 0.5) * 0.85;
        const radialSign = dist > spec.preferredRangeM ? 0.85 : dist < spec.preferredRangeM * 0.65 ? -0.6 : 0.1;
        desiredVel = [
          (dirX * radialSign + orbX) * spec.cruiseSpeedMps,
          (dirY * 0.75 + Math.sin(enemy.patrolAngle) * 0.25) * spec.cruiseSpeedMps,
          (dirZ * radialSign + orbZ) * spec.cruiseSpeedMps,
        ];
        enemy.animState = 'flank';
      }
    } else if (enemy.archetype === 'dredge_walker') {
      // Heavy seabed-anchored walker: hugs terrain and presents reactive front shield
      const approach = dist > spec.preferredRangeM ? 1.0 : 0.15;
      desiredVel = [
        dirX * spec.cruiseSpeedMps * approach,
        (world.seabedY + spec.radiusM - enemy.pos[1]) * 3.5,
        dirZ * spec.cruiseSpeedMps * approach,
      ];
      enemy.animState = 'march';
    } else if (enemy.archetype === 'siren_angler') {
      // Telegraph ambusher: hovers at mid-range, charges glowing shock-lance telegraph
      const holdSign = dist > spec.preferredRangeM ? 0.65 : dist < 34 ? -0.75 : 0.0;
      desiredVel = [
        dirX * spec.cruiseSpeedMps * holdSign - dirZ * 3.2,
        (target.pos[1] + 5.0 - enemy.pos[1]) * 0.6,
        dirZ * spec.cruiseSpeedMps * holdSign + dirX * 3.2,
      ];
      enemy.animState = enemy.telegraphTimer > 0 ? 'telegraph' : 'stalk';
    } else {
      // CHARYBDIS Trench Leviathan: sweeping S-curve charge passes + Phase 2+ Maelstrom Vortex
      enemy.patrolAngle += dt * (enemy.phase >= 3 ? 1.25 : 0.9);
      const speed = (dist > 65 ? spec.chargeSpeedMps : spec.cruiseSpeedMps) * (enemy.phase >= 3 ? 1.15 : 1.0);
      const sway = Math.sin(enemy.patrolAngle * 1.6) * 0.55;
      desiredVel = [
        (dirX - dirZ * sway) * speed,
        (dirY + Math.cos(enemy.patrolAngle) * 0.22) * speed * 0.75,
        (dirZ + dirX * sway) * speed,
      ];
      enemy.animState = enemy.vortexTimer > 0 ? 'vortex' : dist > 65 ? 'charge' : 'prowl';

      // Phase 2+ Maelstrom Vortex every 14s (5.0s duration + 6-orb radial shock ring at end)
      if ((enemy.phase || 1) >= 2) {
        if (enemy.vortexTimer > 0) {
          enemy.vortexTimer = Math.max(0, enemy.vortexTimer - dt);
          desiredVel[0] *= 0.45;
          desiredVel[1] *= 0.45;
          desiredVel[2] *= 0.45;
          if (enemy.vortexTimer <= 0 && spawnProjectileFn && !(enemy.jammedTimer > 0)) {
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * Math.PI * 2;
              spawnProjectileFn(enemy, [Math.cos(ang), 0, Math.sin(ang)], 'plasma_orb');
            }
          }
        } else {
          enemy.vortexCooldown = Math.max(0, (enemy.vortexCooldown ?? 10.0) - dt);
          if (enemy.vortexCooldown <= 0) {
            enemy.vortexTimer = 5.0;
            enemy.vortexCooldown = 14.0;
            if (emitAcousticFn) {
              emitAcousticFn({
                type: 'leviathan_vortex',
                origin: enemy.pos,
                radiusM: 680,
                sourceTeam: 'wild',
                sourceId: enemy.id,
                strength: 1.9,
              });
            }
            if (extraCtx.onBossEvent) {
              extraCtx.onBossEvent({ kind: 'leviathan_vortex', enemy, durationSec: 5.0 });
            }
          }
        }
      }

      enemy.roarCooldown -= dt;
      if (enemy.roarCooldown <= 0) {
        enemy.roarCooldown = 11.5;
        if (emitAcousticFn) {
          emitAcousticFn({
            type: 'leviathan_roar',
            origin: enemy.pos,
            radiusM: 680,
            sourceTeam: 'wild',
            sourceId: enemy.id,
            strength: 1.8,
          });
        }
      }
    }

    // Combat firing & Siren Angler telegraph (halted while EMP-jammed!)
    enemy.fireCooldown = Math.max(0, enemy.fireCooldown - dt);
    if (enemy.jammedTimer > 0) {
      enemy.telegraphTimer = 0;
    } else if (dist <= spec.attackRangeM) {
      if (enemy.archetype === 'siren_angler') {
        if (enemy.telegraphTimer > 0) {
          enemy.telegraphDir = [dirX, dirY, dirZ];
          enemy.telegraphTimer -= dt;
          if (enemy.telegraphTimer <= 0) {
            if (spawnProjectileFn) spawnProjectileFn(enemy, [...enemy.telegraphDir], 'shock_lance');
            enemy.fireCooldown = spec.fireCooldownSec;
          }
        } else if (enemy.fireCooldown <= 0) {
          enemy.telegraphTimer = spec.telegraphSec;
          enemy.telegraphDir = [dirX, dirY, dirZ];
        }
      } else if (enemy.archetype === 'dredge_walker') {
        if (enemy.fireCooldown <= 0) {
          enemy.mortarCounter = (enemy.mortarCounter || 0) + 1;
          const projType = enemy.mortarCounter % 2 === 0 ? 'enemy_mortar' : 'enemy_bolt';
          if (spawnProjectileFn) spawnProjectileFn(enemy, [dirX, dirY, dirZ], projType);
          enemy.fireCooldown = spec.fireCooldownSec;
        }
      } else if (enemy.fireCooldown <= 0) {
        if (spawnProjectileFn) {
          spawnProjectileFn(enemy, [dirX, dirY, dirZ], enemy.archetype === 'charybdis_leviathan' ? 'plasma_orb' : 'enemy_bolt');
        }
        enemy.fireCooldown = spec.fireCooldownSec;
      }
    }
  } else {
    // Organic ocean patrol / migration around home basin
    enemy.patrolAngle += dt * (enemy.archetype === 'charybdis_leviathan' ? 0.18 : 0.42);
    const patrolRadius = enemy.archetype === 'charybdis_leviathan' ? 140 : 48;
    const tx = enemy.homePos[0] + Math.cos(enemy.patrolAngle) * patrolRadius;
    const tz = enemy.homePos[2] + Math.sin(enemy.patrolAngle) * patrolRadius;
    const targetWorld = sampleOceanWorld(tx, tz, worldSeed);
    const ty = enemy.archetype === 'dredge_walker'
      ? targetWorld.seabedY + spec.radiusM
      : Math.min(MECH_CEILING_Y - 10, targetWorld.seabedY + (enemy.archetype === 'charybdis_leviathan' ? 28 : 14));
    const dx = tx - enemy.pos[0];
    const dy = ty - enemy.pos[1];
    const dz = tz - enemy.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    desiredVel = [
      (dx / len) * spec.cruiseSpeedMps * 0.65,
      (dy / len) * spec.cruiseSpeedMps * 0.55,
      (dz / len) * spec.cruiseSpeedMps * 0.65,
    ];
    enemy.yaw = Math.atan2(-desiredVel[0], -desiredVel[2]);
    enemy.animState = 'patrol';
  }

  // Smooth hydrodynamic acceleration (snappier during Manta ram burst)
  const blend = ramBurstActive ? clamp(dt * 18.0, 0, 1) : clamp(dt * 3.2, 0, 1);
  enemy.vel[0] += (desiredVel[0] - enemy.vel[0]) * blend;
  enemy.vel[1] += (desiredVel[1] - enemy.vel[1]) * blend;
  enemy.vel[2] += (desiredVel[2] - enemy.vel[2]) * blend;

  enemy.pos[0] += enemy.vel[0] * dt;
  enemy.pos[1] += enemy.vel[1] * dt;
  enemy.pos[2] += enemy.vel[2] * dt;

  // Keep submerged and above seabed
  enemy.pos[1] = clamp(enemy.pos[1], world.seabedY + spec.radiusM * 0.9, MECH_CEILING_Y - 4.0);
  enemy.forwardVec = [-Math.sin(enemy.yaw), Math.sin(enemy.pitch), -Math.cos(enemy.yaw)];

  // Multi-segment sinusoidal spine solver for CHARYBDIS Trench Leviathan
  if (enemy.segments && enemy.segments.length > 0) {
    enemy.segments[0][0] = enemy.pos[0];
    enemy.segments[0][1] = enemy.pos[1];
    enemy.segments[0][2] = enemy.pos[2];
    const segSpacing = 3.4;
    for (let i = 1; i < enemy.segments.length; i++) {
      const prev = enemy.segments[i - 1];
      const cur = enemy.segments[i];
      const dx = cur[0] - prev[0];
      const dy = cur[1] - prev[1];
      const dz = cur[2] - prev[2];
      const d = Math.hypot(dx, dy, dz) || 1;
      const swayOffset = Math.sin(enemy.animPhase * 1.8 - i * 0.72) * 0.45 * dt * 8.0;
      const nx = dx / d;
      const ny = dy / d;
      const nz = dz / d;
      cur[0] = prev[0] + nx * segSpacing - nz * swayOffset;
      cur[1] = prev[1] + ny * segSpacing;
      cur[2] = prev[2] + nz * segSpacing + nx * swayOffset;
    }
  }
}

/**
 * Deterministic tactical AI Diver-Mech pilot for solo/unfilled Co-op allies, 2v2 rivals,
 * and 100-episode automated bot QA playtesting.
 */
export function computeAIMechControl(mech, state, dt) {
  const spec = MECH_FRAMES[mech.frameId] || MECH_FRAMES.breaker;
  const control = {
    surge: 0,
    strafe: 0,
    heave: 0,
    yawDelta: 0,
    pitchDelta: 0,
    boost: false,
    firePrimary: false,
    fireHarpoon: false,
    fireTorpedo: false,
    fireSonar: false,
    reelIn: false,
    interactBeacon: false,
  };
  if (!mech.alive) return control;

  // Priority 0: Rescue nearby downed squadmates (< 45m, hold interactBeacon within 18m)
  let rescueTarget = null;
  let rescueDist = 45.0;
  for (let i = 0; i < state.players.length; i++) {
    const ally = state.players[i];
    if (ally.id === mech.id || ally.team !== mech.team || ally.alive) continue;
    const d = Math.hypot(ally.pos[0] - mech.pos[0], ally.pos[1] - mech.pos[1], ally.pos[2] - mech.pos[2]);
    if (d < rescueDist) {
      rescueDist = d;
      rescueTarget = ally;
    }
  }

  // Detect immediate telegraph / vortex threat for Quick-Boost evasion
  let threatEvade = false;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    const d = Math.hypot(e.pos[0] - mech.pos[0], e.pos[1] - mech.pos[1], e.pos[2] - mech.pos[2]);
    if (
      (e.telegraphTimer > 0 && d < 95) ||
      (e.ramTelegraphTimer > 0 && d < 65) ||
      (e.archetype === 'charybdis_leviathan' && e.vortexTimer > 0 && d < 110)
    ) {
      threatEvade = true;
      break;
    }
  }

  // Choose highest-priority objective: rescue downed ally -> active/ready Lift-Bag extraction -> hostile -> vault -> patrol
  let targetPos = null;
  let combatTarget = null;
  let extractionTarget = null;
  let bestScore = -1e9;

  if (rescueTarget) {
    targetPos = [rescueTarget.pos[0], rescueTarget.pos[1] + 2.0, rescueTarget.pos[2]];
  } else {
    // Check active team extraction to defend, or initiate Lift-Bag extraction when carrying >= 450 salvage
    const extractions = state.extractions || [];
    let bestExtDist = 1e9;
    for (let i = 0; i < extractions.length; i++) {
      const ex = extractions[i];
      const d = Math.hypot(ex.pos[0] - mech.pos[0], ex.pos[1] - mech.pos[1], ex.pos[2] - mech.pos[2]);
      if (ex.status === 'active' && ex.ownerTeam === mech.team && d < 140) {
        extractionTarget = ex;
        bestExtDist = d;
        break;
      }
      if ((mech.carriedSalvage || 0) >= 450 && ex.status === 'idle' && d < 240 && d < bestExtDist) {
        extractionTarget = ex;
        bestExtDist = d;
      }
    }

    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (!e.alive) continue;
      const d = Math.hypot(e.pos[0] - mech.pos[0], e.pos[1] - mech.pos[1], e.pos[2] - mech.pos[2]);
      const score = 200 - d + (e.staggerTimer > 0 ? 45 : 0);
      if (d < 160 && score > bestScore) {
        bestScore = score;
        combatTarget = e;
        targetPos = e.pos;
      }
    }

    // In 2v2 PvPvE, also engage rival squad diver-mechs
    if (state.mode === 'pvpve_2v2') {
      for (let i = 0; i < state.players.length; i++) {
        const other = state.players[i];
        if (!other.alive || other.team === mech.team || other.id === mech.id) continue;
        const d = Math.hypot(other.pos[0] - mech.pos[0], other.pos[1] - mech.pos[1], other.pos[2] - mech.pos[2]);
        const score = 225 - d + (other.carriedSalvage > 0 ? 55 : 0);
        if (d < 190 && score > bestScore) {
          bestScore = score;
          combatTarget = other;
          targetPos = other.pos;
        }
      }
    }

    // Prioritize moving to idle extraction zone with heavy cargo if no immediate close threat (< 65m)
    if (extractionTarget && (!combatTarget || bestExtDist < 36 || (extractionTarget.status === 'idle' && (mech.carriedSalvage || 0) >= 450))) {
      const threatNear = combatTarget
        ? Math.hypot(combatTarget.pos[0] - mech.pos[0], combatTarget.pos[1] - mech.pos[1], combatTarget.pos[2] - mech.pos[2]) < 55
        : false;
      if (!threatNear) {
        combatTarget = null;
        targetPos = [extractionTarget.pos[0], extractionTarget.pos[1] + 5.0, extractionTarget.pos[2]];
      }
    }
  }

  // Otherwise navigate toward active salvage vault
  if (!targetPos) {
    let bestVaultDist = 1e9;
    for (let i = 0; i < state.salvageVaults.length; i++) {
      const v = state.salvageVaults[i];
      if (v.claimed) continue;
      const d = Math.hypot(v.pos[0] - mech.pos[0], v.pos[1] - mech.pos[1], v.pos[2] - mech.pos[2]);
      if (d < bestVaultDist) {
        bestVaultDist = d;
        targetPos = [v.pos[0], v.pos[1] + 8.0, v.pos[2]];
      }
    }
  }

  if (!targetPos) {
    // Explore deeper ocean basins deterministically
    const t = state.timeSec * 0.25 + (mech.slotIndex || 0) * 1.7;
    targetPos = [Math.cos(t) * 180, -75 - (mech.slotIndex || 0) * 25, Math.sin(t) * 180 - 120];
  }

  const dx = targetPos[0] - mech.pos[0];
  const dy = targetPos[1] - mech.pos[1];
  const dz = targetPos[2] - mech.pos[2];
  const dist = Math.hypot(dx, dy, dz) || 1;

  const desiredYaw = Math.atan2(-dx, -dz);
  let yawErr = desiredYaw - mech.yaw;
  while (yawErr > Math.PI) yawErr -= Math.PI * 2;
  while (yawErr < -Math.PI) yawErr += Math.PI * 2;

  const desiredPitch = clamp(Math.asin(clamp(dy / dist, -0.75, 0.75)), -0.65, 0.65);
  const pitchErr = desiredPitch - mech.pitch;

  control.yawDelta = clamp(yawErr * 1.8, -1, 1);
  control.pitchDelta = clamp(pitchErr * 1.6, -1, 1);

  // Stay safe above crush depth when hull is below 45%
  if (mech.crushStress > 0.25 && mech.hp < mech.maxHp * 0.55) {
    control.heave = 1.0;
  } else {
    control.heave = clamp(dy * 0.08, -0.75, 0.75);
  }

  if (rescueTarget) {
    control.surge = dist > 12 ? 0.95 : 0.0;
    control.interactBeacon = rescueDist < 18.0;
  } else if (combatTarget) {
    control.surge = dist > 42 ? 0.95 : dist < 20 ? -0.55 : 0.25;
    control.strafe = Math.sin(state.timeSec * 1.6 + (mech.slotIndex || 0) * 2.1) * 0.85;
    if (dist > 65 && mech.capacitor > 55 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
    if (Math.abs(yawErr) < 0.34 && dist < spec.primary.rangeM) {
      control.firePrimary = true;
    }
    if (Math.abs(yawErr) < 0.26 && dist < 82 && mech.harpoonCooldown <= 0) {
      control.fireHarpoon = true;
    }
    if (mech.tether && mech.tether.active && combatTarget.staggerTimer > 0) {
      control.reelIn = true;
    }
    if (Math.abs(yawErr) < 0.38 && dist < 110 && mech.torpedoCooldown <= 0 && mech.capacitor > 40) {
      control.fireTorpedo = true;
    }
  } else {
    control.surge = dist > 14 ? 0.92 : 0.15;
    control.interactBeacon = dist < 24;
    if (dist > 95 && mech.capacitor > 68 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
  }

  // Quick-Boost evade incoming Siren telegraph, Manta ram telegraph, or Charybdis Vortex
  if (threatEvade && mech.boostCooldown <= 0 && mech.capacitor >= spec.boostCost) {
    control.boost = true;
    control.strafe = (mech.slotIndex || 0) % 2 === 0 ? 1.0 : -1.0;
  }

  // Periodic active sonar pings to illuminate deep terrain & feed acoustic telemetry
  if (mech.sonarCooldown <= 0 && mech.capacitor > 30 && ((Math.floor(state.timeSec) + (mech.slotIndex || 0) * 3) % 9 === 0)) {
    control.fireSonar = true;
  }

  return control;
}
