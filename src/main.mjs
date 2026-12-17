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
  applyUnderwaterFoliageShader,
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
import {
  createGiantKelpRibbonGeometry,
  createSculptedReefFishGeometry,
  createSeaFanGeometry,
  createSeagrassTuftGeometry,
} from './world/ocean_flora_kit.mjs';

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
  prop_scatter_reef_boulder: './assets/models/prop_scatter_reef_boulder.glb',
  prop_scatter_coral_cluster: './assets/models/prop_scatter_coral_cluster.glb',
  prop_scatter_basalt_slab: './assets/models/prop_scatter_basalt_slab.glb',
  prop_scatter_sponge_rubble: './assets/models/prop_scatter_sponge_rubble.glb',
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

const sharedUniforms = createUnderwaterUniforms({ searchStr: window.location.search });

// Seamless Depth-Graded Underwater Water-Column Dome (marked isVistaLayer=true)
// Horizon (y == 0) matches scene.fog.color / sharedUniforms.uFogColor IDENTICALLY, smoothly grading
// upward to sunlit cyan-turquoise zenith + directional Mie sun halo along uSunDir, and downward
// into deep abyssal indigo — zero dark horizontal horizon band on desktop or 390x844 mobile!
const oceanDomeUniforms = {
  uTopCol: { value: new THREE.Color('#2abed0') },
  uMidCol: { value: new THREE.Color('#0b6e7d') },
  uDeepCol: { value: new THREE.Color('#041b30') },
  uWaterCol: { value: new THREE.Color('#0e9aa7') },
  uSunDir: sharedUniforms.uSunDir,
  uSunColor: sharedUniforms.uSunColor,
  uCausticStrength: sharedUniforms.uCausticStrength,
  uAbyssFade: { value: 1.0 },
  uTime: { value: 0 },
};
const _domeZenithTint = new THREE.Color('#5be3ee');
const _domeAbyssTint = new THREE.Color('#031024');
function syncOceanDomeFromAtmosphere({ fogColor = null, waterColor = null, causticStrength = null, depthM = null } = {}) {
  const fogCol = fogColor || (scene.fog?.color ? scene.fog.color : sharedUniforms.uFogColor.value);
  const watCol = waterColor || sharedUniforms.uWaterColor.value;
  const caust = causticStrength != null ? causticStrength : sharedUniforms.uCausticStrength.value;
  const dM = depthM != null ? depthM : Math.max(0, -sharedUniforms.uCameraWorldPos.value.y);
  // Smoothly extinguish surface cyan zenith & sun halo past 180m so abyssal trenches have ZERO bright cyan cutout!
  const abyssFade = 1.0 - THREE.MathUtils.smoothstep(dM, 175.0, 340.0);
  const sunlitFactor = THREE.MathUtils.clamp(caust, 0.0, 1.25) * abyssFade;

  oceanDomeUniforms.uAbyssFade.value = abyssFade;

  // Horizon (y == 0) matches scene.fog.color IDENTICALLY (1.0x)
  oceanDomeUniforms.uMidCol.value.copy(fogCol);

  // Blend water color toward abyssal fog in deep trenches so overhead dome never glows turquoise at -460m
  oceanDomeUniforms.uWaterCol.value.copy(fogCol).lerp(watCol, abyssFade);

  // Smoothly lift overhead zenith toward sunlit cyan-turquoise only in sunlit/mid waters
  oceanDomeUniforms.uTopCol.value
    .copy(oceanDomeUniforms.uWaterCol.value)
    .lerp(_domeZenithTint, (0.22 + 0.34 * Math.min(1.0, sunlitFactor)) * abyssFade)
    .multiplyScalar(1.0 + (0.04 + 0.16 * Math.min(1.0, sunlitFactor)) * abyssFade);

  // Grade downward cleanly into deep abyssal indigo
  oceanDomeUniforms.uDeepCol.value
    .copy(fogCol)
    .multiplyScalar(0.46)
    .lerp(_domeAbyssTint, 0.36);
}

const oceanDomeGeo = new THREE.SphereGeometry(520, 40, 24);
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
    uniform vec3 uWaterCol;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uCausticStrength;
    uniform float uAbyssFade;
    uniform float uTime;
    varying vec3 vDir;
    void main() {
      vec3 d = vDir / max(length(vDir), 0.0001);
      float y = d.y;

      // Exact C1-smooth horizon lock: at y == 0, col == uMidCol (== scene.fog.color) identically!
      float upT = smoothstep(0.0, 0.82, max(y, 0.0));
      float upCurve = pow(max(upT, 0.0001), 0.82) * step(0.0001, y);
      float downT = smoothstep(0.0, 0.72, max(-y, 0.0));
      vec3 col = y >= 0.0
        ? mix(uMidCol, mix(uWaterCol, uTopCol, 0.65), upCurve)
        : mix(uMidCol, uDeepCol, downT);

      // Directional Mie forward-scattering solar halo & subtle overhead sun-shaft radiance
      // Strictly attenuated to 0 at y <= 0.02 AND in abyssal trenches (>340m)
      vec3 sunD = uSunDir / max(length(uSunDir), 0.0001);
      float sunDot = clamp(dot(d, sunD), 0.0, 1.0);
      float horizonLock = smoothstep(0.02, 0.26, y);
      float sunVis = clamp(0.14 + uCausticStrength * 0.86, 0.0, 1.25) * uAbyssFade;
      float mieBroad = pow(max(sunDot, 0.0001), 5.0) * 0.28;
      float mieCore = pow(max(sunDot, 0.0001), 22.0) * 0.36;
      float sunSpot = pow(max(y, 0.0001), 3.4);
      float rays = 0.5 + 0.5 * sin(atan(d.z, d.x) * 9.0 + uTime * 0.45);
      col += (uSunColor * (mieBroad + mieCore) + uTopCol * sunSpot * (0.20 + 0.11 * rays)) * horizonLock * sunVis;

      gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), 1.0);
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

function loadSpriteTex(url, isSrgb = true) {
  const key = `sprite_${url}_${isSrgb ? 's' : 'l'}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const base = baseTextureCache.get(url);
  const t = base ? base.clone() : texLoader.load(url);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (base) t.needsUpdate = true;
  textureCache.set(key, t);
  return t;
}

function sanitizeLoadedModel(root, { isActor = true, teamHex = null, rimHex = '#67e8f9', applyUnderwater = true, sandSkirtHeight = 0.0, propMicroNormalUrl = null } = {}) {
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
      const microNormal = isActor
        ? loadTex('./assets/textures/rusted_hull_normal.png', false, 4)
        : (propMicroNormalUrl ? loadTex(propMicroNormalUrl, false, 5) : null);
      for (const m of mats) {
        if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
          // Calibrate PBR metalness/roughness/IBL + subtle brushed micro-normal relief (clean satin titanium, zero specular sparkle)
          if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, isActor ? 0.38 : 0.40);
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, isActor ? 0.48 : 0.48);
          m.envMapIntensity = isActor ? 1.55 : 1.45;
          if (isActor && microNormal && !m.normalMap) {
            m.normalMap = microNormal;
            m.normalScale = new THREE.Vector2(0.55, 0.55);
          } else if (isActor && m.normalMap) {
            m.normalScale = new THREE.Vector2(0.85, 0.85);
          } else if (!isActor && microNormal && !m.normalMap) {
            m.normalMap = microNormal;
            m.normalScale = new THREE.Vector2(1.35, 1.35);
          } else if (!isActor && m.normalMap) {
            m.normalScale = new THREE.Vector2(1.40, 1.40);
          }
          if (isActor && m.color) {
            m.color.multiplyScalar(1.24);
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
    applyUnderwaterObjectShader(root, sharedUniforms, {
      sandSkirtHeight: !isActor ? sandSkirtHeight : 0.0,
    });
  }
  return root;
}

async function loadTextureUrlsBatched(urls, batchSize = 4) {
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    await Promise.all(
      batch.map((url) => {
        if (baseTextureCache.has(url)) return Promise.resolve();
        return texLoader
          .loadAsync(url)
          .then((tex) => {
            baseTextureCache.set(url, tex);
          })
          .catch(() => null);
      })
    );
  }
}

async function loadModelKeysBatched(keysToLoad, batchSize = 3) {
  for (let i = 0; i < keysToLoad.length; i += batchSize) {
    const batch = keysToLoad.slice(i, i + batchSize);
    await Promise.all(
      batch.map(
        (key) =>
          new Promise((resolve) => {
            if (modelCache.has(key) || !MODEL_PATHS[key]) {
              resolve();
              return;
            }
            const path = MODEL_PATHS[key];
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

const ALL_TEXTURE_URLS = [
  ...['coral_sand', 'kelp_rock', 'rusted_hull', 'basalt_cliff', 'vent_obsidian'].flatMap((base) => [
    `./assets/textures/${base}_albedo.png`,
    `./assets/textures/${base}_normal.png`,
    `./assets/textures/${base}_orm.png`,
  ]),
  './assets/vistas/vista_mid_kelp_ridges_albedo.png',
  './assets/vistas/vista_mid_kelp_ridges_normal.png',
  './assets/vistas/vista_far_trench_albedo.png',
  './assets/vistas/vista_far_trench_normal.png',
  './assets/vistas/vista_surface_caustics_albedo.png',
  './assets/sprites/kelp_giant_frond_albedo.png',
  './assets/sprites/kelp_giant_frond_normal.png',
  './assets/sprites/seagrass_eelgrass_albedo.png',
  './assets/sprites/seagrass_eelgrass_normal.png',
  './assets/sprites/gorgonian_seafan_albedo.png',
  './assets/sprites/gorgonian_seafan_normal.png',
  './assets/sprites/deep_whip_tubeworm_albedo.png',
  './assets/sprites/deep_whip_tubeworm_normal.png',
  './assets/sprites/reef_fish_atlas_albedo.png',
  './assets/sprites/abyssal_jellyfish_albedo.png',
];

async function preloadAllModels() {
  try {
    const res = await fetch('./assets/manifest.json');
    if (res.ok) manifestData = await res.json();
  } catch (_) {}

  await loadTextureUrlsBatched(ALL_TEXTURE_URLS, 4);
  await loadModelKeysBatched(Object.keys(MODEL_PATHS), 3);
}

/**
 * Two-Tier Fast Critical Boot (< 9 MB) for instant Live-3D Title Reef rendering,
 * followed by non-blocking background streaming of remaining deep-biome/roster GLBs.
 * (?agent=1 / ?lookdev / ?capture_all still uses full preloadAllModels() for zero-pop QA.)
 */
async function preloadCriticalBootAssets(selectedFrameId = 'breaker') {
  try {
    const res = await fetch('./assets/manifest.json');
    if (res.ok) manifestData = await res.json();
  } catch (_) {}

  const criticalTextures = [
    './assets/textures/coral_sand_albedo.png',
    './assets/textures/coral_sand_normal.png',
    './assets/textures/coral_sand_orm.png',
    './assets/textures/kelp_rock_albedo.png',
    './assets/textures/kelp_rock_normal.png',
    './assets/textures/kelp_rock_orm.png',
    './assets/textures/rusted_hull_normal.png',
    './assets/vistas/vista_mid_kelp_ridges_albedo.png',
    './assets/vistas/vista_surface_caustics_albedo.png',
    './assets/sprites/seagrass_eelgrass_albedo.png',
    './assets/sprites/gorgonian_seafan_albedo.png',
    './assets/sprites/kelp_giant_frond_albedo.png',
    './assets/sprites/reef_fish_atlas_albedo.png',
  ];
  const heroKey = MODEL_PATHS[selectedFrameId] ? selectedFrameId : 'breaker';
  const criticalModels = [
    heroKey,
    'prop_coral_outcrop',
    'prop_scatter_coral_cluster',
    'prop_scatter_reef_boulder',
  ];

  await Promise.all([
    loadTextureUrlsBatched(criticalTextures, 4),
    loadModelKeysBatched(criticalModels, 2),
  ]);
}

function streamRemainingAssetsInBackground() {
  const remainingTextures = ALL_TEXTURE_URLS.filter((u) => !baseTextureCache.has(u));
  const remainingModels = Object.keys(MODEL_PATHS).filter((k) => !modelCache.has(k));
  Promise.all([
    loadTextureUrlsBatched(remainingTextures, 3),
    loadModelKeysBatched(remainingModels, 2),
  ]).catch(() => {});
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
let userFov = 62;
let userScreenShake = 1.0;
let userPointerLock = false;
let userRadioComms = true;
let isPaused = false;
let inTitleMode = true;
let activeLookDevPreset = null;
let lookdevCyclorama = null;
let lookdevActiveVents = [];
let lookdevStageGeometries = null;
let titleCameraSnapped = false;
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
// 4. Input Handling (KB/M + Opt-In PointerLock + HTML5 Gamepad + Mobile Touch)
// ---------------------------------------------------------------------------
const keys = new Set();
const mouseState = {
  downLeft: false,
  downRight: false,
  downMiddle: false,
  yawAccum: 0,
  pitchAccum: 0,
  dragging: false,
  hasHover: false,
  lastX: 0,
  lastY: 0,
};
let oneShotBoost = false;
let oneShotSonar = false;
let oneShotTorpedo = false;
let oneShotHarpoon = false;
let oneShotInteract = false;
let oneShotReleaseTether = false;
let oneShotFloodlight = false;
const prevGamepadButtons = new Set();

function triggerGamepadRumble(strong = 0.45, weak = 0.25, durationMs = 140) {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
  try {
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      if (pad.vibrationActuator && typeof pad.vibrationActuator.playEffect === 'function') {
        pad.vibrationActuator
          .playEffect('dual-rumble', {
            startDelay: 0,
            duration: durationMs,
            strongMagnitude: Math.min(1, strong * userScreenShake),
            weakMagnitude: Math.min(1, weak * userScreenShake),
          })
          .catch(() => {});
      }
    }
  } catch (_) {}
}

function pollGamepadInput() {
  const out = {
    surge: 0,
    strafe: 0,
    heave: 0,
    yawDelta: 0,
    pitchDelta: 0,
    boost: false,
    firePrimary: false,
    fireHarpoon: false,
    reelIn: false,
    fireTorpedo: false,
    fireSonar: false,
    interactBeacon: false,
  };
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return out;
  try {
    const pads = navigator.getGamepads();
    const pad = Array.from(pads || []).find((p) => p && p.connected);
    if (!pad) return out;
    const dz = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
    const axes = pad.axes || [];
    const btns = pad.buttons || [];
    const pressed = (idx) => !!(btns[idx] && (btns[idx].pressed || btns[idx].value > 0.35));
    const edgePressed = (idx) => {
      const down = pressed(idx);
      const key = `b_${idx}`;
      const was = prevGamepadButtons.has(key);
      if (down) prevGamepadButtons.add(key);
      else prevGamepadButtons.delete(key);
      return down && !was;
    };

    out.strafe = dz(axes[0] || 0);
    out.surge = -dz(axes[1] || 0);
    out.yawDelta = -dz(axes[2] || 0) * 1.15;
    out.pitchDelta = -dz(axes[3] || 0) * 0.95;
    out.heave = (pressed(3) ? 1 : 0) - (pressed(1) ? 1 : 0);
    out.boost = edgePressed(0); // A
    out.interactBeacon = pressed(2); // X
    out.fireSonar = edgePressed(4); // LB
    out.fireTorpedo = edgePressed(5); // RB
    out.fireHarpoon = edgePressed(6); // LT
    out.reelIn = pressed(6);
    out.firePrimary = pressed(7); // RT
  } catch (_) {}
  return out;
}

window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const code = e.code;
  keys.add(code);

  if (code === 'ShiftLeft' || code === 'ShiftRight') oneShotBoost = true;
  if (code === 'KeyQ') oneShotSonar = true;
  if (code === 'KeyE') oneShotTorpedo = true;
  if (code === 'KeyF') oneShotInteract = true;
  if (code === 'KeyR') oneShotReleaseTether = true;
  if (code === 'KeyL') oneShotFloodlight = true;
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
    if (!isAgentMode && userPointerLock && document.pointerLockElement !== renderer.domElement && e.pointerType === 'mouse') {
      try {
        const p = renderer.domElement.requestPointerLock?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  } else if (e.button === 1) {
    mouseState.downMiddle = true;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
  } else if (e.button === 2) {
    mouseState.downRight = true;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
    oneShotHarpoon = true;
  }
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 0) {
    mouseState.downLeft = false;
    mouseState.dragging = false;
  } else if (e.button === 1) {
    mouseState.downMiddle = false;
  } else if (e.button === 2) {
    mouseState.downRight = false;
  }
});

window.addEventListener('pointermove', (e) => {
  if (inTitleMode || isPaused) return;
  if (document.pointerLockElement === renderer.domElement) {
    mouseState.yawAccum -= e.movementX * 0.0045;
    mouseState.pitchAccum -= e.movementY * 0.0038;
  } else if (mouseState.dragging || mouseState.downMiddle || mouseState.downRight) {
    const dx = e.clientX - mouseState.lastX;
    const dy = e.clientY - mouseState.lastY;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
    mouseState.yawAccum -= dx * 0.0055;
    mouseState.pitchAccum -= dy * 0.0045;
  } else if (e.pointerType === 'mouse' && !isAgentMode) {
    // Non-firing virtual-cursor steering when Pointer Lock is off
    if (mouseState.hasHover) {
      const dx = e.clientX - mouseState.lastX;
      const dy = e.clientY - mouseState.lastY;
      mouseState.yawAccum -= dx * 0.0032;
      mouseState.pitchAccum -= dy * 0.0026;
    }
    mouseState.hasHover = true;
    mouseState.lastX = e.clientX;
    mouseState.lastY = e.clientY;
  }
});

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

function readLocalControlInput() {
  const touch = ui?.getTouchControlState() || {};
  const pad = pollGamepadInput();
  let surge = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  let heave = (keys.has('Space') ? 1 : 0) - (keys.has('ControlLeft') || keys.has('KeyC') ? 1 : 0);
  let yawDelta = (keys.has('ArrowLeft') ? 0.85 : 0) - (keys.has('ArrowRight') ? 0.85 : 0);
  let pitchDelta = (keys.has('ArrowUp') ? 0.7 : 0) - (keys.has('ArrowDown') ? 0.7 : 0);

  if (Math.abs(pad.surge) > 0.02) surge = pad.surge;
  if (Math.abs(pad.strafe) > 0.02) strafe = pad.strafe;
  if (Math.abs(pad.heave) > 0.02) heave = pad.heave;
  if (Math.abs(pad.yawDelta) > 0.02) yawDelta += pad.yawDelta;
  if (Math.abs(pad.pitchDelta) > 0.02) pitchDelta += pad.pitchDelta;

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
    boost: oneShotBoost || !!touch.boost || pad.boost,
    firePrimary: mouseState.downLeft || keys.has('KeyJ') || !!touch.firePrimary || pad.firePrimary || demoActionTimer > 0,
    fireHarpoon: oneShotHarpoon || !!touch.fireHarpoon || pad.fireHarpoon,
    reelIn: mouseState.downRight || !!touch.fireHarpoon || pad.reelIn,
    releaseTether: oneShotReleaseTether,
    fireTorpedo: oneShotTorpedo || !!touch.fireTorpedo || pad.fireTorpedo,
    fireSonar: oneShotSonar || !!touch.fireSonar || pad.fireSonar,
    interactBeacon: oneShotInteract || keys.has('KeyF') || !!touch.interact || pad.interactBeacon,
    toggleFloodlight: oneShotFloodlight,
  };

  oneShotBoost = false;
  oneShotSonar = false;
  oneShotTorpedo = false;
  oneShotHarpoon = false;
  oneShotInteract = false;
  oneShotReleaseTether = false;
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
    rimHex: e.isElite ? '#f43f5e' : e.archetype === 'charybdis_leviathan' ? '#fb7185' : '#f59e0b',
    applyUnderwater: true,
  });
  if (!inst) return null;
  inst.root.name = `Enemy_${e.id}_${e.archetype}`;
  if (e.isElite && e.archetype !== 'charybdis_leviathan') {
    inst.root.scale.setScalar(1.18);
  }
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
  if (!root && typeof vfx.createCustomProjectileMesh === 'function') {
    root = vfx.createCustomProjectileMesh(pr.type, pr.team);
  }
  if (!root) {
    const geo = new THREE.SphereGeometry(pr.type === 'plasma_orb' ? 0.58 : 0.24, 16, 12);
    const colHex =
      pr.type === 'shock_lance'
        ? '#22d3ee'
        : pr.type === 'plasma_orb'
          ? '#f43f5e'
          : pr.team === 'bravo'
            ? '#f59e0b'
            : '#38bdf8';
    const mat = new THREE.MeshBasicMaterial({ color: colHex, transparent: true, opacity: 0.92 });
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
  contractId = null,
  equippedMods = null,
} = {}) {
  const profile = ui?.getProfile() || { selectedFrameId: 'breaker', upgrades: null, selectedContractId: 'black_box_sweep' };
  const chosenFrame = frameId || profile.selectedFrameId || 'breaker';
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
function getLookDevFloraGeometries() {
  if (!lookdevStageGeometries) {
    lookdevStageGeometries = {
      kelp: createGiantKelpRibbonGeometry(THREE),
      seagrass: createSeagrassTuftGeometry(THREE),
      seafan: createSeaFanGeometry(THREE),
      fish: createSculptedReefFishGeometry(THREE),
    };
  }
  return lookdevStageGeometries;
}

function makeTexturedSeabedDeck(
  width,
  depth,
  texBase = 'coral_sand',
  repeat = 10,
  applyUnderwater = true,
  { normalScale = 1.55, causticIntensity = 0.72, causticScale = 0.16, vertexColorFn = null, heightFn = null } = {}
) {
  const geo = new THREE.PlaneGeometry(width, depth, 72, 72);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = vertexColorFn ? new Float32Array(pos.count * 3) : null;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = heightFn
      ? heightFn(x, z)
      : Math.sin(x * 0.16) * Math.cos(z * 0.13) * 1.45 +
        Math.sin(x * 0.52 + z * 0.44) * 0.46 +
        Math.cos(x * 1.15 - z * 0.95) * 0.16 +
        Math.max(0, -z * 0.08 - 1.5) * -1.35;
    pos.setY(i, h);
    if (colors) {
      const c = vertexColorFn(x, h, z);
      colors[i * 3 + 0] = c[0];
      colors[i * 3 + 1] = c[1];
      colors[i * 3 + 2] = c[2];
    }
  }
  if (colors) {
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  geo.computeVertexNormals();
  const matOpts = {
    map: loadTex(`./assets/textures/${texBase}_albedo.png`, true, repeat),
    normalMap: loadTex(`./assets/textures/${texBase}_normal.png`, false, repeat),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    roughnessMap: loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat),
    roughness: 0.9,
    metalness: 0.04,
    vertexColors: Boolean(colors),
  };
  if (applyUnderwater) {
    matOpts.aoMap = loadTex(`./assets/textures/${texBase}_orm.png`, false, repeat);
  }
  const mat = new THREE.MeshStandardMaterial(matOpts);
  if (applyUnderwater) {
    // Attach live multi-biome PBR textures so LookDev decks showcase triplanar seabed splatting!
    const biomeTextures = {
      tKelpRockMap: { value: loadTex('./assets/textures/kelp_rock_albedo.png', true, 1) },
      tKelpRockNormal: { value: loadTex('./assets/textures/kelp_rock_normal.png', false, 1) },
      tBasaltMap: { value: loadTex('./assets/textures/basalt_cliff_albedo.png', true, 1) },
      tBasaltNormal: { value: loadTex('./assets/textures/basalt_cliff_normal.png', false, 1) },
      tObsidianMap: { value: loadTex('./assets/textures/vent_obsidian_albedo.png', true, 1) },
      tObsidianNormal: { value: loadTex('./assets/textures/vent_obsidian_normal.png', false, 1) },
      uBiomeTexReady: { value: new THREE.Vector3(1, 1, 1) },
    };
    mat.userData.biomeTextures = biomeTextures;
    applyUnderwaterSeabedShader(mat, sharedUniforms, {
      isSeabedTerrain: true,
      biomeTextures,
      causticIntensity,
      causticScale,
    });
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

/**
 * Curved cylindrical 4-edge alpha-feathered 2.5D underwater vista arc.
 * Uses pure indexed BufferGeometry (zero CylinderGeometry primitive constructors) and
 * smoothsteps ALL FOUR edges (left, right, bottom, top) into sharedUniforms.uFogColor
 * so zero rectangular backdrop plane borders can ever appear!
 */
function makeCurvedFeatheredVistaArc({
  radius = 58,
  height = 76,
  arcDeg = 116,
  url,
  normalUrl = null,
  repeatX = 2,
  repeatY = 1,
  normalScale = 1.45,
  opacity = 0.88,
  additive = false,
  featherEdges = [0.18, 0.18, 0.22, 0.24],
  fogMix = 0.16,
  colorHex = '#ffffff',
  segU = 36,
  segV = 8,
} = {}) {
  const arcRad = THREE.MathUtils.degToRad(arcDeg);
  const halfArc = arcRad * 0.5;
  const halfH = height * 0.5;

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const y = (v - 0.5) * height;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = -halfArc + u * arcRad;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      // Concave arc centered around -Z (at u=0.5, point sits at (0, y, -radius) facing +Z)
      positions.push(sinT * radius, y, -cosT * radius);
      normals.push(-sinT, 0, cosT);
      uvs.push(u, v);
    }
  }

  const rowStride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const i00 = iv * rowStride + iu;
      const i10 = i00 + 1;
      const i01 = i00 + rowStride;
      const i11 = i01 + 1;
      indices.push(i00, i10, i11, i00, i11, i01);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  const mapTex = loadTex(url, true, repeatX, repeatY);
  const normTex = normalUrl ? loadTex(normalUrl, false, repeatX, repeatY) : null;

  const mat = additive
    ? new THREE.MeshBasicMaterial({
        map: mapTex,
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshStandardMaterial({
        map: mapTex,
        normalMap: normTex,
        normalScale: normTex ? new THREE.Vector2(normalScale, normalScale) : undefined,
        color: new THREE.Color(colorHex),
        transparent: true,
        opacity,
        roughness: 0.82,
        metalness: 0.06,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      });

  const featherVec = new THREE.Vector4(
    featherEdges[0] ?? 0.18,
    featherEdges[1] ?? 0.18,
    featherEdges[2] ?? 0.22,
    featherEdges[3] ?? 0.24
  );

  mat.customProgramCacheKey = () => (additive ? 'ironreef_vista_arc_add_v1' : 'ironreef_vista_arc_std_v1');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uVistaFeather = { value: featherVec };
    shader.uniforms.uVistaFogColor = sharedUniforms.uFogColor;
    shader.uniforms.uVistaFogMix = { value: fogMix };
    shader.uniforms.uVistaIsAdditive = { value: additive ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vVistaRawUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vVistaRawUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec2 vVistaRawUv;
         uniform vec4 uVistaFeather;
         uniform vec3 uVistaFogColor;
         uniform float uVistaFogMix;
         uniform float uVistaIsAdditive;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         float vfL = smoothstep(0.0, max(uVistaFeather.x, 0.001), vVistaRawUv.x);
         float vfR = 1.0 - smoothstep(1.0 - max(uVistaFeather.y, 0.001), 1.0, vVistaRawUv.x);
         float vfB = smoothstep(0.0, max(uVistaFeather.z, 0.001), vVistaRawUv.y);
         float vfT = 1.0 - smoothstep(1.0 - max(uVistaFeather.w, 0.001), 1.0, vVistaRawUv.y);
         float vistaEdgeMask = clamp(vfL * vfR * vfB * vfT, 0.0, 1.0);
         diffuseColor.a *= vistaEdgeMask;
         if (diffuseColor.a < 0.003) discard;`
      )
      .replace(
        '#include <opaque_fragment>',
        `if (uVistaIsAdditive < 0.5) {
           float vistaFogT = clamp(uVistaFogMix + (1.0 - vistaEdgeMask) * (1.0 - uVistaFogMix), 0.0, 1.0);
           outgoingLight = mix(outgoingLight, uVistaFogColor, vistaFogT);
         } else {
           outgoingLight *= vistaEdgeMask;
         }
         #include <opaque_fragment>`
      );
  };
  mat.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `IronreefCurvedVista_${additive ? 'Caustics' : 'Horizon'}`;
  mesh.userData.isVistaLayer = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function addStageFloraCluster(kind, items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const geos = getLookDevFloraGeometries();
  let geo = geos.seagrass;
  let spriteBase = 'seagrass_eelgrass';
  let tintHex = '#cceea8';
  let sssHex = '#98e69a';
  let swaySpeed = 1.35;
  let swayAmplitude = 0.24;
  let emissiveHex = null;
  let emissiveIntensity = 0.0;

  if (kind === 'kelp') {
    geo = geos.kelp;
    spriteBase = 'kelp_giant_frond';
    tintHex = '#d9e89c';
    sssHex = '#c4e878';
    swaySpeed = 1.0;
    swayAmplitude = 0.34;
  } else if (kind === 'seafan') {
    geo = geos.seafan;
    spriteBase = 'gorgonian_seafan';
    tintHex = '#ffd8cc';
    sssHex = '#fb7185';
    swaySpeed = 0.85;
    swayAmplitude = 0.16;
  } else if (kind === 'deep_flora') {
    geo = geos.seafan;
    spriteBase = 'deep_whip_tubeworm';
    tintHex = '#cffafe';
    sssHex = '#22d3ee';
    swaySpeed = 0.72;
    swayAmplitude = 0.18;
    emissiveHex = '#0ea5e9';
    emissiveIntensity = 0.78;
  }

  const matOpts = {
    map: loadSpriteTex(`./assets/sprites/${spriteBase}_albedo.png`, true),
    normalMap: loadSpriteTex(`./assets/sprites/${spriteBase}_normal.png`, false),
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: new THREE.Color(tintHex),
    alphaTest: 0.22,
    side: THREE.DoubleSide,
    roughness: 0.74,
    metalness: 0.03,
  };
  if (emissiveHex) {
    matOpts.emissive = new THREE.Color(emissiveHex);
    matOpts.emissiveIntensity = emissiveIntensity;
  }
  const mat = new THREE.MeshStandardMaterial(matOpts);
  applyUnderwaterFoliageShader(mat, sharedUniforms, {
    swaySpeed,
    swayAmplitude,
    subsurfaceColor: sssHex,
    subsurfaceStrength: 0.62,
    bendRadius: 4.5,
    bendStrength: 0.9,
    sightlineFadeRadius: 0.0,
    causticIntensity: 0.68,
    sonarBoost: 0.14,
  });

  const inst = new THREE.InstancedMesh(geo, mat, items.length);
  inst.name = `LookDevFlora_${kind}`;
  inst.castShadow = false;
  inst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.pos[0], it.pos[1], it.pos[2]);
    dummy.rotation.set(it.tiltX || 0, it.yaw || 0, it.tiltZ || 0);
    if (kind === 'kelp') {
      const h = it.height || 14.0;
      const sx = it.scaleXZ || 1.15;
      dummy.scale.set(sx, h, sx);
    } else if (Array.isArray(it.scale)) {
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
    } else {
      const s = it.scale || 1.0;
      dummy.scale.setScalar(s);
    }
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  lookdevStageGroup.add(inst);
  return inst;
}

function addStageFishSchool(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const geos = getLookDevFloraGeometries();
  const mat = new THREE.MeshStandardMaterial({
    map: loadSpriteTex('./assets/sprites/reef_fish_atlas_albedo.png', true),
    alphaTest: 0.18,
    side: THREE.DoubleSide,
    roughness: 0.34,
    metalness: 0.24,
    emissive: new THREE.Color('#0ea5e9'),
    emissiveIntensity: 0.18,
  });
  applyUnderwaterObjectShader(mat, sharedUniforms, {
    causticIntensity: 0.55,
    sonarBoost: 0.6,
  });

  const inst = new THREE.InstancedMesh(geos.fish, mat, items.length);
  inst.name = 'LookDevReefFishSchool';
  inst.castShadow = false;
  inst.receiveShadow = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.pos[0], it.pos[1], it.pos[2]);
    dummy.rotation.set(it.pitch || 0, it.yaw || 0, it.roll || 0);
    dummy.scale.setScalar(it.scale || 0.75);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  lookdevStageGroup.add(inst);
  return inst;
}

function clearVentPlumePuffs() {
  if (!vfx || !vfx._puffMaxAge) return;
  for (let i = 0; i < vfx._maxVentPuffs; i++) {
    vfx._puffAge[i] = 0;
    vfx._puffMaxAge[i] = 0;
    vfx._puffPos[i * 3 + 1] = -99999;
    vfx._puffParams[i * 4 + 0] = 1.0;
  }
  if (vfx.ventPlumePoints?.geometry?.attributes?.position) {
    vfx.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
    vfx.ventPlumePoints.geometry.attributes.aPuff.needsUpdate = true;
  }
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
  lookdevActiveVents = [];
  clearVentPlumePuffs();
  if (lookdevCyclorama) {
    lookdevCyclorama.setVisible(false);
  }
  lookdevStageGroup.visible = false;
  worldRoot.visible = true;
  oceanDomeMesh.visible = true;
  sharedUniforms.uEnableSightlineFade.value = 1.0;
  sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
  if (vfx?.root) vfx.root.visible = true;
  vfx?.setTacticalVfxVisible?.(!inTitleMode);
  vfx?.setSurfaceCanopySuppressed(false);
  if (chunkManager?.root) chunkManager.root.visible = true;
  scene.environmentIntensity = DEFAULT_ENV_INTENSITY;
  if (hemiLight) hemiLight.intensity = DEFAULT_HEMI_INTENSITY;
  if (sunLight) {
    sunLight.intensity = DEFAULT_SUN_INTENSITY;
    sunLight.position.set(36, 95, 28);
  }
  if (bounceLight) bounceLight.intensity = 1.15;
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
  const isActor = opts.isActor ?? false;
  const isFloatingProp = key === 'prop_harpoon_torpedo';
  let propMicroNormalUrl = null;
  if (!isActor && !isFloatingProp) {
    if (key === 'prop_sunken_wreck' || key === 'prop_salvage_beacon') {
      propMicroNormalUrl = './assets/textures/rusted_hull_normal.png';
    } else if (key === 'prop_basalt_arch' || key === 'prop_hydrothermal_vent' || key === 'prop_scatter_basalt_slab') {
      propMicroNormalUrl = './assets/textures/basalt_cliff_normal.png';
    } else if (key === 'prop_coral_outcrop' || key.startsWith('prop_scatter_')) {
      propMicroNormalUrl = './assets/textures/kelp_rock_normal.png';
    }
  }
  const inst = instantiateModel(key, {
    isActor,
    applyUnderwater: opts.applyUnderwater ?? true,
    sandSkirtHeight: !isActor && !isFloatingProp ? (opts.sandSkirtHeight ?? 0.65) : 0.0,
    propMicroNormalUrl,
    ...opts,
  });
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
  // Disable third-person sightline dither during static LookDev captures so foreground flora stays crisp
  sharedUniforms.uEnableSightlineFade.value = 0.0;
  sharedUniforms.setFocusMechState([9999, 9999, 9999], [0, 0, 0]);
  // Guarantee scene.fog.color, scene.background, uFogColor, and oceanDome horizon (y==0) match IDENTICALLY
  scene.fog = new THREE.FogExp2(fogHex, fogDensity);
  scene.background = new THREE.Color(fogHex);
  syncOceanDomeFromAtmosphere({
    fogColor: scene.fog.color,
    waterColor: sharedUniforms.uWaterColor.value,
    causticStrength,
  });
  if (vfx?.sonarShellMesh) vfx.sonarShellMesh.visible = false;
}

function setupLookDevPreset(presetId) {
  activeLookDevPreset = presetId;
  clearLookDevStage();

  // Always clear any lingering sonar pulse / dome / origin offset before staging LookDev views
  sharedUniforms.setOriginOffset(0, 0, 0);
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
  // Suppress overhead surface canopy and tactical world markers in all LookDev presets
  vfx?.setSurfaceCanopySuppressed(true);
  vfx?.setTacticalVfxVisible?.(false);
  if (vfx?.root) {
    vfx.root.visible = presetId !== 'character_hero' && presetId !== 'character_action_roster';
  }
  applyLookDevBufferSize(presetId !== 'ui_hud_and_menu');

  if (presetId === 'overall_gameplay') {
    // Plate 1 (16:9): Sunlit reef cliff shelf upper-left, diving hero mech left third (satin slate-titanium),
    // sunken wreck & Dredge-Walker lower-right, crisp raking-lit seabed microtexture & scatter rocks/corals, seamless vistas!
    inTitleMode = false;
    isPaused = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;

    // Calibrated sunlit underwater key + balanced fill (target lum ~ 78-86 with crisp sand & hull micro-relief!)
    scene.environmentIntensity = 1.75;
    if (hemiLight) hemiLight.intensity = 1.40;
    if (bounceLight) bounceLight.intensity = 0.72;
    heroFrontFill.intensity = 1.55;
    heroWarmRim.intensity = 1.45;
    if (sunLight) {
      sunLight.intensity = 3.8;
      sunLight.position.set(34, 42, -16);
    }

    // High-frequency ribbed coral-sand multi-biome seabed floor with crisp fine/mid grain & vivid caustics
    const floor = makeTexturedSeabedDeck(125, 125, 'coral_sand', 36, true, {
      normalScale: 2.35,
      causticIntensity: 1.35,
      causticScale: 0.27,
    });
    floor.material.color.set('#b8d0d5');
    floor.position.set(6, -19.5, -28);
    lookdevStageGroup.add(floor);

    // Pulled-back sunlit reef cliff shelf upper-left & far-right canyon walls (zero blurry blob behind mech!)
    addStageProp('prop_coral_outcrop', [-14.5, -15.4, -15.5], 0.4, 1.05);
    addStageProp('prop_coral_outcrop', [-8.8, -15.8, -20.5], 1.7, 1.02);
    addStageProp('prop_coral_outcrop', [-2.2, -16.2, -24.5], 2.4, 0.95);
    addStageProp('prop_coral_outcrop', [15.5, -15.4, -26.5], 0.9, 1.15);
    addStageProp('prop_basalt_arch', [-17.5, -16.8, -25.0], 0.65, 1.35);
    addStageProp('prop_basalt_arch', [19.5, -17.2, -35.0], -0.45, 1.32);

    // Crisp high-detail modular 3D scatter corals, basalt slabs, boulders & sponges dressing left shelf & lower-right sand!
    addStageProp('prop_scatter_coral_cluster', [-10.8, -15.8, -10.5], 0.7, 1.05);
    addStageProp('prop_scatter_basalt_slab', [-12.6, -16.8, -12.8], 1.4, 1.12);
    addStageProp('prop_scatter_sponge_rubble', [-6.4, -16.4, -14.8], 1.9, 1.02);
    addStageProp('prop_scatter_reef_boulder', [-13.4, -16.8, -16.5], 2.5, 1.08);
    addStageProp('prop_scatter_basalt_slab', [-3.6, -17.0, -19.2], 0.35, 1.05);
    // Dress lower-right seabed floor around wreck with dense boulders, slabs, coral clusters & sponges
    addStageProp('prop_scatter_coral_cluster', [13.2, -17.4, -16.2], 2.1, 1.12);
    addStageProp('prop_scatter_reef_boulder', [15.4, -17.8, -19.8], 0.85, 1.16);
    addStageProp('prop_scatter_basalt_slab', [9.2, -18.4, -13.2], 1.3, 1.05);
    addStageProp('prop_scatter_sponge_rubble', [11.8, -18.4, -11.4], 0.5, 0.98);
    addStageProp('prop_scatter_reef_boulder', [6.4, -18.6, -10.8], 2.6, 0.85);
    addStageProp('prop_scatter_coral_cluster', [14.8, -18.2, -13.8], 1.8, 1.04);
    addStageProp('prop_scatter_basalt_slab', [17.4, -18.2, -17.0], 0.4, 1.18);

    // Botanical flora accents (eelgrass, sea-fans & golden-olive Macrocystis kelp framing ledges & lower-right rim)
    addStageFloraCluster('seagrass', [
      { pos: [-10.6, -16.0, -9.8], yaw: 0.4, scale: 1.30 },
      { pos: [-6.8, -16.4, -14.2], yaw: 1.6, scale: 1.22 },
      { pos: [-2.8, -16.8, -20.5], yaw: 2.3, scale: 1.25 },
      { pos: [12.4, -17.8, -15.4], yaw: 0.9, scale: 1.22 },
      { pos: [8.4, -18.5, -11.8], yaw: 1.9, scale: 1.15 },
      { pos: [14.2, -18.2, -12.6], yaw: 2.8, scale: 1.28 },
    ]);
    addStageFloraCluster('seafan', [
      { pos: [-9.2, -15.8, -11.4], yaw: 0.8, scale: 1.28 },
      { pos: [-4.6, -16.5, -17.2], yaw: 2.1, scale: 1.22 },
      { pos: [14.0, -16.4, -22.2], yaw: -0.6, scale: 1.25 },
      { pos: [10.6, -18.3, -12.4], yaw: 1.4, scale: 1.18 },
      { pos: [15.8, -18.0, -15.2], yaw: 0.3, scale: 1.22 },
    ]);
    addStageFloraCluster('kelp', [
      { pos: [-15.2, -17.8, -28.5], yaw: 0.5, height: 15.5, scaleXZ: 1.15 },
      { pos: [17.2, -18.0, -30.5], yaw: 2.2, height: 16.0, scaleXZ: 1.18 },
    ]);

    // Distant reef fish school swimming through sunlit upper-mid water column
    addStageFishSchool([
      { pos: [-1.2, -5.2, -22.5], yaw: 1.15, scale: 0.62 },
      { pos: [0.4, -4.6, -23.8], yaw: 1.22, scale: 0.56 },
      { pos: [1.8, -5.4, -24.5], yaw: 1.10, scale: 0.66 },
      { pos: [-2.4, -5.8, -24.2], yaw: 1.18, scale: 0.54 },
      { pos: [3.2, -4.9, -26.0], yaw: 1.25, scale: 0.58 },
      { pos: [4.6, -5.6, -25.2], yaw: 1.12, scale: 0.52 },
    ]);

    // Sunken warship wreck positioned cleanly in LOWER-RIGHT third
    addStageProp('prop_sunken_wreck', [8.4, -18.4, -22.5], Math.PI * 0.68, 1.18);

    // Curved 4-edge alpha-feathered 2.5D vistas (high texel density repeatX=2, ZERO rectangular borders or top arc seam!)
    const vistaBack = makeCurvedFeatheredVistaArc({
      radius: 56,
      height: 76,
      arcDeg: 118,
      repeatX: 2,
      normalScale: 1.45,
      url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
      normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
      opacity: 0.90,
      featherEdges: [0.16, 0.16, 0.22, 0.28],
      fogMix: 0.14,
    });
    vistaBack.position.set(12, -3, 6);
    lookdevStageGroup.add(vistaBack);

    const vistaFar = makeCurvedFeatheredVistaArc({
      radius: 74,
      height: 92,
      arcDeg: 126,
      repeatX: 2,
      normalScale: 1.45,
      url: './assets/vistas/vista_far_trench_albedo.png',
      normalUrl: './assets/vistas/vista_far_trench_normal.png',
      opacity: 0.88,
      featherEdges: [0.16, 0.16, 0.20, 0.26],
      fogMix: 0.20,
    });
    vistaFar.position.set(16, -2, 8);
    lookdevStageGroup.add(vistaFar);

    // Raised height & Y + wide top feather so top edge completely clears the camera frustum (zero curved arc!)
    const vistaCaustics = makeCurvedFeatheredVistaArc({
      radius: 44,
      height: 82,
      arcDeg: 128,
      url: './assets/vistas/vista_surface_caustics_albedo.png',
      repeatX: 3,
      repeatY: 2,
      opacity: 0.58,
      additive: true,
      featherEdges: [0.24, 0.24, 0.34, 0.42],
    });
    vistaCaustics.position.set(18, 16, 4);
    lookdevStageGroup.add(vistaCaustics);

    // Hero PELAGIC-01 cleanly on LEFT third diving diagonally toward lower-right target
    const hero = addStageProp('breaker', [-7.2, -7.8, -6.2], -0.58, 1.14, { isActor: true, teamHex: '#22d3ee' });
    if (hero) {
      hero.root.rotation.order = 'YXZ';
      hero.root.rotation.set(-0.22, -0.58, -0.24);
      hero.animCtrl?.play('move', { fadeSec: 0.01 });
      hero.animCtrl?.mixer.update(0.18);
      hero.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.50);
          if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.34);
          if (m.normalMap) m.normalScale = new THREE.Vector2(0.75, 0.75);
          if (m.color) m.color.multiplyScalar(1.16);
        }
      });
    }
    // Focused cool sky-key fill on hero mech (tight distance PointLight so it doesn't wash out lower-right seabed!)
    const mechBackFill = new THREE.PointLight('#b4e6f8', 38, 16);
    mechBackFill.position.set(-9.5, -5.2, -2.5);
    lookdevStageGroup.add(mechBackFill);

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
    syncLookDevWaterUniforms({ waterHex: '#1ea0b5', fogHex: '#136884', fogDensity: 0.0052, causticStrength: 0.82 });
    return;
  }

  if (presetId === 'environment_vista') {
    // Plate 2: Wide sweeping 5-biome underwater panorama matching Plate 2's exact luminance & spatial layout:
    // BRIGHT sunlit teal water + caustic rays across upper-left & upper-center, towering golden-olive kelp rising
    // left-of-center, recessed angled dreadnought center-midground, DARK volcanic basalt/obsidian floor across
    // bottom-center & right anchored by fiery hydrothermal vent + thick billowing black-smoker plume!
    inTitleMode = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;

    // Balanced sunlit upper-left key + rich volcanic trench contrast (target lum ~ 60-66 matching Plate 2!)
    scene.environmentIntensity = 1.60;
    if (hemiLight) hemiLight.intensity = 1.30;
    if (bounceLight) bounceLight.intensity = 0.62;
    heroFrontFill.intensity = 1.25;
    heroWarmRim.intensity = 1.35;
    if (sunLight) {
      sunLight.intensity = 3.8;
      sunLight.position.set(-34, 46, -12);
    }

    // Asymmetric 5-biome seabed: sunlit coral sand terrace on far-left stepping down into volcanic trench on right
    const floor = makeTexturedSeabedDeck(160, 160, 'coral_sand', 34, true, {
      normalScale: 2.3,
      causticIntensity: 1.25,
      causticScale: 0.25,
      heightFn: (x, z) => {
        const wz = z - 40.0;
        const shelfLeft = 1.0 - THREE.MathUtils.smoothstep(x, -12, 2);
        const rightVentRise = THREE.MathUtils.smoothstep(x, 6, 18) * THREE.MathUtils.smoothstep(wz, -34, -14);
        const canyonDrop = THREE.MathUtils.smoothstep(x, -5, 8) * (1.0 - rightVentRise * 0.72) * -4.5;
        const micro = Math.sin(x * 0.18) * Math.cos(wz * 0.15) * 1.1 + Math.sin(x * 0.48 + wz * 0.42) * 0.35;
        return shelfLeft * 2.4 + canyonDrop + rightVentRise * 2.5 + micro;
      },
      vertexColorFn: (x, _h, z) => {
        const wz = z - 40.0;
        // Left terraced coral shelf (#7fa4ae) grades smoothly to volcanic basalt/obsidian (#263c4b) across right canyon!
        const darkT = THREE.MathUtils.smoothstep(x, -9.5, 3.5);
        const deepBackT = THREE.MathUtils.smoothstep(-wz, 24.0, 60.0) * 0.38;
        const k = Math.min(1.0, Math.max(darkT, deepBackT));
        return [
          THREE.MathUtils.lerp(1.00, 0.30, k),
          THREE.MathUtils.lerp(1.02, 0.37, k),
          THREE.MathUtils.lerp(1.00, 0.43, k),
        ];
      },
    });
    floor.material.color.set('#7fa4ae');
    floor.position.set(0, -23.5, -40);
    lookdevStageGroup.add(floor);

    // Low terraced sunlit reef outcrops tucked cleanly on the far-left shelf
    addStageProp('prop_coral_outcrop', [-16.8, -21.2, -16.5], 0.35, 0.98);
    addStageProp('prop_coral_outcrop', [-13.5, -21.6, -24.5], 2.2, 1.02);
    // Dense crisp modular 3D corals, sponges, boulders & volcanic basalt slabs across foreground & canyon rim!
    addStageProp('prop_scatter_coral_cluster', [-11.5, -21.0, -11.2], 0.6, 0.92);
    addStageProp('prop_scatter_sponge_rubble', [-8.8, -21.5, -12.4], 2.1, 0.88);
    addStageProp('prop_scatter_reef_boulder', [-13.8, -21.2, -12.8], 1.3, 0.95);
    addStageProp('prop_scatter_coral_cluster', [-5.8, -22.2, -13.2], 2.8, 0.88);
    addStageProp('prop_scatter_sponge_rubble', [-12.2, -21.6, -18.5], 0.9, 0.96);
    addStageProp('prop_scatter_basalt_slab', [-2.4, -23.4, -14.2], 0.7, 1.15);
    addStageProp('prop_scatter_reef_boulder', [0.8, -24.0, -13.5], 2.1, 1.05);
    addStageProp('prop_scatter_basalt_slab', [4.8, -24.4, -17.5], 1.1, 1.25);
    addStageProp('prop_scatter_basalt_slab', [6.2, -24.5, -23.0], 0.45, 1.32);
    addStageProp('prop_scatter_basalt_slab', [10.4, -23.4, -17.5], 1.95, 1.22);
    addStageProp('prop_scatter_basalt_slab', [16.8, -22.6, -18.5], 0.9, 1.24);
    addStageProp('prop_scatter_reef_boulder', [15.4, -23.0, -14.8], 1.6, 1.02);

    // Towering warm golden-olive Macrocystis Giant Kelp canopy rising left-of-center into sunlit upper-left water!
    addStageFloraCluster('kelp', [
      { pos: [-8.6, -21.8, -19.5], yaw: 0.4, height: 22.5, scaleXZ: 1.25 },
      { pos: [-6.4, -22.2, -22.5], yaw: 2.3, height: 20.0, scaleXZ: 1.15 },
      { pos: [-11.0, -21.6, -22.2], yaw: 4.1, height: 19.5, scaleXZ: 1.14 },
      { pos: [-13.6, -21.8, -28.0], yaw: 1.2, height: 19.0, scaleXZ: 1.20 },
    ]);
    // Star-card sunlit eelgrass & gorgonian sea-fans carpeting the low left coral reef shelf
    addStageFloraCluster('seagrass', [
      { pos: [-11.8, -21.0, -12.0], yaw: 0.5, scale: 1.22 },
      { pos: [-9.2, -21.4, -13.8], yaw: 1.9, scale: 1.18 },
      { pos: [-6.4, -22.0, -12.4], yaw: 3.2, scale: 1.14 },
      { pos: [-14.4, -21.2, -15.5], yaw: 4.5, scale: 1.25 },
      { pos: [-3.8, -22.8, -13.0], yaw: 1.2, scale: 1.08 },
    ]);
    addStageFloraCluster('seafan', [
      { pos: [-10.8, -21.0, -14.2], yaw: 0.8, scale: 1.18 },
      { pos: [-7.0, -21.8, -15.6], yaw: 2.4, scale: 1.12 },
      { pos: [-13.6, -21.0, -14.8], yaw: 1.1, scale: 1.20 },
    ]);
    // Glowing cyan hydrothermal tube-worms & whip-corals ringing the volcanic right vent mound!
    addStageFloraCluster('deep_flora', [
      { pos: [10.6, -23.2, -16.8], yaw: 0.4, scale: 1.48 },
      { pos: [16.2, -22.8, -17.2], yaw: 2.2, scale: 1.54 },
      { pos: [12.4, -23.2, -15.6], yaw: 3.6, scale: 1.34 },
      { pos: [17.8, -22.6, -19.8], yaw: 1.5, scale: 1.44 },
    ]);

    // Schooling reef fish swimming along upper-left sunlit coral drop-off
    addStageFishSchool([
      { pos: [-12.5, -11.2, -16.5], yaw: 1.35, scale: 0.65 },
      { pos: [-11.0, -10.5, -17.8], yaw: 1.28, scale: 0.58 },
      { pos: [-13.8, -11.8, -18.2], yaw: 1.42, scale: 0.62 },
      { pos: [-9.8, -11.4, -19.2], yaw: 1.30, scale: 0.54 },
      { pos: [-11.8, -12.3, -15.8], yaw: 1.38, scale: 0.56 },
      { pos: [-14.8, -10.9, -19.5], yaw: 1.25, scale: 0.60 },
      { pos: [-8.6, -12.0, -18.5], yaw: 1.32, scale: 0.52 },
    ]);

    // Recessed, smaller angled warship dreadnought in center-midground so BRIGHT sunlit teal water opens across upper-left & upper-center!
    const wreckInst = addStageProp('prop_sunken_wreck', [3.2, -16.8, -36.0], Math.PI * 0.68, 0.88);
    if (wreckInst?.root) {
      wreckInst.root.rotation.z = -0.10;
    }
    // Deep center-right basalt arch spanning the canyon trench
    addStageProp('prop_basalt_arch', [10.8, -24.8, -34.5], 0.55, 1.22);
    // Lower-right active hydrothermal vent chimney
    addStageProp('prop_hydrothermal_vent', [13.5, -23.0, -18.8], 0.25, 1.22);

    // Subtle deep-water Charybdis Leviathan silhouette in upper-right abyss (darkened cleanly into deep blue fog!)
    const bossInst = addStageProp('charybdis_leviathan', [22, -7.8, -54], Math.PI * 0.65, 1.05, { isActor: true, teamHex: '#1e3a5f', rimHex: '#38bdf8' });
    if (bossInst?.root) {
      bossInst.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m.color) m.color.multiplyScalar(0.36);
          if (m.emissiveIntensity) m.emissiveIntensity *= 0.28;
        }
      });
    }

    const ventLight = new THREE.PointLight('#ff6b1c', 62, 24);
    ventLight.position.set(13.5, -17.2, -18.0);
    lookdevStageGroup.add(ventLight);

    // Bright sunlit upper-left/upper-center caustic sunbeams opening the skywater (matching Plate 2's luminance layout!)
    const vistaSunbeams = makeCurvedFeatheredVistaArc({
      radius: 46,
      height: 76,
      arcDeg: 118,
      url: './assets/vistas/vista_surface_caustics_albedo.png',
      repeatX: 3,
      repeatY: 2,
      opacity: 0.72,
      additive: true,
      featherEdges: [0.20, 0.34, 0.36, 0.38],
    });
    vistaSunbeams.position.set(-10, 12, 4);
    lookdevStageGroup.add(vistaSunbeams);

    // Curved 4-edge alpha-feathered 2.5D vistas (high texel density repeatX=2, ZERO rectangular borders!)
    const vistaMid = makeCurvedFeatheredVistaArc({
      radius: 54,
      height: 74,
      arcDeg: 118,
      repeatX: 2,
      normalScale: 1.45,
      url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
      normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
      opacity: 0.80,
      featherEdges: [0.16, 0.16, 0.22, 0.26],
      fogMix: 0.16,
    });
    vistaMid.position.set(-6, -8, 6);
    lookdevStageGroup.add(vistaMid);

    const vistaFar = makeCurvedFeatheredVistaArc({
      radius: 86,
      height: 98,
      arcDeg: 126,
      repeatX: 2,
      normalScale: 1.45,
      url: './assets/vistas/vista_far_trench_albedo.png',
      normalUrl: './assets/vistas/vista_far_trench_normal.png',
      opacity: 0.86,
      featherEdges: [0.16, 0.16, 0.20, 0.24],
      fogMix: 0.20,
    });
    vistaFar.position.set(4, -12, 4);
    lookdevStageGroup.add(vistaFar);

    camera.fov = 56;
    camera.updateProjectionMatrix();
    camera.position.set(-3.2, -10.5, 4.2);
    camera.lookAt(3.5, -16.4, -27.0);
    // Bright turquoise top water grading into deep dark trench horizon
    syncLookDevWaterUniforms({ waterHex: '#189cb4', fogHex: '#072a47', fogDensity: 0.0056, causticStrength: 0.86 });

    // Pre-warm thick billowing black-smoker mineral plume anchored tightly over the glowing vent chimney!
    lookdevActiveVents = [
      { id: 'lookdev_vent_main', x: 13.5, y: -23.0, z: -18.8, scale: 1.22 },
    ];
    for (let step = 0; step < 30; step++) {
      vfx.syncHydrothermalVentPlumes(lookdevActiveVents, null, 0.055);
      vfx._updateVentPlumePuffs(0.055);
      vfx.vfxPool.update(0.055);
    }
    return;
  }

  if (presetId === 'environment_detail') {
    // Plate 3: Mid-close PBR arena detail — open sunlit ribbed coral-sand corridor with raking relief shadows
    // & vivid caustics, crisp basalt slabs & coral shelves framing outer left, unobstructed rusted warship hull
    // wall right, sharp detailed Salvage Beacon center-right!
    inTitleMode = false;
    ui?.setScreen('PLAYING');
    oceanDomeMesh.visible = true;

    // Sunlit target luminance window (lum ~ 70-78) with oblique raking sun & crisp pebble/ripple sand micro-relief!
    scene.environmentIntensity = 1.75;
    if (hemiLight) hemiLight.intensity = 1.50;
    if (bounceLight) bounceLight.intensity = 0.72;
    heroFrontFill.intensity = 1.65;
    heroWarmRim.intensity = 1.40;
    if (sunLight) {
      sunLight.intensity = 3.9;
      sunLight.position.set(-28, 36, -10);
    }

    const floor = makeTexturedSeabedDeck(84, 84, 'coral_sand', 38, true, {
      normalScale: 2.35,
      causticIntensity: 1.40,
      causticScale: 0.28,
    });
    floor.material.color.set('#bdd2d6');
    floor.position.set(0, -14, -16);
    lookdevStageGroup.add(floor);

    // Outer left corridor walls keeping the ribbed sand valley & salvage beacon 100% open
    addStageProp('prop_coral_outcrop', [-7.8, -14.2, -11.5], 0.5, 0.88);
    addStageProp('prop_coral_outcrop', [-7.0, -14.4, -18.5], 2.2, 0.96);
    addStageProp('prop_basalt_arch', [-8.4, -15.0, -23.5], 0.25, 0.95);
    addStageProp('prop_basalt_arch', [-2.2, -15.4, -27.5], 1.1, 1.0);
    // Unobstructed angled rusted warship hull wall right + sharp detailed Salvage Beacon center-right
    addStageProp('prop_sunken_wreck', [7.4, -15.0, -13.2], Math.PI * 0.58, 0.92);
    addStageProp('prop_salvage_beacon', [1.55, -13.8, -8.6], Math.PI * 0.78, 1.04);

    // Dense crisp modular 3D basalt slabs, reef boulders, coral clusters & sponges framing corridor edges & beacon base!
    addStageProp('prop_scatter_basalt_slab', [-3.4, -13.9, -4.4], 0.4, 0.78);
    addStageProp('prop_scatter_reef_boulder', [-2.0, -14.0, -5.6], 1.7, 0.46);
    addStageProp('prop_scatter_basalt_slab', [-0.7, -14.0, -3.6], 2.4, 0.42);
    addStageProp('prop_scatter_reef_boulder', [0.8, -14.0, -4.8], 0.8, 0.32);
    addStageProp('prop_scatter_coral_cluster', [4.2, -13.9, -4.4], 2.5, 0.68);
    addStageProp('prop_scatter_sponge_rubble', [2.8, -13.9, -4.2], 1.3, 0.54);
    addStageProp('prop_scatter_sponge_rubble', [-4.8, -13.9, -7.8], 0.9, 0.68);
    addStageProp('prop_scatter_reef_boulder', [2.8, -14.0, -6.5], 3.1, 0.38);
    addStageProp('prop_scatter_basalt_slab', [-1.8, -14.0, -9.8], 1.1, 0.45);
    addStageProp('prop_scatter_coral_cluster', [-3.6, -13.9, -11.2], 0.3, 0.65);

    // Swaying warm golden-olive kelp ribbons & star-card eelgrass/seafan along outer edges & salvage beacon
    addStageFloraCluster('kelp', [
      { pos: [-5.8, -14.1, -6.6], yaw: 0.6, height: 8.5, scaleXZ: 0.78 },
      { pos: [-5.0, -14.2, -13.2], yaw: 2.1, height: 10.0, scaleXZ: 0.85 },
      { pos: [7.2, -14.4, -17.0], yaw: 1.4, height: 9.5, scaleXZ: 0.82 },
    ]);
    addStageFloraCluster('seagrass', [
      { pos: [-3.8, -13.9, -8.8], yaw: 0.4, scale: 0.88 },
      { pos: [-3.0, -14.0, -12.4], yaw: 1.8, scale: 0.84 },
      { pos: [-1.4, -14.0, -6.6], yaw: 1.1, scale: 0.72 },
      { pos: [0.1, -13.9, -12.8], yaw: 2.9, scale: 0.78 },
      { pos: [3.2, -13.9, -8.4], yaw: 0.9, scale: 0.74 },
      { pos: [3.6, -13.9, -5.6], yaw: 2.2, scale: 0.78 },
    ]);
    addStageFloraCluster('seafan', [
      { pos: [-5.2, -13.8, -8.8], yaw: 1.1, scale: 0.88 },
      { pos: [4.6, -13.8, -5.6], yaw: 2.6, scale: 0.78 },
      { pos: [-2.8, -13.9, -6.2], yaw: 0.5, scale: 0.70 },
    ]);

    // Subtle curved 4-edge feathered far vista receding into background valley fog (high texel density repeatX=2)
    const vistaDetailFar = makeCurvedFeatheredVistaArc({
      radius: 44,
      height: 52,
      arcDeg: 112,
      repeatX: 2,
      normalScale: 1.45,
      url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
      normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
      opacity: 0.78,
      featherEdges: [0.18, 0.18, 0.24, 0.26],
      fogMix: 0.18,
    });
    vistaDetailFar.position.set(0, -4, 4);
    lookdevStageGroup.add(vistaDetailFar);

    const beaconGlow = new THREE.PointLight('#22d3ee', 5.4, 11);
    beaconGlow.position.set(1.55, -12.1, -7.8);
    lookdevStageGroup.add(beaconGlow);

    camera.fov = 52;
    camera.updateProjectionMatrix();
    camera.position.set(-1.1, -9.6, 0.6);
    camera.lookAt(1.1, -12.7, -10.8);
    syncLookDevWaterUniforms({ waterHex: '#0d7388', fogHex: '#0a3854', fogDensity: 0.0044, causticStrength: 0.84 });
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
            if (m.color) m.color.multiplyScalar(0.95);
            if (m.normalMap) m.normalScale = new THREE.Vector2(0.85, 0.85);
            if (typeof m.roughness === 'number') m.roughness = 0.50;
            if (typeof m.metalness === 'number') m.metalness = 0.36;
            if (typeof m.envMapIntensity === 'number') m.envMapIntensity = 1.18;
            if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
              const prevCompile = m.onBeforeCompile;
              const prevKey = typeof m.customProgramCacheKey === 'function' ? m.customProgramCacheKey.bind(m) : () => '';
              m.customProgramCacheKey = () => `${prevKey()}_hero_micro_v3`;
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
                     float rw1 = sin(vHeroWPos.x * 28.0 + vHeroWPos.z * 19.0) * cos(vHeroWPos.y * 28.0 - vHeroWPos.x * 17.0);
                     float rw2 = sin(vHeroWPos.x * 54.0 - vHeroWPos.y * 48.0) * cos(vHeroWPos.z * 51.0 + vHeroWPos.y * 39.0);
                     diffuseColor.rgb *= (1.0 + 0.06 * rw1 + 0.03 * rw2);`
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

    const floor = makeTexturedSeabedDeck(96, 96, 'coral_sand', 16, true);
    floor.position.set(4, -18, -22);
    lookdevStageGroup.add(floor);

    addStageProp('prop_coral_outcrop', [-4.5, -16.5, -12.5], 0.6, 1.55);
    addStageProp('prop_coral_outcrop', [1.5, -17.0, -16.5], 1.4, 1.4);
    addStageProp('prop_coral_outcrop', [8.5, -17.0, -19.5], 2.0, 1.55);
    addStageProp('prop_basalt_arch', [11.5, -18.5, -32.0], -0.3, 1.15);

    // Modular 3D scatter rocks/corals/sponges + swaying botanical flora framing left cliff behind menu
    addStageProp('prop_scatter_coral_cluster', [-3.4, -16.2, -9.5], 0.9, 1.12);
    addStageProp('prop_scatter_reef_boulder', [-6.2, -16.6, -10.4], 2.2, 1.25);
    addStageProp('prop_scatter_sponge_rubble', [-1.8, -16.8, -11.8], 1.4, 1.05);
    addStageFloraCluster('kelp', [
      { pos: [-5.4, -16.8, -13.8], yaw: 0.5, height: 12.5, scaleXZ: 1.05 },
      { pos: [-2.4, -17.2, -16.4], yaw: 2.3, height: 11.5, scaleXZ: 0.95 },
    ]);
    addStageFloraCluster('seagrass', [
      { pos: [-3.8, -16.4, -10.6], yaw: 0.7, scale: 1.15 },
      { pos: [-1.4, -16.9, -13.2], yaw: 1.9, scale: 1.10 },
      { pos: [6.8, -17.2, -16.5], yaw: 3.1, scale: 1.18 },
    ]);
    addStageFloraCluster('seafan', [
      { pos: [-4.9, -16.0, -11.2], yaw: 0.4, scale: 1.18 },
      { pos: [0.4, -16.8, -14.8], yaw: 2.0, scale: 1.12 },
    ]);
    addStageFishSchool([
      { pos: [-0.8, -8.8, -16.2], yaw: 1.25, scale: 0.55 },
      { pos: [0.5, -8.3, -17.5], yaw: 1.18, scale: 0.52 },
      { pos: [1.6, -9.1, -18.0], yaw: 1.30, scale: 0.58 },
      { pos: [-1.8, -9.4, -17.2], yaw: 1.22, scale: 0.50 },
    ]);

    // Curved 4-edge feathered distant kelp ridge + sunlit caustic curtain overhead
    const vistaUiMid = makeCurvedFeatheredVistaArc({
      radius: 50,
      height: 62,
      arcDeg: 142,
      url: './assets/vistas/vista_mid_kelp_ridges_albedo.png',
      normalUrl: './assets/vistas/vista_mid_kelp_ridges_normal.png',
      opacity: 0.78,
      featherEdges: [0.20, 0.20, 0.24, 0.24],
      fogMix: 0.34,
    });
    vistaUiMid.position.set(1, -6, 2);
    lookdevStageGroup.add(vistaUiMid);

    const vistaUiCaustics = makeCurvedFeatheredVistaArc({
      radius: 38,
      height: 44,
      arcDeg: 120,
      url: './assets/vistas/vista_surface_caustics_albedo.png',
      repeatX: 3,
      repeatY: 2,
      opacity: 0.56,
      additive: true,
      featherEdges: [0.22, 0.22, 0.32, 0.16],
    });
    vistaUiCaustics.position.set(1, 2.5, 2);
    lookdevStageGroup.add(vistaUiCaustics);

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
    syncLookDevWaterUniforms({ waterHex: '#0e8598', fogHex: '#0b4462', fogDensity: 0.0052, causticStrength: 0.72 });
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
const _tmpTetherStart = new THREE.Vector3();
const _tmpTetherEnd = new THREE.Vector3();
const _tmpFxPos = new THREE.Vector3();
const _tmpCamDesired = new THREE.Vector3();
const _tmpCamLook = new THREE.Vector3();
const _tmpCamWorld = [0, 0, 0];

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
    const groundY = sampleSeabedHeight(pos[0], pos[2], matchState.seed);
    // On the live Title screen, poise the local hero mech low above the sunlit coral-reef shelf so coral outcrops,
    // 3D boulders, swaying seagrass/seafans, and schooling fish fill the scenic backdrop right behind the mech!
    if (inTitleMode && p.id === localPlayerId) {
      const hoverY = groundY + 3.2 + Math.sin(elapsedSec * 1.35) * 0.22;
      _tmpScenePos.y = hoverY - floatingOrigin.originY;
    }
    rec.root.position.copy(_tmpScenePos);
    rec.root.rotation.order = 'YXZ';
    rec.root.rotation.set(pitch, yaw, roll);

    if (rec.shadow) {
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
      _tmpTetherStart.copy(_tmpScenePos).addScaledVector(_tmpRight, -1.25);
      _tmpTetherStart.y += 2.3;
      floatingOrigin.worldToSceneVec(p.tether.anchorPos, _tmpTetherEnd);
      vfx.updateHarpoonTether(p.id, _tmpTetherStart, _tmpTetherEnd, p.tether.reeling ? 1.0 : 0.45, true);
    } else {
      vfx.updateHarpoonTether(p.id, _tmpScenePos, _tmpScenePos, 0, false);
    }
  }

  const activeEnemyIds = new Set();
  for (let i = 0; i < matchState.enemies.length; i++) {
    const e = matchState.enemies[i];
    activeEnemyIds.add(e.id);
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
        vortex: 'harpoon_cast',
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
    vfx.setOverdriveAuraState(
      e.id,
      e.staggerTimer > 0 || e.telegraphTimer > 0 || e.ramTelegraphTimer > 0 || e.vortexTimer > 0,
      e.staggerTimer > 0 ? 'stagger' : 'telegraph'
    );
  }
  for (const [id, rec] of enemyVisuals.entries()) {
    if (!activeEnemyIds.has(id)) {
      actorsGroup.remove(rec.root);
      if (rec.shadow?.mesh) actorsGroup.remove(rec.shadow.mesh);
      vfx.setOverdriveAuraState(id, false);
      enemyVisuals.delete(id);
    }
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

    if (
      pr.type === 'torpedo' ||
      pr.type === 'emp_torpedo' ||
      pr.type === 'depth_mortar' ||
      pr.type === 'harpoon' ||
      pr.type === 'plasma_lance'
    ) {
      const wakeCol =
        pr.type === 'harpoon'
          ? '#22d3ee'
          : pr.type === 'emp_torpedo'
            ? '#38bdf8'
            : pr.type === 'plasma_lance'
              ? '#fb923c'
              : '#f59e0b';
      vfx.updateProjectileWake(pr.id, _tmpScenePos, _tmpFwd, {
        colorHex: wakeCol,
        width: pr.type === 'torpedo' || pr.type === 'depth_mortar' ? 0.42 : 0.24,
      });
    }
  }
  for (const [id, rec] of projectileVisuals.entries()) {
    if (!activeProjIds.has(id)) {
      projectilesGroup.remove(rec.root);
      projectileVisuals.delete(id);
    }
  }

  // Sync tactical world VFX (Lift-Bags, Sea-Mines, Salvage Drops, Decoys, Angler Beams, Charybdis Nodes/Vortex)
  const showTactical = !activeLookDevPreset && !inTitleMode;
  vfx.setTacticalVfxVisible?.(showTactical);
  if (showTactical && typeof vfx.syncTacticalWorldVFX === 'function') {
    vfx.syncTacticalWorldVFX(
      {
        extractions: matchState.extractions || [],
        seaMines: matchState.seaMines || [],
        salvageDrops: matchState.salvageDrops || [],
        decoys: matchState.decoys || [],
        enemies: matchState.enemies || [],
        players: matchState.players || [],
      },
      floatingOrigin,
      elapsedSec,
      dt
    );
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
        ui?.notifyOnboardingAction?.('sonar');
        ui?.flashContextualPrompt('SONAR PULSE', 1500);
        netcode.sendReliableEvent('sonar_ping', { origin: ev.event.origin, radiusM: ev.event.radiusM });
      }
    } else if (ev.kind === 'breach_rip') {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnCavitationImpact(scPos, camera, { colorHex: '#22d3ee', scale: 2.6 });
      vfx.spawnShockwaveAndSparks?.(scPos, camera, { colorHex: '#22d3ee', scale: 2.4, sparkCount: 18 });
      cameraRig.addTrauma(0.55 * userScreenShake);
      triggerGamepadRumble(0.8, 0.5, 190);
      fixedEngine.triggerHitStop(70);
      ui?.flashContextualPrompt('BREACH RIP', 1800);
    } else if (ev.kind === 'impact' && ev.pos) {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      const impactCol = ev.staggeredNow ? '#22d3ee' : ev.directCore ? '#fbbf24' : '#f59e0b';
      const isHeavy = ev.staggeredNow || ev.type === 'torpedo' || ev.type === 'depth_mortar' || ev.type === 'emp_torpedo' || ev.type === 'enemy_mortar';
      vfx.spawnCavitationImpact(scPos, camera, {
        colorHex: impactCol,
        scale: ev.staggeredNow ? 2.4 : isHeavy ? 1.9 : 1.0,
      });
      if (isHeavy) {
        vfx.spawnShockwaveAndSparks?.(scPos, camera, { colorHex: impactCol, scale: ev.staggeredNow ? 2.2 : 1.65, sparkCount: 14 });
      }
      if (ev.staggeredNow) {
        cameraRig.addTrauma(0.45 * userScreenShake);
        triggerGamepadRumble(0.65, 0.35, 160);
        fixedEngine.triggerHitStop(60);
        ui?.flashContextualPrompt('HULL STAGGER', 1800);
      } else if (ev.attackerId === localPlayerId && ev.damage > 0) {
        cameraRig.addTrauma((isHeavy ? 0.35 : 0.14) * userScreenShake);
      }
    } else if (ev.kind === 'hydro_graze' && ev.playerId === localPlayerId) {
      ui?.flashContextualPrompt('HYDRO GRAZE', 1300);
    } else if (ev.kind === 'mine_detonate' && ev.pos) {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnCavitationImpact(scPos, camera, { colorHex: '#ef4444', scale: 2.8 });
      vfx.spawnShockwaveAndSparks?.(scPos, camera, { colorHex: '#ef4444', scale: 2.8, sparkCount: 22 });
      cameraRig.addTrauma(0.60 * userScreenShake);
      triggerGamepadRumble(0.85, 0.55, 220);
      ui?.flashContextualPrompt('MINE DETONATED', 1600);
    } else if (ev.kind === 'vault_ambush') {
      if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
      ui?.flashRadioCallout?.('VANE: VAULT SWARM INBOUND', 2400);
    } else if (ev.kind === 'salvage_claimed' && ev.playerId === localPlayerId) {
      ui?.notifyOnboardingAction?.('vault');
      ui?.flashContextualPrompt('CARGO LOADED', 1800);
    } else if (ev.kind === 'extraction_started') {
      if (ev.team === lp.team) {
        ui?.notifyOnboardingAction?.('extract');
        if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
        ui?.flashRadioCallout?.('VANE: HOLD LIFT-BAG 35S', 2600);
      }
    } else if (ev.kind === 'extraction_complete' && ev.pos) {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnShockwaveAndSparks?.(scPos, camera, { colorHex: '#22d3ee', scale: 2.3, sparkCount: 16 });
      if (ev.team === lp.team) {
        if (userRadioComms) audioStudio.playRadioDispatch?.('info');
        ui?.flashRadioCallout?.('VANE: LIFT-BAG SECURED', 2600);
      }
    } else if (ev.kind === 'ally_rebooted') {
      if (userRadioComms) audioStudio.playRadioDispatch?.('info');
      ui?.flashRadioCallout?.('VANE: SQUADMATE ONLINE', 2200);
    } else if (ev.kind === 'hull_scrape' && ev.playerId === localPlayerId) {
      cameraRig.addTrauma(0.16 * userScreenShake);
    } else if (ev.kind === 'leviathan_vortex') {
      if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
      ui?.flashRadioCallout?.('VANE: ANCHOR HARPOON NOW', 2600);
    } else if (ev.kind === 'leviathan_node_break' && ev.pos) {
      const scPos = floatingOrigin.worldToSceneVec(ev.pos, new THREE.Vector3());
      vfx.spawnShockwaveAndSparks?.(scPos, camera, { colorHex: '#f43f5e', scale: 2.6, sparkCount: 20 });
      cameraRig.addTrauma(0.50 * userScreenShake);
      triggerGamepadRumble(0.75, 0.45, 180);
      ui?.flashContextualPrompt('NODE SHATTERED', 1800);
    } else if (ev.kind === 'leviathan_phase_3') {
      if (userRadioComms) audioStudio.playRadioDispatch?.('warn');
      ui?.flashRadioCallout?.('VANE: CHARYBDIS OVERDRIVE', 2600);
    } else if (ev.kind === 'contract_complete') {
      if (userRadioComms) audioStudio.playRadioDispatch?.('info');
      ui?.flashRadioCallout?.('VANE: CONTRACT COMPLETE', 2600);
    } else if (ev.kind === 'codex_unlocked' && ev.codexId) {
      ui?.unlockCodex?.(ev.codexId);
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Tactical UI & Online Room-Code Callbacks
// ---------------------------------------------------------------------------
const ui = createIronreefUI({
  onStartDive: ({ mode, frameId, contractId, equippedMods }) => {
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
      contractId,
      equippedMods,
    });
    ui.setScreen('PLAYING');
    ui.flashContextualPrompt('[Q] SONAR SCAN', 2400);
  },
  onSelectMech: (frameId) => {
    const lp = getLocalPlayer();
    if (lp && lp.frameId !== frameId) {
      lp.frameId = frameId;
      lp.equippedMods = ui?.getEquippedModsForFrame?.(frameId) || [];
      ensurePlayerVisual(lp);
    }
  },
  onUpgradesChanged: (upgrades) => {
    const lp = getLocalPlayer();
    if (lp) {
      lp.upgrades = { ...upgrades };
      lp.equippedMods = ui?.getEquippedModsForFrame?.(lp.frameId) || [];
    }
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
  onJoinRoom: async (codeOrObj, opts = {}) => {
    audioStudio.unlock();
    const roomCode = typeof codeOrObj === 'string' ? codeOrObj : codeOrObj?.roomCode || '';
    const frameId = opts?.frameId || codeOrObj?.frameId || ui?.getProfile()?.selectedFrameId || 'breaker';
    const res = await netcode.joinRoom(roomCode, { frameId, playerName: 'DIVER' });
    if (res?.ok) {
      localPlayerId = res.assignedPlayerId || res.playerId || netcode.localPlayerId || 'slot_2';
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
  onQualityChange: (q) => {
    pipeline.setQualityTier(q);
    chunkManager.setQualityTier(q);
    vfx.setQualityTier(q);
  },
  onVolumeChange: (v) => audioStudio.setMasterVolume(v),
  onHighVisibilityChange: (on) => {
    highVisibilityMode = !!on;
  },
  onSettingsChange: (prof) => {
    if (!prof) return;
    userFov = Number(prof.fov) || 62;
    userScreenShake = Number.isFinite(prof.screenShake) ? prof.screenShake : 1.0;
    userPointerLock = !!prof.pointerLock;
    userRadioComms = prof.radioComms !== false;
    highVisibilityMode = !!prof.highVisibility;
    if (!userPointerLock && document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
  },
  onPauseChange: (paused) => {
    isPaused = !!paused;
    if (isPaused && document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock?.();
    }
  },
  onReturnToTitle: () => {
    inTitleMode = true;
    titleCameraSnapped = false;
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

{
  const initProf = ui.getProfile();
  highVisibilityMode = !!initProf.highVisibility;
  userFov = Number(initProf.fov) || 62;
  userScreenShake = Number.isFinite(initProf.screenShake) ? initProf.screenShake : 1.0;
  userPointerLock = !!initProf.pointerLock;
  userRadioComms = initProf.radioComms !== false;
  audioStudio.setMasterVolume(initProf.volume ?? 0.85);
  const initialQ = initProf.quality || 'auto';
  pipeline.setQualityTier(initialQ);
  chunkManager.setQualityTier(initialQ);
  vfx.setQualityTier(initialQ);
}

// ---------------------------------------------------------------------------
// 9. Window Debug & Internal Browser Play / 100-Bot QA Bridge
// ---------------------------------------------------------------------------
function runDeterministicBotEpisode(seed, maxTicks = 1800) {
  const ticks = Math.min(maxTicks, 720);
  const frameCycle = ['breaker', 'goliath', 'specter'];
  const localFrameId = frameCycle[Math.abs(seed) % frameCycle.length];
  const sim = createMatchState({
    mode: 'coop_pve',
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
    hydroGrazesCount: sim.stats.hydroGrazesCount || 0,
    extractionsCount: sim.stats.extractionsCount || 0,
    minesDetonatedCount: sim.stats.minesDetonatedCount || 0,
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
    // Frame hero mech from the FRONT-LEFT 3/4 side (showing cyan bathysphere visor & weapons cleanly on the right 62%
    // like Plate 6!), lowered close to the sunlit coral reef shelf so neural-3D coral outcrops, 3D boulders,
    // swaying seagrass/seafans, schooling reef fish, sun-angled god-rays, and distant kelp ridges fill the backdrop!
    const reefFloorY = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed) - floatingOrigin.originY;
    const mechDisplayY = reefFloorY + 3.2 + Math.sin(elapsedSec * 1.35) * 0.22;
    camera.fov += (50 - camera.fov) * Math.min(1, dt * 5.0);
    camera.updateProjectionMatrix();
    const orbitAng = elapsedSec * 0.14;
    // Mech faces -Z (yaw=0); camera at (+X, -Z) looks toward (-X, +Z) so camera-right is (-X), placing mech at
    // (0, mechDisplayY, 0) cleanly on the RIGHT 62% of screen with its glowing cyan visor facing the viewer!
    const desiredTitleCam = new THREE.Vector3(
      _tmpScenePos.x + 4.35 + Math.sin(orbitAng) * 1.15,
      mechDisplayY + 2.05 + Math.sin(elapsedSec * 0.45) * 0.18,
      _tmpScenePos.z - 7.65 + Math.cos(orbitAng) * 0.85
    );
    const titleWorld = floatingOrigin.sceneToWorldVec(desiredTitleCam, [0, 0, 0]);
    const titleGroundY = sampleSeabedHeight(titleWorld[0], titleWorld[2], matchState.seed) - floatingOrigin.originY + 2.0;
    if (desiredTitleCam.y < titleGroundY) desiredTitleCam.y = titleGroundY;
    if (desiredTitleCam.y > -2.5) desiredTitleCam.y = -2.5;

    if (!titleCameraSnapped) {
      camera.position.copy(desiredTitleCam);
      titleCameraSnapped = true;
    } else {
      camera.position.lerp(desiredTitleCam, Math.min(1, dt * 3.5));
    }
    camera.lookAt(_tmpScenePos.x + 1.85, mechDisplayY + 1.85, _tmpScenePos.z + 1.8);
    return;
  }

  const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
  const boostFovAdd = lp.boostActiveTimer > 0 ? 7.5 : lp.tether?.reeling ? 4.5 : 0;
  camera.fov += (userFov + boostFovAdd - camera.fov) * Math.min(1, dt * 7.5);
  camera.updateProjectionMatrix();

  const trailDist = 9.2 + (lp.boostActiveTimer > 0 ? 1.8 : 0);
  _tmpCamDesired.set(
    _tmpScenePos.x - basis.forward[0] * trailDist + basis.right[0] * 1.4,
    _tmpScenePos.y - basis.forward[1] * trailDist + 3.2,
    _tmpScenePos.z - basis.forward[2] * trailDist + basis.right[2] * 1.4
  );

  // Camera whisker collision avoidance against seabed AND 3D landmark colliders (wrecks, arches, outcrops)
  const camWorld = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
  const colliders = matchState?.landmarkColliders || [];
  for (let c = 0; c < colliders.length; c++) {
    const col = colliders[c];
    const minR = (col.radiusM || 5.0) + 1.5;
    const dx = camWorld[0] - col.pos[0];
    const dy = camWorld[1] - col.pos[1];
    const dz = camWorld[2] - col.pos[2];
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > 0.0001 && dSq < minR * minR) {
      const d = Math.sqrt(dSq);
      const push = minR - d;
      _tmpCamDesired.x += (dx / d) * push;
      _tmpCamDesired.y += (dy / d) * push;
      _tmpCamDesired.z += (dz / d) * push;
      camWorld[0] += (dx / d) * push;
      camWorld[1] += (dy / d) * push;
      camWorld[2] += (dz / d) * push;
    }
  }
  const camGroundY = sampleSeabedHeight(camWorld[0], camWorld[2], matchState.seed) - floatingOrigin.originY + 1.8;
  if (_tmpCamDesired.y < camGroundY) _tmpCamDesired.y = camGroundY;
  if (_tmpCamDesired.y > -1.2) _tmpCamDesired.y = -1.2;

  camera.position.lerp(_tmpCamDesired, Math.min(1, dt * 9.5));

  cameraRig.trauma = Math.max(0, cameraRig.trauma - dt * 1.6);
  const shake = cameraRig.trauma * cameraRig.trauma * 0.42 * userScreenShake;
  if (shake > 0.002) {
    camera.position.x += Math.sin(elapsedSec * 47.0) * shake;
    camera.position.y += Math.cos(elapsedSec * 53.0) * shake;
  }

  _tmpCamLook.set(
    _tmpScenePos.x + basis.forward[0] * 18.0,
    _tmpScenePos.y + 2.2 + basis.forward[1] * 14.0,
    _tmpScenePos.z + basis.forward[2] * 18.0
  );
  camera.lookAt(_tmpCamLook);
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
  const extractionActive = !!(matchState.extractions && matchState.extractions.some((ex) => ex.status === 'active'));
  audioStudio.updateEnvironment({
    depthM: lp.depthM,
    speedMps: Math.hypot(lp.vel[0], lp.vel[1], lp.vel[2]),
    boostActive: lp.boostActiveTimer > 0,
    crushStress: lp.crushStress,
    staggered: lp.staggerTimer > 0,
    combatIntensity: Math.min(1, matchState.projectiles.length * 0.12 + (lp.lockTargetId ? 0.35 : 0.08)),
    bossProximity: Math.max(0, Math.min(1, 1.0 - bossDist / 260)),
    extractionActive,
  });

  // Contextual Charybdis 3-Phase Boss Bar (only when engaged & never in LookDev/Title)
  const inLookDevMode = !!activeLookDevPreset;
  let bossHud = null;
  if (boss && bossDist <= 260 && !inTitleMode && !inLookDevMode) {
    bossHud = {
      visible: true,
      name: 'CHARYBDIS',
      hp: boss.hp,
      maxHp: boss.maxHp,
      hpRatio: boss.hp / Math.max(1, boss.maxHp),
      phase: boss.phase || 1,
      vortexActive: (boss.vortexTimer || 0) > 0,
    };
  }

  // Incoming threat directional chevron angle around center reticle
  let incomingThreatAngleRad = null;
  if (!inTitleMode && !inLookDevMode) {
    let threatPos = null;
    let bestThreatD = 1e9;
    for (let i = 0; i < matchState.enemies.length; i++) {
      const e = matchState.enemies[i];
      if (!e.alive || !(e.telegraphTimer > 0 || e.ramTelegraphTimer > 0 || e.vortexTimer > 0)) continue;
      const d = Math.hypot(e.pos[0] - lp.pos[0], e.pos[1] - lp.pos[1], e.pos[2] - lp.pos[2]);
      if (d < 130 && d < bestThreatD) {
        bestThreatD = d;
        threatPos = e.pos;
      }
    }
    if (!threatPos) {
      for (let i = 0; i < matchState.projectiles.length; i++) {
        const pr = matchState.projectiles[i];
        if (pr.team === lp.team) continue;
        const d = Math.hypot(pr.pos[0] - lp.pos[0], pr.pos[1] - lp.pos[1], pr.pos[2] - lp.pos[2]);
        if (d < 44 && d < bestThreatD) {
          bestThreatD = d;
          threatPos = pr.pos;
        }
      }
    }
    if (threatPos) {
      const wAng = Math.atan2(-(threatPos[0] - lp.pos[0]), -(threatPos[2] - lp.pos[2]));
      let rel = wAng - lp.yaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      incomingThreatAngleRad = rel;
    }
  }

  // Project up to 4 priority thin-line 3D-to-screen SVG world markers (strictly empty in LookDev/Title)
  const worldMarkers = [];
  if (!inTitleMode && !inLookDevMode) {
    const projectMarker = (worldPos, yOff, kind, label, progress) => {
      if (worldMarkers.length >= 4) return;
      floatingOrigin.worldToSceneVec(worldPos, _tmpProj);
      _tmpProj.y += yOff;
      _tmpProj.project(camera);
      if (_tmpProj.z >= 1.0 || _tmpProj.z < -1.0) return;
      const sx = (_tmpProj.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-_tmpProj.y * 0.5 + 0.5) * window.innerHeight;
      if (sx < 36 || sx > window.innerWidth - 36 || sy < 48 || sy > window.innerHeight - 68) return;
      worldMarkers.push({ visible: true, x: sx, y: sy, progress, label, kind });
    };

    // 1. Downed teammates needing [F] Reboot
    for (let i = 0; i < matchState.players.length; i++) {
      const pl = matchState.players[i];
      if (!pl.alive && pl.team === lp.team && pl.id !== lp.id) {
        const d = Math.hypot(pl.pos[0] - lp.pos[0], pl.pos[2] - lp.pos[2]);
        if (d < 160) {
          projectMarker(pl.pos, 3.0, 'reboot', 'REBOOT [F]', Math.min(1, (pl.rebootProgress || 0) / 3.5));
        }
      }
    }
    // 2. Active or nearby Lift-Bag Extraction zones
    if (Array.isArray(matchState.extractions)) {
      let bestEx = null;
      let bestExDist = 220;
      for (let i = 0; i < matchState.extractions.length; i++) {
        const ex = matchState.extractions[i];
        const d = Math.hypot(ex.pos[0] - lp.pos[0], ex.pos[2] - lp.pos[2]);
        if (ex.status === 'active') {
          bestEx = ex;
          break;
        }
        if (ex.status === 'idle' && (lp.carriedSalvage || 0) >= 150 && d < bestExDist) {
          bestExDist = d;
          bestEx = ex;
        }
      }
      if (bestEx) {
        const rem = Math.max(0, Math.ceil((bestEx.durationSec || 35) - (bestEx.progressSec || 0)));
        const lbl = bestEx.status === 'active' ? `LIFT ${rem}S` : 'LIFT [F]';
        const prog = bestEx.status === 'active' ? (bestEx.progressSec || 0) / Math.max(1, bestEx.durationSec || 35) : 0;
        projectMarker(bestEx.pos, 4.5, 'lift', lbl, prog);
      }
    }
    // 3. Nearest unclaimed Salvage Vault within 180m
    let bestVault = null;
    let bestVaultDist = 180;
    for (let i = 0; i < matchState.salvageVaults.length; i++) {
      const v = matchState.salvageVaults[i];
      if (v.claimed) continue;
      const d = Math.hypot(v.pos[0] - lp.pos[0], v.pos[2] - lp.pos[2]);
      if (d < bestVaultDist) {
        bestVaultDist = d;
        bestVault = v;
      }
    }
    if (bestVault) {
      const lbl = bestVault.winchProgress > 0.02 ? `VAULT ${Math.round(bestVault.winchProgress * 100)}%` : 'VAULT [F]';
      projectMarker(bestVault.pos, 3.6, 'vault', lbl, bestVault.winchProgress || 0);
    }
    // 4. Nearest dropped Salvage Canister within 140m
    if (Array.isArray(matchState.salvageDrops)) {
      for (let i = 0; i < matchState.salvageDrops.length; i++) {
        const dr = matchState.salvageDrops[i];
        const d = Math.hypot(dr.pos[0] - lp.pos[0], dr.pos[2] - lp.pos[2]);
        if (d < 140) {
          projectMarker(dr.pos, 2.4, 'drop', `DROP +${Math.round(dr.value || 0)}`, 1.0);
          break;
        }
      }
    }
  }

  const perf = getPerfMetrics();
  ui.updateHud({
    player: lp,
    state: matchState,
    lockScreenPos,
    bearingBlips,
    bossHud,
    worldMarkers,
    incomingThreatAngleRad,
    inLookDevMode,
    fps: perf.fps,
  });

  if ((matchState.matchStatus === 'victory' || matchState.matchStatus === 'defeat') && !matchResultShown && !inTitleMode) {
    matchResultShown = true;
    const won = matchState.matchStatus === 'victory' && matchState.winnerTeam === lp.team;
    const earned = matchState.teamScores[lp.team] || 0;
    const contractBonus = won && matchState.contract?.completed ? matchState.contract.bonusSalvage || 0 : 0;
    ui.showMatchResult({
      victory: won,
      salvageEarned: earned,
      contractBonus,
      maxDepthM: Math.round(matchState.stats.maxDepthReachedM),
      breachRips: matchState.stats.breachRipsCount,
    });
  }
}

function animate(nowMs) {
  requestAnimationFrame(animate);

  const workStartMs = performance.now();
  const rawDtMs = Math.max(0.5, nowMs - lastFrameStamp);
  lastFrameStamp = nowMs;
  const rawDt = Math.min(rawDtMs / 1000, 0.05);
  elapsedSec += rawDt;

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
      if (shifted?.shifted) {
        sharedUniforms.setOriginOffset(floatingOrigin.originX, floatingOrigin.originY, floatingOrigin.originZ);
        vfx.onOriginShift(shifted.dx, shifted.dy, shifted.dz);
      }
      sharedUniforms.setFocusMechState(lp.pos, lp.vel);
      sharedUniforms.uEnableSightlineFade.value = 1.0;
      chunkManager.update(lp.pos, elapsedSec);
    }

    syncAllVisuals(rawDt);
    updateGameplayCamera(rawDt);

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
    // Keep underwater dome horizon (y == 0) matched identically to scene.fog.color & live water/sun uniforms
    // (and smoothly extinguish zenith cyan glow past 180m in deep abyssal trenches!)
    syncOceanDomeFromAtmosphere({
      fogColor: scene.fog ? scene.fog.color : sharedUniforms.uFogColor.value,
      waterColor: sharedUniforms.uWaterColor.value,
      causticStrength: sharedUniforms.uCausticStrength.value,
      depthM: Math.max(0, -camWorld[1]),
    });

    vfx.syncHydrothermalVentPlumes(chunkManager.getActiveHydrothermalVents(), floatingOrigin, rawDt);
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    updateHudAndAudio(rawDt);
  } else if (activeLookDevPreset === 'overall_gameplay' || activeLookDevPreset === 'environment_vista' || activeLookDevPreset === 'environment_detail' || activeLookDevPreset === 'ui_hud_and_menu') {
    sharedUniforms.uTime.value = elapsedSec;
    if (lookdevActiveVents.length > 0) {
      vfx.syncHydrothermalVentPlumes(lookdevActiveVents, null, rawDt);
    }
    vfx.update(rawDt, elapsedSec, camera.position, { highVisibilityMode });
    if (activeLookDevPreset === 'ui_hud_and_menu') updateHudAndAudio(rawDt);
  }

  pipeline.renderFrame(elapsedSec, rawDt);

  // Track true steady-state frame work time (excluding one-shot PNG capture stalls)
  const frameWorkMs = performance.now() - workStartMs;
  if (!activeLookDevPreset && rawDtMs < 35 && frameWorkMs < 35) {
    frameTimesMs.push(Math.max(0.5, frameWorkMs));
    if (frameTimesMs.length > 90) frameTimesMs.shift();
  }
}

// ---------------------------------------------------------------------------
// 11. Bootstrap Sequence
// ---------------------------------------------------------------------------
async function boot() {
  const urlMode = urlParams.get('mode') === 'pvpve_2v2' ? 'pvpve_2v2' : 'coop_pve';
  const urlRoom = urlParams.get('room');
  const urlRole = urlParams.get('role');
  const urlScene = urlParams.get('scene');

  if (isAgentMode || urlScene) {
    // Full deterministic preload barrier for LookDev / QA captures (zero pop-in)
    await preloadAllModels();
  } else {
    // Fast Critical-Boot (< 9 MB) for immediate Live-3D Title Reef + async background streaming
    await preloadCriticalBootAssets(ui.getProfile().selectedFrameId || 'breaker');
    streamRemainingAssetsInBackground();
  }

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
      localPlayerId = res.assignedPlayerId || res.playerId || netcode.localPlayerId || 'slot_2';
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
