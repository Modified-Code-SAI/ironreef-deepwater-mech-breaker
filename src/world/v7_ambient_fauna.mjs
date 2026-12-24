// Ironreef v7.0/v16.0: GPU-Instanced Ambient Ocean Fauna (<= 350 LOC).
// Schooling reef fish & abyssal pulsing medusa jellyfish with 4-frame seabed clearance + obstacle steer.

import * as THREE from 'three';
import { getSectorFeatures, sampleSeabedHeight } from '../sim/world_gen.mjs';
import * as UwShader from '../rendering/underwater_shader.mjs';
import { computeOrganicFloraClusterFactor } from './v3_trench_shelves.mjs';
import {
  createMedusaJellyfishFallbackTexture,
  createReefFishFallbackTexture,
  createSculptedReefFishGeometry,
} from './ocean_flora_kit.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

const _v16Obstacles = [];
const _v16ObsPool = [];
const _sectorObstacles = [];
let _lastObsSectorKey = '';
const _steerOut = { x: 0, z: 0 };

export function setV7FaunaObstacles(colliders) {
  _v16Obstacles.length = 0;
  if (!Array.isArray(colliders)) return;
  let wIdx = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c) continue;
    const x = Array.isArray(c.pos) ? c.pos[0] : (c.x ?? 0);
    const z = Array.isArray(c.pos) ? c.pos[2] : (c.z ?? 0);
    const y0 = Number.isFinite(c.y0) ? c.y0 : (Array.isArray(c.pos) ? c.pos[1] - 12 : (c.y ?? -24) - 12);
    const y1 = Number.isFinite(c.y1) ? c.y1 : (Array.isArray(c.pos) ? c.pos[1] + 12 : (c.y ?? -24) + 12);
    const y = Number.isFinite(c.y) ? c.y : (y0 + y1) * 0.5;
    const r = Math.max(1.5, Number(c.outerHalfW ?? c.r ?? c.radiusM ?? c.radius ?? Math.max(c.hx || 0, c.hz || 0)) || 3.5);
    const slot = _v16ObsPool[wIdx] || (_v16ObsPool[wIdx] = { x: 0, y: 0, z: 0, r: 3.5, y0: -60, y1: 0 });
    slot.x = x; slot.y = y; slot.z = z; slot.r = r; slot.y0 = y0; slot.y1 = y1;
    _v16Obstacles[wIdx++] = slot;
  }
}

function refreshSectorObstacles(fx, fz, seed) {
  const sx = Math.floor(fx / 256), sz = Math.floor(fz / 256);
  const key = `${seed}:${sx}:${sz}`;
  if (key === _lastObsSectorKey) return;
  _lastObsSectorKey = key;
  _sectorObstacles.length = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const feats = getSectorFeatures(sx + dx, sz + dz, seed);
      for (let i = 0; i < feats.length; i++) {
        const f = feats[i];
        if (f && f.colliderRadiusM > 0) {
          _sectorObstacles.push({ x: f.x, y: f.y + f.colliderRadiusM * 0.5, z: f.z, r: f.colliderRadiusM });
        }
      }
    }
  }
}

function steerAroundList(wx, wy, wz, list, pad) {
  for (let k = 0; k < list.length; k++) {
    const o = list[k];
    const ox = Array.isArray(o.pos) ? o.pos[0] : o.x;
    const oz = Array.isArray(o.pos) ? o.pos[2] : o.z;
    const r = (o.outerHalfW ?? o.r ?? o.radiusM ?? o.radius ?? 3.5) + pad;
    const dx = wx - ox, dz = wz - oz;
    const dSq = dx * dx + dz * dz;
    if (dSq >= r * r) continue;
    if (Number.isFinite(o.y0) && Number.isFinite(o.y1)) {
      if (wy < o.y0 - pad || wy > o.y1 + pad) continue;
    } else {
      const oy = Array.isArray(o.pos) ? o.pos[1] : (o.y ?? wy);
      if (Math.abs(wy - oy) > r + 2.5) continue;
    }
    const d = Math.sqrt(dSq);
    const inv = d > 0.01 ? 1 / d : 1;
    const t = Math.max(0, Math.min(1, (r - d) / Math.max(pad, 1.0)));
    const push = (r - d) * (0.45 + 0.55 * (t * t * (3 - 2 * t)));
    wx += (d > 0.01 ? dx * inv : 1) * push;
    wz += (d > 0.01 ? dz * inv : 0) * push;
  }
  _steerOut.x = wx; _steerOut.z = wz;
}

export function initV7ReefFishSchools({ root, sharedUniforms, maxAnisotropy = 4, initialCount = 220, maxFish = 280 } = {}) {
  const geo = createSculptedReefFishGeometry(THREE);
  const tex = createReefFishFallbackTexture(512, THREE);
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.18, side: THREE.DoubleSide, roughness: 0.34, metalness: 0.24,
    emissive: new THREE.Color('#0ea5e9'), emissiveIntensity: 0.16,
  });
  ensureImmutablePbrPlaceholders(mat, { wrap: THREE.ClampToEdgeWrapping, anisotropy: maxAnisotropy });

  const fishTimeUniform = { value: 0.0 };
  const prevKey = mat.customProgramCacheKey;
  mat.customProgramCacheKey = function () { return `${typeof prevKey === 'function' ? prevKey.call(this) || '' : ''}_ironreef_fish_v2`; };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFishTime = fishTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFishTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
         float tailFactor = clamp((position.z + 0.36) / 1.02, 0.0, 1.0);
         float phaseSeed = 0.0;
         #ifdef USE_INSTANCING
           phaseSeed = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
         #endif
         transformed.x += sin(uFishTime * 11.2 + phaseSeed - position.z * 6.8) * 0.115 * tailFactor * tailFactor;`);
  };
  if (sharedUniforms) UwShader.applyUnderwaterObjectShader(mat, sharedUniforms, { causticIntensity: 0.52, sonarBoost: 0.75 });
  mat.needsUpdate = true;

  const instMesh = new THREE.InstancedMesh(geo, mat, maxFish);
  instMesh.name = 'Ironreef_SchoolingReefFish';
  instMesh.castShadow = instMesh.receiveShadow = instMesh.frustumCulled = false;
  instMesh.userData.isCutoutCardCluster = true;
  instMesh.userData.excludeFromGtao = true;
  instMesh.count = Math.min(maxFish, initialCount);

  const schoolCount = 7, schools = [];
  for (let s = 0; s < schoolCount; s++) {
    schools.push({
      anchorAngle: (s / schoolCount) * Math.PI * 2, orbitRadius: 20 + (s % 4) * 14,
      speed: 0.22 + (s % 3) * 0.075, depthOffset: -9 - (s % 4) * 9.5, phase: s * 1.4,
    });
  }
  const fishData = [], dummy = new THREE.Object3D();
  let seed = 424242;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 0xffffffff);
  for (let i = 0; i < maxFish; i++) {
    fishData.push({
      schoolIdx: i % schoolCount, localR: 1.2 + rand() * 5.8, localAngle: rand() * Math.PI * 2,
      localY: (rand() - 0.5) * 4.8, scale: 0.52 + rand() * 0.68, speedJitter: 0.84 + rand() * 0.32,
    });
    dummy.position.set(0, -18, 0); dummy.updateMatrix(); instMesh.setMatrixAt(i, dummy.matrix);
  }
  instMesh.instanceMatrix.needsUpdate = true;
  root.add(instMesh);
  return { mesh: instMesh, maxFish, fishTimeUniform, schools, fishData, dummy };
}

export function initV7AbyssalJellyfish({ root, sharedUniforms, maxAnisotropy = 4, initialCount = 36, maxJellies = 48 } = {}) {
  const pA = new THREE.PlaneGeometry(1.45, 2.05, 4, 8);
  const pB = new THREE.PlaneGeometry(1.45, 2.05, 4, 8); pB.rotateY(Math.PI * 0.5);
  const geo = new THREE.BufferGeometry();
  const posA = pA.attributes.position.array, posB = pB.attributes.position.array;
  const nrmA = pA.attributes.normal.array, nrmB = pB.attributes.normal.array;
  const uvA = pA.attributes.uv.array, uvB = pB.attributes.uv.array;
  const idxA = pA.index.array, idxB = pB.index.array, vOff = posA.length / 3;
  const pos = new Float32Array(posA.length + posB.length); pos.set(posA); pos.set(posB, posA.length);
  const nrm = new Float32Array(nrmA.length + nrmB.length); nrm.set(nrmA); nrm.set(nrmB, nrmA.length);
  const uvs = new Float32Array(uvA.length + uvB.length); uvs.set(uvA); uvs.set(uvB, uvA.length);
  const idx = new Uint16Array(idxA.length + idxB.length); idx.set(idxA);
  for (let i = 0; i < idxB.length; i++) idx[idxA.length + i] = idxB[i] + vOff;
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  pA.dispose(); pB.dispose();

  const tex = createMedusaJellyfishFallbackTexture(512, THREE);
  const mat = new THREE.MeshStandardMaterial({
    map: tex, color: 0xbfe9ff, emissive: new THREE.Color('#1d4ed8'), emissiveIntensity: 0.28,
    transparent: true, opacity: 0.62, alphaTest: 0.04, depthWrite: false, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.0,
  });
  ensureImmutablePbrPlaceholders(mat, { wrap: THREE.ClampToEdgeWrapping, anisotropy: maxAnisotropy });

  const jellyTimeUniform = { value: 0.0 };
  const prevKey = mat.customProgramCacheKey;
  mat.customProgramCacheKey = function () { return `${typeof prevKey === 'function' ? prevKey.call(this) || '' : ''}_ironreef_jelly_v1`; };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uJellyTime = jellyTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uJellyTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
         float jPhase = 0.0;
         #ifdef USE_INSTANCING
           jPhase = instanceMatrix[3].x * 0.19 + instanceMatrix[3].z * 0.23;
         #endif
         float pulse = sin(uJellyTime * 2.15 + jPhase);
         float bellMask = smoothstep(0.50, 0.58, uv.y);
         float bellRim = (1.0 - smoothstep(0.56, 0.96, uv.y)) * bellMask;
         float radialContract = 1.0 - pulse * 0.22 * bellRim;
         transformed.x *= radialContract; transformed.z *= radialContract;
         transformed.y += pulse * 0.08 * bellMask;
         float tipFactor = clamp(1.0 - uv.y / 0.48, 0.0, 1.0) * (1.0 - bellMask);
         transformed.x += sin(uJellyTime * 2.6 + jPhase - tipFactor * 3.8) * 0.18 * tipFactor;
         transformed.z += cos(uJellyTime * 2.2 + jPhase - tipFactor * 3.4) * 0.16 * tipFactor;`);
  };
  if (sharedUniforms) UwShader.applyUnderwaterObjectShader(mat, sharedUniforms, { causticIntensity: 0.15, sonarBoost: 0.95 });
  mat.needsUpdate = true;

  const instMesh = new THREE.InstancedMesh(geo, mat, maxJellies);
  instMesh.name = 'Ironreef_AbyssalJellyfish';
  instMesh.castShadow = instMesh.receiveShadow = instMesh.frustumCulled = instMesh.visible = false;
  instMesh.userData.isCutoutCardCluster = true;
  instMesh.userData.excludeFromGtao = true;
  instMesh.count = Math.min(maxJellies, initialCount);

  const jellyData = [], dummy = new THREE.Object3D();
  let seed = 881927;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 0xffffffff);
  for (let i = 0; i < maxJellies; i++) {
    jellyData.push({
      colonyIdx: i % 5, angle: rand() * Math.PI * 2, localR: 2.2 + rand() * 11.5, driftSpeed: 0.03 + rand() * 0.04,
      yOffset: (rand() - 0.5) * 14.0, bobAmp: 1.2 + rand() * 2.0, bobSpeed: 0.55 + rand() * 0.45,
      phase: rand() * Math.PI * 2, scale: 0.72 + rand() * 1.15,
    });
    dummy.position.set(0, -120, 0); dummy.updateMatrix(); instMesh.setMatrixAt(i, dummy.matrix);
  }
  instMesh.instanceMatrix.needsUpdate = true;
  root.add(instMesh);
  return { mesh: instMesh, maxJellies, jellyTimeUniform, jellyData, dummy };
}

export function updateV7ReefFish(fishState, floatingOrigin, worldSeed, elapsedSec, focusWorldX, focusWorldY, focusWorldZ, colliders = null) {
  if (!fishState) return;
  const { mesh, fishTimeUniform, schools, fishData, dummy } = fishState;
  fishTimeUniform.value = elapsedSec;
  const depthM = Math.max(0, -focusWorldY);
  mesh.visible = depthM < 190.0 && mesh.count > 0;
  if (!mesh.visible) return;
  refreshSectorObstacles(focusWorldX, focusWorldZ, worldSeed);

  const ox = floatingOrigin ? floatingOrigin.originX : 0;
  const oy = floatingOrigin ? floatingOrigin.originY : 0;
  const oz = floatingOrigin ? floatingOrigin.originZ : 0;
  if (fishState._ax === undefined || Math.hypot(focusWorldX - fishState._ax, focusWorldZ - fishState._az) > 120) {
    fishState._ax = focusWorldX; fishState._az = focusWorldZ;
  } else {
    fishState._ax += (focusWorldX - fishState._ax) * 0.02;
    fishState._az += (focusWorldZ - fishState._az) * 0.02;
  }
  const anchorX = fishState._ax, anchorZ = fishState._az;
  fishState._frameTick = ((fishState._frameTick || 0) + 1) | 0;
  const tick = fishState._frameTick;

  for (let i = 0; i < mesh.count; i++) {
    const f = fishData[i], sc = schools[f.schoolIdx];
    const orbitAng = sc.anchorAngle + elapsedSec * sc.speed * f.speedJitter + f.localAngle * 0.12;
    let sx = anchorX + Math.cos(orbitAng) * sc.orbitRadius + Math.cos(f.localAngle + elapsedSec * 0.7) * f.localR;
    let sz = anchorZ + Math.sin(orbitAng) * sc.orbitRadius + Math.sin(f.localAngle + elapsedSec * 0.7) * f.localR;
    const dxF = sx - focusWorldX, dzF = sz - focusWorldZ, distF = Math.hypot(dxF, dzF);
    if (distF < 18.0) {
      const tAvoid = Math.max(0, Math.min(1, (18.0 - distF) / 6.5));
      const pushDist = 13.5 - distF;
      if (pushDist > 0) {
        const inv = 1 / Math.max(distF, 0.01);
        const shift = pushDist * (0.45 + 0.55 * (tAvoid * tAvoid * (3 - 2 * tAvoid)));
        sx += (distF > 0.01 ? dxF * inv : 1) * shift;
        sz += (distF > 0.01 ? dzF * inv : 0) * shift;
      }
    }
    if (f._groundY === undefined || ((i + tick) % 4) === 0) f._groundY = sampleSeabedHeight(sx, sz, worldSeed);
    const desiredY = Math.min(-4.5, Math.max(f._groundY + 4.6, sc.depthOffset + f.localY + Math.sin(elapsedSec * 1.4 + f.localAngle) * 1.2));
    steerAroundList(sx, desiredY, sz, _sectorObstacles, 3.0);
    steerAroundList(_steerOut.x, desiredY, _steerOut.z, _v16Obstacles, 3.0);
    if (Array.isArray(colliders)) steerAroundList(_steerOut.x, desiredY, _steerOut.z, colliders, 3.0);
    sx = _steerOut.x; sz = _steerOut.z;
    const yaw = Math.atan2(Math.sin(orbitAng), -Math.cos(orbitAng));
    dummy.position.set(sx - ox, desiredY - oy, sz - oz);
    dummy.rotation.set(0, yaw, Math.sin(elapsedSec * 2.5 + f.localAngle) * 0.14);
    dummy.scale.setScalar(f.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

export function updateV7AbyssalJellyfish(jellyState, floatingOrigin, worldSeed, elapsedSec, focusWorldX, focusWorldY, focusWorldZ, colliders = null) {
  if (!jellyState) return;
  const { mesh, jellyTimeUniform, jellyData, dummy } = jellyState;
  jellyTimeUniform.value = elapsedSec;
  const depthM = Math.max(0, -focusWorldY);
  mesh.visible = depthM > 55.0 && mesh.count > 0;
  if (!mesh.visible) return;
  refreshSectorObstacles(focusWorldX, focusWorldZ, worldSeed);

  const ox = floatingOrigin ? floatingOrigin.originX : 0;
  const oy = floatingOrigin ? floatingOrigin.originY : 0;
  const oz = floatingOrigin ? floatingOrigin.originZ : 0;
  if (jellyState._ax === undefined || Math.hypot(focusWorldX - jellyState._ax, focusWorldZ - jellyState._az) > 160) {
    jellyState._ax = focusWorldX; jellyState._az = focusWorldZ;
  } else {
    jellyState._ax += (focusWorldX - jellyState._ax) * 0.015;
    jellyState._az += (focusWorldZ - jellyState._az) * 0.015;
  }
  const anchorX = jellyState._ax, anchorZ = jellyState._az;
  jellyState._frameTick = ((jellyState._frameTick || 0) + 1) | 0;
  const jTick = jellyState._frameTick;

  for (let i = 0; i < mesh.count; i++) {
    const j = jellyData[i];
    const colAng = (j.colonyIdx / 5) * Math.PI * 2 + 0.42, baseRad = 22.0 + (j.colonyIdx % 3) * 18.0;
    const theta = j.angle + elapsedSec * j.driftSpeed;
    let wx = anchorX + Math.cos(colAng) * baseRad + Math.cos(theta) * j.localR;
    let wz = anchorZ + Math.sin(colAng) * baseRad + Math.sin(theta) * j.localR;
    const dxJ = wx - focusWorldX, dzJ = wz - focusWorldZ, distJ = Math.hypot(dxJ, dzJ);
    if (distJ < 26.0) {
      const inv = 1 / Math.max(distJ, 0.01);
      wx = focusWorldX + (distJ > 0.01 ? dxJ * inv : 1) * 26.0;
      wz = focusWorldZ + (distJ > 0.01 ? dzJ * inv : 0) * 26.0;
    }
    if (j._groundY === undefined || ((i + jTick) % 4) === 0 || Math.abs(wx - j._gx) > 4.0 || Math.abs(wz - j._gz) > 4.0) {
      j._cluster = computeOrganicFloraClusterFactor(wx, wz, worldSeed, depthM);
      j._groundY = sampleSeabedHeight(wx, wz, worldSeed);
      j._gx = wx; j._gz = wz;
    }
    const bob = Math.sin(elapsedSec * j.bobSpeed + j.phase) * j.bobAmp;
    const desiredY = Math.min(-42.0, Math.max(j._groundY + 6.4, focusWorldY + (j.colonyIdx - 2) * 4.5 + j.yOffset + bob));
    steerAroundList(wx, desiredY, wz, _sectorObstacles, 3.6);
    steerAroundList(_steerOut.x, desiredY, _steerOut.z, _v16Obstacles, 3.6);
    if (Array.isArray(colliders)) steerAroundList(_steerOut.x, desiredY, _steerOut.z, colliders, 3.6);
    wx = _steerOut.x; wz = _steerOut.z;
    const organicScale = j._cluster >= 0.14 ? j.scale * 0.56 * (0.68 + j._cluster * 0.58) : 0.001;
    dummy.position.set(wx - ox, desiredY - oy, wz - oz);
    dummy.rotation.set(Math.sin(elapsedSec * 0.45 + j.phase) * 0.14, theta + j.phase, Math.cos(elapsedSec * 0.38 + j.phase) * 0.12);
    dummy.scale.setScalar(organicScale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
