// Ironreef: Deepwater Mech-Breaker — Main AAA Studio Integration Entrypoint
// Orchestrates deterministic src/sim/ -> Three.js Beer-Lambert ocean renderer, 21 neural 3D Draco .glb
// assets, 512m Floating Origin + Web Worker quadtree terrain, WebRTC/BroadcastChannel multiplayer,
// depth-LPF + 3D HRTF audio, full-campaign Tactical UI, and LookDev/QA verification bridges.

import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/800.css';
import '@fontsource/orbitron/900.css';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import * as THREE from 'three';

import { EXPEDITION_OPERATIONS, MECH_FRAMES } from './sim/constants.mjs';
import { createMatchState, stepMatchSimulation } from './sim/sim_step.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from './sim/world_gen.mjs';
import { getActiveGuidanceTarget } from './sim/v4_expedition_campaign.mjs';
import { MINING_RANGE_M, sampleCaveDarkness01 } from './sim/v16_caves_and_mining.mjs';

import { createAAARenderPipeline } from './engine/aaa_render_kernel.mjs';
import { CameraTraumaRig, FixedTimestepEngine } from './engine/aaa_gameplay_physics_audio.mjs';

import {
  UNDERWATER_MOOD_PRESETS,
  createUnderwaterUniforms,
  updateUnderwaterAtmosphere,
} from './rendering/underwater_shader.mjs';
import { OceanVFXSystem } from './rendering/ocean_vfx.mjs';
import { createUnfilteredHitchTracker, prewarmShaderPermutations } from './rendering/v4_shader_freeze_guard.mjs';
import { FloatingOriginManager } from './world/floating_origin.mjs';
import { OceanChunkManager } from './world/ocean_chunk_manager.mjs';

import { RoomNetcodeManager } from './net/room_netcode.mjs';
import { IronreefAudioStudio } from './audio/underwater_audio.mjs';
import { V5_AUDIO_MANIFEST } from './audio/v5_audio_manifest.mjs';
import { createIronreefUI } from './ui/ironreef_ui.mjs';
import { createV2TacticalOverlays } from './ui/v2_tactical_overlays.mjs';
import { createV2OnboardingTour } from './ui/v2_onboarding_tour.mjs';
import { createV4BootOverlay, createV4MissionGuidanceHud } from './ui/v4_boot_and_guidance.mjs';
import { createV5PointerLockShield, deriveLockShieldState } from './ui/v5_pointer_lock_shield.mjs';

import { createAssetLoader } from './app/asset_loader.mjs';
import { clampMouseSensitivity, createInputController } from './app/input_controller.mjs';
import { createCameraController, createOceanDome } from './app/camera_controller.mjs';
import { createVisualSync } from './app/visual_sync.mjs';
import { createLookDevStage } from './app/lookdev_stage.mjs';
import { installQABridge } from './app/qa_bridge.mjs';
import { createV2RadioDirector } from './app/v2_radio_director.mjs';
import { createV3Integration } from './app/v3_integration.mjs';
import { applyV3DesktopOpticsTier } from './rendering/v3_desktop_optics.mjs';
import { applyV5AgXOptics, probeWebGPUCapability } from './rendering/v5_agx_optics.mjs';
import { installV12FilmicHdriGtaoOptics } from './rendering/v12_hdri_gtao_optics.mjs';
import { createV8RuntimeBridge } from './app/v8_runtime_bridge.mjs';
import { computePrecisionAimSolution } from './app/v11_aiming_and_reticle.mjs';

// ---------------------------------------------------------------------------
// 1. URL Parameters, Instant Boot Overlay & Core Pipeline Initialization
// ---------------------------------------------------------------------------
const bootStartMs = performance.now();
if (typeof window !== 'undefined') {
  window.__ironreefRuntimeErrors = Array.isArray(window.__ironreefRuntimeErrors) ? window.__ironreefRuntimeErrors : [];
  window.addEventListener('error', (ev) => {
    window.__ironreefRuntimeErrors.push({ type: 'error', message: String(ev?.message || ev), file: ev?.filename || '', line: ev?.lineno || 0, t: Math.round(performance.now()) });
    if (window.__ironreefRuntimeErrors.length > 50) window.__ironreefRuntimeErrors.shift();
  });
  window.addEventListener('unhandledrejection', (ev) => {
    window.__ironreefRuntimeErrors.push({ type: 'unhandledrejection', message: String(ev?.reason?.message || ev?.reason || 'rejection'), t: Math.round(performance.now()) });
    if (window.__ironreefRuntimeErrors.length > 50) window.__ironreefRuntimeErrors.shift();
  });
  if (typeof console !== 'undefined' && typeof console.error === 'function' && !console.error.__ironreefWrapped) {
    const _origErr = console.error.bind(console);
    const _wrappedErr = (...args) => {
      try {
        window.__ironreefRuntimeErrors.push({ type: 'console.error', message: args.map((a) => String(a?.message || a)).join(' ').slice(0, 240), t: Math.round(performance.now()) });
        if (window.__ironreefRuntimeErrors.length > 50) window.__ironreefRuntimeErrors.shift();
      } catch (_) {}
      return _origErr(...args);
    };
    _wrappedErr.__ironreefWrapped = true;
    console.error = _wrappedErr;
  }
}
const urlParams = new URLSearchParams(window.location.search);
const isAgentMode =
  urlParams.get('agent') === '1' ||
  urlParams.has('lookdev') ||
  urlParams.has('capture_all') ||
  urlParams.has('scene');
const needsFullLookDevPreload = Boolean(
  urlParams.get('scene') || urlParams.has('lookdev') || urlParams.has('capture_all')
);

const bootOverlay = !needsFullLookDevPreload ? createV4BootOverlay() : null;
document.getElementById('ir-initial-splash')?.remove();
bootOverlay?.setProgress(0.06, 'CALIBRATING HYDRO-OPTICS');
const hitchTracker = createUnfilteredHitchTracker({ windowSize: 180 });

const pipeline = createAAARenderPipeline({
  container: document.body,
  mood: 'photoreal_daylight',
  shadowAreaRadius: 68,
  enableSAO: false,
  autoResize: false,
});
const { renderer, scene, camera, sunLight, hemiLight, bounceLight, bloomPass } = pipeline;
if (renderer?.domElement?.parentNode === document.body) {
  document.body.insertBefore(renderer.domElement, document.body.firstChild);
}
scene.userData.activeCamera = camera;
const agxOpticsState = applyV5AgXOptics(pipeline, { exposure: 1.06 });
window.__ironreefOptics = { agx: agxOpticsState, webgpu: null, filmic: null };
probeWebGPUCapability().then((info) => {
  window.__ironreefOptics.webgpu = info;
}).catch(() => {});

let activeQualityTier = 'high';
const _drawBufSize = new THREE.Vector2();
const maxDprForViewport = () =>
  Math.min(window.devicePixelRatio || 1, activeQualityTier === 'ultra' ? 2.0 : activeQualityTier === 'balanced' ? 1.35 : 1.75);

let currentDpr = maxDprForViewport();
const targetDpr = currentDpr;
renderer.setPixelRatio(currentDpr);
renderer.setSize(window.innerWidth, window.innerHeight);
pipeline.composer.setSize(window.innerWidth, window.innerHeight);

function setAdaptiveDpr(nextDpr) {
  const clamped = Math.round(nextDpr * 100) / 100;
  if (Math.abs(clamped - currentDpr) < 0.02) return;
  currentDpr = clamped;
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  pipeline.composer.setSize(window.innerWidth, window.innerHeight);
  if (pipeline.finishPass?.uniforms?.uResolution?.value && typeof renderer.getDrawingBufferSize === 'function') {
    const sz = renderer.getDrawingBufferSize(_drawBufSize);
    pipeline.finishPass.uniforms.uResolution.value.set(sz.x, sz.y);
  }
}

camera.fov = 62;
camera.near = 0.25;
camera.far = 1200;
camera.updateProjectionMatrix();
if (bloomPass) {
  bloomPass.enabled = true;
  bloomPass.threshold = 1.04;
  bloomPass.strength = 0.30;
  bloomPass.radius = 0.45;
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
const v12HdriGtao = installV12FilmicHdriGtaoOptics({ pipeline, sharedUniforms, qualityTier: 'high' });
Object.defineProperty(window.__ironreefOptics, 'filmic', {
  configurable: true,
  enumerable: true,
  get: () => v12HdriGtao.getAudit(),
});
const { oceanDomeUniforms, oceanDomeMesh, syncOceanDomeFromAtmosphere } = createOceanDome(scene, sharedUniforms);

const DEFAULT_ENV_INTENSITY = 1.42;
const DEFAULT_HEMI_INTENSITY = 1.68;
const DEFAULT_SUN_INTENSITY = sunLight ? sunLight.intensity : 2.5;
scene.environmentIntensity = DEFAULT_ENV_INTENSITY;
if (hemiLight) hemiLight.intensity = DEFAULT_HEMI_INTENSITY;
if (bounceLight) bounceLight.intensity = 1.15;

const heroFrontFill = new THREE.DirectionalLight('#ffdfb0', 1.85);
heroFrontFill.position.set(18, 22, 34);
scene.add(heroFrontFill);

const heroWarmRim = new THREE.DirectionalLight('#8ce6ff', 1.75);
heroWarmRim.position.set(-28, 18, -24);
scene.add(heroWarmRim);

const floatingOrigin = new FloatingOriginManager({ threshold: 512 });
const vfx = new OceanVFXSystem(scene, sharedUniforms);
const chunkManager = new OceanChunkManager(scene, renderer, sharedUniforms, floatingOrigin, { seed: 1337 });
const audioStudio = new IronreefAudioStudio();
audioStudio.loadAudioManifest(V5_AUDIO_MANIFEST);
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
let userPointerLock = true;
let lockShieldBypassed = false;
let lockShieldMode = 'default';
let pointerLockShield = null;
let userMissionGuidance = true;
let userWingmanMode = 'solo';
let userRadioComms = true;
let userSubtitles = true;
let userColorblindMode = 'default';
let userMotionBlur = 0.5;
let userHudScale = 1.0;
let userMouseSensitivity = 1.0;
let userInvertPitch = false;
let userLiveryId = 'pelagic_standard';
let isPaused = false;
let inTitleMode = true;
let demoAction = { timer: 0, type: null };
let currentRadioCaption = null;
let biolumHazardsRig = null;
let v2Overlays = null;
let onboardingTour = null;
let missionGuidanceHud = null;
let lastGuidanceTarget = null;
let muzzleConvergenceActive = false;
let lastStreamedDepthBucket = -1;
let lastStreamedOpId = '';
let lastIcePollSec = 0;
let dprEmaMs = 14.0;
let dprLastChangeSec = -10.0;
let dprSamplesCount = 0;
let shadowFrameCounter = 0;
let opaqueDeckFrameCounter = 0;
let lastHudHiddenForCinema = false;
let lastCinematicFrozen = false;
let v8Bridge = null;
const _allInputsBuf = {};

// Zero-allocation scratch vectors for camera-crosshair aim-point convergence raycast & spotlight focus
const _aimCamWorld = [0, -18, 0];
const _aimRayDir = new THREE.Vector3();
const _aimWorldOut = [0, -18, -80];
let smoothedFps = 60;
const _hudPerfObj = { fps: 60 };
const _spotFocusScene = new THREE.Vector3();

let lastAimSolution = null;
function computeCrosshairAimWorldPoint() {
  if (!matchState || !camera) { lastAimSolution = null; return null; }
  const lp = getLocalPlayer();
  if (!lp) { lastAimSolution = null; return null; }
  const unshaken = cameraCtrl?.getUnshakenAimRay?.();
  let ox, oy, oz, dx, dy, dz;
  if (unshaken && Array.isArray(unshaken.origin) && Array.isArray(unshaken.dir)) {
    ox = unshaken.origin[0]; oy = unshaken.origin[1]; oz = unshaken.origin[2];
    dx = unshaken.dir[0]; dy = unshaken.dir[1]; dz = unshaken.dir[2];
  } else {
    floatingOrigin.sceneToWorldVec(camera.position, _aimCamWorld);
    camera.getWorldDirection(_aimRayDir);
    ox = _aimCamWorld[0]; oy = _aimCamWorld[1]; oz = _aimCamWorld[2];
    dx = _aimRayDir.x; dy = _aimRayDir.y; dz = _aimRayDir.z;
  }
  const muzzleHint = visualSync?.getLocalMuzzleWorldPositions?.();
  const muzzlePos = Array.isArray(muzzleHint?.primary) ? muzzleHint.primary : null;
  lastAimSolution = computePrecisionAimSolution({
    rayOrigin: [ox, oy, oz],
    rayDir: [dx, dy, dz],
    muzzleWorldPos: muzzlePos,
    matchState,
    localPlayer: lp,
    maxRange: 220,
    currentLockId: lp.lockTargetId || null,
    aimWorldOut: _aimWorldOut,
  });
  muzzleConvergenceActive = true;
  return _aimWorldOut;
}

const radioDirector = createV2RadioDirector({ audioStudio });

// Dynamically wire v2_biolum_hazards and await it during boot() so all 6 custom shader pools pre-warm before play!
const biolumHazardsReady = import('./rendering/v2_biolum_hazards.mjs')
  .then((mod) => {
    if (typeof mod?.createV2BiolumHazardsRig === 'function') {
      biolumHazardsRig = mod.createV2BiolumHazardsRig(scene, sharedUniforms);
      biolumHazardsRig?.setFogRelief?.(highVisibilityMode);
      biolumHazardsRig?.setMotionBlurAmount?.(userMotionBlur);
      applyV3Optics();
    }
    return biolumHazardsRig;
  })
  .catch(() => null);

const frameTimesMs = [];
let lastFrameStamp = performance.now();
let elapsedSec = 0;
let inputSeq = 0;

function getLocalPlayer() {
  if (!matchState) return null;
  return matchState.players.find((p) => p.id === localPlayerId) || matchState.players[0];
}

// v7 Desktop-Only optics (Balanced / High / Ultra)
function applyV3Optics() {
  const res = applyV3DesktopOpticsTier({ renderer, pipeline, chunkManager, vfx, biolumHazardsRig, sharedUniforms, qualityTier: activeQualityTier });
  currentDpr = renderer.getPixelRatio();
  return res;
}

// ---------------------------------------------------------------------------
// 3. Modular Subsystems (Assets, Netcode, Input, Camera, Visuals, LookDev)
// ---------------------------------------------------------------------------
const assetLoader = createAssetLoader({
  renderer,
  scene,
  camera,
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
  onReliableEvent: (evtType, payload, senderId) => {
    if (v3Integration.handleReliableEvent(evtType, payload, senderId)) return;
    if (evtType === 'sonar_ping' && payload?.origin) {
      sharedUniforms.triggerSonarPulse(payload.origin, payload.radiusM || 420, 3.6);
      audioStudio.playSonarPing(payload.origin, payload.echoes || []);
    } else if (evtType === 'quick_ping' && payload && matchState) {
      const pType = String(payload.pingType || payload.type || 'attack');
      const pPos = Array.isArray(payload.pos) && payload.pos.length === 3 ? [...payload.pos] : getLocalPlayer()?.pos ? [...getLocalPlayer().pos] : [0, -18, 0];
      matchState.activePings = matchState.activePings || [];
      matchState.activePings.push({
        id: `net_ping_${Date.now()}_${Math.floor(Math.random() * 999)}`,
        type: pType,
        team: payload.team || 'alpha',
        ownerId: payload.playerId || 'remote',
        pos: pPos,
        age: 0,
        maxAge: 14.0,
      });
      if (matchState.activePings.length > 8) matchState.activePings.shift();
      audioStudio.playQuickPing?.(pType, pPos);
      ui?.flashContextualPrompt?.(`PING: ${pType.toUpperCase()}`, 1400);
    } else if (evtType === 'parry_event' && payload) {
      audioStudio.playCounterParry?.(payload.pos || null, payload.success !== false);
      biolumHazardsRig?.triggerParryFlash?.(payload.pos || null, payload.success !== false);
    } else if (evtType === 'augment_pick') {
      audioStudio.playAugmentPick?.('common');
    } else if (evtType === 'room_config' && payload?.seed && matchState) {
      if (payload.wingmanMode) userWingmanMode = payload.wingmanMode;
      if (
        matchState.seed !== payload.seed ||
        matchState.mode !== payload.mode ||
        matchState.operationId !== payload.operationId ||
        (payload.wingmanMode && matchState.wingmanMode !== payload.wingmanMode)
      ) {
        startNewMatch({
          mode: payload.mode || matchState.mode,
          operationId: payload.operationId || matchState.operationId,
          wingmanMode: payload.wingmanMode || userWingmanMode,
          seed: payload.seed,
          roomCode: netcode.roomCode || 'ROOM',
          frameId: ui.getProfile().selectedFrameId,
        });
      }
    }
  },
});

const v3Integration = createV3Integration({
  audioStudio,
  netcode,
  getUi: () => ui,
  getMatchState: () => matchState,
  getLocalPlayerId: () => localPlayerId,
});

const inputCtrl = createInputController({
  renderer,
  audioStudio,
  isAgentMode,
  getPointerFlags: () => ({
    inTitleMode,
    isPaused,
    deckOpen: Boolean(v8Bridge?.isCommandDeckOpen?.()),
    cinematicFrozen: Boolean(v8Bridge?.isCinematicFreezeActive?.()),
    userPointerLock,
    lockShieldBypassed,
    userMouseSensitivity,
    userInvertPitch,
  }),
  getFlags: () => ({
    inTitleMode,
    isPaused,
    deckOpen: Boolean(v8Bridge?.isCommandDeckOpen?.()),
    cinematicFrozen: Boolean(v8Bridge?.isCinematicFreezeActive?.()),
    userFov,
    userPointerLock,
    lockShieldBypassed,
    userScreenShake,
    userMouseSensitivity,
    userInvertPitch,
    pingWheelOpen: !!v2Overlays?.isPingWheelOpen?.(),
    nearOreNode: (() => {
      const lpO = getLocalPlayer();
      const nodes = matchState?.v16Mining?.nodes;
      if (!lpO || !Array.isArray(nodes)) return false;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n?.alive) continue;
        if (Math.hypot(n.pos[0] - lpO.pos[0], n.pos[1] - lpO.pos[1], n.pos[2] - lpO.pos[2]) <= MINING_RANGE_M) return true;
      }
      return false;
    })(),
    nearDiveBell: getLocalPlayer()?.contextualPrompt === 'DIVE_BELL' || Boolean(
      getLocalPlayer()?.nearDiveBell &&
      getLocalPlayer()?.contextualPrompt !== 'ORE_NODE' &&
      getLocalPlayer()?.contextualPrompt !== 'BEACON' &&
      getLocalPlayer()?.contextualPrompt !== 'VAULT'
    ),
    canMagLock: !!getLocalPlayer()?.canMagLock,
    isGroundedNearSeabed: !!getLocalPlayer()?.isGroundedNearSeabed,
    seabedClearanceM: (() => {
      const lpF = getLocalPlayer();
      if (!lpF || !matchState) return 999;
      return lpF.pos[1] - sampleSeabedHeight(lpF.pos[0], lpF.pos[2], matchState.seed);
    })(),
  }),
  onCycleMood: () => {
    moodPresetIndex = (moodPresetIndex + 1) % UNDERWATER_MOOD_PRESETS.length;
    const moodLabel = UNDERWATER_MOOD_PRESETS[moodPresetIndex]?.label || 'OCEAN MOOD';
    ui?.flashContextualPrompt(moodLabel.toUpperCase(), 1800);
  },
  onQuickPingToggle: () => {
    if (!v2Overlays) return;
    if (v2Overlays.isPingWheelOpen()) v2Overlays.closePingWheel();
    else v2Overlays.openPingWheel();
  },
  onQuickPingSelect: (type) => {
    v2Overlays?.closePingWheel?.();
    const lpNow = getLocalPlayer();
    audioStudio.playQuickPing?.(type, lpNow?.pos || null);
    if (netcode.roomCode) netcode.sendQuickPing({ type, pos: lpNow?.pos || null });
  },
  onAugmentQuickPick: (idx) => {
    if (v2Overlays?.hasPendingDraft?.()) {
      return v2Overlays.pickDraftIndex(idx);
    }
    return false;
  },
  onToggleGuidance: () => {
    const nextOn = !userMissionGuidance;
    userMissionGuidance = nextOn;
    missionGuidanceHud?.setEnabled?.(Boolean(nextOn && !matchState?.v8Campaign?.active));
    ui?.setMissionGuidance?.(nextOn, { emit: false });
    audioStudio.playGuidanceToggle?.(nextOn);
    ui?.flashContextualPrompt?.(nextOn ? 'GUIDANCE ON' : 'GUIDANCE OFF', 1400);
  },
  onToggleShoulder: () => {
    const side = cameraCtrl?.toggleShoulderSide?.() || 'right';
    ui?.flashContextualPrompt?.(side === 'left' ? 'CAM LEFT' : 'CAM RIGHT', 900);
  },
  onToggleCommandDeck: (tab) => {
    if (!inTitleMode) v8Bridge?.toggleCommandDeck?.(tab || 'map');
  },
  onControllerDisconnected: () => {
    if (!inTitleMode && !isPaused) {
      ui?.setScreen?.('PAUSED');
      ui?.flashContextualPrompt?.('GAMEPAD LOST', 2400);
    }
  },
  onPointerLockReleased: ({ reason = 'escape' } = {}) => {
    if (inTitleMode || isPaused || isAgentMode) return;
    if (reason === 'escape') {
      ui?.setScreen?.('PAUSED');
    } else {
      lockShieldMode = 'blur';
      syncPointerLockShield();
    }
  },
  onPointerLockChange: (locked) => {
    if (locked) {
      lockShieldBypassed = false;
      lockShieldMode = 'default';
    }
    missionGuidanceHud?.showPointerStatus?.(locked, isPaused, isAgentMode);
    v2Overlays?.setPointerLocked?.(locked);
    syncPointerLockShield();
  },
  onPointerLockError: ({ isCooldown = false, isUnsupported = false } = {}) => {
    if (inTitleMode || isPaused || isAgentMode) return;
    lockShieldMode = isCooldown ? 'cooldown' : (isUnsupported ? 'unsupported' : 'default');
    syncPointerLockShield();
  },
  getAimWorldPoint: () => (!inTitleMode && !isPaused ? computeCrosshairAimWorldPoint() : null),
  getAimRay: () => (!inTitleMode && !isPaused ? cameraCtrl?.getUnshakenAimRay?.() || null : null),
  getMuzzleWorldHint: () => (!inTitleMode && !isPaused ? visualSync?.getLocalMuzzleWorldPositions?.() || null : null),
});

const cameraCtrl = createCameraController({
  camera,
  cameraRig,
  floatingOrigin,
  getOccluderMeshes: () => (!inTitleMode ? chunkManager.getOccluderMeshes?.() : null),
});

const getRuntimeContext = () => ({
  matchState,
  localPlayerId,
  lp: getLocalPlayer(),
  currentMode,
  currentOperationId,
  floatingOrigin,
  inTitleMode,
  isPaused,
  activeLookDevPreset: lookdevStage.getActivePreset(),
  elapsedSec,
  ui,
  userScreenShake,
  userRadioComms,
  userPointerLock,
  userMissionGuidance,
  userWingmanMode,
  userLiveryId,
  activeQualityTier,
  onboardingTour,
  missionGuidanceHud,
  bootOverlay,
  lastGuidanceTarget,
  muzzleConvergenceActive,
  getLastAimSolution: () => lastAimSolution,
  getAudioDiagnostics: () => audioStudio?.getAudioDiagnostics?.() || null,
  getCameraState: () => ({
    shoulderSide: cameraCtrl.getShoulderSide?.() ?? 'right',
    effectiveTrailDist: +(cameraCtrl.getEffectiveTrailDist?.() ?? 9.2).toFixed(2),
    aimRay: cameraCtrl.getUnshakenAimRay?.() || null,
  }),
  isPointerLocked: () => inputCtrl.isPointerLocked(),
  currentRadioCaption,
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
  cameraCtrl,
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
  wingmanMode = null,
  equippedMods = null,
  skipSyncChunks = false,
  openWorldCampaign = null,
  savedV8Campaign = null,
  restoreCheckpoint = false,
} = {}) {
  const profile = ui?.getProfile() || {
    selectedFrameId: 'breaker',
    selectedOperationId: 'op_1_sunlit_shelf',
    selectedLiveryId: 'pelagic_standard',
    selectedContractId: 'black_box_sweep',
    wingmanMode: 'solo',
    upgrades: null,
  };
  const chosenOp = EXPEDITION_OPERATIONS[operationId]
    ? operationId
    : mode === 'pvpve_2v2'
      ? 'pvpve_2v2'
      : profile.selectedOperationId || 'op_1_sunlit_shelf';
  const resolvedMode = EXPEDITION_OPERATIONS[chosenOp]?.mode || mode || 'coop_pve';
  const chosenFrame = frameId || profile.selectedFrameId || 'breaker';
  const chosenWingman = wingmanMode || userWingmanMode || profile.wingmanMode || 'solo';
  userLiveryId = liveryId || profile.selectedLiveryId || userLiveryId;
  userWingmanMode = chosenWingman;
  currentOperationId = chosenOp;
  currentMode = resolvedMode;

  visualSync.resetMatchTracking();
  visualSync.clearVisualRegistries();
  cameraCtrl.clearAllObstructionFades?.();
  floatingOrigin.reset();
  sharedUniforms.setOriginOffset(0, 0, 0);

  const isOnlineOr2v2 = roomCode !== 'SOLO' || currentMode === 'pvpve_2v2';
  const isOpenWorld = openWorldCampaign === null
    ? (currentMode !== 'pvpve_2v2' && currentOperationId === 'op_1_sunlit_shelf')
    : Boolean(openWorldCampaign);
  matchState = createMatchState({
    mode: currentMode,
    operationId: currentOperationId,
    seed,
    roomCode,
    localPlayerId: netcode.role === 'client' ? 'p1' : localPlayerId,
    localFrameId: chosenFrame,
    upgrades: profile.upgrades,
    frameMasteryXp: profile.frameMasteryXp,
    contractId: contractId || profile.selectedContractId || 'black_box_sweep',
    wingmanMode: chosenWingman,
    equippedMods: equippedMods || ui?.getEquippedModsForFrame?.(chosenFrame) || [],
    openWorldCampaign: isOpenWorld,
    savedV8Campaign: isOpenWorld ? savedV8Campaign : null,
    restoreCheckpoint: isOpenWorld && Boolean(restoreCheckpoint),
    sinkInventory: profile.sinkInventory || null,
    worldTier: v8Bridge?.saved?.worldTier || profile.worldTier || 1,
    ...(isOnlineOr2v2 ? { playerCount: 4 } : {}),
  });
  v8Bridge?.applySaveWeaponsToPlayer?.(getLocalPlayer());

  chunkManager.resetForMatch?.(matchState.seed);
  biolumHazardsRig?.reset?.();
  v8Bridge?.resetVisuals?.();
  radioDirector.reset();
  currentRadioCaption = null;
  lastGuidanceTarget = null;
  muzzleConvergenceActive = false;
  inputCtrl.resetToggles?.();
  lastStreamedDepthBucket = -1;
  lastStreamedOpId = '';
  v3Integration.reset();
  v8Bridge?.v12Ctrl?.resetForMatch?.();
  netcode.attachMatchState(matchState);

  for (const p of matchState.players) visualSync.ensurePlayerVisual(p);
  for (const e of matchState.enemies) visualSync.ensureEnemyVisual(e);
  for (const v of matchState.salvageVaults) visualSync.ensureVaultVisual(v);

  const lp = getLocalPlayer();
  if (lp && !skipSyncChunks) {
    const alreadyWarm = chunkManager.seed === (matchState.seed >>> 0) && (chunkManager._chunks?.size || 0) >= 9;
    if (needsFullLookDevPreload || lookdevStage?.getActivePreset?.()) {
      chunkManager.ensureImmediateChunks(lp.pos);
    } else if (!alreadyWarm) {
      chunkManager.ensureImmediateChunksAsync?.(lp.pos).catch(() => {});
    }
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
const isOnlineSession = () => Boolean(netcode.roomCode && netcode.roomCode !== 'SOLO');

const syncPointerLockShield = () => {
  const st = deriveLockShieldState({
    inTitleMode,
    isPaused,
    isLookDev: Boolean(lookdevStage.getActivePreset()),
    isAgentMode,
    userPointerLock,
    isPointerLocked: inputCtrl.isPointerLocked(),
    isOnlineSession: isOnlineSession(),
    bypassed: lockShieldBypassed,
  });
  pointerLockShield?.sync({ active: st.active, onlineLive: st.onlineLive, mode: lockShieldMode });
  return st;
};

const createNeutralControlInput = () => ({
  surge: 0,
  strafe: 0,
  heave: 0,
  yawDelta: 0,
  pitchDelta: 0,
  yawDirectDelta: 0,
  pitchDirectDelta: 0,
  aimWorldPoint: null,
  muzzleWorldHint: null,
  boost: false,
  firePrimary: false,
  fireHarpoon: false,
  reelIn: false,
  releaseTether: false,
  fireTorpedo: false,
  fireSonar: false,
  interactBeacon: false,
  toggleFloodlight: false,
  parry: false,
  magLock: false,
  contextualMagLock: false,
  overdrive: false,
  chooseAugment: null,
  ping: null,
  diveBellAction: null,
});

const ui = createIronreefUI({
  onBeforeEnterPlay: () => {
    lockShieldBypassed = false;
    lockShieldMode = 'default';
    inputCtrl.requestGameplayPointerLock();
  },
  onStartDive: ({ mode, operationId, frameId, liveryId, contractId, wingmanMode, missionGuidance, equippedMods }) => {
    audioStudio.unlock();
    inTitleMode = false;
    isPaused = false;
    lockShieldBypassed = false;
    lockShieldMode = 'default';
    if (wingmanMode) userWingmanMode = wingmanMode;
    if (typeof missionGuidance === 'boolean') {
      userMissionGuidance = missionGuidance;
      missionGuidanceHud?.setEnabled?.(missionGuidance);
    }
    lookdevStage.clearActivePreset();
    startNewMatch({
      mode: mode || currentMode,
      operationId: operationId || currentOperationId,
      seed: netcode.seed || 1337,
      roomCode: netcode.roomCode || 'SOLO',
      frameId,
      liveryId,
      contractId,
      wingmanMode: userWingmanMode,
      equippedMods,
    });
    if (netcode.role === 'client') {
      netcode.applyPendingCatchup();
    } else if (netcode.isHost && netcode.roomCode) {
      netcode.syncRoomConfig({
        mode: currentMode,
        operationId: currentOperationId,
        contractId,
        wingmanMode: userWingmanMode,
        seed: matchState.seed,
      });
      netcode.broadcastWorldSnapshot(matchState, performance.now(), true);
    }
    ui.setScreen('PLAYING');
    if (!isAgentMode && !netcode.isClient) {
      cameraCtrl.triggerDivePodIntro?.();
      audioStudio?.v7Sfx?.play?.('dive_intro', { gain: 0.72, dry: true });
    }
    syncPointerLockShield();
    if (onboardingTour?.shouldAutoRun?.()) {
      onboardingTour.start({ force: false, simState: matchState, localPlayerId });
    }
    const opMeta = EXPEDITION_OPERATIONS[currentOperationId];
    ui.flashContextualPrompt(opMeta ? `${opMeta.code}: ${opMeta.label}` : '[Q] SONAR SCAN', 2400);
  },
  onStartTrainingDive: ({ frameId, liveryId, contractId, wingmanMode, missionGuidance, equippedMods }) => {
    audioStudio.unlock();
    inTitleMode = false;
    isPaused = false;
    lockShieldBypassed = false;
    lockShieldMode = 'default';
    if (wingmanMode) userWingmanMode = wingmanMode;
    if (typeof missionGuidance === 'boolean') {
      userMissionGuidance = missionGuidance;
      missionGuidanceHud?.setEnabled?.(missionGuidance);
    }
    lookdevStage.clearActivePreset();
    startNewMatch({
      mode: 'coop_pve',
      operationId: 'op_1_sunlit_shelf',
      seed: 1337,
      roomCode: 'SOLO',
      frameId,
      liveryId,
      contractId,
      wingmanMode: userWingmanMode,
      equippedMods,
    });
    ui.setScreen('PLAYING');
    if (!isAgentMode && !netcode.isClient) {
      cameraCtrl.triggerDivePodIntro?.();
      audioStudio?.v7Sfx?.play?.('dive_intro', { gain: 0.72, dry: true });
    }
    syncPointerLockShield();
    onboardingTour?.start?.({ force: true, simState: matchState, localPlayerId });
    ui.flashContextualPrompt('60S REEF TRAINING', 2200);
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
        netcode.syncRoomConfig({ mode: currentMode, operationId: currentOperationId, wingmanMode: userWingmanMode, seed: matchState?.seed || 1337 });
      }
    }
  },
  onWingmanModeChange: (wm) => {
    userWingmanMode = wm || 'solo';
    if (netcode.isHost && netcode.roomCode) {
      netcode.syncRoomConfig({ mode: currentMode, operationId: currentOperationId, wingmanMode: userWingmanMode, seed: matchState?.seed || 1337 });
    }
  },
  onMissionGuidanceChange: (on) => {
    userMissionGuidance = Boolean(on);
    missionGuidanceHud?.setEnabled?.(userMissionGuidance);
    audioStudio.playGuidanceToggle?.(userMissionGuidance);
  },
  onUpgradesChanged: (upgrades) => {
    const lp = getLocalPlayer();
    if (lp) {
      lp.upgrades = { ...upgrades };
      lp.equippedMods = ui?.getEquippedModsForFrame?.(lp.frameId) || [];
    }
  },
  onHostRoom: async ({ mode, operationId, contractId, wingmanMode, frameId }) => {
    audioStudio.unlock();
    const seed = Math.floor(10000 + Math.random() * 89999);
    const useMode = mode || 'coop_pve';
    const useOp = operationId || (useMode === 'pvpve_2v2' ? 'pvpve_2v2' : currentOperationId);
    const useWingman = wingmanMode || userWingmanMode || 'solo';
    const res = await netcode.hostRoom({
      mode: useMode,
      seed,
      wingmanMode: useWingman,
      frameId,
      playerName: `YOU · ${(MECH_FRAMES[frameId] || MECH_FRAMES.breaker).codeName}`,
    });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({
      mode: useMode,
      operationId: useOp,
      contractId,
      wingmanMode: useWingman,
      seed,
      roomCode: res.roomCode,
      frameId,
    });
    // Sync initial 4-slot roster & config after matchState is attached cleanly
    netcode.syncRoomConfig({ mode: useMode, operationId: useOp, contractId, wingmanMode: useWingman, seed });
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
      netcode.applyPendingCatchup();
    }
    return res;
  },
  onLeaveRoom: () => {
    netcode.leaveRoom();
    localPlayerId = 'p1';
  },
  onTurnConfigChange: (cfg) => {
    netcode.setTurnConfig(cfg);
  },
  onModeChange: (mode) => {
    currentMode = mode;
    if (mode === 'pvpve_2v2') currentOperationId = 'pvpve_2v2';
    else if (currentOperationId === 'pvpve_2v2') currentOperationId = 'op_1_sunlit_shelf';
    if (netcode.isHost && netcode.roomCode) {
      netcode.syncRoomConfig({ mode: currentMode, operationId: currentOperationId, wingmanMode: userWingmanMode, seed: matchState?.seed || 1337 });
    }
  },
  onQualityChange: (q) => {
    const norm = String(q || 'high').toLowerCase();
    activeQualityTier = norm === 'balanced' || norm === 'ultra' ? norm : 'high';
    applyV3Optics();
  },
  onVolumeChange: (v) => audioStudio.setMasterVolume(v),
  onMusicVolumeChange: (v) => audioStudio.setMusicVolume?.(v),
  onSfxVolumeChange: (v) => audioStudio.setSfxVolume?.(v),
  onDynamicRangeChange: (preset) => audioStudio.setDynamicRangePreset?.(preset),
  onKeybindChange: (act, code) => inputCtrl.setKeybind?.(act, code),
  onResetKeybinds: () => inputCtrl.resetKeybinds?.(),
  getKeybinds: () => inputCtrl.getKeybinds?.(),
  onHighVisibilityChange: (on) => {
    highVisibilityMode = !!on;
    biolumHazardsRig?.setFogRelief?.(highVisibilityMode);
  },
  onSettingsChange: (prof) => {
    if (!prof) return;
    userFov = Number(prof.fov) || 62;
    userScreenShake = Number.isFinite(prof.screenShake) ? prof.screenShake : 1.0;
    const prevPointerLock = userPointerLock;
    userPointerLock = prof.pointerLock !== false;
    if (userPointerLock && !prevPointerLock) {
      lockShieldBypassed = false;
      lockShieldMode = 'default';
    }
    userMissionGuidance = prof.missionGuidance !== false;
    userWingmanMode = prof.wingmanMode || 'solo';
    userRadioComms = prof.radioComms !== false;
    userSubtitles = prof.subtitles !== false;
    userColorblindMode = prof.colorblindMode || 'default';
    userMotionBlur = Number.isFinite(prof.motionBlur) ? prof.motionBlur : 0.5;
    userHudScale = Number.isFinite(prof.hudScale) ? prof.hudScale : 1.0;
    userMouseSensitivity = clampMouseSensitivity(prof.mouseSensitivity, 1.0);
    userInvertPitch = !!prof.invertPitch;
    userLiveryId = prof.selectedLiveryId || userLiveryId;
    highVisibilityMode = !!prof.highVisibility;
    audioStudio.setDynamicRangePreset?.(prof.audioDynamicRange || 'full_cinema');
    audioStudio.setVoVolume?.(prof.voVolume ?? 0.95);
    audioStudio.setUiVolume?.(prof.uiVolume ?? 0.75);
    audioStudio.setAmbienceVolume?.(prof.ambienceVolume ?? 0.80);
    try { audioStudio.setMonoDownmix?.(Boolean(prof.monoMix)); } catch (_) {}
    audioStudio.setTinnitusNotch?.(Number(prof.tinnitusNotchHz) || 0);
    v8Bridge?.setA11ySettings?.({
      subtitles: prof.subtitles !== false,
      subtitleScale: Number(prof.subtitleScale) || 1.0,
      soundRadar: Boolean(prof.soundRadar),
    });
    if (typeof document !== 'undefined' && document.documentElement?.dataset) {
      document.documentElement.dataset.reducedMotion = String(Boolean(prof.reducedMotion));
    }
    cameraCtrl.setFovBase?.(userFov);
    cameraCtrl.setShakeScale?.(userScreenShake);
    cameraCtrl.setMotionBlurScale?.(userMotionBlur);
    biolumHazardsRig?.setFogRelief?.(highVisibilityMode);
    biolumHazardsRig?.setMotionBlurAmount?.(userMotionBlur);
    v2Overlays?.setColorblindMode?.(userColorblindMode);
    v2Overlays?.setHudScale?.(userHudScale);
    missionGuidanceHud?.setEnabled?.(userMissionGuidance);
    if (!userPointerLock && document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
    syncPointerLockShield();
  },
  onProfileReset: (freshProf) => {
    userLiveryId = freshProf.selectedLiveryId || 'pelagic_standard';
    currentOperationId = freshProf.selectedOperationId || 'op_1_sunlit_shelf';
    userWingmanMode = freshProf.wingmanMode || 'solo';
    userMissionGuidance = freshProf.missionGuidance !== false;
    missionGuidanceHud?.setEnabled?.(userMissionGuidance);
    currentMode = 'coop_pve';
    startNewMatch({ mode: 'coop_pve', operationId: currentOperationId, wingmanMode: userWingmanMode, seed: 1337, frameId: freshProf.selectedFrameId });
  },
  onPauseChange: (paused) => {
    isPaused = !!paused;
    if (isPaused) {
      inputCtrl.exitGameplayPointerLock?.();
      missionGuidanceHud?.update?.({
        inTitleMode,
        inLookDevMode: !!lookdevStage.getActivePreset(),
        isPaused: true,
        isAgentMode,
        pointerLocked: false,
      });
      v2Overlays?.update?.({
        player: getLocalPlayer(),
        state: matchState,
        screen: 'PAUSED',
        inLookDevMode: !!lookdevStage.getActivePreset(),
        dt: 0,
      });
    }
    syncPointerLockShield();
  },
  onResumeFromPause: () => {
    if (!inTitleMode && !isPaused) {
      syncPointerLockShield();
    }
  },
  onReturnToTitle: () => {
    inTitleMode = true;
    v8Bridge?.skipCinematic?.();
    cameraCtrl.clearCinematicFocus?.();
    cameraCtrl.resetTitleSnap();
    isPaused = false;
    lockShieldBypassed = false;
    lockShieldMode = 'default';
    inputCtrl.exitGameplayPointerLock?.();
    lookdevStage.clearActivePreset();
    ui.setScreen('TITLE');
    syncPointerLockShield();
  },
  onUiSound: (kind) => v3Integration.playUiSound(kind),
  onCopyInvite: (info) => v3Integration.handleCopyInvite(info),
  audioCallbacks: v3Integration.audioCallbacks,
});

{
  const initProf = ui.getProfile();
  highVisibilityMode = !!initProf.highVisibility;
  userFov = Number(initProf.fov) || 62;
  userScreenShake = Number.isFinite(initProf.screenShake) ? initProf.screenShake : 1.0;
  userPointerLock = initProf.pointerLock !== false;
  userMissionGuidance = initProf.missionGuidance !== false;
  userWingmanMode = initProf.wingmanMode || 'solo';
  userRadioComms = initProf.radioComms !== false;
  userSubtitles = initProf.subtitles !== false;
  userColorblindMode = initProf.colorblindMode || 'default';
  userMotionBlur = Number.isFinite(initProf.motionBlur) ? initProf.motionBlur : 0.5;
  userHudScale = Number.isFinite(initProf.hudScale) ? initProf.hudScale : 1.0;
  userMouseSensitivity = clampMouseSensitivity(initProf.mouseSensitivity, 1.0);
  userInvertPitch = !!initProf.invertPitch;
  userLiveryId = initProf.selectedLiveryId || 'pelagic_standard';
  currentOperationId = initProf.selectedOperationId || 'op_1_sunlit_shelf';
  currentMode = EXPEDITION_OPERATIONS[currentOperationId]?.mode || 'coop_pve';
  audioStudio.setMasterVolume(initProf.volume ?? 0.85);
  audioStudio.setMusicVolume?.(initProf.musicVolume ?? 0.72);
  audioStudio.setSfxVolume?.(initProf.sfxVolume ?? 0.90);
  audioStudio.setDynamicRangePreset?.(initProf.audioDynamicRange || 'full_cinema');
  audioStudio.setVoVolume?.(initProf.voVolume ?? 0.95);
  audioStudio.setUiVolume?.(initProf.uiVolume ?? 0.75);
  audioStudio.setAmbienceVolume?.(initProf.ambienceVolume ?? 0.80);
  try { audioStudio.setMonoDownmix?.(Boolean(initProf.monoMix)); } catch (_) {}
  audioStudio.setTinnitusNotch?.(Number(initProf.tinnitusNotchHz) || 0);
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.reducedMotion = String(Boolean(initProf.reducedMotion));
  }
  const rawQ = String(initProf.quality || 'high').toLowerCase();
  activeQualityTier = rawQ === 'balanced' || rawQ === 'ultra' ? rawQ : 'high';
  pipeline.setQualityTier(activeQualityTier);
  chunkManager.setQualityTier(activeQualityTier);
  vfx.setQualityTier(activeQualityTier);
  cameraCtrl.setFovBase?.(userFov);
  cameraCtrl.setShakeScale?.(userScreenShake);
  cameraCtrl.setMotionBlurScale?.(userMotionBlur);
  applyV3Optics();

  v2Overlays = createV2TacticalOverlays({
    hudEl: ui.getHudElement(),
    rootEl: ui.getRootElement(),
    onChooseAugment: (idx, aug) => {
      inputCtrl.queueAugmentPick?.(idx);
      audioStudio.playAugmentPick?.(aug?.rarity || 'common');
      ui.flashContextualPrompt(aug?.name || 'AUGMENT EQUIPPED', 1600);
      if (netcode.roomCode) netcode.sendAugmentPick(idx);
    },
    onQuickPing: ({ type }) => {
      const lpNow = getLocalPlayer();
      inputCtrl.queueQuickPing?.({ type, pos: lpNow?.pos ? [...lpNow.pos] : null });
      audioStudio.playQuickPing?.(type, lpNow?.pos || null);
      ui.flashContextualPrompt(`PING: ${String(type).toUpperCase()}`, 1300);
      if (netcode.roomCode) netcode.sendQuickPing({ type, pos: lpNow?.pos || null });
    },
    onUiSound: (kind) => v3Integration.playUiSound(kind),
  });
  v2Overlays.setColorblindMode(userColorblindMode);
  v2Overlays.setHudScale(userHudScale);

  onboardingTour = createV2OnboardingTour({
    isAgentMode,
    onStepComplete: (step) => {
      audioStudio.playUiConfirm?.();
      ui.flashContextualPrompt(`${step.label.split('[')[0].trim()} OK`, 1200);
    },
    onTourFinish: ({ completed }) => {
      if (completed) audioStudio.playVictoryFanfare?.();
    },
  });
  onboardingTour.mount(ui.getHudElement());

  missionGuidanceHud = createV4MissionGuidanceHud({
    hudEl: ui.getHudElement(),
    initialEnabled: userMissionGuidance,
    onToggle: (on) => {
      userMissionGuidance = Boolean(on);
      ui.setMissionGuidance?.(userMissionGuidance, { emit: false });
    },
  });

  pointerLockShield = createV5PointerLockShield({
    rootEl: ui.getRootElement?.() || ui.getRootEl?.() || document.body,
    onRequestLock: () => {
      lockShieldMode = 'default';
      inputCtrl.requestGameplayPointerLock();
    },
    onOpenPause: () => {
      ui.setScreen('PAUSED');
    },
    onBypassLock: () => {
      lockShieldBypassed = true;
      syncPointerLockShield();
    },
  });

  v8Bridge = createV8RuntimeBridge({
    scene,
    floatingOrigin,
    sharedUniforms,
    audioStudio,
    actorsGroup,
    assetLoader,
    getMatchState: () => matchState,
    getLocalPlayer,
    getUiScreen: () => ui?.getScreen?.() || 'TITLE',
    isInTitleMode: () => inTitleMode,
    isPaused: () => isPaused,
    cameraCtrl,
    getSelectedLivery: () => userLiveryId,
    getMissionGuidance: () => userMissionGuidance,
    getProfileSnapshot: () => ui?.getProfileRef?.() || ui?.getProfile?.() || null,
    onContinueExpedition: (savedState) => {
      audioStudio.unlock();
      if (!isAgentMode && userPointerLock) inputCtrl.requestGameplayPointerLock?.();
      inTitleMode = false;
      isPaused = false;
      lockShieldBypassed = false;
      const saved = savedState || v8Bridge?.saved || null;
      const hasProg = Boolean(saved && (saved.completedMissionIds?.length > 0 || saved.activeStepIndex > 0 || saved.midDiveCheckpoint));
      startNewMatch({
        mode: 'coop_pve',
        operationId: 'op_1_sunlit_shelf',
        seed: saved?.midDiveCheckpoint?.seed || 1337,
        wingmanMode: userWingmanMode || 'solo',
        openWorldCampaign: true,
        savedV8Campaign: saved,
        restoreCheckpoint: Boolean(saved?.midDiveCheckpoint),
      });
      ui.setScreen('PLAYING');
      {
        const lp = getLocalPlayer();
        if (lp && matchState && !saved?.midDiveCheckpoint) {
          const gy = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed);
          lp.pos[1] = gy + 1.25;
          lp.vel[1] = 0;
          lp.locomotionMode = 'seafloor_walk';
          vfx.spawnSeabedSiltPuff?.(floatingOrigin.worldToSceneVec([lp.pos[0], gy + 0.12, lp.pos[2]], _spotFocusScene), 0.78);
        }
      }
      v8Bridge?.applySaveWeaponsToPlayer?.(getLocalPlayer());
      v8Bridge?.triggerAcousticGuide?.();
      if (!isAgentMode && !hasProg) cameraCtrl?.triggerDivePodIntro?.();
      cameraCtrl?.resetGameplaySnap?.();
      syncPointerLockShield();
    },
    onNewCampaign: (freshState) => {
      audioStudio.unlock();
      if (!isAgentMode && userPointerLock) inputCtrl.requestGameplayPointerLock?.();
      inTitleMode = false;
      isPaused = false;
      lockShieldBypassed = false;
      // v16 Explorer-First starting kit: 0 CR + 2 starter Repair Kits
      ui?.applySinkPurchase?.(0, { repairKits: 2, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 });
      startNewMatch({
        mode: 'coop_pve',
        operationId: 'op_1_sunlit_shelf',
        seed: 1337,
        wingmanMode: 'solo',
        openWorldCampaign: true,
        savedV8Campaign: freshState || null,
        restoreCheckpoint: false,
      });
      ui.setScreen('PLAYING');
      {
        const lp = getLocalPlayer();
        if (lp && matchState) {
          const gy = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed);
          lp.pos[1] = gy + 1.25;
          lp.vel[1] = 0;
          lp.locomotionMode = 'seafloor_walk';
          vfx.spawnSeabedSiltPuff?.(floatingOrigin.worldToSceneVec([lp.pos[0], gy + 0.12, lp.pos[2]], _spotFocusScene), 0.78);
        }
      }
      v8Bridge?.applySaveWeaponsToPlayer?.(getLocalPlayer());
      v8Bridge?.triggerAcousticGuide?.();
      if (!isAgentMode) {
        v8Bridge?.playPrologue?.(() => {
          cameraCtrl?.triggerDivePodIntro?.();
          cameraCtrl?.resetGameplaySnap?.();
          lockShieldBypassed = true;
          syncPointerLockShield();
        });
      }
      cameraCtrl?.resetGameplaySnap?.();
      syncPointerLockShield();
    },
    onOpenLegacyScreen: (scr) => ui.setScreen(scr),
    onSelectLivery: (lid) => {
      userLiveryId = lid || 'pelagic_standard';
      visualSync.applyLocalLivery(userLiveryId);
      ui?.setSelectedLivery?.(userLiveryId);
    },
    onSelectFrame: (fid) => {
      const lp = getLocalPlayer();
      if (lp && MECH_FRAMES[fid]) {
        lp.frameId = fid;
        visualSync.ensurePlayerVisual(lp);
        visualSync.applyLocalLivery(userLiveryId);
      }
      ui?.setSelectedFrame?.(fid);
    },
    onMissionReward: ({ salvage = 0, liveryId = null, codexId = null, sinkUpdated = false, salvageBank = null, sinkInventory = null, upgrades = null, v12Patch = null } = {}) => {
      if (upgrades || v12Patch) {
        const mergedPatch = { ...(v12Patch || {}), ...(upgrades ? { upgrades } : {}) };
        ui?.applySinkPurchase?.(salvageBank, sinkInventory, mergedPatch);
      } else if (sinkUpdated) ui?.applySinkPurchase?.(salvageBank, sinkInventory);
      else if (salvage > 0) ui?.bankSalvage?.(salvage);
      if (liveryId) ui?.unlockLivery?.(liveryId);
      if (codexId) ui?.unlockCodex?.(codexId);
    },
    getKeybinds: () => inputCtrl.getKeybinds?.(),
    onSaveV8Campaign: (v8State) => ui?.saveV8Campaign?.(v8State),
    onStartOperation: (opId) => {
      audioStudio.unlock();
      if (!isAgentMode && userPointerLock) inputCtrl.requestGameplayPointerLock?.();
      inTitleMode = false;
      isPaused = false;
      lockShieldBypassed = false;
      const targetOp = EXPEDITION_OPERATIONS[opId] ? opId : 'op_1_sunlit_shelf';
      startNewMatch({
        mode: EXPEDITION_OPERATIONS[targetOp]?.mode || 'coop_pve',
        operationId: targetOp,
        seed: 1337,
        wingmanMode: userWingmanMode,
        openWorldCampaign: false,
      });
      ui.setScreen('PLAYING');
      if (!isAgentMode) cameraCtrl?.triggerDivePodIntro?.();
      syncPointerLockShield();
    },
    onStartTraining: () => {
      audioStudio.unlock();
      if (!isAgentMode && userPointerLock) inputCtrl.requestGameplayPointerLock?.();
      inTitleMode = false;
      isPaused = false;
      lockShieldBypassed = false;
      startNewMatch({ mode: 'coop_pve', operationId: 'op_1_sunlit_shelf', seed: 1337, wingmanMode: userWingmanMode, openWorldCampaign: false });
      ui.setScreen('PLAYING');
      onboardingTour?.start?.({ force: true, simState: matchState, localPlayerId });
      syncPointerLockShield();
    },
    onPauseForDeck: () => {
      if (!inTitleMode) isPaused = true;
      inputCtrl.clearHeldInputs?.();
      vfx.clearTransientCombatVfx?.();
      inputCtrl.exitGameplayPointerLock?.();
    },
    onResumeFromDeck: () => {
      if (!inTitleMode) {
        if (ui.getScreen() !== 'PLAYING') ui.setScreen('PLAYING');
        isPaused = false;
        inputCtrl.clearHeldInputs?.();
        cameraCtrl.resetGameplaySnap?.();
        lockShieldMode = 'default';
        // Never trap the player in the pointer-lock freeze shield after closing a menu (ESC triggers browser PL cooldown)
        lockShieldBypassed = true;
        inputCtrl.requestGameplayPointerLock?.();
        syncPointerLockShield();
      }
    },
  });
  {
    const initProf = ui.getProfile();
    v8Bridge?.setA11ySettings?.({
      subtitles: initProf.subtitles !== false,
      subtitleScale: Number(initProf.subtitleScale) || 1.0,
      soundRadar: Boolean(initProf.soundRadar),
    });
  }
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
  assetLoader,
  netcode,
  sharedUniforms,
  frameTimesMs,
  hitchTracker,
  deferPlayBridge: true,
  getContext: getRuntimeContext,
  actions: {
    renderImmediate: () => {
      const p = lookdevStage.getActivePreset();
      if (p && p !== 'ui_hud_and_menu') lookdevStage.applyLookDevBufferSize(true);
      pipeline.renderFrame(elapsedSec, 0.016);
    },
    restartMatch: (opts = {}) => startNewMatch(opts),
    setLookDevCamera: (presetId) => lookdevStage.setupLookDevPreset(presetId),
    resetGameplayCameraSnap: () => cameraCtrl.resetGameplaySnap?.(),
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
let _biomeEcoAccum = 0.16;
const _camWorldBuf = [0, -18, 0];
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
  const cinematicFrozen = Boolean(!inTitleMode && v8Bridge?.isCinematicFreezeActive?.());
  if (cinematicFrozen && !lastCinematicFrozen) inputCtrl.exitGameplayPointerLock?.();
  lastCinematicFrozen = cinematicFrozen;
  const lockSt = cinematicFrozen ? { active: false, freezeSim: false, onlineLive: false } : syncPointerLockShield();
  if (cinematicFrozen) pointerLockShield?.sync?.({ active: false, onlineLive: false, mode: 'default' });
  const hudRootEl = ui?.getHudElement?.();
  if (hudRootEl && lastHudHiddenForCinema !== cinematicFrozen) {
    lastHudHiddenForCinema = cinematicFrozen;
    hudRootEl.style.visibility = cinematicFrozen ? 'hidden' : '';
    hudRootEl.style.opacity = cinematicFrozen ? '0' : '';
  }

  const frameEvents = [];
  let simAlpha = 1.0;
  if (matchState && !isPaused && !lockSt.freezeSim && !activePreset) {
    const lp = getLocalPlayer();

    if (!inTitleMode && !cinematicFrozen) {
      const localCtrl = lockSt.active
        ? createNeutralControlInput()
        : inputCtrl.readLocalControlInput(ui, elapsedSec, demoAction);
      const frameYawDirect = localCtrl.yawDirectDelta || 0;
      const framePitchDirect = localCtrl.pitchDirectDelta || 0;
      const sendSnapshot = netcode.roomCode && !netcode.isHost ? { ...localCtrl } : null;
      const remoteInputs = netcode.isHost ? netcode.getRemoteInputs() : {};
      const allInputs = _allInputsBuf;
      for (const k in allInputs) delete allInputs[k];
      Object.assign(allInputs, remoteInputs);
      allInputs[localPlayerId] = localCtrl;
      if (typeof window !== 'undefined') window.__ironreefAllInputs = allInputs;

      const simScale = matchState.slowMoTimer > 0 ? Math.max(0.25, Math.min(1.0, matchState.slowMoScale || 0.35)) : 1.0;
      let simStepsThisFrame = 0;
      const stepRes = fixedEngine.step(rawDt * simScale, (stepDt) => {
        stepMatchSimulation(matchState, allInputs, stepDt);
        simStepsThisFrame++;
        if (simStepsThisFrame === 1 && allInputs[localPlayerId]) {
          const lc = allInputs[localPlayerId];
          lc.yawDirectDelta = 0;
          lc.pitchDirectDelta = 0;
          if (!lc.boostHeld) lc.boost = false;
          lc.fireHarpoon = false;
          lc.fireTorpedo = false;
          lc.fireSonar = false;
          lc.parry = false;
          lc.toggleFloodlight = false;
          lc.overdrive = false;
          lc.steamVent = false;
          lc.hydroLaunch = false;
          lc.releaseTether = false;
          lc.useRepairKit = false;
          lc.chooseAugment = null;
          lc.ping = null;
          lc.diveBellAction = null;
        }
        if (matchState.recentEvents?.length) {
          for (let ei = 0; ei < matchState.recentEvents.length; ei++) {
            const ev = matchState.recentEvents[ei];
            frameEvents.push(ev);
            if (ev.kind === 'parry_success' || ev.kind === 'parry_activate') {
              const isOk = ev.kind === 'parry_success';
              if (ev.playerId === localPlayerId) {
                v2Overlays?.triggerParryFlash?.(isOk);
                if (isOk) {
                  ui?.flashContextualPrompt?.('COUNTER-PARRY!', 1400);
                  if (netcode.roomCode) netcode.sendParryEvent({ pos: ev.pos, success: true });
                }
              }
              biolumHazardsRig?.triggerParryFlash?.(ev.pos, isOk);
            } else if (ev.kind === 'overdrive_start') {
              biolumHazardsRig?.triggerOverdriveBurst?.(ev.pos, ev.frameId);
              if (ev.playerId === localPlayerId) ui?.flashContextualPrompt?.('OVERDRIVE SURGE', 1600);
            } else if (ev.kind === 'sos_scanned' && ev.codexId) {
              ui?.unlockCodex?.(ev.codexId);
              ui?.flashContextualPrompt?.('SOS LOG DECRYPTED', 1600);
            } else if (ev.kind === 'mag_lock_toggle' && ev.playerId === localPlayerId) {
              ui?.flashContextualPrompt?.(ev.locked ? 'MAG-LOCK ENGAGED' : 'MAG-LOCK RELEASED', 1100);
            } else if (ev.kind === 'campaign_stage_advance') {
              const stNum = (ev.stageIndex ?? 0) + 1;
              const tot = ev.totalStages || 4;
              ui?.flashContextualPrompt?.(`STAGE ${stNum}/${tot}`, 2100);
            } else if (ev.kind === 'extraction_unlocked') {
              ui?.flashContextualPrompt?.('DIVE-BELL UNLOCKED', 2400);
            }
          }
        }
        visualSync.processSimFeedbackEvents(matchState.recentEvents);
      });
      if (typeof stepRes === 'number') simAlpha = stepRes;
      else if (stepRes && typeof stepRes.alpha === 'number') simAlpha = stepRes.alpha;

      if (simStepsThisFrame === 0 && !lockSt.active) {
        if (frameYawDirect !== 0 || framePitchDirect !== 0) {
          inputCtrl.requeueUnconsumedLookDelta?.(frameYawDirect, framePitchDirect);
        }
        inputCtrl.requeueUnconsumedOneShots?.(localCtrl);
      } else if (simStepsThisFrame > 0 && sendSnapshot) {
        netcode.sendClientInput(sendSnapshot, ++inputSeq, nowMs);
        v3Integration.routeLocalControl(sendSnapshot);
      }

      if (netcode.isHost && netcode.roomCode) {
        netcode.broadcastWorldSnapshot(matchState, nowMs);
      }
      netcode.tick(nowMs);
      if (netcode.roomCode && elapsedSec - lastIcePollSec >= 3.0) {
        lastIcePollSec = elapsedSec;
        netcode.pollIceTransportStatus?.().catch(() => {});
      }
    } else if (lp && inTitleMode) {
      lp.animPhase += rawDt * 1.4;
      lp.animState = 'idle';
    }

    if (lp) {
      const shifted = floatingOrigin.update(lp.pos);
      if (shifted?.shifted) {
        sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
        vfx.onOriginShift(shifted.dx, shifted.dy, shifted.dz);
        biolumHazardsRig?.onOriginShift?.(shifted.dx, shifted.dy, shifted.dz);
        v8Bridge?.onOriginShift?.(shifted.dx, shifted.dy, shifted.dz);
      }
      sharedUniforms.setFocusMechState(lp.pos, lp.vel);
      vfx.setSpotLightFocus?.(floatingOrigin.worldToSceneVec(lp.pos, _spotFocusScene));
      sharedUniforms.uEnableSightlineFade.value = 1.0;
      chunkManager.update(lp.pos, elapsedSec);
      chunkManager.syncHeroLandmarks?.(matchState, rawDt);
    }

    visualSync.syncAllVisuals(rawDt, simAlpha);
    if (v8Bridge?.syncPostVisualKinematics) v8Bridge.syncPostVisualKinematics(rawDt);
    else v8Bridge?.syncPreVisualKinematics?.(rawDt);
    cameraCtrl.updateGameplayCamera(rawDt, {
      matchState,
      lp,
      elapsedSec,
      inTitleMode,
      uiScreen: ui.getScreen(),
      userFov,
      userScreenShake,
      alpha: simAlpha,
      pendingLookDelta: !inTitleMode && !lockSt.active && !cinematicFrozen ? inputCtrl.getPendingLookDelta?.() : null,
      hangarInspect: Boolean(v8Bridge?.isHangarPreviewOpen?.()),
    });

    // v16 Depth & Cave Darkness attenuation: shallow reef uses raking warm key + cyan rim,
    // while deep abyss (> 280m) and caves drop ambient/fill lights to zero so floodlight + sonar own visibility!
    const camWorld = floatingOrigin.sceneToWorldVec(camera.position, _camWorldBuf);
    const liveDepthM = Math.max(0, -(lp?.pos?.[1] ?? camWorld[1]));
    const caveDarkness = !inTitleMode && lp
      ? Math.max(0, Math.min(1, sampleCaveDarkness01(lp.pos, matchState?.v16Caves) || Number(lp.caveDarkness) || 0))
      : 0;
    if (sharedUniforms.uCaveDarkness) sharedUniforms.uCaveDarkness.value = caveDarkness;
    const isHangarView = Boolean(v8Bridge?.isCommandDeckOpen?.() && v8Bridge?.isHangarPreviewOpen?.());
    if (inTitleMode) {
      heroFrontFill.position.set(camera.position.x - 16, camera.position.y + 14, camera.position.z - 2);
      heroFrontFill.intensity = 0.36;
      heroWarmRim.position.set(camera.position.x + 15, camera.position.y + 9, camera.position.z + 16);
      heroWarmRim.intensity = 0.96;
    } else {
      const depthFade = liveDepthM <= 80
        ? 1.0
        : liveDepthM <= 220
          ? 1.0 - ((liveDepthM - 80) / 140) * 0.78
          : Math.max(0.0, 0.22 * (1.0 - (liveDepthM - 220) / 130));
      const heroLightMult = isHangarView ? 1.0 : depthFade * (1.0 - caveDarkness * 0.97);
      heroFrontFill.position.set(22, 26, 20);
      heroFrontFill.intensity = 0.86 * heroLightMult;
      heroWarmRim.position.set(-26, 16, -24);
      heroWarmRim.intensity = 1.15 * heroLightMult * 0.90;
    }

    sharedUniforms.stepSonarPulse(rawDt);
    updateUnderwaterAtmosphere(
      scene,
      renderer,
      sharedUniforms,
      camWorld,
      elapsedSec,
      moodPresetIndex,
      highVisibilityMode,
      { sunLight, hemiLight, bounceLight, caveDarkness: isHangarView ? 0 : caveDarkness }
    );
    v12HdriGtao.updateForDepth(isHangarView ? 20 : Math.max(0, -camWorld[1]), isHangarView ? 0 : caveDarkness);
    syncOceanDomeFromAtmosphere({
      fogColor: scene.fog ? scene.fog.color : sharedUniforms.uFogColor.value,
      waterColor: sharedUniforms.uWaterColor.value,
      causticStrength: sharedUniforms.uCausticStrength.value,
      depthM: Math.max(0, -camWorld[1]),
    });

    vfx.syncAmbientReefBubbles(floatingOrigin, rawDt);
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    ui.setInputDevice?.(inputCtrl.getActiveInputDevice?.() || 'kbm');
    if (rawDt > 0.001) {
      smoothedFps = smoothedFps * 0.9 + Math.min(240, 1 / rawDt) * 0.1;
    }
    _hudPerfObj.fps = smoothedFps;
    visualSync.updateHudAndAudio(rawDt, _hudPerfObj);
    v3Integration.update(rawDt, { matchState, lp, inTitleMode, frameEvents });

    if (lp && !inTitleMode) {
      // Depth-proximity & operation-triggered lazy asset streaming (keeps boot < 12 MB!)
      const depthBucket = Math.floor((lp.depthM || 0) / 40);
      if (depthBucket !== lastStreamedDepthBucket || currentOperationId !== lastStreamedOpId) {
        lastStreamedDepthBucket = depthBucket;
        lastStreamedOpId = currentOperationId;
        assetLoader.streamBiomeAssetsForDepth?.(lp.depthM || 0, currentOperationId);
      }

      // v2 Acoustic Ecology & 5th Adaptive Music Stem (6 Hz cadence avoids per-frame FBM noise!)
      _biomeEcoAccum += rawDt;
      if (_biomeEcoAccum >= 0.16) {
        _biomeEcoAccum = 0;
        const oceanHere = sampleOceanWorld(lp.pos[0], lp.pos[2], matchState.seed);
        const extractionActive = !!(matchState.extractions && matchState.extractions.some((ex) => ex.status === 'active'));
        const activeBoss = matchState.enemies?.find(
          (e) => e.alive && (e.archetype === 'kraken_core' || e.archetype === 'charybdis_leviathan')
        );
        audioStudio.updateBiomeEcology?.({
          biomeId: oceanHere?.biomeId || 'coral_shelf',
          depthM: lp.depthM || 0,
          crushStress: lp.crushStress || 0,
          inBrinePool: !!lp.inBrinePool,
          inThermocline: !!lp.inThermocline,
          extractionActive,
          relicTier: (lp.depthM || 0) >= 310 ? 5.0 : (lp.depthM || 0) >= 125 ? 2.5 : 1.0,
          bossPhase: activeBoss?.phase || 0,
          escalationStage: matchState.escalation?.stage || 1,
        });
      }

      biolumHazardsRig?.update?.(matchState, frameEvents, lp.pos, elapsedSec, rawDt);
      // In v8 Open World, suppress legacy v2 VO preemption so story lines never get cut mid-sentence.
      const v8Active = Boolean(matchState?.v8Campaign?.active);
      currentRadioCaption = v8Active
        ? null
        : radioDirector.update(matchState, frameEvents, rawDt, {
            radioEnabled: userRadioComms,
            subtitlesEnabled: userSubtitles,
            localPlayerId,
            audioStudio,
          });
      if (!v8Active) {
        onboardingTour?.update?.(matchState, frameEvents, rawDt, { screen: ui.getScreen(), localPlayerId });
      }
    }
    const showLegacyGuide = Boolean(lp && !inTitleMode && userMissionGuidance && !matchState?.v8Campaign?.active);
    lastGuidanceTarget = showLegacyGuide ? getActiveGuidanceTarget(matchState, lp) : null;
    missionGuidanceHud?.setEnabled?.(showLegacyGuide);
    missionGuidanceHud?.update?.({
      guidanceTarget: lastGuidanceTarget,
      camera,
      floatingOrigin,
      inTitleMode,
      inLookDevMode: !!activePreset,
      pointerLocked: inputCtrl.isPointerLocked(),
      isPaused,
      isAgentMode,
      dt: rawDt,
    });
    v2Overlays?.update?.({
      player: lp,
      state: matchState,
      screen: ui.getScreen(),
      inLookDevMode: !!activePreset,
      dt: rawDt,
      radioCaption: currentRadioCaption,
      radioEnabled: userRadioComms,
      subtitlesEnabled: userSubtitles,
    });
    v8Bridge?.update?.(rawDt, elapsedSec, frameEvents);
  } else if (
    activePreset === 'overall_gameplay' ||
    activePreset === 'environment_vista' ||
    activePreset === 'environment_detail' ||
    activePreset === 'ui_hud_and_menu'
  ) {
    sharedUniforms.uTime.value = elapsedSec;
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    missionGuidanceHud?.update?.({ inTitleMode, inLookDevMode: true, isPaused, isAgentMode, pointerLocked: false, dt: rawDt });
    v2Overlays?.update?.({ player: getLocalPlayer(), state: matchState, screen: ui.getScreen(), inLookDevMode: true, dt: rawDt });
  } else if (activePreset) {
    missionGuidanceHud?.update?.({ inTitleMode, inLookDevMode: true, isPaused, isAgentMode, pointerLocked: false, dt: rawDt });
    v2Overlays?.update?.({ player: getLocalPlayer(), state: matchState, screen: ui.getScreen(), inLookDevMode: true, dt: rawDt });
  } else {
    const lpDeck = getLocalPlayer();
    const isHangarTab = Boolean(v8Bridge?.isCommandDeckOpen?.() && v8Bridge?.isHangarPreviewOpen?.());
    if (lpDeck && matchState && isHangarTab) {
      vfx.clearTransientCombatVfx?.();
      visualSync.syncAllVisuals(rawDt, 1.0);
      cameraCtrl.updateGameplayCamera(rawDt, { matchState, lp: lpDeck, elapsedSec, inTitleMode, uiScreen: ui.getScreen(), userFov, userScreenShake, hangarInspect: true });
      heroFrontFill.position.set(camera.position.x - 24, camera.position.y + 24, camera.position.z - 10);
      heroFrontFill.intensity = 0.20;
      heroWarmRim.position.set(camera.position.x + 15, camera.position.y + 9, camera.position.z + 16);
      heroWarmRim.intensity = 1.04;
    }
    v8Bridge?.update?.(rawDt, elapsedSec, []);
  }

  const deckOpenNow = Boolean(v8Bridge?.isCommandDeckOpen?.());
  const hangarOpenNow = Boolean(deckOpenNow && v8Bridge?.isHangarPreviewOpen?.());
  const isOpaqueDeck = Boolean(deckOpenNow && !hangarOpenNow && !inTitleMode && !activePreset);
  if (renderer.shadowMap) {
    renderer.shadowMap.autoUpdate = false;
    const forceShadow = inTitleMode || Boolean(activePreset) || hangarOpenNow;
    renderer.shadowMap.needsUpdate = isOpaqueDeck ? false : (forceShadow || ((++shadowFrameCounter & 1) === 0));
  }
  if (!isOpaqueDeck || (++opaqueDeckFrameCounter % 4) === 0) {
    pipeline.renderFrame(elapsedSec, rawDt);
  }

  const frameWorkMs = performance.now() - workStartMs;
  if (!activePreset) {
    // Honest unfiltered hitch telemetry (ZERO < 35ms filtering!)
    hitchTracker.recordFrame(rawDtMs, frameWorkMs);
    frameTimesMs.push(Math.max(0.5, frameWorkMs));
    if (frameTimesMs.length > 90) frameTimesMs.shift();
  }

  // Adaptive desktop DPR governor (4s cooldown EMA avoids ping-pong resize stalls)
  if (!activePreset && !isPaused && !inTitleMode) {
    dprEmaMs = dprEmaMs * 0.94 + Math.min(80, Math.max(0.5, rawDtMs)) * 0.06;
    if (++dprSamplesCount >= 60 && elapsedSec - dprLastChangeSec >= 4.0) {
      const minDpr = 0.85;
      const maxDpr = maxDprForViewport();
      if (dprEmaMs > 20.5 && currentDpr > minDpr) {
        dprLastChangeSec = elapsedSec;
        setAdaptiveDpr(Math.max(minDpr, currentDpr - 0.1));
      } else if (dprEmaMs < 10.5 && currentDpr < maxDpr) {
        dprLastChangeSec = elapsedSec;
        setAdaptiveDpr(Math.min(maxDpr, currentDpr + 0.05));
      }
    }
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

  bootOverlay?.setProgress(0.16, 'LOADING BATHYS-FRAME');
  if (needsFullLookDevPreload) {
    await assetLoader.preloadAllModels();
  } else {
    // STRICT < 11.5 MB critical boot transfer — non-blocking progress updates!
    await assetLoader.preloadCriticalBootAssets(ui.getProfile().selectedFrameId || 'breaker', (p, label) => {
      bootOverlay?.setProgress(0.16 + p * 0.38, label || 'LOADING BATHYS-FRAME');
    });
  }
  const preloadDoneMs = performance.now() - bootStartMs;
  bootOverlay?.setProgress(0.56, 'STREAMING CORAL BASIN');

  // Graceful <3s host handoff on tab close / reload
  const handleTabUnload = () => {
    if (netcode.roomCode) netcode.leaveRoom();
  };
  window.addEventListener('pagehide', handleTabUnload);
  window.addEventListener('beforeunload', handleTabUnload);
  const skipIntroOnInput = () => {
    if (cameraCtrl.isDivePodIntroActive?.()) cameraCtrl.skipDivePodIntro?.();
  };
  window.addEventListener('keydown', skipIntroOnInput, { passive: true });
  window.addEventListener('pointerdown', skipIntroOnInput, { passive: true });
  let opticsResizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(opticsResizeTimer);
    opticsResizeTimer = setTimeout(applyV3Optics, 250);
  });

  // Always initialize a local match & complete terrain/shader pre-warming BEFORE joining/hosting a URL room
  // so long WebGL2 shader pre-warm (~8-13s) never outlasts PEER_TIMEOUT_MS (7.5s) before animate() starts heartbeats!
  startNewMatch({
    mode: urlMode,
    operationId: currentOperationId,
    wingmanMode: userWingmanMode,
    seed: 1337,
    roomCode: 'SOLO',
    skipSyncChunks: !needsFullLookDevPreload,
  });
  if (!urlRoom) {
    if (urlScene) {
      lookdevStage.loadBookmarkScene(urlScene);
    } else if (isAgentMode && !urlParams.has('title')) {
      inTitleMode = false;
      ui.startImmediateForAgent(urlMode);
    } else {
      inTitleMode = true;
      ui.setScreen('TITLE');
    }
  }

  // Non-blocking async Web Worker terrain streaming for initial ring (keeps main thread <= 3ms/frame!)
  if (!needsFullLookDevPreload) {
    const lpBoot = getLocalPlayer();
    if (lpBoot) {
      await chunkManager.ensureImmediateChunksAsync(
        lpBoot.pos,
        (p) => bootOverlay?.setProgress(0.56 + p * 0.36, 'STREAMING CORAL BASIN'),
        { uploadBudgetMs: 3.0 }
      );
      chunkManager.update(lpBoot.pos, 0);
    }
  }
  bootOverlay?.setProgress(0.92, 'CALIBRATING HYDRO-OPTICS');
  await Promise.all([biolumHazardsReady, v12HdriGtao.loadPrimaryHdri()]);

  const runGameplayShaderPrewarm = async () => {
    const prewarmStartMs = performance.now();
    const cleanupWarmProj = visualSync.prewarmProjectiles?.() || (() => {});
    const savedNodeState = [];
    const savedPos = [];
    const lpWarm = getLocalPlayer();
    const warmAnchor = lpWarm ? floatingOrigin.worldToSceneVec(lpWarm.pos, new THREE.Vector3(0, -18, 0)) : new THREE.Vector3(0, -18, 0);
    const forceVisibleForWarm = (rootObj) => {
      if (!rootObj || typeof rootObj.traverse !== 'function') return;
      rootObj.traverse((o) => {
        if (o.userData?.isCollider) return;
        const isInst = Boolean(o.isInstancedMesh);
        const prevCount = isInst ? o.count : -1;
        savedNodeState.push([o, o.visible, o.frustumCulled, prevCount]);
        o.visible = true;
        if (o.isMesh || o.isSkinnedMesh || isInst) o.frustumCulled = false;
        if (isInst && o.count === 0) o.count = 1;
      });
    };
    for (const grp of [actorsGroup, projectilesGroup, vaultsGroup]) {
      for (const child of grp.children) {
        savedPos.push([child, child.position.x, child.position.y, child.position.z, child.visible]);
        child.position.set(warmAnchor.x, warmAnchor.y, warmAnchor.z - 12);
        forceVisibleForWarm(child);
      }
    }
    const hiddenPoolNames = new Set([
      'Ironreef_V2BiolumHazards',
      'Ironreef_V2VisualSyncOverlays',
      'Ironreef_V3TrenchShelves',
      'Ironreef_V3TitleStage',
      'Ironreef_V9DrydockTruss',
      'Ironreef_AbyssalJellyfish',
      'Ironreef_BasaltSlipstreams',
      'Ironreef_V12UnderwaterImmersion',
      'Ironreef_V13LootAndGrounding',
      'Ironreef_V14AbyssalLandmarks',
      'Ironreef_V16CavesAndMining',
      'Ironreef_V16AbyssalFauna',
      'Ironreef_V5BiomeEvents',
      'Ironreef_V8SiltAndBubbles',
      'Ironreef_V8WeaponVFX',
    ]);
    scene.traverse((obj) => {
      if (hiddenPoolNames.has(obj.name)) forceVisibleForWarm(obj);
    });

    try {
      await prewarmShaderPermutations(renderer, scene, camera, {
        sharedUniforms,
        pipeline,
        onProgress: inTitleMode ? undefined : (p, label) => bootOverlay?.setProgress(0.92 + p * 0.06, label || 'CALIBRATING HYDRO-OPTICS'),
      });
    } catch (_) {}
    vfx.prewarmShaders(renderer, camera);
    try {
      pipeline.renderFrame(0.0, 0.016);
    } catch (_) {}
    for (let i = savedNodeState.length - 1; i >= 0; i--) {
      const [obj, vis, fc, prevCount] = savedNodeState[i];
      obj.visible = vis;
      obj.frustumCulled = fc;
      if (prevCount >= 0 && obj.isInstancedMesh) obj.count = prevCount;
    }
    for (let i = savedPos.length - 1; i >= 0; i--) {
      const [obj, px, py, pz, vis] = savedPos[i];
      obj.position.set(px, py, pz);
      obj.visible = vis;
    }
    cleanupWarmProj();
    visualSync.syncAllVisuals(0.016);
    const prewarmDoneMs = performance.now() - prewarmStartMs;
    window.__ironreefBootTiming = {
      preloadMs: +preloadDoneMs.toFixed(1),
      prewarmMs: +prewarmDoneMs.toFixed(1),
      totalMs: +(performance.now() - bootStartMs).toFixed(1),
    };
  };

  visualSync.syncAllVisuals(0.016);
  await runGameplayShaderPrewarm();
  if (renderer?.debug) {
    renderer.debug.checkShaderErrors = urlParams.get('debug_shaders') === '1';
  }

  assetLoader.setBootComplete(true);
  // Warm Tier-1 vista props (Carrier IX + reef outcrops + sponge rubble) quietly post-boot at low priority
  if (typeof setTimeout === 'function') {
    setTimeout(() => { void assetLoader.streamBiomeAssetsForDepth?.(40, currentOperationId); }, 1500);
  }

  // Deferred URL room host/join right before starting animate() so heartbeats & client_input start immediately!
  if (urlRoom && urlRole === 'host') {
    bootOverlay?.setProgress(0.98, 'SYNCING SQUAD LINK');
    const res = await netcode.hostRoom({
      roomCode: urlRoom,
      mode: urlMode,
      wingmanMode: userWingmanMode,
      seed: 1337,
      frameId: 'breaker',
      playerName: 'YOU · PELAGIC-01',
    });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({
      mode: urlMode,
      operationId: currentOperationId,
      wingmanMode: userWingmanMode,
      seed: 1337,
      roomCode: res.roomCode,
      skipSyncChunks: false,
    });
    netcode.syncRoomConfig({ mode: urlMode, operationId: currentOperationId, wingmanMode: userWingmanMode, seed: 1337 });
    inTitleMode = false;
    ui.setScreen('PLAYING');
    ui.flashContextualPrompt(`ROOM ${res.roomCode} HOST`, 3000);
  } else if (urlRoom && (urlRole === 'join' || !urlRole)) {
    // Support 1-click shared Invite Links (?room=XXXX&mode=...&op=...) without wiping mid-dive catch-up
    bootOverlay?.setProgress(0.98, 'SYNCING SQUAD LINK');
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
        wingmanMode: res.wingmanMode || netcode.wingmanMode || userWingmanMode,
        seed: res.seed || 1337,
        roomCode: res.roomCode,
        skipSyncChunks: false,
      });
      netcode.applyPendingCatchup();
      inTitleMode = false;
      ui.setScreen('PLAYING');
      ui.flashContextualPrompt(`ROOM ${res.roomCode} SYNC`, 3000);
    } else {
      inTitleMode = true;
      ui.setScreen('ONLINE');
      ui.flashContextualPrompt(`ROOM ${urlRoom} READY`, 2400);
    }
  }

  hitchTracker.reset();
  hitchTracker.markBootComplete(performance.now() - bootStartMs);
  bootOverlay?.setProgress(1.0, 'READY');
  bootOverlay?.hide();
  // Reset frame clock right before first live RAF so boot duration is never logged as frame-1 hitch!
  lastFrameStamp = performance.now();
  requestAnimationFrame(animate);
  // Install auto-play / capture_all bridge ONLY after boot & shader pre-warm finish so motion_frame_0..5 start in live 3P!
  qaBridge.installBrowserPlayBridge?.();
}

boot();
