// Ironreef v11.0: Multi-Primitive Scatter GLB Merger & Ground-Flush Pivot Snapper.
// Fixes floating coral/boulder/sponge scatter caused by single-primitive extraction (sub-mesh 0).
// Shifts merged geometry so combined Box3.min.y === 0.0 (seated cleanly into seabed).

function isColliderNode(obj) {
  let cur = obj;
  while (cur) {
    if (/^(UCX|UBX|USP|UCP)_/i.test(String(cur.name || ''))) return true;
    cur = cur.parent;
  }
  return false;
}

function toFlatFloat32(attr, targetItemSize = null) {
  const itemSize = targetItemSize || attr.itemSize;
  const arr = new Float32Array(attr.count * itemSize);
  for (let i = 0; i < attr.count; i++) {
    arr[i * itemSize] = attr.getX(i);
    if (itemSize > 1) arr[i * itemSize + 1] = attr.itemSize > 1 ? attr.getY(i) : 0;
    if (itemSize > 2) arr[i * itemSize + 2] = attr.itemSize > 2 ? attr.getZ(i) : 0;
    if (itemSize > 3) arr[i * itemSize + 3] = attr.itemSize > 3 ? attr.getW(i) : 1;
  }
  return arr;
}

/**
 * Merge ALL visible non-collider primitives of a scatter GLB into one multi-group BufferGeometry
 * with bottom snapped flush to y = 0.0 and an array of cloned PBR materials.
 */
export function buildMergedScatterTemplate(root, THREE, {
  maxAnisotropy = 4,
  sharedUniforms = null,
  ensureImmutablePbrPlaceholders = null,
  UwShader = null,
} = {}) {
  if (!root || !THREE) return null;
  root.updateMatrixWorld(true);

  const meshes = [];
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.visible || !obj.geometry || !obj.material) return;
    if (isColliderNode(obj)) return;
    meshes.push(obj);
  });
  if (meshes.length === 0) return null;

  const parts = [];
  const materials = [];
  const matDedup = new Map();
  let totalVerts = 0;
  let anyColor = false;
  let anyUv1 = false;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let m = 0; m < meshes.length; m++) {
    const mesh = meshes[m];
    const clonedRaw = mesh.geometry.clone();
    const nonIdx = clonedRaw.index ? clonedRaw.toNonIndexed() : clonedRaw;
    if (nonIdx !== clonedRaw) clonedRaw.dispose();

    const posAttr = nonIdx.getAttribute('position');
    if (!posAttr || posAttr.count === 0) { nonIdx.dispose(); continue; }

    // De-interleave & normalize required attributes
    if (posAttr.isInterleavedBufferAttribute || !(posAttr.array instanceof Float32Array)) {
      nonIdx.setAttribute('position', new THREE.BufferAttribute(toFlatFloat32(posAttr, 3), 3));
    }
    const nrmAttr = nonIdx.getAttribute('normal');
    if (nrmAttr && (nrmAttr.isInterleavedBufferAttribute || !(nrmAttr.array instanceof Float32Array))) {
      nonIdx.setAttribute('normal', new THREE.BufferAttribute(toFlatFloat32(nrmAttr, 3), 3));
    }
    if (mesh.matrixWorld) nonIdx.applyMatrix4(mesh.matrixWorld);
    if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();

    const pArr = nonIdx.getAttribute('position');
    const nArr = nonIdx.getAttribute('normal');
    const uvAttr = nonIdx.getAttribute('uv');
    const uv1Attr = nonIdx.getAttribute('uv1') || nonIdx.getAttribute('uv2');
    const colAttr = nonIdx.getAttribute('color');
    if (colAttr) anyColor = true;
    if (uv1Attr) anyUv1 = true;
    const posF32 = pArr.array instanceof Float32Array ? pArr.array : toFlatFloat32(pArr, 3);
    const nrmF32 = nArr.array instanceof Float32Array ? nArr.array : toFlatFloat32(nArr, 3);
    const uvF32 = uvAttr ? toFlatFloat32(uvAttr, 2) : new Float32Array(pArr.count * 2);
    const uv1F32 = uv1Attr ? toFlatFloat32(uv1Attr, 2) : null;
    const colF32 = colAttr ? toFlatFloat32(colAttr, 4) : null;

    for (let i = 0; i < pArr.count; i++) {
      const vx = posF32[i * 3], vy = posF32[i * 3 + 1], vz = posF32[i * 3 + 2];
      if (vx < minX) minX = vx; if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
    }

    const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const matKey = rawMat?.uuid || rawMat?.name || `__m${m}`;
    let matIdx = matDedup.get(matKey);
    if (matIdx === undefined) {
      const mat = rawMat.clone();
      if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
        if (typeof mat.metalness === 'number') mat.metalness = Math.min(mat.metalness, 0.06);
        if (typeof mat.roughness === 'number') {
          mat.roughness = mat.roughnessMap ? 0.96 : 0.72;
        }
        mat.envMapIntensity = 0.42;
      }
      if (typeof ensureImmutablePbrPlaceholders === 'function') {
        ensureImmutablePbrPlaceholders(mat, { anisotropy: maxAnisotropy });
      }
      if (sharedUniforms && UwShader?.applyUnderwaterObjectShader) {
        UwShader.applyUnderwaterObjectShader(mat, sharedUniforms, {
          causticIntensity: 0.60,
          sonarBoost: 1.12,
          sandSkirtHeight: 0.72,
        });
      }
      matIdx = materials.length;
      matDedup.set(matKey, matIdx);
      materials.push(mat);
    }

    const start = totalVerts;
    const count = pArr.count;
    totalVerts += count;
    parts.push({ posF32, nrmF32, uvF32, uv1F32, colF32, start, count, matIdx });
    nonIdx.dispose();
  }

  if (parts.length === 0 || totalVerts === 0) return null;

  const shiftY = Number.isFinite(minY) && minY !== 0 ? -minY : 0;
  const outPos = new Float32Array(totalVerts * 3);
  const outNrm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outUv1 = anyUv1 ? new Float32Array(totalVerts * 2) : null;
  const outCol = anyColor ? new Float32Array(totalVerts * 4) : null;
  if (outCol) outCol.fill(1.0);
  const merged = new THREE.BufferGeometry();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    outPos.set(p.posF32, p.start * 3);
    outNrm.set(p.nrmF32, p.start * 3);
    outUv.set(p.uvF32, p.start * 2);
    if (outUv1) outUv1.set(p.uv1F32 || p.uvF32, p.start * 2);
    if (outCol && p.colF32) outCol.set(p.colF32, p.start * 4);
    if (shiftY !== 0) {
      const end3 = (p.start + p.count) * 3;
      for (let v = p.start * 3 + 1; v < end3; v += 3) outPos[v] += shiftY;
    }
    merged.addGroup(p.start, p.count, p.matIdx);
  }

  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outUv1) merged.setAttribute('uv1', new THREE.BufferAttribute(outUv1, 2));
  if (outCol) merged.setAttribute('color', new THREE.BufferAttribute(outCol, 4));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const footprintRadius = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minZ), Math.abs(maxZ), 0.5);
  return {
    geometry: merged,
    materials,
    material: materials[0],
    partCount: parts.length,
    minY: 0,
    originalMinY: Number.isFinite(minY) ? minY : 0,
    height: Math.max(0.1, (Number.isFinite(maxY) ? maxY : 1) + shiftY),
    footprintRadius,
  };
}

export function disposeMaterialOrArray(mat) {
  if (!mat) return;
  if (Array.isArray(mat)) {
    for (let i = 0; i < mat.length; i++) mat[i]?.dispose?.();
  } else {
    mat.dispose?.();
  }
}
