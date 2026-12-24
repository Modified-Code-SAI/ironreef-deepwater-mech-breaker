// Ironreef Camera Support: Shoulder Rig Pose Math, Depth-Graded Ocean Dome & Obstruction Dither Tracker.

import * as THREE from 'three';
import { getSharedChunkManager } from '../world/ocean_chunk_manager.mjs';
import { setObstructionDitherFade } from '../rendering/v4_shader_freeze_guard.mjs';

const _domeZenithTint = new THREE.Color('#5be3ee');
const _domeAbyssTint = new THREE.Color('#031024');
const _tmpRayTarget = new THREE.Vector3();
const _tmpRayDir = new THREE.Vector3();

export const FRAME_CAMERA_GEOMETRY = Object.freeze({
  breaker: Object.freeze({ shoulderOffset: 2.65, adsOffset: 2.45, pivotHeight: 3.35, trailDist: 9.2 }),
  goliath: Object.freeze({ shoulderOffset: 3.20, adsOffset: 3.20, pivotHeight: 3.95, trailDist: 10.4 }),
  specter: Object.freeze({ shoulderOffset: 2.35, adsOffset: 2.15, pivotHeight: 3.10, trailDist: 8.6 }),
});

export function computeShoulderCameraPose({
  mechPos = [0, -20, 0],
  yaw = 0,
  pitch = 0,
  frameId = 'breaker',
  shoulderSign = 1.0,
  magLocked = false,
  trailDistOverride = null,
} = {}) {
  const geom = FRAME_CAMERA_GEOMETRY[frameId] || FRAME_CAMERA_GEOMETRY.breaker;
  const clampedPitch = Math.max(-1.31, Math.min(1.31, Number(pitch) || 0));
  const cosP = Math.cos(clampedPitch), sinP = Math.sin(clampedPitch);
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
  const sign = shoulderSign < 0 ? -1.0 : 1.0;

  const rx = cosY, rz = -sinY;
  const effShoulder = magLocked ? geom.adsOffset : geom.shoulderOffset;
  const effTrailDist = trailDistOverride != null ? trailDistOverride : (magLocked ? geom.trailDist - 1.1 : geom.trailDist);
  const fx = -sinY * cosP, fy = sinP, fz = -cosY * cosP;

  const pivotX = mechPos[0] + rx * effShoulder * sign;
  const pivotY = mechPos[1] + geom.pivotHeight;
  const pivotZ = mechPos[2] + rz * effShoulder * sign;
  const camPos = [pivotX - fx * effTrailDist, pivotY - fy * effTrailDist, pivotZ - fz * effTrailDist];
  const lookAt = [pivotX + fx * 90.0, pivotY + fy * 90.0, pivotZ + fz * 90.0];
  return {
    pivot: [pivotX, pivotY, pivotZ],
    camPos, lookAt,
    aimDir: [fx, fy, fz],
    horizRight: [rx, 0, rz],
    effShoulder, effTrailDist,
    pivotHeight: geom.pivotHeight,
  };
}

export function createOceanDome(scene, sharedUniforms) {
  const oceanDomeUniforms = {
    uTopCol: { value: new THREE.Color('#2abed0') },
    uMidCol: { value: new THREE.Color('#0b6e7d') },
    uDeepCol: { value: new THREE.Color('#041b30') },
    uWaterCol: { value: new THREE.Color('#0e9aa7') },
    uSunDir: sharedUniforms.uSunDir,
    uSunColor: sharedUniforms.uSunColor,
    uCausticStrength: sharedUniforms.uCausticStrength,
    uAbyssFade: { value: 1.0 },
    uTime: { value: 0 },
  };

  function syncOceanDomeFromAtmosphere({ fogColor = null, waterColor = null, causticStrength = null, depthM = null } = {}) {
    const fogCol = fogColor || (scene.fog?.color ? scene.fog.color : sharedUniforms.uFogColor.value);
    const watCol = waterColor || sharedUniforms.uWaterColor.value;
    const caust = causticStrength != null ? causticStrength : sharedUniforms.uCausticStrength.value;
    const dM = depthM != null ? depthM : Math.max(0, -sharedUniforms.uCameraWorldPos.value.y);
    const abyssFade = 1.0 - THREE.MathUtils.smoothstep(dM, 175.0, 340.0);
    const sunlitFactor = THREE.MathUtils.clamp(caust, 0.0, 1.25) * abyssFade;

    oceanDomeUniforms.uAbyssFade.value = abyssFade;
    oceanDomeUniforms.uMidCol.value.copy(fogCol);
    oceanDomeUniforms.uWaterCol.value.copy(fogCol).lerp(watCol, abyssFade);
    oceanDomeUniforms.uTopCol.value
      .copy(oceanDomeUniforms.uWaterCol.value)
      .lerp(_domeZenithTint, (0.22 + 0.34 * Math.min(1.0, sunlitFactor)) * abyssFade)
      .multiplyScalar(1.0 + (0.04 + 0.16 * Math.min(1.0, sunlitFactor)) * abyssFade);
    oceanDomeUniforms.uDeepCol.value.copy(fogCol).multiplyScalar(0.46).lerp(_domeAbyssTint, 0.36);
  }

  const oceanDomeGeo = new THREE.SphereGeometry(520, 32, 20);
  const oceanDomeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: oceanDomeUniforms,
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uTopCol; uniform vec3 uMidCol; uniform vec3 uDeepCol; uniform vec3 uWaterCol;
      uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uCausticStrength; uniform float uAbyssFade; uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = vDir / max(length(vDir), 0.0001);
        float y = d.y;
        float upT = smoothstep(0.0, 0.82, max(y, 0.0));
        float upCurve = pow(max(upT, 0.0001), 0.82) * step(0.0001, y);
        float downT = smoothstep(0.0, 0.72, max(-y, 0.0));
        vec3 col = y >= 0.0 ? mix(uMidCol, mix(uWaterCol, uTopCol, 0.65), upCurve) : mix(uMidCol, uDeepCol, downT);
        vec3 sunD = uSunDir / max(length(uSunDir), 0.0001);
        float sunDot = clamp(dot(d, sunD), 0.0, 1.0);
        float horizonLock = smoothstep(0.02, 0.26, y);
        float sunVis = clamp(0.14 + uCausticStrength * 0.86, 0.0, 1.25) * uAbyssFade;
        float mieBroad = pow(max(sunDot, 0.0001), 5.0) * 0.28;
        float mieCore = pow(max(sunDot, 0.0001), 22.0) * 0.36;
        float sunSpot = pow(max(y, 0.0001), 3.4);
        float rays = 0.5 + 0.5 * sin(atan(d.z, d.x) * 9.0 + uTime * 0.45);
        col += (uSunColor * (mieBroad + mieCore) + uTopCol * sunSpot * (0.20 + 0.11 * rays)) * horizonLock * sunVis;
        gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), 1.0);
      }
    `,
  });
  const oceanDomeMesh = new THREE.Mesh(oceanDomeGeo, oceanDomeMat);
  oceanDomeMesh.name = 'IronreefUnderwaterDome';
  oceanDomeMesh.userData.isVistaLayer = true;
  oceanDomeMesh.frustumCulled = false;
  scene.add(oceanDomeMesh);
  return { oceanDomeUniforms, oceanDomeMesh, syncOceanDomeFromAtmosphere };
}

export function createObstructionDitherTracker({ camera, enabled = true, getOccluderMeshes = null } = {}) {
  let ditherEnabled = Boolean(enabled);
  const raycaster = new THREE.Raycaster();
  const rayHits = [];
  const nearOccluders = [];
  let ditherRayAccum = 0.066;
  const currentlyOccluding = new Set();
  const fadedMaterials = new Map();

  function applySafeMaterialFade(mat, fadeVal) {
    if (mat) setObstructionDitherFade(mat, THREE.MathUtils.clamp(fadeVal, 0.0, 1.0));
  }
  function restoreMaterial(mat, rec) {
    if (!mat || !rec) return;
    applySafeMaterialFade(mat, mat.transparent === true ? rec.origOpacity : 1.0);
    fadedMaterials.delete(mat);
  }
  function clearAll() {
    for (const [mat, rec] of Array.from(fadedMaterials.entries())) restoreMaterial(mat, rec);
    currentlyOccluding.clear();
  }
  function update(dt, mechScenePos, explicitOccluders = null) {
    if (!ditherEnabled || !camera) { if (fadedMaterials.size > 0) clearAll(); return; }
    ditherRayAccum += dt;
    if (ditherRayAccum >= 0.066) {
      ditherRayAccum = 0;
      const candidates = Array.isArray(explicitOccluders)
        ? explicitOccluders
        : typeof getOccluderMeshes === 'function' ? getOccluderMeshes() : getSharedChunkManager()?.getOccluderMeshes?.() || null;
      currentlyOccluding.clear();
      if (candidates && candidates.length > 0) {
        _tmpRayTarget.set(mechScenePos.x, mechScenePos.y + 2.2, mechScenePos.z);
        _tmpRayDir.subVectors(_tmpRayTarget, camera.position);
        const dist = _tmpRayDir.length();
        if (dist > 1.8) {
          const maxR2 = (dist + 30.0) * (dist + 30.0);
          const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
          nearOccluders.length = 0;
          for (let i = 0; i < candidates.length; i++) {
            const obj = candidates[i];
            if (!obj || !obj.visible || !obj.matrixWorld) continue;
            const e = obj.matrixWorld.elements;
            const dx = e[12] - cx, dy = e[13] - cy, dz = e[14] - cz;
            if (dx * dx + dy * dy + dz * dz <= maxR2) nearOccluders.push(obj);
          }
          if (nearOccluders.length > 0) {
            _tmpRayDir.multiplyScalar(1.0 / dist);
            raycaster.set(camera.position, _tmpRayDir);
            raycaster.near = 0.2;
            raycaster.far = Math.max(0.5, dist - 1.35);
            rayHits.length = 0;
            raycaster.intersectObjects(nearOccluders, false, rayHits);
            for (let i = 0; i < rayHits.length; i++) {
              const obj = rayHits[i].object;
              if (!obj || !obj.isMesh || obj.isSkinnedMesh || obj.userData?.isVFX || obj.userData?.isCollider) continue;
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (let m = 0; m < mats.length; m++) {
                const mat = mats[m];
                if (!mat) continue;
                currentlyOccluding.add(mat);
                if (!fadedMaterials.has(mat)) {
                  fadedMaterials.set(mat, { fade: mat.transparent === true && typeof mat.opacity === 'number' ? mat.opacity : 1.0, origOpacity: typeof mat.opacity === 'number' ? mat.opacity : 1.0 });
                }
              }
            }
          }
        }
      }
    }
    const expFade = Math.min(1, dt * 12.0), expRestore = 1.0 - Math.exp(-9.5 * dt);
    for (const [mat, rec] of fadedMaterials) {
      if (currentlyOccluding.has(mat)) {
        rec.fade += (0.26 - rec.fade) * expFade;
        applySafeMaterialFade(mat, rec.fade);
        continue;
      }
      const targetVal = mat.transparent === true ? rec.origOpacity : 1.0;
      rec.fade += (targetVal - rec.fade) * expRestore;
      if (Math.abs(rec.fade - targetVal) <= 0.015) restoreMaterial(mat, rec);
      else applySafeMaterialFade(mat, rec.fade);
    }
  }
  return {
    update,
    clearAll,
    setEnabled(val) { ditherEnabled = Boolean(val); if (!ditherEnabled) clearAll(); return ditherEnabled; },
    isEnabled: () => ditherEnabled,
    hasActiveFades: () => fadedMaterials.size > 0,
    getOccludedCount: () => currentlyOccluding.size,
  };
}
