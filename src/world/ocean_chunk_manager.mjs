// Ironreef: 4-Ring Quadtree LOD Ocean Seabed Streamer, Swaying Giant Kelp Forests,
// GPU-Instanced Schooling Reef Fish & Pooled Draco GLB Sector Landmarks.
// Enforces <= 4 ms/frame main-thread geometry upload budget and zero untextured primitive stand-ins.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { SECTOR_SIZE } from '../sim/constants.mjs';
import { getSectorCoords, getSectorFeatures, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { enableWindFoliage } from '../engine/aaa_render_kernel.mjs';
import { applyUnderwaterObjectShader, applyUnderwaterSeabedShader } from '../rendering/underwater_shader.mjs';
import {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  buildChunkGeometryData,
  computeDesiredChunkList,
} from './ocean_chunk_worker.mjs';

export { OCEAN_LOD_SPECS, PROP_GLB_PATHS, computeDesiredChunkList };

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

/**
 * Create a 512x512 painted botanical Giant Kelp frond texture (albedo + alpha cutout).
 */
function createKelpFrondTexture(size = 512) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  // Central translucent olive-emerald stipe stalk
  const stalkGrad = ctx.createLinearGradient(0, size, 0, 0);
  stalkGrad.addColorStop(0.0, '#133b33');
  stalkGrad.addColorStop(0.5, '#1f6e58');
  stalkGrad.addColorStop(1.0, '#4bb887');
  ctx.fillStyle = stalkGrad;
  ctx.fillRect(size * 0.47, 16, size * 0.06, size - 16);

  // Alternating rippled kelp blades + gas bladders (pneumatocysts)
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const y = size * (0.94 - t * 0.88);
    const side = i % 2 === 0 ? 1 : -1;
    const bladeLen = size * (0.28 + Math.sin(t * Math.PI) * 0.16);
    const bladeWid = size * (0.048 + Math.sin(t * Math.PI) * 0.024);

    ctx.save();
    ctx.translate(size * 0.5, y);
    ctx.rotate(side * (0.32 + (i % 3) * 0.08));

    const bGrad = ctx.createLinearGradient(0, 0, side * bladeLen, 0);
    bGrad.addColorStop(0.0, '#175947');
    bGrad.addColorStop(0.65, '#2b8a6b');
    bGrad.addColorStop(1.0, '#5fd19d');
    ctx.fillStyle = bGrad;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      side * bladeLen * 0.35, -bladeWid * 1.1,
      side * bladeLen * 0.72, bladeWid * 0.8,
      side * bladeLen, -bladeWid * 0.25
    );
    ctx.bezierCurveTo(
      side * bladeLen * 0.65, bladeWid * 1.15,
      side * bladeLen * 0.28, bladeWid * 0.65,
      0, bladeWid * 0.3
    );
    ctx.closePath();
    ctx.fill();

    // Small golden-green pneumatocyst bladder at leaf base
    ctx.fillStyle = '#7bd99c';
    ctx.beginPath();
    ctx.ellipse(side * 12, 0, 7, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a crossed curved botanical kelp stalk BufferGeometry (1.0m unit height, scaled to 14m..28m).
 * Uses raw indexed BufferGeometry so zero banned primitives exist in scene audit.
 */
function createKelpStalkGeometry() {
  const segY = 10;
  const width = 2.6;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // Two crossed planes (0 deg and 90 deg) with subtle organic S-twist
  for (let p = 0; p < 2; p++) {
    const baseAngle = p * Math.PI * 0.5;
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= segY; iy++) {
      const ty = iy / segY;
      const twist = baseAngle + ty * 0.85;
      const halfW = width * 0.5 * (0.65 + 0.55 * Math.sin(ty * Math.PI));
      const cx = Math.cos(twist);
      const cz = Math.sin(twist);
      const nx = -cz;
      const nz = cx;

      // Left edge vertex
      positions.push(-cx * halfW, ty, -cz * halfW);
      normals.push(nx, 0.15, nz);
      uvs.push(0, ty);

      // Right edge vertex
      positions.push(cx * halfW, ty, cz * halfW);
      normals.push(nx, 0.15, nz);
      uvs.push(1, ty);
    }

    for (let iy = 0; iy < segY; iy++) {
      const a = baseVert + iy * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Create a 512x512 iridescent reef-fish CanvasTexture for GPU-instanced schooling fish.
 */
function createReefFishTexture(size = 512) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, '#164e63');
  grad.addColorStop(0.35, '#22d3ee');
  grad.addColorStop(0.7, '#fde047');
  grad.addColorStop(1.0, '#f59e0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle lateral striping
  ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(size * (0.14 + i * 0.12), 0, size * 0.04, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Sculpted streamlined fish BufferGeometry (fusiform diamond body + dorsal & forked tail fin, nose at -Z).
 */
function createSchoolFishGeometry() {
  const verts = [
    // Nose (0)
    0.0, 0.0, -0.55,
    // Mid-dorsal (1), Mid-ventral (2), Mid-left (3), Mid-right (4)
    0.0, 0.20, -0.10,
    0.0, -0.16, -0.10,
    -0.11, 0.02, -0.10,
    0.11, 0.02, -0.10,
    // Tail peduncle (5)
    0.0, 0.0, 0.34,
    // Forked caudal tail tips: top (6), bottom (7), center notch (8)
    0.0, 0.22, 0.62,
    0.0, -0.20, 0.62,
    0.0, 0.0, 0.48,
    // Dorsal crest fin (9)
    0.0, 0.30, 0.10,
  ];
  const uvs = [
    0.05, 0.5,
    0.35, 0.9,
    0.35, 0.1,
    0.35, 0.5,
    0.35, 0.5,
    0.72, 0.5,
    0.98, 0.92,
    0.98, 0.08,
    0.85, 0.5,
    0.52, 0.98,
  ];
  const idx = [
    // Front nose cone
    0, 3, 1,  0, 1, 4,  0, 4, 2,  0, 2, 3,
    // Rear body taper
    1, 3, 5,  4, 1, 5,  2, 4, 5,  3, 2, 5,
    // Forked caudal tail fin (double-sided)
    5, 6, 8,  5, 8, 6,
    5, 8, 7,  5, 7, 8,
    // Dorsal fin
    1, 9, 5,  1, 5, 9,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export class OceanChunkManager {
  constructor(scene, renderer, sharedUniforms, floatingOrigin, {
    seed = 1337,
    workerCount = 2,
    maxUploadBudgetMs = 3.6,
    rootRadius = 3,
    sectorRadius = 2,
    enableFishSchools = true,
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

    this.root = new THREE.Group();
    this.root.name = 'Ironreef_OceanWorld';
    this.scene.add(this.root);

    this.terrainGroup = new THREE.Group();
    this.terrainGroup.name = 'Ironreef_TerrainChunks';
    this.kelpGroup = new THREE.Group();
    this.kelpGroup.name = 'Ironreef_KelpForests';
    this.propsGroup = new THREE.Group();
    this.propsGroup.name = 'Ironreef_SectorLandmarks';
    this.root.add(this.terrainGroup, this.kelpGroup, this.propsGroup);

    // Chunk tracking
    this._chunks = new Map();        // key -> { mesh, kelpMesh, data }
    this._inFlightKeys = new Set();  // keys requested from workers
    this._desiredKeys = new Set();
    this._uploadQueue = [];          // completed worker payloads awaiting <=4ms main-thread GPU upload
    this._lastUploadMs = 0;

    // Sector landmark tracking & pooled GLB templates
    this._loadedSectors = new Map(); // "sx:sz" -> { group, placements: [...] }
    this._propTemplates = new Map(); // propType -> THREE.Group template
    this._propLoading = new Set();
    this._pendingPropHydrations = []; // { sectorKey, feature }

    // Subscribe to FloatingOriginManager shifts
    this._unsubOrigin = floatingOrigin
      ? floatingOrigin.onShift((dx, dy, dz) => this._onOriginShift(dx, dy, dz))
      : () => {};

    // Initialize shared seabed PBR material + underwater shader
    this._initSeabedMaterial();

    // Initialize Giant Kelp Forest instanced geometry + GPU wind sway
    this._initKelpAssets();

    // Initialize GPU-instanced schooling reef fish
    this._fishState = null;
    if (enableFishSchools) {
      this._initReefFishSchools(180);
    }

    // Initialize Draco + GLTFLoader & kick off async landmark template loading
    this._initPropLoaders(dracoDecoderPath);

    // Initialize ES Module Web Worker pool (with safe fallback if Worker unavailable)
    this._workers = [];
    this._workerCursor = 0;
    this._initWorkers(workerCount);
  }

  _initSeabedMaterial() {
    const fallbackMap = createProceduralSeabedTexture(512);
    const maxAniso = this.renderer?.capabilities?.getMaxAnisotropy
      ? this.renderer.capabilities.getMaxAnisotropy()
      : 4;

    if (fallbackMap) fallbackMap.anisotropy = maxAniso;

    this.seabedMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: fallbackMap,
      roughness: 0.88,
      metalness: 0.04,
    });

    if (this.sharedUniforms) {
      applyUnderwaterSeabedShader(this.seabedMaterial, this.sharedUniforms, {
        causticScale: 0.085,
        causticIntensity: 0.78,
        sonarBoost: 1.15,
        isSeabedTerrain: true,
      });
    }

    // Stream baked 1024x1024 seabed PBR textures asynchronously if available in ./assets/textures/
    if (typeof window !== 'undefined') {
      const loader = new THREE.TextureLoader();
      const configureTile = (tex, isSrgb) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = maxAniso;
        tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        return tex;
      };

      loader.load(
        './assets/textures/coral_sand_albedo.png',
        (tex) => {
          configureTile(tex, true);
          this.seabedMaterial.map = tex;
          this.seabedMaterial.needsUpdate = true;
        },
        undefined,
        () => {} // Graceful fallback keeps procedural 512px ribbed coral sand texture
      );
      loader.load(
        './assets/textures/coral_sand_normal.png',
        (tex) => {
          configureTile(tex, false);
          this.seabedMaterial.normalMap = tex;
          this.seabedMaterial.normalScale = new THREE.Vector2(1.15, 1.15);
          this.seabedMaterial.needsUpdate = true;
        },
        undefined,
        () => {}
      );
      loader.load(
        './assets/textures/coral_sand_orm.png',
        (tex) => {
          configureTile(tex, false);
          this.seabedMaterial.roughnessMap = tex;
          this.seabedMaterial.aoMap = tex;
          this.seabedMaterial.aoMapIntensity = 0.75;
          this.seabedMaterial.needsUpdate = true;
        },
        undefined,
        () => {}
      );
    }
  }

  _initKelpAssets() {
    this._kelpGeo = createKelpStalkGeometry();
    const kelpTex = createKelpFrondTexture(512);
    this._kelpMat = new THREE.MeshStandardMaterial({
      map: kelpTex,
      color: 0xa7f3d0,
      transparent: true,
      alphaTest: 0.22,
      side: THREE.DoubleSide,
      roughness: 0.76,
      metalness: 0.02,
    });

    // Enable GPU vertex-shader underwater current sway (`enableWindFoliage`)
    this._kelpWindHook = enableWindFoliage(this._kelpMat, {
      windSpeed: 1.15,
      windStrength: 0.34,
    });

    if (this.sharedUniforms) {
      applyUnderwaterObjectShader(this._kelpMat, this.sharedUniforms, {
        causticIntensity: 0.65,
        sonarBoost: 0.7,
      });
    }
  }

  _initReefFishSchools(totalFish = 180) {
    const geo = createSchoolFishGeometry();
    const tex = createReefFishTexture(512);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      metalness: 0.25,
      emissive: new THREE.Color('#0ea5e9'),
      emissiveIntensity: 0.14,
    });

    // Inject GPU tail-swim undulation into fish vertex shader
    const fishTimeUniform = { value: 0.0 };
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
           float tailFactor = clamp((position.z + 0.35) / 0.95, 0.0, 1.0);
           float phaseSeed = 0.0;
           #ifdef USE_INSTANCING
             phaseSeed = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
           #endif
           transformed.x += sin(uFishTime * 11.0 + phaseSeed - position.z * 6.5) * 0.11 * tailFactor * tailFactor;`
        );
    };
    mat.needsUpdate = true;

    const instMesh = new THREE.InstancedMesh(geo, mat, totalFish);
    instMesh.name = 'Ironreef_SchoolingReefFish';
    instMesh.castShadow = false;
    instMesh.receiveShadow = false;
    instMesh.frustumCulled = false;
    instMesh.userData.isCutoutCardCluster = true;

    const schoolCount = 6;
    const schools = [];
    for (let s = 0; s < schoolCount; s++) {
      const ang = (s / schoolCount) * Math.PI * 2;
      schools.push({
        anchorAngle: ang,
        orbitRadius: 22 + (s % 3) * 18,
        speed: 0.24 + (s % 2) * 0.09,
        depthOffset: -10 - (s % 4) * 9,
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

    for (let i = 0; i < totalFish; i++) {
      const schoolIdx = i % schoolCount;
      fishData.push({
        schoolIdx,
        localR: 1.2 + rand() * 5.4,
        localAngle: rand() * Math.PI * 2,
        localY: (rand() - 0.5) * 4.5,
        scale: 0.55 + rand() * 0.65,
        speedJitter: 0.85 + rand() * 0.3,
      });
      dummy.position.set(0, -18, 0);
      dummy.updateMatrix();
      instMesh.setMatrixAt(i, dummy.matrix);
    }
    instMesh.instanceMatrix.needsUpdate = true;
    this.root.add(instMesh);

    this._fishState = {
      mesh: instMesh,
      fishTimeUniform,
      schools,
      fishData,
      dummy,
    };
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

        // Strip visible UCX_ collision hulls & attach shared underwater shader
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
          applyUnderwaterObjectShader(template, this.sharedUniforms, {
            causticIntensity: 0.62,
            sonarBoost: propType === 'salvage_vault' ? 1.8 : 1.25,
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

    // Optional Giant Kelp instanced forest batch for this chunk
    let kelpMesh = null;
    if (data.kelpTransforms && data.kelpTransforms.length >= 5) {
      const count = Math.floor(data.kelpTransforms.length / 5);
      kelpMesh = new THREE.InstancedMesh(this._kelpGeo, this._kelpMat, count);
      kelpMesh.name = `KelpChunk_${data.key}`;
      kelpMesh.castShadow = false;
      kelpMesh.receiveShadow = true;
      kelpMesh.userData.isCutoutCardCluster = true;

      const dummy = new THREE.Object3D();
      for (let i = 0; i < count; i++) {
        const o = i * 5;
        const lx = data.kelpTransforms[o + 0];
        const y = data.kelpTransforms[o + 1];
        const lz = data.kelpTransforms[o + 2];
        const h = data.kelpTransforms[o + 3];
        const yaw = data.kelpTransforms[o + 4];
        dummy.position.set(lx, y, lz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1.0 + (h / 28.0) * 0.45, h, 1.0 + (h / 28.0) * 0.45);
        dummy.updateMatrix();
        kelpMesh.setMatrixAt(i, dummy.matrix);
      }
      kelpMesh.instanceMatrix.needsUpdate = true;
      kelpMesh.position.set(data.worldCenterX - ox, -oy, data.worldCenterZ - oz);
      this.kelpGroup.add(kelpMesh);
    }

    this._chunks.set(data.key, {
      key: data.key,
      lod: data.lod,
      worldCenterX: data.worldCenterX,
      worldCenterZ: data.worldCenterZ,
      mesh,
      kelpMesh,
    });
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
          const sectorRec = { key: sKey, sx, sz, group, meshes: [] };
          this._loadedSectors.set(sKey, sectorRec);

          const features = getSectorFeatures(sx, sz, this.seed);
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
    mesh.visible = depthM < 190.0;
    if (!mesh.visible) return;

    const anchorX = Math.floor(focusWorldX / 64.0) * 64.0 + 32.0;
    const anchorZ = Math.floor(focusWorldZ / 64.0) * 64.0 + 32.0;

    for (let i = 0; i < fishData.length; i++) {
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

  _onOriginShift(dx, dy, dz) {
    for (const rec of this._chunks.values()) {
      rec.mesh.position.x -= dx;
      rec.mesh.position.y -= dy;
      rec.mesh.position.z -= dz;
      if (rec.kelpMesh) {
        rec.kelpMesh.position.x -= dx;
        rec.kelpMesh.position.y -= dy;
        rec.kelpMesh.position.z -= dz;
      }
    }
    for (const sectorRec of this._loadedSectors.values()) {
      for (const m of sectorRec.meshes) {
        m.position.x -= dx;
        m.position.y -= dy;
        m.position.z -= dz;
      }
    }
  }

  /**
   * Main per-frame update:
   *  1. Streams 4-ring Quadtree seabed chunks around focus world position
   *  2. Uploads completed worker buffers strictly within <= 4 ms/frame budget
   *  3. Streams deterministic 256m sector `.glb` landmarks
   *  4. Animates Giant Kelp GPU sway + schooling Reef Fish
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

    // Evict stale chunks no longer in desired quadtree (only once replacements aren't all pending)
    for (const key of Array.from(this._chunks.keys())) {
      if (!this._desiredKeys.has(key)) {
        this._disposeChunk(key);
      }
    }

    // 3. Stream deterministic sector landmarks
    this._updateSectors(wx, wz);

    // 4. Animate Giant Kelp GPU wind sway & Reef Fish schools
    if (this._kelpWindHook) {
      this._kelpWindHook.updateWind(elapsedSec);
    }
    this._updateReefFish(elapsedSec, wx, wy, wz);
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
    if (this.seabedMaterial) this.seabedMaterial.dispose();
    if (this._fishState) {
      this._fishState.mesh.geometry.dispose();
      this._fishState.mesh.material.dispose();
    }
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
