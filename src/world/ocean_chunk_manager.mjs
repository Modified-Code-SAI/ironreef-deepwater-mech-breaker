// Ironreef: 4-Ring Quadtree LOD Ocean Seabed Streamer, Multi-Biome PBR Splatting,
// 4 Botanical Instanced Flora Layers, Pooled 3D Rock/Coral Scatter GLBs,
// GPU-Instanced Schooling Reef Fish, Pulsing Abyssal Medusa Jellyfish & Sector Landmarks.
// Enforces <= 4 ms/frame main-thread geometry upload budget and zero untextured primitive stand-ins.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { getSectorCoords, getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { enableWindFoliage } from '../engine/aaa_render_kernel.mjs';
import * as UwShader from '../rendering/underwater_shader.mjs';
import {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  SCATTER_GLB_PATHS,
  SCATTER_VARIANT_KEYS,
  TERRAIN_LOD_PROFILES,
  buildChunkGeometryData,
  computeDesiredChunkList,
  getLodSpecsForQualityTier,
} from './ocean_chunk_worker.mjs';
import { createV2HeroLandmarkManager } from './v2_hero_landmarks.mjs';
import { computeOrganicFloraClusterFactor } from './v3_trench_shelves.mjs';
import { getSharedAssetLoader, onSharedAssetLoaderReady } from '../app/asset_loader.mjs';
import {
  QUALITY_SCATTER_TIERS,
  createDeepFloraFallbackTexture,
  createGiantKelpRibbonGeometry,
  createKelpFrondFallbackTexture,
  createMedusaJellyfishFallbackTexture,
  createMedusaJellyfishGeometry,
  createReefFishFallbackTexture,
  createSculptedReefFishGeometry,
  createSeaFanFallbackTexture,
  createSeaFanGeometry,
  createSeagrassFallbackTexture,
  createSeagrassTuftGeometry,
} from './ocean_flora_kit.mjs';
import {
  applyShaderObstructionDither,
  ensureImmutablePbrPlaceholders,
  swapTextureImageSafely,
} from '../rendering/v4_shader_freeze_guard.mjs';

export {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  QUALITY_SCATTER_TIERS,
  SCATTER_GLB_PATHS,
  TERRAIN_LOD_PROFILES,
  computeDesiredChunkList,
  computeOrganicFloraClusterFactor,
  getLodSpecsForQualityTier,
};

const MAX_FLORA_MULT = QUALITY_SCATTER_TIERS.ultra.floraMult;
const MAX_ROCK_MULT = QUALITY_SCATTER_TIERS.ultra.rockMult;
const SLIPSTREAM_TIER_COUNTS = Object.freeze({
  ultra: 72,
  high: 48,
  auto: 48,
  balanced: 28,
  mobile: 16,
});

// Mobile-only triangle budget tuning (keeps 390x844 mobile cleanly <= 230K tris; desktop 100% untouched!)
const MOBILE_TRI_CAP_TUNING = Object.freeze({
  floraScale: 0.48,
  rockScale: 0.30,
  rockCullDistM: 42,
  floraCullDistM: 72,
  landmarkCullDistM: 88,
  rootRadius: 2,
  fishCountCap: 32,
});

const PROP_KEY_TO_TYPE = Object.freeze({
  prop_basalt_arch: 'basalt_arch',
  prop_coral_outcrop: 'coral_outcrop',
  prop_sunken_wreck: 'sunken_wreck',
  prop_hydrothermal_vent: 'hydrothermal_vent',
  prop_salvage_beacon: 'salvage_vault',
});

const SCATTER_MODEL_KEY_TO_IDX = Object.freeze({
  prop_scatter_reef_boulder: 0,
  prop_scatter_coral_cluster: 1,
  prop_scatter_basalt_slab: 2,
  prop_scatter_sponge_rubble: 3,
});

let _sharedChunkManager = null;
export function getSharedChunkManager() {
  return _sharedChunkManager;
}

function detectMobileViewport() {
  if (typeof window === 'undefined') return false;
  const narrow = window.innerWidth <= 768;
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) && window.innerWidth <= 960;
  return narrow || coarse;
}

function resolveEffectiveQualityTier(tier = 'auto') {
  const key = String(tier || 'auto').trim().toLowerCase();
  if (key === 'performance') return 'balanced';
  if (key === 'auto') return detectMobileViewport() ? 'mobile' : 'auto';
  return QUALITY_SCATTER_TIERS[key] ? key : 'auto';
}

function countGeoTriangles(geo) {
  if (!geo) return 0;
  if (geo.index) return Math.floor(geo.index.count / 3);
  if (geo.attributes?.position) return Math.floor(geo.attributes.position.count / 3);
  return 0;
}

function createProceduralSeabedNormalTexture(size = 256) {
  if (typeof document === 'undefined') return null;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const dx = Math.cos(u * 4.0 + Math.sin(v * 2.0) * 1.4) * 0.42 + Math.sin(v * 6.0 - u * 2.0) * 0.16;
      const dz = Math.cos(v * 2.0) * Math.cos(u * 4.0) * 0.28 - Math.sin(v * 6.0 - u * 2.0) * 0.24;
      const len = Math.hypot(dx, dz, 1.0) || 1.0;
      const idx = (y * size + x) * 4;
      data[idx + 0] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(((1.0 / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a crisp 512x512 procedural seabed micro-detail CanvasTexture used as an immediate
 * zero-pop fallback until baked `./assets/textures/coral_sand_albedo.png` finishes streaming.
 */
function createProceduralSeabedTexture(size = 512) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#c8c4b8';
  ctx.fillRect(0, 0, size, size);

  // Seamless periodic sand ripples + mineral grain
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const ripple = Math.sin(u * 4.0 + Math.sin(v * 2.0) * 1.4) * 14.0 + Math.cos(v * 6.0 - u * 2.0) * 6.0;
      const grain = (((x * 374761393 + y * 668265263) ^ (x * y)) & 255) / 255.0 - 0.5;
      const shade = Math.max(120, Math.min(242, Math.round(205 + ripple + grain * 24)));
      const idx = (y * size + x) * 4;
      d[idx + 0] = shade;
      d[idx + 1] = Math.max(115, shade - 3);
      d[idx + 2] = Math.max(110, shade - 9);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class OceanChunkManager {
  constructor(scene, renderer, sharedUniforms, floatingOrigin, {
    seed = 1337,
    workerCount = 2,
    maxUploadBudgetMs = 3.6,
    rootRadius = 3,
    sectorRadius = 2,
    enableFishSchools = true,
    enableAbyssalJellyfish = true,
    qualityTier = 'auto',
    dracoDecoderPath = './decoders/draco/',
  } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.sharedUniforms = sharedUniforms;
    this.floatingOrigin = floatingOrigin;
    this.seed = seed >>> 0;
    this.maxUploadBudgetMs = Math.min(4.0, Math.max(1.0, maxUploadBudgetMs));
    this.rootRadius = rootRadius;
    this.sectorRadius = sectorRadius;

    this._requestedQualityTier = String(qualityTier || 'auto').trim().toLowerCase();
    this._qualityTier = resolveEffectiveQualityTier(this._requestedQualityTier);
    this._qualityConfig = QUALITY_SCATTER_TIERS[this._qualityTier];
    this._lodSpecs = getLodSpecsForQualityTier(this._qualityConfig.terrainLodProfile || 'desktop');
    this.sectorRadius = this._qualityConfig.sectorRadius ?? sectorRadius;
    this._linkedAssetLoader = null;
    this._unsubAssetLoader = null;
    this._unsubModelLoaded = null;
    this._unsubTextureLoaded = null;

    this.root = new THREE.Group();
    this.root.name = 'Ironreef_OceanWorld';
    this.scene.add(this.root);

    this.terrainGroup = new THREE.Group();
    this.terrainGroup.name = 'Ironreef_TerrainChunks';
    this.kelpGroup = new THREE.Group();
    this.kelpGroup.name = 'Ironreef_KelpForests';
    this.floraGroup = new THREE.Group();
    this.floraGroup.name = 'Ironreef_BenthicFlora';
    this.scatterGroup = new THREE.Group();
    this.scatterGroup.name = 'Ironreef_RockScatter';
    this.propsGroup = new THREE.Group();
    this.propsGroup.name = 'Ironreef_SectorLandmarks';
    this.root.add(this.terrainGroup, this.kelpGroup, this.floraGroup, this.scatterGroup, this.propsGroup);

    // Chunk tracking
    this._chunks = new Map();        // key -> chunk record (terrain, 4 flora layers, rock scatter meshes, raw scatter buffers)
    this._inFlightKeys = new Set();  // keys requested from workers
    this._queuedUploadKeys = new Set(); // keys completed by workers & awaiting time-sliced GPU upload (prevents duplicate rebuilds!)
    this._desiredKeys = new Set();
    this._uploadQueue = [];          // completed worker payloads awaiting <=2.4ms main-thread GPU upload
    this._lastUploadMs = 0;

    // Sector landmark tracking & pooled GLB templates
    this._loadedSectors = new Map(); // "sx:sz" -> { key, sx, sz, group, meshes, features }
    this._propTemplates = new Map(); // propType -> THREE.Group template
    this._propLoading = new Set();
    this._pendingPropHydrations = []; // { sectorKey, feature }

    // Pooled 3D rock/coral/basalt/sponge scatter templates (indexed by variantIdx 0..3)
    this._scatterTemplates = new Array(SCATTER_VARIANT_KEYS.length).fill(null); // { geometry, material }
    this._scatterLoading = new Set();
    this._pendingScatterHydrations = []; // { chunkKey, variantIdx } time-sliced <= 1/frame
    this._pendingModelIngests = [];      // { modelKey, entry } staggered <= 1/frame on async GLB arrival
    this._pendingTextureSwaps = [];      // { url, baseTex } staggered <= 1/frame to avoid multi-1K mipmap spikes

    // Reusable scratch Object3D for instanced matrix generation
    this._tmpDummy = new THREE.Object3D();

    // Fallback wind-foliage hooks (only populated when applyUnderwaterFoliageShader is absent)
    this._foliageWindHooks = [];

    // Subscribe to FloatingOriginManager shifts
    this._unsubOrigin = floatingOrigin
      ? floatingOrigin.onShift((dx, dy, dz) => this._onOriginShift(dx, dy, dz))
      : () => {};

    // Initialize shared seabed PBR material + multi-biome texture uniform refs + underwater shader
    this._initSeabedMaterial();

    // Initialize 4 botanical instanced geometry + material layers (kelp, seagrass, seafan, deep_flora)
    this._initBotanicalAssets();

    // Initialize GPU-instanced schooling reef fish (allocated at ultra capacity, scaled by tier)
    this._fishState = null;
    if (enableFishSchools) {
      this._initReefFishSchools(QUALITY_SCATTER_TIERS.ultra.fishCount);
    }

    // Initialize GPU-instanced pulsing bioluminescent deep-sea jellyfish
    this._jellyState = null;
    if (enableAbyssalJellyfish) {
      this._initAbyssalJellyfish(QUALITY_SCATTER_TIERS.ultra.jellyCount);
    }

    // Initialize lightweight GPU-instanced Basalt Canyon slipstream current ribbons (<= 0.2ms GPU)
    this._slipstreamState = null;
    this._initBasaltSlipstreams(SLIPSTREAM_TIER_COUNTS.ultra);

    // Wire v2.0 Hero Landmarks manager cleanly inside OceanChunkManager
    this.heroLandmarkManager = createV2HeroLandmarkManager(this.root, getSharedAssetLoader(), this.sharedUniforms, {
      floatingOrigin: this.floatingOrigin,
    });
    this.heroLandmarkManager.setQualityTier(this._qualityTier);

    // Initialize Draco + GLTFLoader & bind shared assetLoader (zero duplicate downloads & strict <12MB boot!)
    this._initPropLoaders(dracoDecoderPath);
    this._bindSharedAssetLoader();

    // Initialize ES Module Web Worker pool (with safe fallback if Worker unavailable)
    this._workers = [];
    this._workerCursor = 0;
    this._initWorkers(workerCount);
    _sharedChunkManager = this;
  }

  _getMaxAnisotropy() {
    return this.renderer?.capabilities?.getMaxAnisotropy
      ? this.renderer.capabilities.getMaxAnisotropy()
      : 4;
  }

  _makeBiomePlaceholderTex(rgba, isSrgb) {
    const data = new Uint8Array(16);
    for (let i = 0; i < 16; i += 4) {
      data[i + 0] = rgba[0];
      data[i + 1] = rgba[1];
      data[i + 2] = rgba[2];
      data[i + 3] = rgba[3];
    }
    const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = this._getMaxAnisotropy();
    tex.needsUpdate = true;
    return tex;
  }

  _initSeabedMaterial() {
    const fallbackMap = createProceduralSeabedTexture(512);
    const maxAniso = this._getMaxAnisotropy();

    if (fallbackMap) fallbackMap.anisotropy = maxAniso;

    const flatNormalData = new Uint8Array([128, 128, 255, 255, 128, 128, 255, 255, 128, 128, 255, 255, 128, 128, 255, 255]);
    const flatNormalTex = new THREE.DataTexture(flatNormalData, 2, 2, THREE.RGBAFormat);
    flatNormalTex.colorSpace = THREE.NoColorSpace;
    flatNormalTex.needsUpdate = true;
    flatNormalTex.userData = { _v4SharedSingleton: true };
    this._flatNormalTex = flatNormalTex;

    const neutralOrmTex = this._makeBiomePlaceholderTex([255, 224, 10, 255], false);
    this._neutralOrmTex = neutralOrmTex;

    const procNormalTex = createProceduralSeabedNormalTexture(256) || this._makeBiomePlaceholderTex([128, 128, 255, 255], false);
    this._procSeabedNormalTex = procNormalTex;

    this.seabedMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: fallbackMap || null,
      normalMap: procNormalTex,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: neutralOrmTex,
      aoMap: neutralOrmTex,
      aoMapIntensity: 0.75,
      roughness: 0.88,
      metalness: 0.04,
    });
    // Guarantee immutable PBR map/normalMap/roughnessMap/aoMap defines BEFORE first render (zero recompiles!)
    ensureImmutablePbrPlaceholders(this.seabedMaterial, {
      wrap: THREE.RepeatWrapping,
      anisotropy: maxAniso,
    });

    // Attach live multi-biome PBR texture uniform refs pre-bound to 2x2 placeholders BEFORE applyUnderwaterSeabedShader
    const biomeTextures = {
      tKelpRockMap: { value: this._makeBiomePlaceholderTex([180, 196, 178, 255], true) },
      tKelpRockNormal: { value: this._makeBiomePlaceholderTex([128, 128, 255, 255], false) },
      tKelpRockOrm: { value: this._makeBiomePlaceholderTex([255, 224, 10, 255], false) },
      tBasaltMap: { value: this._makeBiomePlaceholderTex([96, 108, 124, 255], true) },
      tBasaltNormal: { value: this._makeBiomePlaceholderTex([128, 128, 255, 255], false) },
      tBasaltOrm: { value: this._makeBiomePlaceholderTex([255, 224, 10, 255], false) },
      tObsidianMap: { value: this._makeBiomePlaceholderTex([46, 52, 66, 255], true) },
      tObsidianNormal: { value: this._makeBiomePlaceholderTex([128, 128, 255, 255], false) },
      tObsidianOrm: { value: this._makeBiomePlaceholderTex([255, 224, 10, 255], false) },
      uBiomeTexReady: { value: new THREE.Vector3(0, 0, 0) },
    };
    this.seabedMaterial.userData.biomeTextures = biomeTextures;
    this._biomeTextures = biomeTextures;

    if (this.sharedUniforms) {
      UwShader.applyUnderwaterSeabedShader(this.seabedMaterial, this.sharedUniforms, {
        causticScale: 0.085,
        causticIntensity: 0.78,
        sonarBoost: 1.15,
        isSeabedTerrain: true,
        biomeTextures,
      });
    }
    // Seabed textures are hot-swapped zero-recompile via `_onSharedTextureLoaded` from asset_loader.mjs
  }

  _onSharedTextureLoaded(url, baseTex, { immediate = false } = {}) {
    if (!url || !baseTex) return;
    if (!immediate) {
      this._pendingTextureSwaps.push({ url, baseTex });
      return;
    }
    this._applySharedTextureSwap(url, baseTex);
  }

  _applySharedTextureSwap(url, baseTex) {
    if (!url || !baseTex) return;
    const bt = this._biomeTextures;
    const aniso = this._getMaxAnisotropy();
    const tileSrgb = { isSrgb: true, wrap: THREE.RepeatWrapping, anisotropy: aniso };
    const tileLin = { isSrgb: false, wrap: THREE.RepeatWrapping, anisotropy: aniso };
    const spriteSrgb = { isSrgb: true, wrap: THREE.ClampToEdgeWrapping, anisotropy: aniso };
    const spriteLin = { isSrgb: false, wrap: THREE.ClampToEdgeWrapping, anisotropy: aniso };

    if (url.endsWith('/coral_sand_albedo.png')) {
      this.seabedMaterial.map = swapTextureImageSafely(this.seabedMaterial.map, baseTex, tileSrgb);
    } else if (url.endsWith('/coral_sand_normal.png')) {
      this.seabedMaterial.normalMap = swapTextureImageSafely(this.seabedMaterial.normalMap, baseTex, tileLin);
      this.seabedMaterial.normalScale.set(1.15, 1.15);
    } else if (url.endsWith('/coral_sand_orm.png')) {
      const orm = swapTextureImageSafely(this.seabedMaterial.roughnessMap, baseTex, tileLin);
      this.seabedMaterial.roughnessMap = orm;
      if (this.seabedMaterial.aoMap && this.seabedMaterial.aoMap !== orm) {
        this.seabedMaterial.aoMap = swapTextureImageSafely(this.seabedMaterial.aoMap, baseTex, tileLin);
      } else {
        this.seabedMaterial.aoMap = orm;
      }
      this.seabedMaterial.aoMapIntensity = 0.75;
    } else if (bt && url.endsWith('/kelp_rock_albedo.png')) {
      bt.tKelpRockMap.value = swapTextureImageSafely(bt.tKelpRockMap.value, baseTex, tileSrgb);
      bt.uBiomeTexReady.value.x = 1.0;
    } else if (bt && url.endsWith('/kelp_rock_normal.png')) {
      bt.tKelpRockNormal.value = swapTextureImageSafely(bt.tKelpRockNormal.value, baseTex, tileLin);
    } else if (bt && url.endsWith('/kelp_rock_orm.png')) {
      bt.tKelpRockOrm.value = swapTextureImageSafely(bt.tKelpRockOrm.value, baseTex, tileLin);
    } else if (bt && url.endsWith('/basalt_cliff_albedo.png')) {
      bt.tBasaltMap.value = swapTextureImageSafely(bt.tBasaltMap.value, baseTex, tileSrgb);
      bt.uBiomeTexReady.value.y = 1.0;
    } else if (bt && url.endsWith('/basalt_cliff_normal.png')) {
      bt.tBasaltNormal.value = swapTextureImageSafely(bt.tBasaltNormal.value, baseTex, tileLin);
    } else if (bt && url.endsWith('/basalt_cliff_orm.png')) {
      bt.tBasaltOrm.value = swapTextureImageSafely(bt.tBasaltOrm.value, baseTex, tileLin);
    } else if (bt && url.endsWith('/vent_obsidian_albedo.png')) {
      bt.tObsidianMap.value = swapTextureImageSafely(bt.tObsidianMap.value, baseTex, tileSrgb);
      bt.uBiomeTexReady.value.z = 1.0;
    } else if (bt && url.endsWith('/vent_obsidian_normal.png')) {
      bt.tObsidianNormal.value = swapTextureImageSafely(bt.tObsidianNormal.value, baseTex, tileLin);
    } else if (bt && url.endsWith('/vent_obsidian_orm.png')) {
      bt.tObsidianOrm.value = swapTextureImageSafely(bt.tObsidianOrm.value, baseTex, tileLin);
    } else if (url.endsWith('/kelp_giant_frond_albedo.png') && this._kelpMat) {
      this._kelpMat.map = swapTextureImageSafely(this._kelpMat.map, baseTex, spriteSrgb);
    } else if (url.endsWith('/kelp_giant_frond_normal.png') && this._kelpMat) {
      this._kelpMat.normalMap = swapTextureImageSafely(this._kelpMat.normalMap, baseTex, spriteLin);
    } else if (url.endsWith('/seagrass_eelgrass_albedo.png') && this._seagrassMat) {
      this._seagrassMat.map = swapTextureImageSafely(this._seagrassMat.map, baseTex, spriteSrgb);
    } else if (url.endsWith('/seagrass_eelgrass_normal.png') && this._seagrassMat) {
      this._seagrassMat.normalMap = swapTextureImageSafely(this._seagrassMat.normalMap, baseTex, spriteLin);
    } else if (url.endsWith('/gorgonian_seafan_albedo.png') && this._seaFanMat) {
      this._seaFanMat.map = swapTextureImageSafely(this._seaFanMat.map, baseTex, spriteSrgb);
    } else if (url.endsWith('/gorgonian_seafan_normal.png') && this._seaFanMat) {
      this._seaFanMat.normalMap = swapTextureImageSafely(this._seaFanMat.normalMap, baseTex, spriteLin);
    } else if (url.endsWith('/deep_whip_tubeworm_albedo.png') && this._deepFloraMat) {
      this._deepFloraMat.map = swapTextureImageSafely(this._deepFloraMat.map, baseTex, spriteSrgb);
    } else if (url.endsWith('/deep_whip_tubeworm_normal.png') && this._deepFloraMat) {
      this._deepFloraMat.normalMap = swapTextureImageSafely(this._deepFloraMat.normalMap, baseTex, spriteLin);
    } else if (url.endsWith('/reef_fish_atlas_albedo.png') && this._fishState?.mesh?.material) {
      this._fishState.mesh.material.map = swapTextureImageSafely(this._fishState.mesh.material.map, baseTex, spriteSrgb);
    } else if (url.endsWith('/abyssal_jellyfish_albedo.png') && this._jellyState?.mesh?.material) {
      this._jellyState.mesh.material.map = swapTextureImageSafely(this._jellyState.mesh.material.map, baseTex, spriteSrgb);
    }
  }

  _onSharedModelLoaded(modelKey, entry, { immediate = false } = {}) {
    if (!modelKey || !entry?.scene) return;
    const propType = PROP_KEY_TO_TYPE[modelKey];
    const scatterIdx = SCATTER_MODEL_KEY_TO_IDX[modelKey];
    if (!propType && scatterIdx === undefined) return;
    if (!immediate) {
      this._pendingModelIngests.push({ modelKey, entry });
      return;
    }
    this._applySharedModelIngest(modelKey, entry, true);
  }

  _applySharedModelIngest(modelKey, entry, immediate = false) {
    if (!modelKey || !entry?.scene) return;
    const propType = PROP_KEY_TO_TYPE[modelKey];
    if (propType && !this._propTemplates.has(propType)) {
      this._ingestPropTemplate(propType, entry.scene.clone(true), immediate);
    }
    const scatterIdx = SCATTER_MODEL_KEY_TO_IDX[modelKey];
    if (scatterIdx !== undefined && !this._scatterTemplates[scatterIdx]) {
      this._ingestScatterTemplate(scatterIdx, SCATTER_VARIANT_KEYS[scatterIdx], entry.scene, immediate);
    }
  }

  _bindSharedAssetLoader() {
    this._unsubAssetLoader = onSharedAssetLoaderReady((loader) => {
      if (!loader || this._linkedAssetLoader === loader) return;
      this._linkedAssetLoader = loader;
      if (this.heroLandmarkManager) this.heroLandmarkManager.setAssetLoader(loader);
      if (loader.baseTextureCache) {
        for (const [url, tex] of loader.baseTextureCache.entries()) {
          this._onSharedTextureLoaded(url, tex, { immediate: true });
        }
      }
      if (loader.modelCache) {
        for (const [k, entry] of loader.modelCache.entries()) {
          this._onSharedModelLoaded(k, entry, { immediate: true });
        }
      }
      this._unsubTextureLoaded = loader.onTextureLoaded?.((url, tex) => this._onSharedTextureLoaded(url, tex, { immediate: false })) || null;
      this._unsubModelLoaded = loader.onModelLoaded?.((k, entry) => this._onSharedModelLoaded(k, entry, { immediate: false })) || null;
    });
  }

  _applyFoliageShader(mat, opts) {
    if (this.sharedUniforms && typeof UwShader.applyUnderwaterFoliageShader === 'function') {
      UwShader.applyUnderwaterFoliageShader(mat, this.sharedUniforms, opts);
      return;
    }

    // Standalone Wave-1 fallback: GPU wind sway + standard underwater object shader
    const hook = enableWindFoliage(mat, {
      windSpeed: opts.swaySpeed ?? 1.15,
      windStrength: opts.swayAmplitude ?? 0.34,
    });
    if (hook) this._foliageWindHooks.push(hook);

    if (this.sharedUniforms) {
      UwShader.applyUnderwaterObjectShader(mat, this.sharedUniforms, {
        causticIntensity: opts.causticIntensity ?? 0.65,
        sonarBoost: opts.sonarBoost ?? 0.65,
      });
    }
  }

  _streamSpriteTextures(mat, baseName, normalScale = 0.85) {
    ensureImmutablePbrPlaceholders(mat, {
      wrap: THREE.ClampToEdgeWrapping,
      anisotropy: this._getMaxAnisotropy(),
    });
    mat.normalScale = new THREE.Vector2(normalScale, normalScale);
    // Zero-recompile sprite texture hydration happens via `_onSharedTextureLoaded` from asset_loader.mjs
    void baseName;
  }

  _initBotanicalAssets() {
    // 1. Giant Kelp canopy tiered branching forests (warm golden-olive Macrocystis tint)
    this._kelpGeo = createGiantKelpRibbonGeometry(THREE);
    this._kelpMat = new THREE.MeshStandardMaterial({
      map: createKelpFrondFallbackTexture(512, THREE),
      color: 0xd9e89c,
      transparent: false,
      alphaTest: 0.24,
      side: THREE.DoubleSide,
      roughness: 0.74,
      metalness: 0.02,
    });
    this._applyFoliageShader(this._kelpMat, {
      swaySpeed: 1.05,
      swayAmplitude: 0.42,
      subsurfaceColor: '#c4e878',
      subsurfaceStrength: 0.65,
      bendRadius: 5.8,
      bendStrength: 1.55,
      sightlineFadeRadius: 2.8,
      causticIntensity: 0.68,
      sonarBoost: 0.14,
    });
    this._streamSpriteTextures(this._kelpMat, 'kelp_giant_frond', 0.85);

    // 2. Shallow shelf Seagrass / Eelgrass meadow tufts (warm sunlit seagrass green)
    this._seagrassGeo = createSeagrassTuftGeometry(THREE);
    this._seagrassMat = new THREE.MeshStandardMaterial({
      map: createSeagrassFallbackTexture(512, THREE),
      color: 0xcceea8,
      transparent: false,
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.02,
    });
    this._applyFoliageShader(this._seagrassMat, {
      swaySpeed: 1.55,
      swayAmplitude: 0.28,
      subsurfaceColor: '#98e69a',
      subsurfaceStrength: 0.58,
      bendRadius: 4.5,
      bendStrength: 1.35,
      sightlineFadeRadius: 2.0,
      causticIntensity: 0.74,
      sonarBoost: 0.14,
    });
    this._streamSpriteTextures(this._seagrassMat, 'seagrass_eelgrass', 0.72);

    // 3. Shallow coral-ledge Gorgonian Sea-Fans
    this._seaFanGeo = createSeaFanGeometry(THREE);
    this._seaFanMat = new THREE.MeshStandardMaterial({
      map: createSeaFanFallbackTexture(512, THREE),
      color: 0xffd6c9,
      transparent: false,
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.04,
    });
    this._applyFoliageShader(this._seaFanMat, {
      swaySpeed: 0.88,
      swayAmplitude: 0.20,
      subsurfaceColor: '#fb7185',
      subsurfaceStrength: 0.52,
      bendRadius: 4.2,
      bendStrength: 0.95,
      sightlineFadeRadius: 2.2,
      causticIntensity: 0.64,
      sonarBoost: 0.15,
    });
    this._streamSpriteTextures(this._seaFanMat, 'gorgonian_seafan', 0.85);

    // 4. Abyssal Whip-Corals & Hydrothermal Tube-Worm Colonies
    this._deepFloraMat = new THREE.MeshStandardMaterial({
      map: createDeepFloraFallbackTexture(512, THREE),
      color: 0xcffafe,
      emissive: new THREE.Color('#0891b2'),
      emissiveIntensity: 0.42,
      transparent: false,
      alphaTest: 0.20,
      side: THREE.DoubleSide,
      roughness: 0.62,
      metalness: 0.06,
    });
    this._applyFoliageShader(this._deepFloraMat, {
      swaySpeed: 0.72,
      swayAmplitude: 0.24,
      subsurfaceColor: '#22d3ee',
      subsurfaceStrength: 0.65,
      bendRadius: 4.6,
      bendStrength: 1.15,
      sightlineFadeRadius: 2.2,
      causticIntensity: 0.25,
      sonarBoost: 0.18,
    });
    this._streamSpriteTextures(this._deepFloraMat, 'deep_whip_tubeworm', 0.85);
  }

  _initReefFishSchools(maxFish = 280) {
    const geo = createSculptedReefFishGeometry(THREE);
    const tex = createReefFishFallbackTexture(512, THREE);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.18,
      side: THREE.DoubleSide,
      roughness: 0.34,
      metalness: 0.24,
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.16,
    });
    ensureImmutablePbrPlaceholders(mat, {
      wrap: THREE.ClampToEdgeWrapping,
      anisotropy: this._getMaxAnisotropy(),
    });

    // Fish atlas texture hydrates zero-duplicate via `_onSharedTextureLoaded` from asset_loader.mjs

    // Inject GPU tail-swim undulation into fish vertex shader
    const fishTimeUniform = { value: 0.0 };
    const prevKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = function customProgramCacheKey() {
      const base = typeof prevKey === 'function' ? prevKey.call(this) || '' : '';
      return `${base}_ironreef_fish_v2`;
    };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFishTime = fishTimeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uFishTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float tailFactor = clamp((position.z + 0.36) / 1.02, 0.0, 1.0);
           float phaseSeed = 0.0;
           #ifdef USE_INSTANCING
             phaseSeed = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
           #endif
           transformed.x += sin(uFishTime * 11.2 + phaseSeed - position.z * 6.8) * 0.115 * tailFactor * tailFactor;`
        );
    };

    if (this.sharedUniforms) {
      UwShader.applyUnderwaterObjectShader(mat, this.sharedUniforms, {
        causticIntensity: 0.52,
        sonarBoost: 0.75,
      });
    }
    mat.needsUpdate = true;

    const instMesh = new THREE.InstancedMesh(geo, mat, maxFish);
    instMesh.name = 'Ironreef_SchoolingReefFish';
    instMesh.castShadow = false;
    instMesh.receiveShadow = false;
    instMesh.frustumCulled = false;
    instMesh.userData.isCutoutCardCluster = true;
    const initFishTarget =
      this._qualityTier === 'mobile'
        ? Math.min(this._qualityConfig.fishCount, MOBILE_TRI_CAP_TUNING.fishCountCap)
        : this._qualityConfig.fishCount;
    instMesh.count = Math.min(maxFish, initFishTarget);

    const schoolCount = 7;
    const schools = [];
    for (let s = 0; s < schoolCount; s++) {
      const ang = (s / schoolCount) * Math.PI * 2;
      schools.push({
        anchorAngle: ang,
        orbitRadius: 20 + (s % 4) * 14,
        speed: 0.22 + (s % 3) * 0.075,
        depthOffset: -9 - (s % 4) * 9.5,
        phase: s * 1.4,
      });
    }

    const fishData = [];
    const dummy = new THREE.Object3D();
    let seed = 424242;
    const rand = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < maxFish; i++) {
      const schoolIdx = i % schoolCount;
      fishData.push({
        schoolIdx,
        localR: 1.2 + rand() * 5.8,
        localAngle: rand() * Math.PI * 2,
        localY: (rand() - 0.5) * 4.8,
        scale: 0.52 + rand() * 0.68,
        speedJitter: 0.84 + rand() * 0.32,
      });
      dummy.position.set(0, -18, 0);
      dummy.updateMatrix();
      instMesh.setMatrixAt(i, dummy.matrix);
    }
    instMesh.instanceMatrix.needsUpdate = true;
    this.root.add(instMesh);

    this._fishState = {
      mesh: instMesh,
      maxFish,
      fishTimeUniform,
      schools,
      fishData,
      dummy,
    };
  }

  _initAbyssalJellyfish(maxJellies = 48) {
    const geo = createMedusaJellyfishGeometry(THREE);
    const tex = createMedusaJellyfishFallbackTexture(512, THREE);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      color: 0xe0f2fe,
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 0.78,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.25,
      metalness: 0.05,
    });
    ensureImmutablePbrPlaceholders(mat, {
      wrap: THREE.ClampToEdgeWrapping,
      anisotropy: this._getMaxAnisotropy(),
    });

    // Jellyfish albedo hydrates lazily at depth > 80m via `_onSharedTextureLoaded` from asset_loader.mjs

    // Inject GPU bell-contraction & tentacle-propulsion undulation (using uv.y encoding)
    const jellyTimeUniform = { value: 0.0 };
    const prevKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = function customProgramCacheKey() {
      const base = typeof prevKey === 'function' ? prevKey.call(this) || '' : '';
      return `${base}_ironreef_jelly_v1`;
    };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uJellyTime = jellyTimeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uJellyTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float jPhase = 0.0;
           #ifdef USE_INSTANCING
             jPhase = instanceMatrix[3].x * 0.19 + instanceMatrix[3].z * 0.23;
           #endif
           float pulse = sin(uJellyTime * 2.15 + jPhase);
           // uv.y >= 0.52 encodes umbrella bell; uv.y < 0.52 encodes trailing oral-arm tentacles
           float bellMask = smoothstep(0.50, 0.58, uv.y);
           float bellRim = (1.0 - smoothstep(0.56, 0.96, uv.y)) * bellMask;
           float radialContract = 1.0 - pulse * 0.22 * bellRim;
           transformed.x *= radialContract;
           transformed.z *= radialContract;
           transformed.y += pulse * 0.08 * bellMask;
           float tentMask = 1.0 - bellMask;
           float tipFactor = clamp(1.0 - uv.y / 0.48, 0.0, 1.0) * tentMask;
           transformed.x += sin(uJellyTime * 2.6 + jPhase - tipFactor * 3.8) * 0.18 * tipFactor;
           transformed.z += cos(uJellyTime * 2.2 + jPhase - tipFactor * 3.4) * 0.16 * tipFactor;`
        );
    };

    if (this.sharedUniforms) {
      UwShader.applyUnderwaterObjectShader(mat, this.sharedUniforms, {
        causticIntensity: 0.15,
        sonarBoost: 0.95,
      });
    }
    mat.needsUpdate = true;

    const instMesh = new THREE.InstancedMesh(geo, mat, maxJellies);
    instMesh.name = 'Ironreef_AbyssalJellyfish';
    instMesh.castShadow = false;
    instMesh.receiveShadow = false;
    instMesh.frustumCulled = false;
    instMesh.visible = false;
    instMesh.userData.isCutoutCardCluster = true;
    instMesh.count = Math.min(maxJellies, this._qualityConfig.jellyCount);

    const jellyData = [];
    const dummy = new THREE.Object3D();
    let seed = 881927;
    const rand = () => {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < maxJellies; i++) {
      const colonyIdx = i % 5;
      jellyData.push({
        colonyIdx,
        angle: rand() * Math.PI * 2,
        localR: 2.2 + rand() * 11.5,
        driftSpeed: 0.03 + rand() * 0.04,
        yOffset: (rand() - 0.5) * 14.0,
        bobAmp: 1.2 + rand() * 2.0,
        bobSpeed: 0.55 + rand() * 0.45,
        phase: rand() * Math.PI * 2,
        scale: 0.72 + rand() * 1.15,
      });
      dummy.position.set(0, -120, 0);
      dummy.updateMatrix();
      instMesh.setMatrixAt(i, dummy.matrix);
    }
    instMesh.instanceMatrix.needsUpdate = true;
    this.root.add(instMesh);

    this._jellyState = {
      mesh: instMesh,
      maxJellies,
      jellyTimeUniform,
      jellyData,
      dummy,
    };
  }

  /**
   * Lightweight single-draw-call instanced Basalt Canyon slipstream current ribbons.
   * Uses a custom 8-segment tapered ribbon BufferGeometry and pure GPU scrolling wave shader
   * (<= 0.2ms GPU, zero per-frame CPU allocations, hidden whenever `this.root.visible === false`).
   */
  _initBasaltSlipstreams(maxRibbons = 96) {
    const segs = 8;
    const vertsPerRow = 2;
    const positions = new Float32Array((segs + 1) * vertsPerRow * 3);
    const uvs = new Float32Array((segs + 1) * vertsPerRow * 2);
    const indices = new Uint16Array(segs * 6);
    const lengthM = 16.0;
    const halfWidthM = 0.58;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const z = (u - 0.5) * lengthM; // aligned along +Z current heading
      const taper = Math.sin(u * Math.PI);
      const w = halfWidthM * (0.28 + 0.72 * taper);
      const vOff = i * 2;

      positions[(vOff + 0) * 3 + 0] = -w;
      positions[(vOff + 0) * 3 + 1] = 0;
      positions[(vOff + 0) * 3 + 2] = z;

      positions[(vOff + 1) * 3 + 0] = w;
      positions[(vOff + 1) * 3 + 1] = 0;
      positions[(vOff + 1) * 3 + 2] = z;

      uvs[(vOff + 0) * 2 + 0] = u;
      uvs[(vOff + 0) * 2 + 1] = 0;
      uvs[(vOff + 1) * 2 + 0] = u;
      uvs[(vOff + 1) * 2 + 1] = 1;
    }

    let idx = 0;
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices[idx++] = a;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = b;
      indices[idx++] = d;
      indices[idx++] = c;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();

    const slipTimeUniform = { value: 0.0 };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: slipTimeUniform,
        uColor: { value: new THREE.Color('#38bdf8') },
        uOpacity: { value: 0.34 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          vUv = uv;
          float phase = 0.0;
          #ifdef USE_INSTANCING
            phase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
          #endif
          vPhase = phase;
          vec3 p = position;
          // Continuous hydrodynamic slipstream undulation & forward glide along +Z
          float wave = sin(uv.x * 9.42477 - uTime * 4.2 + phase);
          p.x += wave * 0.28 * sin(uv.x * 3.14159);
          p.y += cos(uv.x * 6.28318 - uTime * 3.1 + phase) * 0.22;
          p.z += (fract(uTime * 0.28 + phase * 0.15915) - 0.5) * 14.0;
          #ifdef USE_INSTANCING
            vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          #else
            vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          #endif
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vPhase;
        void main() {
          float endFade = smoothstep(0.0, 0.22, vUv.x) * (1.0 - smoothstep(0.78, 1.0, vUv.x));
          float edgeFade = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
          float streak = 0.52 + 0.48 * sin(vUv.x * 18.0 - uTime * 7.5 + vPhase);
          float alpha = clamp(endFade * edgeFade * streak * uOpacity, 0.0, 0.72);
          if (alpha < 0.008) discard;
          vec3 col = mix(uColor * 0.85, vec3(0.78, 0.97, 1.0), streak * edgeFade * 0.55);
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(3.5)), alpha);
        }
      `,
    });

    const instMesh = new THREE.InstancedMesh(geo, mat, maxRibbons);
    instMesh.name = 'Ironreef_BasaltSlipstreams';
    instMesh.castShadow = false;
    instMesh.receiveShadow = false;
    instMesh.frustumCulled = false;
    instMesh.visible = false;
    instMesh.userData.isVFX = true;
    instMesh.count = 0;

    // Pre-allocated deterministic polar offsets around focus cell (zero per-frame allocations)
    const offsets = [];
    let s = 314159265 >>> 0;
    const rand = () => {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 0xffffffff;
    };
    for (let i = 0; i < maxRibbons; i++) {
      const ang = i * 2.399963229728653;
      const rad = 12.0 + Math.sqrt((i + 0.5) / maxRibbons) * 145.0;
      offsets.push({
        dx: Math.cos(ang) * rad,
        dz: Math.sin(ang) * rad,
        heightAboveFloor: 4.5 + rand() * 24.0,
        scaleLen: 0.75 + rand() * 0.85,
        scaleWidth: 0.72 + rand() * 0.65,
        roll: (rand() - 0.5) * 0.9,
      });
    }

    this.root.add(instMesh);
    this._slipstreamState = {
      mesh: instMesh,
      maxRibbons,
      tierCap: SLIPSTREAM_TIER_COUNTS[this._qualityTier] ?? 72,
      slipTimeUniform,
      offsets,
      dummy: new THREE.Object3D(),
      lastCellX: NaN,
      lastCellZ: NaN,
      lastSeed: this.seed,
      activeCount: 0,
    };
  }

  _updateBasaltSlipstreams(elapsedSec, focusWorldX, focusWorldY, focusWorldZ) {
    const st = this._slipstreamState;
    if (!st) return;
    if (!this.root.visible || st.tierCap <= 0) {
      st.mesh.visible = false;
      return;
    }

    st.slipTimeUniform.value = elapsedSec;

    // Recompute instanced transforms ONLY when crossing a 48m cell or changing seed (0.00ms steady-state CPU!)
    const cellX = Math.floor(focusWorldX / 48.0);
    const cellZ = Math.floor(focusWorldZ / 48.0);
    if (cellX === st.lastCellX && cellZ === st.lastCellZ && this.seed === st.lastSeed) {
      st.mesh.visible = st.activeCount > 0;
      return;
    }

    st.lastCellX = cellX;
    st.lastCellZ = cellZ;
    st.lastSeed = this.seed;

    const anchorX = (cellX + 0.5) * 48.0;
    const anchorZ = (cellZ + 0.5) * 48.0;
    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;
    const cap = Math.min(st.maxRibbons, st.tierCap);
    const dummy = st.dummy;
    let placed = 0;

    for (let i = 0; i < st.offsets.length && placed < cap; i++) {
      const o = st.offsets[i];
      const wx = anchorX + o.dx;
      const wz = anchorZ + o.dz;
      const sample = sampleOceanWorld(wx, wz, this.seed);
      if (sample.biomeId !== 'basalt_canyon') continue;

      const cv = sample.currentVec;
      const cLen = Math.hypot(cv[0], cv[1], cv[2]);
      if (cLen < 0.25) continue;

      const yaw = Math.atan2(cv[0], cv[2]);
      const pitch = -Math.asin(Math.max(-0.5, Math.min(0.5, cv[1] / cLen)));
      const wy = Math.min(-18.0, sample.seabedY + o.heightAboveFloor);

      dummy.position.set(wx - ox, wy - oy, wz - oz);
      dummy.rotation.set(pitch, yaw, o.roll);
      dummy.scale.set(o.scaleWidth, 1.0, o.scaleLen * Math.min(1.65, 0.75 + cLen * 0.14));
      dummy.updateMatrix();
      st.mesh.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    st.activeCount = placed;
    st.mesh.count = placed;
    st.mesh.visible = placed > 0;
    if (placed > 0) {
      st.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  _initPropLoaders(dracoDecoderPath) {
    if (typeof window === 'undefined') return;
    // Lazy Draco/GLTF loader kept ONLY as standalone fallback when asset_loader.mjs is not mounted.
    this._dracoDecoderPath = dracoDecoderPath;
    this._gltfLoader = null;
    this._dracoLoader = null;
  }

  _ensureFallbackGltfLoader() {
    if (this._gltfLoader || typeof window === 'undefined') return this._gltfLoader;
    this._gltfLoader = new GLTFLoader();
    this._dracoLoader = new DRACOLoader();
    this._dracoLoader.setDecoderPath(this._dracoDecoderPath || './decoders/draco/');
    this._gltfLoader.setDRACOLoader(this._dracoLoader);
    if (typeof this._gltfLoader.setMeshoptDecoder === 'function' && MeshoptDecoder) {
      this._gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    }
    return this._gltfLoader;
  }

  _ingestPropTemplate(propType, templateRoot, immediateHydrate = false) {
    if (!templateRoot || this._propTemplates.has(propType)) return;
    const template = templateRoot;
    template.name = `Template_${propType}`;
    const isUcxNode = (o) => {
      let cur = o;
      while (cur) {
        if (/^(UCX|UBX|USP|UCP)_/i.test(String(cur.name || ''))) return true;
        cur = cur.parent;
      }
      return false;
    };
    template.traverse((obj) => {
      if (!obj.isMesh) return;
      if (isUcxNode(obj)) {
        obj.visible = false;
        obj.userData.isCollider = true;
        return;
      }
      obj.castShadow = Boolean(this._qualityConfig.shadowLandmarks);
      obj.receiveShadow = true;
    });
    // Match exact hook order of asset_loader.mjs & prewarmShaderPermutations (zero mid-dive FXC recompiles!)
    ensureImmutablePbrPlaceholders(template, { anisotropy: this._getMaxAnisotropy() });
    applyShaderObstructionDither(template);
    if (this.sharedUniforms) {
      UwShader.applyUnderwaterObjectShader(template, this.sharedUniforms, {
        causticIntensity: 0.62,
        sonarBoost: propType === 'salvage_vault' ? 1.8 : 1.25,
        sandSkirtHeight: 0.72,
      });
    }
    this._propTemplates.set(propType, template);
    if (immediateHydrate) {
      this._hydratePendingProps(propType, 2.0, 2);
    }
  }

  _loadPropTemplate(propType, url) {
    if (this._propTemplates.has(propType) || this._propLoading.has(propType)) return;
    if (this._linkedAssetLoader) {
      const modelKey = Object.keys(PROP_KEY_TO_TYPE).find((k) => PROP_KEY_TO_TYPE[k] === propType);
      if (modelKey) {
        this._propLoading.add(propType);
        this._linkedAssetLoader.ensureModelLoaded(modelKey).finally(() => this._propLoading.delete(propType));
      }
      return;
    }
    const loader = this._ensureFallbackGltfLoader();
    if (!loader) return;
    this._propLoading.add(propType);
    loader.load(
      url,
      (gltf) => {
        this._propLoading.delete(propType);
        this._ingestPropTemplate(propType, gltf.scene || new THREE.Group());
      },
      undefined,
      () => { this._propLoading.delete(propType); }
    );
  }

  _ingestScatterTemplate(variantIdx, scatterKey, root, immediateHydrate = false) {
    if (!root || this._scatterTemplates[variantIdx]) return;
    root.updateMatrixWorld(true);
    let extractedMesh = null;
    root.traverse((obj) => {
      if (extractedMesh || !obj.isMesh || !obj.geometry || !obj.material) return;
      let cur = obj;
      let isUcx = false;
      while (cur) {
        if (/^(UCX|UBX|USP|UCP)_/i.test(String(cur.name || ''))) { isUcx = true; break; }
        cur = cur.parent;
      }
      if (!obj.visible || isUcx) return;
      extractedMesh = obj;
    });
    if (!extractedMesh) return;

    const geometry = extractedMesh.geometry.clone();
    for (const attrName of ['position', 'normal', 'tangent']) {
      const attr = geometry.getAttribute(attrName);
      if (!attr) continue;
      if (attr.isInterleavedBufferAttribute || !(attr.array instanceof Float32Array)) {
        const itemSize = attr.itemSize;
        const arr = new Float32Array(attr.count * itemSize);
        for (let i = 0; i < attr.count; i++) {
          arr[i * itemSize] = attr.getX(i);
          if (itemSize > 1) arr[i * itemSize + 1] = attr.getY(i);
          if (itemSize > 2) arr[i * itemSize + 2] = attr.getZ(i);
          if (itemSize > 3) arr[i * itemSize + 3] = attr.getW(i);
        }
        geometry.setAttribute(attrName, new THREE.BufferAttribute(arr, itemSize));
      }
    }
    if (extractedMesh.matrixWorld) geometry.applyMatrix4(extractedMesh.matrixWorld);
    geometry.computeBoundingSphere();

    const rawMat = Array.isArray(extractedMesh.material) ? extractedMesh.material[0] : extractedMesh.material;
    const material = rawMat.clone();
    // Bind immutable 6-slot PBR placeholders before underwater shader to match prewarmShaderPermutations 100%!
    ensureImmutablePbrPlaceholders(material, { anisotropy: this._getMaxAnisotropy() });
    if (this.sharedUniforms) {
      UwShader.applyUnderwaterObjectShader(material, this.sharedUniforms, {
        causticIntensity: 0.60,
        sonarBoost: 1.12,
        sandSkirtHeight: 0.72,
      });
    }
    this._scatterTemplates[variantIdx] = {
      key: scatterKey,
      geometry,
      material,
      triCount: countGeoTriangles(geometry),
    };
    this._hydrateScatterVariant(variantIdx, immediateHydrate);
  }

  _loadScatterTemplate(variantIdx, scatterKey, url) {
    if (this._scatterTemplates[variantIdx] || this._scatterLoading.has(scatterKey)) return;
    if (this._linkedAssetLoader) {
      const modelKey = Object.keys(SCATTER_MODEL_KEY_TO_IDX).find((k) => SCATTER_MODEL_KEY_TO_IDX[k] === variantIdx);
      if (modelKey) {
        this._scatterLoading.add(scatterKey);
        this._linkedAssetLoader.ensureModelLoaded(modelKey).finally(() => this._scatterLoading.delete(scatterKey));
      }
      return;
    }
    const loader = this._ensureFallbackGltfLoader();
    if (!loader) return;
    this._scatterLoading.add(scatterKey);
    loader.load(
      url,
      (gltf) => {
        this._scatterLoading.delete(scatterKey);
        if (gltf.scene) this._ingestScatterTemplate(variantIdx, scatterKey, gltf.scene);
      },
      undefined,
      () => { this._scatterLoading.delete(scatterKey); }
    );
  }

  _hydrateScatterVariant(variantIdx, immediate = false) {
    for (const rec of this._chunks.values()) {
      if (!rec.rockBuckets || !rec.rockBuckets[variantIdx]?.length) continue;
      if (rec.rockMeshes[variantIdx]) continue;
      this._pendingScatterHydrations.push({ chunkKey: rec.key, variantIdx });
    }
    if (immediate) {
      this._drainPendingScatterHydrations(2.0, 2);
    }
  }

  _drainPendingScatterHydrations(budgetMs = 1.5, maxCount = 1) {
    if (!this._pendingScatterHydrations || this._pendingScatterHydrations.length === 0) return 0;
    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let hydrated = 0;
    while (this._pendingScatterHydrations.length > 0 && hydrated < maxCount) {
      if (hydrated > 0 && ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) >= budgetMs) {
        break;
      }
      const item = this._pendingScatterHydrations.shift();
      const rec = this._chunks.get(item.chunkKey);
      if (!rec || rec.rockMeshes[item.variantIdx] || !this._scatterTemplates[item.variantIdx]) continue;
      const inst = this._buildRockVariantMesh(rec, item.variantIdx, ox, oy, oz);
      if (inst) {
        rec.rockMeshes[item.variantIdx] = inst;
        this.scatterGroup.add(inst);
        hydrated++;
      }
    }
    return hydrated;
  }

  _buildRockVariantMesh(rec, variantIdx, ox, oy, oz) {
    const tpl = this._scatterTemplates[variantIdx];
    const items = rec.rockBuckets?.[variantIdx];
    if (!tpl || !items || items.length === 0) return null;

    const fullCount = items.length;
    const inst = new THREE.InstancedMesh(tpl.geometry, tpl.material, fullCount);
    inst.name = `RockScatter_${tpl.key}_${rec.key}`;
    // Disable shadow-map projection on small seabed scatter rocks (already contact-grounded via sandSkirt AO; saves ~450K tris!)
    inst.castShadow = false;
    inst.receiveShadow = true;

    const dummy = this._tmpDummy;
    let sumY = 0;
    for (let i = 0; i < fullCount; i++) {
      const it = items[i];
      sumY += it.y;
      dummy.position.set(it.lx, it.y, it.lz);
      dummy.rotation.set(it.tiltX, it.yaw, 0);
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.position.set(rec.worldCenterX - ox, -oy, rec.worldCenterZ - oz);
    // Compute accurate chunk-sized boundingSphere for crisp camera frustum culling
    const chunkHalf = (rec.size || 64) * 0.62;
    inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, sumY / Math.max(1, fullCount), 0), chunkHalf + 14.0);
    inst.userData.fullCount = fullCount;
    inst.userData.triPerInstance = tpl.triCount || countGeoTriangles(tpl.geometry);

    this._applyRockTierToMesh(inst, rec.lod);
    return inst;
  }

  _applyFloraTierToMesh(instMesh, lod) {
    if (!instMesh) return;
    const fullCount = instMesh.userData.fullCount ?? instMesh.count;
    if (lod >= 1 && !this._qualityConfig.lod1Scatter) {
      instMesh.count = 0;
      instMesh.visible = false;
      return;
    }
    const mobileScale = this._qualityTier === 'mobile' ? MOBILE_TRI_CAP_TUNING.floraScale : 1.0;
    const ratio = Math.min(1.0, (this._qualityConfig.floraMult / MAX_FLORA_MULT) * mobileScale);
    const active = Math.min(fullCount, Math.max(0, Math.round(fullCount * ratio)));
    instMesh.count = active;
    instMesh.visible = active > 0;
  }

  _applyRockTierToMesh(instMesh, lod) {
    if (!instMesh) return;
    const fullCount = instMesh.userData.fullCount ?? instMesh.count;
    if (lod >= 1 && !this._qualityConfig.lod1Scatter) {
      instMesh.count = 0;
      instMesh.visible = false;
      return;
    }
    const lodMult = lod >= 1 ? 0.35 : 1.0;
    const mobileScale = this._qualityTier === 'mobile' ? MOBILE_TRI_CAP_TUNING.rockScale : 1.0;
    const ratio = Math.min(1.0, (this._qualityConfig.rockMult / MAX_ROCK_MULT) * lodMult * mobileScale);
    const active = Math.min(fullCount, Math.max(0, Math.round(fullCount * ratio)));
    instMesh.count = active;
    instMesh.visible = active > 0;
  }

  /**
   * Dynamically adjust terrain LOD profile, flora density, 3D rock scatter counts, LOD1 scatter toggle,
   * sector radius, Hero Landmarks cull distance, fish count, and jellyfish count.
   * Auto-selects `'mobile'` on narrow/touch viewports when `tier === 'auto'`.
   */
  setQualityTier(tier = 'auto') {
    const requested = String(tier || 'auto').trim().toLowerCase();
    const resolved = resolveEffectiveQualityTier(requested);
    const prevLodProfile = this._qualityConfig?.terrainLodProfile || 'desktop';
    this._requestedQualityTier = requested;
    this._qualityTier = resolved;
    this._qualityConfig = QUALITY_SCATTER_TIERS[resolved];
    const nextLodProfile = this._qualityConfig.terrainLodProfile || 'desktop';
    this._lodSpecs = getLodSpecsForQualityTier(nextLodProfile);
    this.sectorRadius = this._qualityConfig.sectorRadius ?? 2;

    // Rebuild terrain chunks cleanly when terrain LOD subdivision profile changes (e.g., desktop <-> mobile)
    if (nextLodProfile !== prevLodProfile && this._chunks.size > 0) {
      for (const key of Array.from(this._chunks.keys())) {
        this._disposeChunk(key);
      }
      this._uploadQueue.length = 0;
      this._queuedUploadKeys.clear();
      this._inFlightKeys.clear();
    }

    for (const rec of this._chunks.values()) {
      this._applyFloraTierToMesh(rec.kelpMesh, rec.lod);
      this._applyFloraTierToMesh(rec.seagrassMesh, rec.lod);
      this._applyFloraTierToMesh(rec.seaFanMesh, rec.lod);
      this._applyFloraTierToMesh(rec.deepFloraMesh, rec.lod);
      if (rec.rockMeshes) {
        for (let v = 0; v < rec.rockMeshes.length; v++) {
          this._applyRockTierToMesh(rec.rockMeshes[v], rec.lod);
        }
      }
    }

    if (this._fishState) {
      const fishTarget =
        resolved === 'mobile'
          ? Math.min(this._qualityConfig.fishCount, MOBILE_TRI_CAP_TUNING.fishCountCap)
          : this._qualityConfig.fishCount;
      this._fishState.mesh.count = Math.min(this._fishState.maxFish, fishTarget);
    }
    if (this._jellyState) {
      this._jellyState.mesh.count = Math.min(this._jellyState.maxJellies, this._qualityConfig.jellyCount);
    }
    if (this._slipstreamState) {
      this._slipstreamState.tierCap = SLIPSTREAM_TIER_COUNTS[resolved] ?? 48;
      this._slipstreamState.lastCellX = NaN;
    }
    if (this.heroLandmarkManager) {
      this.heroLandmarkManager.setQualityTier(resolved);
    }

    return { tier: this._qualityTier, requestedTier: this._requestedQualityTier, config: this._qualityConfig };
  }

  /**
   * Return all active hydrothermal vents across currently loaded sectors in world coordinates
   * for `OceanVFXSystem.syncHydrothermalVentPlumes(...)`.
   */
  getActiveHydrothermalVents() {
    const vents = [];
    for (const sectorRec of this._loadedSectors.values()) {
      const features = sectorRec.features || [];
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        if (f.type === 'hydrothermal_vent') {
          vents.push({
            id: f.id,
            x: f.x,
            y: f.y,
            z: f.z,
            scale: f.scale || 1.0,
          });
        }
      }
    }
    return vents;
  }

  /**
   * Return active Basalt Canyon slipstream current vents/streams across currently loaded sectors
   * for gameplay/VFX coupling.
   */
  getActiveSlipstreamVents() {
    const streams = [];
    for (const sectorRec of this._loadedSectors.values()) {
      const cx = (sectorRec.sx + 0.5) * 256.0;
      const cz = (sectorRec.sz + 0.5) * 256.0;
      const sample = sampleOceanWorld(cx, cz, this.seed);
      if (sample.biomeId !== 'basalt_canyon') continue;
      const cv = sample.currentVec;
      const spd = Math.hypot(cv[0], cv[1], cv[2]);
      if (spd < 0.25) continue;
      streams.push({
        id: `slipstream_${sectorRec.key}`,
        x: cx,
        y: sample.seabedY + 12.0,
        z: cz,
        dirX: cv[0] / spd,
        dirY: cv[1] / spd,
        dirZ: cv[2] / spd,
        speedMps: spd,
        biomeId: sample.biomeId,
      });
    }
    return streams;
  }

  _hydratePendingProps(loadedPropType = null, budgetMs = 1.5, maxCount = 1) {
    if (!this._pendingPropHydrations.length) return 0;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const remaining = [];
    let hydrated = 0;
    let budgetHit = false;
    for (let i = 0; i < this._pendingPropHydrations.length; i++) {
      const item = this._pendingPropHydrations[i];
      const typeMatch = loadedPropType ? item.feature.type === loadedPropType : this._propTemplates.has(item.feature.type);
      if (!typeMatch || budgetHit) {
        remaining.push(item);
        continue;
      }
      const sectorRec = this._loadedSectors.get(item.sectorKey);
      if (sectorRec) {
        this._instantiateSectorFeature(sectorRec, item.feature);
        hydrated++;
        const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
        if (elapsed >= budgetMs || hydrated >= maxCount) {
          budgetHit = true;
        }
      }
    }
    this._pendingPropHydrations = remaining;
    return hydrated;
  }

  _instantiateSectorFeature(sectorRec, feature) {
    const template = this._propTemplates.get(feature.type);
    if (!template) {
      this._pendingPropHydrations.push({ sectorKey: sectorRec.key, feature });
      return;
    }

    const clone = template.clone(true);
    clone.name = feature.id;
    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;

    clone.position.set(feature.x - ox, feature.y - oy, feature.z - oz);
    clone.rotation.set(0, feature.yaw || 0, 0);
    const sc = feature.scale || 1.0;
    clone.scale.setScalar(sc);
    clone.userData.worldX = feature.x;
    clone.userData.worldY = feature.y;
    clone.userData.worldZ = feature.z;
    clone.userData.featureType = feature.type;

    sectorRec.group.add(clone);
    sectorRec.meshes.push(clone);
  }

  _initWorkers(workerCount) {
    if (typeof Worker === 'undefined') return;
    const count = Math.max(1, Math.min(4, workerCount));
    for (let i = 0; i < count; i++) {
      try {
        const w = new Worker(new URL('./ocean_chunk_worker.mjs', import.meta.url), { type: 'module' });
        w.onmessage = (evt) => {
          const msg = evt.data;
          if (!msg) return;
          if (msg.type === 'chunk_ready') {
            this._inFlightKeys.delete(msg.key);
            if (this._desiredKeys.has(msg.key) && !this._chunks.has(msg.key) && !this._queuedUploadKeys.has(msg.key)) {
              this._queuedUploadKeys.add(msg.key);
              this._uploadQueue.push(msg);
            }
          } else if (msg.type === 'chunk_error') {
            this._inFlightKeys.delete(msg.key);
          }
        };
        w.onerror = () => {
          // Graceful fallback handled by synchronous builder if worker fails in restricted origins
        };
        this._workers.push(w);
      } catch (_) {
        break;
      }
    }
  }

  _requestChunkBuild(chunkSpec) {
    if (this._chunks.has(chunkSpec.key) || this._inFlightKeys.has(chunkSpec.key) || this._queuedUploadKeys.has(chunkSpec.key)) return;
    this._inFlightKeys.add(chunkSpec.key);

    const payload = {
      type: 'build_chunk',
      key: chunkSpec.key,
      cx: chunkSpec.cx,
      cz: chunkSpec.cz,
      size: chunkSpec.size,
      segments: chunkSpec.segments,
      lod: chunkSpec.lod,
      seed: this.seed,
      skirtDepth: 4.0,
    };

    if (this._workers.length > 0) {
      const worker = this._workers[this._workerCursor % this._workers.length];
      this._workerCursor++;
      worker.postMessage(payload);
    } else {
      // Fallback synchronous builder (e.g. headless Node tests or sandboxed worker-less context)
      const built = buildChunkGeometryData(payload);
      this._inFlightKeys.delete(chunkSpec.key);
      if (!this._chunks.has(chunkSpec.key) && !this._queuedUploadKeys.has(chunkSpec.key)) {
        this._queuedUploadKeys.add(chunkSpec.key);
        this._uploadQueue.push(built);
      }
    }
  }

  _buildInstancedFloraBatch(geo, mat, items, name, lod, worldCenterX, worldCenterZ, ox, oy, oz, scaleMode) {
    const count = items.length;
    if (count === 0) return null;

    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.name = name;
    inst.castShadow = false;
    inst.receiveShadow = true;
    inst.userData.isCutoutCardCluster = true;
    inst.userData.fullCount = count;

    const dummy = this._tmpDummy;
    let sumY = 0;
    for (let i = 0; i < count; i++) {
      const it = items[i];
      sumY += it.y;
      dummy.position.set(it.lx, it.y, it.lz);
      dummy.rotation.set(0, it.yaw, 0);
      if (scaleMode === 'kelp') {
        const horiz = 0.95 + (it.scale / 28.0) * 0.45;
        dummy.scale.set(horiz, it.scale, horiz);
      } else {
        dummy.scale.setScalar(it.scale);
      }
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.position.set(worldCenterX - ox, -oy, worldCenterZ - oz);
    const halfSpan = lod === 0 ? 44.0 : 86.0;
    inst.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, sumY / Math.max(1, count) + (scaleMode === 'kelp' ? 10.0 : 1.0), 0),
      halfSpan
    );
    inst.userData.triPerInstance = countGeoTriangles(geo);
    this._applyFloraTierToMesh(inst, lod);
    return inst;
  }

  _uploadChunkToGPU(data, { deferScatter = false } = {}) {
    if (!this._desiredKeys.has(data.key) || this._chunks.has(data.key)) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.seabedMaterial);
    mesh.name = `SeabedChunk_${data.key}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;

    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;
    mesh.position.set(data.worldCenterX - ox, -oy, data.worldCenterZ - oz);
    this.terrainGroup.add(mesh);

    // 1. Giant Kelp Forest instanced batch
    let kelpMesh = null;
    if (data.kelpTransforms && data.kelpTransforms.length >= 5) {
      const items = [];
      for (let o = 0; o + 4 < data.kelpTransforms.length; o += 5) {
        items.push({
          lx: data.kelpTransforms[o],
          y: data.kelpTransforms[o + 1],
          lz: data.kelpTransforms[o + 2],
          scale: data.kelpTransforms[o + 3],
          yaw: data.kelpTransforms[o + 4],
        });
      }
      kelpMesh = this._buildInstancedFloraBatch(
        this._kelpGeo,
        this._kelpMat,
        items,
        `KelpChunk_${data.key}`,
        data.lod,
        data.worldCenterX,
        data.worldCenterZ,
        ox,
        oy,
        oz,
        'kelp'
      );
      if (kelpMesh) this.kelpGroup.add(kelpMesh);
    }

    // 2. Seagrass / Eelgrass meadow instanced batch
    let seagrassMesh = null;
    if (data.seagrassTransforms && data.seagrassTransforms.length >= 5) {
      const items = [];
      for (let o = 0; o + 4 < data.seagrassTransforms.length; o += 5) {
        items.push({
          lx: data.seagrassTransforms[o],
          y: data.seagrassTransforms[o + 1],
          lz: data.seagrassTransforms[o + 2],
          scale: data.seagrassTransforms[o + 3],
          yaw: data.seagrassTransforms[o + 4],
        });
      }
      seagrassMesh = this._buildInstancedFloraBatch(
        this._seagrassGeo,
        this._seagrassMat,
        items,
        `SeagrassChunk_${data.key}`,
        data.lod,
        data.worldCenterX,
        data.worldCenterZ,
        ox,
        oy,
        oz,
        'uniform'
      );
      if (seagrassMesh) this.floraGroup.add(seagrassMesh);
    }

    // 3 & 4. Shallow Gorgonian Sea-Fans (kind01=0) + Abyssal Whip-Corals/Tube-Worms (kind01=1)
    let seaFanMesh = null;
    let deepFloraMesh = null;
    if (data.seaFanTransforms && data.seaFanTransforms.length >= 6) {
      const shallowItems = [];
      const deepItems = [];
      for (let o = 0; o + 5 < data.seaFanTransforms.length; o += 6) {
        const entry = {
          lx: data.seaFanTransforms[o],
          y: data.seaFanTransforms[o + 1],
          lz: data.seaFanTransforms[o + 2],
          scale: data.seaFanTransforms[o + 3],
          yaw: data.seaFanTransforms[o + 4],
        };
        if (data.seaFanTransforms[o + 5] >= 0.5) {
          // Organic reef/vent colony clustering eliminates uniform cyan confetti grids in deep trenches
          const wx = data.worldCenterX + entry.lx;
          const wz = data.worldCenterZ + entry.lz;
          const cluster = computeOrganicFloraClusterFactor(wx, wz, this.seed, Math.max(0, -entry.y));
          if (cluster >= 0.16) {
            entry.scale *= 0.78 + cluster * 0.68;
            deepItems.push(entry);
          }
        } else {
          shallowItems.push(entry);
        }
      }
      if (shallowItems.length > 0) {
        seaFanMesh = this._buildInstancedFloraBatch(
          this._seaFanGeo,
          this._seaFanMat,
          shallowItems,
          `SeaFanChunk_${data.key}`,
          data.lod,
          data.worldCenterX,
          data.worldCenterZ,
          ox,
          oy,
          oz,
          'uniform'
        );
        if (seaFanMesh) this.floraGroup.add(seaFanMesh);
      }
      if (deepItems.length > 0) {
        deepFloraMesh = this._buildInstancedFloraBatch(
          this._seaFanGeo,
          this._deepFloraMat,
          deepItems,
          `DeepFloraChunk_${data.key}`,
          data.lod,
          data.worldCenterX,
          data.worldCenterZ,
          ox,
          oy,
          oz,
          'uniform'
        );
        if (deepFloraMesh) this.floraGroup.add(deepFloraMesh);
      }
    }

    // 5. Bucketed 3D Rock / Coral / Basalt / Sponge Scatter GLB InstancedMeshes (auto-hydrates on GLB arrival)
    const variantCount = SCATTER_VARIANT_KEYS.length;
    const rockBuckets = Array.from({ length: variantCount }, () => []);
    if (data.rockScatterTransforms && data.rockScatterTransforms.length >= 7) {
      for (let o = 0; o + 6 < data.rockScatterTransforms.length; o += 7) {
        const vIdx = Math.max(0, Math.min(variantCount - 1, Math.round(data.rockScatterTransforms[o + 6])));
        rockBuckets[vIdx].push({
          lx: data.rockScatterTransforms[o],
          y: data.rockScatterTransforms[o + 1],
          lz: data.rockScatterTransforms[o + 2],
          scale: data.rockScatterTransforms[o + 3],
          yaw: data.rockScatterTransforms[o + 4],
          tiltX: data.rockScatterTransforms[o + 5],
        });
      }
    }

    const rec = {
      key: data.key,
      lod: data.lod,
      size: data.size,
      worldCenterX: data.worldCenterX,
      worldCenterZ: data.worldCenterZ,
      terrainTris: Math.floor((data.indices?.length || 0) / 3),
      mesh,
      kelpMesh,
      seagrassMesh,
      seaFanMesh,
      deepFloraMesh,
      rockBuckets,
      rockMeshes: new Array(variantCount).fill(null),
    };

    for (let vIdx = 0; vIdx < variantCount; vIdx++) {
      if (rockBuckets[vIdx].length > 0 && this._scatterTemplates[vIdx]) {
        if (deferScatter) {
          this._pendingScatterHydrations.push({ chunkKey: data.key, variantIdx: vIdx });
        } else {
          const inst = this._buildRockVariantMesh(rec, vIdx, ox, oy, oz);
          if (inst) {
            rec.rockMeshes[vIdx] = inst;
            this.scatterGroup.add(inst);
          }
        }
      }
    }

    this._chunks.set(data.key, rec);
  }

  _disposeChunk(key) {
    const rec = this._chunks.get(key);
    if (!rec) return;
    this.terrainGroup.remove(rec.mesh);
    rec.mesh.geometry.dispose();
    if (rec.kelpMesh) {
      this.kelpGroup.remove(rec.kelpMesh);
      rec.kelpMesh.dispose();
    }
    if (rec.seagrassMesh) {
      this.floraGroup.remove(rec.seagrassMesh);
      rec.seagrassMesh.dispose();
    }
    if (rec.seaFanMesh) {
      this.floraGroup.remove(rec.seaFanMesh);
      rec.seaFanMesh.dispose();
    }
    if (rec.deepFloraMesh) {
      this.floraGroup.remove(rec.deepFloraMesh);
      rec.deepFloraMesh.dispose();
    }
    if (rec.rockMeshes) {
      for (let v = 0; v < rec.rockMeshes.length; v++) {
        const rm = rec.rockMeshes[v];
        if (rm) {
          this.scatterGroup.remove(rm);
          rm.dispose();
        }
      }
    }
    this._chunks.delete(key);
  }

  _updateSectors(focusWorldX, focusWorldZ, { immediate = false } = {}) {
    const { sx: centerSx, sz: centerSz } = getSectorCoords(focusWorldX, focusWorldZ);
    const desiredSectors = new Set();

    for (let dz = -this.sectorRadius; dz <= this.sectorRadius; dz++) {
      for (let dx = -this.sectorRadius; dx <= this.sectorRadius; dx++) {
        const sx = centerSx + dx;
        const sz = centerSz + dz;
        const sKey = `${sx}:${sz}`;
        desiredSectors.add(sKey);

        if (!this._loadedSectors.has(sKey)) {
          const group = new THREE.Group();
          group.name = `Sector_${sKey}`;
          this.propsGroup.add(group);
          const features = getSectorFeatures(sx, sz, this.seed);
          const sectorRec = { key: sKey, sx, sz, group, meshes: [], features };
          this._loadedSectors.set(sKey, sectorRec);

          for (let i = 0; i < features.length; i++) {
            if (immediate) {
              this._instantiateSectorFeature(sectorRec, features[i]);
            } else {
              this._pendingPropHydrations.push({ sectorKey: sKey, feature: features[i] });
            }
          }
        }
      }
    }

    // Evict out-of-range sectors & distance-cull / shadow-gate individual landmarks for strict tri budget
    const lmCull =
      this._qualityTier === 'mobile'
        ? MOBILE_TRI_CAP_TUNING.landmarkCullDistM
        : (this._qualityConfig.landmarkCullDistM ?? 255);
    const allowShadows = Boolean(this._qualityConfig.shadowLandmarks);
    for (const [sKey, rec] of this._loadedSectors.entries()) {
      if (!desiredSectors.has(sKey)) {
        this.propsGroup.remove(rec.group);
        this._loadedSectors.delete(sKey);
        continue;
      }
      for (let i = 0; i < rec.meshes.length; i++) {
        const m = rec.meshes[i];
        const d = Math.hypot((m.userData.worldX ?? 0) - focusWorldX, (m.userData.worldZ ?? 0) - focusWorldZ);
        const vis = d <= lmCull;
        m.visible = vis;
        if (vis) {
          const cast = allowShadows && d <= 76.0;
          if (m.userData._lastCastShadow !== cast) {
            m.userData._lastCastShadow = cast;
            m.traverse((o) => { if (o.isMesh && !o.userData?.isCollider) o.castShadow = cast; });
          }
        }
      }
    }
  }

  _updateReefFish(elapsedSec, focusWorldX, focusWorldY, focusWorldZ) {
    if (!this._fishState) return;
    const { mesh, fishTimeUniform, schools, fishData, dummy } = this._fishState;
    fishTimeUniform.value = elapsedSec;

    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;

    // Reef fish inhabit sunlit coral & kelp waters (fade out in pitch-black trenches below 185m)
    const depthM = Math.max(0, -focusWorldY);
    mesh.visible = depthM < 190.0 && mesh.count > 0;
    if (!mesh.visible) return;

    const anchorX = Math.floor(focusWorldX / 64.0) * 64.0 + 32.0;
    const anchorZ = Math.floor(focusWorldZ / 64.0) * 64.0 + 32.0;
    const activeCount = mesh.count;

    for (let i = 0; i < activeCount; i++) {
      const f = fishData[i];
      const sc = schools[f.schoolIdx];
      const orbitAng = sc.anchorAngle + elapsedSec * sc.speed * f.speedJitter + f.localAngle * 0.12;
      const sx = anchorX + Math.cos(orbitAng) * sc.orbitRadius + Math.cos(f.localAngle + elapsedSec * 0.7) * f.localR;
      const sz = anchorZ + Math.sin(orbitAng) * sc.orbitRadius + Math.sin(f.localAngle + elapsedSec * 0.7) * f.localR;

      const groundY = sampleSeabedHeight(sx, sz, this.seed);
      const desiredY = Math.min(-4.5, Math.max(groundY + 3.2, sc.depthOffset + f.localY + Math.sin(elapsedSec * 1.4 + f.localAngle) * 1.2));

      // Heading tangent along school orbit (nose is -Z)
      const tangentX = -Math.sin(orbitAng);
      const tangentZ = Math.cos(orbitAng);
      const yaw = Math.atan2(-tangentX, -tangentZ);

      dummy.position.set(sx - ox, desiredY - oy, sz - oz);
      dummy.rotation.set(0, yaw, Math.sin(elapsedSec * 2.5 + f.localAngle) * 0.14);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  _updateAbyssalJellyfish(elapsedSec, focusWorldX, focusWorldY, focusWorldZ) {
    if (!this._jellyState) return;
    const { mesh, jellyTimeUniform, jellyData, dummy } = this._jellyState;
    jellyTimeUniform.value = elapsedSec;

    const depthM = Math.max(0, -focusWorldY);
    mesh.visible = depthM > 55.0 && mesh.count > 0;
    if (!mesh.visible) return;

    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;

    const anchorX = Math.floor(focusWorldX / 96.0) * 96.0 + 48.0;
    const anchorZ = Math.floor(focusWorldZ / 96.0) * 96.0 + 48.0;
    const activeCount = mesh.count;

    // Group abyssal jellyfish into organic drifting colony blooms over high-cluster reef/vent pockets
    for (let i = 0; i < activeCount; i++) {
      const j = jellyData[i];
      const colAng = (j.colonyIdx / 5) * Math.PI * 2 + 0.42;
      const baseRad = 22.0 + (j.colonyIdx % 3) * 18.0;
      let colX = anchorX + Math.cos(colAng) * baseRad;
      let colZ = anchorZ + Math.sin(colAng) * baseRad;
      let colCluster = computeOrganicFloraClusterFactor(colX, colZ, this.seed, depthM);
      if (colCluster < 0.22) {
        colX = anchorX + Math.cos(colAng + 0.55) * (baseRad + 16.0);
        colZ = anchorZ + Math.sin(colAng + 0.55) * (baseRad + 16.0);
        colCluster = computeOrganicFloraClusterFactor(colX, colZ, this.seed, depthM);
      }
      const theta = j.angle + elapsedSec * j.driftSpeed;
      const wx = colX + Math.cos(theta) * j.localR;
      const wz = colZ + Math.sin(theta) * j.localR;
      const cluster = Math.max(colCluster, computeOrganicFloraClusterFactor(wx, wz, this.seed, depthM));
      const groundY = sampleSeabedHeight(wx, wz, this.seed);

      // Gentle buoyant propulsion bob synced with GPU bell pulse; colony-core blooms scale organically
      const bob = Math.sin(elapsedSec * j.bobSpeed + j.phase) * j.bobAmp;
      const colonyLift = (j.colonyIdx - 2) * 4.5;
      const desiredY = Math.min(-42.0, Math.max(groundY + 5.0, focusWorldY + colonyLift + j.yOffset + bob));
      const organicScale = cluster >= 0.14 ? j.scale * (0.68 + cluster * 0.58) : 0.001;

      dummy.position.set(wx - ox, desiredY - oy, wz - oz);
      dummy.rotation.set(
        Math.sin(elapsedSec * 0.45 + j.phase) * 0.14,
        theta + j.phase,
        Math.cos(elapsedSec * 0.38 + j.phase) * 0.12
      );
      dummy.scale.setScalar(organicScale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  _onOriginShift(dx, dy, dz) {
    const shiftPos = (obj) => {
      if (!obj) return;
      obj.position.x -= dx;
      obj.position.y -= dy;
      obj.position.z -= dz;
    };
    for (const rec of this._chunks.values()) {
      shiftPos(rec.mesh);
      shiftPos(rec.kelpMesh);
      shiftPos(rec.seagrassMesh);
      shiftPos(rec.seaFanMesh);
      shiftPos(rec.deepFloraMesh);
      if (rec.rockMeshes) {
        for (let v = 0; v < rec.rockMeshes.length; v++) {
          shiftPos(rec.rockMeshes[v]);
        }
      }
    }
    for (const sectorRec of this._loadedSectors.values()) {
      for (const m of sectorRec.meshes) {
        shiftPos(m);
      }
    }
    if (this._slipstreamState) {
      this._slipstreamState.lastCellX = NaN;
    }
  }

  /**
   * Main per-frame update:
   *  1. Streams 4-ring Quadtree seabed chunks around focus world position
   *  2. Uploads completed worker buffers strictly within <= 4 ms/frame budget
   *  3. Streams deterministic 256m sector `.glb` landmarks
   *  4. Animates fallback foliage sway, schooling Reef Fish & pulsing Abyssal Jellyfish
   */
  update(focusWorldPos, elapsedSec = 0) {
    const wx = Array.isArray(focusWorldPos) ? focusWorldPos[0] : (focusWorldPos?.x ?? 0);
    const wy = Array.isArray(focusWorldPos) ? focusWorldPos[1] : (focusWorldPos?.y ?? -20);
    const wz = Array.isArray(focusWorldPos) ? focusWorldPos[2] : (focusWorldPos?.z ?? 0);

    // 1. Evaluate 4-ring Quadtree desired chunks using active quality-tier LOD profile
    const effRootRadius =
      this._qualityTier === 'mobile' ? Math.min(this.rootRadius, MOBILE_TRI_CAP_TUNING.rootRadius) : this.rootRadius;
    const desired = computeDesiredChunkList(wx, wz, { rootRadius: effRootRadius, lodSpecs: this._lodSpecs });
    const nextDesiredKeys = new Set();
    for (let i = 0; i < desired.length; i++) {
      nextDesiredKeys.add(desired[i].key);
    }
    this._desiredKeys = nextDesiredKeys;

    // Request missing chunks from workers (throttle bursts to avoid flooding worker queue)
    let dispatched = 0;
    for (let i = 0; i < desired.length && dispatched < 6; i++) {
      const c = desired[i];
      if (!this._chunks.has(c.key) && !this._inFlightKeys.has(c.key) && !this._queuedUploadKeys.has(c.key)) {
        this._requestChunkBuild(c);
        dispatched++;
      }
    }

    // 2. Unified <= 2.4ms/frame streaming budget across chunk GPU upload (<= 1/frame),
    //    staggered 1K texture swaps, GLB template ingests, prop clones, and rock scatter hydration
    const nowFn = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
    const tStart = nowFn();
    const frameBudgetMs = Math.min(2.4, this.maxUploadBudgetMs);

    while (this._uploadQueue.length > 0) {
      const nextData = this._uploadQueue.shift();
      this._queuedUploadKeys.delete(nextData.key);
      if (this._desiredKeys.has(nextData.key) && !this._chunks.has(nextData.key)) {
        this._uploadChunkToGPU(nextData, { deferScatter: true });
        break;
      }
    }
    if (this._pendingTextureSwaps.length > 0 && nowFn() - tStart < frameBudgetMs) {
      const swap = this._pendingTextureSwaps.shift();
      this._applySharedTextureSwap(swap.url, swap.baseTex);
    }
    if (this._pendingModelIngests.length > 0 && nowFn() - tStart < frameBudgetMs) {
      const ingest = this._pendingModelIngests.shift();
      this._applySharedModelIngest(ingest.modelKey, ingest.entry, false);
    }

    // Evict stale chunks & apply distance culling on chunk scatter rocks & flora (keeps tris <= 1.2M desktop / <= 230K mobile)
    const rockCull =
      this._qualityTier === 'mobile' ? MOBILE_TRI_CAP_TUNING.rockCullDistM : (this._qualityConfig.rockCullDistM ?? 112);
    const floraCull =
      this._qualityTier === 'mobile' ? MOBILE_TRI_CAP_TUNING.floraCullDistM : (this._qualityConfig.floraCullDistM ?? 165);
    for (const key of Array.from(this._chunks.keys())) {
      if (!this._desiredKeys.has(key)) {
        this._disposeChunk(key);
        continue;
      }
      const rec = this._chunks.get(key);
      if (!rec) continue;
      const distXZ = Math.hypot(rec.worldCenterX - wx, rec.worldCenterZ - wz);
      const showFlora = distXZ <= floraCull;
      const showRocks = distXZ <= rockCull;
      if (rec.kelpMesh) rec.kelpMesh.visible = showFlora && rec.kelpMesh.count > 0;
      if (rec.seagrassMesh) rec.seagrassMesh.visible = showFlora && rec.seagrassMesh.count > 0;
      if (rec.seaFanMesh) rec.seaFanMesh.visible = showFlora && rec.seaFanMesh.count > 0;
      if (rec.deepFloraMesh) rec.deepFloraMesh.visible = showFlora && rec.deepFloraMesh.count > 0;
      if (rec.rockMeshes) {
        for (let v = 0; v < rec.rockMeshes.length; v++) {
          const rm = rec.rockMeshes[v];
          if (rm) rm.visible = showRocks && rm.count > 0;
        }
      }
    }

    // 3. Stream deterministic sector landmarks & strictly time-slice <= 1 prop & <= 1 scatter batch per frame
    this._updateSectors(wx, wz, { immediate: false });
    if (nowFn() - tStart < frameBudgetMs) {
      this._hydratePendingProps(null, Math.max(0.5, frameBudgetMs - (nowFn() - tStart)), 1);
    }
    if (nowFn() - tStart < frameBudgetMs) {
      this._drainPendingScatterHydrations(Math.max(0.5, frameBudgetMs - (nowFn() - tStart)), 1);
    }
    this._lastUploadMs = nowFn() - tStart;

    // 4. Animate fallback foliage wind hooks, schooling Reef Fish & pulsing Abyssal Jellyfish
    for (let i = 0; i < this._foliageWindHooks.length; i++) {
      this._foliageWindHooks[i].updateWind(elapsedSec);
    }
    this._updateReefFish(elapsedSec, wx, wy, wz);
    this._updateAbyssalJellyfish(elapsedSec, wx, wy, wz);
    this._updateBasaltSlipstreams(elapsedSec, wx, wy, wz);
  }

  /**
   * Sync colossal v2.0 Hero Landmarks & Wreck SOS Beacons with current simulation state.
   */
  syncHeroLandmarks(simState, dt = 0.016) {
    if (this.heroLandmarkManager) {
      this.heroLandmarkManager.sync(simState, dt);
    }
  }

  /**
   * Collect visible solid landmark meshes (hero landmarks + nearby sector arches/wrecks)
   * for camera obstruction dithering raycasts.
   */
  getOccluderMeshes() {
    const out = this.heroLandmarkManager ? this.heroLandmarkManager.getOccluderMeshes() : [];
    for (const sectorRec of this._loadedSectors.values()) {
      for (let i = 0; i < sectorRec.meshes.length; i++) {
        const m = sectorRec.meshes[i];
        if (!m.visible) continue;
        m.traverse((o) => {
          if (o.isMesh && o.visible && !o.userData?.isCollider && !o.userData?.isVFX) {
            out.push(o);
          }
        });
      }
    }
    return out;
  }

  /**
   * Return exact per-subsystem active visible triangle counts for LOD & mobile budget verification.
   */
  getTriangleStats() {
    let terrainTriangles = 0;
    let floraTriangles = 0;
    let rockScatterTriangles = 0;
    let visibleRockInstances = 0;
    let landmarkTriangles = 0;

    for (const rec of this._chunks.values()) {
      if (rec.mesh?.visible) terrainTriangles += rec.terrainTris || countGeoTriangles(rec.mesh.geometry);
      for (const fm of [rec.kelpMesh, rec.seagrassMesh, rec.seaFanMesh, rec.deepFloraMesh]) {
        if (fm && fm.visible && fm.count > 0) {
          floraTriangles += fm.count * (fm.userData.triPerInstance || countGeoTriangles(fm.geometry));
        }
      }
      if (rec.rockMeshes) {
        for (let v = 0; v < rec.rockMeshes.length; v++) {
          const rm = rec.rockMeshes[v];
          if (rm && rm.visible && rm.count > 0) {
            visibleRockInstances += rm.count;
            rockScatterTriangles += rm.count * (rm.userData.triPerInstance || countGeoTriangles(rm.geometry));
          }
        }
      }
    }

    for (const sectorRec of this._loadedSectors.values()) {
      for (let i = 0; i < sectorRec.meshes.length; i++) {
        const m = sectorRec.meshes[i];
        if (!m.visible) continue;
        if (m.userData._cachedTris === undefined) {
          let t = 0;
          m.traverse((o) => { if (o.isMesh && !o.userData?.isCollider) t += countGeoTriangles(o.geometry); });
          m.userData._cachedTris = t;
        }
        landmarkTriangles += m.userData._cachedTris;
      }
    }

    const heroLandmarkTriangles = this.heroLandmarkManager ? this.heroLandmarkManager.getTriangleCount() : 0;
    let faunaTriangles = 0;
    if (this._fishState?.mesh?.visible) {
      faunaTriangles += this._fishState.mesh.count * countGeoTriangles(this._fishState.mesh.geometry);
    }
    if (this._jellyState?.mesh?.visible) {
      faunaTriangles += this._jellyState.mesh.count * countGeoTriangles(this._jellyState.mesh.geometry);
    }

    const totalWorldTriangles =
      terrainTriangles + floraTriangles + rockScatterTriangles + landmarkTriangles + heroLandmarkTriangles + faunaTriangles;

    return {
      terrainTriangles,
      floraTriangles,
      rockScatterTriangles,
      landmarkTriangles,
      heroLandmarkTriangles,
      faunaTriangles,
      totalWorldTriangles,
      activeChunks: this._chunks.size,
      visibleRockInstances,
      qualityTier: this._qualityTier,
      requestedQualityTier: this._requestedQualityTier,
    };
  }

  /**
   * Synchronously generate & upload LOD0/LOD1 seabed chunks around focusWorldPos
   * for instant LookDev bookmarks or deterministic tests.
   */
  ensureImmediateChunks(focusWorldPos) {
    const wx = Array.isArray(focusWorldPos) ? focusWorldPos[0] : (focusWorldPos?.x ?? 0);
    const wz = Array.isArray(focusWorldPos) ? focusWorldPos[2] : (focusWorldPos?.z ?? 0);
    while (this._pendingTextureSwaps.length > 0) {
      const s = this._pendingTextureSwaps.shift();
      this._applySharedTextureSwap(s.url, s.baseTex);
    }
    while (this._pendingModelIngests.length > 0) {
      const m = this._pendingModelIngests.shift();
      this._applySharedModelIngest(m.modelKey, m.entry, true);
    }
    const effRootRadius =
      this._qualityTier === 'mobile' ? Math.min(this.rootRadius, MOBILE_TRI_CAP_TUNING.rootRadius) : this.rootRadius;
    const desired = computeDesiredChunkList(wx, wz, { rootRadius: effRootRadius, lodSpecs: this._lodSpecs });
    for (let i = 0; i < desired.length; i++) {
      const c = desired[i];
      this._desiredKeys.add(c.key);
      if (c.lod > 1 || this._chunks.has(c.key)) continue;
      const built = buildChunkGeometryData({
        key: c.key,
        cx: c.cx,
        cz: c.cz,
        size: c.size,
        segments: c.segments,
        lod: c.lod,
        seed: this.seed,
        skirtDepth: 4.0,
      });
      this._inFlightKeys.delete(c.key);
      this._uploadChunkToGPU(built);
    }
  }

  /**
   * Non-blocking Web Worker immediate-ring chunk streaming with time-sliced <= 3.0ms/frame GPU uploads
   * so initial boot never freezes the main thread while reporting 0..1 progress to the Boot Overlay.
   */
  ensureImmediateChunksAsync(focusWorldPos, onProgress = null, { uploadBudgetMs = 3.0 } = {}) {
    const wx = Array.isArray(focusWorldPos) ? focusWorldPos[0] : (focusWorldPos?.x ?? 0);
    const wz = Array.isArray(focusWorldPos) ? focusWorldPos[2] : (focusWorldPos?.z ?? 0);
    const effRootRadius =
      this._qualityTier === 'mobile' ? Math.min(this.rootRadius, MOBILE_TRI_CAP_TUNING.rootRadius) : this.rootRadius;
    const desired = computeDesiredChunkList(wx, wz, { rootRadius: effRootRadius, lodSpecs: this._lodSpecs });
    const immediate = [];
    for (let i = 0; i < desired.length; i++) {
      const c = desired[i];
      this._desiredKeys.add(c.key);
      if (c.lod <= 1) immediate.push(c);
    }

    const total = immediate.length;
    const countLoaded = () => {
      let n = 0;
      let lod0Total = 0;
      let lod0Loaded = 0;
      for (let i = 0; i < immediate.length; i++) {
        const c = immediate[i];
        const has = this._chunks.has(c.key);
        if (has) n++;
        if (c.lod === 0) {
          lod0Total++;
          if (has) lod0Loaded++;
        }
      }
      return { loaded: n, lod0Ready: lod0Loaded >= lod0Total };
    };

    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const initial = countLoaded();
    if (total === 0 || initial.loaded >= total) {
      onProgress?.(1.0, { loaded: total, total, lod0Ready: true });
      return Promise.resolve({ loaded: total, total, durationMs: 0 });
    }

    const useWorkers = this._workers.length > 0;
    const fallbackQueue = [];
    for (let i = 0; i < immediate.length; i++) {
      const c = immediate[i];
      if (this._chunks.has(c.key)) continue;
      if (useWorkers) {
        if (!this._inFlightKeys.has(c.key)) this._requestChunkBuild(c);
      } else {
        fallbackQueue.push(c);
      }
    }

    const budget = Math.max(1.0, Math.min(3.0, Number(uploadBudgetMs) || 3.0));
    const scheduleNext = (cb) => {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(cb);
      else setTimeout(cb, 0);
    };

    let lastProgressMs = startMs;
    let lastLoadedCount = initial.loaded;
    onProgress?.(initial.loaded / total, { loaded: initial.loaded, total, lod0Ready: initial.lod0Ready });

    return new Promise((resolve) => {
      const stepSlice = () => {
        const sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();

        // Time-sliced fallback if Web Workers unavailable or stalled > 3.5s
        if (fallbackQueue.length > 0) {
          const c = fallbackQueue.shift();
          if (c && !this._chunks.has(c.key)) {
            this._uploadQueue.push(
              buildChunkGeometryData({
                key: c.key,
                cx: c.cx,
                cz: c.cz,
                size: c.size,
                segments: c.segments,
                lod: c.lod,
                seed: this.seed,
                skirtDepth: 4.0,
              })
            );
          }
        } else if (useWorkers && this._uploadQueue.length === 0 && sliceStart - lastProgressMs > 3500) {
          for (let i = 0; i < immediate.length; i++) {
            const c = immediate[i];
            if (!this._chunks.has(c.key)) {
              this._inFlightKeys.delete(c.key);
              fallbackQueue.push(c);
              break;
            }
          }
        }

        let uploaded = 0;
        while (this._uploadQueue.length > 0) {
          const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - sliceStart;
          if (uploaded > 0 && elapsed >= budget) break;
          const nextData = this._uploadQueue.shift();
          this._queuedUploadKeys.delete(nextData.key);
          this._uploadChunkToGPU(nextData);
          uploaded++;
        }

        const { loaded, lod0Ready } = countLoaded();
        if (loaded !== lastLoadedCount) {
          lastLoadedCount = loaded;
          lastProgressMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          onProgress?.(Math.min(1.0, loaded / total), { loaded, total, lod0Ready });
        }

        if (loaded >= total) {
          const durationMs = +((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs).toFixed(2);
          onProgress?.(1.0, { loaded: total, total, lod0Ready: true });
          resolve({ loaded: total, total, durationMs });
          return;
        }
        scheduleNext(stepSlice);
      };

      scheduleNext(stepSlice);
    });
  }

  getStats() {
    const triStats = this.getTriangleStats();
    return {
      activeChunks: this._chunks.size,
      inFlightChunks: this._inFlightKeys.size,
      queuedUploads: this._uploadQueue.length,
      lastUploadMs: +this._lastUploadMs.toFixed(2),
      activeSectors: this._loadedSectors.size,
      loadedPropTemplates: Array.from(this._propTemplates.keys()),
      loadedScatterTemplates: this._scatterTemplates.filter(Boolean).map((t) => t.key),
      qualityTier: this._qualityTier,
      requestedQualityTier: this._requestedQualityTier,
      activeVents: this.getActiveHydrothermalVents().length,
      workerCount: this._workers.length,
      totalWorldTriangles: triStats.totalWorldTriangles,
      triangleStats: triStats,
    };
  }

  dispose() {
    if (this._unsubOrigin) this._unsubOrigin();
    if (this._unsubAssetLoader) this._unsubAssetLoader();
    if (this._unsubModelLoaded) this._unsubModelLoaded();
    if (this._unsubTextureLoaded) this._unsubTextureLoaded();
    if (this.heroLandmarkManager) this.heroLandmarkManager.dispose();
    if (this._procSeabedNormalTex && this._procSeabedNormalTex !== this._flatNormalTex) {
      this._procSeabedNormalTex.dispose();
    }
    for (const w of this._workers) {
      try { w.terminate(); } catch (_) {}
    }
    this._workers.length = 0;
    for (const key of Array.from(this._chunks.keys())) {
      this._disposeChunk(key);
    }
    if (this._dracoLoader) this._dracoLoader.dispose();
    if (this._kelpGeo) this._kelpGeo.dispose();
    if (this._kelpMat) this._kelpMat.dispose();
    if (this._seagrassGeo) this._seagrassGeo.dispose();
    if (this._seagrassMat) this._seagrassMat.dispose();
    if (this._seaFanGeo) this._seaFanGeo.dispose();
    if (this._seaFanMat) this._seaFanMat.dispose();
    if (this._deepFloraMat) this._deepFloraMat.dispose();
    for (let i = 0; i < this._scatterTemplates.length; i++) {
      const tpl = this._scatterTemplates[i];
      if (tpl) {
        tpl.geometry?.dispose?.();
        tpl.material?.dispose?.();
      }
    }
    if (this.seabedMaterial) this.seabedMaterial.dispose();
    if (this._fishState) {
      this._fishState.mesh.geometry.dispose();
      this._fishState.mesh.material.dispose();
    }
    if (this._jellyState) {
      this._jellyState.mesh.geometry.dispose();
      this._jellyState.mesh.material.dispose();
    }
    if (this._slipstreamState) {
      this._slipstreamState.mesh.geometry.dispose();
      this._slipstreamState.mesh.material.dispose();
      this._slipstreamState = null;
    }
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
