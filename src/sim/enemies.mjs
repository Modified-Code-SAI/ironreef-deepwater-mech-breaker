// Pure deterministic 3D underwater enemy AI, Charybdis Leviathan spine solver,
// and tactical AI Diver-Mech squadmate/rival controller. Zero DOM / Zero Three.js.

import { ENEMY_ARCHETYPES, MECH_CEILING_Y, MECH_FRAMES } from './constants.mjs';
import { clamp } from './prng.mjs';
import { sampleOceanWorld } from './world_gen.mjs';
import { stepStaggerTimers } from './combat.mjs';

export function createEnemyEntity(id, archetypeId, spawnPos, rng) {
  const spec = ENEMY_ARCHETYPES[archetypeId] || ENEMY_ARCHETYPES.manta_drone;
  const segments = [];
  if (spec.segmentCount) {
    for (let i = 0; i < spec.segmentCount; i++) {
      segments.push([spawnPos[0], spawnPos[1], spawnPos[2] + i * 3.4]);
    }
  }
  return {
    id,
    kind: 'enemy',
    archetype: spec.id,
    team: 'wild',
    alive: true,
    pos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    vel: [0, 0, 0],
    yaw: rng() * Math.PI * 2,
    pitch: 0,
    roll: 0,
    forwardVec: [0, 0, -1],
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    resonance: 0,
    maxResonance: spec.maxResonance,
    staggerTimer: 0,
    resonanceDecayTimer: 0,
    hitFlashTimer: 0,
    radiusM: spec.radiusM,
    fireCooldown: 1.0 + rng() * 1.5,
    telegraphTimer: 0,
    roarCooldown: 8.0 + rng() * 6.0,
    patrolAngle: rng() * Math.PI * 2,
    homePos: [spawnPos[0], spawnPos[1], spawnPos[2]],
    animState: 'swim',
    animPhase: rng() * Math.PI * 2,
    segments,
    lastAttackerId: null,
    lastAttackerTeam: null,
  };
}

/**
 * Step a hostile underwater creature/mech (Manta-Drone, Dredge-Walker, Siren Angler, or Charybdis Leviathan).
 */
export function stepEnemyAI(enemy, players, worldSeed, dt, spawnProjectileFn, emitAcousticFn) {
  if (!enemy.alive) return;
  const spec = ENEMY_ARCHETYPES[enemy.archetype];
  stepStaggerTimers(enemy, dt);

  // Find closest living player within aggro range
  let target = null;
  let bestDist = enemy.archetype === 'charybdis_leviathan' ? 320 : 175;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p.alive) continue;
    const d = Math.hypot(p.pos[0] - enemy.pos[0], p.pos[1] - enemy.pos[1], p.pos[2] - enemy.pos[2]);
    if (d < bestDist) {
      bestDist = d;
      target = p;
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
      // Aggressive 3D flanker: orbits laterally while closing to preferredRangeM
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
      // CHARYBDIS Trench Leviathan: sweeping S-curve charge passes + periodic acoustic roar
      enemy.patrolAngle += dt * 0.9;
      const speed = dist > 65 ? spec.chargeSpeedMps : spec.cruiseSpeedMps;
      const sway = Math.sin(enemy.patrolAngle * 1.6) * 0.55;
      desiredVel = [
        (dirX - dirZ * sway) * speed,
        (dirY + Math.cos(enemy.patrolAngle) * 0.22) * speed * 0.75,
        (dirZ + dirX * sway) * speed,
      ];
      enemy.animState = dist > 65 ? 'charge' : 'prowl';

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

    // Combat firing & Siren Angler telegraph
    enemy.fireCooldown = Math.max(0, enemy.fireCooldown - dt);
    if (dist <= spec.attackRangeM) {
      if (enemy.archetype === 'siren_angler') {
        if (enemy.telegraphTimer > 0) {
          enemy.telegraphTimer -= dt;
          if (enemy.telegraphTimer <= 0) {
            spawnProjectileFn(enemy, [dirX, dirY, dirZ], 'shock_lance');
            enemy.fireCooldown = spec.fireCooldownSec;
          }
        } else if (enemy.fireCooldown <= 0) {
          enemy.telegraphTimer = spec.telegraphSec;
        }
      } else if (enemy.fireCooldown <= 0) {
        spawnProjectileFn(enemy, [dirX, dirY, dirZ], enemy.archetype === 'charybdis_leviathan' ? 'plasma_orb' : 'enemy_bolt');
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

  // Smooth hydrodynamic acceleration
  const blend = clamp(dt * 3.2, 0, 1);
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

  // Choose highest-priority objective: hostile enemy/rival mech in range -> unclaimed salvage vault -> patrol
  let targetPos = null;
  let combatTarget = null;
  let bestScore = -1e9;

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

  if (combatTarget) {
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
    control.surge = 0.92;
    control.interactBeacon = dist < 24;
    if (dist > 95 && mech.capacitor > 68 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
  }

  // Periodic active sonar pings to illuminate deep terrain & feed acoustic telemetry
  if (mech.sonarCooldown <= 0 && mech.capacitor > 30 && ((Math.floor(state.timeSec) + (mech.slotIndex || 0) * 3) % 9 === 0)) {
    control.fireSonar = true;
  }

  return control;
}
