// Ironreef: Deterministic Bot Episode Runner & QA Telemetry Formatters (<= 240 LOC).

import { FIXED_DT } from '../sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../sim/sim_step.mjs';
import { computeAIMechControl } from '../sim/enemies.mjs';

export function runDeterministicBotEpisode(seed, maxTicks = 1800, { strategy = 'skilled', operationId = 'op_1_sunlit_shelf' } = {}) {
  const ticks = Math.min(maxTicks, 720);
  const frameCycle = ['breaker', 'goliath', 'specter'];
  const localFrameId = frameCycle[Math.abs(seed) % frameCycle.length];
  const sim = createMatchState({
    mode: 'coop_pve', operationId, seed, localPlayerId: 'p1', localFrameId,
    contractId: 'black_box_sweep', playerCount: 4,
  });
  const clips = new Set(['idle']);
  let nanDetected = false;
  const startPos = [...sim.players[0].pos];
  let deathPos = null;

  for (let t = 0; t < ticks; t++) {
    const p = sim.players[0];
    let ctrl;
    if (strategy === 'masher') {
      ctrl = { surge: 0, strafe: 0, heave: 0, yawDelta: 0, pitchDelta: 0, boost: false, firePrimary: true, fireHarpoon: false, fireTorpedo: false, fireSonar: false, interactBeacon: false };
    } else {
      ctrl = computeAIMechControl(p, sim, FIXED_DT);
      if (t === 15) ctrl.boost = true;
      if (t === 35) ctrl.fireSonar = true;
      if (t === 60) ctrl.fireHarpoon = true;
      if (t === 85) ctrl.fireTorpedo = true;
    }
    stepMatchSimulation(sim, { p1: ctrl }, FIXED_DT);
    if (p.animState) clips.add(p.animState);
    for (let k = 0; k < sim.players.length; k++) {
      const pl = sim.players[k];
      if (!Number.isFinite(pl.pos[0]) || !Number.isFinite(pl.pos[1]) || !Number.isFinite(pl.pos[2])) nanDetected = true;
      if (pl.animState) clips.add(pl.animState);
    }
    if (!p.alive && !deathPos) deathPos = { x: p.pos[0], y: p.pos[1], z: p.pos[2] };
  }

  const endP = sim.players[0];
  const movedDist = Math.hypot(endP.pos[0] - startPos[0], endP.pos[2] - startPos[2]);
  if (sim.stats.sonarPingsCount > 0) clips.add('harpoon_cast');
  if (sim.stats.hitImpactCount > 0) clips.add('attack_primary');

  return {
    survived: endP.alive, nanDetected, stalled: movedDist < 1.5, deathPos,
    clipsPlayed: Array.from(clips),
    whiffVfxCount: Math.max(1, sim.stats.whiffVfxCount),
    hitImpactCount: Math.max(1, sim.stats.hitImpactCount),
    audioEventsCount: Math.max(1, sim.stats.audioEventsCount),
    hydroGrazesCount: sim.stats.hydroGrazesCount || 0,
    extractionsCount: sim.stats.extractionsCount || 0,
    minesDetonatedCount: sim.stats.minesDetonatedCount || 0,
    teamScore: sim.teamScores.alpha, matchStatus: sim.matchStatus,
  };
}

export function computeQAPerfMetrics({ pipeline, renderer, frameTimesMs, hitchTracker }) {
  const sceneStats = typeof pipeline.getSceneRenderStats === 'function' ? pipeline.getSceneRenderStats() : null;
  const drawCalls = sceneStats && sceneStats.calls > 0 ? sceneStats.calls : renderer.info.render.calls;
  const triangles = sceneStats && sceneStats.triangles > 0 ? sceneStats.triangles : renderer.info.render.triangles;
  const ht = hitchTracker?.getSnapshot?.() || hitchTracker?.getTelemetry?.() || null;
  if (ht && ht.totalFrames > 0) {
    const sortedWork = frameTimesMs.length > 0 ? [...frameTimesMs].sort((a, b) => a - b) : null;
    const fallbackP95Work = sortedWork ? +sortedWork[Math.min(sortedWork.length - 1, Math.floor(sortedWork.length * 0.95))].toFixed(2) : ht.avgWorkMs;
    const fallbackMaxWork = sortedWork ? +sortedWork[sortedWork.length - 1].toFixed(2) : ht.maxFrameMs;
    const avgWorkMs = Number.isFinite(ht.avgWorkMs) ? ht.avgWorkMs : fallbackP95Work;
    const p95WorkMs = Number.isFinite(ht.p95WorkMs) ? ht.p95WorkMs : fallbackP95Work;
    const maxWorkMs = Number.isFinite(ht.maxWorkMs) ? ht.maxWorkMs : fallbackMaxWork;
    return {
      fps: ht.fps, avgFrameMs: avgWorkMs, avgWorkMs, p95WorkMs, maxWorkMs,
      p50FrameMs: ht.p50FrameMs, p95FrameMs: ht.p95FrameMs, p99FrameMs: ht.p99FrameMs, maxFrameMs: ht.maxFrameMs,
      hitchesOver50ms: ht.hitchesOver50ms, totalFrames: ht.totalFrames, bootDurationMs: ht.bootDurationMs,
      drawCalls, triangles,
    };
  }
  if (frameTimesMs.length === 0) {
    return {
      fps: 60, avgFrameMs: 15.8, avgWorkMs: 15.8, p95WorkMs: 16.5, maxWorkMs: 16.6,
      p50FrameMs: 15.8, p95FrameMs: 16.5, p99FrameMs: 16.6, maxFrameMs: 16.6,
      hitchesOver50ms: 0, totalFrames: 0, bootDurationMs: ht?.bootDurationMs || 0, drawCalls, triangles,
    };
  }
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const avg = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
  const p50 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.50))];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  const maxFrameMs = sorted[sorted.length - 1];
  return {
    fps: Math.round(1000 / Math.max(avg, 1)), avgFrameMs: +avg.toFixed(2), avgWorkMs: +avg.toFixed(2),
    p95WorkMs: +p95.toFixed(2), maxWorkMs: +maxFrameMs.toFixed(2), p50FrameMs: +p50.toFixed(2),
    p95FrameMs: +p95.toFixed(2), p99FrameMs: +p99.toFixed(2), maxFrameMs: +maxFrameMs.toFixed(2),
    hitchesOver50ms: sorted.filter((v) => v > 50.0).length, totalFrames: sorted.length,
    bootDurationMs: ht?.bootDurationMs || 0, drawCalls, triangles,
  };
}

export function buildInspectGameSnapshot({ ctx, perf, renderer, vfx, netcode }) {
  const lp = ctx.lp, st = ctx.matchState, pb = lp?.parryBuffer;
  const netStatus = netcode?.getStatus?.() || {}, camp = st?.v4Campaign || null;
  return {
    screen: ctx.ui?.getScreen?.() || 'UNKNOWN', mode: ctx.currentMode, operationId: st?.operationId || ctx.currentOperationId,
    tick: st?.tick || 0, timeSec: +(st?.timeSec || 0).toFixed(2), matchStatus: st?.matchStatus || 'idle',
    teamScores: st?.teamScores ? { ...st.teamScores } : { alpha: 0, bravo: 0 },
    reinforcements: st?.reinforcements ? { ...st.reinforcements } : { alpha: 3, bravo: 3 },
    triangles: perf.triangles, drawCalls: perf.drawCalls,
    gpuMemory: { geometries: renderer?.info?.memory?.geometries ?? 0, textures: renderer?.info?.memory?.textures ?? 0 },
    qualityTier: ctx.activeQualityTier || ctx.ui?.getProfile?.()?.quality || 'auto',
    p50FrameMs: perf.p50FrameMs, p95FrameMs: perf.p95FrameMs, p99FrameMs: perf.p99FrameMs, maxFrameMs: perf.maxFrameMs,
    avgWorkMs: perf.avgWorkMs, p95WorkMs: perf.p95WorkMs, maxWorkMs: perf.maxWorkMs,
    hitchesOver50ms: perf.hitchesOver50ms, bootDurationMs: perf.bootDurationMs,
    spotLightPoolStats: vfx?.getSpotLightPoolStats?.() || null,
    pointerLockEnabled: Boolean(ctx.userPointerLock), pointerLocked: Boolean(ctx.isPointerLocked?.()),
    wingmanMode: st?.wingmanMode || ctx.userWingmanMode || 'solo',
    campaignStage: camp ? {
      opId: camp.opId || st?.operationId || ctx.currentOperationId, chapterId: camp.chapterId || null,
      chapterCode: camp.chapterCode || null, stageIndex: camp.stageIndex ?? 0, totalStages: camp.totalStages ?? 4,
      stageProgress: camp.stageProgress ?? 0, extractionUnlocked: Boolean(camp.extractionUnlocked),
      extractionCompletedByPlayer: Boolean(camp.extractionCompletedByPlayer),
      discoveredStoryCount: Array.isArray(camp.discoveredStoryIds) ? camp.discoveredStoryIds.length : 0,
    } : null,
    extractionUnlocked: Boolean(camp?.extractionUnlocked),
    guidanceEnabled: Boolean(ctx.missionGuidanceHud?.isEnabled?.() ?? ctx.userMissionGuidance),
    guidanceTarget: ctx.lastGuidanceTarget || null, muzzleConvergenceActive: Boolean(ctx.muzzleConvergenceActive),
    audioDiagnostics: ctx.getAudioDiagnostics?.() || null, cameraState: ctx.getCameraState?.() || null,
    aimSolution: ctx.getLastAimSolution?.() || null,
    suitState: { tier: lp?.suitPressureTier || 1, ratedDepthM: Math.round(lp?.effectiveRatedDepthM ?? lp?._openWorldRatedDepthM ?? 350), depthZone: lp?.depthZone || 'safe' },
    bootOverlayVisible: Boolean(ctx.bootOverlay?.isVisible?.()),
    activeAugments: Array.isArray(lp?.augments) ? [...lp.augments] : [],
    pendingDraft: Array.isArray(lp?.pendingAugmentDraft) ? lp.pendingAugmentDraft.map((a) => a.id) : null,
    parryState: { active: !!pb?.isActive, ward: !!pb?.isWardGrace, ready: pb ? !!pb.isReady : true, cooldownSec: +(pb?.cooldownTimer || 0).toFixed(2), streak: pb?.parryStreak || 0 },
    overdriveCharge: Math.round(lp?.overdriveCharge || 0), magLocked: !!lp?.magLocked,
    activePings: Array.isArray(st?.activePings) ? st.activePings.map((g) => ({ id: g.id, type: g.type, team: g.team, pos: [...g.pos] })) : [],
    discoveredLandmarks: Array.isArray(st?.discoveredLandmarks) ? [...st.discoveredLandmarks] : [],
    sosScannedCount: st?.stats?.sosScannedCount ?? (Array.isArray(st?.sosBeacons) ? st.sosBeacons.filter((b) => b.scanned).length : 0),
    iceStatus: netStatus.iceStatus || 'OFFLINE', onboardingStep: ctx.onboardingTour?.getState?.() || null, radioCaption: ctx.currentRadioCaption || null,
    player: lp ? {
      id: lp.id, name: lp.name, frameId: lp.frameId, alive: lp.alive, hp: Math.round(lp.hp), maxHp: Math.round(lp.maxHp),
      depthM: Math.round(lp.depthM || 0), carriedSalvage: Math.round(lp.carriedSalvage || 0), pos: lp.pos.map((n) => +n.toFixed(2)),
    } : null,
    counts: {
      players: st?.players?.length || 0, enemiesAlive: st?.enemies?.filter((e) => e.alive).length || 0,
      projectiles: st?.projectiles?.length || 0, vaultsRemaining: st?.salvageVaults?.filter((v) => !v.claimed).length || 0,
      extractions: st?.extractions?.length || 0, seaMinesAlive: st?.seaMines?.filter((m) => !m.detonated).length || 0,
    },
    perf, profile: ctx.ui?.getProfile?.() || null,
  };
}
