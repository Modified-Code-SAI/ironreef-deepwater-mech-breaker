// Ironreef: Draco GLB & Seabed PBR Asset Loader, Live Livery Tinting & Tactical Prop Hydration.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { MECH_LIVERIES } from '../sim/constants.mjs';
import { AAAAnimationController } from '../engine/aaa_gameplay_physics_audio.mjs';
import { applyUnderwaterObjectShader } from '../rendering/underwater_shader.mjs';
import { applyMechWarmRimShader } from '../rendering/ocean_vfx.mjs';

export const DRACO_DECODER_URL = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

export const MODEL_PATHS = Object.freeze({
  breaker: './assets/models/mech_pelagic_breaker.glb',
  goliath: './assets/models/mech_hadal_goliath.glb',
  specter: './assets/models/mech_siren_specter.glb',
  manta_drone: './assets/models/enemy_manta_drone.glb',
  dredge_walker: './assets/models/enemy_dredge_walker.glb',
  siren_angler: './assets/models/enemy_siren_angler.glb',
  charybdis_leviathan: './assets/models/boss_charybdis_leviathan.glb',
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
});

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

const _liveryTintTmp = new THREE.Color();
const _liveryAccentTmp = new THREE.Color();
const _whiteTmp = new THREE.Color(0xffffff);

export function applyMechLivery(root, liveryId = 'pelagic_standard') {
  if (!root) return;
  const spec = MECH_LIVERIES[liveryId] || MECH_LIVERIES.pelagic_standard;
  if (!spec) return;
  // Blend tint toward bright neutral so dark navy/steel albedo never crushes into mud
  _liveryTintTmp.set(spec.tintHex || '#ffffff').lerp(_whiteTmp, liveryId === 'pelagic_standard' ? 0.55 : 0.24);
  const boost = liveryId === 'abyssal_stealth' ? 0.92 : liveryId === 'hadal_hazard' ? 1.48 : liveryId === 'coral_vanguard' ? 1.42 : 1.18;
  _liveryTintTmp.multiplyScalar(boost);
  _liveryAccentTmp.set(spec.rimHex || '#67e8f9');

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
      if (m.color) {
        m.color.setHex(m.userData._baseColorHex).multiply(_liveryTintTmp);
      }
      if (m.emissive) {
        if (m.userData._baseEmissiveInt > 0.05) {
          m.emissive.setHex(m.userData._baseEmissiveHex).lerp(_liveryAccentTmp, 0.55);
          m.emissiveIntensity = m.userData._baseEmissiveInt;
        } else if (liveryId !== 'pelagic_standard') {
          // Subtle anodized livery sheen so swatch changes pop crisply underwater
          m.emissive.copy(_liveryAccentTmp);
          m.emissiveIntensity = liveryId === 'hadal_hazard' ? 0.14 : 0.10;
        } else {
          m.emissive.setHex(m.userData._baseEmissiveHex);
          m.emissiveIntensity = m.userData._baseEmissiveInt;
        }
      }
    }
  });
}

export function createAssetLoader({ renderer, sharedUniforms, onTacticalPropLoaded = null } = {}) {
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

  function sanitizeLoadedModel(
    root,
    {
      isActor = true,
      rimHex = '#67e8f9',
      applyUnderwater = true,
      sandSkirtHeight = 0.0,
      propMicroNormalUrl = null,
      liveryId = null,
    } = {}
  ) {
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
          : propMicroNormalUrl
            ? loadTex(propMicroNormalUrl, false, 5)
            : null;
        for (const m of mats) {
          if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) {
            if (typeof m.metalness === 'number') m.metalness = Math.min(m.metalness, isActor ? 0.38 : 0.42);
            if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, isActor ? 0.48 : 0.46);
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

    if (isActor && liveryId) {
      applyMechLivery(root, liveryId);
    }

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

  const TACTICAL_KEYS = new Set([
    'prop_lift_bag_rig',
    'prop_magnetic_sea_mine',
    'prop_salvage_canister',
    'prop_acoustic_decoy',
  ]);

  function notifyTacticalIfReady(key) {
    if (!TACTICAL_KEYS.has(key) || typeof onTacticalPropLoaded !== 'function') return;
    const inst = instantiateModel(key, { isActor: false, applyUnderwater: true });
    if (inst?.root) {
      onTacticalPropLoaded(key, inst.root);
    }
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
                  notifyTacticalIfReady(key);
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

  async function preloadAllModels() {
    try {
      const res = await fetch('./assets/manifest.json');
      if (res.ok) manifestData = await res.json();
    } catch (_) {}

    await loadTextureUrlsBatched(ALL_TEXTURE_URLS, 4);
    await loadModelKeysBatched(Object.keys(MODEL_PATHS), 3);
  }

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
      'prop_salvage_beacon',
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

  return {
    modelCache,
    getManifest: () => manifestData,
    loadTex,
    loadSpriteTex,
    sanitizeLoadedModel,
    instantiateModel,
    applyMechLivery,
    preloadAllModels,
    preloadCriticalBootAssets,
    streamRemainingAssetsInBackground,
  };
}
