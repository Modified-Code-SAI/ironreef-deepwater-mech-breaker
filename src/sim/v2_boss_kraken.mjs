// Pure deterministic v2.0 Enemy Archetypes & 2nd Apex Boss:
// 1. enemy_leech_swarmer — Fast capacitor-draining pack latcher (instantly shattered by Parry)
// 2. enemy_shield_tender — Tether-beam +40% DR support drone for nearby elites/bosses
// 3. boss_kraken_core ("AEGIS KRAKEN-CORE") — 3-Phase Dreadnought-AI Apex Boss
// Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { resolveWorldCollisions3D } from './v16_world_colliders.mjs';

export const V2_ENEMY_SPECS = Object.freeze({
  leech_swarmer: {
    id: 'leech_swarmer', displayName: 'Leech-Swarmer Parasite', role: 'Capacitor-Drain Pack Hunter',
    modelPath: './assets/models/enemy_leech_swarmer.glb', maxHp: 135, maxResonance: 35, radiusM: 1.25,
    cruiseSpeedMps: 24.5, attackRangeM: 12, preferredRangeM: 3.5, fireCooldownSec: 1.6,
    projectileSpeedMps: 56, damage: 14, resonanceDamage: 5, drainCapPerSec: 16, salvageReward: 95, acousticSignature: 0.32,
  },
  shield_tender: {
    id: 'shield_tender', displayName: 'Aegis Shield-Tender Drone', role: 'Tether-Armor Support',
    modelPath: './assets/models/enemy_shield_tender.glb', maxHp: 340, maxResonance: 70, radiusM: 2.0,
    cruiseSpeedMps: 14.0, attackRangeM: 64, preferredRangeM: 36, tetherRangeM: 58, tetherDR: 0.40,
    fireCooldownSec: 2.4, projectileSpeedMps: 58, damage: 22, resonanceDamage: 8, salvageReward: 210, acousticSignature: 0.58,
  },
  kraken_core: {
    id: 'kraken_core', displayName: 'AEGIS KRAKEN-CORE', role: 'Dreadnought-AI Apex Boss',
    modelPath: './assets/models/boss_kraken_core.glb', maxHp: 3400, maxResonance: 250, radiusM: 7.2,
    cruiseSpeedMps: 11.5, attackRangeM: 135, preferredRangeM: 52, fireCooldownSec: 2.4, telegraphSec: 1.05,
    projectileSpeedMps: 86, damage: 78, resonanceDamage: 34, salvageReward: 1500, acousticSignature: 2.0,
  },
});

export function initV2EnemyFields(entity, archetypeId) {
  entity.telegraphType = null; // 'parryable' | 'unblockable' | null
  entity.shieldTenderBuffDR = 0;
  entity.shieldTenderId = null;
  if (archetypeId === 'leech_swarmer') {
    entity.latchedTargetId = null;
    entity.latchOffset = [0, 0, 0];
    entity.drainActive = false;
  } else if (archetypeId === 'shield_tender') {
    entity.tetherTargetId = null;
    entity.tetherRangeM = V2_ENEMY_SPECS.shield_tender.tetherRangeM;
    entity.tetherDR = V2_ENEMY_SPECS.shield_tender.tetherDR;
  } else if (archetypeId === 'kraken_core') {
    entity.phase = 1;
    entity.coreExposed = false;
    entity.pylonOrbitAngle = 0;
    entity.laserAngle = 0;
    entity.laserActiveTimer = 0;
    entity.laserCooldown = 6.5;
    entity.mineVolleyCooldown = 8.5;
    entity.phase1EscortsSpawned = false;
    entity.phase3SwarmersSpawned = false;
    entity.coolingPylons = [
      { id: `${entity.id}_pylon_0`, idx: 0, hp: 320, maxHp: 320, alive: true, pos: [entity.pos[0] + 10, entity.pos[1], entity.pos[2]], radiusM: 2.8 },
      { id: `${entity.id}_pylon_1`, idx: 1, hp: 320, maxHp: 320, alive: true, pos: [entity.pos[0] - 5, entity.pos[1], entity.pos[2] + 8.6], radiusM: 2.8 },
      { id: `${entity.id}_pylon_2`, idx: 2, hp: 320, maxHp: 320, alive: true, pos: [entity.pos[0] - 5, entity.pos[1], entity.pos[2] - 8.6], radiusM: 2.8 },
    ];
  }
  return entity;
}

export function updateKrakenPylonPositions(boss, dt = 0) {
  if (!boss || !Array.isArray(boss.coolingPylons)) return;
  boss.pylonOrbitAngle = (boss.pylonOrbitAngle || 0) + dt * (boss.phase >= 2 ? 0.65 : 0.42);
  for (let i = 0; i < boss.coolingPylons.length; i++) {
    const py = boss.coolingPylons[i];
    const ang = boss.pylonOrbitAngle + (i / 3) * Math.PI * 2;
    py.pos[0] = boss.pos[0] + Math.cos(ang) * 10.2;
    py.pos[1] = boss.pos[1] + 2.2 * Math.sin(boss.pylonOrbitAngle * 1.5 + i);
    py.pos[2] = boss.pos[2] + Math.sin(ang) * 10.2;
  }
}

export function stepLeechSwarmer(enemy, target, worldSample, dt, extraCtx = {}) {
  const spec = V2_ENEMY_SPECS.leech_swarmer;
  enemy.drainActive = false;
  enemy.telegraphType = null;
  if (!target || !target.alive) {
    enemy.latchedTargetId = null;
    enemy.patrolAngle += dt * 0.9;
    enemy.vel[0] = Math.cos(enemy.patrolAngle) * 10;
    enemy.vel[2] = Math.sin(enemy.patrolAngle) * 10;
    enemy.pos[0] += enemy.vel[0] * dt;
    enemy.pos[2] += enemy.vel[2] * dt;
    const postY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], extraCtx.seed || 1337);
    resolveWorldCollisions3D(enemy.pos, enemy.vel, enemy.radiusM || spec.radiusM, extraCtx.colliders, { seabedY: postY + 0.5, isNpc: true });
    enemy.pos[1] = clamp(enemy.pos[1], postY + 1.5, -5.0);
    enemy.animState = 'patrol';
    return;
  }
  const dx = target.pos[0] - enemy.pos[0], dy = target.pos[1] - enemy.pos[1], dz = target.pos[2] - enemy.pos[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  if (enemy.jammedTimer > 0) {
    enemy.latchedTargetId = null;
  } else if (dist <= 4.5 || enemy.latchedTargetId === target.id) {
    enemy.latchedTargetId = target.id;
    enemy.drainActive = true;
    enemy.telegraphType = 'parryable';
    enemy.animState = 'latch_drain';
    enemy.pos[0] = target.pos[0] - (dx / dist) * 1.8;
    enemy.pos[1] = target.pos[1] + 0.6;
    enemy.pos[2] = target.pos[2] - (dz / dist) * 1.8;
    enemy.vel = [...(target.vel || [0, 0, 0])];
    if (typeof extraCtx.onLeechDrain === 'function') {
      extraCtx.onLeechDrain({ enemy, target, capDrain: spec.drainCapPerSec * dt, hpDamage: spec.damage * (enemy.damageMult || 1) * dt });
    }
    return;
  }
  enemy.patrolAngle += dt * 3.8;
  const invD = 1 / dist, zig = Math.sin(enemy.patrolAngle) * 0.35;
  const blend = clamp(dt * 6.5, 0, 1);
  enemy.vel[0] += ((dx * invD - dz * invD * zig) * spec.cruiseSpeedMps - enemy.vel[0]) * blend;
  enemy.vel[1] += (dy * invD * spec.cruiseSpeedMps * 0.85 - enemy.vel[1]) * blend;
  enemy.vel[2] += ((dz * invD + dx * invD * zig) * spec.cruiseSpeedMps - enemy.vel[2]) * blend;
  enemy.pos[0] += enemy.vel[0] * dt;
  enemy.pos[1] += enemy.vel[1] * dt;
  enemy.pos[2] += enemy.vel[2] * dt;
  const postLeechY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], extraCtx.seed || 1337);
  resolveWorldCollisions3D(enemy.pos, enemy.vel, enemy.radiusM || spec.radiusM, extraCtx.colliders, { seabedY: postLeechY + 0.5, isNpc: true });
  enemy.pos[1] = clamp(enemy.pos[1], postLeechY + 1.5, -5.0);
  enemy.yaw = Math.atan2(-enemy.vel[0], -enemy.vel[2]);
  enemy.telegraphType = dist < 14 ? 'parryable' : null;
  enemy.animState = 'swarm_rush';
}

export function stepShieldTender(enemy, allEnemies, target, worldSample, dt, spawnProjectileFn, extraCtx = {}) {
  const spec = V2_ENEMY_SPECS.shield_tender;
  enemy.tetherTargetId = null;
  enemy.telegraphType = null;
  let bestAlly = null, bestScore = -1e9;
  if (Array.isArray(allEnemies) && !(enemy.jammedTimer > 0)) {
    if (enemy.packPriorityTargetId) {
      const prioTarget = allEnemies.find((o) => o && o.alive && o.id === enemy.packPriorityTargetId && o.id !== enemy.id);
      if (prioTarget) {
        const pd = Math.hypot(prioTarget.pos[0] - enemy.pos[0], prioTarget.pos[1] - enemy.pos[1], prioTarget.pos[2] - enemy.pos[2]);
        if (pd <= spec.tetherRangeM + 45) bestAlly = prioTarget;
      }
    }
    if (!bestAlly) {
      for (let i = 0; i < allEnemies.length; i++) {
        const o = allEnemies[i];
        if (!o || !o.alive || o.id === enemy.id || o.archetype === 'shield_tender') continue;
        const d = Math.hypot(o.pos[0] - enemy.pos[0], o.pos[1] - enemy.pos[1], o.pos[2] - enemy.pos[2]);
        if (d > spec.tetherRangeM + 25) continue;
        const prio = o.archetype === 'kraken_core' || o.archetype === 'charybdis_leviathan' ? 240 : o.isElite ? 150 : o.archetype === 'dredge_walker' ? 100 : 50;
        if (prio - d > bestScore) { bestScore = prio - d; bestAlly = o; }
      }
    }
  }
  enemy.patrolAngle += dt * 1.1;
  let desiredPos = [enemy.homePos[0] + Math.cos(enemy.patrolAngle * 0.5) * 32, enemy.homePos[1] + 6, enemy.homePos[2] + Math.sin(enemy.patrolAngle * 0.5) * 32];
  if (bestAlly) {
    const d = Math.hypot(bestAlly.pos[0] - enemy.pos[0], bestAlly.pos[1] - enemy.pos[1], bestAlly.pos[2] - enemy.pos[2]);
    if (d <= spec.tetherRangeM) {
      enemy.tetherTargetId = bestAlly.id;
      bestAlly.shieldTenderBuffDR = Math.max(bestAlly.shieldTenderBuffDR || 0, spec.tetherDR);
      bestAlly.shieldTenderId = enemy.id;
    }
    desiredPos = [bestAlly.pos[0] + Math.cos(enemy.patrolAngle) * 18, bestAlly.pos[1] + 7.5, bestAlly.pos[2] + Math.sin(enemy.patrolAngle) * 18];
    enemy.animState = enemy.tetherTargetId ? 'tether_shield' : 'escort';
  } else enemy.animState = 'patrol';

  const dx = desiredPos[0] - enemy.pos[0], dy = desiredPos[1] - enemy.pos[1], dz = desiredPos[2] - enemy.pos[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  const spd = Math.min(spec.cruiseSpeedMps, dist * 1.8), blend = clamp(dt * 3.8, 0, 1);
  enemy.vel[0] += ((dx / dist) * spd - enemy.vel[0]) * blend;
  enemy.vel[1] += ((dy / dist) * spd - enemy.vel[1]) * blend;
  enemy.vel[2] += ((dz / dist) * spd - enemy.vel[2]) * blend;
  enemy.pos[0] += enemy.vel[0] * dt;
  enemy.pos[1] += enemy.vel[1] * dt;
  enemy.pos[2] += enemy.vel[2] * dt;
  const postTenderY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], extraCtx.seed || 1337);
  resolveWorldCollisions3D(enemy.pos, enemy.vel, enemy.radiusM || spec.radiusM, extraCtx.colliders, { seabedY: postTenderY + 1.0, isNpc: true });
  enemy.pos[1] = clamp(enemy.pos[1], postTenderY + 3.0, -6.0);

  if (target && target.alive) {
    const tdx = target.pos[0] - enemy.pos[0], tdy = target.pos[1] - enemy.pos[1], tdz = target.pos[2] - enemy.pos[2];
    const tDist = Math.hypot(tdx, tdy, tdz) || 1;
    enemy.yaw = Math.atan2(-tdx, -tdz);
    enemy.fireCooldown = Math.max(0, (enemy.fireCooldown || 0) - dt);
    if (enemy.fireCooldown <= 0 && tDist <= spec.attackRangeM && !(enemy.jammedTimer > 0)) {
      enemy.fireCooldown = spec.fireCooldownSec;
      if (spawnProjectileFn) spawnProjectileFn(enemy, [tdx / tDist, tdy / tDist, tdz / tDist], 'enemy_bolt', 'parryable');
    }
  }
}

export function checkKrakenLaserGridHit(boss, playerPos, playerRadius = 1.65) {
  if (!boss || !boss.alive || !(boss.laserActiveTimer > 0) || !playerPos) return false;
  if (Math.abs(playerPos[1] - boss.pos[1]) > 4.6 + playerRadius) return false;
  const dx = playerPos[0] - boss.pos[0], dz = playerPos[2] - boss.pos[2];
  const radial = Math.hypot(dx, dz);
  if (radial < boss.radiusM * 0.6 || radial > 92.0) return false;
  const ang = boss.laserAngle || 0;
  return Math.abs(-dx * Math.sin(ang) + dz * Math.cos(ang)) <= 2.2 + playerRadius;
}

export function stepKrakenCore(boss, target, worldSample, dt, spawnProjectileFn, emitAcousticFn, extraCtx = {}) {
  const spec = V2_ENEMY_SPECS.kraken_core;
  const hpRatio = boss.hp / (boss.maxHp || 1);
  const prevPhase = boss.phase || 1;
  const nextPhase = hpRatio <= 0.30 ? 3 : hpRatio <= 0.65 ? Math.max(prevPhase, 2) : prevPhase;
  boss.phase = nextPhase;
  const prevExposed = Boolean(boss.coreExposed);
  boss.coreExposed = boss.phase >= 3 || (Array.isArray(boss.coolingPylons) && boss.coolingPylons.every((p) => !p.alive));
  if (boss.coreExposed && !prevExposed && boss.phase < 3 && extraCtx.onBossEvent) {
    extraCtx.onBossEvent({ kind: 'pylon_shattered', enemy: boss });
  }
  if (nextPhase !== prevPhase && extraCtx.onBossEvent) {
    extraCtx.onBossEvent({ kind: 'kraken_phase', enemy: boss, phase: nextPhase, prevPhase });
  }
  if (target && !boss.phase1EscortsSpawned) {
    boss.phase1EscortsSpawned = true;
    extraCtx.onBossEvent?.({ kind: 'kraken_spawn_escorts', enemy: boss, archetype: 'shield_tender', count: 2 });
  }
  if (boss.phase >= 3 && !boss.phase3SwarmersSpawned) {
    boss.phase3SwarmersSpawned = true;
    extraCtx.onBossEvent?.({ kind: 'kraken_spawn_escorts', enemy: boss, archetype: 'leech_swarmer', count: 3 });
    emitAcousticFn?.({ type: 'leviathan_roar', origin: boss.pos, radiusM: 760, sourceTeam: 'wild', sourceId: boss.id, strength: 2.0 });
  }
  updateKrakenPylonPositions(boss, dt);
  boss.telegraphType = null;

  if (!target || !target.alive) {
    boss.laserActiveTimer = 0;
    boss.patrolAngle += dt * 0.25;
    boss.pos[0] = boss.homePos[0] + Math.cos(boss.patrolAngle) * 28;
    const homeY = Math.min(boss.homePos[1] > -85 ? Math.max(boss.homePos[1], -14.0) : -95.0, boss.homePos[1]);
    boss.pos[1] = Math.min(homeY, boss.pos[1] + (homeY - boss.pos[1]) * clamp(dt * 1.5, 0, 1));
    boss.pos[2] = boss.homePos[2] + Math.sin(boss.patrolAngle) * 28;
    const postBossPatrolY = sampleSeabedHeight(boss.pos[0], boss.pos[2], extraCtx.seed || 1337);
    resolveWorldCollisions3D(boss.pos, boss.vel, boss.radiusM || spec.radiusM, extraCtx.colliders, { seabedY: postBossPatrolY + 3.0, isNpc: true });
    const patrolCeilY = boss.homePos[1] > -85 ? Math.max(postBossPatrolY + 10.0, -14.0) : Math.max(postBossPatrolY + 10.0, -95.0);
    boss.pos[1] = clamp(boss.pos[1], postBossPatrolY + 10.0, patrolCeilY);
    boss.animState = 'patrol';
    return;
  }

  const dx = target.pos[0] - boss.pos[0], dy = target.pos[1] - boss.pos[1], dz = target.pos[2] - boss.pos[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  const dirX = dx / dist, dirY = dy / dist, dirZ = dz / dist;
  boss.yaw = Math.atan2(-dirX, -dirZ);
  boss.pitch = clamp(Math.asin(clamp(dirY, -0.5, 0.5)), -0.45, 0.45);

  boss.patrolAngle += dt * (boss.phase >= 3 ? 1.15 : 0.6);
  const spd = spec.cruiseSpeedMps * (boss.phase >= 3 ? 1.45 : 1.0);
  const radialSign = dist > spec.preferredRangeM ? 0.75 : dist < 26 ? -0.45 : 0.1;
  const blend = clamp(dt * 2.8, 0, 1);
  boss.vel[0] += ((dirX * radialSign - dirZ * Math.sin(boss.patrolAngle) * 0.65) * spd - boss.vel[0]) * blend;
  boss.vel[1] += (clamp(target.pos[1] + 4 - boss.pos[1], -6, 6) * 0.75 - boss.vel[1]) * blend;
  boss.vel[2] += ((dirZ * radialSign + dirX * Math.sin(boss.patrolAngle) * 0.65) * spd - boss.vel[2]) * blend;
  boss.pos[0] += boss.vel[0] * dt;
  boss.pos[1] += boss.vel[1] * dt;
  boss.pos[2] += boss.vel[2] * dt;
  const postBossY = sampleSeabedHeight(boss.pos[0], boss.pos[2], extraCtx.seed || 1337);
  resolveWorldCollisions3D(boss.pos, boss.vel, boss.radiusM || spec.radiusM, extraCtx.colliders, { seabedY: postBossY + 3.0, isNpc: true });
  const ceilY = boss.homePos[1] > -85 ? Math.max(postBossY + 10.0, -14.0) : Math.max(postBossY + 10.0, -95.0);
  boss.pos[1] = clamp(boss.pos[1], postBossY + 10.0, ceilY);

  // Phase 2+: Rotating Crimson Unblockable Containment Laser Grid + Radial Magnetic Sea-Mine Volley
  if (boss.phase >= 2 && !(boss.jammedTimer > 0)) {
    if (boss.laserActiveTimer > 0) {
      boss.laserActiveTimer = Math.max(0, boss.laserActiveTimer - dt);
      boss.laserAngle = (boss.laserAngle || 0) + dt * (boss.phase >= 3 ? 0.85 : 0.62);
      boss.telegraphType = 'unblockable';
      boss.animState = 'laser_grid';
      if (boss.laserActiveTimer <= 0) {
        boss.postLaserExhaustTimer = 2.8;
      }
    } else if (boss.laserWindupTimer > 0) {
      boss.laserWindupTimer = Math.max(0, boss.laserWindupTimer - dt);
      boss.telegraphType = 'unblockable';
      boss.animState = 'laser_windup';
      if (boss.laserWindupTimer <= 0) {
        boss.laserActiveTimer = 4.2;
        boss.laserCooldown = boss.phase >= 3 ? 8.5 : 10.5;
      }
    } else {
      boss.laserCooldown = Math.max(0, (boss.laserCooldown ?? 6.5) - dt);
      if (boss.laserCooldown <= 0) {
        boss.laserWindupTimer = 0.55;
        boss.telegraphType = 'unblockable';
        boss.animState = 'laser_windup';
      }
    }
    boss.mineVolleyCooldown = Math.max(0, (boss.mineVolleyCooldown ?? 8.5) - dt);
    if (boss.mineVolleyCooldown <= 0) {
      boss.mineVolleyCooldown = boss.phase >= 3 ? 11.0 : 13.5;
      extraCtx.onBossEvent?.({ kind: 'kraken_mine_volley', enemy: boss, count: 4 });
    }
  }

  // Gold Parryable Targeting Lance Sweeps — mutexed with laser_grid so telegraphType is never overwritten!
  // Includes final 30% aim-lock freeze for fair dodge timing and 2.8s post-laser exhaust punish window.
  boss.fireCooldown = Math.max(0, (boss.fireCooldown || 0) - dt);
  if (boss.postLaserExhaustTimer > 0) {
    boss.postLaserExhaustTimer = Math.max(0, boss.postLaserExhaustTimer - dt);
    boss.animState = 'exhaust_window';
    boss.telegraphTimer = 0;
  } else if (boss.jammedTimer > 0) {
    boss.telegraphTimer = 0;
  } else if (boss.laserActiveTimer > 0 || boss.laserWindupTimer > 0) {
    boss.telegraphTimer = 0;
  } else if (dist <= spec.attackRangeM) {
    const startupTotal = boss.phase >= 3 ? 0.78 : spec.telegraphSec;
    if (boss.telegraphTimer > 0) {
      if (boss.telegraphTimer > startupTotal * 0.30) {
        boss.telegraphDir = [dirX, dirY, dirZ];
      }
      boss.telegraphTimer -= dt;
      boss.telegraphType = 'parryable';
      boss.animState = 'lance_telegraph';
      if (boss.telegraphTimer <= 0) {
        spawnProjectileFn?.(boss, [...boss.telegraphDir], 'kraken_lance', 'parryable');
        boss.fireCooldown = boss.phase >= 3 ? 1.55 : spec.fireCooldownSec;
      }
    } else if (boss.fireCooldown <= 0) {
      boss.telegraphTimer = startupTotal;
      boss.telegraphDir = [dirX, dirY, dirZ];
      boss.telegraphType = 'parryable';
      boss.animState = 'lance_telegraph';
    }
  }
}
