// Ironreef: ES Module Web Worker for Indexed Seabed Terrain Chunks + 4m Vertical Seam Skirts.
// Imports deterministic bathymetry from `../sim/world_gen.mjs` and layout helpers from `./ocean_chunk_layout.mjs`.

import { sampleOceanWorld, sampleSeabedHeight } from '../sim/world_gen.mjs';
import { clamp, hash2i, smoothstep } from '../sim/prng.mjs';
import {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  SCATTER_GLB_PATHS,
  SCATTER_VARIANT_KEYS,
  TERRAIN_LOD_PROFILES,
  appendChunkSkirts,
  computeBiomeVertexColor,
  computeDesiredChunkList,
  getLodSpecsForQualityTier,
  pickScatterVariantIndex,
} from './ocean_chunk_layout.mjs';

export {
  OCEAN_LOD_SPECS,
  PROP_GLB_PATHS,
  SCATTER_GLB_PATHS,
  SCATTER_VARIANT_KEYS,
  TERRAIN_LOD_PROFILES,
  computeDesiredChunkList,
  getLodSpecsForQualityTier,
};

export function buildChunkGeometryData({
  key,
  cx = 0,
  cz = 0,
  size = 64,
  segments = 36,
  lod = 0,
  seed = 1337,
  skirtDepth = 4.0,
} = {}) {
  const seg = Math.max(4, Math.floor(segments));
  const stride = seg + 1;
  const topVertCount = stride * stride;
  const totalVerts = topVertCount + stride * 4;
  const totalIndices = seg * seg * 6 + seg * 4 * 6;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  const worldCenterX = (cx + 0.5) * size;
  const worldCenterZ = (cz + 0.5) * size;
  const half = size * 0.5;
  const cellSize = size / seg;
  const uvScale = 0.0625;
  const rgbTmp = [0, 0, 0];
  let minY = Infinity, maxY = -Infinity;

  const kelpSamples = [], seagrassSamples = [], seaFanSamples = [], rockScatterSamples = [];
  const maxKelp = lod === 0 ? 42 : 20;
  const maxSeagrass = lod === 0 ? 110 : 40;
  const maxSeaFan = lod === 0 ? 52 : 22;
  const maxRocks = lod === 0 ? 22 : 10;

  let vIdx = 0;
  for (let rz = 0; rz <= seg; rz++) {
    const lz = -half + (rz / seg) * size;
    const wz = worldCenterZ + lz;
    for (let rx = 0; rx <= seg; rx++) {
      const lx = -half + (rx / seg) * size;
      const wx = worldCenterX + lx;
      const sample = sampleOceanWorld(wx, wz, seed);
      const y = sample.seabedY;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const p3 = vIdx * 3, p2 = vIdx * 2;
      positions[p3] = lx; positions[p3 + 1] = y; positions[p3 + 2] = lz;
      normals[p3] = sample.normal[0]; normals[p3 + 1] = sample.normal[1]; normals[p3 + 2] = sample.normal[2];
      uvs[p2] = wx * uvScale; uvs[p2 + 1] = wz * uvScale;
      computeBiomeVertexColor(sample.depthM, sample.slope, wx, wz, rgbTmp);
      colors[p3] = rgbTmp[0]; colors[p3 + 1] = rgbTmp[1]; colors[p3 + 2] = rgbTmp[2];

      if (lod <= 1 && rx > 0 && rx < seg && rz > 0 && rz < seg) {
        const gix = cx * 64 + rx, giz = cz * 64 + rz;
        const spawnDist = Math.min(Math.hypot(wx, wz), Math.hypot(wx - 15.0, wz));
        const spawnFrameBoost = (spawnDist > 16.0 && spawnDist < 78.0 && wz < 12.0) ? 1.45 : 1.0;

        if (
          spawnDist > 12.5 && sample.depthM >= 20.0 && sample.depthM <= 150.0 &&
          (sample.kelpDensity > 0.16 || (spawnFrameBoost > 1.0 && sample.depthM >= 21.0))
        ) {
          const hk = hash2i(gix, giz, seed + 9901);
          const effKelpDens = Math.max(sample.kelpDensity, spawnFrameBoost > 1.0 ? 0.34 : 0.0);
          if (hk < effKelpDens * (lod === 0 ? 0.076 : 0.078) * spawnFrameBoost) {
            const jx = (hash2i(gix, giz, seed + 9923) - 0.5) * cellSize * 0.82;
            const jz = (hash2i(gix, giz, seed + 9949) - 0.5) * cellSize * 0.82;
            const plx = clamp(lx + jx, -half + 1.0, half - 1.0);
            const plz = clamp(lz + jz, -half + 1.0, half - 1.0);
            const py = sampleSeabedHeight(worldCenterX + plx, worldCenterZ + plz, seed);
            const heightM = Math.min(13.5 + ((hk * 73.13) % 1.0) * 14.5, Math.max(6.5, -py - 5.5));
            kelpSamples.push(plx, py - 0.35, plz, heightM, ((hk * 419.71) % 1.0) * Math.PI * 2);
          }
        }

        if (sample.seagrassDensity > 0.16) {
          const hg = hash2i(gix, giz, seed + 11411);
          if (hg < sample.seagrassDensity * (lod === 0 ? 0.26 : 0.16)) {
            const jx = (hash2i(gix, giz, seed + 11437) - 0.5) * cellSize * 0.88;
            const jz = (hash2i(gix, giz, seed + 11471) - 0.5) * cellSize * 0.88;
            const plx = clamp(lx + jx, -half + 0.6, half - 0.6);
            const plz = clamp(lz + jz, -half + 0.6, half - 0.6);
            const py = sampleSeabedHeight(worldCenterX + plx, worldCenterZ + plz, seed);
            seagrassSamples.push(plx, py - 0.08, plz, 0.80 + ((hg * 137.41) % 1.0) * 0.95, ((hg * 521.17) % 1.0) * Math.PI * 2);
          }
        }

        {
          const isDeep = sample.deepFloraDensity > sample.seaFanDensity;
          const fanDens = isDeep ? sample.deepFloraDensity : sample.seaFanDensity;
          const deepPocket = isDeep
            ? smoothstep(0.54, 0.84, 0.5 + 0.5 * Math.sin(wx * 0.068 + 0.7) * Math.cos(wz * 0.064 - 0.4))
            : 1.0;
          if (fanDens > 0.18 && (!isDeep || deepPocket > 0.25)) {
            const hf = hash2i(gix, giz, seed + 13109);
            if (hf < fanDens * (lod === 0 ? 0.105 : 0.085) * (isDeep ? deepPocket * 1.18 : spawnFrameBoost)) {
              const jx = (hash2i(gix, giz, seed + 13147) - 0.5) * cellSize * 0.84;
              const jz = (hash2i(gix, giz, seed + 13183) - 0.5) * cellSize * 0.84;
              const plx = clamp(lx + jx, -half + 0.8, half - 0.8);
              const plz = clamp(lz + jz, -half + 0.8, half - 0.8);
              const py = sampleSeabedHeight(worldCenterX + plx, worldCenterZ + plz, seed);
              const scaleM = isDeep ? 1.05 + ((hf * 97.31) % 1.0) * 1.45 : 0.85 + ((hf * 97.31) % 1.0) * 1.35;
              seaFanSamples.push(plx, py - 0.10, plz, scaleM, ((hf * 613.89) % 1.0) * Math.PI * 2, isDeep ? 1.0 : 0.0);
            }
          }
        }

        if (sample.rockDensity > 0.16 && sample.normal[1] >= 0.48 && spawnDist > 14.5) {
          const hr = hash2i(gix, giz, seed + 15217);
          if (hr < sample.rockDensity * (lod === 0 ? 0.056 : 0.036) * (spawnDist < 76.0 ? 1.24 : 1.0)) {
            const jx = (hash2i(gix, giz, seed + 15259) - 0.5) * cellSize * 0.86;
            const jz = (hash2i(gix, giz, seed + 15289) - 0.5) * cellSize * 0.86;
            const plx = clamp(lx + jx, -half + 1.2, half - 1.2);
            const plz = clamp(lz + jz, -half + 1.2, half - 1.2);
            const scale = 0.72 + ((hr * 181.27) % 1.0) * 1.55;
            const approxR = Math.max(0.8, 1.35 * scale);
            const wxS = worldCenterX + plx, wzS = worldCenterZ + plz;
            const pyC = sampleSeabedHeight(wxS, wzS, seed);
            const pyMin = Math.min(
              pyC,
              sampleSeabedHeight(wxS + approxR, wzS, seed),
              sampleSeabedHeight(wxS - approxR, wzS, seed),
              sampleSeabedHeight(wxS, wzS + approxR, seed),
              sampleSeabedHeight(wxS, wzS - approxR, seed)
            );
            const slopeSink = 0.34 + (pyC - pyMin) * 0.45 + sample.slope * approxR * 0.85;
            const tiltSign = hash2i(gix, giz, seed + 15313) < 0.5 ? -1 : 1;
            const tiltX = clamp(sample.slope * 0.48 + ((hr * 29.7) % 1.0) * 0.12, 0.0, 0.34) * tiltSign;
            const variantIdx = pickScatterVariantIndex(sample.biomeId, sample.slope, hash2i(gix, giz, seed + 15349));
            rockScatterSamples.push(plx, Math.min(pyC, pyMin) - slopeSink * 0.35 - 0.25, plz, scale, ((hr * 733.53) % 1.0) * Math.PI * 2, tiltX, variantIdx);
          }
        }
      }
      vIdx++;
    }
  }

  let iPtr = 0;
  for (let rz = 0; rz < seg; rz++) {
    for (let rx = 0; rx < seg; rx++) {
      const a = rz * stride + rx, b = (rz + 1) * stride + rx, c = rz * stride + rx + 1, d = (rz + 1) * stride + rx + 1;
      indices[iPtr++] = a; indices[iPtr++] = b; indices[iPtr++] = c;
      indices[iPtr++] = b; indices[iPtr++] = d; indices[iPtr++] = c;
    }
  }
  appendChunkSkirts(positions, normals, uvs, colors, indices, seg, stride, topVertCount, skirtDepth, uvScale, iPtr);

  const capSamples = (arr, strideN, maxCount) => {
    const count = Math.floor(arr.length / strideN);
    if (count <= maxCount) return new Float32Array(arr);
    const out = new Float32Array(maxCount * strideN);
    for (let i = 0; i < maxCount; i++) {
      const src = Math.floor((i * count) / maxCount) * strideN;
      const dst = i * strideN;
      for (let k = 0; k < strideN; k++) out[dst + k] = arr[src + k];
    }
    return out;
  };

  return {
    key, cx, cz, lod, size, segments: seg, skirtDepth, worldCenterX, worldCenterZ,
    minY: minY - skirtDepth, maxY,
    positions, normals, uvs, colors, indices,
    kelpTransforms: capSamples(kelpSamples, 5, maxKelp),
    seagrassTransforms: capSamples(seagrassSamples, 5, maxSeagrass),
    seaFanTransforms: capSamples(seaFanSamples, 6, maxSeaFan),
    rockScatterTransforms: capSamples(rockScatterSamples, 7, maxRocks),
  };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  self.onmessage = (event) => {
    const req = event.data;
    if (!req || req.type !== 'build_chunk') return;
    try {
      const result = buildChunkGeometryData(req);
      self.postMessage({ type: 'chunk_ready', ...result }, [
        result.positions.buffer, result.normals.buffer, result.uvs.buffer, result.colors.buffer, result.indices.buffer,
        result.kelpTransforms.buffer, result.seagrassTransforms.buffer, result.seaFanTransforms.buffer, result.rockScatterTransforms.buffer,
      ]);
    } catch (err) {
      self.postMessage({ type: 'chunk_error', key: req.key, error: String(err?.message || err) });
    }
  };
}
