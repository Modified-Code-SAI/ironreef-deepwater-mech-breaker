// Ironreef: Custom Indexed BufferGeometry Flora Kit & Quality Scatter Tiers.
// Fauna geometries live in `./ocean_fauna_geometries.mjs` and fallback textures in `./ocean_flora_textures.mjs`.

import {
  buildIndexedBufferGeometry,
  clamp,
  createMedusaJellyfishGeometry,
  createSculptedReefFishGeometry,
  smoothstep,
} from './ocean_fauna_geometries.mjs';
import {
  createDeepFloraFallbackTexture,
  createKelpFrondFallbackTexture,
  createMedusaJellyfishFallbackTexture,
  createReefFishFallbackTexture,
  createSeaFanFallbackTexture,
  createSeagrassFallbackTexture,
} from './ocean_flora_textures.mjs';

let _THREE = null;
try { _THREE = await import('three'); } catch (_) { _THREE = null; }

export {
  createDeepFloraFallbackTexture,
  createKelpFrondFallbackTexture,
  createMedusaJellyfishFallbackTexture,
  createMedusaJellyfishGeometry,
  createReefFishFallbackTexture,
  createSculptedReefFishGeometry,
  createSeaFanFallbackTexture,
  createSeagrassFallbackTexture,
};

export const QUALITY_SCATTER_TIERS = Object.freeze({
  ultra: Object.freeze({
    floraMult: 0.88, rockMult: 0.24, fishCount: 220, jellyCount: 34, lod1Scatter: true,
    rockCullDistM: 105, floraCullDistM: 185, landmarkCullDistM: 245, sectorRadius: 2, shadowLandmarks: true, terrainLodProfile: 'desktop',
  }),
  high: Object.freeze({
    floraMult: 0.62, rockMult: 0.16, fishCount: 150, jellyCount: 24, lod1Scatter: true,
    rockCullDistM: 50, floraCullDistM: 104, landmarkCullDistM: 68, sectorRadius: 2, shadowLandmarks: false, terrainLodProfile: 'desktop',
  }),
  auto: Object.freeze({
    floraMult: 0.62, rockMult: 0.16, fishCount: 150, jellyCount: 24, lod1Scatter: true,
    rockCullDistM: 50, floraCullDistM: 104, landmarkCullDistM: 68, sectorRadius: 2, shadowLandmarks: false, terrainLodProfile: 'desktop',
  }),
  balanced: Object.freeze({
    floraMult: 0.44, rockMult: 0.09, fishCount: 104, jellyCount: 16, lod1Scatter: false,
    rockCullDistM: 50, floraCullDistM: 104, landmarkCullDistM: 92, sectorRadius: 1, shadowLandmarks: false, terrainLodProfile: 'balanced',
  }),
});

export function createGiantKelpRibbonGeometry(threeLib = _THREE) {
  const positions = [], normals = [], uvs = [], indices = [];
  const sampleSpine = (ty) => {
    const canopyArch = smoothstep(0.68, 1.0, ty), canopyArch2 = canopyArch * canopyArch;
    const x = Math.sin(ty * 2.15 + 0.35) * 0.28 * ty + canopyArch2 * 1.15;
    const z = Math.cos(ty * 1.75 - 0.25) * 0.24 * ty + canopyArch2 * 0.55;
    const y = ty <= 0.0 ? 0.0 : clamp(ty - canopyArch2 * 0.05, 0.0, 1.0);
    return { x, y, z, canopyArch };
  };

  const stipeSegY = 16, stipeAngles = [0.2, 0.2 + Math.PI * 0.5];
  for (let sa = 0; sa < stipeAngles.length; sa++) {
    const baseAng = stipeAngles[sa], baseVert = positions.length / 3;
    for (let iy = 0; iy <= stipeSegY; iy++) {
      const ty = iy / stipeSegY, sp = sampleSpine(ty), halfW = 0.14 * (1.0 - ty * 0.45);
      const ang = baseAng + ty * 0.9, rx = Math.cos(ang), rz = Math.sin(ang);
      const nx = -rz * 0.45, ny = 0.85, nz = rx * 0.45, nLen = Math.hypot(nx, ny, nz) || 1.0;
      const vCoord = iy === 0 ? 0.0 : 0.04 + ty * 0.86;
      positions.push(sp.x - rx * halfW, sp.y, sp.z - rz * halfW); normals.push(nx / nLen, ny / nLen, nz / nLen); uvs.push(0.44, vCoord);
      positions.push(sp.x + rx * halfW, sp.y, sp.z + rz * halfW); normals.push(nx / nLen, ny / nLen, nz / nLen); uvs.push(0.56, vCoord);
    }
    for (let iy = 0; iy < stipeSegY; iy++) {
      const a = baseVert + iy * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const frondTiers = [
    { y0: 0.04, y1: 0.28, halfW: 1.18, reach: 0.95, az: 0.35, isCrown: false },
    { y0: 0.18, y1: 0.43, halfW: 1.32, reach: 1.15, az: 2.75, isCrown: false },
    { y0: 0.33, y1: 0.58, halfW: 1.40, reach: 1.28, az: 5.15, isCrown: false },
    { y0: 0.48, y1: 0.73, halfW: 1.46, reach: 1.42, az: 1.27, isCrown: false },
    { y0: 0.62, y1: 0.87, halfW: 1.52, reach: 1.65, az: 3.67, isCrown: false },
    { y0: 0.73, y1: 1.00, halfW: 1.65, reach: 2.35, az: 0.55, isCrown: true },
    { y0: 0.76, y1: 1.00, halfW: 1.58, reach: 2.25, az: 3.45, isCrown: true },
  ];
  const cardSegX = 2, cardSegY = 6;
  for (let t = 0; t < frondTiers.length; t++) {
    const tier = frondTiers[t], dirX = Math.cos(tier.az), dirZ = Math.sin(tier.az), sideX = -dirZ, sideZ = dirX;
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= cardSegY; iy++) {
      const ly = iy / cardSegY, ty = tier.y0 + (tier.y1 - tier.y0) * ly, sp = sampleSpine(ty);
      const archCurve = ly * ly * tier.reach + ly * 0.25;
      const crownDroop = tier.isCrown ? smoothstep(0.6, 1.0, ly) * 0.055 : 0.0;
      const y = clamp(ty - crownDroop, 0.02, 1.0), cx = sp.x + dirX * archCurve, cz = sp.z + dirZ * archCurve;
      const halfW = tier.halfW * (0.72 + 0.36 * Math.sin(ly * Math.PI * 0.88));
      const vCoord = tier.isCrown && iy === cardSegY ? 1.0 : 0.025 + ly * 0.955;
      for (let ix = 0; ix <= cardSegX; ix++) {
        const u = ix / cardSegX, s = u * 2.0 - 1.0;
        const cup = (1.0 - s * s) * 0.22 * (0.35 + 0.65 * ly);
        const snx = cx * 0.36 + sideX * (s * 0.28) + dirX * (0.20 + 0.14 * ly);
        const sny = 0.72 + 0.24 * ly, snz = cz * 0.36 + sideZ * (s * 0.28) + dirZ * (0.20 + 0.14 * ly);
        const nLen = Math.hypot(snx, sny, snz) || 1.0;
        positions.push(cx + sideX * (s * halfW) + dirX * cup, y, cz + sideZ * (s * halfW) + dirZ * cup);
        normals.push(snx / nLen, sny / nLen, snz / nLen);
        uvs.push(u, vCoord);
      }
    }
    const rowStride = cardSegX + 1;
    for (let iy = 0; iy < cardSegY; iy++) {
      for (let ix = 0; ix < cardSegX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        indices.push(a, a + 1, a + rowStride, a + 1, a + rowStride + 1, a + rowStride);
      }
    }
  }
  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

export function createSeagrassTuftGeometry(threeLib = _THREE) {
  const cardAngles = [0.0, Math.PI / 3, (2 * Math.PI) / 3], segX = 2, segY = 3;
  const positions = [], normals = [], uvs = [], indices = [];
  for (let c = 0; c < cardAngles.length; c++) {
    const ang = cardAngles[c] + 0.14, cosA = Math.cos(ang), sinA = Math.sin(ang);
    const cupSign = c % 2 === 0 ? 1 : -1, heightScale = 0.94 + (c % 3) * 0.06, baseVert = positions.length / 3;
    for (let iy = 0; iy <= segY; iy++) {
      const ty = iy / segY, halfW = 0.56 + Math.sin(ty * Math.PI * 0.72) * 0.34;
      const yBase = iy === 0 ? 0.0 : ty * heightScale, swayArch = ty * ty * 0.16 * cupSign;
      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX, s = u * 2.0 - 1.0, localX = s * halfW;
        const localZ = swayArch + (1.0 - s * s) * 0.11 * cupSign * smoothstep(0.05, 0.85, ty);
        const y = iy === 0 ? 0.0 : Math.max(0.0, yBase - s * s * ty * 0.06);
        const perpX = -sinA * cupSign, perpZ = cosA * cupSign;
        const nx = (perpX - cosA * s * 0.25) * 0.18, ny = 0.96, nz = (perpZ - sinA * s * 0.25) * 0.18;
        const nLen = Math.hypot(nx, ny, nz) || 1.0;
        positions.push(localX * cosA - localZ * sinA, y, localX * sinA + localZ * cosA);
        normals.push(nx / nLen, ny / nLen, nz / nLen);
        uvs.push(u, ty);
      }
    }
    const rowStride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        indices.push(a, a + 1, a + rowStride, a + 1, a + rowStride + 1, a + rowStride);
      }
    }
  }
  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

export function createSeaFanGeometry(threeLib = _THREE) {
  const crossRad = (35 * Math.PI) / 180, fanAngles = [-crossRad * 0.5, crossRad * 0.5], segX = 2, segY = 3;
  const positions = [], normals = [], uvs = [], indices = [];
  for (let f = 0; f < fanAngles.length; f++) {
    const ang = fanAngles[f], cosA = Math.cos(ang), sinA = Math.sin(ang), cupSign = f === 0 ? 1 : -1;
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY, widthAtV = 0.38 + Math.sin(v * Math.PI * 0.78) * 1.12;
      const archLift = Math.sin(v * Math.PI * 0.54) * 1.28, forwardLean = v * v * 0.22 * cupSign;
      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX, s = u * 2.0 - 1.0, localX = s * widthAtV * 0.5;
        const localZ = forwardLean + (1.0 - s * s) * 0.16 * cupSign * smoothstep(0.05, 0.7, v);
        const y = iy === 0 ? 0.0 : Math.max(0.0, archLift - s * s * 0.14 * v);
        const lnx = -s * 0.32 * cupSign, lny = 0.24 + v * 0.25, lnz = 0.92 * cupSign;
        const nx = lnx * cosA - lnz * sinA, nz = lnx * sinA + lnz * cosA, nLen = Math.hypot(nx, lny, nz) || 1.0;
        positions.push(localX * cosA - localZ * sinA, y, localX * sinA + localZ * cosA);
        normals.push(nx / nLen, lny / nLen, nz / nLen);
        uvs.push(u, v);
      }
    }
    const rowStride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        indices.push(a, a + 1, a + rowStride, a + 1, a + rowStride + 1, a + rowStride);
      }
    }
  }
  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}
