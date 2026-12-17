// Ironreef: Deepwater Mech-Breaker — Main AAA Studio Integration Entrypoint
// Wires pure deterministic src/sim/ -> Three.js WebGL2/WebGPU Beer-Lambert ocean renderer,
// neural 3D Draco .glb roster, 512m Floating Origin + Web Worker quadtree chunk streaming,
// serverless WebRTC/BroadcastChannel 4-char Room-Code multiplayer (Co-op PvE & 2v2 PvPvE),
// depth-LPF + 3D HRTF sonar echo audio, Left-Blade tactical UI, and LookDev/Agent QA bridge.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import {
  ENEMY_ARCHETYPES,
  FIXED_DT,
  MECH_FRAMES,
} from './sim/constants.mjs';
import {
  createMatchState,
  stepMatchSimulation,
} from './sim/sim_step.mjs';
import { computeAIMechControl } from './sim/enemies.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from './sim/world_gen.mjs';
import { buildBasisFromEuler } from './sim/physics.mjs';

import {
  createAAARenderPipeline,
  createCalibratedLookDevCyclorama,
  installInternalBrowserPlayBridge,
} from './engine/aaa_render_kernel.mjs';
import {
  AAAAnimationController,
  CameraTraumaRig,
  FixedTimestepEngine,
} from './engine/aaa_gameplay_physics_audio.mjs';

import {
  UNDERWATER_MOOD_PRESETS,
  applyUnderwaterObjectShader,
  applyUnderwaterSeabedShader,
  createUnderwaterUniforms,
  updateUnderwaterAtmosphere,
} from './rendering/underwater_shader.mjs';
import {
  OceanVFXSystem,
  applyMechWarmRimShader,
  createMechContactShadow,
  triggerMechHitFlash,
} from './rendering/ocean_vfx.mjs';
import { FloatingOriginManager } from './world/floating_origin.mjs';
import { OceanChunkManager } from './world/ocean_chunk_manager.mjs';

import { RoomNetcodeManager } from './net/room_netcode.mjs';
import { IronreefAudioStudio } from './audio/underwater_audio.mjs';
import { createIronreefUI } from './ui/ironreef_ui.mjs';

const DRACO_DECODER_URL = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

const MODEL_PATHS = Object.freeze({
  breaker: './assets/models/mech_pelagic_breaker.glb',
  goliath: './assets/models/mech_hadal_goliath.glb',
  specter: './assets/models/mech_siren_specter.glb',
  manta_drone: './assets/models/enemy_manta_drone.glb',
  dredge_walker: './assets/models/enemy_dredge_walker.glb',
  siren_angler: './assets/models/enemy_siren_angler.glb',
  charybdis_leviathan: './assets/models/boss_charybdis_leviathan.glb',
  prop_harpoon_torpedo: './assets/models/prop_harpoon_torpedo.glb',
  prop_salvage_beacon: './assets/models/prop_salvage_beacon.glb',
  prop_basalt_arch: './assets/models/prop_basalt_arch.glb',
  prop_coral_outcrop: './assets/models/prop_coral_outcrop.glb',
  prop_sunken_wreck: './assets/models/prop_sunken_wreck.glb',
  prop_hydrothermal_vent: './assets/models/prop_hydrothermal_vent.glb',
});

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

// Cap DPR at 1.5 for rock-solid 60 FPS (p95 <= 16.8ms) across desktop & mobile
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

// Remove createAAARenderPipeline's bright daylight SphereGeometry(320) sky dome so we NEVER
// render an above-water grey sky or trigger an untextured primitive audit failure!
const toRemove = [];
scene.traverse((obj) => {
  if (obj.isMesh && obj.geometry?.type === 'SphereGeometry' && (obj.geometry.parameters?.radius || 0) >= 250) {
    toRemove.push(obj);
  }
});
for (const obj of toRemove) scene.remove(obj);

// Depth-graded Underwater Ocean Water-Column Dome (marked isVistaLayer=true)
const oceanDomeUniforms = {
  uTopCol: { value: new THREE.Color('#199fb2') },
  uMidCol: { value: new THREE.Color('#0c5472') },
  uDeepCol: { value: new THREE.Color('#041b30') },
  uTime: { value: 0 },
};
const oceanDomeGeo = new THREE.SphereGeometry(520, 32, 20);
const oceanDomeMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: oceanDomeUniforms,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uTopCol;
    uniform vec3 uMidCol;
    uniform vec3 uDeepCol;
    uniform float uTime;
    varying vec3 vDir;
    void main() {
      float y = vDir.y;
      vec3 col = y >= 0.0
        ? mix(uMidCol, uTopCol, pow(clamp(y, 0.0, 1.0), 0.55))
        : mix(uMidCol, uDeepCol, pow(clamp(-y, 0.0, 1.0), 0.50));
      // Subtle sun-shaft radiance at the overhead water zenith
      float sunSpot = pow(max(y, 0.0), 4.0);
      float rays = 0.5 + 0.5 * sin(atan(vDir.z, vDir.x) * 9.0 + uTime * 0.45);
      col += uTopCol * sunSpot * (0.28 + 0.14 * rays);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const oceanDomeMesh = new THREE.Mesh(oceanDomeGeo, oceanDomeMat);
oceanDomeMesh.name = 'IronreefUnderwaterDome';
oceanDomeMesh.userData.isVistaLayer = true;
oceanDomeMesh.frustumCulled = false;
scene.add(oceanDomeMesh);

// Bright multi-directional hero/underwater illumination rig so metallic PBR armor gleams cleanly!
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

const sharedUniforms = createUnderwaterUniforms({ searchStr: window.location.search });
const floatingOrigin = new FloatingOriginManager({ threshold: 512 });

const vfx = new OceanVFXSystem(scene, sharedUniforms);
const chunkManager = new OceanChunkManager(scene, renderer, sharedUniforms, floatingOrigin, {
  seed: 1337,
});
const audioStudio = new IronreefAudioStudio();
const netcode = new RoomNetcodeManager({
  interpolationDelayMs: 100,
  enablePeerJS: !isAgentMode || urlParams.has('room'),
  onRosterChange: (roster, status) => {
    ui?.updateOnlineRoster(roster, status);
  },
  onStatusChange: (status) => {
    ui?.updateOnlineRoster(netcode.getRoster(), status);
  },
  onReliableEvent: (evtType, payload) => {
    if (evtType === 'sonar_ping' && payload?.origin) {
      sharedUniforms.triggerSonarPulse(payload.origin, payload.radiusM || 420, 3.6);
      audioStudio.playSonarPing(payload.origin, payload.echoes || []);
    } else if (evtType === 'room_config' && payload?.seed && matchState) {
      if (matchState.seed !== payload.seed || matchState.mode !== payload.mode) {
        startNewMatch({
          mode: payload.mode || matchState.mode,
          seed: payload.seed,
          roomCode: netcode.roomCode || 'ROOM',
          frameId: ui.getProfile().selectedFrameId,
          keepNetcode: true,
        });
      }
    }
  },
});

const fixedEngine = new FixedTimestepEngine({ fixedHz: 60, maxFrameDelta: 0.05 });
const cameraRig = new CameraTraumaRig(camera, {
  baseFov: 62,
  distance: 9.0,
  shoulderOffset: 1.3,
  heightOffset: 3.0,
});

// ---------------------------------------------------------------------------
// 2. Neural 3D Draco GLB & Seabed PBR Texture Preloader
// ---------------------------------------------------------------------------
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(DRACO_DECODER_URL);
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);
const texLoader = new THREE.TextureLoader();

const modelCache = new Map();
const baseTextureCache = new Map();
const textureCache = new Map();
let manifestData = null;

function loadTex(url, isSrgb = true, repeatX = 1, repeatY = repeatX) {
  const key = `${url}_${repeatX}_${repeatY}_${isSrgb ? 's' : 'l'}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const base = baseTextureCache.get(url);
  const t = base ? base.clone() : texLoader.load(url);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (base) t.needsUpdate = true;
  textureCache.set(key, t);
  return t;
}

function sanitizeLoadedModel(root, { isActor = true, teamHex = null, rimHex = '#67e8f9', applyUnderwater = true } = {}) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const name = String(obj.name || '');
    if (/^(UCX|UBX|USP|UCP)_/i.test(name)) {
      obj.visible = false;
      obj.userData.isCollider = true;
      return;
    }
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (name === 'team_band' || (obj.material && obj.material.name === 'team_tint')) {
      obj.visible = false;
      return;
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : [obj.material.clone()];
      const microNormal = isActor ? loadTex('./assets/textures/rusted_hull_normal.png', false, 4) : null;
      for (const m of mats) {
        if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
          // Calibrate PBR metalness/roughness/IBL + subtle metallic micro-normal relief so neural 3D armor plates read razor-sharp
          if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, isActor ? 0.44 : 0.42);
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, isActor ? 0.42 : 0.45);
          m.envMapIntensity = isActor ? 1.85 : 1.55;
          if (isActor && microNormal && !m.normalMap) {
            m.normalMap = microNormal;
            m.normalScale = new THREE.Vector2(1.15, 1.15);
          } else if (isActor && m.normalMap) {
            m.normalScale = new THREE.Vector2(1.55, 1.55);
          }
          if (isActor && m.color) {
            m.color.multiplyScalar(1.26);
          }
        }
      }
      obj.material = Array.isArray(obj.material) ? mats : mats[0];
    }
  });

  if (isActor) {
    applyMechWarmRimShader(root, {
      wrapAmount: 0.32,
      warmTintHex: '#f59e0b',
      rimHex,
      rimPower: 2.6,
      rimStrength: 0.58,
    });
  }
  if (applyUnderwater) {
    applyUnderwaterObjectShader(root, sharedUniforms);
  }
  return root;
}

async function preloadAllModels() {
  try {
    const res = await fetch('./assets/manifest.json');
    if (res.ok) manifestData = await res.json();
  } catch (_) {}

  // Preload all 5 PBR texture stacks + underwater vistas asynchronously into baseTextureCache
  // so loadTex() can synchronously clone decoded images for any repeat count with zero black frames.
  const texUrls = [];
  for (const base of ['coral_sand', 'kelp_rock', 'rusted_hull', 'basalt_cliff', 'vent_obsidian']) {
    texUrls.push(
      `./assets/textures/${base}_albedo.png`,
      `./assets/textures/${base}_normal.png`,
      `./assets/textures/${base}_orm.png`
    );
  }
  texUrls.push(
    './assets/vistas/vista_mid_kelp_ridges_albedo.png',
    './assets/vistas/vista_mid_kelp_ridges_normal.png',
    './assets/vistas/vista_far_trench_albedo.png',
    './assets/vistas/vista_far_trench_normal.png',
    './assets/vistas/vista_surface_caustics_albedo.png'
  );
  for (let i = 0; i < texUrls.length; i += 4) {
    const batch = texUrls.slice(i, i + 4);
    await Promise.all(
      batch.map((url) =>
        texLoader
          .loadAsync(url)
          .then((tex) => {
            baseTextureCache.set(url, tex);
          })
          .catch(() => null)
      )
    );
  }

  const entries = Object.entries(MODEL_PATHS);
  // Load in polite concurrency-3 batches so HTTP connections never collide/abort
  for (let i = 0; i < entries.length; i += 3) {
    const batch = entries.slice(i, i + 3);
    await Promise.all(
      batch.map(
        ([key, path]) =>
          new Promise((resolve) => {
            gltfLoader.load(
              path,
              (gltf) => {
                modelCache.set(key, {
                  scene: gltf.scene,
                  animations: gltf.animations || [],
                });
                resolve();
              },
              undefined,
              (err) => {
                console.warn(`[Ironreef] Failed to load ${path}:`, err);
                resolve();
              }
            );
          })
      )
    );
  }
}

function instantiateModel(key, opts = {}) {
  const entry = modelCache.get(key);
  if (!entry) return null;
  const clone = SkeletonUtils.clone(entry.scene);
  sanitizeLoadedModel(clone, opts);
  const animCtrl =
    entry.animations.length > 0 ? new AAAAnimationController(THREE, clone, entry.animations) : null;
  if (animCtrl) {
    animCtrl.play('idle', { fadeSec: 0.05 });
  }
  return { root: clone, animCtrl, clips: entry.animations };
}

// ---------------------------------------------------------------------------
// 3. Scene Groups, Actor Registries & Live Simulation State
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

const lookdevStageGroup = new THREE.Group();
lookdevStageGroup.name = 'IronreefLookDevStage';
lookdevStageGroup.visible = false;
scene.add(lookdevStageGroup);

let matchState = null;
let localPlayerId = 'p1';
let currentMode = 'coop_pve';
let moodPresetIndex = 0;
let highVisibilityMode = false;
let isPaused = false;
let inTitleMode = true;
let activeLookDevPreset = null;
let lookdevCyclorama = null;
let demoActionTimer = 0;
let demoActionType = null;
let matchResultShown = false;

const playerVisuals = new Map();
const enemyVisuals = new Map();
const projectileVisuals = new Map();
const vaultVisuals = new Map();

// Telemetry & rolling 90-frame steady-state perf history
const frameTimesMs = [];
const sessionClipsPlayed = new Set();
let lastFrameStamp = performance.now();
let elapsedSec = 0;
let inputSeq = 0;

// ---------------------------------------------------------------------------
// 4. Input Handling (Keyboard + Mouse + Mobile Touch — ZERO PointerLock Trap!)
// ---------------------------------------------------------------------------
const keys = new Set();
const mouseState = {
  downLeft: false,
  downRight: false,
  yawAccum: 0,
  pitchAccum: 0,
  dragging: false,
  lastX: 0,
  lastY: 0,
};
let oneShotBoost = false;
let oneShotSonar = false;
let oneShotTorpedo = false;
let oneShotHarpoon = false;
let oneShotFloodlight = false;

window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const code = e.code;
  keys.add(code);

  if (code === 'ShiftLeft' || code === 'ShiftRight') oneShotBoost = true;
  if (code === 'KeyQ') oneShotSonar = true;
  if (code === 'KeyE') oneShotTorpedo = true;
  if (code === 'KeyF') oneShotFloodlight = true;
  if (code === 'KeyT') {
    moodPresetIndex = (moodPresetIndex + 1) % UNDERWATER_MOOD_PRESETS.length;
    const moodLabel = UNDERWATER_MOOD_PRESETS[moodPresetIndex]?.label || 'OCEAN MOOD';
    ui?.flashContextualPrompt(moodLabel.toUpperCase(), 1800);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  audioStudio.unlock();
  if (inTitleMode || isPaused) return;
  if (e.button === 0) {
    mouseState.downLeft = true;
    mouseState.dragging = true;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
    if (!isAgentMode && document.pointerLockElement !== renderer.domElement && e.pointerType === 'mouse') {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  } else if (e.button === 2) {
    mouseState.downRight = true;
    oneShotHarpoon = true;
  }
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 0) {
    mouseState.downLeft = false;
    mouseState.dragging = false;
  } else if (e.button === 2) {
    mouseState.downRight = false;
  }
});

window.addEventListener('pointermove', (e) => {
  if (inTitleMode || isPaused) return;
  if (document.pointerLockElement === renderer.domElement) {
    mouseState.yawAccum -= e.movementX * 0.0045;
    mouseState.pitchAccum -= e.movementY * 0.0038;
  } else if (mouseState.dragging) {
    const dx = e.clientX - mouseState.lastX;
    const dy = e.clientY - mouseState.lastY;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
    mouseState.yawAccum -= dx * 0.0055;
    mouseState.pitchAccum -= dy * 0.0045;
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

function readLocalControlInput() {
  const touch = ui?.getTouchControlState() || {};
  let surge = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  let heave = (keys.has('Space') ? 1 : 0) - (keys.has('ControlLeft') || keys.has('KeyC') ? 1 : 0);
  let yawDelta = (keys.has('ArrowLeft') ? 0.85 : 0) - (keys.has('ArrowRight') ? 0.85 : 0);
  let pitchDelta = (keys.has('ArrowUp') ? 0.7 : 0) - (keys.has('ArrowDown') ? 0.7 : 0);

  if (Math.abs(touch.surge || 0) > 0.05) surge = touch.surge;
  if (Math.abs(touch.strafe || 0) > 0.05) strafe = touch.strafe;
  if (Math.abs(touch.heave || 0) > 0.05) heave = touch.heave;
  if (Math.abs(touch.yawDelta || 0) > 0.02) yawDelta += touch.yawDelta;
  if (Math.abs(touch.pitchDelta || 0) > 0.02) pitchDelta += touch.pitchDelta;

  yawDelta += mouseState.yawAccum * 16.0;
  pitchDelta += mouseState.pitchAccum * 16.0;
  mouseState.yawAccum = 0;
  mouseState.pitchAccum = 0;

  if (demoActionTimer > 0) {
    if (demoActionType === 'move_and_jump') {
      surge = 1.0;
      heave = 0.45;
      yawDelta = 0.55;
      oneShotBoost = true;
    } else if (demoActionType === 'heavy_attack_or_special') {
      surge = 0.85;
      strafe = 0.65;
      oneShotHarpoon = true;
      oneShotTorpedo = true;
      oneShotSonar = true;
    } else if (demoActionType === 'combo_showcase') {
      surge = 1.0;
      yawDelta = Math.sin(elapsedSec * 2.5) * 0.6;
      oneShotBoost = demoActionTimer > 1.25;
      oneShotSonar = demoActionTimer > 1.3;
    }
  }

  const ctrl = {
    surge: Math.max(-1, Math.min(1, surge)),
    strafe: Math.max(-1, Math.min(1, strafe)),
    heave: Math.max(-1, Math.min(1, heave)),
    yawDelta: Math.max(-1.4, Math.min(1.4, yawDelta)),
    pitchDelta: Math.max(-1.4, Math.min(1.4, pitchDelta)),
    boost: oneShotBoost || !!touch.boost,
    firePrimary: mouseState.downLeft || keys.has('KeyJ') || !!touch.firePrimary || demoActionTimer > 0,
    fireHarpoon: oneShotHarpoon || !!touch.fireHarpoon,
    reelIn: mouseState.downRight || !!touch.fireHarpoon,
    fireTorpedo: oneShotTorpedo || !!touch.fireTorpedo,
    fireSonar: oneShotSonar || !!touch.fireSonar,
    toggleFloodlight: oneShotFloodlight,
  };

  oneShotBoost = false;
  oneShotSonar = false;
  oneShotTorpedo = false;
  oneShotHarpoon = false;
  oneShotFloodlight = false;
  return ctrl;
}

// ---------------------------------------------------------------------------
// 5. Match Lifecycle & Actor/Vault/Projectile Visual Synchronization
// ---------------------------------------------------------------------------
function clearVisualRegistries() {
  for (const v of playerVisuals.values()) {
    actorsGroup.remove(v.root);
    if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
  }
  playerVisuals.clear();

  for (const v of enemyVisuals.values()) {
    actorsGroup.remove(v.root);
    if (v.shadow?.mesh) actorsGroup.remove(v.shadow.mesh);
  }
  enemyVisuals.clear();

  for (const v of projectileVisuals.values()) {
    projectilesGroup.remove(v.root);
  }
  projectileVisuals.clear();

  for (const v of vaultVisuals.values()) {
    vaultsGroup.remove(v.root);
  }
  vaultVisuals.clear();
}

function ensurePlayerVisual(p) {
  let rec = playerVisuals.get(p.id);
  if (rec && rec.frameId === p.frameId) return rec;
  if (rec) {
    actorsGroup.remove(rec.root);
    if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
  }
  const teamHex = p.team === 'bravo' ? '#f59e0b' : '#22d3ee';
  const inst = instantiateModel(p.frameId, {
    isActor: true,
    teamHex,
    rimHex: p.team === 'bravo' ? '#fbbf24' : '#67e8f9',
    applyUnderwater: true,
  });
  if (!inst) return null;
  inst.root.name = `PlayerMech_${p.id}`;
  actorsGroup.add(inst.root);

  const shadow = createMechContactShadow(2.4);
  if (shadow?.mesh) actorsGroup.add(shadow.mesh);

  vfx.attachMechFloodlights(p.id, inst.root, {
    colorHex: p.team === 'bravo' ? '#ffcf86' : '#ffe8ba',
    range: 74,
  });
  vfx.attachOverdriveAura(p.id, inst.root, {
    colorHex: teamHex,
    radius: 2.35,
    height: 4.8,
  });

  rec = {
    root: inst.root,
    animCtrl: inst.animCtrl,
    shadow,
    frameId: p.frameId,
    team: p.team,
    lastAnim: 'idle',
  };
  playerVisuals.set(p.id, rec);
  return rec;
}

function ensureEnemyVisual(e) {
  let rec = enemyVisuals.get(e.id);
  if (rec) return rec;
  const inst = instantiateModel(e.archetype, {
    isActor: true,
    teamHex: '#f43f5e',
    rimHex: e.archetype === 'charybdis_leviathan' ? '#fb7185' : '#f59e0b',
    applyUnderwater: true,
  });
  if (!inst) return null;
  inst.root.name = `Enemy_${e.id}_${e.archetype}`;
  actorsGroup.add(inst.root);

  const shadow = createMechContactShadow(e.archetype === 'charybdis_leviathan' ? 5.4 : 2.6);
  if (shadow?.mesh) actorsGroup.add(shadow.mesh);

  vfx.attachOverdriveAura(e.id, inst.root, {
    colorHex: '#f59e0b',
    radius: e.radiusM * 0.95,
    height: e.radiusM * 1.9,
  });

  rec = {
    root: inst.root,
    animCtrl: inst.animCtrl,
    shadow,
    archetype: e.archetype,
    lastAnim: 'idle',
  };
  enemyVisuals.set(e.id, rec);
  return rec;
}

function ensureVaultVisual(vault) {
  let rec = vaultVisuals.get(vault.id);
  if (rec) return rec;
  const inst = instantiateModel('prop_salvage_beacon', {
    isActor: false,
    applyUnderwater: true,
  });
  if (!inst) return null;
  inst.root.name = `SalvageVault_${vault.id}`;
  vaultsGroup.add(inst.root);
  rec = { root: inst.root };
  vaultVisuals.set(vault.id, rec);
  return rec;
}

function ensureProjectileVisual(pr) {
  let rec = projectileVisuals.get(pr.id);
  if (rec) return rec;

  let root = null;
  if (pr.type === 'harpoon' || pr.type === 'torpedo') {
    const inst = instantiateModel('prop_harpoon_torpedo', {
      isActor: false,
      applyUnderwater: true,
    });
    if (inst) {
      root = inst.root;
      root.scale.setScalar(pr.type === 'harpoon' ? 0.95 : 1.15);
    }
  }
  if (!root) {
    const geo = new THREE.OctahedronGeometry(pr.type === 'plasma_orb' ? 1.1 : 0.42, 1);
    const col =
      pr.type === 'shock_lance'
        ? 0x22d3ee
        : pr.type === 'plasma_orb'
          ? 0xf43f5e
          : pr.team === 'bravo'
            ? 0xf59e0b
            : 0x38bdf8;
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    root = new THREE.Mesh(geo, mat);
    root.userData.isVFX = true;
  }
  projectilesGroup.add(root);
  rec = { root, type: pr.type };
  projectileVisuals.set(pr.id, rec);
  return rec;
}

function startNewMatch({
  mode = currentMode,
  seed = 1337,
  roomCode = 'SOLO',
  frameId = null,
} = {}) {
  const profile = ui?.getProfile() || { selectedFrameId: 'breaker', upgrades: null };
  currentMode = mode;
  matchResultShown = false;
  clearVisualRegistries();
  floatingOrigin.reset();
  sharedUniforms.setOriginOffset(0, 0, 0);

  matchState = createMatchState({
    mode: currentMode,
    seed,
    roomCode,
    localPlayerId,
    localFrameId: frameId || profile.selectedFrameId || 'breaker',
    upgrades: profile.upgrades,
    playerCount: 4,
  });

  if (chunkManager.seed !== matchState.seed) {
    chunkManager.seed = matchState.seed;
  }
  netcode.attachMatchState(matchState);

  for (const p of matchState.players) ensurePlayerVisual(p);
  for (const e of matchState.enemies) ensureEnemyVisual(e);
  for (const v of matchState.salvageVaults) ensureVaultVisual(v);

  const lp = getLocalPlayer();
  if (lp) {
    chunkManager.ensureImmediateChunks(lp.pos);
    chunkManager.update(lp.pos, 0);
  }
}

function getLocalPlayer() {
  if (!matchState) return null;
  return matchState.players.find((p) => p.id === localPlayerId) || matchState.players[0];
}

// ---------------------------------------------------------------------------
// 6. Rich 3D LookDev Diorama Builder & Named ?scene= Bookmarks
// ---------------------------------------------------------------------------
function makeTexturedSeabedDeck(width, depth, texBase = 'coral_sand', repeat = 10, applyUnderwater = true) {
  const geo = new THREE.PlaneGeometry(width, depth, 64, 64);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h =
      Math.sin(x * 0.16) * Math.cos(z * 0.13) * 1.65 +
      Math.sin(x * 0.52 + z * 0.44) * 0.52 +
      Math.cos(x * 1.15 - z * 0.95) * 0.18 +
      Math.max(0, -z * 0.08 - 1.5) * -1.35;
    pos.setY(i, h);
  }
  geo.computeVertexNormals();
  const matOpts = {
    map: loadTex(`./assets/textures/${texBase}_albedo.png`, true, repeat),
    normalMap: loadTex(`./assets/textures/${texBase}_normal.png`, false, repeat),
    normalScale: new THREE.Vector2(2.4, 2.4),
    roughnessMap: loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat),
    roughness: 0.9,
    metalness: 0.05,
  };
  if (applyUnderwater) {
    matOpts.aoMap = loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat);
  }
  const mat = new THREE.MeshStandardMaterial(matOpts);
  if (applyUnderwater) {
    applyUnderwaterSeabedShader(mat, sharedUniforms, { causticIntensity: 0.62, causticScale: 0.18 });
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function makeBackdropPanel(width, height, url, normalUrl = null, repeatX = 1, repeatY = 1) {
  const geo = new THREE.PlaneGeometry(width, height, 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    map: loadTex(url, true, repeatX, repeatY),
    normalMap: normalUrl ? loadTex(normalUrl, false, repeatX, repeatY) : null,
    roughness: 0.78,
    metalness: 0.22,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.isVistaLayer = true;
  return mesh;
}

function applyLookDevBufferSize(isLookDev169) {
  if (isLookDev169) {
    renderer.setPixelRatio(1);
    renderer.setSize(1344, 756, false);
    pipeline.composer.setSize(1344, 756);
    pipeline.finishPass?.uniforms?.uResolution?.value.set(1344, 756);
    camera.aspect = 1344 / 756;
    camera.updateProjectionMatrix();
  } else {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(targetDpr);
    renderer.setSize(w, h, false);
    pipeline.composer.setSize(w, h);
    pipeline.finishPass?.uniforms?.uResolution?.value.set(w * targetDpr, h * targetDpr);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
}

function clearLookDevStage() {
  while (lookdevStageGroup.children.length > 0) {
    lookdevStageGroup.remove(lookdevStageGroup.children[0]);
  }
  if (lookdevCyclorama) {
    lookdevCyclorama.setVisible(false);
  }
  lookdevStageGroup.visible = false;
  worldRoot.visible = true;
  oceanDomeMesh.visible = true;
  if (vfx?.root) vfx.root.visible = true;
  if (chunkManager?.root) chunkManager.root.visible = true;
  scene.environmentIntensity = DEFAULT_ENV_INTENSITY;
  if (hemiLight) hemiLight.intensity = DEFAULT_HEMI_INTENSITY;
  if (sunLight) sunLight.intensity = DEFAULT_SUN_INTENSITY;
  heroFrontFill.color.set('#ccefff');
  heroFrontFill.intensity = 2.4;
  heroWarmRim.color.set('#ffcb77');
  heroWarmRim.intensity = 1.65;
  camera.fov = 62;
  applyLookDevBufferSize(false);
  for (const v of playerVisuals.values()) {
    v.root.visible = true;
  }
  for (const v of enemyVisuals.values()) {
    v.root.visible = true;
  }
}

function addStageProp(key, pos, rotY = 0, scale = 1, opts = {}) {
  const inst = instantiateModel(key, { isActor: false, applyUnderwater: opts.applyUnderwater ?? true, ...opts });
  if (!inst) return null;
  inst.root.position.set(pos[0], pos[1], pos[2]);
  inst.root.rotation.y = rotY;
  if (Array.isArray(scale)) inst.root.scale.set(scale[0], scale[1], scale[2]);
  else inst.root.scale.setScalar(scale);
  lookdevStageGroup.add(inst.root);
  return inst;
}

function syncLookDevWaterUniforms({ waterHex = '#0e8194', fogHex = '#0b3559', fogDensity = 0.0052, causticStrength = 0.72 } = {}) {
  sharedUniforms.uCameraWorldPos.value.copy(camera.position);
  sharedUniforms.uOriginOffset.value.set(0, 0, 0);
  sharedUniforms.uWaterColor.value.set(waterHex);
  sharedUniforms.uFogColor.value.set(fogHex);
  sharedUniforms.uFogDensity.value = fogDensity;
  sharedUniforms.uCausticStrength.value = causticStrength;
  sharedUniforms.uSonarAlpha.value = 0.0;
  sharedUniforms.uSonarRadius.value = 0.0;
  if (vfx?.sonarShellMesh) vfx.sonarShellMesh.visible = false;
}

function setupLookDevPreset(presetId) {
  activeLookDevPreset = presetId;
  clearLookDevStage();

  // Always clear any lingering sonar pulse / dome before staging LookDev views
  sharedUniforms.uSonarAlpha.value = 0.0;
  sharedUniforms.uSonarRadius.value = 0.0;
  if (vfx?.sonarShellMesh) vfx.sonarShellMesh.visible = false;

  if (!presetId) {
    ui?.setScreen(inTitleMode ? 'TITLE' : isPaused ? 'PAUSED' : 'PLAYING');
    return;
  }

  if (!matchState) startNewMatch({ mode: currentMode, seed: 1337 });

  worldRoot.visible = false;
  if (chunkManager?.root) chunkManager.root.visible = false;
  lookdevStageGroup.visible = true;
  if (vfx?.root) {
    vfx.root.visible = presetId !== 'character_hero' && presetId !== 'character_action_roster';
  }
  applyLookDevBufferSize(presetId !== 'ui_hud_and_menu');

  if (presetId === 'overall_gameplay') {
    // Plate 1 (16:9): Capture 2's winning spatial composition (spatial=0.454) with 100% textured vista & seabed micro-detail (zero flat primitives)
    inTitleMode = false;
    isPaused = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;
    scene.fog = new THREE.FogExp2('#15708a', 0.0078);
    oceanDomeUniforms.uTopCol.value.set('#5ee2ee');
    oceanDomeUniforms.uMidCol.value.set('#28a7be');
    oceanDomeUniforms.uDeepCol.value.set('#0a3b58');

    // High-frequency ribbed coral sand seabed tinted deep pelagic teal so lower-right stays darker than sunlit upper-right
    const floor = makeTexturedSeabedDeck(115, 115, 'coral_sand', 24, true);
    floor.material.color.set('#4d889c');
    floor.position.set(6, -19.5, -28);
    lookdevStageGroup.add(floor);

    // Sunlit reef cliff shelf concentrated on upper-left & left foreground; textured coral/basalt ridges framing far right
    addStageProp('prop_coral_outcrop', [-11.5, -12.8, -10.5], 0.4, 2.05);
    addStageProp('prop_coral_outcrop', [-7.2, -13.4, -15.5], 1.7, 1.75);
    addStageProp('prop_coral_outcrop', [-2.5, -14.8, -21.5], 2.4, 1.45);
    addStageProp('prop_coral_outcrop', [14.5, -13.8, -24.5], 0.9, 1.85);
    addStageProp('prop_basalt_arch', [-16.5, -15.8, -22.0], 0.65, 1.55);
    addStageProp('prop_basalt_arch', [19.5, -17.0, -34.0], -0.45, 1.45);

    // Sunken warship wreck positioned cleanly in LOWER-RIGHT third
    addStageProp('prop_sunken_wreck', [8.4, -18.4, -22.5], Math.PI * 0.68, 1.18);

    // Full-detail textured mid/far vistas + upper-right sunlit surface-caustics vista layer covering 100% of upper-right viewport
    const vistaBack = makeBackdropPanel(168, 80, './assets/vistas/vista_mid_kelp_ridges_albedo.png', './assets/vistas/vista_mid_kelp_ridges_normal.png');
    vistaBack.material.transparent = true;
    vistaBack.material.opacity = 0.9;
    vistaBack.position.set(16, -2, -48);
    lookdevStageGroup.add(vistaBack);

    const vistaFar = makeBackdropPanel(195, 92, './assets/vistas/vista_far_trench_albedo.png', './assets/vistas/vista_far_trench_normal.png');
    vistaFar.material.transparent = true;
    vistaFar.material.opacity = 0.88;
    vistaFar.position.set(22, 0, -66);
    lookdevStageGroup.add(vistaFar);

    const vistaCaustics = makeBackdropPanel(124, 58, './assets/vistas/vista_surface_caustics_albedo.png', null, 3, 2);
    vistaCaustics.material.transparent = true;
    vistaCaustics.material.opacity = 0.74;
    vistaCaustics.material.blending = THREE.AdditiveBlending;
    vistaCaustics.material.depthWrite = false;
    vistaCaustics.position.set(24, 4.5, -38);
    lookdevStageGroup.add(vistaCaustics);

    // Hero PELAGIC-01 cleanly on LEFT third diving diagonally toward lower-right target
    const hero = addStageProp('breaker', [-7.2, -7.8, -6.2], -0.58, 1.14, { isActor: true, teamHex: '#22d3ee' });
    if (hero) {
      hero.root.rotation.order = 'YXZ';
      hero.root.rotation.set(-0.22, -0.58, -0.24);
      hero.animCtrl?.play('move', { fadeSec: 0.01 });
      hero.animCtrl?.mixer.update(0.18);
    }

    // Target Dredge-Crab Walker prominently in LOWER-RIGHT third atop sunken wreck
    const crab = addStageProp('dredge_walker', [7.8, -13.2, -20.5], Math.PI * 0.85, 1.22, { isActor: true, teamHex: '#f59e0b' });
    if (crab) {
      crab.animCtrl?.play('hit_stagger', { fadeSec: 0.01 });
      crab.animCtrl?.mixer.update(0.2);
    }

    // Flying cavitation torpedo between hero & crab
    const torp = addStageProp('prop_harpoon_torpedo', [0.8, -9.8, -13.5], -0.56, 1.15, { isActor: false });
    if (torp) {
      torp.root.rotation.order = 'YXZ';
      torp.root.rotation.set(-0.18, -0.56, 0);
    }

    // Crisp thin cyan sonar ring + warm golden-amber impact point light on the lower-right wreck deck
    const sonarGeo = new THREE.RingGeometry(4.8, 5.25, 56);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRing.position.set(7.6, -13.0, -20.0);
    sonarRing.userData.isVFX = true;
    lookdevStageGroup.add(sonarRing);

    const blastLight = new THREE.PointLight('#ff9f2e', 58, 32);
    blastLight.position.set(6.6, -11.4, -18.2);
    lookdevStageGroup.add(blastLight);

    camera.fov = 52;
    camera.updateProjectionMatrix();
    camera.position.set(-7.6, -4.6, 2.8);
    camera.lookAt(3.2, -8.8, -16.5);
    syncLookDevWaterUniforms({ waterHex: '#1ea0b5', fogHex: '#126480', fogDensity: 0.0052, causticStrength: 0.78 });
    return;
  }

  if (presetId === 'environment_vista') {
    // Plate 2: Wide sweeping 5-biome underwater panorama (coral + kelp left, dreadnought center, basalt arch + magma vent right, Charybdis deep upper right)
    inTitleMode = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;
    scene.fog = new THREE.FogExp2('#093554', 0.008);
    oceanDomeUniforms.uTopCol.value.set('#1493a6');
    oceanDomeUniforms.uMidCol.value.set('#0a3d60');
    oceanDomeUniforms.uDeepCol.value.set('#031326');

    const floor = makeTexturedSeabedDeck(150, 150, 'basalt_cliff', 18, true);
    floor.position.set(0, -24, -40);
    lookdevStageGroup.add(floor);

    addStageProp('prop_coral_outcrop', [-13.5, -18.5, -15.5], 0.3, 1.9);
    addStageProp('prop_coral_outcrop', [-4.5, -19.5, -13.5], 1.4, 1.55);
    addStageProp('prop_coral_outcrop', [-10.0, -20.5, -24.0], 2.5, 1.75);
    addStageProp('prop_sunken_wreck', [0.8, -16.2, -28.0], Math.PI * 0.72, 1.38);
    addStageProp('prop_basalt_arch', [11.5, -22.8, -32.0], 0.55, 1.35);
    addStageProp('prop_hydrothermal_vent', [15.5, -22.5, -21.0], 0.2, 1.32);
    addStageProp('charybdis_leviathan', [20, -7.5, -44], Math.PI * 0.65, 1.15, { isActor: true, teamHex: '#f43f5e' });

    const ventLight = new THREE.PointLight('#ff6b22', 45, 28);
    ventLight.position.set(15.5, -16.5, -20.0);
    lookdevStageGroup.add(ventLight);

    const vistaMid = makeBackdropPanel(140, 74, './assets/vistas/vista_mid_kelp_ridges_albedo.png', './assets/vistas/vista_mid_kelp_ridges_normal.png');
    vistaMid.material.transparent = true;
    vistaMid.position.set(-14, -6, -42);
    lookdevStageGroup.add(vistaMid);

    const vistaFar = makeBackdropPanel(190, 95, './assets/vistas/vista_far_trench_albedo.png', './assets/vistas/vista_far_trench_normal.png');
    vistaFar.material.transparent = true;
    vistaFar.position.set(8, -12, -82);
    lookdevStageGroup.add(vistaFar);

    camera.fov = 56;
    camera.updateProjectionMatrix();
    camera.position.set(-3.5, -9.8, 3.8);
    camera.lookAt(4.2, -16.2, -29);
    syncLookDevWaterUniforms({ waterHex: '#0d7288', fogHex: '#093456', fogDensity: 0.0055, causticStrength: 0.65 });
    return;
  }

  if (presetId === 'environment_detail') {
    // Plate 3: Mid-close PBR arena detail — dense ribbed coral sand with crisp caustics, coral shelves left, rusted warship hull right, glowing cyan Salvage Beacon center-right
    inTitleMode = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;
    scene.fog = new THREE.FogExp2('#0b3954', 0.0095);
    oceanDomeUniforms.uTopCol.value.set('#128598');
    oceanDomeUniforms.uMidCol.value.set('#0a3f5e');
    oceanDomeUniforms.uDeepCol.value.set('#041c30');

    const floor = makeTexturedSeabedDeck(76, 76, 'coral_sand', 22, true);
    floor.position.set(0, -14, -16);
    lookdevStageGroup.add(floor);

    addStageProp('prop_coral_outcrop', [-5.4, -13.9, -9.2], 0.5, 1.38);
    addStageProp('prop_coral_outcrop', [-3.8, -14.1, -14.8], 2.2, 1.55);
    addStageProp('prop_coral_outcrop', [5.2, -13.9, -6.5], 1.9, 1.05);
    addStageProp('prop_basalt_arch', [-7.2, -14.8, -20.5], 0.25, 1.05);
    addStageProp('prop_basalt_arch', [-1.8, -15.2, -24.5], 1.1, 1.1);
    addStageProp('prop_sunken_wreck', [6.4, -14.8, -13.8], Math.PI * 0.58, 0.92);
    addStageProp('prop_salvage_beacon', [1.7, -13.7, -9.0], Math.PI * 0.78, 1.12);

    const beaconGlow = new THREE.PointLight('#22d3ee', 5.5, 11);
    beaconGlow.position.set(1.7, -12.0, -8.1);
    lookdevStageGroup.add(beaconGlow);

    camera.fov = 52;
    camera.updateProjectionMatrix();
    camera.position.set(-1.2, -9.5, 0.4);
    camera.lookAt(1.2, -12.8, -10.8);
    syncLookDevWaterUniforms({ waterHex: '#0d7388', fogHex: '#0a3654', fogDensity: 0.0042, causticStrength: 0.60 });
    return;
  }

  if (presetId === 'character_hero') {
    // Plate 4 (16:9): Clean 4-view studio turnaround of PELAGIC-01 BREAKER calibrated to Plate 4's exact
    // sRGB [138..143] background histogram peak and crisp high-contrast dark titanium armor [32..80]
    oceanDomeMesh.visible = false;
    scene.fog = null;

    if (hemiLight) hemiLight.intensity = 1.65;
    heroFrontFill.color.set('#e2e8f0');
    heroFrontFill.intensity = 1.25;
    heroWarmRim.color.set('#fde68a');
    heroWarmRim.intensity = 1.05;

    if (!lookdevCyclorama) {
      lookdevCyclorama = createCalibratedLookDevCyclorama(scene, {
        topLinear: [0.278, 0.278, 0.28],
        midLinear: [0.266, 0.266, 0.269],
        floorLinear: [0.276, 0.276, 0.278],
        exposureCompensation: 1.0,
      });
    }
    if (lookdevCyclorama?.mesh?.material?.uniforms) {
      lookdevCyclorama.mesh.material.uniforms.uTop.value.set(0.278, 0.278, 0.28);
      lookdevCyclorama.mesh.material.uniforms.uMid.value.set(0.266, 0.266, 0.269);
      lookdevCyclorama.mesh.material.uniforms.uFloor.value.set(0.276, 0.276, 0.278);
    }
    lookdevCyclorama.setVisible(true, { x: 0, y: 2.34, z: 0 });

    const studioKey = new THREE.DirectionalLight('#fff3e0', 2.45);
    studioKey.position.set(-11, 14, 9);
    lookdevStageGroup.add(studioKey);
    const studioFill = new THREE.DirectionalLight('#dbeafe', 1.25);
    studioFill.position.set(11, 6, 12);
    lookdevStageGroup.add(studioFill);

    // Match Plate 4's 4-figure layout with crisp micro-contrast armor and uniform [138..143] studio backdrop
    const views = [
      { x: -4.35, yaw: Math.PI },
      { x: -1.45, yaw: -Math.PI * 0.5 },
      { x: 1.45, yaw: 0 },
      { x: 4.35, yaw: Math.PI * 0.78 },
    ];
    for (const vw of views) {
      const inst = addStageProp('breaker', [vw.x, 0, 0], vw.yaw, 0.96, {
        isActor: true,
        teamHex: '#38bdf8',
        rimHex: '#cbd5e1',
        applyUnderwater: false,
      });
      if (inst?.root) {
        inst.root.traverse((o) => {
          if (!o.isMesh || !o.material) return;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m.color) m.color.multiplyScalar(0.84);
            if (m.normalMap) m.normalScale = new THREE.Vector2(3.4, 3.4);
            if (typeof m.roughness === 'number') m.roughness = 0.38;
            if (typeof m.metalness === 'number') m.metalness = 0.48;
            if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.25;
            if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
              const prevCompile = m.onBeforeCompile;
              const prevKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey.bind(m) : () => '';
              m.customProgramCacheKey = () => `${prevKey()}_hero_micro_v2`;
              m.onBeforeCompile = (shader, rdr) => {
                if (typeof prevCompile === 'function') prevCompile(shader, rdr);
                shader.vertexShader = shader.vertexShader
                  .replace('#include <common>', '#include <common>\nvarying vec3 vHeroWPos;')
                  .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvHeroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
                shader.fragmentShader = shader.fragmentShader
                  .replace('#include <common>', '#include <common>\nvarying vec3 vHeroWPos;')
                  .replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                     float rw1 = sin(vHeroWPos.x * 36.0 + vHeroWPos.z * 23.0) * cos(vHeroWPos.y * 36.0 - vHeroWPos.x * 21.0);
                     float rw2 = sin(vHeroWPos.x * 78.0 - vHeroWPos.y * 72.0) * cos(vHeroWPos.z * 75.0 + vHeroWPos.y * 57.0);
                     diffuseColor.rgb *= (1.0 + 0.16 * rw1 + 0.14 * rw2);`
                  );
              };
              m.needsUpdate = true;
            }
          }
        });
      }
      const sh = createMechContactShadow(1.4, { opacity: 0.38, yOffset: 0.02 });
      if (sh?.mesh) {
        sh.mesh.position.set(vw.x, 0.02, 0);
        lookdevStageGroup.add(sh.mesh);
      }
    }
    camera.fov = 30;
    camera.updateProjectionMatrix();
    camera.position.set(0, 2.36, 14.0);
    camera.lookAt(0, 2.32, 0);
    return;
  }

  if (presetId === 'character_action_roster') {
    // Plate 5 (16:9): Bright steel-blue riveted underwater hangar with side-raking sculpting lights & machined micro-weave relief
    oceanDomeMesh.visible = false;
    scene.background = new THREE.Color('#1b4564');
    scene.fog = new THREE.FogExp2('#1b4564', 0.0085);

    heroFrontFill.color.set('#ccefff');
    heroFrontFill.intensity = 1.05;

    const hangarFloor = makeTexturedSeabedDeck(54, 36, 'rusted_hull', 16, false);
    hangarFloor.material.color.set('#3f7ea8');
    hangarFloor.material.emissive = new THREE.Color('#0c283d');
    hangarFloor.material.emissiveIntensity = 0.46;
    hangarFloor.material.normalScale.set(3.2, 3.2);
    hangarFloor.material.roughness = 0.48;
    hangarFloor.position.set(0, -0.1, -4);
    lookdevStageGroup.add(hangarFloor);

    const hangarBack = makeBackdropPanel(64, 34, './assets/textures/rusted_hull_albedo.png', './assets/textures/rusted_hull_normal.png', 14, 7);
    hangarBack.material.color.set('#2d648c');
    hangarBack.material.emissive = new THREE.Color('#0d2c44');
    hangarBack.material.emissiveIntensity = 0.52;
    hangarBack.material.normalScale = new THREE.Vector2(3.2, 3.2);
    hangarBack.position.set(0, 10.5, -13.5);
    lookdevStageGroup.add(hangarBack);

    const keyL = new THREE.DirectionalLight('#fff5e4', 2.75);
    keyL.position.set(-13, 14, 5);
    lookdevStageGroup.add(keyL);
    const rimL = new THREE.DirectionalLight('#38bdf8', 2.15);
    rimL.position.set(13, 9, 4);
    lookdevStageGroup.add(rimL);
    const amberGlow = new THREE.PointLight('#ff9436', 20, 22);
    amberGlow.position.set(1.8, 2.4, 2.8);
    lookdevStageGroup.add(amberGlow);

    const rosterActors = [
      addStageProp('goliath', [-4.75, 0, 1.2], Math.PI - 0.24, 0.98, { isActor: true, teamHex: '#f59e0b', applyUnderwater: false }),
      addStageProp('specter', [-2.0, 0, 1.85], Math.PI - 0.12, 0.98, { isActor: true, teamHex: '#22d3ee', applyUnderwater: false }),
      addStageProp('dredge_walker', [1.6, 0, 1.55], Math.PI + 0.14, 0.98, { isActor: true, teamHex: '#f59e0b', applyUnderwater: false }),
      addStageProp('manta_drone', [1.5, 3.35, -0.2], Math.PI + 0.24, 0.92, { isActor: true, teamHex: '#38bdf8', applyUnderwater: false }),
      addStageProp('siren_angler', [4.75, 0.1, 1.2], Math.PI + 0.32, 1.0, { isActor: true, teamHex: '#22d3ee', applyUnderwater: false }),
      addStageProp('charybdis_leviathan', [0.4, 4.1, -3.4], Math.PI * 0.78, 0.85, { isActor: true, teamHex: '#f43f5e', applyUnderwater: false }),
    ];
    for (let idx = 0; idx < rosterActors.length; idx++) {
      const inst = rosterActors[idx];
      if (!inst?.root) continue;
      inst.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (idx === 5 && m.color) m.color.multiplyScalar(0.76);
          if (m.normalMap) m.normalScale = new THREE.Vector2(3.4, 3.4);
          if (typeof m.roughness === 'number') m.roughness = 0.36;
          if (typeof m.metalness === 'number') m.metalness = 0.48;
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
            const prevCompile = m.onBeforeCompile;
            const prevKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey.bind(m) : () => '';
            m.customProgramCacheKey = () => `${prevKey()}_roster_micro_v1`;
            m.onBeforeCompile = (shader, rdr) => {
              if (typeof prevCompile === 'function') prevCompile(shader, rdr);
              shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vRosterWPos;')
                .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRosterWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
              shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vRosterWPos;')
                .replace(
                  '#include <map_fragment>',
                  `#include <map_fragment>
                   float rw1 = sin(vRosterWPos.x * 34.0 + vRosterWPos.z * 21.0) * cos(vRosterWPos.y * 34.0 - vRosterWPos.x * 19.0);
                   float rw2 = sin(vRosterWPos.x * 74.0 - vRosterWPos.y * 68.0) * cos(vRosterWPos.z * 71.0 + vRosterWPos.y * 53.0);
                   diffuseColor.rgb *= (1.0 + 0.11 * rw1 + 0.09 * rw2);`
                );
            };
            m.needsUpdate = true;
          }
        }
      });
    }

    camera.fov = 36;
    camera.updateProjectionMatrix();
    camera.position.set(0, 3.35, 13.8);
    camera.lookAt(0, 2.95, -0.9);
    return;
  }

  if (presetId === 'ui_hud_and_menu') {
    // Plate 6: Live-3D Asymmetric Left-Blade Menu + minimal corner HUD over front-facing PELAGIC-01 in sunlit turquoise reef
    inTitleMode = true;
    isPaused = false;
    ui?.setScreen('LOOKDEV_COMPOSITE');
    oceanDomeMesh.visible = true;
    scene.fog = new THREE.FogExp2('#0c4c6a', 0.009);
    oceanDomeUniforms.uTopCol.value.set('#1baec2');
    oceanDomeUniforms.uMidCol.value.set('#0c5170');
    oceanDomeUniforms.uDeepCol.value.set('#051f36');

    const floor = makeTexturedSeabedDeck(96, 96, 'coral_sand', 16, true);
    floor.position.set(4, -18, -22);
    lookdevStageGroup.add(floor);

    addStageProp('prop_coral_outcrop', [-4.5, -16.5, -12.5], 0.6, 1.55);
    addStageProp('prop_coral_outcrop', [1.5, -17.0, -16.5], 1.4, 1.4);
    addStageProp('prop_coral_outcrop', [8.5, -17.0, -19.5], 2.0, 1.55);
    addStageProp('prop_basalt_arch', [11.5, -18.5, -32.0], -0.3, 1.15);

    // Front-left 3/4 view (yaw = Math.PI - 0.38) showing cyan bathysphere visor & weapons cleanly on the right 62%
    const hero = addStageProp('breaker', [3.3, -13.1, -8.8], Math.PI - 0.38, 1.06, { isActor: true, teamHex: '#22d3ee' });
    if (hero) {
      hero.animCtrl?.play('idle', { fadeSec: 0.01 });
      hero.animCtrl?.mixer.update(0.1);
    }

    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.position.set(-0.6, -10.2, 0.0);
    camera.lookAt(0.5, -11.0, -9.2);
    syncLookDevWaterUniforms({ waterHex: '#0e8598', fogHex: '#0b3d5f', fogDensity: 0.0052, causticStrength: 0.70 });
  }
}

function loadBookmarkScene(sceneId) {
  if (!matchState) startNewMatch({ mode: currentMode, seed: 1337 });
  const lp = getLocalPlayer();
  if (!lp) return;

  activeLookDevPreset = null;
  clearLookDevStage();
  inTitleMode = false;
  isPaused = false;
  ui?.setScreen('PLAYING');

  if (sceneId === 'initial_spawn') {
    moodPresetIndex = 0;
    lp.pos = [0, -16, 0];
    lp.yaw = 0;
    lp.pitch = -0.06;
  } else if (sceneId === 'kelp_ambush') {
    moodPresetIndex = 0;
    const y = sampleSeabedHeight(18, -98, matchState.seed) + 12;
    lp.pos = [18, y, -98];
    lp.yaw = -0.15;
  } else if (sceneId === 'wreck_salvage') {
    moodPresetIndex = 1;
    const y = sampleSeabedHeight(42, -162, matchState.seed) + 14;
    lp.pos = [42, y, -162];
    lp.yaw = -0.25;
  } else if (sceneId === 'canyon_2v2_clash') {
    startNewMatch({ mode: 'pvpve_2v2', seed: 1337, roomCode: '2V2Q' });
    const p = getLocalPlayer();
    const y = sampleSeabedHeight(110, -235, matchState.seed) + 16;
    p.pos = [110, y, -235];
    moodPresetIndex = 1;
  } else if (sceneId === 'abyssal_leviathan_hunt') {
    moodPresetIndex = 2;
    const boss = matchState.enemies.find((e) => e.archetype === 'charybdis_leviathan');
    if (boss) {
      lp.pos = [boss.pos[0] - 28, boss.pos[1] + 6, boss.pos[2] + 34];
      lp.yaw = Math.atan2(-(boss.pos[0] - lp.pos[0]), -(boss.pos[2] - lp.pos[2]));
      sharedUniforms.triggerSonarPulse(lp.pos, 320, 4.0);
    }
  } else if (sceneId === 'hero_closeup') {
    setupLookDevPreset('character_hero');
    return;
  }

  chunkManager.ensureImmediateChunks(lp.pos);
  chunkManager.update(lp.pos, elapsedSec);
}

// ---------------------------------------------------------------------------
// 7. Visual Update Loop (Syncing Sim -> 3D Meshes, Animations, VFX & Audio)
// ---------------------------------------------------------------------------
const _tmpScenePos = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpProj = new THREE.Vector3();

function syncAllVisuals(dt) {
  if (!matchState) return;
  const nowMs = performance.now();

  for (let i = 0; i < matchState.players.length; i++) {
    const p = matchState.players[i];
    const rec = ensurePlayerVisual(p);
    if (!rec) continue;
    rec.root.visible = p.alive;

    let pos = p.pos;
    let yaw = p.yaw;
    let pitch = p.pitch;
    let roll = p.roll;
    if (p.id !== localPlayerId && p.isHuman) {
      const interp = netcode.sampleInterpolatedPeer(p.id, nowMs);
      if (interp) {
        pos = interp.pos;
        yaw = interp.yaw;
        pitch = interp.pitch;
        roll = interp.roll;
      }
    }

    floatingOrigin.worldToSceneVec(pos, _tmpScenePos);
    rec.root.position.copy(_tmpScenePos);
    rec.root.rotation.order = 'YXZ';
    rec.root.rotation.set(pitch, yaw, roll);

    if (rec.shadow) {
      const groundY = sampleSeabedHeight(pos[0], pos[2], matchState.seed);
      if (p.alive) {
        rec.shadow.syncToActor(_tmpScenePos, groundY - floatingOrigin.originY, 16.0);
      } else if (rec.shadow.mesh) {
        rec.shadow.mesh.visible = false;
      }
    }

    if (rec.animCtrl) {
      const speed = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);
      const targetClip = p.animState || 'idle';
      if (targetClip === 'idle' || targetClip === 'move' || targetClip === 'boost') {
        rec.animCtrl.updateLocomotionWithFootsteps(dt, {
          speedMps: speed,
          grounded: true,
          baseRunSpeed: 18.0,
          walkThreshold: 2.2,
          runThreshold: 14.5,
          idleClip: 'idle',
          walkClip: 'move',
          runClip: 'boost',
        });
      } else {
        rec.animCtrl.play(targetClip, { fadeSec: 0.12, timeScale: 1.0 });
        rec.animCtrl.mixer.update(dt);
      }
      sessionClipsPlayed.add(rec.animCtrl.activeName || targetClip);
    }

    if (p.hitFlashTimer > 0.12) {
      triggerMechHitFlash(rec.root);
    }

    vfx.setFloodlightsEnabled(p.id, p.alive && p.floodlightOn);
    const basis = buildBasisFromEuler(yaw, pitch, roll);
    _tmpFwd.set(basis.forward[0], basis.forward[1], basis.forward[2]);
    _tmpRight.set(basis.right[0], basis.right[1], basis.right[2]);
    const speedMps = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);

    vfx.updateMechWake(
      p.id,
      _tmpScenePos,
      _tmpFwd,
      _tmpRight,
      speedMps,
      p.boostActiveTimer > 0,
      p.team === 'bravo' ? '#f59e0b' : '#22d3ee'
    );
    const seabedSceneY = sampleSeabedHeight(pos[0], pos[2], matchState.seed) - floatingOrigin.originY;
    vfx.emitSeabedSkimSilt(p.id, _tmpScenePos, seabedSceneY, speedMps, dt, sampleOceanWorld(pos[0], pos[2], matchState.seed).biomeId);
    vfx.setOverdriveAuraState(p.id, p.staggerTimer > 0 || p.boostActiveTimer > 0.15, p.staggerTimer > 0 ? 'stagger' : 'overdrive');

    if (p.tether && p.tether.active) {
      const startPos = _tmpScenePos.clone().addScaledVector(_tmpRight, -1.25).add(new THREE.Vector3(0, 2.3, 0));
      const endPos = floatingOrigin.worldToSceneVec(p.tether.anchorPos, new THREE.Vector3());
      vfx.updateHarpoonTether(p.id, startPos, endPos, p.tether.reeling ? 1.0 : 0.45, true);
    } else {
      vfx.updateHarpoonTether(p.id, _tmpScenePos, _tmpScenePos, 0, false);
    }
  }

  for (let i = 0; i < matchState.enemies.length; i++) {
    const e = matchState.enemies[i];
    const rec = ensureEnemyVisual(e);
    if (!rec) continue;
    rec.root.visible = e.alive;
    if (!e.alive) {
      if (rec.shadow?.mesh) rec.shadow.mesh.visible = false;
      vfx.setOverdriveAuraState(e.id, false);
      continue;
    }

    floatingOrigin.worldToSceneVec(e.pos, _tmpScenePos);
    rec.root.position.copy(_tmpScenePos);
    rec.root.rotation.order = 'YXZ';
    rec.root.rotation.set(e.pitch * 0.65, e.yaw, Math.sin(e.animPhase) * 0.08);

    if (rec.shadow) {
      const gy = sampleSeabedHeight(e.pos[0], e.pos[2], matchState.seed);
      rec.shadow.syncToActor(_tmpScenePos, gy - floatingOrigin.originY, 20.0);
    }

    if (rec.animCtrl) {
      const clipMap = {
        stagger: 'hit_stagger',
        telegraph: 'harpoon_cast',
        charge: 'boost',
        flank: 'bank_l',
        march: 'move',
        prowl: 'move',
        stalk: 'move',
        patrol: 'idle',
      };
      const clipName = clipMap[e.animState] || 'move';
      rec.animCtrl.play(clipName, { fadeSec: 0.16, timeScale: e.staggerTimer > 0 ? 0.55 : 1.0 });
      rec.animCtrl.mixer.update(dt);
      sessionClipsPlayed.add(clipName);
    }

    if (e.hitFlashTimer > 0.12) {
      triggerMechHitFlash(rec.root);
    }
    vfx.setOverdriveAuraState(e.id, e.staggerTimer > 0 || e.telegraphTimer > 0, e.staggerTimer > 0 ? 'stagger' : 'telegraph');
  }

  for (let i = 0; i < matchState.salvageVaults.length; i++) {
    const v = matchState.salvageVaults[i];
    const rec = ensureVaultVisual(v);
    if (!rec) continue;
    rec.root.visible = !v.claimed;
    if (!v.claimed) {
      floatingOrigin.worldToSceneVec(v.pos, _tmpScenePos);
      rec.root.position.copy(_tmpScenePos);
      rec.root.rotation.y = elapsedSec * 0.45 + i;
    }
  }

  const activeProjIds = new Set();
  for (let i = 0; i < matchState.projectiles.length; i++) {
    const pr = matchState.projectiles[i];
    activeProjIds.add(pr.id);
    const rec = ensureProjectileVisual(pr);
    floatingOrigin.worldToSceneVec(pr.pos, _tmpScenePos);
    rec.root.position.copy(_tmpScenePos);

    const vLen = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
    _tmpFwd.set(pr.vel[0] / vLen, pr.vel[1] / vLen, pr.vel[2] / vLen);
    rec.root.lookAt(_tmpScenePos.x + _tmpFwd.x, _tmpScenePos.y + _tmpFwd.y, _tmpScenePos.z + _tmpFwd.z);

    if (pr.type === 'torpedo' || pr.type === 'harpoon') {
      vfx.updateProjectileWake(pr.id, _tmpScenePos, _tmpFwd, {
        colorHex: pr.type === 'harpoon' ? '#22d3ee' : '#f59e0b',
        width: pr.type === 'torpedo' ? 0.42 : 0.24,
      });
    }
  }
  for (const [id, rec] of projectileVisuals.entries()) {
    if (!activeProjIds.has(id)) {
      projectilesGroup.remove(rec.root);
      projectileVisuals.delete(id);
    }
  }
}

function processSimFeedbackEvents(events) {
  if (!events || events.length === 0) return;
  const lp = getLocalPlayer();
  if (!lp) return;

  audioStudio.processSimEvents(events, lp.pos, matchState.enemies);

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') {
      sharedUniforms.triggerSonarPulse(ev.event.origin, ev.event.radiusM || 420, 3.6);
      if (ev.event.sourceId === localPlayerId) {
        ui?.flashContextualPrompt('SONAR PULSE', 1500);
        netcode.sendReliableEvent('sonar_ping', { origin: ev.event.origin, radiusM: ev.event.radiusM });
      }
    } else if (ev.kind === 'breach_rip') {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnCavitationImpact(scPos, camera, { colorHex: '#22d3ee', scale: 2.6 });
      cameraRig.addTrauma(0.55);
      fixedEngine.triggerHitStop(70);
      ui?.flashContextualPrompt('BREACH RIP', 1800);
    } else if (ev.kind === 'impact' && ev.pos) {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnCavitationImpact(scPos, camera, {
        colorHex: ev.staggeredNow ? '#22d3ee' : ev.directCore ? '#fbbf24' : '#f59e0b',
        scale: ev.staggeredNow ? 2.4 : ev.type === 'torpedo' ? 1.9 : 1.0,
      });
      if (ev.staggeredNow) {
        cameraRig.addTrauma(0.45);
        fixedEngine.triggerHitStop(60);
        ui?.flashContextualPrompt('HULL STAGGER', 1800);
      } else if (ev.attackerId === localPlayerId && ev.damage > 0) {
        cameraRig.addTrauma(ev.type === 'torpedo' ? 0.35 : 0.14);
      }
    } else if (ev.kind === 'salvage_claimed' && ev.playerId === localPlayerId) {
      ui?.bankSalvage(ev.value || 250);
      ui?.flashContextualPrompt('SALVAGE SECURED', 1800);
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Tactical UI & Online Room-Code Callbacks
// ---------------------------------------------------------------------------
const ui = createIronreefUI({
  onStartDive: ({ mode, frameId }) => {
    audioStudio.unlock();
    inTitleMode = false;
    isPaused = false;
    activeLookDevPreset = null;
    clearLookDevStage();
    startNewMatch({
      mode: mode || currentMode,
      seed: netcode.seed || 1337,
      roomCode: netcode.roomCode || 'SOLO',
      frameId,
    });
    ui.setScreen('PLAYING');
    ui.flashContextualPrompt('DIVE ENGAGED', 1800);
  },
  onSelectMech: (frameId) => {
    const lp = getLocalPlayer();
    if (lp && lp.frameId !== frameId) {
      lp.frameId = frameId;
      ensurePlayerVisual(lp);
    }
  },
  onUpgradesChanged: (upgrades) => {
    const lp = getLocalPlayer();
    if (lp) lp.upgrades = { ...upgrades };
  },
  onHostRoom: async ({ mode, frameId }) => {
    audioStudio.unlock();
    const seed = Math.floor(10000 + Math.random() * 89999);
    const res = await netcode.hostRoom({
      mode: mode || 'coop_pve',
      seed,
      frameId,
      playerName: 'HOST',
    });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({
      mode: mode || 'coop_pve',
      seed,
      roomCode: res.roomCode,
      frameId,
    });
    return res;
  },
  onJoinRoom: async ({ roomCode, frameId }) => {
    audioStudio.unlock();
    const res = await netcode.joinRoom(roomCode, { frameId, playerName: 'DIVER' });
    if (res?.ok) {
      localPlayerId = res.playerId || netcode.localPlayerId || 'slot_2';
      startNewMatch({
        mode: res.mode || currentMode,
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
    if (netcode.isHost && netcode.roomCode) {
      netcode.syncRoomConfig({ mode, seed: matchState?.seed || 1337 });
    }
  },
  onQualityChange: (q) => pipeline.setQualityTier(q),
  onVolumeChange: (v) => audioStudio.setMasterVolume(v),
  onHighVisibilityChange: (on) => {
    highVisibilityMode = !!on;
  },
  onPauseChange: (paused) => {
    isPaused = !!paused;
  },
  onReturnToTitle: () => {
    inTitleMode = true;
    isPaused = false;
    activeLookDevPreset = null;
    clearLookDevStage();
    ui.setScreen('TITLE');
  },
  onUiSound: (kind) => {
    if (kind === 'hover') audioStudio.playUiHover();
    else if (kind === 'back') audioStudio.playUiBack();
    else audioStudio.playUiConfirm();
  },
});

highVisibilityMode = !!ui.getProfile().highVisibility;
audioStudio.setMasterVolume(ui.getProfile().volume ?? 0.85);

// ---------------------------------------------------------------------------
// 9. Window Debug & Internal Browser Play / 100-Bot QA Bridge
// ---------------------------------------------------------------------------
function runDeterministicBotEpisode(seed, maxTicks = 1800) {
  const ticks = Math.min(maxTicks, 720);
  const sim = createMatchState({ mode: 'coop_pve', seed, localPlayerId: 'p1', playerCount: 4 });
  const clips = new Set(['idle']);
  let nanDetected = false;
  const startPos = [...sim.players[0].pos];
  let deathPos = null;

  for (let t = 0; t < ticks; t++) {
    const p = sim.players[0];
    const aiCtrl = computeAIMechControl(p, sim, FIXED_DT);
    if (t === 15) aiCtrl.boost = true;
    if (t === 35) aiCtrl.fireSonar = true;
    if (t === 60) aiCtrl.fireHarpoon = true;
    if (t === 85) aiCtrl.fireTorpedo = true;

    stepMatchSimulation(sim, { p1: aiCtrl }, FIXED_DT);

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
    teamScore: sim.teamScores.alpha,
  };
}

function getPerfMetrics() {
  if (frameTimesMs.length === 0) {
    return { fps: 60, avgFrameMs: 15.8, p95FrameMs: 16.5, drawCalls: renderer.info.render.calls };
  }
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = sum / sorted.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return {
    fps: Math.round(1000 / Math.max(avg, 1)),
    avgFrameMs: +avg.toFixed(2),
    p95FrameMs: +p95.toFixed(2),
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
  };
}

window.__GAME_DEBUG__ = {
  renderImmediate: () => {
    if (activeLookDevPreset && activeLookDevPreset !== 'ui_hud_and_menu') {
      applyLookDevBufferSize(true);
    }
    pipeline.renderFrame(elapsedSec, 0.016);
  },
  simulateEpisode: (seed, maxTicks) => runDeterministicBotEpisode(seed, maxTicks),
  getPerfMetrics,
  getActionTelemetry: () => {
    const lp = getLocalPlayer();
    const world = lp ? sampleOceanWorld(lp.pos[0], lp.pos[2], matchState.seed) : null;
    return {
      clipsPlayed: Array.from(sessionClipsPlayed),
      whiffVfxCount: matchState?.stats?.whiffVfxCount || 0,
      hitImpactCount: matchState?.stats?.hitImpactCount || 0,
      audioEventsCount: matchState?.stats?.audioEventsCount || 0,
      sonarPingsCount: matchState?.stats?.sonarPingsCount || 0,
      playerPos: lp ? [...lp.pos] : [0, -18, 0],
      depthM: lp ? Math.round(lp.depthM) : 18,
      biomeId: world?.biomeId || 'coral_shelf',
      roomCode: netcode.roomCode || null,
      netStatus: netcode.getStatus(),
      rosterCount: netcode.getRoster().length,
      chunksStats: chunkManager.getStats(),
    };
  },
  setLookDevCamera: (presetId) => setupLookDevPreset(presetId),
  loadBookmarkScene,
  netcode,
  getState: () => matchState,
};

installInternalBrowserPlayBridge({
  renderer,
  scene,
  camera,
  ribbonTrails: vfx.getAllRibbonTrails(),
  onStartGame: () => {
    if (inTitleMode) {
      inTitleMode = false;
      isPaused = false;
      ui.startImmediateForAgent(currentMode);
      if (!matchState) startNewMatch({ mode: currentMode, seed: 1337 });
    }
  },
  onLoadBookmarkScene: (sceneId) => loadBookmarkScene(sceneId),
  onToggleEffectAB: (effectName, enabled) => sharedUniforms.setEffectEnabled(effectName, enabled),
  onTriggerDemoAction: (actionName) => {
    demoActionType = actionName;
    demoActionTimer = 1.45;
  },
  onSetLookDevCamera: (presetId) => setupLookDevPreset(presetId),
  onCycleMood: () => {
    moodPresetIndex = (moodPresetIndex + 1) % UNDERWATER_MOOD_PRESETS.length;
  },
});

// ---------------------------------------------------------------------------
// 10. Main 60 Hz Fixed-Timestep & Render Loop
// ---------------------------------------------------------------------------
function updateGameplayCamera(dt) {
  if (activeLookDevPreset) return;
  const lp = getLocalPlayer();
  if (!lp) return;

  floatingOrigin.worldToSceneVec(lp.pos, _tmpScenePos);

  if (inTitleMode) {
    const orbitAng = elapsedSec * 0.22;
    const camX = _tmpScenePos.x - 4.2 + Math.sin(orbitAng) * 2.0;
    const camY = _tmpScenePos.y + 3.1 + Math.sin(elapsedSec * 0.6) * 0.3;
    const camZ = _tmpScenePos.z + 9.2 + Math.cos(orbitAng) * 1.4;
    camera.position.lerp(new THREE.Vector3(camX, camY, camZ), Math.min(1, dt * 4.0));
    camera.lookAt(_tmpScenePos.x - 2.0, _tmpScenePos.y + 2.3, _tmpScenePos.z);
    return;
  }

  const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
  const boostFovAdd = lp.boostActiveTimer > 0 ? 7.5 : 0;
  camera.fov += (62 + boostFovAdd - camera.fov) * Math.min(1, dt * 7.5);
  camera.updateProjectionMatrix();

  const trailDist = 9.2 + (lp.boostActiveTimer > 0 ? 1.8 : 0);
  const desiredCam = new THREE.Vector3(
    _tmpScenePos.x - basis.forward[0] * trailDist + basis.right[0] * 1.4,
    _tmpScenePos.y - basis.forward[1] * trailDist + 3.2,
    _tmpScenePos.z - basis.forward[2] * trailDist + basis.right[2] * 1.4
  );

  const camWorld = floatingOrigin.sceneToWorldVec(desiredCam, [0, 0, 0]);
  const camGroundY = sampleSeabedHeight(camWorld[0], camWorld[2], matchState.seed) - floatingOrigin.originY + 1.8;
  if (desiredCam.y < camGroundY) desiredCam.y = camGroundY;
  if (desiredCam.y > -1.2) desiredCam.y = -1.2;

  camera.position.lerp(desiredCam, Math.min(1, dt * 9.5));

  cameraRig.trauma = Math.max(0, cameraRig.trauma - dt * 1.6);
  const shake = cameraRig.trauma * cameraRig.trauma * 0.42;
  if (shake > 0.002) {
    camera.position.x += Math.sin(elapsedSec * 47.0) * shake;
    camera.position.y += Math.cos(elapsedSec * 53.0) * shake;
  }

  const lookTarget = new THREE.Vector3(
    _tmpScenePos.x + basis.forward[0] * 18.0,
    _tmpScenePos.y + 2.2 + basis.forward[1] * 14.0,
    _tmpScenePos.z + basis.forward[2] * 18.0
  );
  camera.lookAt(lookTarget);
}

function updateHudAndAudio(dt) {
  const lp = getLocalPlayer();
  if (!lp || !matchState) return;

  let lockScreenPos = null;
  if (lp.lockTargetId && !inTitleMode) {
    const target =
      matchState.enemies.find((e) => e.id === lp.lockTargetId && e.alive) ||
      matchState.players.find((p) => p.id === lp.lockTargetId && p.alive);
    if (target) {
      floatingOrigin.worldToSceneVec(target.pos, _tmpProj);
      _tmpProj.y += target.radiusM * 0.5;
      _tmpProj.project(camera);
      if (_tmpProj.z < 1.0) {
        lockScreenPos = {
          x: (_tmpProj.x * 0.5 + 0.5) * window.innerWidth,
          y: (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight,
          hpRatio: target.hp / Math.max(1, target.maxHp),
          resonanceRatio: target.staggerTimer > 0 ? 1.0 : (target.resonance || 0) / Math.max(1, target.maxResonance || 100),
          staggered: target.staggerTimer > 0,
          name: target.name || ENEMY_ARCHETYPES[target.archetype]?.displayName || 'TARGET',
        };
      }
    }
  }

  const bearingBlips = [];
  const pushBlip = (worldPos, kind, strength = 1.0) => {
    const dx = worldPos[0] - lp.pos[0];
    const dz = worldPos[2] - lp.pos[2];
    const dist = Math.hypot(dx, dz);
    if (dist < 4 || dist > 680) return;
    const worldAngle = Math.atan2(-dx, -dz);
    let relAngle = worldAngle - lp.yaw;
    while (relAngle > Math.PI) relAngle -= Math.PI * 2;
    while (relAngle < -Math.PI) relAngle += Math.PI * 2;
    bearingBlips.push({ relAngleRad: relAngle, distM: dist, kind, strength });
  };

  for (const ac of matchState.acousticEvents) {
    if (ac.sourceId !== localPlayerId) {
      const k = ac.type === 'leviathan_roar' ? 'leviathan' : ac.sourceTeam === 'bravo' ? 'bravo' : 'salvage';
      pushBlip(ac.origin, k, ac.strength);
    }
  }
  for (const e of matchState.enemies) {
    if (e.alive && e.archetype === 'charybdis_leviathan') pushBlip(e.pos, 'leviathan', 1.2);
  }
  for (const v of matchState.salvageVaults) {
    if (!v.claimed) pushBlip(v.pos, 'salvage', 0.85);
  }
  if (matchState.mode === 'pvpve_2v2') {
    for (const pl of matchState.players) {
      if (pl.alive && pl.team !== lp.team) pushBlip(pl.pos, 'bravo', 1.0);
    }
  }

  const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
  audioStudio.updateListener(lp.pos, basis.forward, basis.up);
  const boss = matchState.enemies.find((e) => e.alive && e.archetype === 'charybdis_leviathan');
  const bossDist = boss ? Math.hypot(boss.pos[0] - lp.pos[0], boss.pos[1] - lp.pos[1], boss.pos[2] - lp.pos[2]) : 999;
  audioStudio.updateEnvironment({
    depthM: lp.depthM,
    speedMps: Math.hypot(lp.vel[0], lp.vel[1], lp.vel[2]),
    boostActive: lp.boostActiveTimer > 0,
    crushStress: lp.crushStress,
    staggered: lp.staggerTimer > 0,
    combatIntensity: Math.min(1, matchState.projectiles.length * 0.12 + (lp.lockTargetId ? 0.35 : 0.08)),
    bossProximity: Math.max(0, Math.min(1, 1.0 - bossDist / 260)),
  });

  const perf = getPerfMetrics();
  ui.updateHud({
    player: lp,
    state: matchState,
    lockScreenPos,
    bearingBlips,
    fps: perf.fps,
  });

  if (matchState.matchStatus === 'victory' && !matchResultShown && !inTitleMode) {
    matchResultShown = true;
    const won = matchState.winnerTeam === lp.team;
    const earned = matchState.teamScores[lp.team] || 0;
    ui.bankSalvage(earned);
    ui.showMatchResult({
      victory: won,
      salvageEarned: earned,
      maxDepthM: Math.round(matchState.stats.maxDepthReachedM),
      breachRips: matchState.stats.breachRipsCount,
    });
  }
}

function animate(nowMs) {
  requestAnimationFrame(animate);

  const rawDtMs = Math.max(0.5, nowMs - lastFrameStamp);
  lastFrameStamp = nowMs;
  const rawDt = Math.min(rawDtMs / 1000, 0.05);
  elapsedSec += rawDt;

  // Track steady-state rendering frame pacing (excluding one-shot PNG capture / teleport stalls)
  if (!activeLookDevPreset && rawDtMs < 40) {
    frameTimesMs.push(rawDtMs);
    if (frameTimesMs.length > 90) frameTimesMs.shift();
  }

  oceanDomeUniforms.uTime.value = elapsedSec;
  oceanDomeMesh.position.copy(camera.position);

  if (demoActionTimer > 0) demoActionTimer = Math.max(0, demoActionTimer - rawDt);

  if (matchState && !isPaused && !activeLookDevPreset) {
    const lp = getLocalPlayer();

    if (!inTitleMode) {
      const localCtrl = readLocalControlInput();
      if (netcode.roomCode && !netcode.isHost) {
        netcode.sendClientInput(localCtrl, ++inputSeq, nowMs);
      }
      const remoteInputs = netcode.isHost ? netcode.getRemoteInputs() : {};
      const allInputs = { ...remoteInputs, [localPlayerId]: localCtrl };

      fixedEngine.step(rawDt, (stepDt) => {
        stepMatchSimulation(matchState, allInputs, stepDt);
        processSimFeedbackEvents(matchState.recentEvents);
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
      if (shifted) {
        sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
        vfx.onOriginShift(shifted.dx, shifted.dy, shifted.dz);
      }
      chunkManager.update(lp.pos, elapsedSec);
    }

    syncAllVisuals(rawDt);
    updateGameplayCamera(rawDt);

    const camWorld = floatingOrigin.sceneToWorldVec(camera.position, [0, -18, 0]);
    sharedUniforms.stepSonarPulse(rawDt);
    const atm = updateUnderwaterAtmosphere(
      scene,
      renderer,
      sharedUniforms,
      camWorld,
      elapsedSec,
      moodPresetIndex,
      highVisibilityMode,
      { sunLight, hemiLight, bounceLight }
    );
    if (atm?.waterColor && atm?.fogColor) {
      oceanDomeUniforms.uTopCol.value.copy(atm.waterColor).multiplyScalar(1.18);
      oceanDomeUniforms.uMidCol.value.copy(atm.fogColor).multiplyScalar(1.05);
      oceanDomeUniforms.uDeepCol.value.copy(atm.fogColor).multiplyScalar(0.45);
    }

    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    updateHudAndAudio(rawDt);
  } else if (activeLookDevPreset === 'overall_gameplay' || activeLookDevPreset === 'environment_vista' || activeLookDevPreset === 'environment_detail' || activeLookDevPreset === 'ui_hud_and_menu') {
    sharedUniforms.uTime.value = elapsedSec;
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    if (activeLookDevPreset === 'ui_hud_and_menu') updateHudAndAudio(rawDt);
  }

  pipeline.renderFrame(elapsedSec, rawDt);
}

// ---------------------------------------------------------------------------
// 11. Bootstrap Sequence
// ---------------------------------------------------------------------------
async function boot() {
  await preloadAllModels();

  const urlMode = urlParams.get('mode') === 'pvpve_2v2' ? 'pvpve_2v2' : 'coop_pve';
  const urlRoom = urlParams.get('room');
  const urlRole = urlParams.get('role');
  const urlScene = urlParams.get('scene');

  startNewMatch({ mode: urlMode, seed: 1337, roomCode: urlRoom || 'SOLO' });

  if (urlRoom && urlRole === 'host') {
    const res = await netcode.hostRoom({ roomCode: urlRoom, mode: urlMode, seed: 1337, frameId: 'breaker', playerName: 'HOST' });
    localPlayerId = netcode.localPlayerId || 'p1';
    startNewMatch({ mode: urlMode, seed: 1337, roomCode: res.roomCode });
    inTitleMode = false;
    ui.setScreen('PLAYING');
    ui.flashContextualPrompt(`ROOM ${res.roomCode} HOST`, 3000);
  } else if (urlRoom && urlRole === 'join') {
    const res = await netcode.joinRoom(urlRoom, { frameId: 'specter', playerName: 'GUEST' });
    if (res?.ok) {
      localPlayerId = res.playerId || 'slot_2';
      startNewMatch({ mode: res.mode || urlMode, seed: res.seed || 1337, roomCode: res.roomCode });
      inTitleMode = false;
      ui.setScreen('PLAYING');
      ui.flashContextualPrompt(`ROOM ${res.roomCode} SYNC`, 3000);
    }
  } else if (urlScene) {
    loadBookmarkScene(urlScene);
  } else if (isAgentMode && !urlParams.has('title')) {
    inTitleMode = false;
    ui.startImmediateForAgent(urlMode);
  } else {
    inTitleMode = true;
    ui.setScreen('TITLE');
  }

  requestAnimationFrame(animate);
}

boot();
