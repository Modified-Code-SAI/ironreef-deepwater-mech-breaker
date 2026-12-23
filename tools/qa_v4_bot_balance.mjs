#!/usr/bin/env node
// Ironreef v4.0: Gate 2 — 100-Episode Headless Simulation Balance, Solo Pacing & Escort Leash Proof
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

import { FIXED_DT } from '../src/sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../src/sim/sim_step.mjs';
import { getActiveGuidanceTarget } from '../src/sim/v4_expedition_campaign.mjs';
import { mulberry32 } from '../src/sim/prng.mjs';

const __filename = fileURLToPath(import.meta.url);
const WS = path.resolve(path.dirname(__filename), '..');
const CAPTURES = path.join(WS, '.agents', 'qa_captures');
fs.mkdirSync(CAPTURES, { recursive: true });

const CAMPAIGN_OPS = ['op_1_sunlit_shelf', 'op_2_dreadnought_purge', 'op_3_charybdis_abyss', 'op_4_apex_boss_raid'];
const FRAMES = ['breaker', 'goliath', 'specter'];
const AUG_PRIO = [
  'relic_siphon_winch',
  'cryo_cavitation',
  'overcharged_parry',
  'hadal_resonance_lance',
  'twin_harpoon_capacitor',
];

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const wrapAngle = (a) => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

function steerToward(lp, targetPos, ctrl, { stopDist = 14, boostDist = 65, orbitDir = 0 } = {}) {
  const dx = targetPos[0] - lp.pos[0];
  const dy = targetPos[1] - lp.pos[1];
  const dz = targetPos[2] - lp.pos[2];
  const horiz = Math.hypot(dx, dz) || 0.001;
  const d = Math.hypot(dx, dy, dz) || 0.001;

  const desiredYaw = Math.atan2(-dx, -dz);
  const desiredPitch = Math.max(-1.15, Math.min(1.15, Math.atan2(dy, horiz)));
  const yawErr = wrapAngle(desiredYaw - lp.yaw);
  const pitchErr = desiredPitch - lp.pitch;

  ctrl.yawDirectDelta = Math.max(-0.30, Math.min(0.30, yawErr * 0.60));
  ctrl.pitchDirectDelta = Math.max(-0.24, Math.min(0.24, pitchErr * 0.60));
  ctrl.heave = Math.max(-1, Math.min(1, dy * 0.18));

  if (d > stopDist) {
    ctrl.surge = Math.abs(yawErr) < 1.15 ? 1.0 : 0.35;
    if (d > boostDist && (lp.capacitor || 0) > 42 && (lp.boostCooldown || 0) <= 0 && Math.abs(yawErr) < 0.48) {
      ctrl.boost = true;
    }
  } else {
    ctrl.surge = d < stopDist * 0.55 ? -0.45 : 0.0;
  }
  if (orbitDir !== 0 && d < stopDist * 1.8) {
    ctrl.strafe = orbitDir * 0.88;
  }
  return d;
}

function aimAtPoint(lp, aimPos, ctrl) {
  const dx = aimPos[0] - lp.pos[0];
  const dy = aimPos[1] - lp.pos[1];
  const dz = aimPos[2] - lp.pos[2];
  const h = Math.hypot(dx, dz) || 0.001;
  ctrl.yawDirectDelta = Math.max(-0.36, Math.min(0.36, wrapAngle(Math.atan2(-dx, -dz) - lp.yaw) * 0.78));
  ctrl.pitchDirectDelta = Math.max(-0.30, Math.min(0.30, (Math.atan2(dy, h) - lp.pitch) * 0.78));
  ctrl.aimWorldPoint = [aimPos[0], aimPos[1], aimPos[2]];
}

function getBossWeakAimPos(enemy) {
  if (!enemy) return null;
  if (enemy.archetype === 'kraken_core' && Array.isArray(enemy.coolingPylons)) {
    const pylon = enemy.coolingPylons.find((p) => p && p.alive && Array.isArray(p.pos));
    if (pylon) return pylon.pos;
  }
  if (enemy.archetype === 'charybdis_leviathan' && Array.isArray(enemy.segments)) {
    const weak = enemy.segments.find((s) => s && s.isWeakNode && !s.broken && Array.isArray(s.pos));
    if (weak) return weak.pos;
    if (enemy.segments[0]?.pos) return enemy.segments[0].pos;
  }
  return enemy.pos;
}

function computeSkilledExpeditionControl(lp, sim) {
  const ctrl = {
    surge: 0,
    strafe: 0,
    heave: 0,
    yawDelta: 0,
    pitchDelta: 0,
    yawDirectDelta: 0,
    pitchDirectDelta: 0,
    boost: false,
    firePrimary: false,
    fireHarpoon: false,
    reelIn: false,
    fireTorpedo: false,
    fireSonar: false,
    interactBeacon: false,
    parry: false,
    magLock: false,
    overdrive: false,
    chooseAugment: null,
    diveBellAction: null,
    aimWorldPoint: null,
  };
  if (!lp || !lp.alive) return ctrl;

  // 1. Draft optimal Field Augment immediately
  if (lp.pendingAugmentDraft?.length) {
    let best = 0;
    let rank = 999;
    lp.pendingAugmentDraft.forEach((a, i) => {
      const r = AUG_PRIO.indexOf(a.id);
      const v = r < 0 ? 100 : r;
      if (v < rank) {
        rank = v;
        best = i;
      }
    });
    ctrl.chooseAugment = best;
  }

  // 2. Counter-Parry parryable telegraphs & latched leeches
  if (lp.parryBuffer?.isReady && (lp.staggerTimer || 0) <= 0) {
    for (const e of sim.enemies) {
      if (!e.alive) continue;
      if (
        (e.archetype === 'leech_swarmer' && e.latchedTargetId === lp.id) ||
        (e.telegraphType === 'parryable' && e.telegraphTimer > 0 && e.telegraphTimer <= 0.28 && dist3(e.pos, lp.pos) < 105)
      ) {
        ctrl.parry = true;
        break;
      }
    }
  }

  // 3. Hydro-Graze evade incoming hostile projectiles
  const orbitSign = (sim.tick >> 6) % 2 === 0 ? 1 : -1;
  let incomingThreatProj = false;
  for (let i = 0; i < (sim.projectiles?.length || 0); i++) {
    const pr = sim.projectiles[i];
    if (!pr || pr.team === lp.team) continue;
    const d = dist3(pr.pos, lp.pos);
    if (d < 22) {
      incomingThreatProj = true;
      break;
    }
  }
  if (incomingThreatProj) {
    ctrl.strafe = orbitSign;
    if ((lp.capacitor || 0) > 25 && (lp.boostCooldown || 0) <= 0) ctrl.boost = true;
  }

  // 4. Overdrive when charged and threat nearby
  if ((lp.overdriveCharge || 0) >= 100 && !(lp.overdriveTimer > 0)) {
    if (sim.enemies.some((e) => e.alive && dist3(e.pos, lp.pos) < 115)) ctrl.overdrive = true;
  }
  if (lp.tether?.active) ctrl.reelIn = true;

  const guide = getActiveGuidanceTarget(sim, lp);
  const camp = sim.v4Campaign;

  // Stage 0 of OP 01 requires a sonar ping; periodic sonar tags enemies for +20% resonance
  if (camp?.opId === 'op_1_sunlit_shelf' && camp.stageIndex === 0 && (sim.stats?.sonarPingsCount || 0) < 1) {
    ctrl.fireSonar = true;
  } else if (sim.tick % 420 === 20 && (lp.sonarCooldown || 0) <= 0) {
    ctrl.fireSonar = true;
  }

  // Resist Charybdis vortex pull with Mag-Lock
  const vortexBoss = sim.enemies.find((e) => e.alive && e.archetype === 'charybdis_leviathan' && e.vortexTimer > 0);
  if (vortexBoss && dist3(vortexBoss.pos, lp.pos) < 145) ctrl.magLock = true;

  // Closest enemy & closest dangerous sea-mine
  let nearThreat = null;
  let nearThreatDist = Infinity;
  for (const e of sim.enemies) {
    if (!e.alive) continue;
    const d = dist3(e.pos, lp.pos);
    if (d < nearThreatDist) {
      nearThreatDist = d;
      nearThreat = e;
    }
  }
  let nearMine = null;
  let nearMineDist = Infinity;
  for (const m of sim.seaMines || []) {
    if (!m.alive) continue;
    const d = dist3(m.pos, lp.pos);
    if (d < nearMineDist) {
      nearMineDist = d;
      nearMine = m;
    }
  }

  // Shoot imminent proximity mine before colliding with it
  if (nearMine && nearMineDist < 36 && nearMineDist > 13) {
    aimAtPoint(lp, nearMine.pos, ctrl);
    ctrl.firePrimary = true;
    ctrl.surge = -0.3;
    ctrl.strafe = orbitSign;
    return ctrl;
  }

  const engageEnemy = (enemy, standoff = 40) => {
    const aimPos = getBossWeakAimPos(enemy) || enemy.pos;
    const d = steerToward(lp, enemy.pos, ctrl, { stopDist: standoff, boostDist: 105, orbitDir: orbitSign });
    if (enemy.archetype === 'kraken_core' && enemy.laserActiveTimer > 0) {
      ctrl.heave = lp.pos[1] < enemy.pos[1] + 22 ? 1.0 : 0.25;
      ctrl.strafe = orbitSign;
      if ((lp.capacitor || 0) > 28 && (lp.boostCooldown || 0) <= 0) ctrl.boost = true;
    } else if (d < standoff * 1.4) {
      // Gentle vertical weave avoids mortars
      ctrl.heave = Math.max(-0.9, Math.min(0.9, (aimPos[1] + Math.sin(sim.tick * 0.05) * 8 - lp.pos[1]) * 0.16));
    }
    aimAtPoint(lp, aimPos, ctrl);
    if (d < 145) {
      ctrl.firePrimary = true;
      if (d < 120 && (lp.torpedoCooldown || 0) <= 0) ctrl.fireTorpedo = true;
      if (d < 78 && (enemy.staggerTimer > 0 || (lp.harpoonCooldown || 0) <= 0)) ctrl.fireHarpoon = true;
    }
    return d;
  };

  // Priority A: Boss or Elite objective stages
  if (guide.kind === 'boss' || guide.kind === 'elite_target') {
    let targetEnemy = null;
    if (guide.kind === 'elite_target' && camp?.op1InterceptorId) {
      targetEnemy = sim.enemies.find((e) => e.id === camp.op1InterceptorId && e.alive) || null;
    } else if (guide.kind === 'boss') {
      const wantKraken =
        guide.stageTitle?.includes('REACTOR') || guide.stageTitle?.includes('KRAKEN') || guide.shortLabel?.includes('KRAKEN');
      const arch = wantKraken ? 'kraken_core' : 'charybdis_leviathan';
      targetEnemy = sim.enemies.find((e) => e.alive && e.archetype === arch) || null;
    }
    if (targetEnemy) {
      if (targetEnemy.shieldTenderId) {
        const tender = sim.enemies.find((e) => e.id === targetEnemy.shieldTenderId && e.alive);
        if (tender && dist3(tender.pos, lp.pos) < 115) {
          engageEnemy(tender, 32);
          return ctrl;
        }
      }
      // Clear leeches or point-blank adds first if harassing player
      if (nearThreat && nearThreat.id !== targetEnemy.id && nearThreatDist < 34) {
        engageEnemy(nearThreat, 26);
        return ctrl;
      }
      const standoff =
        targetEnemy.archetype === 'charybdis_leviathan' ? 58 : targetEnemy.archetype === 'kraken_core' ? 46 : 36;
      engageEnemy(targetEnemy, standoff);
      return ctrl;
    }
    steerToward(lp, guide.worldPos, ctrl, { stopDist: 18, boostDist: 70 });
    return ctrl;
  }

  // Priority B: Mine or Vault clearing (OP 02 Stage 1)
  if (guide.kind === 'mine_or_vault' && nearMine && nearMineDist <= dist3(guide.worldPos, lp.pos) + 55) {
    const d = steerToward(lp, nearMine.pos, ctrl, { stopDist: 34, boostDist: 90, orbitDir: orbitSign });
    aimAtPoint(lp, nearMine.pos, ctrl);
    if (d < 95) ctrl.firePrimary = true;
    return ctrl;
  }

  // Priority C: Dive-Bell Voluntary Extraction (Stage 3) — actively orbit & defend inside 28m perimeter!
  if (guide.kind === 'dive_bell') {
    const bells = sim.v3Tier?.diveBells || [];
    const activeBell = bells.find((b) => b.status === 'banking');
    // Prefer shallower bells if multiple are idle (avoids hadal crush/elites while banking)
    const chosenBell =
      activeBell ||
      bells
        .filter((b) => b.status !== 'cooldown')
        .sort((a, b) => dist3(a.pos, lp.pos) + Math.max(0, -a.pos[1] - 280) * 2 - (dist3(b.pos, lp.pos) + Math.max(0, -b.pos[1] - 280) * 2))[0] ||
      bells[0];
    if (chosenBell) {
      const bellCenter = [chosenBell.pos[0], chosenBell.pos[1] + 5.5, chosenBell.pos[2]];
      const d = dist3(lp.pos, bellCenter);
      if (d > 20) {
        steerToward(lp, bellCenter, ctrl, { stopDist: 14, boostDist: 55, orbitDir: orbitSign });
      } else {
        // Trigger bank immediately when idle
        if (chosenBell.status === 'idle' || chosenBell.status === 'voting') {
          ctrl.diveBellAction = 'bank';
          ctrl.interactBeacon = true;
        }
        // Orbit actively around bell inside 18m defense ring so mortars & ambush elites miss!
        const ang = sim.tick * 0.045;
        const orbitPt = [
          bellCenter[0] + Math.cos(ang) * 14,
          bellCenter[1] + 4 + Math.sin(ang * 1.4) * 5,
          bellCenter[2] + Math.sin(ang) * 14,
        ];
        steerToward(lp, orbitPt, ctrl, { stopDist: 3, boostDist: 999 });
        ctrl.strafe = orbitSign * 0.85;
      }
      // Always focus-fire closest threat attacking the Dive-Bell!
      if (nearThreat && nearThreatDist < 95) {
        const aimPos = getBossWeakAimPos(nearThreat) || nearThreat.pos;
        aimAtPoint(lp, aimPos, ctrl);
        ctrl.firePrimary = true;
        if (nearThreatDist < 90 && (lp.torpedoCooldown || 0) <= 0) ctrl.fireTorpedo = true;
        if (nearThreatDist < 60 && (lp.harpoonCooldown || 0) <= 0) ctrl.fireHarpoon = true;
      }
      return ctrl;
    }
  }

  // Priority D: Beacons / Vaults / SOS / Relics
  const goalPos = [...guide.worldPos];
  if (camp?.opId === 'op_3_charybdis_abyss' && camp.stageIndex === 0 && (sim.stats?.maxDepthReachedM || 0) < 252) {
    goalPos[1] = Math.min(goalPos[1], -258);
  }
  const dObj = dist3(lp.pos, goalPos);

  if (dObj <= 19) {
    // Stay inside interact radius while strafing & shooting nearby hostiles so winch/scan completes cleanly!
    const ang = sim.tick * 0.05;
    const holdPt = [goalPos[0] + Math.cos(ang) * 7.5, goalPos[1] + 3.0, goalPos[2] + Math.sin(ang) * 7.5];
    steerToward(lp, holdPt, ctrl, { stopDist: 2, boostDist: 999 });
    ctrl.interactBeacon = true;
    if ((guide.kind === 'story_beacon' || guide.kind === 'sos_beacon' || guide.kind === 'vault_or_sos') && sim.tick % 90 === 0) {
      ctrl.fireSonar = true;
    }
    if (nearThreat && nearThreatDist < 85) {
      const aimPos = getBossWeakAimPos(nearThreat) || nearThreat.pos;
      aimAtPoint(lp, aimPos, ctrl);
      ctrl.firePrimary = true;
      if (nearThreatDist < 80 && (lp.torpedoCooldown || 0) <= 0) ctrl.fireTorpedo = true;
    }
  } else {
    // Clear blocking ambush threats if very close and hull is hurt
    if (nearThreat && nearThreatDist < 36 && lp.hp < lp.maxHp * 0.65) {
      engageEnemy(nearThreat, 30);
    } else {
      steerToward(lp, goalPos, ctrl, { stopDist: 9, boostDist: 62 });
      if (nearThreat && nearThreatDist < 65) {
        aimAtPoint(lp, getBossWeakAimPos(nearThreat) || nearThreat.pos, ctrl);
        ctrl.firePrimary = true;
        ctrl.strafe = orbitSign * 0.55;
      }
    }
  }
  return ctrl;
}

function computeRandomMasherControl(rng) {
  return {
    surge: rng() < 0.7 ? 1 : rng() * 2 - 1,
    strafe: (rng() - 0.5) * 2,
    heave: (rng() - 0.5) * 2,
    yawDelta: (rng() - 0.5) * 2.4,
    pitchDelta: (rng() - 0.5) * 1.4,
    boost: rng() < 0.08,
    firePrimary: true,
    fireHarpoon: rng() < 0.04,
    fireTorpedo: rng() < 0.03,
    fireSonar: rng() < 0.01,
    interactBeacon: rng() < 0.03,
  };
}

function hasAnyNaN(sim) {
  for (const p of sim.players) {
    if (
      !p.pos.every(Number.isFinite) ||
      !p.vel.every(Number.isFinite) ||
      !Number.isFinite(p.hp) ||
      !Number.isFinite(p.yaw) ||
      !Number.isFinite(p.pitch)
    ) {
      return true;
    }
  }
  for (const e of sim.enemies) {
    if (e.alive && (!e.pos.every(Number.isFinite) || !Number.isFinite(e.hp))) return true;
  }
  return false;
}

function runSingleEpisode({ strategy, ep }) {
  const opId = CAMPAIGN_OPS[ep % CAMPAIGN_OPS.length];
  const frameId = FRAMES[ep % FRAMES.length];
  const seed = 8000 + ep * 53;
  // OP 01-02 are scaled for solo (0.75x); OP 03-04 are full-scale deep/apex ops where players can dive solo or +wingmen.
  // Test default 'solo' across ALL 100 episodes to verify true solo agency & survivability across OP 01-04!
  const sim = createMatchState({
    mode: 'coop_pve',
    operationId: opId,
    seed,
    localPlayerId: 'p1',
    localFrameId: frameId,
    wingmanMode: 'solo',
  });
  const lp = sim.players[0];
  const start = [...lp.pos];
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const maxTicks = strategy === 'skilled' ? 18000 : 5400; // 300s skilled, 90s masher
  let nan = false;
  let maxMoved = 0;
  const deathBucketMap = {};
  const playerDeathBucketMap = {};
  const aliveSet = new Set();
  for (const e of sim.enemies || []) if (e?.alive) aliveSet.add(e.id);
  let prevPlayerAlive = Boolean(lp?.alive);

  for (let t = 0; t < maxTicks && sim.matchStatus === 'active'; t++) {
    const ctrl = strategy === 'skilled' ? computeSkilledExpeditionControl(lp, sim) : computeRandomMasherControl(rng);
    stepMatchSimulation(sim, { p1: ctrl }, FIXED_DT);
    if ((t & 31) === 0) {
      if (hasAnyNaN(sim)) nan = true;
      maxMoved = Math.max(maxMoved, dist3(lp.pos, start));
      if (strategy === 'skilled') {
        for (const e of sim.enemies || []) {
          if (e?.id && aliveSet.has(e.id) && !e.alive && Array.isArray(e.pos)) {
            aliveSet.delete(e.id);
            const bk = `${Math.floor(e.pos[0] / 4)},${Math.floor(e.pos[2] / 4)}`;
            deathBucketMap[bk] = (deathBucketMap[bk] || 0) + 1;
          } else if (e?.id && e.alive) {
            aliveSet.add(e.id);
          }
        }
        if (prevPlayerAlive && !lp.alive && Array.isArray(lp.pos)) {
          const bk = `${Math.floor(lp.pos[0] / 4)},${Math.floor(lp.pos[2] / 4)}`;
          deathBucketMap[bk] = (deathBucketMap[bk] || 0) + 1;
          playerDeathBucketMap[bk] = (playerDeathBucketMap[bk] || 0) + 1;
        }
        prevPlayerAlive = Boolean(lp.alive);
      }
    }
  }
  if (hasAnyNaN(sim)) nan = true;
  return {
    ep,
    opId,
    frameId,
    won: sim.matchStatus === 'victory',
    status: sim.matchStatus,
    stageIndex: sim.v4Campaign?.stageIndex ?? 0,
    extractionUnlocked: Boolean(sim.v4Campaign?.extractionUnlocked),
    ticks: sim.tick,
    nan,
    stalled: maxMoved < 2.0,
    score: sim.teamScores.alpha,
    deathBucketMap,
    playerDeathBucketMap,
  };
}

function runIdleSoloEpisode(ep) {
  const ticks = 90 * 60; // 90 simulated seconds
  const sim = createMatchState({
    mode: 'coop_pve',
    operationId: 'op_1_sunlit_shelf',
    seed: 6100 + ep * 17,
    wingmanMode: 'solo',
  });
  for (let t = 0; t < ticks && sim.matchStatus === 'active'; t++) {
    stepMatchSimulation(sim, { p1: {} }, FIXED_DT);
  }
  return {
    ep,
    playersCount: sim.players.length,
    status: sim.matchStatus,
    won: sim.matchStatus === 'victory',
    stageIndex: sim.v4Campaign?.stageIndex ?? 0,
    extractionUnlocked: Boolean(sim.v4Campaign?.extractionUnlocked),
    vaults: sim.stats.vaultsCrackedCount,
    sos: sim.stats.sosScannedCount,
    relics: sim.stats.relicsCollectedCount,
    nan: hasAnyNaN(sim),
  };
}

function runEscortLeashEpisode(ep) {
  const ticks = 60 * 60; // 60 simulated seconds
  const sim = createMatchState({
    mode: 'coop_pve',
    operationId: 'op_1_sunlit_shelf',
    seed: 6200 + ep * 29,
    wingmanMode: 'escort_2',
  });
  const human = sim.players[0];
  const wingmen = sim.players.slice(1);
  let epMaxDist = 0;
  let distSum = 0;
  let distSamples = 0;

  for (let t = 0; t < ticks && sim.matchStatus === 'active'; t++) {
    stepMatchSimulation(sim, { p1: {} }, FIXED_DT);
    if (t >= 300 && (t & 15) === 0 && human.alive) {
      for (const w of wingmen) {
        if (!w.alive) continue;
        const d = Math.hypot(w.pos[0] - human.pos[0], w.pos[2] - human.pos[2]);
        if (d > epMaxDist) epMaxDist = d;
        distSum += d;
        distSamples++;
      }
    }
  }
  const stolen =
    (sim.stats.vaultsCrackedCount || 0) +
    (sim.stats.sosScannedCount || 0) +
    (sim.stats.relicsCollectedCount || 0) +
    (sim.stats.diveBellsBankedCount || 0) +
    (sim.v4Campaign?.storyBeacons?.filter((b) => b.scanned).length || 0);
  let endD = 0;
  for (const w of wingmen) {
    if (w.alive && human.alive) endD = Math.max(endD, Math.hypot(w.pos[0] - human.pos[0], w.pos[2] - human.pos[2]));
  }
  return {
    ep,
    playersCount: sim.players.length,
    status: sim.matchStatus,
    won: sim.matchStatus === 'victory',
    stolen,
    epAvgDistM: distSamples > 0 ? +(distSum / distSamples).toFixed(1) : 0,
    epMaxDistM: +epMaxDist.toFixed(1),
    endDistM: +endD.toFixed(1),
    stageIndex: sim.v4Campaign?.stageIndex ?? 0,
    extractionUnlocked: Boolean(sim.v4Campaign?.extractionUnlocked),
    nan: hasAnyNaN(sim),
  };
}

function runRestartParityCheck(count = 100) {
  let clean = 0;
  for (let i = 0; i < count; i++) {
    const opId = CAMPAIGN_OPS[i % CAMPAIGN_OPS.length];
    const wm = ['solo', 'escort_1', 'escort_2'][i % 3];
    const dirty = createMatchState({ operationId: opId, seed: 1337 + i, wingmanMode: wm });
    for (let k = 0; k < 12; k++) {
      stepMatchSimulation(dirty, { p1: { surge: 0.9, firePrimary: true, fireSonar: k === 2, parry: k === 5 } }, FIXED_DT);
    }
    const fresh = createMatchState({ operationId: opId, seed: 2337 + i, wingmanMode: wm });
    const expectedPlayers = wm === 'solo' ? 1 : wm === 'escort_1' ? 2 : 3;
    const ok =
      fresh.tick === 0 &&
      fresh.teamScores.alpha === 0 &&
      fresh.projectiles.length === 0 &&
      fresh.players.length === expectedPlayers &&
      fresh.players[0].augments.length === 0 &&
      fresh.v4Campaign?.stageIndex === 0 &&
      fresh.v4Campaign?.extractionUnlocked === false &&
      fresh.v4Campaign?.extractionCompletedByPlayer === false;
    if (ok) clean++;
  }
  return { clean, total: count, pass: clean === count };
}

async function runWorkerTask(mode, items, extra = {}) {
  const numWorkers = Math.max(1, Math.min(24, os.cpus().length, items.length));
  const chunks = Array.from({ length: numWorkers }, () => []);
  items.forEach((item, i) => chunks[i % numWorkers].push(item));
  const results = [];
  await Promise.all(
    chunks.map(
      (list) =>
        new Promise((resolve, reject) => {
          const w = new Worker(__filename, { execArgv: [], workerData: { mode, list, ...extra } });
          w.on('message', (msg) => {
            if (Array.isArray(msg)) results.push(...msg);
          });
          w.on('error', reject);
          w.on('exit', (code) => (code ? reject(new Error(`Worker exited ${code}`)) : resolve()));
        })
    )
  );
  return results;
}

function summarizeBatch(strategy, results) {
  const episodes = results.length;
  const wins = results.filter((r) => r.won).length;
  const byOp = {};
  for (const op of CAMPAIGN_OPS) {
    const sub = results.filter((r) => r.opId === op);
    const subWins = sub.filter((r) => r.won).length;
    byOp[op] = {
      episodes: sub.length,
      wins: subWins,
      winRatePct: sub.length ? +((subWins / sub.length) * 100).toFixed(1) : 0,
      avgStage: sub.length ? +(sub.reduce((s, r) => s + r.stageIndex, 0) / sub.length).toFixed(2) : 0,
    };
  }
  return {
    strategy,
    episodes,
    wins,
    winRatePct: +((wins / episodes) * 100).toFixed(1),
    nanCount: results.filter((r) => r.nan).length,
    stallCount: results.filter((r) => r.stalled).length,
    avgScore: Math.round(results.reduce((s, r) => s + r.score, 0) / episodes),
    byOp,
  };
}

export async function runGate2BalanceProof() {
  const t0 = Date.now();
  const [idleDetails, escortDetails] = await Promise.all([
    runWorkerTask('idle_solo', Array.from({ length: 10 }, (_, i) => i)),
    runWorkerTask('escort_leash', Array.from({ length: 5 }, (_, i) => i)),
  ]);

  const idleSolo = {
    episodes: 10,
    simulatedSec: 90,
    winCount: idleDetails.filter((d) => d.won).length,
    anyExtractionUnlocked: idleDetails.some((d) => d.extractionUnlocked),
    maxStageIndex: Math.max(0, ...idleDetails.map((d) => d.stageIndex)),
    nanCount: idleDetails.filter((d) => d.nan).length,
    details: idleDetails,
  };
  idleSolo.pass =
    idleSolo.winCount === 0 && !idleSolo.anyExtractionUnlocked && idleSolo.maxStageIndex === 0 && idleSolo.nanCount === 0;

  const escortLeash = {
    episodes: 5,
    simulatedSec: 60,
    winCount: escortDetails.filter((d) => d.won).length,
    objectivesStolen: escortDetails.reduce((s, d) => s + d.stolen, 0),
    avgWingmanDistM: +(escortDetails.reduce((s, d) => s + d.epAvgDistM, 0) / Math.max(1, escortDetails.length)).toFixed(1),
    maxWingmanDistM: Math.max(0, ...escortDetails.map((d) => d.epMaxDistM)),
    endMaxWingmanDistM: Math.max(0, ...escortDetails.map((d) => d.endDistM)),
    nanCount: escortDetails.filter((d) => d.nan).length,
    details: escortDetails,
  };
  escortLeash.pass =
    escortLeash.winCount === 0 &&
    escortLeash.objectivesStolen === 0 &&
    escortLeash.nanCount === 0 &&
    escortLeash.avgWingmanDistM <= 45.0 &&
    escortLeash.maxWingmanDistM <= 100.0 &&
    escortLeash.endMaxWingmanDistM <= 55.0;

  const [skilledRes, masherRes] = await Promise.all([
    runWorkerTask('episode_batch', Array.from({ length: 100 }, (_, i) => i), { strategy: 'skilled' }),
    runWorkerTask('episode_batch', Array.from({ length: 100 }, (_, i) => i), { strategy: 'masher' }),
  ]);
  const skilled = summarizeBatch('skilled', skilledRes);
  const masher = summarizeBatch('masher', masherRes);
  const restarts = runRestartParityCheck(100);
  const mergedBuckets = {};
  const mergedPlayerBuckets = {};
  let totalDeaths = 0;
  let maxBucketCount = 0;
  let totalPlayerDeaths = 0;
  let maxPlayerBucketCount = 0;
  for (const r of skilledRes) {
    for (const [k, c] of Object.entries(r.deathBucketMap || {})) {
      mergedBuckets[k] = (mergedBuckets[k] || 0) + c;
      totalDeaths += c;
      if (mergedBuckets[k] > maxBucketCount) maxBucketCount = mergedBuckets[k];
    }
    for (const [k, c] of Object.entries(r.playerDeathBucketMap || {})) {
      mergedPlayerBuckets[k] = (mergedPlayerBuckets[k] || 0) + c;
      totalPlayerDeaths += c;
      if (mergedPlayerBuckets[k] > maxPlayerBucketCount) maxPlayerBucketCount = mergedPlayerBuckets[k];
    }
  }
  const deathBuckets = {
    gridCellM: 4,
    totalDeaths,
    uniqueBuckets: Object.keys(mergedBuckets).length,
    maxBucketCount,
    maxZoneDeathShare: totalDeaths > 0 ? +(maxBucketCount / totalDeaths).toFixed(4) : 0,
  };
  const playerDeathBuckets = {
    gridCellM: 4,
    totalDeaths: totalPlayerDeaths,
    uniqueBuckets: Object.keys(mergedPlayerBuckets).length,
    maxBucketCount: maxPlayerBucketCount,
    maxZoneDeathShare: totalPlayerDeaths > 0 ? +(maxPlayerBucketCount / totalPlayerDeaths).toFixed(4) : 0,
  };

  const checks = {
    idleSoloZeroWinsStage0: idleSolo.pass,
    escortLeashZeroAutonomy: escortLeash.pass,
    skilledWinGe60: skilled.winRatePct >= 60.0,
    masherWinLe20: masher.winRatePct <= 20.0,
    zeroNaN: idleSolo.nanCount + escortLeash.nanCount + skilled.nanCount + masher.nanCount === 0,
    zeroStalls: skilled.stallCount === 0,
    restarts100Clean: restarts.pass,
  };
  const pass = Object.values(checks).every(Boolean);
  const elapsedSec = +((Date.now() - t0) / 1000).toFixed(2);
  const summary = { pass, elapsedSec, checks, idleSolo, escortLeash, skilled, masher, deathBuckets, playerDeathBuckets, restarts };
  console.log(
    `[Gate 2] idleSoloWins=${idleSolo.winCount}/10(stg=${idleSolo.maxStageIndex}) escortStolen=${escortLeash.objectivesStolen}(avgD=${escortLeash.avgWingmanDistM}m,maxD=${escortLeash.maxWingmanDistM}m,endD=${escortLeash.endMaxWingmanDistM}m) skilled=${skilled.winRatePct}% masher=${masher.winRatePct}% nan=${skilled.nanCount + masher.nanCount} stalls=${skilled.stallCount} restarts=${restarts.clean}/100 (${elapsedSec}s) | PASS=${pass}`
  );
  console.log('  Skilled by OP:', JSON.stringify(skilled.byOp));
  console.log('  Masher by OP:', JSON.stringify(masher.byOp));
  return summary;
}

if (!isMainThread && workerData?.mode) {
  if (workerData.mode === 'episode_batch') {
    parentPort.postMessage(workerData.list.map((ep) => runSingleEpisode({ strategy: workerData.strategy, ep })));
  } else if (workerData.mode === 'idle_solo') {
    parentPort.postMessage(workerData.list.map((ep) => runIdleSoloEpisode(ep)));
  } else if (workerData.mode === 'escort_leash') {
    parentPort.postMessage(workerData.list.map((ep) => runEscortLeashEpisode(ep)));
  }
} else if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runGate2BalanceProof()
    .then((res) => {
      fs.writeFileSync(path.join(CAPTURES, 'v4_gate2_balance.json'), JSON.stringify(res, null, 2));
      process.exit(res.pass ? 0 : 1);
    })
    .catch((err) => {
      console.error('[Gate 2 FATAL]', err);
      process.exit(2);
    });
}
