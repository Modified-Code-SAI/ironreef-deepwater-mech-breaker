// Pure deterministic 3D underwater enemy AI, Charybdis Leviathan spine solver,
// and tactical AI Diver-Mech squadmate/rival controller. Zero DOM / Zero Three.js.

import { ENEMY_ARCHETYPES, MECH_CEILING_Y, MECH_FRAMES } from './constants.mjs';
import { clamp } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { stepStaggerTimers } from './combat.mjs';
import {
  initV2EnemyFields,
  stepKrakenCore,
  stepLeechSwarmer,
  stepShieldTender,
} from './v2_boss_kraken.mjs';
import { assignEliteMutator, stepV3BotSquadBehavior } from './v3_pack_ai.mjs';
import {
  applyBoidsSeparationAndAvoidance,
  checkLineOfSight3D,
  isPointInSiltCloud,
  stepPerceptionState,
  tryAcquireAttackToken,
} from './v10_ai_director.mjs';
import { resolveWorldCollisions3D } from './v16_world_colliders.mjs';

export function createEnemyEntity(id, archetypeId, spawnPos, rng, { isElite = false, mutatorId = null } = {}) {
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

  initV2EnemyFields(entity, spec.id);
  entity.eliteMutator = null;
  entity.mutatorTelegraphType = null;
  entity.mutatorTelegraphColor = null;
  entity.carapaceDR = 0;
  entity.mutatorCooldown = 4.5;
  entity.packOrder = null;
  entity.packPriorityTargetId = null;
  if (mutatorId) {
    assignEliteMutator(entity, mutatorId);
  }

  return entity;
}

/**
 * Step a hostile underwater creature/mech (Manta-Drone, Dredge-Walker, Siren Angler, or Charybdis Leviathan).
 */
export function stepEnemyAI(enemy, players, worldSeed, dt, spawnProjectileFn, emitAcousticFn, extraCtx = {}) {
  if (!enemy.alive) return;
  if (enemy.hitStopTimer > 0) {
    enemy.hitStopTimer = Math.max(0, enemy.hitStopTimer - dt);
    return;
  }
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
  // Kraken-Core is strictly range-gated (<=140m) & depth-gated (<= -95m unless final boss combat)
  // so OP 01 sunlit Shelf I exploration stays peaceful.
  let target = null;
  const isKrakenNonBossOp =
    extraCtx.operationId === 'op_1_sunlit_shelf' || extraCtx.operationId === 'op_3_charybdis_abyss';
  const baseAggro =
    enemy.archetype === 'kraken_core'
      ? isKrakenNonBossOp
        ? 95
        : 140
      : enemy.archetype === 'charybdis_leviathan'
        ? 210
        : extraCtx.openWorldExplorer
          ? 78
          : 175;
  let bestDist = baseAggro;

  if (
    Array.isArray(extraCtx.decoys) &&
    extraCtx.decoys.length > 0 &&
    (enemy.archetype === 'siren_angler' ||
      enemy.archetype === 'manta_drone' ||
      enemy.archetype === 'dredge_walker' ||
      enemy.archetype === 'leech_swarmer')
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
    const isKrakenBossStage =
      extraCtx.operationId === 'op_4_apex_boss_raid' ||
      extraCtx.operationId === 'op_4_kraken_core' ||
      (extraCtx.operationId === 'op_2_dreadnought_purge' && (extraCtx.campaignStageIndex || 0) >= 2);
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (!p.alive) continue;
      if (extraCtx.dryDockSafeZone && Math.hypot(p.pos[0] - extraCtx.dryDockSafeZone.x, p.pos[2] - extraCtx.dryDockSafeZone.z) < extraCtx.dryDockSafeZone.radiusM) {
        continue;
      }
      if (enemy.archetype === 'kraken_core') {
        if (extraCtx.operationId === 'op_1_sunlit_shelf' && p.pos[1] > -120.0) continue;
        if (!isKrakenBossStage && p.pos[1] > -95.0) continue;
      }
      const d = Math.hypot(p.pos[0] - enemy.pos[0], p.pos[1] - enemy.pos[1], p.pos[2] - enemy.pos[2]);
      // Kelp canopy provides 45% shorter detection; silt clouds cut detection by 65%; Cursed Relics expand aggro
      const inSilt = isPointInSiltCloud(p.pos, extraCtx.siltClouds) || isPointInSiltCloud(enemy.pos, extraCtx.siltClouds);
      const curseAggro =
        enemy.archetype === 'kraken_core'
          ? 1.0
          : enemy.isElite
            ? (p.curseAggroMult || 1.0)
            : 1.0 + ((p.curseAggroMult || 1.0) - 1.0) * 0.45;
      const stealthMult = (p.inKelpCanopy ? 0.55 : 1.0) * (inSilt ? 0.35 : 1.0);
      const effectiveAggro = baseAggro * stealthMult * curseAggro;
      if (d >= effectiveAggro || d >= bestDist * curseAggro) continue;
      const hasLos =
        !extraCtx.tokenPool ||
        enemy.archetype === 'kraken_core' ||
        enemy.archetype === 'charybdis_leviathan' ||
        d < 22 ||
        checkLineOfSight3D(enemy.pos, p.pos, extraCtx.seed || worldSeed, extraCtx.colliders, 4);
      if (hasLos) {
        bestDist = d;
        target = p;
      }
    }
  }
  if (extraCtx.tokenPool && enemy.archetype !== 'kraken_core' && enemy.archetype !== 'charybdis_leviathan') {
    const alreadyEngaged = enemy.ramActiveTimer > 0 || enemy.ramTelegraphTimer > 0 || enemy.telegraphTimer > 0 || (target && bestDist < 35);
    if (alreadyEngaged) {
      enemy.alertState = 'COMBAT';
      enemy.alertMeter = 1.0;
      enemy.searchTimer = 10.0;
    } else if (!target && extraCtx.dryDockSafeZone && Math.hypot(enemy.pos[0] - extraCtx.dryDockSafeZone.x, enemy.pos[2] - extraCtx.dryDockSafeZone.z) < extraCtx.dryDockSafeZone.radiusM) {
      enemy.alertState = 'IDLE';
      enemy.alertMeter = 0;
    } else {
      stepPerceptionState(enemy, Boolean(target), bestDist, baseAggro, dt);
      if (enemy.alertState === 'SUSPICIOUS') target = null;
    }
  }

  enemy.animPhase += dt * (enemy.staggerTimer > 0 ? 0.6 : 2.6);

  if (enemy.staggerTimer > 0) {
    // Staggered enemies drift slowly with exposed cores (still resolve world collisions & seabed!)
    enemy.vel[0] *= Math.max(0, 1 - dt * 3.5);
    enemy.vel[1] *= Math.max(0, 1 - dt * 3.5);
    enemy.vel[2] *= Math.max(0, 1 - dt * 3.5);
    enemy.pos[0] += enemy.vel[0] * dt;
    enemy.pos[1] += enemy.vel[1] * dt;
    enemy.pos[2] += enemy.vel[2] * dt;
    const stagSeabedY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], worldSeed);
    resolveWorldCollisions3D(enemy.pos, enemy.vel, spec.radiusM, extraCtx.colliders, { seabedY: null, isNpc: true });
    const stagMinY = stagSeabedY + spec.radiusM * 0.9;
    enemy.pos[1] = clamp(enemy.pos[1], stagMinY, Math.max(stagMinY, MECH_CEILING_Y - 4.0));
    enemy.telegraphType = null;
    enemy.animState = 'stagger';
    return;
  }

  const world = { seabedY: sampleSeabedHeight(enemy.pos[0], enemy.pos[2], worldSeed) };
  const v2Ctx = extraCtx.seed ? extraCtx : { ...extraCtx, seed: worldSeed };

  // Dispatch v2.0 enemy archetypes & AEGIS KRAKEN-CORE boss
  if (enemy.archetype === 'leech_swarmer') {
    let leechTarget = target;
    if (!leechTarget && enemy.packOrder?.type === 'converge_heat' && enemy.packOrder.carrierId) {
      leechTarget = players.find((p) => p && p.alive && p.id === enemy.packOrder.carrierId) || null;
    }
    stepLeechSwarmer(enemy, leechTarget, world, dt, v2Ctx);
    enemy.forwardVec = [-Math.sin(enemy.yaw), Math.sin(enemy.pitch), -Math.cos(enemy.yaw)];
    return;
  }
  if (enemy.archetype === 'shield_tender') {
    stepShieldTender(enemy, extraCtx.allEnemies, target, world, dt, spawnProjectileFn, v2Ctx);
    enemy.forwardVec = [-Math.sin(enemy.yaw), Math.sin(enemy.pitch), -Math.cos(enemy.yaw)];
    return;
  }
  if (enemy.archetype === 'kraken_core') {
    stepKrakenCore(enemy, target, world, dt, spawnProjectileFn, emitAcousticFn, v2Ctx);
    enemy.forwardVec = [-Math.sin(enemy.yaw), Math.sin(enemy.pitch), -Math.cos(enemy.yaw)];
    return;
  }

  enemy.telegraphType = null;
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
      // Aggressive 3D flanker with periodic 0.7s ram telegraph (final 30% aim-locked!) -> 0.45s high-speed 28 m/s ram
      enemy.ramCooldown = Math.max(0, (enemy.ramCooldown || 0) - dt);
      if (enemy.ramTelegraphTimer > 0) {
        enemy.ramTelegraphTimer = Math.max(0, enemy.ramTelegraphTimer - dt);
        if (enemy.ramTelegraphTimer > 0.7 * 0.30) {
          enemy.ramDir = [dirX, dirY, dirZ];
        }
        desiredVel = [-dirX * 3.5, dirY * 2.0, -dirZ * 3.5];
        enemy.telegraphType = 'parryable';
        enemy.animState = 'ram_telegraph';
        if (enemy.ramTelegraphTimer <= 0) {
          enemy.ramActiveTimer = 0.45;
          enemy._ramHitDealt = false;
        }
      } else if (enemy.ramActiveTimer > 0) {
        enemy.ramActiveTimer = Math.max(0, enemy.ramActiveTimer - dt);
        const rd = enemy.ramDir || [dirX, dirY, dirZ];
        desiredVel = [rd[0] * 28.0, rd[1] * 28.0, rd[2] * 28.0];
        ramBurstActive = true;
        enemy.telegraphType = 'parryable';
        enemy.animState = 'ram_attack';
        if (!enemy._ramHitDealt && dist <= enemy.radiusM + (target.radiusM || 1.7) + 2.0 && typeof extraCtx.onEnemyRamHit === 'function') {
          enemy._ramHitDealt = true;
          extraCtx.onEnemyRamHit({ enemy, target, telegraphType: 'parryable' });
        }
        if (enemy.ramActiveTimer <= 0) {
          enemy.ramCooldown = 5.5;
        }
      } else if (dist < 56 && enemy.ramCooldown <= 0 && !(enemy.jammedTimer > 0)) {
        const canRam = !extraCtx.tokenPool || tryAcquireAttackToken(extraCtx.tokenPool, enemy.id, 'melee', { isElite: enemy.isElite, rng: extraCtx.rng });
        if (canRam) {
          enemy.ramTelegraphTimer = 0.7;
          enemy.ramDir = [dirX, dirY, dirZ];
          desiredVel = [-dirX * 3.5, dirY * 2.0, -dirZ * 3.5];
          enemy.telegraphType = 'parryable';
          enemy.animState = 'ram_telegraph';
        } else {
          desiredVel = [-dirZ * spec.cruiseSpeedMps * 0.75, dirY * 2.0, dirX * spec.cruiseSpeedMps * 0.75];
          enemy.animState = 'flank';
        }
      } else {
        enemy.patrolAngle += dt * 1.45;
        const flankSign = enemy.packOrder?.type === 'flank_arc' ? (enemy.packOrder.flankSign || 1) : 1;
        const orbitBlend = enemy.packOrder?.type === 'flank_arc'
          ? flankSign * (0.42 + 0.36 * Math.abs(Math.sin(enemy.patrolAngle * 0.6)))
          : Math.cos(enemy.patrolAngle * 0.5) * 0.85;
        const prefR = enemy.packOrder?.type === 'flank_arc' ? (enemy.packOrder.orbitRadiusM || spec.preferredRangeM) : spec.preferredRangeM;
        const orbX = -dirZ * orbitBlend;
        const orbZ = dirX * orbitBlend;
        const radialSign = dist > prefR ? 0.85 : dist < prefR * 0.65 ? -0.6 : 0.1;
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

      // Phase 2+ Maelstrom Vortex every 14s (5.0s duration + 3D helical 6-orb ring + 2.5s exhaust punish window)
      if ((enemy.phase || 1) >= 2 && !enemy._p2TransitionEmitted) {
        enemy._p2TransitionEmitted = true;
        extraCtx.onBossEvent?.({ kind: 'leviathan_phase', enemy, phase: 2 });
        emitAcousticFn?.({ type: 'leviathan_roar', origin: enemy.pos, radiusM: 760, sourceTeam: 'wild', sourceId: enemy.id, strength: 2.0 });
      }
      if (enemy.postVortexExhaustTimer > 0) {
        enemy.postVortexExhaustTimer = Math.max(0, enemy.postVortexExhaustTimer - dt);
        enemy.animState = 'exhaust_window';
        desiredVel[0] *= 0.25; desiredVel[1] *= 0.25; desiredVel[2] *= 0.25;
      } else if ((enemy.phase || 1) >= 2) {
        if (enemy.vortexTimer > 0) {
          enemy.vortexTimer = Math.max(0, enemy.vortexTimer - dt);
          enemy.telegraphType = 'unblockable';
          desiredVel[0] *= 0.45;
          desiredVel[1] *= 0.45;
          desiredVel[2] *= 0.45;
          if (enemy.vortexTimer <= 0 && spawnProjectileFn && !(enemy.jammedTimer > 0)) {
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * Math.PI * 2;
              const elevY = k % 2 === 0 ? 0.16 : -0.14;
              const nrm = Math.hypot(Math.cos(ang), elevY, Math.sin(ang)) || 1;
              spawnProjectileFn(enemy, [Math.cos(ang) / nrm, elevY / nrm, Math.sin(ang) / nrm], 'plasma_orb', 'parryable');
            }
            enemy.postVortexExhaustTimer = 2.5;
          }
        } else {
          enemy.vortexCooldown = Math.max(0, (enemy.vortexCooldown ?? 10.0) - dt);
          if (enemy.vortexCooldown <= 0) {
            enemy.vortexTimer = 5.0;
            enemy.vortexCooldown = 14.0;
            enemy.telegraphType = 'unblockable';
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
    const computeAimDir = (projSpd = 68) => {
      if (!extraCtx.tokenPool || !Array.isArray(target.vel)) return [dirX, dirY, dirZ];
      const leadT = clamp((dist / Math.max(20, projSpd)) * 0.65, 0, 0.75);
      const lx = target.pos[0] + target.vel[0] * leadT - enemy.pos[0];
      const ly = target.pos[1] + target.vel[1] * leadT - enemy.pos[1];
      const lz = target.pos[2] + target.vel[2] * leadT - enemy.pos[2];
      const ll = Math.hypot(lx, ly, lz) || 1;
      return [lx / ll, ly / ll, lz / ll];
    };
    const canFireRanged = () =>
      !extraCtx.tokenPool ||
      enemy.archetype === 'charybdis_leviathan' ||
      tryAcquireAttackToken(extraCtx.tokenPool, enemy.id, 'ranged', { isElite: enemy.isElite, rng: extraCtx.rng });
    if (enemy.jammedTimer > 0) {
      enemy.telegraphTimer = 0;
    } else if (dist <= spec.attackRangeM) {
      if (enemy.archetype === 'siren_angler') {
        if (enemy.telegraphTimer > 0) {
          // Final 30% aim-lock freeze so player dodges are honestly rewarded
          if (enemy.telegraphTimer > spec.telegraphSec * 0.30) {
            enemy.telegraphDir = computeAimDir(95);
          }
          enemy.telegraphType = 'parryable';
          enemy.telegraphTimer -= dt;
          if (enemy.telegraphTimer <= 0) {
            if (spawnProjectileFn) spawnProjectileFn(enemy, [...enemy.telegraphDir], 'shock_lance', 'parryable');
            enemy.fireCooldown = spec.fireCooldownSec;
          }
        } else if (enemy.fireCooldown <= 0 && canFireRanged()) {
          enemy.telegraphTimer = spec.telegraphSec;
          enemy.telegraphDir = computeAimDir(95);
          enemy.telegraphType = 'parryable';
        }
      } else if (enemy.archetype === 'dredge_walker') {
        if (enemy.mortarWindupTimer > 0) {
          enemy.mortarWindupTimer = Math.max(0, enemy.mortarWindupTimer - dt);
          enemy.telegraphType = 'unblockable';
          if (enemy.mortarWindupTimer <= 0) {
            if (spawnProjectileFn) spawnProjectileFn(enemy, [...(enemy.mortarDir || computeAimDir(44))], 'enemy_mortar', 'unblockable');
            enemy.fireCooldown = spec.fireCooldownSec;
          }
        } else if (enemy.fireCooldown <= 0 && canFireRanged()) {
          enemy.mortarCounter = (enemy.mortarCounter || 0) + 1;
          const projType = enemy.mortarCounter % 2 === 0 ? 'enemy_mortar' : 'enemy_bolt';
          const tType = projType === 'enemy_mortar' ? 'unblockable' : 'parryable';
          const aimD = computeAimDir(projType === 'enemy_mortar' ? 44 : 62);
          if (projType === 'enemy_mortar' && extraCtx.windupTelegraphs) {
            enemy.mortarWindupTimer = 0.80;
            enemy.mortarDir = aimD;
            enemy.telegraphType = 'unblockable';
          } else {
            enemy.telegraphType = tType;
            if (spawnProjectileFn) spawnProjectileFn(enemy, aimD, projType, tType);
            enemy.fireCooldown = spec.fireCooldownSec;
          }
        }
      } else if (enemy.fireCooldown <= 0 && canFireRanged()) {
        const pType = enemy.archetype === 'charybdis_leviathan' ? 'plasma_orb' : 'enemy_bolt';
        if (spawnProjectileFn) {
          spawnProjectileFn(enemy, computeAimDir(pType === 'plasma_orb' ? 48 : 66), pType, 'parryable');
        }
        enemy.fireCooldown = spec.fireCooldownSec;
      }
    }
  } else if (enemy.packOrder?.type === 'converge_heat' && Array.isArray(enemy.packOrder.targetPos)) {
    // Acoustic Pack-Tactics convergence on Dive-Bell or Cursed Relic carrier acoustic heat!
    const hp = enemy.packOrder.targetPos;
    const dx = hp[0] - enemy.pos[0];
    const dy = hp[1] - enemy.pos[1];
    const dz = hp[2] - enemy.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const spd = spec.cruiseSpeedMps * (enemy.isElite ? 1.05 : 0.9);
    desiredVel = [
      (dx / len) * spd,
      enemy.archetype === 'dredge_walker' ? (world.seabedY + spec.radiusM - enemy.pos[1]) * 3.0 : (dy / len) * spd * 0.75,
      (dz / len) * spd,
    ];
    enemy.yaw = Math.atan2(-desiredVel[0], -desiredVel[2]);
    enemy.animState = enemy.archetype === 'siren_angler' ? 'stalk' : 'converge';
  } else {
    // Organic ocean patrol / migration around home basin
    enemy.patrolAngle += dt * (enemy.archetype === 'charybdis_leviathan' ? 0.18 : 0.42);
    const patrolRadius = enemy.archetype === 'charybdis_leviathan' ? 140 : 48;
    const tx = enemy.homePos[0] + Math.cos(enemy.patrolAngle) * patrolRadius;
    const tz = enemy.homePos[2] + Math.sin(enemy.patrolAngle) * patrolRadius;
    const targetSeabedY = sampleSeabedHeight(tx, tz, worldSeed);
    const ty = enemy.archetype === 'dredge_walker'
      ? targetSeabedY + spec.radiusM
      : Math.min(MECH_CEILING_Y - 10, targetSeabedY + (enemy.archetype === 'charybdis_leviathan' ? 28 : 14));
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

  // Smooth hydrodynamic acceleration (snappier during Manta ram burst) + Boids separation & collider avoidance
  const blend = ramBurstActive ? clamp(dt * 18.0, 0, 1) : clamp(dt * 3.2, 0, 1);
  enemy.vel[0] += (desiredVel[0] - enemy.vel[0]) * blend;
  enemy.vel[1] += (desiredVel[1] - enemy.vel[1]) * blend;
  enemy.vel[2] += (desiredVel[2] - enemy.vel[2]) * blend;
  if (extraCtx.tokenPool && enemy.archetype !== 'charybdis_leviathan' && enemy.archetype !== 'kraken_core') {
    applyBoidsSeparationAndAvoidance(enemy, extraCtx.allEnemies, extraCtx.colliders, dt);
  }

  enemy.pos[0] += enemy.vel[0] * dt;
  enemy.pos[1] += enemy.vel[1] * dt;
  enemy.pos[2] += enemy.vel[2] * dt;

  // Resolve real-world 3D collisions & re-sample seabed at NEW (x, z) AFTER position integration
  const postSeabedY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], worldSeed);
  resolveWorldCollisions3D(enemy.pos, enemy.vel, spec.radiusM, extraCtx.colliders, { seabedY: null, isNpc: true });
  const enMinY = sampleSeabedHeight(enemy.pos[0], enemy.pos[2], worldSeed) + spec.radiusM * 0.9;
  enemy.pos[1] = clamp(enemy.pos[1], enMinY, Math.max(enMinY, MECH_CEILING_Y - 4.0));
  enemy.forwardVec = [-Math.sin(enemy.yaw), Math.sin(enemy.pitch), -Math.cos(enemy.yaw)];

  // Multi-segment sinusoidal spine solver for CHARYBDIS Trench Leviathan (every segment grounded above seabed)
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
      const segRadius = Math.max(2.0, (spec.radiusM || 5.2) * (1.0 - i * 0.06));
      const segSeabedY = sampleSeabedHeight(cur[0], cur[2], worldSeed);
      const segMinY = segSeabedY + segRadius;
      cur[1] = clamp(cur[1], segMinY, Math.max(segMinY, MECH_CEILING_Y - 4.0));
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
    parry: false,
    magLock: false,
    overdrive: false,
    chooseAugment: null,
    diveBellAction: null,
  };
  if (!mech.alive) return control;

  // v3.0 AI squad behavior: escort Cursed Relic carriers, honor Quick-Pings, rally/vote at Dive-Bells
  const v3Squad = stepV3BotSquadBehavior(mech, state, dt);
  if (v3Squad.diveBellAction) {
    control.diveBellAction = v3Squad.diveBellAction;
  }

  // Auto-select pending Field Augment draft card for AI wingmen
  if (Array.isArray(mech.pendingAugmentDraft) && mech.pendingAugmentDraft.length > 0) {
    control.chooseAugment = 0;
  }

  // Check active squad Quick-Ping command ({ type: 'attack'|'extract'|'regroup'|'relic', pos })
  let activePing = null;
  if (Array.isArray(state.activePings)) {
    for (let i = state.activePings.length - 1; i >= 0; i--) {
      const pg = state.activePings[i];
      if (pg && pg.team === mech.team && (pg.age || 0) < (pg.maxAge || 14)) {
        activePing = pg;
        break;
      }
    }
  }

  // Detect if this AI mech is a Leashed Escort Wingman supporting a human teammate on its squad
  const humanLeader = !mech.isHuman
    ? (state.players || []).find((pl) => pl && pl.isHuman && pl.team === mech.team) || null
    : null;
  const isEscortWingman = Boolean(humanLeader);
  const leaderAlive = Boolean(humanLeader && humanLeader.alive);
  const distToLeader = leaderAlive
    ? Math.hypot(humanLeader.pos[0] - mech.pos[0], humanLeader.pos[1] - mech.pos[1], humanLeader.pos[2] - mech.pos[2])
    : 0;

  // Priority 0: Rescue nearby downed squadmates (< 55m for escort wingmen, < 45m otherwise; hold interactBeacon within 18m)
  let rescueTarget = null;
  let rescueDist = isEscortWingman ? 55.0 : 45.0;
  for (let i = 0; i < state.players.length; i++) {
    const ally = state.players[i];
    if (ally.id === mech.id || ally.team !== mech.team || ally.alive) continue;
    const d = Math.hypot(ally.pos[0] - mech.pos[0], ally.pos[1] - mech.pos[1], ally.pos[2] - mech.pos[2]);
    if (d < rescueDist) {
      rescueDist = d;
      rescueTarget = ally;
    }
  }

  // Detect immediate parryable or unblockable threats for Counter-Pulse Parry / Quick-Boost / Mag-Lock
  let threatEvade = false;
  let shouldParry = false;
  let vortexNear = false;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (!e.alive) continue;
    const d = Math.hypot(e.pos[0] - mech.pos[0], e.pos[1] - mech.pos[1], e.pos[2] - mech.pos[2]);
    if (e.archetype === 'leech_swarmer' && (e.latchedTargetId === mech.id || d < 8.0)) {
      shouldParry = true;
    }
    if (e.telegraphType === 'parryable' && ((e.telegraphTimer > 0 && e.telegraphTimer <= 0.24 && d < 105) || (e.ramActiveTimer > 0 && d < 24))) {
      shouldParry = true;
    }
    if (
      (e.telegraphTimer > 0 && d < 95) ||
      (e.ramTelegraphTimer > 0 && d < 65) ||
      (e.archetype === 'charybdis_leviathan' && e.vortexTimer > 0 && d < 110) ||
      (e.archetype === 'kraken_core' && e.laserActiveTimer > 0 && d < 95)
    ) {
      threatEvade = true;
      if (e.archetype === 'charybdis_leviathan' && e.vortexTimer > 0 && d < 115) vortexNear = true;
    }
  }
  if (!shouldParry && Array.isArray(state.projectiles)) {
    for (let i = 0; i < state.projectiles.length; i++) {
      const pr = state.projectiles[i];
      if (!pr || pr.team === mech.team || pr.telegraphType === 'unblockable') continue;
      const dx = mech.pos[0] - pr.pos[0];
      const dy = mech.pos[1] - pr.pos[1];
      const dz = mech.pos[2] - pr.pos[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 22 && d > 0.5) {
        const approach = (dx * pr.vel[0] + dy * pr.vel[1] + dz * pr.vel[2]) / d;
        if (approach > 12) {
          shouldParry = true;
          break;
        }
      }
    }
  }
  if (shouldParry && mech.parryBuffer && mech.parryBuffer.isReady) {
    control.parry = true;
  }
  if ((mech.inThermocline || vortexNear) && mech.isGroundedNearSeabed) {
    control.magLock = true;
  }

  // Choose highest-priority objective: rescue downed ally -> quick-ping order -> active/ready Lift-Bag extraction -> hostile -> relic/vault -> patrol
  let targetPos = null;
  let combatTarget = null;
  let extractionTarget = null;
  let relicTarget = null;
  let bestScore = -1e9;

  if (rescueTarget) {
    targetPos = [rescueTarget.pos[0], rescueTarget.pos[1] + 2.0, rescueTarget.pos[2]];
  } else if (isEscortWingman) {
    // STRICT LEASHED ESCORT AI (18-45m around human player):
    // Supports combat & revives, honors G pings, and STRICTLY NEVER cracks vaults, collects relics,
    // scans story beacons, or initiates uncommanded extractions!
    const leashExceeded = leaderAlive && distToLeader > 36.0;
    const escortFormationPos = leaderAlive
      ? (() => {
          const ang = (mech.slotIndex || 1) * 1.75 + 0.6;
          return [humanLeader.pos[0] + Math.cos(ang) * 22, humanLeader.pos[1] + 2.5, humanLeader.pos[2] + Math.sin(ang) * 22];
        })()
      : null;

    if (!leashExceeded || (activePing && activePing.type === 'attack')) {
      for (let i = 0; i < state.enemies.length; i++) {
        const e = state.enemies[i];
        if (!e.alive) continue;
        const d = Math.hypot(e.pos[0] - mech.pos[0], e.pos[1] - mech.pos[1], e.pos[2] - mech.pos[2]);
        const dLeader = leaderAlive
          ? Math.hypot(e.pos[0] - humanLeader.pos[0], e.pos[1] - humanLeader.pos[1], e.pos[2] - humanLeader.pos[2])
          : d;
        const inAttackPing =
          activePing &&
          activePing.type === 'attack' &&
          Array.isArray(activePing.pos) &&
          Math.hypot(e.pos[0] - activePing.pos[0], e.pos[1] - activePing.pos[1], e.pos[2] - activePing.pos[2]) < 95;
        // Engage only threats near the human leader (<= 48m), close self-defense (<= 36m), or explicitly pinged!
        if (dLeader > 48 && d > 36 && !inAttackPing) continue;
        let priorityBonus = e.staggerTimer > 0 ? 45 : 0;
        if (e.archetype === 'shield_tender') priorityBonus += 125;
        if (e.archetype === 'leech_swarmer' && e.latchedTargetId) priorityBonus += 90;
        if (inAttackPing) priorityBonus += 140;
        const score = 200 - d + priorityBonus;
        if (d < 140 && score > bestScore) {
          bestScore = score;
          combatTarget = e;
          targetPos = e.pos;
        }
      }
    }

    // Honor explicit human Quick-Ping commands (regroup / extract / attack / scout-relic without looting)
    if (activePing && Array.isArray(activePing.pos)) {
      const pingDist = Math.hypot(activePing.pos[0] - mech.pos[0], activePing.pos[1] - mech.pos[1], activePing.pos[2] - mech.pos[2]);
      if (activePing.type === 'regroup' && pingDist > 18) {
        combatTarget = null;
        targetPos = [...activePing.pos];
      } else if (activePing.type === 'extract') {
        combatTarget = null;
        targetPos = Array.isArray(v3Squad.priorityTargetPos) ? [...v3Squad.priorityTargetPos] : [...activePing.pos];
      } else if (activePing.type === 'relic') {
        // Escort near the pinged site as overwatch without stealing the relic
        if (pingDist > 18) {
          combatTarget = null;
          targetPos = [activePing.pos[0] + 12, activePing.pos[1] + 5, activePing.pos[2] + 12];
        }
      } else if (activePing.type === 'attack' && !combatTarget) {
        targetPos = [...activePing.pos];
      }
    } else if (
      (v3Squad.role === 'dive_bell_vote' || v3Squad.role === 'dive_bell_rally') &&
      Array.isArray(v3Squad.priorityTargetPos)
    ) {
      const closeThreat = combatTarget
        ? Math.hypot(combatTarget.pos[0] - mech.pos[0], combatTarget.pos[1] - mech.pos[1], combatTarget.pos[2] - mech.pos[2]) < 30
        : false;
      if (!closeThreat) {
        combatTarget = null;
        targetPos = [...v3Squad.priorityTargetPos];
      }
    }

    // Hold 18-45m escort leash around human leader when idle or over-extended
    if ((!targetPos || leashExceeded) && escortFormationPos) {
      if (leashExceeded) combatTarget = null;
      targetPos = escortFormationPos;
    }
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
      let priorityBonus = e.staggerTimer > 0 ? 45 : 0;
      if (e.archetype === 'shield_tender') priorityBonus += 125; // Break +40% DR tether first!
      if (e.archetype === 'leech_swarmer' && e.latchedTargetId) priorityBonus += 90;
      if (activePing && activePing.type === 'attack' && Array.isArray(activePing.pos)) {
        const dp = Math.hypot(e.pos[0] - activePing.pos[0], e.pos[1] - activePing.pos[1], e.pos[2] - activePing.pos[2]);
        if (dp < 95) priorityBonus += 140;
      }
      const score = 200 - d + priorityBonus;
      if (d < 165 && score > bestScore) {
        bestScore = score;
        combatTarget = e;
        targetPos = e.pos;
      }
    }

    // Quick-Ping squad orders: regroup / extract / relic / attack fallback
    if (activePing && Array.isArray(activePing.pos)) {
      const pingDist = Math.hypot(activePing.pos[0] - mech.pos[0], activePing.pos[1] - mech.pos[1], activePing.pos[2] - mech.pos[2]);
      if (activePing.type === 'regroup' && pingDist > 18) {
        combatTarget = null;
        targetPos = [...activePing.pos];
      } else if (activePing.type === 'extract') {
        combatTarget = null;
        targetPos = extractionTarget ? [extractionTarget.pos[0], extractionTarget.pos[1] + 5.0, extractionTarget.pos[2]] : [...activePing.pos];
      } else if (activePing.type === 'relic') {
        let bestRelic = null;
        let bestRelicD = 120;
        const relics = state.depthRelics || [];
        for (let r = 0; r < relics.length; r++) {
          const rl = relics[r];
          if (!rl || rl.collected) continue;
          const dr = Math.hypot(rl.pos[0] - activePing.pos[0], rl.pos[1] - activePing.pos[1], rl.pos[2] - activePing.pos[2]);
          if (dr < bestRelicD) {
            bestRelicD = dr;
            bestRelic = rl;
          }
        }
        combatTarget = null;
        relicTarget = bestRelic;
        targetPos = bestRelic ? [...bestRelic.pos] : [...activePing.pos];
      } else if (activePing.type === 'attack' && !combatTarget) {
        targetPos = [...activePing.pos];
      }
    }

    // In 2v2 PvPvE, also engage rival squad diver-mechs
    if (state.mode === 'pvpve_2v2' && (!activePing || activePing.type === 'attack')) {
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

    // Opportunistic nearby Depth-Tier Relic grab when within 75m and no lethal close-quarters enemy (< 24m)
    if (!activePing && (!combatTarget || Math.hypot(combatTarget.pos[0] - mech.pos[0], combatTarget.pos[1] - mech.pos[1], combatTarget.pos[2] - mech.pos[2]) > 24)) {
      const relics = state.depthRelics || [];
      let nearRelic = null;
      let nearRelicD = 78;
      for (let r = 0; r < relics.length; r++) {
        const rl = relics[r];
        if (!rl || rl.collected) continue;
        const dr = Math.hypot(rl.pos[0] - mech.pos[0], rl.pos[1] - mech.pos[1], rl.pos[2] - mech.pos[2]);
        if (dr < nearRelicD) {
          nearRelicD = dr;
          nearRelic = rl;
        }
      }
      if (nearRelic && (!combatTarget || nearRelicD < 60)) {
        combatTarget = null;
        relicTarget = nearRelic;
        targetPos = [...nearRelic.pos];
      }
    }

    // v3.0 Dive-Bell rally / vote or Cursed Relic carrier escort priority when no lethal close threat (< 32m)
    if (
      (v3Squad.role === 'dive_bell_vote' || v3Squad.role === 'dive_bell_rally' || v3Squad.role === 'ping_extract' || v3Squad.role === 'escort_carrier') &&
      Array.isArray(v3Squad.priorityTargetPos)
    ) {
      const closeThreat = combatTarget
        ? Math.hypot(combatTarget.pos[0] - mech.pos[0], combatTarget.pos[1] - mech.pos[1], combatTarget.pos[2] - mech.pos[2]) < 32
        : false;
      if (!closeThreat) {
        combatTarget = null;
        targetPos = [...v3Squad.priorityTargetPos];
      }
    }

    // Prioritize moving to idle extraction zone with heavy cargo if no immediate close threat (< 65m)
    if (
      !activePing &&
      extractionTarget &&
      (!combatTarget || bestExtDist < 36 || (extractionTarget.status === 'idle' && (mech.carriedSalvage || 0) >= 450))
    ) {
      const threatNear = combatTarget
        ? Math.hypot(combatTarget.pos[0] - mech.pos[0], combatTarget.pos[1] - mech.pos[1], combatTarget.pos[2] - mech.pos[2]) < 55
        : false;
      if (!threatNear) {
        combatTarget = null;
        targetPos = [extractionTarget.pos[0], extractionTarget.pos[1] + 5.0, extractionTarget.pos[2]];
      }
    }
  }

  // Otherwise (non-escort bots only) navigate toward nearest uncollected Depth-Tier Relic or active salvage vault
  if (!targetPos && !isEscortWingman) {
    let bestObjDist = 1e9;
    const relics = state.depthRelics || [];
    for (let i = 0; i < relics.length; i++) {
      const rl = relics[i];
      if (!rl || rl.collected) continue;
      const d = Math.hypot(rl.pos[0] - mech.pos[0], rl.pos[1] - mech.pos[1], rl.pos[2] - mech.pos[2]);
      if (d < bestObjDist) {
        bestObjDist = d;
        relicTarget = rl;
        targetPos = [...rl.pos];
      }
    }
    for (let i = 0; i < state.salvageVaults.length; i++) {
      const v = state.salvageVaults[i];
      if (v.claimed) continue;
      const d = Math.hypot(v.pos[0] - mech.pos[0], v.pos[1] - mech.pos[1], v.pos[2] - mech.pos[2]);
      if (d < bestObjDist) {
        bestObjDist = d;
        relicTarget = null;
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
    control.heave = clamp(dy * (relicTarget ? 0.22 : 0.08), -0.95, 0.95);
  }

  if (rescueTarget) {
    control.surge = dist > 12 ? 0.95 : 0.0;
    control.interactBeacon = rescueDist < 18.0;
  } else if (combatTarget) {
    control.surge = dist > 42 ? 0.95 : dist < 20 ? -0.55 : 0.25;
    if (isEscortWingman && leaderAlive && distToLeader > 32.0) {
      const towardLeader = dx * (humanLeader.pos[0] - mech.pos[0]) + dz * (humanLeader.pos[2] - mech.pos[2]);
      if (towardLeader < 0) control.surge = Math.min(control.surge, 0.0);
    }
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
    if ((mech.overdriveCharge || 0) >= 100 && !(mech.overdriveTimer > 0) && dist < 120) {
      control.overdrive = true;
    }
  } else if (relicTarget) {
    control.surge = dist > 3.5 ? 0.98 : 0.45;
    if (dist > 35 && mech.capacitor > 45 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
  } else if (isEscortWingman) {
    // Escort leash cruise: hold smooth 18-32m formation around human player, never interactBeacon on objectives
    control.surge = dist > 12 ? 0.92 : dist > 5 ? 0.35 : 0.0;
    control.interactBeacon = false;
    if (dist > 22 && mech.capacitor > 30 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
  } else {
    control.surge = dist > 14 ? 0.92 : 0.15;
    control.interactBeacon = dist < 24;
    if (dist > 95 && mech.capacitor > 68 && mech.boostCooldown <= 0) {
      control.boost = true;
    }
  }

  // Quick-Boost evade incoming Siren telegraph, Manta ram telegraph, or Charybdis Vortex
  if (threatEvade && !(isEscortWingman && leaderAlive && distToLeader > 36.0) && mech.boostCooldown <= 0 && mech.capacitor >= spec.boostCost) {
    control.boost = true;
    control.strafe = (mech.slotIndex || 0) % 2 === 0 ? 1.0 : -1.0;
  }

  // Periodic active sonar pings to illuminate deep terrain & feed acoustic telemetry
  if (mech.sonarCooldown <= 0 && mech.capacitor > 30 && ((Math.floor(state.timeSec) + (mech.slotIndex || 0) * 3) % 9 === 0)) {
    control.fireSonar = true;
  }

  return control;
}
