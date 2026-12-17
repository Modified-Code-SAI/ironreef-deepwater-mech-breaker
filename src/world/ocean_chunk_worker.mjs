// Ironreef: ES Module Web Worker for Indexed Seabed Terrain Chunks + 4m Vertical Seam Skirts.
// Imports deterministic bathymetry from `../sim/world_gen.mjs` so client terrain meshes match
// server/host physics collisions to the millimeter, transferring TypedArrays zero-copy.

import { sampleOceanWorld } from '../sim/world_gen.mjs';
import { clamp, hash2i, smoothstep } from '../sim/prng.mjs';

export const OCEAN_LOD_SPECS = Object.freeze([
  { lod: 0, size: 64, segments: 24, splitDist: 0 },
  { lod: 1, size: 128, segments: 20, splitDist: 175 },
  { lod: 2, size: 256, segments: 16, splitDist: 360 },
  { lod: 3, size: 512, segments: 12, splitDist: 720 },
]);

export const PROP_GLB_PATHS = Object.freeze({
  basalt_arch: './assets/models/prop_basalt_arch.glb',
  coral_outcrop: './assets/models/prop_coral_outcrop.glb',
  sunken_wreck: './assets/models/prop_sunken_wreck.glb',
  hydrothermal_vent: './assets/models/prop_hydrothermal_vent.glb',
  salvage_vault: './assets/models/prop_salvage_beacon.glb',
});

/**
 * Pure deterministic 4-ring Quadtree chunk partition around `(focusWorldX, focusWorldZ)`.
 * Produces a crack-free, non-overlapping set of LOD0 (64m) -> LOD1 (128m) -> LOD2 (256m) -> LOD3 (512m)
 * leaf chunks covering ~3.5 km around the diver-mech. Zero Three.js / DOM dependencies.
 */
export function computeDesiredChunkList(focusWorldX, focusWorldZ, { rootRadius = 3, lodSpecs = OCEAN_LOD_SPECS } = {}) {
  const rootSize = lodSpecs[lodSpecs.length - 1].size; // 512m
  const rootCx = Math.floor(focusWorldX / rootSize);
  const rootCz = Math.floor(focusWorldZ / rootSize);
  const leaves = [];

  const visit = (lod, cx, cz) => {
    const spec = lodSpecs[lod];
    const centerX = (cx + 0.5) * spec.size;
    const centerZ = (cz + 0.5) * spec.size;
    const dist = Math.hypot(centerX - focusWorldX, centerZ - focusWorldZ);

    if (lod > 0 && dist < spec.splitDist) {
      const childLod = lod - 1;
      const baseCx = cx * 2;
      const baseCz = cz * 2;
      visit(childLod, baseCx, baseCz);
      visit(childLod, baseCx + 1, baseCz);
      visit(childLod, baseCx, baseCz + 1);
      visit(childLod, baseCx + 1, baseCz + 1);
      return;
    }

    leaves.push({
      key: `${lod}:${cx}:${cz}`,
      lod,
      cx,
      cz,
      size: spec.size,
      segments: spec.segments,
      worldCenterX: centerX,
      worldCenterZ: centerZ,
      dist,
    });
  };

  for (let dz = -rootRadius; dz <= rootRadius; dz++) {
    for (let dx = -rootRadius; dx <= rootRadius; dx++) {
      visit(lodSpecs.length - 1, rootCx + dx, rootCz + dz);
    }
  }

  // Sort nearest-first so high-priority chunks beneath the player stream & upload first
  leaves.sort((a, b) => a.dist - b.dist);
  return leaves;
}

const BIOME_PALETTE = Object.freeze({
  coral_sand: [0.68, 0.62, 0.50],    // Sunlit coral sand (desaturated 60% ground budget)
  kelp_rock: [0.24, 0.42, 0.36],     // Emerald algae coastal rock
  wreck_silt: [0.30, 0.35, 0.39],    // Dreadnought iron-rust silt
  basalt_cliff: [0.17, 0.21, 0.28],  // Fractured volcanic basalt
  vent_obsidian: [0.11, 0.13, 0.18], // Abyssal hydrothermal obsidian
  vent_sulfur: [0.46, 0.32, 0.16],   // Warm mineral sulfur veins in deep trenches
});

function lerp3(a, b, t, out) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

/**
 * Smoothly blend vertex biome splat color based on depth, slope, and deterministic rock variation.
 * Keeps terrain within the desaturated 60% ground-value budget so diver-mechs and VFX pop clearly.
 */
function computeBiomeVertexColor(depthM, slope, wx, wz, out) {
  const c = out;
  if (depthM < 55) {
    const t = smoothstep(30, 58, depthM);
    lerp3(BIOME_PALETTE.coral_sand, BIOME_PALETTE.kelp_rock, t, c);
  } else if (depthM < 140) {
    const t = smoothstep(95, 145, depthM);
    lerp3(BIOME_PALETTE.kelp_rock, BIOME_PALETTE.wreck_silt, t, c);
  } else if (depthM < 265) {
    const t = smoothstep(195, 265, depthM);
    lerp3(BIOME_PALETTE.wreck_silt, BIOME_PALETTE.basalt_cliff, t, c);
  } else {
    const t = smoothstep(350, 460, depthM);
    lerp3(BIOME_PALETTE.basalt_cliff, BIOME_PALETTE.vent_obsidian, t, c);
    // Subtle mineral sulfur banding along hydrothermal trench floors
    if (depthM > 410) {
      const sulfur = smoothstep(0.62, 0.92, Math.abs(Math.sin(wx * 0.045) * Math.cos(wz * 0.045))) * smoothstep(410, 520, depthM);
      lerp3(c, BIOME_PALETTE.vent_sulfur, sulfur * 0.38, c);
    }
  }

  // Steep slopes expose darker fractured basalt cliff strata
  const cliffWeight = smoothstep(0.18, 0.56, slope);
  lerp3(c, BIOME_PALETTE.basalt_cliff, cliffWeight * 0.72, c);

  // Subtle macro rock contrast variation (kills flat plastic look)
  const macro = 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(wx * 0.023 + wz * 0.019));
  c[0] = clamp(c[0] * macro, 0.04, 0.88);
  c[1] = clamp(c[1] * macro, 0.04, 0.88);
  c[2] = clamp(c[2] * macro, 0.04, 0.88);
}

/**
 * Build indexed seabed chunk buffers (positions, normals, UVs, biome splat colors, indices)
 * plus 4m downward vertical seam skirts and deterministic Giant Kelp placement points.
 */
export function buildChunkGeometryData({
  key,
  cx = 0,
  cz = 0,
  size = 64,
  segments = 24,
  lod = 0,
  seed = 1337,
  skirtDepth = 4.0,
} = {}) {
  const seg = Math.max(4, Math.floor(segments));
  const stride = seg + 1;
  const topVertCount = stride * stride;
  const skirtVertCount = stride * 4;
  const totalVerts = topVertCount + skirtVertCount;

  const topTriIndices = seg * seg * 6;
  const skirtTriIndices = seg * 4 * 6;
  const totalIndices = topTriIndices + skirtTriIndices;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535
    ? new Uint32Array(totalIndices)
    : new Uint16Array(totalIndices);

  const worldCenterX = (cx + 0.5) * size;
  const worldCenterZ = (cz + 0.5) * size;
  const half = size * 0.5;
  const uvScale = 0.0625; // 16m per tile repeat
  const rgbTmp = [0, 0, 0];

  let minY = Infinity;
  let maxY = -Infinity;
  const kelpSamples = [];

  // 1. Top seabed heightfield surface
  let vIdx = 0;
  for (let rz = 0; rz <= seg; rz++) {
    const fz = rz / seg;
    const lz = -half + fz * size;
    const wz = worldCenterZ + lz;
    for (let rx = 0; rx <= seg; rx++) {
      const fx = rx / seg;
      const lx = -half + fx * size;
      const wx = worldCenterX + lx;

      const sample = sampleOceanWorld(wx, wz, seed);
      const y = sample.seabedY;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const p3 = vIdx * 3;
      const p2 = vIdx * 2;
      positions[p3 + 0] = lx;
      positions[p3 + 1] = y;
      positions[p3 + 2] = lz;

      normals[p3 + 0] = sample.normal[0];
      normals[p3 + 1] = sample.normal[1];
      normals[p3 + 2] = sample.normal[2];

      uvs[p2 + 0] = wx * uvScale;
      uvs[p2 + 1] = wz * uvScale;

      computeBiomeVertexColor(sample.depthM, sample.slope, wx, wz, rgbTmp);
      colors[p3 + 0] = rgbTmp[0];
      colors[p3 + 1] = rgbTmp[1];
      colors[p3 + 2] = rgbTmp[2];

      // Deterministic Giant Kelp placement in LOD0/LOD1 kelp-zone beds (max ~36 stalks/chunk)
      if (lod <= 1 && rx > 0 && rx < seg && rz > 0 && rz < seg && sample.kelpDensity > 0.28) {
        const h = hash2i(Math.floor(wx * 0.35), Math.floor(wz * 0.35), seed + 9901);
        if (h < sample.kelpDensity * (lod === 0 ? 0.14 : 0.06) && kelpSamples.length < 38 * 5) {
          const heightM = 14.0 + (h * 73.1 % 1.0) * 14.0; // 14m..28m swaying giant kelp
          const yaw = (h * 419.7 % 1.0) * Math.PI * 2;
          kelpSamples.push(lx, y - 0.4, lz, heightM, yaw);
        }
      }

      vIdx++;
    }
  }

  // 2. Top surface triangle indices (+Y CCW)
  let iPtr = 0;
  for (let rz = 0; rz < seg; rz++) {
    for (let rx = 0; rx < seg; rx++) {
      const a = rz * stride + rx;
      const b = (rz + 1) * stride + rx;
      const c = rz * stride + (rx + 1);
      const d = (rz + 1) * stride + (rx + 1);
      indices[iPtr++] = a;
      indices[iPtr++] = b;
      indices[iPtr++] = c;
      indices[iPtr++] = b;
      indices[iPtr++] = d;
      indices[iPtr++] = c;
    }
  }

  // 3. 4m Downward Vertical Edge Skirts (eliminates T-junction cracks across LOD borders)
  const copySkirtVert = (srcIdx, dstIdx) => {
    const s3 = srcIdx * 3;
    const d3 = dstIdx * 3;
    const s2 = srcIdx * 2;
    const d2 = dstIdx * 2;
    positions[d3 + 0] = positions[s3 + 0];
    positions[d3 + 1] = positions[s3 + 1] - skirtDepth;
    positions[d3 + 2] = positions[s3 + 2];

    normals[d3 + 0] = normals[s3 + 0];
    normals[d3 + 1] = normals[s3 + 1];
    normals[d3 + 2] = normals[s3 + 2];

    uvs[d2 + 0] = uvs[s2 + 0];
    uvs[d2 + 1] = uvs[s2 + 1] + skirtDepth * uvScale;

    colors[d3 + 0] = colors[s3 + 0] * 0.85;
    colors[d3 + 1] = colors[s3 + 1] * 0.85;
    colors[d3 + 2] = colors[s3 + 2] * 0.85;
  };

  let skirtBase = topVertCount;

  // North edge (rz = 0, facing -Z)
  for (let rx = 0; rx <= seg; rx++) {
    copySkirtVert(rx, skirtBase + rx);
  }
  for (let rx = 0; rx < seg; rx++) {
    const t0 = rx;
    const t1 = rx + 1;
    const b0 = skirtBase + rx;
    const b1 = skirtBase + rx + 1;
    indices[iPtr++] = t0;
    indices[iPtr++] = t1;
    indices[iPtr++] = b0;
    indices[iPtr++] = t1;
    indices[iPtr++] = b1;
    indices[iPtr++] = b0;
  }
  skirtBase += stride;

  // South edge (rz = seg, facing +Z)
  const southRow = seg * stride;
  for (let rx = 0; rx <= seg; rx++) {
    copySkirtVert(southRow + rx, skirtBase + rx);
  }
  for (let rx = 0; rx < seg; rx++) {
    const t0 = southRow + rx;
    const t1 = southRow + rx + 1;
    const b0 = skirtBase + rx;
    const b1 = skirtBase + rx + 1;
    indices[iPtr++] = t0;
    indices[iPtr++] = b0;
    indices[iPtr++] = t1;
    indices[iPtr++] = t1;
    indices[iPtr++] = b0;
    indices[iPtr++] = b1;
  }
  skirtBase += stride;

  // West edge (rx = 0, facing -X)
  for (let rz = 0; rz <= seg; rz++) {
    copySkirtVert(rz * stride, skirtBase + rz);
  }
  for (let rz = 0; rz < seg; rz++) {
    const t0 = rz * stride;
    const t1 = (rz + 1) * stride;
    const b0 = skirtBase + rz;
    const b1 = skirtBase + rz + 1;
    indices[iPtr++] = t0;
    indices[iPtr++] = b0;
    indices[iPtr++] = t1;
    indices[iPtr++] = t1;
    indices[iPtr++] = b0;
    indices[iPtr++] = b1;
  }
  skirtBase += stride;

  // East edge (rx = seg, facing +X)
  for (let rz = 0; rz <= seg; rz++) {
    copySkirtVert(rz * stride + seg, skirtBase + rz);
  }
  for (let rz = 0; rz < seg; rz++) {
    const t0 = rz * stride + seg;
    const t1 = (rz + 1) * stride + seg;
    const b0 = skirtBase + rz;
    const b1 = skirtBase + rz + 1;
    indices[iPtr++] = t0;
    indices[iPtr++] = t1;
    indices[iPtr++] = b0;
    indices[iPtr++] = t1;
    indices[iPtr++] = b1;
    indices[iPtr++] = b0;
  }

  const kelpTransforms = new Float32Array(kelpSamples);

  return {
    key,
    cx,
    cz,
    lod,
    size,
    segments: seg,
    skirtDepth,
    worldCenterX,
    worldCenterZ,
    minY: minY - skirtDepth,
    maxY,
    positions,
    normals,
    uvs,
    colors,
    indices,
    kelpTransforms,
  };
}

// Web Worker entry point (only active when running inside a dedicated WorkerGlobalScope)
if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (event) => {
    const req = event.data;
    if (!req || req.type !== 'build_chunk') return;
    try {
      const result = buildChunkGeometryData(req);
      const transferables = [
        result.positions.buffer,
        result.normals.buffer,
        result.uvs.buffer,
        result.colors.buffer,
        result.indices.buffer,
        result.kelpTransforms.buffer,
      ];
      self.postMessage({ type: 'chunk_ready', ...result }, transferables);
    } catch (err) {
      self.postMessage({
        type: 'chunk_error',
        key: req.key,
        error: String(err && err.message ? err.message : err),
      });
    }
  };
}
