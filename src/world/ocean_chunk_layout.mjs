// Ironreef World: Terrain LOD Profiles, Quadtree Chunk Partition, Biome Vertex Colors & Scatter Variant Picker.
// Zero DOM / Zero Three.js dependencies (worker-safe).

import { clamp, smoothstep } from '../sim/prng.mjs';

export const OCEAN_LOD_SPECS = Object.freeze([
  { lod: 0, size: 64, segments: 36, splitDist: 0 },
  { lod: 1, size: 128, segments: 24, splitDist: 175 },
  { lod: 2, size: 256, segments: 16, splitDist: 360 },
  { lod: 3, size: 512, segments: 12, splitDist: 720 },
]);

export const TERRAIN_LOD_PROFILES = Object.freeze({
  desktop: Object.freeze([
    { lod: 0, size: 64, segments: 28, splitDist: 0 },
    { lod: 1, size: 128, segments: 18, splitDist: 145 },
    { lod: 2, size: 256, segments: 10, splitDist: 310 },
    { lod: 3, size: 512, segments: 6, splitDist: 640 },
  ]),
  balanced: Object.freeze([
    { lod: 0, size: 64, segments: 24, splitDist: 0 },
    { lod: 1, size: 128, segments: 14, splitDist: 130 },
    { lod: 2, size: 256, segments: 8, splitDist: 280 },
    { lod: 3, size: 512, segments: 6, splitDist: 580 },
  ]),
});

export function getLodSpecsForQualityTier(tier = 'desktop') {
  const k = String(tier || 'desktop').toLowerCase();
  if (k === 'balanced') return TERRAIN_LOD_PROFILES.balanced;
  return TERRAIN_LOD_PROFILES.desktop;
}

export const PROP_GLB_PATHS = Object.freeze({
  basalt_arch: './assets/models/prop_basalt_arch.glb',
  coral_outcrop: './assets/models/prop_coral_outcrop.glb',
  sunken_wreck: './assets/models/prop_sunken_wreck.glb',
  salvage_vault: './assets/models/prop_salvage_beacon.glb',
});

export const SCATTER_GLB_PATHS = Object.freeze({
  reef_boulder: './assets/models/prop_scatter_reef_boulder.glb',
  coral_cluster: './assets/models/prop_scatter_coral_cluster.glb',
  basalt_slab: './assets/models/prop_scatter_basalt_slab.glb',
  sponge_rubble: './assets/models/prop_scatter_sponge_rubble.glb',
});

export const SCATTER_VARIANT_KEYS = Object.freeze([
  'reef_boulder',
  'coral_cluster',
  'basalt_slab',
  'sponge_rubble',
]);

export function computeDesiredChunkList(focusWorldX, focusWorldZ, { rootRadius = 3, lodSpecs = OCEAN_LOD_SPECS, activeKeys = null, hysteresisRatio = 1.12 } = {}) {
  const rootSize = lodSpecs[lodSpecs.length - 1].size;
  const rootCx = Math.floor(focusWorldX / rootSize);
  const rootCz = Math.floor(focusWorldZ / rootSize);
  const leaves = [];

  const visit = (lod, cx, cz) => {
    const spec = lodSpecs[lod];
    const centerX = (cx + 0.5) * spec.size;
    const centerZ = (cz + 0.5) * spec.size;
    const dist = Math.hypot(centerX - focusWorldX, centerZ - focusWorldZ);
    const key = `${lod}:${cx}:${cz}`;
    let threshold = spec.splitDist;
    if (lod > 0 && activeKeys && typeof activeKeys.has === 'function') {
      const childLod = lod - 1, bcx = cx * 2, bcz = cz * 2;
      if (activeKeys.has(`${childLod}:${bcx}:${bcz}`) || activeKeys.has(`${childLod}:${bcx + 1}:${bcz}`)) {
        threshold *= hysteresisRatio;
      }
    }
    if (lod > 0 && dist < threshold) {
      const childLod = lod - 1, baseCx = cx * 2, baseCz = cz * 2;
      visit(childLod, baseCx, baseCz);
      visit(childLod, baseCx + 1, baseCz);
      visit(childLod, baseCx, baseCz + 1);
      visit(childLod, baseCx + 1, baseCz + 1);
      return;
    }
    leaves.push({ key, lod, cx, cz, size: spec.size, segments: spec.segments, worldCenterX: centerX, worldCenterZ: centerZ, dist });
  };

  for (let dz = -rootRadius; dz <= rootRadius; dz++) {
    for (let dx = -rootRadius; dx <= rootRadius; dx++) {
      visit(lodSpecs.length - 1, rootCx + dx, rootCz + dz);
    }
  }
  leaves.sort((a, b) => a.dist - b.dist);
  return leaves;
}

const BIOME_PALETTE = Object.freeze({
  coral_sand: [0.68, 0.62, 0.50],
  kelp_rock: [0.24, 0.42, 0.36],
  wreck_silt: [0.30, 0.35, 0.39],
  basalt_cliff: [0.17, 0.21, 0.28],
  vent_obsidian: [0.11, 0.13, 0.18],
  vent_sulfur: [0.46, 0.32, 0.16],
});

function lerp3(a, b, t, out) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

export function computeBiomeVertexColor(depthM, slope, wx, wz, out) {
  const c = out;
  if (depthM < 55) lerp3(BIOME_PALETTE.coral_sand, BIOME_PALETTE.kelp_rock, smoothstep(30, 58, depthM), c);
  else if (depthM < 140) lerp3(BIOME_PALETTE.kelp_rock, BIOME_PALETTE.wreck_silt, smoothstep(95, 145, depthM), c);
  else if (depthM < 265) lerp3(BIOME_PALETTE.wreck_silt, BIOME_PALETTE.basalt_cliff, smoothstep(195, 265, depthM), c);
  else {
    lerp3(BIOME_PALETTE.basalt_cliff, BIOME_PALETTE.vent_obsidian, smoothstep(350, 460, depthM), c);
    if (depthM > 410) {
      const sulfur = smoothstep(0.62, 0.92, Math.abs(Math.sin(wx * 0.045) * Math.cos(wz * 0.045))) * smoothstep(410, 520, depthM);
      lerp3(c, BIOME_PALETTE.vent_sulfur, sulfur * 0.38, c);
    }
  }
  lerp3(c, BIOME_PALETTE.basalt_cliff, smoothstep(0.18, 0.56, slope) * 0.72, c);
  const macro = 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(wx * 0.023 + wz * 0.019));
  c[0] = clamp(c[0] * macro, 0.04, 0.88);
  c[1] = clamp(c[1] * macro, 0.04, 0.88);
  c[2] = clamp(c[2] * macro, 0.04, 0.88);
}

export function pickScatterVariantIndex(biomeId, slope, hRoll) {
  if (biomeId === 'coral_shelf') {
    if (slope > 0.24) return hRoll < 0.55 ? 0 : 1;
    if (hRoll < 0.44) return 1;
    return hRoll < 0.74 ? 0 : 3;
  }
  if (biomeId === 'kelp_forest') {
    if (slope > 0.26) return hRoll < 0.5 ? 2 : 0;
    if (hRoll < 0.38) return 0;
    if (hRoll < 0.68) return 3;
    return hRoll < 0.88 ? 1 : 2;
  }
  if (biomeId === 'sunken_wreck') return hRoll < 0.48 ? 2 : hRoll < 0.80 ? 0 : 3;
  if (biomeId === 'basalt_canyon') return hRoll < 0.68 ? 2 : 0;
  return hRoll < 0.72 ? 2 : hRoll < 0.90 ? 0 : 3;
}

export function appendChunkSkirts(positions, normals, uvs, colors, indices, seg, stride, topVertCount, skirtDepth, uvScale, startIPtr) {
  let iPtr = startIPtr;
  const copySkirtVert = (srcIdx, dstIdx) => {
    const s3 = srcIdx * 3, d3 = dstIdx * 3, s2 = srcIdx * 2, d2 = dstIdx * 2;
    positions[d3] = positions[s3]; positions[d3 + 1] = positions[s3 + 1] - skirtDepth; positions[d3 + 2] = positions[s3 + 2];
    normals[d3] = normals[s3]; normals[d3 + 1] = normals[s3 + 1]; normals[d3 + 2] = normals[s3 + 2];
    uvs[d2] = uvs[s2]; uvs[d2 + 1] = uvs[s2 + 1] + skirtDepth * uvScale;
    colors[d3] = colors[s3] * 0.85; colors[d3 + 1] = colors[s3 + 1] * 0.85; colors[d3 + 2] = colors[s3 + 2] * 0.85;
  };
  let skirtBase = topVertCount;
  // North edge
  for (let rx = 0; rx <= seg; rx++) copySkirtVert(rx, skirtBase + rx);
  for (let rx = 0; rx < seg; rx++) {
    const t0 = rx, t1 = rx + 1, b0 = skirtBase + rx, b1 = skirtBase + rx + 1;
    indices[iPtr++] = t0; indices[iPtr++] = t1; indices[iPtr++] = b0;
    indices[iPtr++] = t1; indices[iPtr++] = b1; indices[iPtr++] = b0;
  }
  skirtBase += stride;
  // South edge
  const southRow = seg * stride;
  for (let rx = 0; rx <= seg; rx++) copySkirtVert(southRow + rx, skirtBase + rx);
  for (let rx = 0; rx < seg; rx++) {
    const t0 = southRow + rx, t1 = southRow + rx + 1, b0 = skirtBase + rx, b1 = skirtBase + rx + 1;
    indices[iPtr++] = t0; indices[iPtr++] = b0; indices[iPtr++] = t1;
    indices[iPtr++] = t1; indices[iPtr++] = b0; indices[iPtr++] = b1;
  }
  skirtBase += stride;
  // West edge
  for (let rz = 0; rz <= seg; rz++) copySkirtVert(rz * stride, skirtBase + rz);
  for (let rz = 0; rz < seg; rz++) {
    const t0 = rz * stride, t1 = (rz + 1) * stride, b0 = skirtBase + rz, b1 = skirtBase + rz + 1;
    indices[iPtr++] = t0; indices[iPtr++] = b0; indices[iPtr++] = t1;
    indices[iPtr++] = t1; indices[iPtr++] = b0; indices[iPtr++] = b1;
  }
  skirtBase += stride;
  // East edge
  for (let rz = 0; rz <= seg; rz++) copySkirtVert(rz * stride + seg, skirtBase + rz);
  for (let rz = 0; rz < seg; rz++) {
    const t0 = rz * stride + seg, t1 = (rz + 1) * stride + seg, b0 = skirtBase + rz, b1 = skirtBase + rz + 1;
    indices[iPtr++] = t0; indices[iPtr++] = t1; indices[iPtr++] = b0;
    indices[iPtr++] = t1; indices[iPtr++] = b1; indices[iPtr++] = b0;
  }
}
