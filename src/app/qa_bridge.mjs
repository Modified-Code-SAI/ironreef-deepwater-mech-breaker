// Ironreef: Automated QA, Deterministic 100-Bot / Masher-vs-Skilled / 100-Restart & Browser Play Bridge.

import { FIXED_DT } from '../sim/constants.mjs';
import { stepMatchSimulation } from '../sim/sim_step.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { auditSceneVisualFidelity, installInternalBrowserPlayBridge } from '../engine/aaa_render_kernel.mjs';
import { buildInspectGameSnapshot, computeQAPerfMetrics, runDeterministicBotEpisode } from './qa_bridge_telemetry.mjs';

export { runDeterministicBotEpisode };

export function installQABridge({
  pipeline, renderer, scene, camera, vfx, chunkManager, assetLoader = null,
  netcode, sharedUniforms, frameTimesMs, hitchTracker = null, deferPlayBridge = false,
  getContext, actions,
} = {}) {
  const getPerfMetrics = () => computeQAPerfMetrics({ pipeline, renderer, frameTimesMs, hitchTracker });
  const inspectGame = () => buildInspectGameSnapshot({ ctx: getContext(), perf: getPerfMetrics(), renderer, vfx, netcode });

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
    renderer,
    scene,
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
