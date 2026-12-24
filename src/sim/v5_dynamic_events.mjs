// Pure deterministic v5.0 Dynamic Mid-Dive Ocean Events, Destructible Coral Cover Pillars,
// and Harpoon-Towable Unstable Reactor Cores. Zero DOM / Zero Three.js dependencies.

import { hashStringSeed, mulberry32 } from './prng.mjs';
import { sampleSeabedHeight } from './world_gen.mjs';
import { applyCombatHit } from './combat.mjs';
import { computeSightlineSafeSpawnPos } from './v16_abyssal_fauna.mjs';

export const DYNAMIC_EVENT_TYPES = Object.freeze([
  'cartel_convoy_ambush',
  'abyssal_current_surge',
  'derelict_distress_signal',
  'leviathan_overhead_pass',
]);

const EVENT_LABELS = Object.freeze({
  cartel_convoy_ambush: 'CARTEL CONVOY AMBUSH',
  abyssal_current_surge: 'ABYSSAL CURRENT SURGE',
  derelict_distress_signal: 'DERELICT DISTRESS SIGNAL',
  leviathan_overhead_pass: 'LEVIATHAN PASS OVERHEAD',
});

const r1 = (n) => Math.round(n * 10) / 10;

import { EXPEDITION_OPERATIONS } from './constants.mjs';

export function createDynamicEventsState(seed = 1337, opId = 'op_1_sunlit_shelf') {
  const s = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(String(seed || 1337));
  const rng = mulberry32(s ^ 0x51a7b3);
  const opSpawn = EXPEDITION_OPERATIONS[opId]?.spawnPos;
  const anchorX = Array.isArray(opSpawn) ? Math.round(opSpawn[0]) : 14;
  const anchorZ = Array.isArray(opSpawn) ? Math.round(opSpawn[2]) : 0;

  const destructiblePillars = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rng() * 0.45;
    const dist = 42 + rng() * 95;
    const x = Math.round(anchorX + Math.cos(ang) * dist);
    const z = Math.round(anchorZ + Math.sin(ang) * dist);
    const y = r1(sampleSeabedHeight(x, z, s) - 0.85);
    destructiblePillars.push({
      id: `coral_pillar_${i}`,
      pos: [x, y, z],
      radiusM: 3.2,
      heightM: 9.5 + rng() * 4.5,
      hp: 260,
      maxHp: 260,
      alive: true,
      siltCloudTimer: 0,
    });
  }

  const reactorCores = [];
  for (let i = 0; i < 4; i++) {
    const ang = -0.4 + (i / 4) * Math.PI * 2 + rng() * 0.35;
    const dist = 56 + rng() * 110;
    const x = Math.round(anchorX + Math.cos(ang) * dist);
    const z = Math.round(anchorZ + Math.sin(ang) * dist);
    const y = r1(sampleSeabedHeight(x, z, s) + 1.4);
    reactorCores.push({
      id: `reactor_core_${i}`,
      pos: [x, y, z],
      vel: [0, 0, 0],
      radiusM: 1.9,
      blastRadiusM: 22.0,
      damage: 520,
      resonanceImpact: 100,
      hp: 100,
      alive: true,
      towedByPlayerId: null,
    });
  }

  return {
    opId,
    seed: s,
    rngState: Math.floor(rng() * 0xffffffff),
    activeEvent: null,
    nextEventTimerSec: opId === 'endless_abyss' ? 35 : 52,
    eventsTriggeredCount: 0,
    history: [],
    destructiblePillars,
    reactorCores,
    siltClouds: [],
    overheadPass: null, // { active, progress01, startPos, endPos, depthY }
  };
}

function nextPseudoRand(ev) {
  ev.rngState = (ev.rngState * 1664525 + 1013904223) >>> 0;
  return ev.rngState / 0x100000000;
}

export function triggerDynamicOceanEvent(state, eventType = null) {
  const ev = state?.v5Events;
  if (!ev) return null;
  const chosenType =
    eventType && DYNAMIC_EVENT_TYPES.includes(eventType)
      ? eventType
      : DYNAMIC_EVENT_TYPES[Math.floor(nextPseudoRand(ev) * DYNAMIC_EVENT_TYPES.length)];

  const durationSec = chosenType === 'leviathan_overhead_pass' ? 18.0 : 28.0;
  const leadPlayer = state.players?.[0];
  const lx = leadPlayer?.pos?.[0] ?? 14;
  const lz = leadPlayer?.pos?.[2] ?? 0;
  const ang = nextPseudoRand(ev) * Math.PI * 2;
  const focusPos = leadPlayer
    ? computeSightlineSafeSpawnPos(leadPlayer.pos, leadPlayer.yaw || 0, Math.abs(leadPlayer.pos[1]) > 220 ? 65 : 95, 130, ev.seed, () => nextPseudoRand(ev))
    : [Math.round(lx + Math.cos(ang) * 95), Math.min(-18, (leadPlayer?.pos?.[1] ?? -20) - 8), Math.round(lz + Math.sin(ang) * 95)];

  ev.activeEvent = {
    id: `ev_${ev.eventsTriggeredCount + 1}_${chosenType}`,
    type: chosenType,
    label: EVENT_LABELS[chosenType],
    pos: focusPos,
    elapsedSec: 0,
    durationSec,
    rewardSalvage: chosenType === 'cartel_convoy_ambush' ? 360 : chosenType === 'derelict_distress_signal' ? 280 : 180,
  };
  ev.eventsTriggeredCount += 1;
  ev.history.push(chosenType);

  if (chosenType === 'leviathan_overhead_pass') {
    const passY = Math.max(-18, (leadPlayer?.pos?.[1] ?? -28) + 22);
    ev.overheadPass = {
      active: true,
      progress01: 0,
      startPos: [lx - 180, passY, lz - 120],
      endPos: [lx + 180, passY, lz + 95],
      depthY: passY,
    };
  } else if (chosenType === 'cartel_convoy_ambush' && Array.isArray(state.enemies)) {
    for (let k = 0; k < 3; k++) {
      const a = ang + (k - 1) * 0.45, ex = Math.round(focusPos[0] + Math.cos(a) * 12), ez = Math.round(focusPos[2] + Math.sin(a) * 12);
      const ey = Math.min(-14, Math.max(sampleSeabedHeight(ex, ez, ev.seed) + 5.0, focusPos[1])), hp = k === 1 ? 360 : 210;
      state.enemies.push({ id: `convoy_${ev.eventsTriggeredCount}_${k}`, archetype: k === 1 ? 'siren_angler' : 'manta_drone', kind: 'enemy', team: 'wild', alive: true, isElite: k === 1, pos: [ex, ey, ez], homePos: [ex, ey, ez], vel: [0, 0, 0], yaw: 0, pitch: 0, hp, maxHp: hp, resonance: 0, maxResonance: 75, radiusM: 2.1, fireCooldown: 1.5, salvageMult: 1.6, patrolAngle: k * 2.1, animState: 'patrol' });
    }
  } else if (chosenType === 'derelict_distress_signal' && Array.isArray(state.salvageVaults)) {
    state.salvageVaults.push({ id: `derelict_vault_${ev.eventsTriggeredCount}`, pos: [focusPos[0], Math.max(sampleSeabedHeight(focusPos[0], focusPos[2], ev.seed) + 1.8, focusPos[1]), focusPos[2]], biomeId: 'coral_shelf', salvageValue: 320, winchProgress: 0, winchOwnerTeam: null, claimed: false, ambush50Spawned: false });
  } else if (chosenType === 'abyssal_current_surge') {
    ev.activeEvent.bonusCapRegenPerSec = 12.0; ev.activeEvent.radiusM = 65.0;
  }

  state.recentEvents?.push({
    kind: 'ocean_event_started',
    type: 'ocean_event_started',
    audio: true,
    eventId: ev.activeEvent.id,
    eventType: chosenType,
    label: ev.activeEvent.label,
    pos: [...focusPos],
  });
  return ev.activeEvent;
}

export function damageDestructiblePillar(state, pillarId, dmg, attackerId = null) {
  const ev = state?.v5Events;
  if (!ev || !(dmg > 0)) return { hit: false, shattered: false };
  const p = ev.destructiblePillars.find((x) => x.id === pillarId && x.alive);
  if (!p) return { hit: false, shattered: false };
  p.hp = Math.max(0, p.hp - dmg);
  if (p.hp <= 0) {
    p.alive = false;
    p.siltCloudTimer = 12.0;
    ev.siltClouds.push({
      id: `silt_${p.id}_${state.tick || 0}`,
      pos: [p.pos[0], p.pos[1] + 4.0, p.pos[2]],
      radiusM: 14.0,
      remainingSec: 12.0,
      stealthFactor: 0.45,
    });
    state.recentEvents?.push({
      kind: 'pillar_shattered',
      type: 'pillar_shattered',
      audio: true,
      pillarId: p.id,
      pos: [...p.pos],
      attackerId,
    });
    return { hit: true, shattered: true, pos: [...p.pos] };
  }
  return { hit: true, shattered: false };
}

export function detonateTowableReactorCore(state, coreId, attackerTeam = 'alpha', attackerId = null) {
  const ev = state?.v5Events;
  if (!ev) return { detonated: false, hitCount: 0 };
  const core = ev.reactorCores.find((c) => c.id === coreId && c.alive);
  if (!core) return { detonated: false, hitCount: 0 };
  core.alive = false;
  core.towedByPlayerId = null;

  let hitCount = 0;
  const rSq = core.blastRadiusM * core.blastRadiusM;
  const enemies = state.enemies || [];
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.alive) continue;
    const dx = e.pos[0] - core.pos[0];
    const dy = e.pos[1] - core.pos[1];
    const dz = e.pos[2] - core.pos[2];
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > rSq) continue;
    const falloff = 1.0 - 0.55 * (Math.sqrt(dSq) / core.blastRadiusM);
    const res = applyCombatHit(e, {
      rawDamage: core.damage * falloff,
      resonanceImpact: core.resonanceImpact * falloff,
      attackerTeam,
      attackerId,
      isTorpedo: true,
      pierceShieldFactor: 0.75,
      telegraphType: 'unblockable',
    });
    if (res.applied) hitCount += 1;
  }

  for (let i = 0; i < ev.destructiblePillars.length; i++) {
    const pl = ev.destructiblePillars[i];
    if (!pl.alive) continue;
    const d = Math.hypot(pl.pos[0] - core.pos[0], pl.pos[1] - core.pos[1], pl.pos[2] - core.pos[2]);
    if (d <= core.blastRadiusM + pl.radiusM) {
      damageDestructiblePillar(state, pl.id, 300, attackerId);
    }
  }

  state.recentEvents?.push({
    kind: 'reactor_core_detonated',
    type: 'reactor_core_detonated',
    audio: true,
    coreId: core.id,
    pos: [...core.pos],
    blastRadiusM: core.blastRadiusM,
    hitCount,
    attackerId,
  });
  return { detonated: true, hitCount, pos: [...core.pos] };
}

export function stepDynamicOceanEvents(state, dt) {
  const ev = state?.v5Events;
  if (!ev || state.matchStatus !== 'active') return;

  // Decay silt stealth clouds
  for (let i = ev.siltClouds.length - 1; i >= 0; i--) {
    ev.siltClouds[i].remainingSec -= dt;
    if (ev.siltClouds[i].remainingSec <= 0) ev.siltClouds.splice(i, 1);
  }

  // Step active event timer
  if (ev.activeEvent) {
    ev.activeEvent.elapsedSec += dt;
    if (ev.overheadPass?.active) {
      ev.overheadPass.progress01 = Math.min(1, ev.activeEvent.elapsedSec / ev.activeEvent.durationSec);
    }
    if (ev.activeEvent.elapsedSec >= ev.activeEvent.durationSec) {
      state.recentEvents?.push({
        kind: 'ocean_event_ended',
        type: 'ocean_event_ended',
        eventId: ev.activeEvent.id,
        eventType: ev.activeEvent.type,
      });
      ev.activeEvent = null;
      ev.overheadPass = null;
      ev.nextEventTimerSec = ev.opId === 'endless_abyss' ? 42 : 70;
    }
  } else if (!state.v8Campaign?.active) {
    ev.nextEventTimerSec -= dt;
    if (ev.nextEventTimerSec <= 0) {
      triggerDynamicOceanEvent(state);
    }
  }

  // Check reactor cores slamming into alive enemies while moving rapidly
  const cores = ev.reactorCores;
  const enemies = state.enemies || [];
  for (let i = 0; i < cores.length; i++) {
    const c = cores[i];
    if (!c.alive) continue;
    const speed = Math.hypot(c.vel[0], c.vel[1], c.vel[2]);
    if (speed > 0.05) {
      c.pos[0] += c.vel[0] * dt;
      c.pos[1] += c.vel[1] * dt;
      c.pos[2] += c.vel[2] * dt;
      const damp = Math.max(0, 1 - dt * 1.4);
      c.vel[0] *= damp;
      c.vel[1] *= damp;
      c.vel[2] *= damp;
    }
    if (speed >= 8.0) {
      for (let j = 0; j < enemies.length; j++) {
        const e = enemies[j];
        if (!e.alive) continue;
        const d = Math.hypot(e.pos[0] - c.pos[0], e.pos[1] - c.pos[1], e.pos[2] - c.pos[2]);
        if (d <= c.radiusM + (e.radiusM || 2.4) + 1.5) {
          detonateTowableReactorCore(state, c.id, 'alpha', c.towedByPlayerId);
          break;
        }
      }
    }
  }
}

export function serializeV5EventsSnapshot(ev) {
  if (!ev) return null;
  return {
    ae: ev.activeEvent ? { id: ev.activeEvent.id, ty: ev.activeEvent.type, el: Math.round(ev.activeEvent.elapsedSec * 100) / 100, du: ev.activeEvent.durationSec } : null,
    pl: (ev.destructiblePillars || []).map((p) => [p.id, p.alive ? 1 : 0, Math.round(p.hp)]),
    rc: (ev.reactorCores || []).map((c) => [c.id, c.alive ? 1 : 0, Math.round(c.pos[0] * 10) / 10, Math.round(c.pos[1] * 10) / 10, Math.round(c.pos[2] * 10) / 10]),
  };
}

export function applyV5EventsSnapshot(ev, snap) {
  if (!ev || !snap) return;
  if (Array.isArray(snap.pl)) {
    for (let i = 0; i < snap.pl.length; i++) {
      const [id, al, hp] = snap.pl[i];
      const p = ev.destructiblePillars.find((x) => x.id === id);
      if (p) { p.alive = !!al; p.hp = hp; }
    }
  }
  if (Array.isArray(snap.rc)) {
    for (let i = 0; i < snap.rc.length; i++) {
      const [id, al, x, y, z] = snap.rc[i];
      const c = ev.reactorCores.find((k) => k.id === id);
      if (c) { c.alive = !!al; c.pos[0] = x; c.pos[1] = y; c.pos[2] = z; }
    }
  }
}
