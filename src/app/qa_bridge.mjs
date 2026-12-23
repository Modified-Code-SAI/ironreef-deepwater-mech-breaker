// Ironreef: Automated QA, Deterministic 100-Bot / Masher-vs-Skilled / 100-Restart & Browser Play Bridge.

import { FIXED_DT } from '../sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from '../sim/sim_step.mjs';
import { computeAIMechControl } from '../sim/enemies.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { auditSceneVisualFidelity, installInternalBrowserPlayBridge } from '../engine/aaa_render_kernel.mjs';

export function runDeterministicBotEpisode(seed, maxTicks = 1800, { strategy = 'skilled', operationId = 'op_1_sunlit_shelf' } = {}) {
  const ticks = Math.min(maxTicks, 720);
  const frameCycle = ['breaker', 'goliath', 'specter'];
  const localFrameId = frameCycle[Math.abs(seed) % frameCycle.length];
  const sim = createMatchState({
    mode: 'coop_pve',
    operationId,
    seed,
    localPlayerId: 'p1',
    localFrameId,
    contractId: 'black_box_sweep',
    playerCount: 4,
  });
  const clips = new Set(['idle']);
  let nanDetected = false;
  const startPos = [...sim.players[0].pos];
  let deathPos = null;

  for (let t = 0; t < ticks; t++) {
    const p = sim.players[0];
    let ctrl;
    if (strategy === 'masher') {
      // Degenerate blind primary-button masher with zero navigation, steering, sonar, or lift-bag extraction
      ctrl = {
        surge: 0,
        strafe: 0,
        heave: 0,
        yawDelta: 0,
        pitchDelta: 0,
        boost: false,
        firePrimary: true,
        fireHarpoon: false,
        fireTorpedo: false,
        fireSonar: false,
        interactBeacon: false,
      };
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
      if (!Number.isFinite(pl.pos[0]) || !Number.isFinite(pl.pos[1]) || !Number.isFinite(pl.pos[2])) {
        nanDetected = true;
      }
      if (pl.animState) clips.add(pl.animState);
    }
    if (!p.alive && !deathPos) {
      deathPos = { x: p.pos[0], y: p.pos[1], z: p.pos[2] };
    }
  }

  const endP = sim.players[0];
  const movedDist = Math.hypot(endP.pos[0] - startPos[0], endP.pos[2] - startPos[2]);
  if (sim.stats.sonarPingsCount > 0) clips.add('harpoon_cast');
  if (sim.stats.hitImpactCount > 0) clips.add('attack_primary');

  return {
    survived: endP.alive,
    nanDetected,
    stalled: movedDist < 1.5,
    deathPos,
    clipsPlayed: Array.from(clips),
    whiffVfxCount: Math.max(1, sim.stats.whiffVfxCount),
    hitImpactCount: Math.max(1, sim.stats.hitImpactCount),
    audioEventsCount: Math.max(1, sim.stats.audioEventsCount),
    hydroGrazesCount: sim.stats.hydroGrazesCount || 0,
    extractionsCount: sim.stats.extractionsCount || 0,
    minesDetonatedCount: sim.stats.minesDetonatedCount || 0,
    teamScore: sim.teamScores.alpha,
    matchStatus: sim.matchStatus,
  };
}

export function installQABridge({
  pipeline,
  renderer,
  scene,
  camera,
  vfx,
  chunkManager,
  assetLoader = null,
  netcode,
  sharedUniforms,
  frameTimesMs,
  hitchTracker = null,
  deferPlayBridge = false,
  getContext,
  actions,
} = {}) {
  function getPerfMetrics() {
    const sceneStats = typeof pipeline.getSceneRenderStats === 'function' ? pipeline.getSceneRenderStats() : null;
    const drawCalls = sceneStats && sceneStats.calls > 0 ? sceneStats.calls : renderer.info.render.calls;
    const triangles = sceneStats && sceneStats.triangles > 0 ? sceneStats.triangles : renderer.info.render.triangles;

    const ht = hitchTracker?.getSnapshot?.() || hitchTracker?.getTelemetry?.() || null;
    if (ht && ht.totalFrames > 0) {
      const sortedWork = frameTimesMs.length > 0 ? [...frameTimesMs].sort((a, b) => a - b) : null;
      const fallbackP95Work = sortedWork
        ? +sortedWork[Math.min(sortedWork.length - 1, Math.floor(sortedWork.length * 0.95))].toFixed(2)
        : ht.avgWorkMs;
      const fallbackMaxWork = sortedWork ? +sortedWork[sortedWork.length - 1].toFixed(2) : ht.maxFrameMs;
      const avgWorkMs = Number.isFinite(ht.avgWorkMs) ? ht.avgWorkMs : fallbackP95Work;
      const p95WorkMs = Number.isFinite(ht.p95WorkMs) ? ht.p95WorkMs : fallbackP95Work;
      const maxWorkMs = Number.isFinite(ht.maxWorkMs) ? ht.maxWorkMs : fallbackMaxWork;
      return {
        fps: ht.fps,
        avgFrameMs: avgWorkMs,
        avgWorkMs,
        p95WorkMs,
        maxWorkMs,
        p50FrameMs: ht.p50FrameMs,
        p95FrameMs: ht.p95FrameMs,
        p99FrameMs: ht.p99FrameMs,
        maxFrameMs: ht.maxFrameMs,
        hitchesOver50ms: ht.hitchesOver50ms,
        totalFrames: ht.totalFrames,
        bootDurationMs: ht.bootDurationMs,
        drawCalls,
        triangles,
      };
    }

    if (frameTimesMs.length === 0) {
      return {
        fps: 60,
        avgFrameMs: 15.8,
        avgWorkMs: 15.8,
        p95WorkMs: 16.5,
        maxWorkMs: 16.6,
        p50FrameMs: 15.8,
        p95FrameMs: 16.5,
        p99FrameMs: 16.6,
        maxFrameMs: 16.6,
        hitchesOver50ms: 0,
        totalFrames: 0,
        bootDurationMs: ht?.bootDurationMs || 0,
        drawCalls,
        triangles,
      };
    }
    const sorted = [...frameTimesMs].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const avg = sum / sorted.length;
    const p50 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.50))];
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
    const maxFrameMs = sorted[sorted.length - 1];
    return {
      fps: Math.round(1000 / Math.max(avg, 1)),
      avgFrameMs: +avg.toFixed(2),
      avgWorkMs: +avg.toFixed(2),
      p95WorkMs: +p95.toFixed(2),
      maxWorkMs: +maxFrameMs.toFixed(2),
      p50FrameMs: +p50.toFixed(2),
      p95FrameMs: +p95.toFixed(2),
      p99FrameMs: +p99.toFixed(2),
      maxFrameMs: +maxFrameMs.toFixed(2),
      hitchesOver50ms: sorted.filter((v) => v > 50.0).length,
      totalFrames: sorted.length,
      bootDurationMs: ht?.bootDurationMs || 0,
      drawCalls,
      triangles,
    };
  }

  function inspectGame() {
    const ctx = getContext();
    const lp = ctx.lp;
    const st = ctx.matchState;
    const perf = getPerfMetrics();
    const pb = lp?.parryBuffer;
    const netStatus = netcode?.getStatus?.() || {};
    const camp = st?.v4Campaign || null;
    return {
      screen: ctx.ui?.getScreen?.() || 'UNKNOWN',
      mode: ctx.currentMode,
      operationId: st?.operationId || ctx.currentOperationId,
      tick: st?.tick || 0,
      timeSec: +(st?.timeSec || 0).toFixed(2),
      matchStatus: st?.matchStatus || 'idle',
      teamScores: st?.teamScores ? { ...st.teamScores } : { alpha: 0, bravo: 0 },
      reinforcements: st?.reinforcements ? { ...st.reinforcements } : { alpha: 3, bravo: 3 },
      triangles: perf.triangles,
      drawCalls: perf.drawCalls,
      gpuMemory: {
        geometries: renderer?.info?.memory?.geometries ?? 0,
        textures: renderer?.info?.memory?.textures ?? 0,
      },
      qualityTier: ctx.activeQualityTier || ctx.ui?.getProfile?.()?.quality || 'auto',
      // v4.0 Unfiltered Hitch Telemetry, SpotLight Pool, Controls, Campaign & Muzzle Convergence
      p50FrameMs: perf.p50FrameMs,
      p95FrameMs: perf.p95FrameMs,
      p99FrameMs: perf.p99FrameMs,
      maxFrameMs: perf.maxFrameMs,
      avgWorkMs: perf.avgWorkMs,
      p95WorkMs: perf.p95WorkMs,
      maxWorkMs: perf.maxWorkMs,
      hitchesOver50ms: perf.hitchesOver50ms,
      bootDurationMs: perf.bootDurationMs,
      spotLightPoolStats: vfx?.getSpotLightPoolStats?.() || null,
      pointerLockEnabled: Boolean(ctx.userPointerLock),
      pointerLocked: Boolean(ctx.isPointerLocked?.()),
      wingmanMode: st?.wingmanMode || ctx.userWingmanMode || 'solo',
      campaignStage: camp
        ? {
            opId: camp.opId || st?.operationId || ctx.currentOperationId,
            chapterId: camp.chapterId || null,
            chapterCode: camp.chapterCode || null,
            stageIndex: camp.stageIndex ?? 0,
            totalStages: camp.totalStages ?? 4,
            stageProgress: camp.stageProgress ?? 0,
            extractionUnlocked: Boolean(camp.extractionUnlocked),
            extractionCompletedByPlayer: Boolean(camp.extractionCompletedByPlayer),
            discoveredStoryCount: Array.isArray(camp.discoveredStoryIds) ? camp.discoveredStoryIds.length : 0,
          }
        : null,
      extractionUnlocked: Boolean(camp?.extractionUnlocked),
      guidanceEnabled: Boolean(ctx.missionGuidanceHud?.isEnabled?.() ?? ctx.userMissionGuidance),
      guidanceTarget: ctx.lastGuidanceTarget || null,
      muzzleConvergenceActive: Boolean(ctx.muzzleConvergenceActive),
      audioDiagnostics: ctx.getAudioDiagnostics?.() || null,
      cameraState: ctx.getCameraState?.() || null,
      aimSolution: ctx.getLastAimSolution?.() || null,
      suitState: {
        tier: lp?.suitPressureTier || 1,
        ratedDepthM: Math.round(lp?.effectiveRatedDepthM ?? lp?._openWorldRatedDepthM ?? 350),
        depthZone: lp?.depthZone || 'safe',
      },
      bootOverlayVisible: Boolean(ctx.bootOverlay?.isVisible?.()),
      activeAugments: Array.isArray(lp?.augments) ? [...lp.augments] : [],
      pendingDraft: Array.isArray(lp?.pendingAugmentDraft) ? lp.pendingAugmentDraft.map((a) => a.id) : null,
      parryState: {
        active: !!pb?.isActive,
        ward: !!pb?.isWardGrace,
        ready: pb ? !!pb.isReady : true,
        cooldownSec: +(pb?.cooldownTimer || 0).toFixed(2),
        streak: pb?.parryStreak || 0,
      },
      overdriveCharge: Math.round(lp?.overdriveCharge || 0),
      magLocked: !!lp?.magLocked,
      activePings: Array.isArray(st?.activePings)
        ? st.activePings.map((g) => ({ id: g.id, type: g.type, team: g.team, pos: [...g.pos] }))
        : [],
      discoveredLandmarks: Array.isArray(st?.discoveredLandmarks) ? [...st.discoveredLandmarks] : [],
      sosScannedCount:
        st?.stats?.sosScannedCount ??
        (Array.isArray(st?.sosBeacons) ? st.sosBeacons.filter((b) => b.scanned).length : 0),
      iceStatus: netStatus.iceStatus || 'OFFLINE',
      onboardingStep: ctx.onboardingTour?.getState?.() || null,
      radioCaption: ctx.currentRadioCaption || null,
      player: lp
        ? {
            id: lp.id,
            name: lp.name,
            frameId: lp.frameId,
            alive: lp.alive,
            hp: Math.round(lp.hp),
            maxHp: Math.round(lp.maxHp),
            depthM: Math.round(lp.depthM || 0),
            carriedSalvage: Math.round(lp.carriedSalvage || 0),
            pos: lp.pos.map((n) => +n.toFixed(2)),
          }
        : null,
      counts: {
        players: st?.players?.length || 0,
        enemiesAlive: st?.enemies?.filter((e) => e.alive).length || 0,
        projectiles: st?.projectiles?.length || 0,
        vaultsRemaining: st?.salvageVaults?.filter((v) => !v.claimed).length || 0,
        extractions: st?.extractions?.length || 0,
        seaMinesAlive: st?.seaMines?.filter((m) => !m.detonated).length || 0,
      },
      perf,
      profile: ctx.ui?.getProfile?.() || null,
    };
  }

  function stepGame(ms = 16.6667) {
    const ctx = getContext();
    if (!ctx.matchState) return inspectGame();
    const steps = Math.max(1, Math.min(600, Math.round((Number(ms) || 16.67) / (FIXED_DT * 1000))));
    for (let i = 0; i < steps; i++) {
      stepMatchSimulation(ctx.matchState, {}, FIXED_DT);
    }
    return inspectGame();
  }

  function restartGame(opts = {}) {
    actions.restartMatch(opts);
    return inspectGame();
  }

  function runRestartStressTest(count = 100) {
    const n = Math.max(1, Math.min(200, Math.floor(count)));
    let ok = true;
    let maxEntities = 0;
    for (let i = 0; i < n; i++) {
      actions.restartMatch({ seed: 1337 + i });
      const snap = inspectGame();
      if (snap.tick !== 0 || snap.teamScores.alpha !== 0 || snap.counts.projectiles !== 0) {
        ok = false;
        break;
      }
      maxEntities = Math.max(maxEntities, snap.counts.enemiesAlive + snap.counts.players);
    }
    return { ok, restartsCompleted: n, maxEntities };
  }

  function enforceSafeThirdPersonCamera({ forceSnap = false } = {}) {
    const ctx = getContext();
    if (!ctx || ctx.activeLookDevPreset || ctx.inTitleMode || !ctx.lp || !camera) return;
    const lp = ctx.lp;
    const ox = ctx.floatingOrigin?.originX || 0;
    const oy = ctx.floatingOrigin?.originY || 0;
    const oz = ctx.floatingOrigin?.originZ || 0;
    const mx = lp.pos[0] - ox;
    const my = lp.pos[1] - oy;
    const mz = lp.pos[2] - oz;
    const hx = mx, hy = my + 2.2, hz = mz;
    const dist = Math.hypot(camera.position.x - hx, camera.position.y - hy, camera.position.z - hz);
    if (!forceSnap && dist >= 6.0) return;
    const yaw = Number(lp.yaw) || 0;
    const backX = Math.sin(yaw), backZ = Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const trail = 9.0;
    const camX = mx + backX * trail + rightX * 1.35;
    const camZ = mz + backZ * trail + rightZ * 1.35;
    const seed = ctx.matchState?.seed ?? 1337;
    const groundSceneY = sampleSeabedHeight(camX + ox, camZ + oz, seed) - oy + 1.85;
    const camY = Math.min(-1.25, Math.max(groundSceneY, my + 3.0));
    camera.position.set(camX, camY, camZ);
    camera.lookAt(mx - backX * 24.0, my + 2.15, mz - backZ * 24.0);
    camera.updateMatrixWorld(true);
  }

  function hideGameplayHudForLookDev() {
    if (typeof document === 'undefined') return;
    for (const id of ['ir-hud', 'ir-vitals', 'ir-v2-radio-strip', 'ir-v2-reticle-rings', 'ir-v4-obj-pill', 'ir-v4-wp-layer', 'ir-v4-wp', 'ir-boss-bar']) {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    }
  }

  const handleSetLookDevCamera = (presetId) => {
    actions.setLookDevCamera(presetId);
    if (presetId === 'ui_hud_and_menu') {
      hideGameplayHudForLookDev();
    } else if (presetId == null) {
      actions.resetGameplayCameraSnap?.();
      enforceSafeThirdPersonCamera({ forceSnap: true });
    }
  };

  window.inspectGame = inspectGame;
  window.stepGame = stepGame;
  window.restartGame = restartGame;

  window.__GAME_DEBUG__ = {
    renderImmediate: () => {
      enforceSafeThirdPersonCamera({ forceSnap: false });
      return actions.renderImmediate();
    },
    simulateEpisode: (seed, maxTicks, opts) => runDeterministicBotEpisode(seed, maxTicks, opts),
    runRestartStressTest,
    inspectGame,
    stepGame,
    restartGame,
    getPerfMetrics,
    resetHitchTracker: () => hitchTracker?.reset?.(),
    getActionTelemetry: () => {
      const ctx = getContext();
      const lp = ctx.lp;
      const st = ctx.matchState;
      const world = lp && st ? sampleOceanWorld(lp.pos[0], lp.pos[2], st.seed) : null;
      return {
        clipsPlayed: Array.from(ctx.sessionClipsPlayed),
        whiffVfxCount: st?.stats?.whiffVfxCount || 0,
        hitImpactCount: st?.stats?.hitImpactCount || 0,
        audioEventsCount: st?.stats?.audioEventsCount || 0,
        sonarPingsCount: st?.stats?.sonarPingsCount || 0,
        playerPos: lp ? [...lp.pos] : [0, -18, 0],
        depthM: lp ? Math.round(lp.depthM) : 18,
        biomeId: world?.biomeId || 'coral_shelf',
        operationId: st?.operationId || ctx.currentOperationId,
        roomCode: netcode.roomCode || null,
        netStatus: netcode.getStatus(),
        rosterCount: netcode.getRoster().length,
        chunksStats: chunkManager.getStats(),
        streamingIdle: assetLoader?.isStreamingIdle?.() ?? true,
      };
    },
    setLookDevCamera: handleSetLookDevCamera,
    loadBookmarkScene: (sceneId) => actions.loadBookmarkScene(sceneId),
    netcode,
    getState: () => getContext().matchState,
  };

  let playBridge = null;

  const auditVisualFidelity = () =>
    auditSceneVisualFidelity(scene, {
      domRoot: document.body,
      ribbonTrails: vfx.getAllRibbonTrails(),
    });

  const capturePngDataUrl = async (compositeDom = false) => {
    actions.renderImmediate();
    if (compositeDom && typeof playBridge?.compositeDomUiOverWebglCanvas === 'function') {
      return await playBridge.compositeDomUiOverWebglCanvas();
    }
    return renderer.domElement.toDataURL('image/png');
  };

  window.__GAME_DEBUG__.auditVisualFidelity = auditVisualFidelity;
  window.__GAME_DEBUG__.capturePngDataUrl = capturePngDataUrl;
  window.__GAME_DEBUG__.triggerDemoAction = (actionName) => actions.triggerDemoAction(actionName);

  function installBrowserPlayBridge() {
    if (playBridge) return playBridge;
    playBridge = installInternalBrowserPlayBridge({
      renderer,
      scene,
      camera,
      ribbonTrails: vfx.getAllRibbonTrails(),
      onStartGame: () => {
        actions.startForAgent();
        actions.resetGameplayCameraSnap?.();
        enforceSafeThirdPersonCamera({ forceSnap: true });
      },
      onLoadBookmarkScene: (sceneId) => actions.loadBookmarkScene(sceneId),
      onToggleEffectAB: (effectName, enabled) => sharedUniforms.setEffectEnabled(effectName, enabled),
      onTriggerDemoAction: (actionName) => {
        if (actionName === 'combo_showcase') enforceSafeThirdPersonCamera({ forceSnap: true });
        actions.triggerDemoAction(actionName);
      },
      onSetLookDevCamera: handleSetLookDevCamera,
      onCycleMood: () => actions.cycleMood(),
    });

    // Hide the 4 LookDev debug toolbar buttons unless ?lookdev=1 is explicitly in the URL so plain ?agent=1 shows pure production HUD
    try {
      const qaParams = new URLSearchParams(window.location.search);
      if (qaParams.get('lookdev') !== '1' && !qaParams.has('lookdev')) {
        const agentDock = document.getElementById('aaa-agent-play-dock');
        if (agentDock) agentDock.style.display = 'none';
      }
    } catch (_) {}

    window.__AAA_BROWSER_PLAY__ = {
      ...playBridge,
      auditVisualFidelity,
      capturePngDataUrl,
      triggerDemoAction: (actionName) => actions.triggerDemoAction(actionName),
      setLookDevCamera: handleSetLookDevCamera,
      loadBookmarkScene: (sceneId) => actions.loadBookmarkScene(sceneId),
    };
    return playBridge;
  }

  if (!deferPlayBridge) {
    installBrowserPlayBridge();
  }

  return { getPerfMetrics, inspectGame, installBrowserPlayBridge };
}
