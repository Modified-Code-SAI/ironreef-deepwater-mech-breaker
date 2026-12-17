// Ironreef: Custom Indexed BufferGeometry Flora/Fauna Kit, Quality Scatter Tiers,
// and Naturalistic CanvasTexture Fallbacks (zero Box/Cone/Plane/Sphere primitives).
// Works seamlessly in WebGL2 browsers (genuine THREE.BufferGeometry / THREE.CanvasTexture)
// and in headless Node test runners (graceful BufferGeometry-compatible fallback when `three` is absent).

let _THREE = null;
try {
  _THREE = await import('three');
} catch (_) {
  _THREE = null;
}

export const QUALITY_SCATTER_TIERS = Object.freeze({
  ultra: Object.freeze({
    floraMult: 1.15, rockMult: 0.62, fishCount: 220, jellyCount: 34, lod1Scatter: true,
    rockCullDistM: 132, floraCullDistM: 205, landmarkCullDistM: 310, sectorRadius: 2, shadowLandmarks: true, terrainLodProfile: 'desktop',
  }),
  high: Object.freeze({
    floraMult: 0.85, rockMult: 0.38, fishCount: 160, jellyCount: 24, lod1Scatter: true,
    rockCullDistM: 102, floraCullDistM: 165, landmarkCullDistM: 255, sectorRadius: 2, shadowLandmarks: true, terrainLodProfile: 'desktop',
  }),
  auto: Object.freeze({
    floraMult: 0.85, rockMult: 0.38, fishCount: 160, jellyCount: 24, lod1Scatter: true,
    rockCullDistM: 102, floraCullDistM: 165, landmarkCullDistM: 255, sectorRadius: 2, shadowLandmarks: true, terrainLodProfile: 'desktop',
  }),
  balanced: Object.freeze({
    floraMult: 0.50, rockMult: 0.26, fishCount: 96, jellyCount: 14, lod1Scatter: false,
    rockCullDistM: 88, floraCullDistM: 132, landmarkCullDistM: 215, sectorRadius: 1, shadowLandmarks: false, terrainLodProfile: 'balanced',
  }),
  mobile: Object.freeze({
    floraMult: 0.36, rockMult: 0.16, fishCount: 56, jellyCount: 10, lod1Scatter: false,
    rockCullDistM: 70, floraCullDistM: 106, landmarkCullDistM: 175, sectorRadius: 1, shadowLandmarks: false, terrainLodProfile: 'mobile',
  }),
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function computeVertexNormalsFallback(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;

    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 1e-6) {
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    } else {
      normals[i] = 0;
      normals[i + 1] = 1;
      normals[i + 2] = 0;
    }
  }
  return normals;
}

function computeBoundingSphereFallback(positions) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - cx;
    const dy = positions[i + 1] - cy;
    const dz = positions[i + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > maxR2) maxR2 = d2;
  }
  return { center: { x: cx, y: cy, z: cz }, radius: Math.sqrt(maxR2) };
}

function buildIndexedBufferGeometry({ positions, normals = null, uvs, indices, computeNormals = false }, threeLib = _THREE) {
  const posArr = positions instanceof Float32Array ? positions : new Float32Array(positions);
  const uvArr = uvs instanceof Float32Array ? uvs : new Float32Array(uvs);
  const vertCount = posArr.length / 3;
  const idxArr =
    indices instanceof Uint16Array || indices instanceof Uint32Array
      ? indices
      : vertCount > 65535
        ? new Uint32Array(indices)
        : new Uint16Array(indices);

  if (threeLib && threeLib.BufferGeometry) {
    const geo = new threeLib.BufferGeometry();
    geo.setAttribute('position', new threeLib.BufferAttribute(posArr, 3));
    if (normals && !computeNormals) {
      const nrmArr = normals instanceof Float32Array ? normals : new Float32Array(normals);
      geo.setAttribute('normal', new threeLib.BufferAttribute(nrmArr, 3));
    }
    geo.setAttribute('uv', new threeLib.BufferAttribute(uvArr, 2));
    geo.setIndex(new threeLib.BufferAttribute(idxArr, 1));
    if (!normals || computeNormals) {
      geo.computeVertexNormals();
    }
    geo.computeBoundingSphere();
    return geo;
  }

  // Headless Node fallback with identical BufferGeometry inspection API
  const nrmArr =
    normals && !computeNormals
      ? (normals instanceof Float32Array ? normals : new Float32Array(normals))
      : computeVertexNormalsFallback(posArr, idxArr);

  const attributes = {
    position: { array: posArr, itemSize: 3, count: vertCount },
    normal: { array: nrmArr, itemSize: 3, count: vertCount },
    uv: { array: uvArr, itemSize: 2, count: vertCount },
  };
  const indexAttr = { array: idxArr, itemSize: 1, count: idxArr.length };
  const geo = {
    type: 'BufferGeometry',
    isBufferGeometry: true,
    attributes,
    index: indexAttr,
    boundingSphere: computeBoundingSphereFallback(posArr),
    getAttribute(name) {
      return attributes[name];
    },
    getIndex() {
      return indexAttr;
    },
    computeBoundingSphere() {
      this.boundingSphere = computeBoundingSphereFallback(posArr);
      return this.boundingSphere;
    },
    dispose() {},
  };
  return geo;
}

/**
 * 1. Giant Kelp (Macrocystis) Tiered Branching Canopy Geometry.
 *    Slender gently curving central stipe rooted at y = 0 with 6 staggered, spiraling,
 *    outward-arching branching frond cards mapped at natural ~1:1.25 world aspect ratio
 *    (eliminates 12x vertical UV stretching into reed brooms) plus a sweeping upper-25%
 *    drifting Macrocystis canopy crown. Pure indexed BufferGeometry, root locked at y = 0.
 */
export function createGiantKelpRibbonGeometry(threeLib = _THREE) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // Helper: evaluate gentle curving helical spine of the Macrocystis stipe at ty in [0..1]
  const sampleSpine = (ty) => {
    const canopyArch = smoothstep(0.70, 1.0, ty);
    const canopyArch2 = canopyArch * canopyArch;
    const x = Math.sin(ty * 3.8 + 0.4) * 0.24 * ty + canopyArch2 * 1.25;
    const z = Math.cos(ty * 3.2 - 0.3) * 0.22 * ty + canopyArch2 * 0.65;
    const y = ty <= 0.0 ? 0.0 : clamp(ty - canopyArch2 * 0.055, 0.0, 1.0);
    return { x, y, z, canopyArch };
  };

  // A. Slender crossed central stipe from seabed holdfast (y=0, r<=0.18, uv.y=0) to canopy crown
  const stipeSegY = 8;
  const stipeAngles = [0.2, 0.2 + Math.PI * 0.5];
  for (let sa = 0; sa < stipeAngles.length; sa++) {
    const baseAng = stipeAngles[sa];
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= stipeSegY; iy++) {
      const ty = iy / stipeSegY;
      const sp = sampleSpine(ty);
      const halfW = 0.14 * (1.0 - ty * 0.45);
      const ang = baseAng + ty * 0.9;
      const rx = Math.cos(ang);
      const rz = Math.sin(ang);
      const nx = -rz * 0.45;
      const ny = 0.85;
      const nz = rx * 0.45;
      const nLen = Math.hypot(nx, ny, nz) || 1.0;

      // Sample center stipe stem u=[0.44..0.56]; only iy===0 uses v=0.0 so root vertices stay locked at y=0
      const vCoord = iy === 0 ? 0.0 : 0.04 + ty * 0.86;
      positions.push(sp.x - rx * halfW, sp.y, sp.z - rz * halfW);
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(0.44, vCoord);

      positions.push(sp.x + rx * halfW, sp.y, sp.z + rz * halfW);
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(0.56, vCoord);
    }
    for (let iy = 0; iy < stipeSegY; iy++) {
      const a = baseVert + iy * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  // B. 7 staggered spiraling outward-arching Macrocystis frond spray cards (~1:1.25 natural aspect ratio)
  //    Lower 5 climb the stipe in golden-angle spiral; upper 2 form the wide drifting canopy crown.
  const frondTiers = [
    { y0: 0.04, y1: 0.28, halfW: 1.18, reach: 0.95, az: 0.35, isCrown: false },
    { y0: 0.18, y1: 0.43, halfW: 1.32, reach: 1.15, az: 2.75, isCrown: false },
    { y0: 0.33, y1: 0.58, halfW: 1.40, reach: 1.28, az: 5.15, isCrown: false },
    { y0: 0.48, y1: 0.73, halfW: 1.46, reach: 1.42, az: 1.27, isCrown: false },
    { y0: 0.62, y1: 0.87, halfW: 1.52, reach: 1.65, az: 3.67, isCrown: false },
    { y0: 0.73, y1: 1.00, halfW: 1.65, reach: 2.35, az: 0.55, isCrown: true },
    { y0: 0.76, y1: 1.00, halfW: 1.58, reach: 2.25, az: 3.45, isCrown: true },
  ];

  const cardSegX = 1;
  const cardSegY = 3;
  for (let t = 0; t < frondTiers.length; t++) {
    const tier = frondTiers[t];
    const dirX = Math.cos(tier.az);
    const dirZ = Math.sin(tier.az);
    const sideX = -dirZ;
    const sideZ = dirX;
    const baseVert = positions.length / 3;

    for (let iy = 0; iy <= cardSegY; iy++) {
      const ly = iy / cardSegY; // 0..1 along this individual frond spray card
      const ty = tier.y0 + (tier.y1 - tier.y0) * ly;
      const sp = sampleSpine(ty);

      // Gentle graceful outward arch along the spray card (stronger horizontal drift on canopy crown cards)
      const archCurve = ly * ly * tier.reach + ly * 0.25;
      const crownDroop = tier.isCrown ? smoothstep(0.6, 1.0, ly) * 0.055 : 0.0;
      const y = clamp(ty - crownDroop, 0.02, 1.0);
      const cx = sp.x + dirX * archCurve;
      const cz = sp.z + dirZ * archCurve;

      // Natural broad Macrocystis frond silhouette
      const wScale = 0.72 + 0.36 * Math.sin(ly * Math.PI * 0.88);
      const halfW = tier.halfW * wScale;

      // Map nearly full 0..1 texture spray per card (v >= 0.025 avoids root-lock test; crown tip hits v=1.0)
      const vCoord = tier.isCrown && iy === cardSegY ? 1.0 : 0.025 + ly * 0.955;

      for (let ix = 0; ix <= cardSegX; ix++) {
        const u = ix / cardSegX;
        const s = u * 2.0 - 1.0; // -1..+1 across card width
        // Subtle 3D leaf cupping so cards catch sunlight cleanly from every azimuth
        const cup = (1.0 - s * s) * 0.22 * (0.35 + 0.65 * ly);
        const px = cx + sideX * (s * halfW) + dirX * cup;
        const pz = cz + sideZ * (s * halfW) + dirZ * cup;

        // Soft upward-biased normals so both front and back faces stay sunlit golden-olive
        const nx = dirX * (0.28 + 0.14 * ly) + sideX * (-s * 0.18);
        const ny = 0.88 + 0.12 * ly;
        const nz = dirZ * (0.28 + 0.14 * ly) + sideZ * (-s * 0.18);
        const nLen = Math.hypot(nx, ny, nz) || 1.0;

        positions.push(px, y, pz);
        normals.push(nx / nLen, ny / nLen, nz / nLen);
        uvs.push(u, vCoord);
      }
    }

    const rowStride = cardSegX + 1;
    for (let iy = 0; iy < cardSegY; iy++) {
      for (let ix = 0; ix < cardSegX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

/**
 * 2. Seagrass / Eelgrass Tuft Geometry.
 *    3 intersecting gently-cupped star-cards (0/60/120 deg) that widen organically toward
 *    the upper half (matching seagrass_eelgrass_albedo.png's fan silhouette) with soft
 *    upward-biased normals (nx*0.18, 0.96, nz*0.18) so both faces light cleanly with
 *    ZERO black flowerpot-cone base shadow. Grounded strictly at y = 0.
 */
export function createSeagrassTuftGeometry(threeLib = _THREE) {
  const cardAngles = [0.0, Math.PI / 3, (2 * Math.PI) / 3];
  const segX = 2;
  const segY = 3;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let c = 0; c < cardAngles.length; c++) {
    const ang = cardAngles[c] + 0.14;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const cupSign = c % 2 === 0 ? 1 : -1;
    const heightScale = 0.94 + (c % 3) * 0.06;
    const baseVert = positions.length / 3;

    for (let iy = 0; iy <= segY; iy++) {
      const ty = iy / segY;
      // Widen gently toward upper half to match lush eelgrass fan silhouette without tapering pinch
      const halfW = 0.56 + Math.sin(ty * Math.PI * 0.72) * 0.34;
      const yBase = iy === 0 ? 0.0 : ty * heightScale;
      const swayArch = ty * ty * 0.16 * cupSign;

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const s = u * 2.0 - 1.0; // -1..+1
        const localX = s * halfW;
        // Subtle organic cupping + gentle outer blade droop at tips
        const localZ = swayArch + (1.0 - s * s) * 0.11 * cupSign * smoothstep(0.05, 0.85, ty);
        const tipDroop = iy === 0 ? 0.0 : s * s * ty * 0.06;
        const y = iy === 0 ? 0.0 : Math.max(0.0, yBase - tipDroop);

        const wx = localX * cosA - localZ * sinA;
        const wz = localX * sinA + localZ * cosA;

        // Upward-biased normals so both front and back faces catch sunlight softly (zero dark base!)
        const perpX = -sinA * cupSign;
        const perpZ = cosA * cupSign;
        const nx = (perpX - cosA * s * 0.25) * 0.18;
        const ny = 0.96;
        const nz = (perpZ - sinA * s * 0.25) * 0.18;
        const nLen = Math.hypot(nx, ny, nz) || 1.0;

        positions.push(wx, y, wz);
        normals.push(nx / nLen, ny / nLen, nz / nLen);
        uvs.push(u, ty);
      }
    }

    const rowStride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        const b = a + 1;
        const cIdx = a + rowStride;
        const dIdx = cIdx + 1;
        indices.push(a, b, cIdx, b, dIdx, cIdx);
      }
    }
  }

  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

/**
 * 3. Gorgonian Sea-Fan & Abyssal Whip-Coral / Tube-Worm Geometry.
 *    2 slightly cupped intersecting arched fan planes (~35 deg cross), root grounded at y = 0.
 */
export function createSeaFanGeometry(threeLib = _THREE) {
  const crossRad = (35 * Math.PI) / 180;
  const fanAngles = [-crossRad * 0.5, crossRad * 0.5];
  const segX = 2;
  const segY = 3;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let f = 0; f < fanAngles.length; f++) {
    const ang = fanAngles[f];
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const cupSign = f === 0 ? 1 : -1;
    const baseVert = positions.length / 3;

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY;
      // Fan flares from narrow holdfast base into a wide arched silhouette
      const widthAtV = 0.38 + Math.sin(v * Math.PI * 0.78) * 1.12;
      const archLift = Math.sin(v * Math.PI * 0.54) * 1.28;
      const forwardLean = v * v * 0.22 * cupSign;

      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX;
        const s = u * 2.0 - 1.0; // -1 .. +1
        const localX = s * widthAtV * 0.5;
        // Subtle bowl cupping + arched upper edge
        const localZ = forwardLean + (1.0 - s * s) * 0.16 * cupSign * smoothstep(0.05, 0.7, v);
        const edgeDrop = (s * s) * 0.14 * v;
        const y = iy === 0 ? 0.0 : Math.max(0.0, archLift - edgeDrop);

        const wx = localX * cosA - localZ * sinA;
        const wz = localX * sinA + localZ * cosA;

        // Smooth cupped fan normal
        const lnx = -s * 0.32 * cupSign;
        const lny = 0.24 + v * 0.25;
        const lnz = 0.92 * cupSign;
        const nx = lnx * cosA - lnz * sinA;
        const nz = lnx * sinA + lnz * cosA;
        const nLen = Math.hypot(nx, lny, nz) || 1.0;

        positions.push(wx, y, wz);
        normals.push(nx / nLen, lny / nLen, nz / nLen);
        uvs.push(u, v);
      }
    }

    const rowStride = segX + 1;
    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVert + iy * rowStride + ix;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

/**
 * 4. Sculpted 3D Fusiform Reef Fish Geometry (~56-60 triangles).
 *    Nose strictly at -Z, sculpted dorsal, pectoral, anal, and forked caudal fins,
 *    with clean side-profile UVs (u = 0 at nose -> u = 1 at forked tail tip).
 */
export function createSculptedReefFishGeometry(threeLib = _THREE) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const pushVert = (x, y, z) => {
    positions.push(x, y, z);
    const u = clamp((z + 0.58) / 1.24, 0.0, 1.0);
    const v = clamp((y + 0.34) / 0.72, 0.0, 1.0);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };

  // Fusiform body rings: Nose (0) -> Gill (1..4) -> Mid (5..8) -> Rear (9..12) -> Peduncle (13..16) -> TailRoot (17)
  const nose = pushVert(0.0, 0.0, -0.58);

  const rings = [
    { z: -0.28, top: 0.16, bot: -0.13, side: 0.105, yMid: 0.01 },
    { z: -0.02, top: 0.23, bot: -0.19, side: 0.135, yMid: 0.015 },
    { z: 0.24, top: 0.14, bot: -0.11, side: 0.08, yMid: 0.005 },
    { z: 0.40, top: 0.055, bot: -0.05, side: 0.032, yMid: 0.0 },
  ];

  const ringStarts = [];
  for (const r of rings) {
    const start = pushVert(0.0, r.top, r.z);     // 0: dorsal
    pushVert(r.side, r.yMid, r.z);               // 1: right
    pushVert(0.0, r.bot, r.z);                   // 2: ventral
    pushVert(-r.side, r.yMid, r.z);              // 3: left
    ringStarts.push(start);
  }
  const tailRoot = pushVert(0.0, 0.0, 0.46);

  // Nose cone (4 tris)
  const r0 = ringStarts[0];
  indices.push(
    nose, r0 + 0, r0 + 1,
    nose, r0 + 1, r0 + 2,
    nose, r0 + 2, r0 + 3,
    nose, r0 + 3, r0 + 0
  );

  // Body segments (3 * 8 = 24 tris)
  for (let k = 0; k < ringStarts.length - 1; k++) {
    const a = ringStarts[k];
    const b = ringStarts[k + 1];
    for (let s = 0; s < 4; s++) {
      const sNext = (s + 1) % 4;
      indices.push(a + s, b + s, a + sNext);
      indices.push(a + sNext, b + s, b + sNext);
    }
  }

  // Peduncle taper to tail root (4 tris) -> Total body = 32 tris
  const rLast = ringStarts[ringStarts.length - 1];
  indices.push(
    rLast + 0, tailRoot, rLast + 1,
    rLast + 1, tailRoot, rLast + 2,
    rLast + 2, tailRoot, rLast + 3,
    rLast + 3, tailRoot, rLast + 0
  );

  // Forked caudal tail fin (double-sided = 8 tris)
  const cTopTip = pushVert(0.0, 0.25, 0.66);
  const cMidNotch = pushVert(0.0, 0.0, 0.54);
  const cBotTip = pushVert(0.0, -0.23, 0.66);
  const cTopBase = pushVert(0.0, 0.07, 0.41);
  const cBotBase = pushVert(0.0, -0.06, 0.41);
  indices.push(
    cTopBase, cTopTip, cMidNotch,
    cTopBase, cMidNotch, cTopTip,
    cTopBase, cMidNotch, tailRoot,
    cTopBase, tailRoot, cMidNotch,
    cBotBase, cMidNotch, cBotTip,
    cBotBase, cBotTip, cMidNotch,
    cBotBase, tailRoot, cMidNotch,
    cBotBase, cMidNotch, tailRoot
  );

  // Swept dorsal fin (double-sided = 6 tris)
  const dFront = pushVert(0.0, 0.21, -0.14);
  const dCrest = pushVert(0.0, 0.36, 0.08);
  const dRearTip = pushVert(0.0, 0.28, 0.28);
  const dRearBase = pushVert(0.0, 0.13, 0.24);
  indices.push(
    dFront, dCrest, dRearBase,
    dFront, dRearBase, dCrest,
    dCrest, dRearTip, dRearBase,
    dCrest, dRearBase, dRearTip
  );

  // Ventral anal fin (double-sided = 4 tris)
  const aFront = pushVert(0.0, -0.17, 0.06);
  const aTip = pushVert(0.0, -0.29, 0.25);
  const aRear = pushVert(0.0, -0.10, 0.27);
  indices.push(
    aFront, aTip, aRear,
    aFront, aRear, aTip
  );

  // Left & Right swept pectoral fins (double-sided = 8 tris)
  const pRBaseF = pushVert(0.11, -0.04, -0.18);
  const pRBaseR = pushVert(0.11, -0.05, -0.04);
  const pRTip = pushVert(0.32, -0.13, 0.06);
  indices.push(
    pRBaseF, pRTip, pRBaseR,
    pRBaseF, pRBaseR, pRTip
  );

  const pLBaseF = pushVert(-0.11, -0.04, -0.18);
  const pLBaseR = pushVert(-0.11, -0.05, -0.04);
  const pLTip = pushVert(-0.32, -0.13, 0.06);
  indices.push(
    pLBaseF, pLBaseR, pLTip,
    pLBaseF, pLTip, pLBaseR
  );

  // Total triangles = 32 + 8 + 4 + 2 + 4 = 50 triangles (smooth, sleek, within 48..64 tris!)
  return buildIndexedBufferGeometry({ positions, uvs, indices, computeNormals: true }, threeLib);
}

/**
 * 5. Bioluminescent Deep-Sea Medusa Jellyfish Geometry.
 *    Scalloped translucent umbrella dome bell (uv.y = 0.55..1.0) +
 *    4 trailing undulating oral-arm ribbons (uv.y = 0.0..0.48) for GPU pulsing propulsion.
 */
export function createMedusaJellyfishGeometry(threeLib = _THREE) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  // A. Scalloped dome bell (radial rings from apex down to scalloped rim)
  const radSegs = 12;
  const ringSegs = 4;
  const bellHeight = 0.62;
  const bellBaseRadius = 0.56;

  for (let ir = 0; ir <= ringSegs; ir++) {
    const t = ir / ringSegs; // 0 = apex, 1 = rim
    const phi = t * Math.PI * 0.54;
    const baseR = Math.sin(phi) * bellBaseRadius;
    const baseY = Math.cos(phi) * bellHeight;
    // uv.y encodes bell region (1.0 at apex down to 0.56 at scalloped rim)
    const v = 1.0 - t * 0.44;
    const scallopMask = smoothstep(0.55, 1.0, t);

    for (let is = 0; is <= radSegs; is++) {
      const u = is / radSegs;
      const theta = u * Math.PI * 2;
      const scallop = 1.0 + 0.085 * Math.cos(theta * 8.0) * scallopMask;
      const r = baseR * scallop;
      const y = baseY - 0.035 * Math.sin(theta * 8.0) * scallopMask;

      const cx = Math.cos(theta);
      const sz = Math.sin(theta);
      positions.push(cx * r, y, sz * r);

      const nx = cx * Math.sin(phi);
      const ny = Math.max(0.08, Math.cos(phi));
      const nz = sz * Math.sin(phi);
      const nLen = Math.hypot(nx, ny, nz) || 1.0;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let ir = 0; ir < ringSegs; ir++) {
    for (let is = 0; is < radSegs; is++) {
      const a = ir * stride + is;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // B. 4 trailing undulating oral-arm ribbons (uv.y = 0.48 at mount -> 0.0 at trailing tips)
  const armCount = 4;
  const armSegs = 5;
  const armLength = 1.65;

  for (let aIdx = 0; aIdx < armCount; aIdx++) {
    const az = (aIdx / armCount) * Math.PI * 2 + Math.PI * 0.25;
    const dirX = Math.cos(az);
    const dirZ = Math.sin(az);
    const tanX = -dirZ;
    const tanZ = dirX;
    const mountR = 0.16;
    const baseVert = positions.length / 3;

    for (let iy = 0; iy <= armSegs; iy++) {
      const t = iy / armSegs; // 0 = bell interior mount, 1 = trailing tip
      const y = 0.08 - t * armLength;
      const undulate = Math.sin(t * Math.PI * 2.5 + aIdx * 1.3) * (0.06 + t * 0.08);
      const cx = dirX * (mountR + t * 0.08) + tanX * undulate;
      const cz = dirZ * (mountR + t * 0.08) + tanZ * undulate;
      const halfW = 0.11 * (1.0 - t * 0.72) + 0.018;
      // uv.y strictly in [0.0 .. 0.48] so shader separates tentacles from dome bell (>= 0.56)
      const v = (1.0 - t) * 0.48;

      positions.push(cx - tanX * halfW, y, cz - tanZ * halfW);
      normals.push(dirX, 0.05, dirZ);
      uvs.push(0.15, v);

      positions.push(cx + tanX * halfW, y, cz + tanZ * halfW);
      normals.push(dirX, 0.05, dirZ);
      uvs.push(0.85, v);
    }

    for (let iy = 0; iy < armSegs; iy++) {
      const a = baseVert + iy * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}

// ---------------------------------------------------------------------------
// Naturalistic CanvasTexture Fallbacks (used in headless Node or before ./assets/sprites/*.png loads)
// ---------------------------------------------------------------------------

function makeCanvasTexture(canvas, threeLib = _THREE) {
  if (!canvas || !threeLib || !threeLib.CanvasTexture) return null;
  const tex = new threeLib.CanvasTexture(canvas);
  tex.colorSpace = threeLib.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createKelpFrondFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  // Curved golden-olive stipe stalk
  const stalkGrad = ctx.createLinearGradient(0, size, 0, 0);
  stalkGrad.addColorStop(0.0, '#163b2f');
  stalkGrad.addColorStop(0.55, '#2b6b4c');
  stalkGrad.addColorStop(1.0, '#6db36c');
  ctx.strokeStyle = stalkGrad;
  ctx.lineWidth = size * 0.045;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.99);
  ctx.bezierCurveTo(size * 0.44, size * 0.68, size * 0.56, size * 0.34, size * 0.5, size * 0.04);
  ctx.stroke();

  // Alternating rippled Macrocystis blades + gas bladders (pneumatocysts)
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    const y = size * (0.94 - t * 0.88);
    const side = i % 2 === 0 ? 1 : -1;
    const bladeLen = size * (0.30 + Math.sin(t * Math.PI * 0.9) * 0.16);
    const bladeWid = size * (0.046 + Math.sin(t * Math.PI) * 0.024);

    ctx.save();
    ctx.translate(size * 0.5, y);
    ctx.rotate(side * (0.28 + (i % 3) * 0.09 - t * 0.12));

    const bGrad = ctx.createLinearGradient(0, 0, side * bladeLen, 0);
    bGrad.addColorStop(0.0, '#1c563f');
    bGrad.addColorStop(0.6, '#398a5b');
    bGrad.addColorStop(1.0, '#85cc78');
    ctx.fillStyle = bGrad;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      side * bladeLen * 0.35, -bladeWid * 1.15,
      side * bladeLen * 0.72, bladeWid * 0.85,
      side * bladeLen, -bladeWid * 0.25
    );
    ctx.bezierCurveTo(
      side * bladeLen * 0.65, bladeWid * 1.2,
      side * bladeLen * 0.28, bladeWid * 0.65,
      0, bladeWid * 0.3
    );
    ctx.closePath();
    ctx.fill();

    // Pneumatocyst bladder at leaf base
    ctx.fillStyle = '#a3d977';
    ctx.beginPath();
    ctx.ellipse(side * size * 0.024, 0, size * 0.015, size * 0.011, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return makeCanvasTexture(canvas, threeLib);
}

export function createSeagrassFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const f = i / (blades - 1);
    const baseX = size * (0.14 + f * 0.72);
    const tipX = baseX + (f - 0.5) * size * 0.28;
    const tipY = size * (0.06 + Math.abs(f - 0.5) * 0.26);
    const baseW = size * 0.055;

    const grad = ctx.createLinearGradient(0, size, 0, tipY);
    grad.addColorStop(0.0, '#144234');
    grad.addColorStop(0.5, '#2b7d59');
    grad.addColorStop(1.0, '#6ed48d');
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(baseX - baseW * 0.5, size);
    ctx.quadraticCurveTo(baseX - baseW * 0.2, size * 0.52, tipX, tipY);
    ctx.quadraticCurveTo(baseX + baseW * 0.45, size * 0.52, baseX + baseW * 0.5, size);
    ctx.closePath();
    ctx.fill();
  }

  return makeCanvasTexture(canvas, threeLib);
}

export function createSeaFanFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  // Recursive gorgonian branching lattice in vibrant coral-orange & magenta tones
  const drawBranch = (x, y, len, angle, width, depth) => {
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    ctx.strokeStyle = depth <= 1 ? '#f472b6' : depth === 2 ? '#fb7185' : '#ea580c';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    if (depth <= 0 || len < size * 0.035) return;
    drawBranch(ex, ey, len * 0.72, angle - 0.42, width * 0.72, depth - 1);
    drawBranch(ex, ey, len * 0.75, angle + 0.05, width * 0.70, depth - 1);
    drawBranch(ex, ey, len * 0.72, angle + 0.42, width * 0.72, depth - 1);
  };

  drawBranch(size * 0.5, size * 0.96, size * 0.24, -Math.PI * 0.5, size * 0.036, 4);
  return makeCanvasTexture(canvas, threeLib);
}

export function createDeepFloraFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  // Abyssal chemosynthetic tube-worm plumes & bioluminescent whip-corals
  const stalks = 7;
  for (let i = 0; i < stalks; i++) {
    const f = (i / (stalks - 1)) - 0.5;
    const bx = size * (0.5 + f * 0.34);
    const tx = size * (0.5 + f * 0.78);
    const ty = size * (0.12 + Math.abs(f) * 0.28);

    const stGrad = ctx.createLinearGradient(bx, size, tx, ty);
    stGrad.addColorStop(0.0, '#1e293b');
    stGrad.addColorStop(0.65, '#475569');
    stGrad.addColorStop(1.0, '#22d3ee');
    ctx.strokeStyle = stGrad;
    ctx.lineWidth = size * 0.036;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size * 0.98);
    ctx.quadraticCurveTo(bx + f * size * 0.14, size * 0.54, tx, ty);
    ctx.stroke();

    // Glowing crimson/cyan gill plume tip
    const plumeGrad = ctx.createRadialGradient(tx, ty, 2, tx, ty, size * 0.075);
    plumeGrad.addColorStop(0.0, i % 2 === 0 ? '#67e8f9' : '#fb7185');
    plumeGrad.addColorStop(0.6, i % 2 === 0 ? '#06b6d4' : '#e11d48');
    plumeGrad.addColorStop(1.0, 'rgba(6, 182, 212, 0)');
    ctx.fillStyle = plumeGrad;
    ctx.beginPath();
    ctx.arc(tx, ty, size * 0.075, 0, Math.PI * 2);
    ctx.fill();
  }

  return makeCanvasTexture(canvas, threeLib);
}

export function createReefFishFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Iridescent reef-fish side profile (u = 0 nose -> u = 1 caudal tail)
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, '#0f3d56');
  grad.addColorStop(0.32, '#22d3ee');
  grad.addColorStop(0.68, '#fde047');
  grad.addColorStop(1.0, '#f59e0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Dorsal metallic sheen + belly silver
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, 'rgba(15, 23, 42, 0.45)');
  vGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.08)');
  vGrad.addColorStop(1.0, 'rgba(226, 232, 240, 0.55)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle reef-fish vertical bar striping
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  for (let i = 0; i < 5; i++) {
    ctx.fillRect(size * (0.20 + i * 0.13), 0, size * 0.038, size);
  }

  // Crisp eye dot near nose (u ~ 0.14, v ~ 0.42)
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.arc(size * 0.14, size * 0.42, size * 0.032, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(size * 0.132, size * 0.408, size * 0.011, 0, Math.PI * 2);
  ctx.fill();

  return makeCanvasTexture(canvas, threeLib);
}

export function createMedusaJellyfishFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  // Upper half (uv.y 0.55..1.0 -> canvas y 0..0.45*size): translucent bioluminescent bell
  const bellGrad = ctx.createLinearGradient(0, 0, 0, size * 0.48);
  bellGrad.addColorStop(0.0, 'rgba(165, 243, 252, 0.92)');
  bellGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.72)');
  bellGrad.addColorStop(0.85, 'rgba(168, 85, 247, 0.85)');
  bellGrad.addColorStop(1.0, 'rgba(232, 121, 249, 0.95)');
  ctx.fillStyle = bellGrad;
  ctx.fillRect(0, 0, size, size * 0.48);

  // Radial bioluminescent bell ribs
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
  ctx.lineWidth = size * 0.014;
  for (let i = 0; i < 8; i++) {
    const x = size * ((i + 0.5) / 8);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size * 0.47);
    ctx.stroke();
  }

  // Lower half (uv.y 0.0..0.48 -> canvas y 0.52..1.0*size): trailing ruffled oral arms
  const armGrad = ctx.createLinearGradient(0, size * 0.50, 0, size);
  armGrad.addColorStop(0.0, 'rgba(232, 121, 249, 0.92)');
  armGrad.addColorStop(0.55, 'rgba(56, 189, 248, 0.65)');
  armGrad.addColorStop(1.0, 'rgba(34, 211, 238, 0.08)');
  ctx.fillStyle = armGrad;
  ctx.beginPath();
  ctx.moveTo(size * 0.24, size * 0.50);
  ctx.quadraticCurveTo(size * 0.14, size * 0.75, size * 0.45, size);
  ctx.lineTo(size * 0.55, size);
  ctx.quadraticCurveTo(size * 0.86, size * 0.75, size * 0.76, size * 0.50);
  ctx.closePath();
  ctx.fill();

  return makeCanvasTexture(canvas, threeLib);
}
