// Ironreef: 4-Ring Quadtree LOD Ocean Seabed Streamer, Multi-Biome PBR Splatting,
// 4 Botanical Instanced Flora Layers, Pooled 3D Rock/Coral Scatter GLBs,
// GPU-Instanced Schooling Reef Fish, Pulsing Abyssal Medusa Jellyfish & Sector Landmarks.
// Enforces <= 4 ms/frame main-thread geometry upload budget and zero untextured primitive stand-ins.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { getSectorCoords, getSectorFeatures, sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { enableWindFoliage } from '../engine/aaa_render_kernel.mjs';
import * as UwShader from '../rendering/underwater_shader.mjs';
import {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  SCATTER_GLB_PATHS,
  SCATTER_VARIANT_KEYS,
  buildChunkGeometryData,
  computeDesiredChunkList,
} from './ocean_chunk_worker.mjs';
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

export {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  QUALITY_SCATTER_TIERS,
  SCATTER_GLB_PATHS,
  computeDesiredChunkList,
};

const MAX_FLORA_MULT = QUALITY_SCATTER_TIERS.ultra.floraMult; // 1.35
const MAX_ROCK_MULT = QUALITY_SCATTER_TIERS.ultra.rockMult;   // 1.30
const SLIPSTREAM_TIER_COUNTS = Object.freeze({
  ultra: 96,
  high: 72,
  auto: 72,
  balanced: 36,
});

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
    dracoDecoderPath = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/',
  } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.sharedUniforms = sharedUniforms;
    this.floatingOrigin = floatingOrigin;
    this.seed = seed >>> 0;
    this.maxUploadBudgetMs = Math.min(4.0, Math.max(1.0, maxUploadBudgetMs));
    this.rootRadius = rootRadius;
    this.sectorRadius = sectorRadius;

    this._qualityTier = QUALITY_SCATTER_TIERS[qualityTier] ? qualityTier : 'auto';
    this._qualityConfig = QUALITY_SCATTER_TIERS[this._qualityTier];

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
    this._desiredKeys = new Set();
    this._uploadQueue = [];          // completed worker payloads awaiting <=4ms main-thread GPU upload
    this._lastUploadMs = 0;

    // Sector landmark tracking & pooled GLB templates
    this._loadedSectors = new Map(); // "sx:sz" -> { key, sx, sz, group, meshes, features }
    this._propTemplates = new Map(); // propType -> THREE.Group template
    this._propLoading = new Set();
    this._pendingPropHydrations = []; // { sectorKey, feature }

    // Pooled 3D rock/coral/basalt/sponge scatter templates (indexed by variantIdx 0..3)
    this._scatterTemplates = new Array(SCATTER_VARIANT_KEYS.length).fill(null); // { geometry, material }
    this._scatterLoading = new Set();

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

    // Initialize Draco + GLTFLoader & kick off async landmark + 3D rock scatter template loading
    this._initPropLoaders(dracoDecoderPath);

    // Initialize ES Module Web Worker pool (with safe fallback if Worker unavailable)
    this._workers = [];
    this._workerCursor = 0;
    this._initWorkers(workerCount);
  }

  _getMaxAnisotropy() {
    return this.renderer?.capabilities?.getMaxAnisotropy
      ? this.renderer.capabilities.getMaxAnisotropy()
      : 4;
  }

  _initSeabedMaterial() {
    const fallbackMap = createProceduralSeabedTexture(512);
    const maxAniso = this._getMaxAnisotropy();

    if (fallbackMap) fallbackMap.anisotropy = maxAniso;

    const flatNormalData = new Uint8Array([128, 128, 255, 255, 128, 128, 255, 255, 128, 128, 255, 255, 128, 128, 255, 255]);
    const flatNormalTex = new THREE.DataTexture(flatNormalData, 2, 2, THREE.RGBAFormat);
    flatNormalTex.colorSpace = THREE.NoColorSpace;
    flatNormalTex.needsUpdate = true;
    this._flatNormalTex = flatNormalTex;

    const neutralOrmData = new Uint8Array([255, 224, 10, 255, 255, 224, 10, 255, 255, 224, 10, 255, 255, 224, 10, 255]);
    const neutralOrmTex = new THREE.DataTexture(neutralOrmData, 2, 2, THREE.RGBAFormat);
    neutralOrmTex.colorSpace = THREE.NoColorSpace;
    neutralOrmTex.needsUpdate = true;
    this._neutralOrmTex = neutralOrmTex;

    this.seabedMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: fallbackMap,
      normalMap: flatNormalTex,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: neutralOrmTex,
      aoMap: neutralOrmTex,
      aoMapIntensity: 0.75,
      roughness: 0.88,
      metalness: 0.04,
    });

    // Attach live multi-biome PBR texture uniform refs BEFORE applyUnderwaterSeabedShader
    const biomeTextures = {
      tKelpRockMap: { value: null },
      tKelpRockNormal: { value: null },
      tKelpRockOrm: { value: null },
      tBasaltMap: { value: null },
      tBasaltNormal: { value: null },
      tBasaltOrm: { value: null },
      tObsidianMap: { value: null },
      tObsidianNormal: { value: null },
      tObsidianOrm: { value: null },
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

    // Stream baked 1024x1024 multi-biome seabed PBR textures asynchronously from ./assets/textures/
    if (typeof window !== 'undefined') {
      const loader = new THREE.TextureLoader();
      const configureTile = (tex, isSrgb) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = maxAniso;
        tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        return tex;
      };

      const loadTile = (url, isSrgb, onLoaded) => {
        loader.load(
          url,
          (tex) => {
            configureTile(tex, isSrgb);
            onLoaded(tex);
          },
          undefined,
          () => {}
        );
      };

      // Base sunlit coral sand layer (hot-swap textures in-place with zero shader recompile!)
      loadTile('./assets/textures/coral_sand_albedo.png', true, (tex) => {
        this.seabedMaterial.map = tex;
      });
      loadTile('./assets/textures/coral_sand_normal.png', false, (tex) => {
        this.seabedMaterial.normalMap = tex;
        this.seabedMaterial.normalScale.set(1.15, 1.15);
      });
      loadTile('./assets/textures/coral_sand_orm.png', false, (tex) => {
        this.seabedMaterial.roughnessMap = tex;
        this.seabedMaterial.aoMap = tex;
        this.seabedMaterial.aoMapIntensity = 0.75;
      });

      // Mid-depth kelp rock layer -> uBiomeTexReady.x
      loadTile('./assets/textures/kelp_rock_albedo.png', true, (tex) => {
        biomeTextures.tKelpRockMap.value = tex;
        biomeTextures.uBiomeTexReady.value.x = 1.0;
      });
      loadTile('./assets/textures/kelp_rock_normal.png', false, (tex) => {
        biomeTextures.tKelpRockNormal.value = tex;
      });
      loadTile('./assets/textures/kelp_rock_orm.png', false, (tex) => {
        biomeTextures.tKelpRockOrm.value = tex;
      });

      // Steep cliff & canyon triplanar basalt layer -> uBiomeTexReady.y
      loadTile('./assets/textures/basalt_cliff_albedo.png', true, (tex) => {
        biomeTextures.tBasaltMap.value = tex;
        biomeTextures.uBiomeTexReady.value.y = 1.0;
      });
      loadTile('./assets/textures/basalt_cliff_normal.png', false, (tex) => {
        biomeTextures.tBasaltNormal.value = tex;
      });
      loadTile('./assets/textures/basalt_cliff_orm.png', false, (tex) => {
        biomeTextures.tBasaltOrm.value = tex;
      });

      // Abyssal hydrothermal vent obsidian layer -> uBiomeTexReady.z
      loadTile('./assets/textures/vent_obsidian_albedo.png', true, (tex) => {
        biomeTextures.tObsidianMap.value = tex;
        biomeTextures.uBiomeTexReady.value.z = 1.0;
      });
      loadTile('./assets/textures/vent_obsidian_normal.png', false, (tex) => {
        biomeTextures.tObsidianNormal.value = tex;
      });
      loadTile('./assets/textures/vent_obsidian_orm.png', false, (tex) => {
        biomeTextures.tObsidianOrm.value = tex;
      });
    }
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
    if (this._flatNormalTex && !mat.normalMap) {
      mat.normalMap = this._flatNormalTex;
      mat.normalScale = new THREE.Vector2(normalScale, normalScale);
    }
    if (typeof window === 'undefined') return;
    const loader = new THREE.TextureLoader();
    const maxAniso = this._getMaxAnisotropy();

    loader.load(
      `./assets/sprites/${baseName}_albedo.png`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
        mat.map = tex;
      },
      undefined,
      () => {}
    );
    loader.load(
      `./assets/sprites/${baseName}_normal.png`,
      (tex) => {
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = maxAniso;
        mat.normalMap = tex;
        mat.normalScale.set(normalScale, normalScale);
      },
      undefined,
      () => {}
    );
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

    if (typeof window !== 'undefined') {
      const loader = new THREE.TextureLoader();
      loader.load(
        './assets/sprites/reef_fish_atlas_albedo.png',
        (loadedTex) => {
          loadedTex.colorSpace = THREE.SRGBColorSpace;
          loadedTex.anisotropy = this._getMaxAnisotropy();
          mat.map = loadedTex;
          mat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }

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
    instMesh.count = Math.min(maxFish, this._qualityConfig.fishCount);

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

    if (typeof window !== 'undefined') {
      const loader = new THREE.TextureLoader();
      loader.load(
        './assets/sprites/abyssal_jellyfish_albedo.png',
        (loadedTex) => {
          loadedTex.colorSpace = THREE.SRGBColorSpace;
          loadedTex.anisotropy = this._getMaxAnisotropy();
          mat.map = loadedTex;
          mat.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }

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
      jellyData.push({
        angle: rand() * Math.PI * 2,
        radius: 14 + rand() * 78,
        driftSpeed: 0.04 + rand() * 0.055,
        yOffset: (rand() - 0.5) * 34.0,
        bobAmp: 1.4 + rand() * 2.2,
        bobSpeed: 0.55 + rand() * 0.45,
        phase: rand() * Math.PI * 2,
        scale: 0.72 + rand() * 1.18,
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
    this._gltfLoader = new GLTFLoader();
    this._dracoLoader = new DRACOLoader();
    this._dracoLoader.setDecoderPath(dracoDecoderPath);
    this._gltfLoader.setDRACOLoader(this._dracoLoader);

    for (const [propType, url] of Object.entries(PROP_GLB_PATHS)) {
      this._loadPropTemplate(propType, url);
    }

    for (let vIdx = 0; vIdx < SCATTER_VARIANT_KEYS.length; vIdx++) {
      const key = SCATTER_VARIANT_KEYS[vIdx];
      const url = SCATTER_GLB_PATHS[key];
      if (url) {
        this._loadScatterTemplate(vIdx, key, url);
      }
    }
  }

  _loadPropTemplate(propType, url) {
    if (this._propTemplates.has(propType) || this._propLoading.has(propType) || !this._gltfLoader) return;
    this._propLoading.add(propType);

    this._gltfLoader.load(
      url,
      (gltf) => {
        this._propLoading.delete(propType);
        const template = gltf.scene || new THREE.Group();
        template.name = `Template_${propType}`;

        // Strip visible UCX_ collision hulls & attach shared underwater shader with seabed sand skirt
        template.traverse((obj) => {
          if (!obj.isMesh) return;
          if (/^(UCX|UBX|USP|UCP)_/i.test(obj.name || '')) {
            obj.visible = false;
            obj.userData.isCollider = true;
            return;
          }
          obj.castShadow = true;
          obj.receiveShadow = true;
        });

        if (this.sharedUniforms) {
          UwShader.applyUnderwaterObjectShader(template, this.sharedUniforms, {
            causticIntensity: 0.62,
            sonarBoost: propType === 'salvage_vault' ? 1.8 : 1.25,
            sandSkirtHeight: 0.72,
          });
        }

        this._propTemplates.set(propType, template);
        this._hydratePendingProps(propType);
      },
      undefined,
      () => {
        // Graceful: if a .glb is missing or still being forged, keep clean empty slot (NEVER spawn untextured BoxGeometry!)
        this._propLoading.delete(propType);
      }
    );
  }

  _loadScatterTemplate(variantIdx, scatterKey, url) {
    if (this._scatterTemplates[variantIdx] || this._scatterLoading.has(scatterKey) || !this._gltfLoader) return;
    this._scatterLoading.add(scatterKey);

    this._gltfLoader.load(
      url,
      (gltf) => {
        this._scatterLoading.delete(scatterKey);
        const root = gltf.scene;
        if (!root) return;
        root.updateMatrixWorld(true);

        // Extract first visible non-UCX mesh { geometry, material }
        let extractedMesh = null;
        root.traverse((obj) => {
          if (extractedMesh || !obj.isMesh || !obj.geometry || !obj.material) return;
          if (!obj.visible) return;
          if (/^(UCX|UBX|USP|UCP)_/i.test(obj.name || '')) return;
          extractedMesh = obj;
        });
        if (!extractedMesh) return;

        // Bake mesh's local node transform relative to GLB root so InstancedMesh matrices stay canonical
        const geometry = extractedMesh.geometry.clone();
        if (extractedMesh.matrixWorld) {
          geometry.applyMatrix4(extractedMesh.matrixWorld);
        }
        geometry.computeBoundingSphere();

        const rawMat = Array.isArray(extractedMesh.material)
          ? extractedMesh.material[0]
          : extractedMesh.material;
        const material = rawMat.clone();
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
        };

        // Auto-hydrate all already-loaded chunks with this newly arrived 3D scatter GLB
        this._hydrateScatterVariant(variantIdx);
      },
      undefined,
      () => {
        this._scatterLoading.delete(scatterKey);
      }
    );
  }

  _hydrateScatterVariant(variantIdx) {
    const ox = this.floatingOrigin ? this.floatingOrigin.originX : 0;
    const oy = this.floatingOrigin ? this.floatingOrigin.originY : 0;
    const oz = this.floatingOrigin ? this.floatingOrigin.originZ : 0;

    for (const rec of this._chunks.values()) {
      if (!rec.rockBuckets || !rec.rockBuckets[variantIdx]?.length) continue;
      if (rec.rockMeshes[variantIdx]) continue;
      const inst = this._buildRockVariantMesh(rec, variantIdx, ox, oy, oz);
      if (inst) {
        rec.rockMeshes[variantIdx] = inst;
        this.scatterGroup.add(inst);
      }
    }
  }

  _buildRockVariantMesh(rec, variantIdx, ox, oy, oz) {
    const tpl = this._scatterTemplates[variantIdx];
    const items = rec.rockBuckets?.[variantIdx];
    if (!tpl || !items || items.length === 0) return null;

    const fullCount = items.length;
    const inst = new THREE.InstancedMesh(tpl.geometry, tpl.material, fullCount);
    inst.name = `RockScatter_${tpl.key}_${rec.key}`;
    inst.castShadow = rec.lod === 0;
    inst.receiveShadow = true;

    const dummy = this._tmpDummy;
    for (let i = 0; i < fullCount; i++) {
      const it = items[i];
      dummy.position.set(it.lx, it.y, it.lz);
      dummy.rotation.set(it.tiltX, it.yaw, 0);
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.position.set(rec.worldCenterX - ox, -oy, rec.worldCenterZ - oz);
    inst.userData.fullCount = fullCount;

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
    const ratio = Math.min(1.0, this._qualityConfig.floraMult / MAX_FLORA_MULT);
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
    const ratio = Math.min(1.0, this._qualityConfig.rockMult / MAX_ROCK_MULT);
    const active = Math.min(fullCount, Math.max(0, Math.round(fullCount * ratio)));
    instMesh.count = active;
    instMesh.visible = active > 0;
  }

  /**
   * Dynamically adjust flora density, 3D rock scatter counts, LOD1 scatter toggle,
   * schooling reef fish count, and deep-sea jellyfish count without stalling the frame.
   */
  setQualityTier(tier = 'auto') {
    const key = String(tier || 'auto').trim().toLowerCase();
    const resolved = QUALITY_SCATTER_TIERS[key] ? key : 'auto';
    this._qualityTier = resolved;
    this._qualityConfig = QUALITY_SCATTER_TIERS[resolved];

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
      this._fishState.mesh.count = Math.min(this._fishState.maxFish, this._qualityConfig.fishCount);
    }
    if (this._jellyState) {
      this._jellyState.mesh.count = Math.min(this._jellyState.maxJellies, this._qualityConfig.jellyCount);
    }
    if (this._slipstreamState) {
      this._slipstreamState.tierCap = SLIPSTREAM_TIER_COUNTS[resolved] ?? 72;
      this._slipstreamState.lastCellX = NaN; // force clean recount on next update
    }

    return { tier: this._qualityTier, config: this._qualityConfig };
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

  _hydratePendingProps(loadedPropType) {
    const remaining = [];
    for (const item of this._pendingPropHydrations) {
      if (item.feature.type !== loadedPropType) {
        remaining.push(item);
        continue;
      }
      const sectorRec = this._loadedSectors.get(item.sectorKey);
      if (sectorRec) {
        this._instantiateSectorFeature(sectorRec, item.feature);
      }
    }
    this._pendingPropHydrations = remaining;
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
            if (this._desiredKeys.has(msg.key)) {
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
    if (this._chunks.has(chunkSpec.key) || this._inFlightKeys.has(chunkSpec.key)) return;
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
      this._uploadQueue.push(built);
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
    for (let i = 0; i < count; i++) {
      const it = items[i];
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
    this._applyFloraTierToMesh(inst, lod);
    return inst;
  }

  _uploadChunkToGPU(data) {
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
          deepItems.push(entry);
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
      worldCenterX: data.worldCenterX,
      worldCenterZ: data.worldCenterZ,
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
        const inst = this._buildRockVariantMesh(rec, vIdx, ox, oy, oz);
        if (inst) {
          rec.rockMeshes[vIdx] = inst;
          this.scatterGroup.add(inst);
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

  _updateSectors(focusWorldX, focusWorldZ) {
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
            this._instantiateSectorFeature(sectorRec, features[i]);
          }
        }
      }
    }

    // Evict out-of-range sectors
    for (const [sKey, rec] of this._loadedSectors.entries()) {
      if (!desiredSectors.has(sKey)) {
        this.propsGroup.remove(rec.group);
        this._loadedSectors.delete(sKey);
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

    for (let i = 0; i < activeCount; i++) {
      const j = jellyData[i];
      const theta = j.angle + elapsedSec * j.driftSpeed;
      const wx = anchorX + Math.cos(theta) * j.radius;
      const wz = anchorZ + Math.sin(theta) * j.radius;
      const groundY = sampleSeabedHeight(wx, wz, this.seed);

      // Gentle buoyant propulsion bob synced with GPU bell pulse
      const bob = Math.sin(elapsedSec * j.bobSpeed + j.phase) * j.bobAmp;
      const desiredY = Math.min(-42.0, Math.max(groundY + 5.0, focusWorldY + j.yOffset + bob));

      dummy.position.set(wx - ox, desiredY - oy, wz - oz);
      dummy.rotation.set(
        Math.sin(elapsedSec * 0.45 + j.phase) * 0.14,
        theta + j.phase,
        Math.cos(elapsedSec * 0.38 + j.phase) * 0.12
      );
      dummy.scale.setScalar(j.scale);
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

    // 1. Evaluate 4-ring Quadtree desired chunks
    const desired = computeDesiredChunkList(wx, wz, { rootRadius: this.rootRadius });
    const nextDesiredKeys = new Set();
    for (let i = 0; i < desired.length; i++) {
      nextDesiredKeys.add(desired[i].key);
    }
    this._desiredKeys = nextDesiredKeys;

    // Request missing chunks from workers (throttle bursts to avoid flooding worker queue)
    let dispatched = 0;
    for (let i = 0; i < desired.length && dispatched < 8; i++) {
      const c = desired[i];
      if (!this._chunks.has(c.key) && !this._inFlightKeys.has(c.key)) {
        this._requestChunkBuild(c);
        dispatched++;
      }
    }

    // 2. Enforce strict <= 4 ms/frame main-thread GPU upload budget
    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let uploaded = 0;
    while (this._uploadQueue.length > 0) {
      const elapsedMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;
      if (uploaded > 0 && elapsedMs >= this.maxUploadBudgetMs) {
        break;
      }
      const nextData = this._uploadQueue.shift();
      this._uploadChunkToGPU(nextData);
      uploaded++;
    }
    this._lastUploadMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;

    // Evict stale chunks no longer in desired quadtree
    for (const key of Array.from(this._chunks.keys())) {
      if (!this._desiredKeys.has(key)) {
        this._disposeChunk(key);
      }
    }

    // 3. Stream deterministic sector landmarks
    this._updateSectors(wx, wz);

    // 4. Animate fallback foliage wind hooks, schooling Reef Fish & pulsing Abyssal Jellyfish
    for (let i = 0; i < this._foliageWindHooks.length; i++) {
      this._foliageWindHooks[i].updateWind(elapsedSec);
    }
    this._updateReefFish(elapsedSec, wx, wy, wz);
    this._updateAbyssalJellyfish(elapsedSec, wx, wy, wz);
    this._updateBasaltSlipstreams(elapsedSec, wx, wy, wz);
  }

  /**
   * Synchronously generate & upload LOD0/LOD1 seabed chunks around focusWorldPos
   * on initial spawn or instant bookmark jumps so frame 1 is 100% textured ocean floor.
   */
  ensureImmediateChunks(focusWorldPos) {
    const wx = Array.isArray(focusWorldPos) ? focusWorldPos[0] : (focusWorldPos?.x ?? 0);
    const wz = Array.isArray(focusWorldPos) ? focusWorldPos[2] : (focusWorldPos?.z ?? 0);
    const desired = computeDesiredChunkList(wx, wz, { rootRadius: this.rootRadius });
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

  getStats() {
    return {
      activeChunks: this._chunks.size,
      inFlightChunks: this._inFlightKeys.size,
      queuedUploads: this._uploadQueue.length,
      lastUploadMs: +this._lastUploadMs.toFixed(2),
      activeSectors: this._loadedSectors.size,
      loadedPropTemplates: Array.from(this._propTemplates.keys()),
      loadedScatterTemplates: this._scatterTemplates.filter(Boolean).map((t) => t.key),
      qualityTier: this._qualityTier,
      activeVents: this.getActiveHydrothermalVents().length,
      workerCount: this._workers.length,
    };
  }

  dispose() {
    if (this._unsubOrigin) this._unsubOrigin();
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
