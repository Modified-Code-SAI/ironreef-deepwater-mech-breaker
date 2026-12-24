// Ironreef v16.0: Depth-Scaled Weird/Creepy & Neutral Provoke-Only Abyssal Megafauna.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random; <= 350 LOC).

import { MECH_CEILING_Y } from './constants.mjs';
import { clamp, hashStringSeed, mulberry32 } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { applyCombatHit } from './combat.mjs';
import { resolveWorldCollisions3D } from './v16_world_colliders.mjs';

export const V16_FAUNA_SPECIES = Object.freeze({
  twilight_whale: Object.freeze({
    id: 'twilight_whale',
    name: 'Twilight Leviathan Whale',
    disposition: 'NEUTRAL_PROVOKE_ONLY',
    minDepthM: 55,
    maxDepthM: 320,
    scaleMin: 2.2,
    scaleMax: 3.0,
    baseRadiusM: 3.0,
    maxHp: 1450,
    speedMps: 7.5,
    retaliateDamage: 56,
    retaliateRangeM: 22.0,
    salvageReward: 340,
  }),
  abyssal_siphonophore: Object.freeze({
    id: 'abyssal_siphonophore',
    name: 'Abyssal Bone-Siphonophore',
    disposition: 'NEUTRAL_PROVOKE_ONLY',
    minDepthM: 220,
    maxDepthM: 950,
    scaleMin: 1.4,
    scaleMax: 2.4,
    baseRadiusM: 2.0,
    maxHp: 560,
    speedMps: 5.5,
    retaliateDamage: 38,
    retaliateRangeM: 18.0,
    salvageReward: 260,
  }),
  hadal_stalker: Object.freeze({
    id: 'hadal_stalker',
    name: 'Hadal Lantern-Stalker',
    disposition: 'HOSTILE_TERRITORIAL',
    minDepthM: 420,
    maxDepthM: 1550,
    scaleMin: 1.2,
    scaleMax: 1.9,
    baseRadiusM: 1.75,
    maxHp: 490,
    speedMps: 14.5,
    retaliateDamage: 44,
    retaliateRangeM: 15.0,
    salvageReward: 310,
  }),
  void_seraph: Object.freeze({
    id: 'void_seraph',
    name: 'Abyssal Void-Seraph',
    disposition: 'NEUTRAL_PROVOKE_ONLY',
    minDepthM: 880,
    maxDepthM: 1850,
    scaleMin: 2.8,
    scaleMax: 4.2,
    baseRadiusM: 2.8,
    maxHp: 2800,
    speedMps: 6.5,
    retaliateDamage: 74,
    retaliateRangeM: 26.0,
    salvageReward: 680,
  }),
});

export function computeSightlineSafeSpawnPos(playerPos, playerYaw = 0, minDistM = 95, maxDistM = 145, seed = 1337, rng = null) {
  const px = playerPos?.[0] ?? 14;
  const py = playerPos?.[1] ?? -24;
  const pz = playerPos?.[2] ?? 0;
  const rand = typeof rng === 'function'
    ? rng
    : mulberry32((Math.round(px * 13 + pz * 31) ^ (seed >>> 0) ^ 0x517cc1b7) >>> 0);
  // Forward vector in XZ is (-sin(yaw), -cos(yaw)) -> angle atan2(-sin, -cos)
  const fwdAng = Math.atan2(-Math.sin(playerYaw || 0), -Math.cos(playerYaw || 0));
  // Strictly outside ±78 deg forward view cone (rear / deep flank hemisphere)
  const sign = rand() < 0.5 ? 1 : -1;
  const offset = sign * (1.38 + rand() * (Math.PI - 1.38));
  const ang = fwdAng + offset;
  const dist = minDistM + rand() * Math.max(4, maxDistM - minDistM);
  const sx = Math.round((px + Math.sin(ang) * dist) * 10) / 10;
  const sz = Math.round((pz + Math.cos(ang) * dist) * 10) / 10;
  const gy = sampleSeabedHeight(sx, sz, seed);
  const sy = Math.round(Math.min(-12, Math.max(gy + 7.5, py + (rand() - 0.5) * 12)) * 10) / 10;
  return [sx, sy, sz];
}

function findDepthBandSpot(seed, rng, minDepthM, maxDepthM, targetHintR) {
  let best = null;
  let bestErr = 1e9;
  const midDepth = (minDepthM + maxDepthM) * 0.5;
  for (let attempt = 0; attempt < 28; attempt++) {
    const ang = -Math.PI * 0.78 + rng() * Math.PI * 1.15;
    const rad = targetHintR * (0.65 + rng() * 0.75);
    const x = Math.round(Math.cos(ang) * rad);
    const z = Math.round(Math.sin(ang) * rad);
    if (Math.hypot(x - 14, z) < 105) continue;
    const gy = sampleSeabedHeight(x, z, seed);
    const d = -gy;
    if (d >= minDepthM && d <= maxDepthM) return { x, z, gy, depthM: d };
    const err = Math.abs(d - midDepth);
    if (err < bestErr) { bestErr = err; best = { x, z, gy, depthM: d }; }
  }
  return best || { x: Math.round(targetHintR * 0.6), z: Math.round(-targetHintR * 0.8), gy: -midDepth, depthM: midDepth };
}

export function createV16AbyssalFaunaState(seed = 1337) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(String(seed || 1337));
  const rng = mulberry32((numSeed ^ 0xa3c59ac3) >>> 0);
  const spawnPlan = [
    ['twilight_whale', 4, 155],
    ['abyssal_siphonophore', 4, 340],
    ['hadal_stalker', 4, 560],
    ['void_seraph', 3, 980],
  ];
  const fauna = [];
  let seq = 1;
  for (let sIdx = 0; sIdx < spawnPlan.length; sIdx++) {
    const [spId, count, hintR] = spawnPlan[sIdx];
    const spec = V16_FAUNA_SPECIES[spId];
    for (let k = 0; k < count; k++) {
      const spot = findDepthBandSpot(numSeed, rng, spec.minDepthM, spec.maxDepthM, hintR + k * 65);
      const scale = Math.round((spec.scaleMin + rng() * (spec.scaleMax - spec.scaleMin)) * 100) / 100;
      const radiusM = Math.round(spec.baseRadiusM * scale * 10) / 10;
      const clearance = radiusM + 6.5;
      const y = Math.min(MECH_CEILING_Y - 8.0, spot.gy + clearance + rng() * 14.0);
      const hp = Math.round(spec.maxHp * (0.85 + 0.3 * (scale / spec.scaleMax)));
      fauna.push({
        id: `fauna_${spId}_${seq++}`,
        kind: 'fauna',
        speciesId: spId,
        name: spec.name,
        disposition: spec.disposition,
        provoked: false,
        provokedById: null,
        provokedTimer: 0,
        alive: true,
        scale,
        radiusM,
        pos: [spot.x, Math.round(y * 10) / 10, spot.z],
        homePos: [spot.x, Math.round(y * 10) / 10, spot.z],
        vel: [0, 0, 0],
        yaw: rng() * Math.PI * 2,
        pitch: 0,
        orbitAngle: rng() * Math.PI * 2,
        orbitRadiusM: spId === 'twilight_whale' ? 68 : spId === 'void_seraph' ? 82 : 42,
        hp,
        maxHp: hp,
        hitFlashTimer: 0,
        attackCooldown: 1.5 + rng() * 1.5,
        telegraphTimer: 0,
        animPhase: rng() * Math.PI * 2,
      });
    }
  }
  return fauna;
}

export function damageV16Fauna(state, faunaOrId, rawDmg, attackerId = null) {
  const list = state?.v16Fauna;
  if (!Array.isArray(list)) return { hit: false, killed: false };
  const f = typeof faunaOrId === 'string' ? list.find((x) => x.id === faunaOrId) : faunaOrId;
  if (!f || !f.alive) return { hit: false, killed: false };
  const dmg = Math.max(1, Math.round(Number(rawDmg) || 0));
  f.hp = Math.max(0, f.hp - dmg);
  f.hitFlashTimer = 0.22;
  const newlyProvoked = !f.provoked && f.disposition === 'NEUTRAL_PROVOKE_ONLY';
  f.provoked = true;
  f.provokedById = attackerId || f.provokedById;
  f.provokedTimer = 28.0;
  if (newlyProvoked) {
    state.recentEvents?.push({
      kind: 'v16_fauna_provoked', audio: true, faunaId: f.id, speciesId: f.speciesId,
      name: f.name, attackerId, pos: [...f.pos],
    });
  }
  if (f.hp <= 0) {
    f.alive = false;
    const spec = V16_FAUNA_SPECIES[f.speciesId];
    const reward = spec?.salvageReward || 240;
    const pl = (state.players || []).find((p) => p.id === attackerId);
    if (pl) pl.carriedSalvage = (pl.carriedSalvage || 0) + reward;
    state.recentEvents?.push({
      kind: 'v16_fauna_killed', audio: true, faunaId: f.id, speciesId: f.speciesId,
      attackerId, salvageReward: reward, pos: [...f.pos],
    });
    return { hit: true, killed: true, damage: dmg, salvageReward: reward };
  }
  return { hit: true, killed: false, damage: dmg };
}

export function stepV16AbyssalFauna(state, dt, colliders = null) {
  const list = state?.v16Fauna;
  if (!Array.isArray(list) || list.length === 0) return;
  const seed = state.seed || 1337;
  const players = state.players || [];
  const activeCols = colliders || state.v16Colliders || state.landmarkColliders;

  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if (!f || !f.alive) continue;
    const spec = V16_FAUNA_SPECIES[f.speciesId] || V16_FAUNA_SPECIES.twilight_whale;
    f.hitFlashTimer = Math.max(0, (f.hitFlashTimer || 0) - dt);
    f.attackCooldown = Math.max(0, (f.attackCooldown || 0) - dt);
    f.animPhase += dt * (f.provoked ? 2.8 : 1.35);

    if (f.provoked && f.disposition === 'NEUTRAL_PROVOKE_ONLY') {
      f.provokedTimer = Math.max(0, (f.provokedTimer || 0) - dt);
      if (f.provokedTimer <= 0) {
        f.provoked = false;
        f.provokedById = null;
        f.telegraphTimer = 0;
      }
    }

    // Target selection: NEUTRAL_PROVOKE_ONLY never aggros unless provoked!
    let target = null;
    if (f.provoked) {
      let bestD = 135;
      for (let pi = 0; pi < players.length; pi++) {
        const p = players[pi];
        if (!p || !p.alive) continue;
        const d = Math.hypot(p.pos[0] - f.pos[0], p.pos[1] - f.pos[1], p.pos[2] - f.pos[2]);
        if (f.provokedById && p.id === f.provokedById && d < 165) { target = p; break; }
        if (d < bestD) { bestD = d; target = p; }
      }
    } else if (f.disposition === 'HOSTILE_TERRITORIAL') {
      let bestD = 76;
      for (let pi = 0; pi < players.length; pi++) {
        const p = players[pi];
        if (!p || !p.alive) continue;
        if (Math.hypot(p.pos[0] - 14, p.pos[2]) < 90) continue;
        const d = Math.hypot(p.pos[0] - f.pos[0], p.pos[1] - f.pos[1], p.pos[2] - f.pos[2]);
        if (d < bestD) { bestD = d; target = p; }
      }
    }

    let desVx = 0, desVy = 0, desVz = 0;
    if (target) {
      const dx = target.pos[0] - f.pos[0], dy = target.pos[1] - f.pos[1], dz = target.pos[2] - f.pos[2];
      const dist = Math.hypot(dx, dy, dz) || 1;
      const dirX = dx / dist, dirY = dy / dist, dirZ = dz / dist;
      f.yaw = Math.atan2(-dirX, -dirZ);
      f.pitch = clamp(Math.asin(clamp(dirY, -0.75, 0.75)), -0.6, 0.6);

      // Stalker flanks outside floodlight cone when far; provoked megafauna closes in for retaliation
      const spd = spec.speedMps * (f.provoked ? 1.45 : 1.0);
      let flankX = 0, flankZ = 0;
      if (f.speciesId === 'hadal_stalker' && dist > 20) {
        const pFwdX = -Math.sin(target.yaw || 0), pFwdZ = -Math.cos(target.yaw || 0);
        const inCone = (pFwdX * -dirX + pFwdZ * -dirZ) > 0.65;
        if (inCone) { flankX = -dirZ * 0.85; flankZ = dirX * 0.85; }
      }
      const radial = dist > spec.retaliateRangeM * 0.7 ? 1.0 : -0.25;
      desVx = (dirX * radial + flankX) * spd;
      desVy = dirY * spd * 0.75;
      desVz = (dirZ * radial + flankZ) * spd;

      if (dist <= spec.retaliateRangeM && f.attackCooldown <= 0) {
        if (f.telegraphTimer > 0) {
          f.telegraphTimer = Math.max(0, f.telegraphTimer - dt);
          if (f.telegraphTimer <= 0) {
            f.attackCooldown = f.speciesId === 'void_seraph' ? 4.2 : 3.2;
            const res = applyCombatHit(target, {
              rawDamage: spec.retaliateDamage,
              resonanceImpact: 22,
              attackerTeam: 'wild',
              attackerId: f.id,
              hitDir: [dirX, dirY, dirZ],
              telegraphType: 'parryable',
            });
            state.recentEvents?.push({
              kind: 'v16_fauna_attack', audio: true, faunaId: f.id, speciesId: f.speciesId,
              targetId: target.id, damage: res.damage || 0, pos: [...f.pos],
            });
          }
        } else {
          f.telegraphTimer = 0.75;
        }
      }
    } else {
      f.telegraphTimer = 0;
      f.orbitAngle += dt * (spec.speedMps / Math.max(24, f.orbitRadiusM));
      const tx = f.homePos[0] + Math.cos(f.orbitAngle) * f.orbitRadiusM;
      const tz = f.homePos[2] + Math.sin(f.orbitAngle) * f.orbitRadiusM;
      const tFloor = sampleSeabedHeight(tx, tz, seed);
      const ty = Math.min(MECH_CEILING_Y - 8.0, Math.max(tFloor + f.radiusM + 8.0, f.homePos[1] + Math.sin(f.orbitAngle * 1.6) * 4.5));
      const dx = tx - f.pos[0], dy = ty - f.pos[1], dz = tz - f.pos[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      desVx = (dx / len) * spec.speedMps;
      desVy = (dy / len) * spec.speedMps * 0.65;
      desVz = (dz / len) * spec.speedMps;
      f.yaw = Math.atan2(-desVx, -desVz);
      f.pitch = clamp(Math.asin(clamp(desVy / (spec.speedMps || 1), -0.45, 0.45)), -0.4, 0.4);
    }

    const blend = clamp(dt * 2.4, 0, 1);
    f.vel[0] += (desVx - f.vel[0]) * blend;
    f.vel[1] += (desVy - f.vel[1]) * blend;
    f.vel[2] += (desVz - f.vel[2]) * blend;
    f.pos[0] += f.vel[0] * dt;
    f.pos[1] += f.vel[1] * dt;
    f.pos[2] += f.vel[2] * dt;

    // Sample seabed AFTER move + resolve real-world 3D collisions
    const postSeabedY = sampleSeabedHeight(f.pos[0], f.pos[2], seed);
    resolveWorldCollisions3D(f.pos, f.vel, f.radiusM, activeCols, { seabedY: postSeabedY + 2.5, isNpc: true });
    f.pos[1] = clamp(f.pos[1], postSeabedY + f.radiusM + 2.5, MECH_CEILING_Y - 6.0);
  }
}
