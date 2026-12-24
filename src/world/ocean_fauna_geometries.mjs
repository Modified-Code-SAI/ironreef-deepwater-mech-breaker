// Ironreef World: Shared Indexed BufferGeometry Builder + Sculpted Reef Fish & Medusa Jellyfish Geometries.

let _THREE = null;
try { _THREE = await import('three'); } catch (_) { _THREE = null; }

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function computeVertexNormalsFallback(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3, i1 = indices[i + 1] * 3, i2 = indices[i + 2] * 3;
    const ax = positions[i0], ay = positions[i0 + 1], az = positions[i0 + 2];
    const bx = positions[i1], by = positions[i1 + 1], bz = positions[i1 + 2];
    const cx = positions[i2], cy = positions[i2 + 1], cz = positions[i2 + 2];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz;
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz;
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 1e-6) { normals[i] /= len; normals[i + 1] /= len; normals[i + 2] /= len; }
    else { normals[i] = 0; normals[i + 1] = 1; normals[i + 2] = 0; }
  }
  return normals;
}

function computeBoundingSphereFallback(positions) {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  let maxR2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - cx, dy = positions[i + 1] - cy, dz = positions[i + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > maxR2) maxR2 = d2;
  }
  return { center: { x: cx, y: cy, z: cz }, radius: Math.sqrt(maxR2) };
}

export function buildIndexedBufferGeometry({ positions, normals = null, uvs, indices, computeNormals = false }, threeLib = _THREE) {
  const posArr = positions instanceof Float32Array ? positions : new Float32Array(positions);
  const uvArr = uvs instanceof Float32Array ? uvs : new Float32Array(uvs);
  const vertCount = posArr.length / 3;
  const idxArr = indices instanceof Uint16Array || indices instanceof Uint32Array
    ? indices
    : vertCount > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);

  if (threeLib && threeLib.BufferGeometry) {
    const geo = new threeLib.BufferGeometry();
    geo.setAttribute('position', new threeLib.BufferAttribute(posArr, 3));
    if (normals && !computeNormals) geo.setAttribute('normal', new threeLib.BufferAttribute(normals instanceof Float32Array ? normals : new Float32Array(normals), 3));
    geo.setAttribute('uv', new threeLib.BufferAttribute(uvArr, 2));
    geo.setIndex(new threeLib.BufferAttribute(idxArr, 1));
    if (!normals || computeNormals) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  const nrmArr = normals && !computeNormals
    ? (normals instanceof Float32Array ? normals : new Float32Array(normals))
    : computeVertexNormalsFallback(posArr, idxArr);
  const attributes = {
    position: { array: posArr, itemSize: 3, count: vertCount },
    normal: { array: nrmArr, itemSize: 3, count: vertCount },
    uv: { array: uvArr, itemSize: 2, count: vertCount },
  };
  const indexAttr = { array: idxArr, itemSize: 1, count: idxArr.length };
  return {
    type: 'BufferGeometry', isBufferGeometry: true, attributes, index: indexAttr,
    boundingSphere: computeBoundingSphereFallback(posArr),
    getAttribute(name) { return attributes[name]; },
    getIndex() { return indexAttr; },
    computeBoundingSphere() { this.boundingSphere = computeBoundingSphereFallback(posArr); return this.boundingSphere; },
    dispose() {},
  };
}

export function createSculptedReefFishGeometry(threeLib = _THREE) {
  const positions = [], uvs = [], indices = [];
  const pushVert = (x, y, z) => {
    positions.push(x, y, z);
    uvs.push(clamp((z + 0.58) / 1.24, 0.0, 1.0), clamp((y + 0.34) / 0.72, 0.0, 1.0));
    return positions.length / 3 - 1;
  };

  const nose = pushVert(0.0, 0.0, -0.58);
  const rings = [
    { z: -0.28, top: 0.16, bot: -0.13, side: 0.105, yMid: 0.01 },
    { z: -0.02, top: 0.23, bot: -0.19, side: 0.135, yMid: 0.015 },
    { z: 0.24, top: 0.14, bot: -0.11, side: 0.08, yMid: 0.005 },
    { z: 0.40, top: 0.055, bot: -0.05, side: 0.032, yMid: 0.0 },
  ];
  const ringStarts = [];
  for (const r of rings) {
    const start = pushVert(0.0, r.top, r.z);
    pushVert(r.side, r.yMid, r.z);
    pushVert(0.0, r.bot, r.z);
    pushVert(-r.side, r.yMid, r.z);
    ringStarts.push(start);
  }
  const tailRoot = pushVert(0.0, 0.0, 0.46);
  const r0 = ringStarts[0];
  indices.push(nose, r0, r0 + 1, nose, r0 + 1, r0 + 2, nose, r0 + 2, r0 + 3, nose, r0 + 3, r0);
  for (let k = 0; k < ringStarts.length - 1; k++) {
    const a = ringStarts[k], b = ringStarts[k + 1];
    for (let s = 0; s < 4; s++) {
      const sNext = (s + 1) % 4;
      indices.push(a + s, b + s, a + sNext, a + sNext, b + s, b + sNext);
    }
  }
  const rLast = ringStarts[ringStarts.length - 1];
  indices.push(rLast, tailRoot, rLast + 1, rLast + 1, tailRoot, rLast + 2, rLast + 2, tailRoot, rLast + 3, rLast + 3, tailRoot, rLast);

  const cTopTip = pushVert(0.0, 0.25, 0.66), cMidNotch = pushVert(0.0, 0.0, 0.54), cBotTip = pushVert(0.0, -0.23, 0.66);
  const cTopBase = pushVert(0.0, 0.07, 0.41), cBotBase = pushVert(0.0, -0.06, 0.41);
  const cTopBaseL = pushVert(-0.014, 0.07, 0.41), cBotBaseL = pushVert(-0.014, -0.06, 0.41), cMidNotchL = pushVert(-0.010, 0.0, 0.54);
  const cTopTipL = pushVert(-0.008, 0.25, 0.66), cBotTipL = pushVert(-0.008, -0.23, 0.66), tailRootL = pushVert(-0.014, 0.0, 0.46);
  indices.push(cTopBase, cTopTip, cMidNotch, cTopBase, cMidNotch, tailRoot);
  indices.push(cBotBase, cMidNotch, cBotTip, cBotBase, tailRoot, cMidNotch);
  indices.push(cTopBaseL, cMidNotchL, cTopTipL, cTopBaseL, tailRootL, cMidNotchL);
  indices.push(cBotBaseL, cBotTipL, cMidNotchL, cBotBaseL, cMidNotchL, tailRootL);

  const dFront = pushVert(0.0, 0.21, -0.14), dCrest = pushVert(0.0, 0.36, 0.08), dRearTip = pushVert(0.0, 0.28, 0.28), dRearBase = pushVert(0.0, 0.13, 0.24);
  const dFrontL = pushVert(-0.014, 0.21, -0.14), dCrestL = pushVert(-0.008, 0.36, 0.08), dRearTipL = pushVert(-0.008, 0.28, 0.28), dRearBaseL = pushVert(-0.014, 0.13, 0.24);
  indices.push(dFront, dCrest, dRearBase, dCrest, dRearTip, dRearBase);
  indices.push(dFrontL, dRearBaseL, dCrestL, dCrestL, dRearBaseL, dRearTipL);

  const aFront = pushVert(0.0, -0.17, 0.06), aTip = pushVert(0.0, -0.29, 0.25), aRear = pushVert(0.0, -0.10, 0.27);
  const aFrontL = pushVert(-0.012, -0.17, 0.06), aTipL = pushVert(-0.007, -0.29, 0.25), aRearL = pushVert(-0.012, -0.10, 0.27);
  indices.push(aFront, aTip, aRear, aFrontL, aRearL, aTipL);

  const pRBaseF = pushVert(0.11, -0.04, -0.18), pRBaseR = pushVert(0.11, -0.05, -0.04), pRTip = pushVert(0.32, -0.13, 0.06);
  const pRBaseFL = pushVert(0.11, -0.056, -0.18), pRBaseRL = pushVert(0.11, -0.066, -0.04), pRTipL = pushVert(0.32, -0.142, 0.06);
  indices.push(pRBaseF, pRTip, pRBaseR, pRBaseFL, pRBaseRL, pRTipL);
  const pLBaseF = pushVert(-0.11, -0.04, -0.18), pLBaseR = pushVert(-0.11, -0.05, -0.04), pLTip = pushVert(-0.32, -0.13, 0.06);
  const pLBaseFL = pushVert(-0.11, -0.056, -0.18), pLBaseRL = pushVert(-0.11, -0.066, -0.04), pLTipL = pushVert(-0.32, -0.142, 0.06);
  indices.push(pLBaseF, pLBaseR, pLTip, pLBaseFL, pLTipL, pLBaseRL);

  return buildIndexedBufferGeometry({ positions, uvs, indices, computeNormals: true }, threeLib);
}

export function createMedusaJellyfishGeometry(threeLib = _THREE) {
  const positions = [], normals = [], uvs = [], indices = [];
  const radSegs = 12, ringSegs = 4, bellHeight = 0.62, bellBaseRadius = 0.56;

  for (let ir = 0; ir <= ringSegs; ir++) {
    const t = ir / ringSegs, phi = t * Math.PI * 0.54;
    const baseR = Math.sin(phi) * bellBaseRadius, baseY = Math.cos(phi) * bellHeight;
    const v = 1.0 - t * 0.44, scallopMask = smoothstep(0.55, 1.0, t);
    for (let is = 0; is <= radSegs; is++) {
      const u = is / radSegs, theta = u * Math.PI * 2;
      const r = baseR * (1.0 + 0.085 * Math.cos(theta * 8.0) * scallopMask);
      const y = baseY - 0.035 * Math.sin(theta * 8.0) * scallopMask;
      const cx = Math.cos(theta), sz = Math.sin(theta);
      positions.push(cx * r, y, sz * r);
      const nx = cx * Math.sin(phi), ny = Math.max(0.08, Math.cos(phi)), nz = sz * Math.sin(phi);
      const nLen = Math.hypot(nx, ny, nz) || 1.0;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
      uvs.push(u, v);
    }
  }
  const stride = radSegs + 1;
  for (let ir = 0; ir < ringSegs; ir++) {
    for (let is = 0; is < radSegs; is++) {
      const a = ir * stride + is, b = a + 1, c = a + stride, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const armCount = 4, armSegs = 5, armLength = 1.65;
  for (let aIdx = 0; aIdx < armCount; aIdx++) {
    const az = (aIdx / armCount) * Math.PI * 2 + Math.PI * 0.25;
    const dirX = Math.cos(az), dirZ = Math.sin(az), tanX = -dirZ, tanZ = dirX;
    const baseVert = positions.length / 3;
    for (let iy = 0; iy <= armSegs; iy++) {
      const t = iy / armSegs, y = 0.08 - t * armLength;
      const undulate = Math.sin(t * Math.PI * 2.5 + aIdx * 1.3) * (0.06 + t * 0.08);
      const cx = dirX * (0.16 + t * 0.08) + tanX * undulate, cz = dirZ * (0.16 + t * 0.08) + tanZ * undulate;
      const halfW = 0.11 * (1.0 - t * 0.72) + 0.018, v = (1.0 - t) * 0.48;
      positions.push(cx - tanX * halfW, y, cz - tanZ * halfW); normals.push(dirX, 0.05, dirZ); uvs.push(0.15, v);
      positions.push(cx + tanX * halfW, y, cz + tanZ * halfW); normals.push(dirX, 0.05, dirZ); uvs.push(0.85, v);
    }
    for (let iy = 0; iy < armSegs; iy++) {
      const a = baseVert + iy * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  return buildIndexedBufferGeometry({ positions, normals, uvs, indices }, threeLib);
}
