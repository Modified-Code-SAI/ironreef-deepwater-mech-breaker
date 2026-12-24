// Ironreef: Draco GLB & Seabed PBR Asset Loader, Live Livery Tinting, Strict <12 MB Critical Boot
// & Depth-Proximity / Operation-Triggered Lazy Biome Streaming.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { MECH_LIVERIES } from '../sim/constants.mjs';
import { AAAAnimationController } from '../engine/aaa_gameplay_physics_audio.mjs';
import { applyUnderwaterObjectShader } from '../rendering/underwater_shader.mjs';
import { applyMechWarmRimShader } from '../rendering/ocean_vfx.mjs';
import { calibrateMechPBRMicroWear } from '../rendering/v3_desktop_optics.mjs';
import {
  applyShaderObstructionDither,
  ensureImmutablePbrPlaceholders,
} from '../rendering/v4_shader_freeze_guard.mjs';

export const DRACO_DECODER_URL = './decoders/draco/';
export const KTX2_TRANSCODER_URL = './decoders/basis/';

export const MODEL_PATHS = Object.freeze({
  breaker: './assets/models/mech_pelagic_breaker.glb',
  goliath: './assets/models/mech_hadal_goliath.glb',
  specter: './assets/models/mech_siren_specter.glb',
  manta_drone: './assets/models/enemy_manta_drone.glb',
  dredge_walker: './assets/models/enemy_dredge_walker.glb',
  siren_angler: './assets/models/enemy_siren_angler.glb',
  leech_swarmer: './assets/models/enemy_leech_swarmer.glb',
  shield_tender: './assets/models/enemy_shield_tender.glb',
  charybdis_leviathan: './assets/models/boss_charybdis_leviathan.glb',
  kraken_core: './assets/models/boss_kraken_core.glb',
  prop_harpoon_torpedo: './assets/models/prop_harpoon_torpedo.glb',
  prop_salvage_beacon: './assets/models/prop_salvage_beacon.glb',
  prop_lift_bag_rig: './assets/models/prop_lift_bag_rig.glb',
  prop_magnetic_sea_mine: './assets/models/prop_magnetic_sea_mine.glb',
  prop_salvage_canister: './assets/models/prop_salvage_canister.glb',
  prop_acoustic_decoy: './assets/models/prop_acoustic_decoy.glb',
  prop_basalt_arch: './assets/models/prop_basalt_arch.glb',
  prop_coral_outcrop: './assets/models/prop_coral_outcrop.glb',
  prop_sunken_wreck: './assets/models/prop_sunken_wreck.glb',
  prop_hydrothermal_vent: './assets/models/prop_hydrothermal_vent.glb',
  prop_scatter_reef_boulder: './assets/models/prop_scatter_reef_boulder.glb',
  prop_scatter_coral_cluster: './assets/models/prop_scatter_coral_cluster.glb',
  prop_scatter_basalt_slab: './assets/models/prop_scatter_basalt_slab.glb',
  prop_scatter_sponge_rubble: './assets/models/prop_scatter_sponge_rubble.glb',
  prop_dive_bell: './assets/models/prop_dive_bell.glb',
  prop_destructible_coral_pillar: './assets/models/prop_destructible_coral_pillar.glb',
  prop_unstable_reactor_core: './assets/models/prop_unstable_reactor_core.glb',
  prop_cave_arch_mouth: './assets/models/prop_cave_arch_mouth.glb',
  prop_ore_coral_quartz: './assets/models/prop_ore_coral_quartz.glb',
  prop_ore_abyssal_cobalt: './assets/models/prop_ore_abyssal_cobalt.glb',
  prop_ore_hadal_voidcrystal: './assets/models/prop_ore_hadal_voidcrystal.glb',
  fauna_twilight_whale: './assets/models/fauna_twilight_whale.glb',
  fauna_abyssal_siphonophore: './assets/models/fauna_abyssal_siphonophore.glb',
  fauna_hadal_stalker: './assets/models/fauna_hadal_stalker.glb',
  fauna_void_seraph: './assets/models/fauna_void_seraph.glb',
});

// Strict <11.5 MB critical boot manifest (~9.70 MB total with selected hero mech + shallow props + shallow textures)
export const CRITICAL_BOOT_TEXTURES = Object.freeze([
  './assets/textures/coral_sand_albedo.png',
  './assets/textures/coral_sand_orm.png',
  './assets/sprites/kelp_giant_frond_albedo.png',
  './assets/sprites/seagrass_eelgrass_albedo.png',
  './assets/sprites/gorgonian_seafan_albedo.png',
  './assets/sprites/reef_fish_atlas_albedo.png',
]);

export const CRITICAL_BOOT_PROPS = Object.freeze([
  'prop_scatter_reef_boulder',
  'prop_scatter_coral_cluster',
]);

export const ALL_TEXTURE_URLS = [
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

const BIOME_STREAM_TIERS = Object.freeze({
  1: {
    textures: [
      './assets/textures/coral_sand_normal.png',
      './assets/textures/kelp_rock_albedo.png',
      './assets/textures/kelp_rock_normal.png',
      './assets/textures/kelp_rock_orm.png',
      './assets/sprites/kelp_giant_frond_normal.png',
      './assets/sprites/seagrass_eelgrass_normal.png',
      './assets/sprites/gorgonian_seafan_normal.png',
      './assets/vistas/vista_surface_caustics_albedo.png',
    ],
    models: [
      'prop_coral_outcrop',
      'prop_sunken_wreck',
      'prop_scatter_sponge_rubble',
      'breaker',
      'goliath',
      'specter',
      'manta_drone',
      'leech_swarmer',
      'prop_harpoon_torpedo',
      'prop_lift_bag_rig',
      'prop_magnetic_sea_mine',
      'prop_salvage_canister',
      'prop_acoustic_decoy',
      'prop_salvage_beacon',
      'prop_dive_bell',
      'prop_scatter_coral_cluster',
      'prop_destructible_coral_pillar',
      'prop_unstable_reactor_core',
    ],
  },
  2: {
    textures: [
      './assets/textures/basalt_cliff_albedo.png',
      './assets/textures/basalt_cliff_normal.png',
      './assets/textures/basalt_cliff_orm.png',
      './assets/textures/rusted_hull_albedo.png',
      './assets/textures/rusted_hull_normal.png',
      './assets/textures/rusted_hull_orm.png',
      './assets/sprites/abyssal_jellyfish_albedo.png',
      './assets/vistas/vista_mid_kelp_ridges_albedo.png',
    ],
    models: [
      'dredge_walker',
      'siren_angler',
      'shield_tender',
      'kraken_core',
      'prop_basalt_arch',
      'prop_scatter_basalt_slab',
      'prop_cave_arch_mouth',
      'prop_ore_coral_quartz',
      'prop_ore_abyssal_cobalt',
      'fauna_twilight_whale',
      'fauna_abyssal_siphonophore',
    ],
  },
  3: {
    textures: [
      './assets/textures/vent_obsidian_albedo.png',
      './assets/textures/vent_obsidian_normal.png',
      './assets/textures/vent_obsidian_orm.png',
      './assets/sprites/deep_whip_tubeworm_albedo.png',
      './assets/sprites/deep_whip_tubeworm_normal.png',
      './assets/vistas/vista_far_trench_albedo.png',
      './assets/vistas/vista_far_trench_normal.png',
      './assets/vistas/vista_mid_kelp_ridges_normal.png',
    ],
    models: [
      'prop_hydrothermal_vent',
      'charybdis_leviathan',
      'kraken_core',
      'prop_ore_hadal_voidcrystal',
      'fauna_hadal_stalker',
      'fauna_void_seraph',
    ],
  },
});

const _liveryTintTmp = new THREE.Color();
const _liveryAccentTmp = new THREE.Color();
const _whiteTmp = new THREE.Color(0xffffff);

let _sharedAssetLoader = null;
const _sharedAssetListeners = new Set();

export function getSharedAssetLoader() {
  return _sharedAssetLoader;
}

export function onSharedAssetLoaderReady(cb) {
  if (typeof cb !== 'function') return () => {};
  if (_sharedAssetLoader) cb(_sharedAssetLoader);
  _sharedAssetListeners.add(cb);
  return () => _sharedAssetListeners.delete(cb);
}

export function applyMechLivery(root, liveryId = 'pelagic_standard') {
  if (!root) return;
  const spec = MECH_LIVERIES[liveryId] || MECH_LIVERIES.pelagic_standard;
  if (!spec) return;
  const isDefault = liveryId === 'pelagic_standard';
  _liveryTintTmp.set(isDefault ? '#ffffff' : (spec.tintHex || '#ffffff'));
  _liveryAccentTmp.set(spec.rimHex || '#67e8f9');
  const remapStrength = isDefault ? 0.0 : liveryId === 'coral_vanguard' ? 0.88 : liveryId === 'pelagic_gold_ace' ? 0.90 : 0.82;

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material || obj.userData?.isVFX || obj.userData?.isCollider) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) continue;
      if (m.userData._baseColorHex === undefined) {
        m.userData._baseColorHex = m.color ? m.color.getHex() : 0xffffff;
        m.userData._baseEmissiveHex = m.emissive ? m.emissive.getHex() : 0x000000;
        m.userData._baseEmissiveInt = Number(m.emissiveIntensity || 0);
      }
      const mName = String(m.name || '');
      const isOpticGlass = /OpticGlass/i.test(mName);
      const isHardware = /_Hardware_PBR/i.test(mName);
      const isChassis = /_Chassis_PBR/i.test(mName) || (!isOpticGlass && !isHardware);

      // Luminance-preserving chroma-remap strictly on _Chassis_PBR (keeps pelagic_standard untouched 1.0!)
      if (m.userData._liveryRemapStrength) {
        m.userData._liveryRemapStrength.value = isChassis ? remapStrength : 0.0;
      }
      if (m.userData._liveryRemapColor) {
        m.userData._liveryRemapColor.value.copy(_liveryTintTmp);
      }
      if (isChassis && !m.userData._hasLiveryRemapHook && !m.userData.hasIronreefUnderwaterShader) {
        m.userData._hasLiveryRemapHook = true;
        const uStr = { value: remapStrength };
        const uCol = { value: _liveryTintTmp.clone() };
        m.userData._liveryRemapStrength = uStr;
        m.userData._liveryRemapColor = uCol;
        const prevC = m.onBeforeCompile;
        const prevK = m.customProgramCacheKey;
        m.customProgramCacheKey = function () {
          return `${typeof prevK === 'function' ? prevK.call(this) || '' : ''}_v7_livery_remap`;
        };
        m.onBeforeCompile = function (shader, renderer) {
          if (typeof prevC === 'function') prevC.call(this, shader, renderer);
          shader.uniforms.uLiveryStr = uStr;
          shader.uniforms.uLiveryCol = uCol;
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uLiveryStr;\nuniform vec3 uLiveryCol;')
            .replace('#include <color_fragment>', `#include <color_fragment>
              if (uLiveryStr > 0.01) {
                float livLum = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.03);
                float paintMask = smoothstep(0.025, 0.12, livLum);
                vec3 remapped = uLiveryCol * clamp(livLum * 3.1 + 0.10, 0.16, 1.55);
                diffuseColor.rgb = mix(diffuseColor.rgb, remapped, uLiveryStr * paintMask);
              }`);
        };
        m.needsUpdate = true;
      }

      if (m.color) {
        // Keep base color neutral 1.0 on pelagic_standard & OpticGlass/Hardware so frozen v6 albedo is intact!
        if (isDefault || isOpticGlass || isHardware) {
          m.color.setHex(m.userData._baseColorHex);
        } else if (m.userData._hasLiveryRemapHook) {
          m.color.setHex(m.userData._baseColorHex);
        } else {
          // Graceful fallback tint when chassis material already compiled before remap switch
          const fallback = _liveryTintTmp.clone().lerp(_whiteTmp, 0.18).multiplyScalar(1.32);
          m.color.setHex(m.userData._baseColorHex).multiply(fallback);
        }
      }
      if (m.emissive) {
        if (m.userData._baseEmissiveInt > 0.05) {
          m.emissive.setHex(m.userData._baseEmissiveHex).lerp(_liveryAccentTmp, isDefault ? 0.0 : isOpticGlass ? 0.25 : 0.62);
          m.emissiveIntensity = m.userData._baseEmissiveInt;
        } else if (!isDefault && !isOpticGlass && !isHardware) {
          m.emissive.copy(_liveryAccentTmp);
          m.emissiveIntensity = liveryId === 'hadal_hazard' ? 0.12 : 0.08;
        } else {
          m.emissive.setHex(m.userData._baseEmissiveHex);
          m.emissiveIntensity = m.userData._baseEmissiveInt;
        }
      }
    }
  });
}

export function createAssetLoader({
  renderer,
  scene = null,
  camera = null,
  sharedUniforms,
  onTacticalPropLoaded = null,
} = {}) {
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_URL);
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  if (typeof gltfLoader.setMeshoptDecoder === 'function' && MeshoptDecoder) {
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  let ktx2Loader = null;
  if (typeof window !== 'undefined' && renderer) {
    try {
      ktx2Loader = new KTX2Loader();
      ktx2Loader.setTranscoderPath(KTX2_TRANSCODER_URL);
      ktx2Loader.detectSupport(renderer);
      gltfLoader.setKTX2Loader(ktx2Loader);
    } catch (_) {
      ktx2Loader = null;
    }
  }
  const texLoader = new THREE.TextureLoader();

  const modelCache = new Map();
  const inFlightModels = new Map();
  const baseTextureCache = new Map();
  const inFlightTextures = new Map();
  const textureCache = new Map();
  const modelListeners = new Set();
  const textureListeners = new Set();
  const streamedTiers = new Set();
  let manifestData = null;
  let compileScene = scene;
  let compileCamera = camera;
  let bootComplete = false;

  const isBrowserEnv = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
  const yieldFrame = () =>
    isBrowserEnv ? new Promise((resolve) => requestAnimationFrame(() => resolve())) : Promise.resolve();
  const yieldIdleMs = (ms = 45) =>
    isBrowserEnv
      ? new Promise((resolve) => setTimeout(() => requestAnimationFrame(() => resolve()), Math.max(0, ms)))
      : Promise.resolve();

  // Priority-aware single-lane post-boot GPU upload & compileAsync queue (prevents >50ms streaming spikes)
  const highGpuQueue = [];
  const lowGpuQueue = [];
  let gpuQueueRunning = false;
  let biomeStreamChain = Promise.resolve();
  let biomeStreamsPending = 0;

  function pumpGpuQueue() {
    if (gpuQueueRunning) return;
    gpuQueueRunning = true;
    (async () => {
      try {
        while (highGpuQueue.length > 0 || lowGpuQueue.length > 0) {
          const item = highGpuQueue.length > 0 ? highGpuQueue.shift() : lowGpuQueue.shift();
          try {
            const out = await item.fn();
            item.resolve(out);
          } catch (err) {
            item.reject(err);
          }
        }
      } finally {
        gpuQueueRunning = false;
        if (highGpuQueue.length > 0 || lowGpuQueue.length > 0) pumpGpuQueue();
      }
    })();
  }

  function enqueuePostBootGpuTask(fn, highPriority = true) {
    if (!bootComplete || !isBrowserEnv) return Promise.resolve().then(fn);
    return new Promise((resolve, reject) => {
      (highPriority ? highGpuQueue : lowGpuQueue).push({ fn, resolve, reject });
      pumpGpuQueue();
    });
  }

  function collectUniqueGlbTextures(root) {
    const out = [];
    const seen = new Set();
    if (!root || typeof root.traverse !== 'function') return out;
    const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m) continue;
        for (let s = 0; s < slots.length; s++) {
          const t = m[slots[s]];
          if (t && !t.userData?._v4OwnedPlaceholder && !seen.has(t)) {
            seen.add(t);
            out.push(t);
          }
        }
      }
    });
    return out;
  }

  function disposePreviewMaterials(root) {
    if (!root || typeof root.traverse !== 'function') return;
    const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m) continue;
        for (let s = 0; s < slots.length; s++) {
          const t = m[slots[s]];
          if (t && t.userData?._v4OwnedPlaceholder) {
            try { t.dispose?.(); } catch (_) {}
          }
        }
        try { m.dispose?.(); } catch (_) {}
      }
    });
  }

  async function precompileModelForSceneAsync(key, entry) {
    if (!isBrowserEnv || !renderer || !entry?.scene) return;
    // 1. Upload each embedded GLB texture on its own yielded RAF frame (1 texture/frame)
    if (typeof renderer.initTexture === 'function') {
      const glbTextures = collectUniqueGlbTextures(entry.scene);
      for (let i = 0; i < glbTextures.length; i++) {
        await yieldFrame();
        try { renderer.initTexture(glbTextures[i]); } catch (_) {}
      }
    }
    // 2. Compile canonical shader permutation(s) off-thread via KHR_parallel_shader_compile before live attach
    if (typeof renderer.compileAsync !== 'function' || !compileScene || !compileCamera) return;
    await yieldFrame();
    const isProp = String(key || '').startsWith('prop_');
    const isScatter = String(key || '').startsWith('prop_scatter_');
    const isMech = key === 'breaker' || key === 'goliath' || key === 'specter';

    if (isScatter) {
      let sampleMesh = null;
      entry.scene.traverse((o) => {
        if (!sampleMesh && o.isMesh && o.geometry && o.material && !isColliderOrHiddenHierarchy(o)) {
          sampleMesh = o;
        }
      });
      if (sampleMesh) {
        const rawMat = Array.isArray(sampleMesh.material) ? sampleMesh.material[0] : sampleMesh.material;
        const previewMat = rawMat.clone();
        ensureImmutablePbrPlaceholders(previewMat, { anisotropy: getMaxAniso() });
        if (sharedUniforms) {
          applyUnderwaterObjectShader(previewMat, sharedUniforms, {
            causticIntensity: 0.60,
            sonarBoost: 1.12,
            sandSkirtHeight: 0.72,
          });
        }
        const previewInst = new THREE.InstancedMesh(sampleMesh.geometry, previewMat, 1);
        previewInst.frustumCulled = false;
        previewInst.updateMatrixWorld(true);
        try {
          await renderer.compileAsync(previewInst, compileCamera, compileScene);
        } catch (_) {}
        disposePreviewMaterials(previewInst);
      }
      return;
    }

    const preview = SkeletonUtils.clone(entry.scene);
    sanitizeLoadedModel(preview, {
      isActor: !isProp,
      isEnemy: !isProp && !isMech,
      applyUnderwater: true,
      sandSkirtHeight: isProp ? 0.72 : 0.0,
    });
    preview.traverse((o) => {
      if (o.isMesh && !o.userData?.isCollider) {
        o.visible = true;
        o.frustumCulled = false;
      }
    });
    preview.updateMatrixWorld(true);
    try {
      await renderer.compileAsync(preview, compileCamera, compileScene);
    } catch (_) {}
    disposePreviewMaterials(preview);
  }

  const getMaxAniso = () =>
    renderer?.capabilities?.getMaxAnisotropy ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  function loadTex(url, isSrgb = true, repeatX = 1, repeatY = repeatX) {
    const key = `${url}_${repeatX}_${repeatY}_${isSrgb ? 's' : 'l'}`;
    if (textureCache.has(key)) return textureCache.get(key);
    const base = baseTextureCache.get(url);
    const t = base ? base.clone() : texLoader.load(url);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = getMaxAniso();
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
    t.anisotropy = getMaxAniso();
    if (base) t.needsUpdate = true;
    textureCache.set(key, t);
    return t;
  }

  function hasAncestorMatching(obj, re) {
    let cur = obj;
    while (cur) {
      if (re.test(String(cur.name || ''))) return true;
      cur = cur.parent;
    }
    return false;
  }

  function isColliderOrHiddenHierarchy(obj) {
    if (hasAncestorMatching(obj, /^(UCX|UBX|USP|UCP)_/i)) return true;
    if (hasAncestorMatching(obj, /^team_band$/i)) return true;
    return Boolean(obj.material && obj.material.name === 'team_tint');
  }

  function sanitizeLoadedModel(
    root,
    {
      isActor = true,
      isEnemy = false,
      rimHex = '#67e8f9',
      applyUnderwater = true,
      sandSkirtHeight = 0.0,
      propMicroNormalUrl = null,
      liveryId = null,
      castShadow = true,
    } = {}
  ) {
    let cachedMicroNormal = null;
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      if (hasAncestorMatching(obj, /^(UCX|UBX|USP|UCP)_/i)) {
        obj.visible = false;
        obj.userData.isCollider = true;
        return;
      }
      obj.castShadow = Boolean(castShadow);
      obj.receiveShadow = true;
      if (hasAncestorMatching(obj, /^team_band$/i) || (obj.material && obj.material.name === 'team_tint')) {
        obj.visible = false;
        return;
      }
      if (!isActor && obj.material && !Array.isArray(obj.material) && /dreadnought_Encrust/i.test(String(obj.material.name || ''))) {
        obj.visible = false;
        return;
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : [obj.material.clone()];
        for (const m of mats) {
          m.userData = { ...(m.userData || {}), isClonedInstance: true };
          const mName = String(m.name || '');
          if (!isActor && /dreadnought_Beacon|divebell_Amber/i.test(mName)) {
            if (m.emissive) m.emissive.setHex(0x000000);
            if (typeof m.emissiveIntensity === 'number') m.emissiveIntensity = 0.0;
            if (m.color && /dreadnought_Beacon/i.test(mName)) m.color.setHex(0x3a4854);
          }
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
            const isHeroActor = isActor && !isEnemy;
            const isOpticGlass = /OpticGlass/i.test(String(m.name || ''));
            if (isHeroActor) {
              if (typeof m.metalness === 'number') m.metalness = m.metalnessMap ? 1.0 : Math.min(m.metalness, 0.90);
              if (typeof m.roughness === 'number') m.roughness = m.roughnessMap ? 1.0 : Math.max(m.roughness, 0.18);
              m.envMapIntensity = isOpticGlass ? 1.38 : 0.94;
              // Soften Breaker shoulder lamp & non-optic emissives below UnrealBloom 1.04 threshold (zero blinding white headlight orbs!)
              if (!isOpticGlass && typeof m.emissiveIntensity === 'number' && m.emissiveIntensity > 0.45) {
                m.emissiveIntensity = 0.42;
                if (m.emissive) m.emissive.multiplyScalar(0.72);
              }
            } else if (!isActor) {
              // Natural matte organic clamping for coral/limestone/boulder/sponge reef props (zero chalky sunlit tops!)
              if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, 0.05);
              if (typeof m.roughness === 'number') m.roughness = m.roughnessMap ? 0.98 : Math.min(Math.max(m.roughness, 0.80), 0.95);
              m.envMapIntensity = 0.09;
              if (m.color && !m.userData._coralClamped) { m.color.multiplyScalar(0.48); m.userData._coralClamped = true; }
            } else {
              if (typeof m.metalness === 'number') m.metalness = m.metalnessMap ? Math.min(m.metalness, 0.65) : Math.min(m.metalness, 0.22);
              if (typeof m.roughness === 'number') m.roughness = m.roughnessMap ? 1.0 : Math.max(m.roughness, 0.74);
              m.envMapIntensity = 0.40;
              if (/charybdis_WeakNode/i.test(mName)) {
                if (m.color) m.color.setHex(0x134e66);
                if (m.emissive) m.emissive.setHex(0x0ea5e9);
                m.emissiveIntensity = 0.34;
                m.roughness = 0.28;
              } else if (/dredge_PlasmaShield/i.test(mName)) {
                if (m.color) m.color.setHex(0x6e5620);
                if (m.emissive) m.emissive.setHex(0xd97706);
                m.emissiveIntensity = 0.34;
                m.roughness = 0.36;
                m.metalness = 0.52;
              }
            }
            const hasRealNormal = Boolean(m.normalMap && !m.normalMap.userData?._v4OwnedPlaceholder);
            if (isHeroActor && hasRealNormal) {
              m.normalScale = new THREE.Vector2(0.95, 0.95);
            } else if (isActor && hasRealNormal) {
              m.normalScale = new THREE.Vector2(0.72, 0.72);
            } else if (isActor && !hasRealNormal) {
              // Lazy-fetch fallback micro-normal ONLY if GLB lacked an embedded normal map (saves 2.05 MB on boot!)
              if (!cachedMicroNormal && baseTextureCache.has('./assets/textures/rusted_hull_normal.png')) {
                cachedMicroNormal = loadTex('./assets/textures/rusted_hull_normal.png', false, 4);
              }
              if (cachedMicroNormal) {
                m.normalMap = cachedMicroNormal;
                m.normalScale = new THREE.Vector2(0.50, 0.50);
              }
            } else if (!isActor && hasRealNormal) {
              m.normalScale = new THREE.Vector2(0.90, 0.90);
            } else if (!isActor && propMicroNormalUrl && !hasRealNormal) {
              m.normalMap = loadTex(propMicroNormalUrl, false, 5);
              m.normalScale = new THREE.Vector2(0.85, 0.85);
            }
            // Preserve native calibrated concept-art albedo (no washout tint override)
          }
        }
        obj.material = Array.isArray(obj.material) ? mats : mats[0];
      }
    });

    if (isActor && liveryId) applyMechLivery(root, liveryId);
    // Bind neutral 2x2 PBR placeholder DataTextures for all 6 glTF PBR slots before first render!
    ensureImmutablePbrPlaceholders(root, { anisotropy: getMaxAniso() });
    // Unified hook order matching prewarmShaderPermutations: placeholders -> dither -> underwater
    if (!isActor) {
      applyShaderObstructionDither(root);
    }
    if (isActor) {
      calibrateMechPBRMicroWear(root, { isEnemy: Boolean(isEnemy), maxAniso: getMaxAniso() });
      applyMechWarmRimShader(root, {
        wrapAmount: 0.08, warmTintHex: '#f59e0b', rimHex, rimPower: 4.2, rimStrength: 0.10,
      });
    }
    if (applyUnderwater) {
      applyUnderwaterObjectShader(root, sharedUniforms, { sandSkirtHeight: !isActor ? sandSkirtHeight : 0.0 });
    }
    return root;
  }

  function instantiateModel(key, opts = {}) {
    const entry = modelCache.get(key);
    if (!entry) return null;
    const clone = SkeletonUtils.clone(entry.scene);
    sanitizeLoadedModel(clone, { ...opts, castShadow: opts.castShadow ?? (!opts.isEnemy || /^boss_/i.test(String(key || ''))) });
    const animCtrl = entry.animations.length > 0 ? new AAAAnimationController(THREE, clone, entry.animations) : null;
    if (animCtrl) animCtrl.play('idle', { fadeSec: 0.05 });
    return { root: clone, animCtrl, clips: entry.animations };
  }

  const TACTICAL_KEYS = new Set([
    'prop_lift_bag_rig',
    'prop_magnetic_sea_mine',
    'prop_salvage_canister',
    'prop_acoustic_decoy',
  ]);

  function notifyTacticalIfReady(key) {
    if (!TACTICAL_KEYS.has(key) || typeof onTacticalPropLoaded !== 'function') return;
    const inst = instantiateModel(key, { isActor: false, applyUnderwater: true });
    if (inst?.root) onTacticalPropLoaded(key, inst.root);
  }

  function ensureTextureLoaded(url, { priority = true } = {}) {
    if (!url) return Promise.resolve(null);
    if (baseTextureCache.has(url)) return Promise.resolve(baseTextureCache.get(url));
    if (inFlightTextures.has(url)) return inFlightTextures.get(url);
    const p = texLoader
      .loadAsync(url)
      .then((tex) =>
        enqueuePostBootGpuTask(async () => {
          if (bootComplete && isBrowserEnv && typeof renderer?.initTexture === 'function') {
            await yieldFrame();
            try { renderer.initTexture(tex); } catch (_) {}
            await yieldFrame();
          }
          baseTextureCache.set(url, tex);
          inFlightTextures.delete(url);
          for (const fn of textureListeners) {
            try { fn(url, tex); } catch (_) {}
          }
          return tex;
        }, priority)
      )
      .catch(() => {
        inFlightTextures.delete(url);
        return null;
      });
    inFlightTextures.set(url, p);
    return p;
  }

  function ensureModelLoaded(key, { priority = true } = {}) {
    if (!key || !MODEL_PATHS[key]) return Promise.resolve(null);
    if (modelCache.has(key)) return Promise.resolve(modelCache.get(key));
    if (inFlightModels.has(key)) return inFlightModels.get(key);

    const path = MODEL_PATHS[key];
    const p = new Promise((resolve) => {
      gltfLoader.load(
        path,
        (gltf) => {
          // Ensure canonical immutable PBR placeholder textures exist on every raw GLB material once loaded
          ensureImmutablePbrPlaceholders(gltf.scene, { anisotropy: getMaxAniso() });
          const entry = { scene: gltf.scene, animations: gltf.animations || [] };
          enqueuePostBootGpuTask(async () => {
            if (bootComplete && isBrowserEnv) {
              await precompileModelForSceneAsync(key, entry);
              await yieldFrame();
            }
            modelCache.set(key, entry);
            inFlightModels.delete(key);
            notifyTacticalIfReady(key);
            for (const fn of modelListeners) {
              try { fn(key, entry); } catch (_) {}
            }
            return entry;
          }, priority)
            .then(resolve)
            .catch(() => {
              inFlightModels.delete(key);
              resolve(null);
            });
        },
        undefined,
        (err) => {
          console.warn(`[Ironreef] Failed to load ${path}:`, err);
          inFlightModels.delete(key);
          resolve(null);
        }
      );
    });
    inFlightModels.set(key, p);
    return p;
  }

  async function loadTextureUrlsBatched(urls, batchSize = 4) {
    for (let i = 0; i < urls.length; i += batchSize) {
      const batch = urls.slice(i, i + batchSize);
      await Promise.all(batch.map((url) => ensureTextureLoaded(url)));
    }
  }

  async function loadModelKeysBatched(keysToLoad, batchSize = 3) {
    for (let i = 0; i < keysToLoad.length; i += batchSize) {
      const batch = keysToLoad.slice(i, i + batchSize);
      await Promise.all(batch.map((key) => ensureModelLoaded(key)));
    }
  }

  async function preloadAllModels() {
    try {
      const res = await fetch('./assets/manifest.json');
      if (res.ok) manifestData = await res.json();
    } catch (_) {}

    await loadTextureUrlsBatched(ALL_TEXTURE_URLS, 4);
    await loadModelKeysBatched(Object.keys(MODEL_PATHS), 3);
    streamedTiers.add(1);
    streamedTiers.add(2);
    streamedTiers.add(3);
  }

  /**
   * Strict < 12 MB Critical Boot loader: loads ONLY the selected hero mech,
   * essential shallow coral/kelp textures, and starter shallow props.
   */
  async function preloadCriticalBootAssets(selectedFrameId = 'breaker', onProgress = null) {
    try {
      const res = await fetch('./assets/manifest.json');
      if (res.ok) manifestData = await res.json();
    } catch (_) {}

    const heroKey = MODEL_PATHS[selectedFrameId] ? selectedFrameId : 'breaker';
    const criticalModels = [heroKey, ...CRITICAL_BOOT_PROPS];
    const total = CRITICAL_BOOT_TEXTURES.length + criticalModels.length;
    let done = 0;
    const report = (label) => {
      done++;
      if (typeof onProgress === 'function') {
        try { onProgress(Math.min(1, done / Math.max(1, total)), label); } catch (_) {}
      }
    };

    // Fire all critical textures + critical models concurrently for sub-3s boot!
    await Promise.all([
      ...CRITICAL_BOOT_TEXTURES.map((url) => ensureTextureLoaded(url).finally(() => report('CALIBRATING HYDRO-OPTICS'))),
      ...criticalModels.map((key) => ensureModelLoaded(key).finally(() => report('LOADING BATHYS-FRAME'))),
    ]);
  }

  /**
   * Lazily stream deep biome textures, rival mechs, deep enemies, Charybdis, and Kraken-Core
   * strictly on demand as dive depth crosses thresholds (> 80m, > 190m) or an operation requires them.
   */
  function streamBiomeAssetsForDepth(depthM = 0, opId = null) {
    const d = Math.max(0, Number(depthM) || 0);
    const op = String(opId || '');
    const needTier1 = d > 38 || (op !== '' && op !== 'op_1_sunlit_shelf');
    const needTier2 =
      d > 80 ||
      op === 'op_2_dreadnought_purge' ||
      op === 'op_2_dreadnought_graveyard' ||
      op === 'op_4_apex_boss_raid' ||
      op === 'endless_abyss' ||
      op === 'pvpve_2v2';
    const needTier3 =
      d > 190 ||
      op === 'op_3_charybdis_abyss' ||
      op === 'op_3_abyssal_trench' ||
      op === 'op_4_apex_boss_raid' ||
      op === 'endless_abyss';

    const tiersToQueue = [];
    if (needTier1 && !streamedTiers.has(1)) tiersToQueue.push(1);
    if (needTier2 && !streamedTiers.has(2)) tiersToQueue.push(2);
    if (needTier3 && !streamedTiers.has(3)) tiersToQueue.push(3);
    if (tiersToQueue.length === 0) return Promise.resolve(false);

    const runStaggeredTiers = async () => {
      try {
        for (const tier of tiersToQueue) {
          const spec = BIOME_STREAM_TIERS[tier];
          if (!spec) continue;
          // Stream Tier-1 vista models FIRST so Carrier IX & all 4 reef props hydrate in <1.5s post-boot!
          if (tier === 1) {
            for (const key of spec.models) {
              if (modelCache.has(key)) continue;
              await yieldIdleMs(35);
              await ensureModelLoaded(key, { priority: false });
            }
            for (const url of spec.textures) {
              if (baseTextureCache.has(url)) continue;
              await yieldIdleMs(35);
              await ensureTextureLoaded(url, { priority: false });
            }
          } else {
            for (const url of spec.textures) {
              if (baseTextureCache.has(url)) continue;
              await yieldIdleMs(40);
              await ensureTextureLoaded(url, { priority: false });
            }
            for (const key of spec.models) {
              if (modelCache.has(key)) continue;
              await yieldIdleMs(70);
              await ensureModelLoaded(key, { priority: false });
            }
          }
        }
        return true;
      } finally {
        biomeStreamsPending = Math.max(0, biomeStreamsPending - 1);
      }
    };
    for (const tier of tiersToQueue) streamedTiers.add(tier);
    biomeStreamsPending++;
    biomeStreamChain = biomeStreamChain.then(runStaggeredTiers, runStaggeredTiers).catch(() => false);
    return biomeStreamChain;
  }

  function streamRemainingAssetsInBackground({ eager = false } = {}) {
    // Guarded against boot bloat: only stream full catalog when explicitly requested with eager:true.
    if (!eager) return;
    const remainingTextures = ALL_TEXTURE_URLS.filter((u) => !baseTextureCache.has(u));
    const remainingModels = Object.keys(MODEL_PATHS).filter((k) => !modelCache.has(k));
    Promise.all([
      loadTextureUrlsBatched(remainingTextures, 3),
      loadModelKeysBatched(remainingModels, 2),
    ]).catch(() => {});
  }

  function onModelLoaded(fn) {
    if (typeof fn !== 'function') return () => {};
    modelListeners.add(fn);
    return () => modelListeners.delete(fn);
  }

  function onTextureLoaded(fn) {
    if (typeof fn !== 'function') return () => {};
    textureListeners.add(fn);
    return () => textureListeners.delete(fn);
  }

  const api = {
    modelCache,
    baseTextureCache,
    getManifest: () => manifestData,
    getStreamedTiers: () => Array.from(streamedTiers),
    isStreamingIdle: () =>
      inFlightModels.size === 0 &&
      inFlightTextures.size === 0 &&
      highGpuQueue.length === 0 &&
      lowGpuQueue.length === 0 &&
      !gpuQueueRunning &&
      biomeStreamsPending === 0,
    setCompileContext: ({ scene: nextScene = null, camera: nextCamera = null } = {}) => {
      if (nextScene) compileScene = nextScene;
      if (nextCamera) compileCamera = nextCamera;
    },
    setBootComplete: (done = true) => {
      bootComplete = Boolean(done);
    },
    loadTex,
    loadSpriteTex,
    sanitizeLoadedModel,
    instantiateModel,
    applyMechLivery,
    ensureModelLoaded,
    ensureTextureLoaded,
    streamBiomeAssetsForDepth,
    preloadAllModels,
    preloadCriticalBootAssets,
    streamRemainingAssetsInBackground,
    onModelLoaded,
    onTextureLoaded,
  };

  _sharedAssetLoader = api;
  for (const cb of _sharedAssetListeners) {
    try { cb(api); } catch (_) {}
  }
  return api;
}
