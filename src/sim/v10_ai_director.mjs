// Ironreef v10.0: Deterministic AI Attack Token Pool, L4D Intensity Sawtooth Director,
// Boids Separation, Landmark Avoidance, Seabed/Collider LOS, Silt-Cloud Stealth & Perception.
// Zero DOM / Zero Three.js dependencies.

import { clamp } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';

export const ATTACK_TOKEN_MAX_MELEE = 2;
export const ATTACK_TOKEN_MAX_RANGED = 2;
export const ATTACK_TOKEN_LEASE_SEC = 3.5;
export const MIN_OCCLUDING_RADIUS_M = 4.5;
export const TELEGRAPH_FREEZE_FRAC = 0.30; // Freeze aim heading in final 30% of startup!

export const DIRECTOR_PHASES = Object.freeze(['BUILD_UP', 'SUSTAIN_PEAK', 'PEAK_FADE', 'RELAX']);

export function createAttackTokenPool(maxMelee = ATTACK_TOKEN_MAX_MELEE, maxRanged = ATTACK_TOKEN_MAX_RANGED) {
  return {
    maxMelee,
    maxRanged,
    meleeLeases: [], // [{ ownerId, cost, remainingSec }]
    rangedLeases: [],
  };
}

export function stepAttackTokenPool(pool, dt) {
  if (!pool) return;
  for (let pass = 0; pass < 2; pass++) {
    const arr = pass === 0 ? pool.meleeLeases : pool.rangedLeases;
    let w = 0;
    for (let i = 0; i < arr.length; i++) {
      const l = arr[i];
      l.remainingSec -= dt;
      if (l.remainingSec > 0) arr[w++] = l;
    }
    arr.length = w;
  }
}

export function getTokenUsage(arr) {
  let used = 0;
  for (let i = 0; i < arr.length; i++) used += arr[i].cost || 1;
  return used;
}

export function releaseAttackToken(pool, ownerId) {
  if (!pool || !ownerId) return;
  for (let pass = 0; pass < 2; pass++) {
    const arr = pass === 0 ? pool.meleeLeases : pool.rangedLeases;
    let w = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].ownerId !== ownerId) arr[w++] = arr[i];
    }
    arr.length = w;
  }
}

export function tryAcquireAttackToken(pool, ownerId, kind = 'ranged', { isElite = false, offScreen = false, rng = null } = {}) {
  if (!pool || !ownerId) return true;
  const arr = kind === 'melee' ? pool.meleeLeases : pool.rangedLeases;
  const cap = kind === 'melee' ? pool.maxMelee : pool.maxRanged;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].ownerId === ownerId) {
      arr[i].remainingSec = ATTACK_TOKEN_LEASE_SEC;
      return true;
    }
  }
  const cost = isElite ? Math.min(cap, 2) : 1;
  if (getTokenUsage(arr) + cost > cap) return false;
  // Off-screen enemies bid at 0.25x weight so players aren't cheap-shotted from behind.
  if (offScreen && typeof rng === 'function' && rng() > 0.25) return false;
  arr.push({ ownerId, cost, remainingSec: ATTACK_TOKEN_LEASE_SEC });
  return true;
}

export function createEncounterDirectorState() {
  return {
    phase: 'BUILD_UP',
    phaseTimerSec: 0,
    intensity: 0.2,
    peakHoldSec: 18,
    relaxDurationSec: 14,
    waveCooldownSec: 20,
    spawnBudget: 0,
    cycleCount: 0,
  };
}

export function stepEncounterDirector(director, escalation, combatActivity01, dt) {
  if (!director) return null;
  const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 1 / 60));
  const threatMult = escalation?.threatMult ?? 1.0;
  director.phaseTimerSec += safeDt;

  const targetInt = clamp(combatActivity01 * (0.75 + 0.25 * threatMult), 0, 1.5);
  director.intensity += (targetInt - director.intensity) * (1 - Math.exp(-0.35 * safeDt));

  if (director.phase === 'BUILD_UP') {
    director.waveCooldownSec = Math.max(0, director.waveCooldownSec - safeDt);
    if (director.intensity >= 0.85 || director.phaseTimerSec >= 38) {
      director.phase = 'SUSTAIN_PEAK';
      director.phaseTimerSec = 0;
      director.peakHoldSec = clamp(14 + (threatMult - 1) * 6, 12, 24);
    }
  } else if (director.phase === 'SUSTAIN_PEAK') {
    if (director.phaseTimerSec >= director.peakHoldSec) {
      director.phase = 'PEAK_FADE';
      director.phaseTimerSec = 0;
    }
  } else if (director.phase === 'PEAK_FADE') {
    if (director.intensity <= 0.35 || director.phaseTimerSec >= 12) {
      director.phase = 'RELAX';
      director.phaseTimerSec = 0;
      director.relaxDurationSec = clamp(16 / Math.max(0.85, threatMult), 8, 20);
      director.cycleCount += 1;
    }
  } else if (director.phase === 'RELAX') {
    if (director.phaseTimerSec >= director.relaxDurationSec) {
      director.phase = 'BUILD_UP';
      director.phaseTimerSec = 0;
      director.waveCooldownSec = clamp((escalation?.waveIntervalSec ?? 24) / Math.max(1, threatMult * 0.85), 10, 32);
      director.spawnBudget = 1;
    }
  }
  return director;
}

export function shouldFreezeTelegraphAim(remainingSec, totalStartupSec) {
  if (!(totalStartupSec > 0.05)) return true;
  return remainingSec <= totalStartupSec * TELEGRAPH_FREEZE_FRAC;
}

export function isPointInSiltCloud(pos, siltClouds) {
  if (!pos || !Array.isArray(siltClouds) || siltClouds.length === 0) return false;
  for (let i = 0; i < siltClouds.length; i++) {
    const sc = siltClouds[i];
    if (!sc || !sc.pos || !(sc.radiusM > 0)) continue;
    const dx = pos[0] - sc.pos[0];
    const dy = pos[1] - sc.pos[1];
    const dz = pos[2] - sc.pos[2];
    if (dx * dx + dy * dy + dz * dz <= sc.radiusM * sc.radiusM) return true;
  }
  return false;
}

export function checkLineOfSight3D(fromPos, toPos, seed = 1337, colliders = null, sampleSteps = 5) {
  if (!fromPos || !toPos) return true;
  const dx = toPos[0] - fromPos[0];
  const dy = toPos[1] - fromPos[1];
  const dz = toPos[2] - fromPos[2];
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq < 4.0) return true;

  for (let s = 1; s < sampleSteps; s++) {
    const t = s / sampleSteps;
    const sx = fromPos[0] + dx * t;
    const sy = fromPos[1] + dy * t;
    const sz = fromPos[2] + dz * t;
    if (sy < sampleSeabedHeight(sx, sz, seed) - 0.8) return false;
  }
  if (Array.isArray(colliders)) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c || c.kind === 'hollow_tunnel') continue;
      const cx0 = c.x ?? c.pos?.[0], cy0 = c.y ?? (c.y0 != null ? (c.y0 + c.y1) * 0.5 : c.pos?.[1]), cz0 = c.z ?? c.pos?.[2];
      const rad0 = c.r ?? c.radiusM ?? c.hx ?? 0;
      if (cx0 == null || cy0 == null || cz0 == null || rad0 < MIN_OCCLUDING_RADIUS_M) continue;
      const fx = fromPos[0] - cx0;
      const fy = fromPos[1] - cy0;
      const fz = fromPos[2] - cz0;
      const b = 2 * (fx * dx + fy * dy + fz * dz);
      const t = clamp(-b / (2 * distSq), 0.08, 0.92);
      const cx = fx + dx * t;
      const cy = fy + dy * t;
      const cz = fz + dz * t;
      const r = rad0 * 0.82;
      if (cx * cx + cy * cy + cz * cz < r * r) return false;
    }
  }
  return true;
}

export function applyBoidsSeparationAndAvoidance(enemy, allEnemies, colliders, dt, outVec = [0, 0, 0]) {
  outVec[0] = 0; outVec[1] = 0; outVec[2] = 0;
  if (!enemy || !enemy.alive || !enemy.pos) return outVec;
  const er = enemy.radiusM || 2.0;
  const sepR = er * 3.0 + 3.5;
  const sepRSq = sepR * sepR;

  if (Array.isArray(allEnemies)) {
    const limit = Math.min(allEnemies.length, 48);
    for (let i = 0; i < limit; i++) {
      const o = allEnemies[i];
      if (!o || !o.alive || o === enemy || !o.pos) continue;
      if (o.archetype === 'charybdis_leviathan' || o.archetype === 'kraken_core') continue;
      const dx = enemy.pos[0] - o.pos[0];
      const dy = enemy.pos[1] - o.pos[1];
      const dz = enemy.pos[2] - o.pos[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > 0.001 && dSq < sepRSq) {
        const d = Math.sqrt(dSq);
        const strength = (1 - d / sepR) * 14.0;
        outVec[0] += (dx / d) * strength;
        outVec[1] += (dy / d) * strength * 0.45;
        outVec[2] += (dz / d) * strength;
      }
    }
  }

  if (Array.isArray(colliders)) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c || c.kind === 'hollow_tunnel' || c.kind === 'obb') continue;
      const cx = c.x ?? c.pos?.[0], cy = c.y ?? (c.y0 != null ? clamp(enemy.pos[1], c.y0, c.y1) : c.pos?.[1]), cz = c.z ?? c.pos?.[2];
      if (cx == null || cy == null || cz == null) continue;
      const minD = (c.r ?? c.radiusM ?? 4.0) + er + 1.2;
      const dx = enemy.pos[0] - cx;
      const dy = enemy.pos[1] - cy;
      const dz = enemy.pos[2] - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > 0.001 && dSq < minD * minD) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 1.1;
        enemy.pos[0] += (dx / d) * push;
        enemy.pos[1] += (dy / d) * push * 0.5;
        enemy.pos[2] += (dz / d) * push;
      }
    }
  }

  const maxPush = 18.0;
  const pLen = Math.hypot(outVec[0], outVec[1], outVec[2]);
  if (pLen > maxPush) {
    const s = maxPush / pLen;
    outVec[0] *= s; outVec[1] *= s; outVec[2] *= s;
  }
  enemy.vel[0] += outVec[0] * dt;
  enemy.vel[1] += outVec[1] * dt;
  enemy.vel[2] += outVec[2] * dt;
  return outVec;
}

export function stepPerceptionState(enemy, seesTarget, distToTarget, aggroRangeM, dt) {
  if (!enemy.alertState) enemy.alertState = 'UNAWARE';
  if (!Number.isFinite(enemy.alertMeter)) enemy.alertMeter = 0;
  if (!Number.isFinite(enemy.searchTimer)) enemy.searchTimer = 0;

  if (seesTarget && distToTarget <= aggroRangeM) {
    enemy.alertMeter = clamp(enemy.alertMeter + dt * (distToTarget < aggroRangeM * 0.55 ? 2.6 : 1.4), 0, 1);
    if (enemy.alertMeter >= 0.45 || enemy.alertState === 'COMBAT') {
      enemy.alertState = 'COMBAT';
      enemy.searchTimer = 10.0;
    } else {
      enemy.alertState = 'SUSPICIOUS';
    }
  } else if (enemy.alertState === 'COMBAT') {
    enemy.searchTimer = Math.max(0, enemy.searchTimer - dt);
    if (enemy.searchTimer <= 0 || distToTarget > aggroRangeM * 1.55) {
      enemy.alertState = 'SEARCH';
      enemy.searchTimer = Math.max(4.0, enemy.searchTimer);
    }
  } else if (enemy.alertState === 'SEARCH') {
    enemy.searchTimer = Math.max(0, enemy.searchTimer - dt);
    if (enemy.searchTimer <= 0) {
      enemy.alertState = 'UNAWARE';
      enemy.alertMeter = 0;
    }
  } else {
    enemy.alertMeter = Math.max(0, enemy.alertMeter - dt * 0.55);
    if (enemy.alertMeter <= 0.01) enemy.alertState = 'UNAWARE';
  }
  return enemy.alertState;
}
