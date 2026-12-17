// Ironreef: Deepwater Mech-Breaker — Main AAA Studio Integration Entrypoint
// Orchestrates deterministic src/sim/ -> Three.js Beer-Lambert ocean renderer, 21 neural 3D Draco .glb
// assets, 512m Floating Origin + Web Worker quadtree terrain, WebRTC/BroadcastChannel multiplayer,
// depth-LPF + 3D HRTF audio, full-campaign Tactical UI, and LookDev/QA verification bridges.

import * as THREE from 'three';

import { EXPEDITION_OPERATIONS, MECH_FRAMES } from './sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from './sim/sim_step.mjs';

import { createAAARenderPipeline } from './engine/aaa_render_kernel.mjs';
import { CameraTraumaRig, FixedTimestepEngine } from './engine/aaa_gameplay_physics_audio.mjs';

import {
  UNDERWATER_MOOD_PRESETS,
  createUnderwaterUniforms,
  updateUnderwaterAtmosphere,
} from './rendering/underwater_shader.mjs';
import { OceanVFXSystem } from './rendering/ocean_vfx.mjs';
import { FloatingOriginManager } from './world/floating_origin.mjs';
import { OceanChunkManager } from './world/ocean_chunk_manager.mjs';

import { RoomNetcodeManager } from './net/room_netcode.mjs';
import { IronreefAudioStudio } from './audio/underwater_audio.mjs';
import { createIronreefUI } from './ui/ironreef_ui.mjs';

import { createAssetLoader } from './app/asset_loader.mjs';
import { createInputController } from './app/input_controller.mjs';
import { createCameraController, createOceanDome } from './app/camera_controller.mjs';
import { createVisualSync } from './app/visual_sync.mjs';
import { createLookDevStage } from './app/lookdev_stage.mjs';
import { installQABridge } from './app/qa_bridge.mjs';

// ---------------------------------------------------------------------------
// 1. URL Parameters & Core Pipeline Initialization
// ---------------------------------------------------------------------------
const urlParams = new URLSearchParams(window.location.search);
const isAgentMode =
  urlParams.get('agent') === '1' ||
  urlParams.has('lookdev') ||
  urlParams.has('capture_all') ||
  urlParams.has('scene');

const pipeline = createAAARenderPipeline({
  container: document.body,
  mood: 'photoreal_daylight',
  shadowAreaRadius: 68,
  enableSAO: false,
});
const { renderer, scene, camera, sunLight, hemiLight, bounceLight, bloomPass } = pipeline;

const targetDpr = Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(targetDpr);
renderer.setSize(window.innerWidth, window.innerHeight);
pipeline.composer.setSize(window.innerWidth, window.innerHeight);

camera.fov = 62;
camera.near = 0.25;
camera.far = 1200;
camera.updateProjectionMatrix();
if (bloomPass) {
  bloomPass.threshold = 1.12;
  bloomPass.strength = 0.30;
  bloomPass.radius = 0.42;
}

// Strip generic daylight sky sphere so underwater water-column dome owns the full background
const genericSkies = [];
scene.traverse((obj) => {
  if (obj.isMesh && obj.geometry?.type === 'SphereGeometry' && (obj.geometry.parameters?.radius || 0) >= 250) {
    genericSkies.push(obj);
  }
});
for (const obj of genericSkies) scene.remove(obj);

const sharedUniforms = createUnderwaterUniforms({ searchStr: window.location.search });
const { oceanDomeUniforms, oceanDomeMesh, syncOceanDomeFromAtmosphere } = createOceanDome(scene, sharedUniforms);

const DEFAULT_ENV_INTENSITY = 2.15;
const DEFAULT_HEMI_INTENSITY = 1.95;
const DEFAULT_SUN_INTENSITY = sunLight ? sunLight.intensity : 2.5;
scene.environmentIntensity = DEFAULT_ENV_INTENSITY;
if (hemiLight) hemiLight.intensity = DEFAULT_HEMI_INTENSITY;
if (bounceLight) bounceLight.intensity = 1.15;

const heroFrontFill = new THREE.DirectionalLight('#ccefff', 2.4);
heroFrontFill.position.set(18, 22, 34);
scene.add(heroFrontFill);

const heroWarmRim = new THREE.DirectionalLight('#ffcb77', 1.65);
heroWarmRim.position.set(-28, 18, -24);
scene.add(heroWarmRim);

const floatingOrigin = new FloatingOriginManager({ threshold: 512 });
const vfx = new OceanVFXSystem(scene, sharedUniforms);
const chunkManager = new OceanChunkManager(scene, renderer, sharedUniforms, floatingOrigin, { seed: 1337 });
const audioStudio = new IronreefAudioStudio();
const fixedEngine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
const cameraRig = new CameraTraumaRig(camera, {
  baseFov: 62,
  distance: 9.0,
  shoulderOffset: 1.3,
  heightOffset: 3.0,
});

// ---------------------------------------------------------------------------
// 2. Scene Groups & Runtime State
// ---------------------------------------------------------------------------
const worldRoot = new THREE.Group();
worldRoot.name = 'IronreefWorldRoot';
scene.add(worldRoot);

const actorsGroup = new THREE.Group();
actorsGroup.name = 'IronreefActorsGroup';
worldRoot.add(actorsGroup);

const projectilesGroup = new THREE.Group();
projectilesGroup.name = 'IronreefProjectilesGroup';
worldRoot.add(projectilesGroup);

const vaultsGroup = new THREE.Group();
vaultsGroup.name = 'IronreefVaultsGroup';
worldRoot.add(vaultsGroup);

let matchState = null;
let localPlayerId = 'p1';
let currentMode = 'coop_pve';
let currentOperationId = 'op_1_sunlit_shelf';
let moodPresetIndex = 0;
let highVisibilityMode = false;
let userFov = 62;
let userScreenShake = 1.0;
let userPointerLock = false;
let userRadioComms = true;
let userMouseSensitivity = 1.0;
let userInvertPitch = false;
let userLiveryId = 'pelagic_standard';
let isPaused = false;
let inTitleMode = true;
let demoAction = { timer: 0, type: null };

const frameTimesMs = [];
let lastFrameStamp = performance.now();
let elapsedSec = 0;
let inputSeq = 0;

function getLocalPlayer() {
  if (!matchState) return null;
  return matchState.players.find((p) => p.id === localPlayerId) || matchState.players[0];
}

// ---------------------------------------------------------------------------
// 3. Modular Subsystems (Assets, Netcode, Input, Camera, Visuals, LookDev)
// ---------------------------------------------------------------------------
const assetLoader = createAssetLoader({
  renderer,
  sharedUniforms,
  onTacticalPropLoaded: (key, templateRoot) => {
    if (key === 'prop_lift_bag_rig') vfx.setTacticalPropTemplates?.({ liftBag: templateRoot });
    else if (key === 'prop_magnetic_sea_mine') vfx.setTacticalPropTemplates?.({ seaMine: templateRoot });
    else if (key === 'prop_salvage_canister') vfx.setTacticalPropTemplates?.({ salvageCanister: templateRoot });
    else if (key === 'prop_acoustic_decoy') vfx.setTacticalPropTemplates?.({ acousticDecoy: templateRoot });
  },
});

const netcode = new RoomNetcodeManager({
  interpolationDelayMs: 100,
  enablePeerJS: !isAgentMode || urlParams.has('room'),
  onRosterChange: (roster, status) => ui?.updateOnlineRoster(roster, status),
  onStatusChange: (status) => ui?.updateOnlineRoster(netcode.getRoster(), status),
  onHostMigrated: ({ newHostId }) => {
    if (newHostId) localPlayerId = newHostId;
    audioStudio.playRadioDispatch('warn');
    ui?.flashRadioCallout('VANE: HOST LINK TRANSFERRED', 2600);
  },
  onReliableEvent: (evtType, payload) => {
    if (evtType === 'sonar_ping' && payload?.origin) {
      sharedUniforms.triggerSonarPulse(payload.origin, payload.radiusM || 420, 3.6);
      audioStudio.playSonarPing(payload.origin, payload.echoes || []);
    } else if (evtType === 'room_config' && payload?.seed && matchState) {
      if (matchState.seed !== payload.seed || matchState.mode !== payload.mode || matchState.operationId !== payload.operationId) {
        startNewMatch({
          mode: payload.mode || matchState.mode,
          operationId: payload.operationId || matchState.operationId,
          seed: payload.seed,
          roomCode: netcode.roomCode || 'ROOM',
          frameId: ui.getProfile().selectedFrameId,
        });
      }
    }
  },
});

const inputCtrl = createInputController({
  renderer,
  audioStudio,
  isAgentMode,
  getFlags: () => ({
    inTitleMode,
    isPaused,
    userPointerLock,
    userScreenShake,
    userMouseSensitivity,
    userInvertPitch,
  }),
  onCycleMood: () => {
    moodPresetIndex = (moodPresetIndex + 1) % UNDERWATER_MOOD_PRESETS.length;
    const moodLabel = UNDERWATER_MOOD_PRESETS[moodPresetIndex]?.label || 'OCEAN MOOD';
    ui?.flashContextualPrompt(moodLabel.toUpperCase(), 1800);
  },
});

const cameraCtrl = createCameraController({ camera, cameraRig, floatingOrigin });

const getRuntimeContext = () => ({
  matchState,
  localPlayerId,
  lp: getLocalPlayer(),
  currentMode,
  currentOperationId,
  inTitleMode,
  isPaused,
  activeLookDevPreset: lookdevStage.getActivePreset(),
  elapsedSec,
  ui,
  userScreenShake,
  userRadioComms,
  userLiveryId,
  sessionClipsPlayed: visualSync.sessionClipsPlayed,
});

const visualSync = createVisualSync({
  camera,
  actorsGroup,
  projectilesGroup,
  vaultsGroup,
  floatingOrigin,
  sharedUniforms,
  vfx,
  audioStudio,
  netcode,
  assetLoader,
  cameraRig,
  fixedEngine,
  inputCtrl,
  getContext: getRuntimeContext,
});

function startNewMatch({
  mode = currentMode,
  operationId = currentOperationId,
  seed = 1337,
  roomCode = 'SOLO',
  frameId = null,
  liveryId = null,
  contractId = null,
  equippedMods = null,
} = {}) {
  const profile = ui?.getProfile() || {
    selectedFrameId: 'breaker',
    selectedOperationId: 'op_1_sunlit_shelf',
    selectedLiveryId: 'pelagic_standard',
    selectedContractId: 'black_box_sweep',
    upgrades: null,
  };
  const chosenOp = EXPEDITION_OPERATIONS[operationId]
    ? operationId
    : mode === 'pvpve_2v2'
      ? 'pvpve_2v2'
      : profile.selectedOperationId || 'op_1_sunlit_shelf';
  const resolvedMode = EXPEDITION_OPERATIONS[chosenOp]?.mode || mode || 'coop_pve';
  const chosenFrame = frameId || profile.selectedFrameId || 'breaker';
  userLiveryId = liveryId || profile.selectedLiveryId || userLiveryId;
  currentOperationId = chosenOp;
  currentMode = resolvedMode;

  visualSync.resetMatchTracking();
  visualSync.clearVisualRegistries();
  floatingOrigin.reset();
  sharedUniforms.setOriginOffset(0, 0, 0);

  matchState = createMatchState({
    mode: currentMode,
    operationId: currentOperationId,
    seed,
    roomCode,
    localPlayerId,
    localFrameId: chosenFrame,
    upgrades: profile.upgrades,
    contractId: contractId || profile.selectedContractId || 'black_box_sweep',
    equippedMods: equippedMods || ui?.getEquippedModsForFrame?.(chosenFrame) || [],
    playerCount: 4,
  });

  if (chunkManager.seed !== matchState.seed) {
    chunkManager.seed = matchState.seed;
  }
  netcode.attachMatchState(matchState);

  for (const p of matchState.players) visualSync.ensurePlayerVisual(p);
  for (const e of matchState.enemies) visualSync.ensureEnemyVisual(e);
  for (const v of matchState.salvageVaults) visualSync.ensureVaultVisual(v);

  const lp = getLocalPlayer();
  if (lp) {
    chunkManager.ensureImmediateChunks(lp.pos);
    chunkManager.update(lp.pos, 0);
  }
}

const lookdevStage = createLookDevStage({
  pipeline,
  renderer,
  scene,
  camera,
  sunLight,
  hemiLight,
  bounceLight,
  heroFrontFill,
  heroWarmRim,
  worldRoot,
  oceanDomeMesh,
  syncOceanDomeFromAtmosphere,
  floatingOrigin,
  sharedUniforms,
  vfx,
  chunkManager,
  assetLoader,
  targetDpr,
  defaults: {
    envIntensity: DEFAULT_ENV_INTENSITY,
    hemiIntensity: DEFAULT_HEMI_INTENSITY,
    sunIntensity: DEFAULT_SUN_INTENSITY,
  },
  getContext: getRuntimeContext,
  actions: {
    ensureMatch: () => {
      if (!matchState) startNewMatch({ mode: currentMode, operationId: currentOperationId, seed: 1337 });
    },
    restartMatch: (opts) => startNewMatch(opts),
    setModes: ({ inTitleMode: titleFlag, isPaused: pauseFlag } = {}) => {
      if (typeof titleFlag === 'boolean') inTitleMode = titleFlag;
      if (typeof pauseFlag === 'boolean') isPaused = pauseFlag;
    },
    setMood: (idx) => {
      moodPresetIndex = idx % UNDERWATER_MOOD_PRESETS.length;
    },
  },
});

// ---------------------------------------------------------------------------
// 4. Tactical UI & Online Room-Code Callbacks
// ---------------------------------------------------------------------------
const ui = createIronreefUI({
  onStartDive: ({ mode, operationId, frameId, liveryId, contractId, equippedMods }) => {
    audioStudio.unlock();
    inTitleMode = false;
    isPaused = false;
    lookdevStage.clearActivePreset();
    startNewMatch({
      mode: mode || currentMode,
      operationId: operationId || currentOperationId,
      seed: netcode.seed || 1337,
      roomCode: netcode.roomCode || 'SOLO',
      frameId,
      liveryId,
      contractId,
      equippedMods,
    });
    ui.setScreen('PLAYING');
    const opMeta = EXPEDITION_OPERATIONS[currentOperationId];
    ui.flashContextualPrompt(opMeta ? `${opMeta.code}: ${opMeta.label}` : '[Q] SONAR SCAN', 2400);
  },
  onSelectMech: (frameId) => {
    const lp = getLocalPlayer();
    if (lp && MECH_FRAMES[frameId]) {
      lp.frameId = frameId;
      lp.name = `YOU · ${MECH_FRAMES[frameId].codeName}`;
      lp.equippedMods = ui?.getEquippedModsForFrame?.(frameId) || [];
      visualSync.ensurePlayerVisual(lp);
      visualSync.applyLocalLivery(userLiveryId);
      ui?.updateOnlineRoster?.(netcode.getRoster(), netcode.getStatus());
    }
  },
  onSelectLivery: (liveryId) => {
    userLiveryId = liveryId || 'pelagic_standard';
    visualSync.applyLocalLivery(userLiveryId);
  },
  onSelectOperation: (opId) => {
    if (EXPEDITION_OPERATIONS[opId]) {
      currentOperationId = opId;
      currentMode = EXPEDITION_OPERATIONS[opId].mode || 'coop_pve';
      if (netcode.isHost && netcode.roomCode) {
        netcode.syncRoomConfig({ mode: currentMode, operationId: currentOperationId, seed: matchState?.seed || 1337 });
      }
    }
  },
  onUpgradesChanged: (upgrades) => {
    const lp = getLocalPlayer();
    if (lp) {
      lp.upgrades = { ...upgrades };
      lp.equippedMods = ui?.getEquippedModsForFrame?.(lp.frameId) || [];
    }
  },
  onHostRoom: async ({ mode, operationId, contractId, frameId }) => {
    audioStudio.unlock();
    const seed = Math.floor(10000 + Math.random() * 89999);
    const useMode = mode || 'coop_pve';
    const useOp = operationId || (useMode === 'pvpve_2v2' ? 'pvpve_2v2' : currentOperationId);
    const res = await netcode.hostRoom({
      mode: useMode,
      seed,
      frameId,
      playerName: `YOU · ${(MECH_FRAMES[frameId] || MECH_FRAMES.breaker).codeName}`,
    });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({
      mode: useMode,
      operationId: useOp,
      contractId,
      seed,
      roomCode: res.roomCode,
      frameId,
    });
    // Sync initial 4-slot roster & config after matchState is attached cleanly
    netcode.syncRoomConfig({ mode: useMode, operationId: useOp, contractId, seed });
    return res;
  },
  onJoinRoom: async (codeOrObj, opts = {}) => {
    audioStudio.unlock();
    const roomCode = typeof codeOrObj === 'string' ? codeOrObj : codeOrObj?.roomCode || '';
    const frameId = opts?.frameId || codeOrObj?.frameId || ui?.getProfile()?.selectedFrameId || 'breaker';
    const res = await netcode.joinRoom(roomCode, {
      frameId,
      playerName: `YOU · ${(MECH_FRAMES[frameId] || MECH_FRAMES.breaker).codeName}`,
    });
    if (res?.ok) {
      localPlayerId = res.assignedPlayerId || res.playerId || netcode.localPlayerId || 'slot_2';
      startNewMatch({
        mode: res.mode || currentMode,
        operationId: netcode.operationId || currentOperationId,
        seed: res.seed || 1337,
        roomCode: res.roomCode,
        frameId,
      });
    }
    return res;
  },
  onLeaveRoom: () => {
    netcode.leaveRoom();
    localPlayerId = 'p1';
  },
  onModeChange: (mode) => {
    currentMode = mode;
    if (mode === 'pvpve_2v2') currentOperationId = 'pvpve_2v2';
    else if (currentOperationId === 'pvpve_2v2') currentOperationId = 'op_1_sunlit_shelf';
    if (netcode.isHost && netcode.roomCode) {
      netcode.syncRoomConfig({ mode: currentMode, operationId: currentOperationId, seed: matchState?.seed || 1337 });
    }
  },
  onQualityChange: (q) => {
    pipeline.setQualityTier(q);
    chunkManager.setQualityTier(q);
    vfx.setQualityTier(q);
  },
  onVolumeChange: (v) => audioStudio.setMasterVolume(v),
  onMusicVolumeChange: (v) => audioStudio.setMusicVolume?.(v),
  onSfxVolumeChange: (v) => audioStudio.setSfxVolume?.(v),
  onHighVisibilityChange: (on) => {
    highVisibilityMode = !!on;
  },
  onSettingsChange: (prof) => {
    if (!prof) return;
    userFov = Number(prof.fov) || 62;
    userScreenShake = Number.isFinite(prof.screenShake) ? prof.screenShake : 1.0;
    userPointerLock = !!prof.pointerLock;
    userRadioComms = prof.radioComms !== false;
    userMouseSensitivity = Number(prof.mouseSensitivity) || 1.0;
    userInvertPitch = !!prof.invertPitch;
    userLiveryId = prof.selectedLiveryId || userLiveryId;
    highVisibilityMode = !!prof.highVisibility;
    if (!userPointerLock && document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
  },
  onProfileReset: (freshProf) => {
    userLiveryId = freshProf.selectedLiveryId || 'pelagic_standard';
    currentOperationId = freshProf.selectedOperationId || 'op_1_sunlit_shelf';
    currentMode = 'coop_pve';
    startNewMatch({ mode: 'coop_pve', operationId: currentOperationId, seed: 1337, frameId: freshProf.selectedFrameId });
  },
  onPauseChange: (paused) => {
    isPaused = !!paused;
    if (isPaused && document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
  },
  onReturnToTitle: () => {
    inTitleMode = true;
    cameraCtrl.resetTitleSnap();
    isPaused = false;
    lookdevStage.clearActivePreset();
    ui.setScreen('TITLE');
  },
  onUiSound: (kind) => {
    if (kind === 'hover') audioStudio.playUiHover();
    else if (kind === 'back') audioStudio.playUiBack();
    else audioStudio.playUiConfirm();
  },
});

{
  const initProf = ui.getProfile();
  highVisibilityMode = !!initProf.highVisibility;
  userFov = Number(initProf.fov) || 62;
  userScreenShake = Number.isFinite(initProf.screenShake) ? initProf.screenShake : 1.0;
  userPointerLock = !!initProf.pointerLock;
  userRadioComms = initProf.radioComms !== false;
  userMouseSensitivity = Number(initProf.mouseSensitivity) || 1.0;
  userInvertPitch = !!initProf.invertPitch;
  userLiveryId = initProf.selectedLiveryId || 'pelagic_standard';
  currentOperationId = initProf.selectedOperationId || 'op_1_sunlit_shelf';
  currentMode = EXPEDITION_OPERATIONS[currentOperationId]?.mode || 'coop_pve';
  audioStudio.setMasterVolume(initProf.volume ?? 0.85);
  audioStudio.setMusicVolume?.(initProf.musicVolume ?? 0.72);
  audioStudio.setSfxVolume?.(initProf.sfxVolume ?? 0.90);
  const initialQ = initProf.quality || 'auto';
  pipeline.setQualityTier(initialQ);
  chunkManager.setQualityTier(initialQ);
  vfx.setQualityTier(initialQ);
}

// ---------------------------------------------------------------------------
// 5. Window QA & Browser Play Bridge
// ---------------------------------------------------------------------------
const qaBridge = installQABridge({
  pipeline,
  renderer,
  scene,
  camera,
  vfx,
  chunkManager,
  netcode,
  sharedUniforms,
  frameTimesMs,
  getContext: getRuntimeContext,
  actions: {
    renderImmediate: () => {
      const p = lookdevStage.getActivePreset();
      if (p && p !== 'ui_hud_and_menu') lookdevStage.applyLookDevBufferSize(true);
      pipeline.renderFrame(elapsedSec, 0.016);
    },
    restartMatch: (opts = {}) => startNewMatch(opts),
    setLookDevCamera: (presetId) => lookdevStage.setupLookDevPreset(presetId),
    loadBookmarkScene: (sceneId) => lookdevStage.loadBookmarkScene(sceneId),
    startForAgent: () => {
      if (inTitleMode) {
        inTitleMode = false;
        isPaused = false;
        ui.startImmediateForAgent(currentMode);
        if (!matchState) startNewMatch({ mode: currentMode, operationId: currentOperationId, seed: 1337 });
      }
    },
    triggerDemoAction: (actionName) => {
      demoAction.type = actionName;
      demoAction.timer = 1.45;
    },
    cycleMood: () => {
      moodPresetIndex = (moodPresetIndex + 1) % UNDERWATER_MOOD_PRESETS.length;
    },
  },
});

// ---------------------------------------------------------------------------
// 6. Main 60 Hz Fixed-Timestep & Render Loop
// ---------------------------------------------------------------------------
function animate(nowMs) {
  requestAnimationFrame(animate);

  const workStartMs = performance.now();
  const rawDtMs = Math.max(0.5, nowMs - lastFrameStamp);
  lastFrameStamp = nowMs;
  const rawDt = Math.min(rawDtMs / 1000, 0.05);
  elapsedSec += rawDt;

  oceanDomeUniforms.uTime.value = elapsedSec;
  oceanDomeMesh.position.copy(camera.position);

  if (demoAction.timer > 0) demoAction.timer = Math.max(0, demoAction.timer - rawDt);

  const activePreset = lookdevStage.getActivePreset();

  if (matchState && !isPaused && !activePreset) {
    const lp = getLocalPlayer();

    if (!inTitleMode) {
      const localCtrl = inputCtrl.readLocalControlInput(ui, elapsedSec, demoAction);
      if (netcode.roomCode && !netcode.isHost) {
        netcode.sendClientInput(localCtrl, ++inputSeq, nowMs);
      }
      const remoteInputs = netcode.isHost ? netcode.getRemoteInputs() : {};
      const allInputs = { ...remoteInputs, [localPlayerId]: localCtrl };

      fixedEngine.step(rawDt, (stepDt) => {
        stepMatchSimulation(matchState, allInputs, stepDt);
        visualSync.processSimFeedbackEvents(matchState.recentEvents);
      });

      if (netcode.isHost && netcode.roomCode) {
        netcode.broadcastWorldSnapshot(matchState, nowMs);
      }
      netcode.tick(nowMs);
    } else if (lp) {
      lp.animPhase += rawDt * 1.4;
      lp.animState = 'idle';
    }

    if (lp) {
      const shifted = floatingOrigin.update(lp.pos);
      if (shifted?.shifted) {
        sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
        vfx.onOriginShift(shifted.dx, shifted.dy, shifted.dz);
      }
      sharedUniforms.setFocusMechState(lp.pos, lp.vel);
      sharedUniforms.uEnableSightlineFade.value = 1.0;
      chunkManager.update(lp.pos, elapsedSec);
    }

    visualSync.syncAllVisuals(rawDt);
    cameraCtrl.updateGameplayCamera(rawDt, {
      matchState,
      lp,
      elapsedSec,
      inTitleMode,
      uiScreen: ui.getScreen(),
      userFov,
      userScreenShake,
    });

    // Keep Title / Mech Bay hero key-fill illuminating the camera-facing armor & visor crisply
    if (inTitleMode) {
      heroFrontFill.position.set(camera.position.x + 8, camera.position.y + 12, camera.position.z - 6);
      heroFrontFill.intensity = 3.1;
      heroWarmRim.position.set(camera.position.x - 16, camera.position.y + 8, camera.position.z + 18);
      heroWarmRim.intensity = 1.95;
    } else {
      heroFrontFill.position.set(18, 22, 34);
      heroFrontFill.intensity = 2.4;
      heroWarmRim.position.set(-28, 18, -24);
      heroWarmRim.intensity = 1.65;
    }

    const camWorld = floatingOrigin.sceneToWorldVec(camera.position, [0, -18, 0]);
    sharedUniforms.stepSonarPulse(rawDt);
    updateUnderwaterAtmosphere(
      scene,
      renderer,
      sharedUniforms,
      camWorld,
      elapsedSec,
      moodPresetIndex,
      highVisibilityMode,
      { sunLight, hemiLight, bounceLight }
    );
    syncOceanDomeFromAtmosphere({
      fogColor: scene.fog ? scene.fog.color : sharedUniforms.uFogColor.value,
      waterColor: sharedUniforms.uWaterColor.value,
      causticStrength: sharedUniforms.uCausticStrength.value,
      depthM: Math.max(0, -camWorld[1]),
    });

    vfx.syncHydrothermalVentPlumes(chunkManager.getActiveHydrothermalVents(), floatingOrigin, rawDt);
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    visualSync.updateHudAndAudio(rawDt, qaBridge.getPerfMetrics());
  } else if (
    activePreset === 'overall_gameplay' ||
    activePreset === 'environment_vista' ||
    activePreset === 'environment_detail' ||
    activePreset === 'ui_hud_and_menu'
  ) {
    sharedUniforms.uTime.value = elapsedSec;
    const vents = lookdevStage.getActiveVents();
    if (vents.length > 0) vfx.syncHydrothermalVentPlumes(vents, null, rawDt);
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    if (activePreset === 'ui_hud_and_menu') visualSync.updateHudAndAudio(rawDt, qaBridge.getPerfMetrics());
  }

  pipeline.renderFrame(elapsedSec, rawDt);

  const frameWorkMs = performance.now() - workStartMs;
  if (!activePreset && rawDtMs < 35 && frameWorkMs < 35) {
    frameTimesMs.push(Math.max(0.5, frameWorkMs));
    if (frameTimesMs.length > 90) frameTimesMs.shift();
  }
}

// ---------------------------------------------------------------------------
// 7. Bootstrap Sequence (Critical Boot, URL Invite Link & Agent Hooks)
// ---------------------------------------------------------------------------
async function boot() {
  const urlMode = urlParams.get('mode') === 'pvpve_2v2' ? 'pvpve_2v2' : currentMode;
  const urlOp = urlParams.get('op');
  const urlRoom = urlParams.get('room');
  const urlRole = urlParams.get('role');
  const urlScene = urlParams.get('scene');

  if (urlOp && EXPEDITION_OPERATIONS[urlOp]) {
    currentOperationId = urlOp;
    currentMode = EXPEDITION_OPERATIONS[urlOp].mode || urlMode;
  }

  if (isAgentMode || urlScene) {
    await assetLoader.preloadAllModels();
  } else {
    await assetLoader.preloadCriticalBootAssets(ui.getProfile().selectedFrameId || 'breaker');
    assetLoader.streamRemainingAssetsInBackground();
  }

  startNewMatch({
    mode: urlMode,
    operationId: currentOperationId,
    seed: 1337,
    roomCode: urlRoom || 'SOLO',
  });

  if (urlRoom && urlRole === 'host') {
    const res = await netcode.hostRoom({
      roomCode: urlRoom,
      mode: urlMode,
      seed: 1337,
      frameId: 'breaker',
      playerName: 'YOU · PELAGIC-01',
    });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({ mode: urlMode, operationId: currentOperationId, seed: 1337, roomCode: res.roomCode });
    netcode.syncRoomConfig({ mode: urlMode, operationId: currentOperationId, seed: 1337 });
    inTitleMode = false;
    ui.setScreen('PLAYING');
    ui.flashContextualPrompt(`ROOM ${res.roomCode} HOST`, 3000);
  } else if (urlRoom && (urlRole === 'join' || !urlRole)) {
    // Support 1-click shared Invite Links (?room=XXXX&mode=...&op=...)
    ui.setInviteRoomParams?.({ roomCode: urlRoom, mode: urlMode, operationId: currentOperationId });
    const res = await netcode.joinRoom(urlRoom, {
      frameId: ui.getProfile().selectedFrameId || 'specter',
      playerName: 'YOU · DIVER',
    });
    if (res?.ok) {
      localPlayerId = res.assignedPlayerId || res.playerId || netcode.localPlayerId || 'slot_2';
      startNewMatch({
        mode: res.mode || urlMode,
        operationId: netcode.operationId || currentOperationId,
        seed: res.seed || 1337,
        roomCode: res.roomCode,
      });
      inTitleMode = false;
      ui.setScreen('PLAYING');
      ui.flashContextualPrompt(`ROOM ${res.roomCode} SYNC`, 3000);
    } else {
      inTitleMode = true;
      ui.setScreen('ONLINE');
      ui.flashContextualPrompt(`ROOM ${urlRoom} READY`, 2400);
    }
  } else if (urlScene) {
    lookdevStage.loadBookmarkScene(urlScene);
  } else if (isAgentMode && !urlParams.has('title')) {
    inTitleMode = false;
    ui.startImmediateForAgent(urlMode);
  } else {
    inTitleMode = true;
    ui.setScreen('TITLE');
  }

  // Pre-warm all pooled VFX, projectile, tactical, skinned actor & shadow-map GLSL shaders once at boot
  // to eliminate mid-combat ANGLE/WebGL2 shader compilation stalls permanently.
  visualSync.syncAllVisuals(0.016);
  const cleanupWarmProj = visualSync.prewarmProjectiles?.() || (() => {});
  const savedFrustum = [];
  const savedPos = [];
  const lpWarm = getLocalPlayer();
  const warmAnchor = lpWarm ? floatingOrigin.worldToSceneVec(lpWarm.pos, new THREE.Vector3(0, -18, 0)) : new THREE.Vector3(0, -18, 0);
  for (const grp of [actorsGroup, projectilesGroup, vaultsGroup]) {
    for (const child of grp.children) {
      savedPos.push([child, child.position.x, child.position.y, child.position.z, child.visible]);
      child.position.set(warmAnchor.x, warmAnchor.y, warmAnchor.z - 12);
      child.visible = true;
      child.traverse((o) => {
        if (o.isMesh || o.isSkinnedMesh) {
          savedFrustum.push([o, o.frustumCulled]);
          o.frustumCulled = false;
        }
      });
    }
  }
  vfx.prewarmShaders(renderer, camera);
  // Run 1 shadow-map + main camera + post-process pre-warm pass so all USE_SKINNING depth & fog shaders compile now
  try {
    pipeline.renderFrame(0.0, 0.016);
  } catch (_) {}
  for (let i = savedFrustum.length - 1; i >= 0; i--) {
    savedFrustum[i][0].frustumCulled = savedFrustum[i][1];
  }
  for (let i = savedPos.length - 1; i >= 0; i--) {
    const [obj, px, py, pz, vis] = savedPos[i];
    obj.position.set(px, py, pz);
    obj.visible = vis;
  }
  cleanupWarmProj();
  visualSync.syncAllVisuals(0.016);

  requestAnimationFrame(animate);
}

boot();
