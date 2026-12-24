// Ironreef: Seamless Depth-Graded Ocean Dome, Title/Mech-Bay Showcase Camera & 3P Gameplay Camera Rig
// with Camera Obstruction Dithering/Fade, Smooth Velocity/Boost/Slipstream FOV Surge, and Mag-Lock Stabilization.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { buildBasisFromEuler } from '../sim/physics.mjs';
import { getSharedChunkManager } from '../world/ocean_chunk_manager.mjs';
import { getMenuCameraPose } from '../world/v3_title_stage.mjs';
import { setObstructionDitherFade } from '../rendering/v4_shader_freeze_guard.mjs';

const _domeZenithTint = new THREE.Color('#5be3ee');
const _domeAbyssTint = new THREE.Color('#031024');
const _tmpScenePos = new THREE.Vector3();
const _tmpInterpLpPos = [0, 0, 0];
const _tmpCamDesired = new THREE.Vector3();
const _tmpCamLook = new THREE.Vector3();
const _tmpCamWorld = [0, 0, 0];
const _tmpRayTarget = new THREE.Vector3();
const _tmpRayDir = new THREE.Vector3();
const _tmpHeroBase = new THREE.Vector3();
const _tmpMenuPose = {
  position: new THREE.Vector3(),
  lookAt: new THREE.Vector3(),
  fov: 46,
  mechYaw: -0.26,
  mechYOffset: 0.0,
};

/** Per-frame over-the-shoulder rig geometry guarantees full reticle clearance on every mech width. */
export const FRAME_CAMERA_GEOMETRY = Object.freeze({
  breaker: Object.freeze({ shoulderOffset: 2.65, adsOffset: 2.45, pivotHeight: 3.35, trailDist: 9.2 }),
  goliath: Object.freeze({ shoulderOffset: 3.20, adsOffset: 3.20, pivotHeight: 3.95, trailDist: 10.4 }),
  specter: Object.freeze({ shoulderOffset: 2.35, adsOffset: 2.15, pivotHeight: 3.10, trailDist: 8.6 }),
});

/**
 * Pure parallel-rail elevated shoulder camera pose helper (unit-testable across all pitches/frames).
 * Guarantees center crosshair ray passes at horizontal clearance >= shoulderOffset beside mech center.
 */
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
  const clampedPitch = Math.max(-1.31, Math.min(1.31, Number(pitch) || 0)); // ±75°
  const cosP = Math.cos(clampedPitch);
  const sinP = Math.sin(clampedPitch);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const sign = shoulderSign < 0 ? -1.0 : 1.0;

  // Horizontal right vector orthogonal to yaw (always keeps mech cleanly off-axis regardless of pitch)
  const rx = cosY;
  const rz = -sinY;
  const effShoulder = magLocked ? geom.adsOffset : geom.shoulderOffset;
  const effTrailDist = trailDistOverride != null ? trailDistOverride : (magLocked ? geom.trailDist - 1.1 : geom.trailDist);

  // Unshaken forward aim vector
  const fx = -sinY * cosP;
  const fy = sinP;
  const fz = -cosY * cosP;

  const pivotX = mechPos[0] + rx * effShoulder * sign;
  const pivotY = mechPos[1] + geom.pivotHeight;
  const pivotZ = mechPos[2] + rz * effShoulder * sign;

  const camPos = [pivotX - fx * effTrailDist, pivotY - fy * effTrailDist, pivotZ - fz * effTrailDist];
  const lookAt = [pivotX + fx * 90.0, pivotY + fy * 90.0, pivotZ + fz * 90.0];
  return {
    pivot: [pivotX, pivotY, pivotZ],
    camPos,
    lookAt,
    aimDir: [fx, fy, fz],
    horizRight: [rx, 0, rz],
    effShoulder,
    effTrailDist,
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
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: oceanDomeUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopCol;
      uniform vec3 uMidCol;
      uniform vec3 uDeepCol;
      uniform vec3 uWaterCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uCausticStrength;
      uniform float uAbyssFade;
      uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = vDir / max(length(vDir), 0.0001);
        float y = d.y;
        float upT = smoothstep(0.0, 0.82, max(y, 0.0));
        float upCurve = pow(max(upT, 0.0001), 0.82) * step(0.0001, y);
        float downT = smoothstep(0.0, 0.72, max(-y, 0.0));
        vec3 col = y >= 0.0
          ? mix(uMidCol, mix(uWaterCol, uTopCol, 0.65), upCurve)
          : mix(uMidCol, uDeepCol, downT);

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

  return {
    oceanDomeUniforms,
    oceanDomeMesh,
    syncOceanDomeFromAtmosphere,
  };
}

export function createCameraController({
  camera,
  cameraRig,
  floatingOrigin,
  enableCameraObstructionDither = true,
  getOccluderMeshes = null,
} = {}) {
  let titleCameraSnapped = false;
  const smoothedMenuLookAt = new THREE.Vector3();
  const smoothedGameplayLookAt = new THREE.Vector3();
  let gameplayLookSnapped = false;
  let fovBase = 62;
  let shakeScale = 1.0;
  let motionBlurScale = 0.35;
  let obstructionDitherEnabled = Boolean(enableCameraObstructionDither);
  let smoothedFovDelta = 0;
  let targetShoulderSign = 1.0; // +1 right shoulder, -1 left shoulder
  let smoothedShoulderSign = 1.0;
  let smoothedStrafeLead = 0;
  let recoilPitchKick = 0;
  let recoilYawKick = 0;
  let fovPunchDeg = 0;
  let kineticSlowMoActive = false;
  let divePodTimer = 0;
  const DIVE_POD_INTRO_SEC = 1.6;
  let effectiveTrailDist = 9.2;
  const unshakenAimRay = { origin: [0, -18, 0], dir: [0, 0, -1] };
  const _tmpLockPos = new THREE.Vector3();

  // Zero-allocation raycaster & uniform-only shader dither tracker (NEVER mutates mat.transparent!)
  const raycaster = new THREE.Raycaster();
  const rayHits = [];
  const nearOccluders = [];
  let ditherRayAccum = 0.066;
  const currentlyOccluding = new Set();
  const fadedMaterials = new Map(); // material -> { fade: number, origOpacity: number }

  function applySafeMaterialFade(mat, fadeVal) {
    if (!mat) return;
    const clamped = THREE.MathUtils.clamp(fadeVal, 0.0, 1.0);
    setObstructionDitherFade(mat, clamped);
  }

  function restoreMaterial(mat, rec) {
    if (!mat || !rec) return;
    const restoreVal = mat.transparent === true ? rec.origOpacity : 1.0;
    applySafeMaterialFade(mat, restoreVal);
    fadedMaterials.delete(mat);
  }

  function clearAllObstructionFades() {
    for (const [mat, rec] of Array.from(fadedMaterials.entries())) {
      restoreMaterial(mat, rec);
    }
    currentlyOccluding.clear();
  }

  function updateObstructionDither(dt, mechScenePos, explicitOccluders = null) {
    if (!obstructionDitherEnabled || !camera) {
      if (fadedMaterials.size > 0) clearAllObstructionFades();
      return;
    }

    ditherRayAccum += dt;
    if (ditherRayAccum >= 0.066) {
      ditherRayAccum = 0;
      const candidates = Array.isArray(explicitOccluders)
        ? explicitOccluders
        : typeof getOccluderMeshes === 'function'
          ? getOccluderMeshes()
          : getSharedChunkManager()?.getOccluderMeshes?.() || null;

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
                  fadedMaterials.set(mat, {
                    fade: mat.transparent === true && typeof mat.opacity === 'number' ? mat.opacity : 1.0,
                    origOpacity: typeof mat.opacity === 'number' ? mat.opacity : 1.0,
                  });
                }
              }
            }
          }
        }
      }
    }

    // Smoothly fade active occluders & restore cleared ones every frame (60 Hz)
    const expFade = Math.min(1, dt * 12.0);
    const expRestore = 1.0 - Math.exp(-9.5 * dt);
    for (const [mat, rec] of fadedMaterials) {
      if (currentlyOccluding.has(mat)) {
        rec.fade += (0.26 - rec.fade) * expFade;
        applySafeMaterialFade(mat, rec.fade);
        continue;
      }
      const targetVal = mat.transparent === true ? rec.origOpacity : 1.0;
      rec.fade += (targetVal - rec.fade) * expRestore;
      if (Math.abs(rec.fade - targetVal) <= 0.015) {
        restoreMaterial(mat, rec);
      } else {
        applySafeMaterialFade(mat, rec.fade);
      }
    }
  }

  function resetTitleSnap() {
    titleCameraSnapped = false;
    gameplayLookSnapped = false;
    smoothedStrafeLead = 0;
    clearAllObstructionFades();
  }

  function setFovBase(deg) {
    const val = Number(deg);
    if (Number.isFinite(val)) {
      fovBase = THREE.MathUtils.clamp(val, 48, 92);
    }
    return fovBase;
  }

  function setShakeScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val)) {
      shakeScale = THREE.MathUtils.clamp(val, 0, 2.0);
    }
    return shakeScale;
  }

  function setMotionBlurScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val)) {
      motionBlurScale = THREE.MathUtils.clamp(val, 0, 1.0);
    }
    return motionBlurScale;
  }

  function setObstructionDitherEnabled(enabled) {
    obstructionDitherEnabled = Boolean(enabled);
    if (!obstructionDitherEnabled) clearAllObstructionFades();
    return obstructionDitherEnabled;
  }

  function updateGameplayCamera(
    dt,
    { matchState, lp, elapsedSec, inTitleMode, uiScreen, userFov, userScreenShake, occluderMeshes = null, alpha = 1.0, pendingLookDelta = null, hangarInspect = false } = {}
  ) {
    if (!lp || !matchState) return;

    const effectiveFovBase = Number.isFinite(userFov) ? THREE.MathUtils.clamp(userFov, 48, 92) : fovBase;
    const effectiveShake = Number.isFinite(userScreenShake)
      ? THREE.MathUtils.clamp(userScreenShake, 0, 2.0)
      : shakeScale;
    fovBase = effectiveFovBase;
    shakeScale = effectiveShake;

    const a = THREE.MathUtils.clamp(Number.isFinite(alpha) ? alpha : 1.0, 0, 1);
    let camLpPos = lp.pos;
    if (!inTitleMode && a < 0.999 && Array.isArray(lp.prevPos)) {
      _tmpInterpLpPos[0] = lp.prevPos[0] + (lp.pos[0] - lp.prevPos[0]) * a;
      _tmpInterpLpPos[1] = lp.prevPos[1] + (lp.pos[1] - lp.prevPos[1]) * a;
      _tmpInterpLpPos[2] = lp.prevPos[2] + (lp.pos[2] - lp.prevPos[2]) * a;
      camLpPos = _tmpInterpLpPos;
    }
    floatingOrigin.worldToSceneVec(camLpPos, _tmpScenePos);

    if (hangarInspect) {
      if (fadedMaterials.size > 0) clearAllObstructionFades();
      const zp = Math.max(0, Number(globalThis.__ironreefHangarZoomPulse) || 0);
      globalThis.__ironreefHangarZoomPulse = zp > 0.001 ? zp * Math.exp(-4.8 * dt) : 0;
      const hYaw = (Number(lp.yaw) || 0) - 0.36 + (Number(globalThis.__ironreefHangarYawOffset) || 0);
      const dX = -Math.sin(hYaw), dZ = -Math.cos(hYaw);
      const rX = -Math.cos(hYaw), rZ = Math.sin(hYaw);
      const hDist = 10.6 - zp * 1.15;
      _tmpCamDesired.set(_tmpScenePos.x + dX * hDist, _tmpScenePos.y + 2.45, _tmpScenePos.z + dZ * hDist);
      const hw = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
      const hGround = sampleSeabedHeight(hw[0], hw[2], matchState.seed) - floatingOrigin.originY + 1.35;
      _tmpCamDesired.y = Math.max(hGround, Math.min(-1.2 - floatingOrigin.originY, _tmpCamDesired.y));
      _tmpCamLook.set(_tmpScenePos.x - rX * 2.45, _tmpScenePos.y + 1.85, _tmpScenePos.z - rZ * 2.45);
      camera.fov += (44 - zp * 1.8 - camera.fov) * Math.min(1, dt * 8.0);
      camera.updateProjectionMatrix();
      camera.position.lerp(_tmpCamDesired, Math.min(1, dt * 9.0));
      camera.lookAt(_tmpCamLook);
      return;
    }

    if (inTitleMode) {
      gameplayLookSnapped = false;
      if (fadedMaterials.size > 0) clearAllObstructionFades();
      const reefFloorY = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed) - floatingOrigin.originY;
      _tmpHeroBase.set(_tmpScenePos.x, reefFloorY, _tmpScenePos.z);
      getMenuCameraPose(uiScreen || 'TITLE', elapsedSec, false, _tmpHeroBase, _tmpMenuPose);

      camera.fov += (_tmpMenuPose.fov - camera.fov) * Math.min(1, dt * 5.0);
      camera.updateProjectionMatrix();

      _tmpCamDesired.copy(_tmpMenuPose.position);
      const titleWorld = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
      const titleGroundY =
        sampleSeabedHeight(titleWorld[0], titleWorld[2], matchState.seed) - floatingOrigin.originY + 1.65;
      if (_tmpCamDesired.y < titleGroundY) _tmpCamDesired.y = titleGroundY;
      if (_tmpCamDesired.y > -2.0) _tmpCamDesired.y = -2.0;

      if (!titleCameraSnapped) {
        camera.position.copy(_tmpCamDesired);
        smoothedMenuLookAt.copy(_tmpMenuPose.lookAt);
        titleCameraSnapped = true;
      } else {
        const dollyAlpha = Math.min(1, dt * 4.2);
        camera.position.lerp(_tmpCamDesired, dollyAlpha);
        smoothedMenuLookAt.lerp(_tmpMenuPose.lookAt, dollyAlpha);
      }
      camera.lookAt(smoothedMenuLookAt);
      return;
    }

    // Smooth full -75..+75 deg vertical pitch tracking with zero gimbal flip or body/reticle occlusion
    const pendingYaw = Number.isFinite(pendingLookDelta?.yaw) ? pendingLookDelta.yaw : 0;
    const pendingPitch = Number.isFinite(pendingLookDelta?.pitch) ? pendingLookDelta.pitch : 0;
    const renderYaw = (Number(lp.yaw) || 0) + pendingYaw;
    const clampedPitch = THREE.MathUtils.clamp((Number(lp.pitch) || 0) + pendingPitch, -1.31, 1.31);
    const cosP = Math.cos(clampedPitch);
    const sinP = Math.sin(clampedPitch);
    const basis = buildBasisFromEuler(renderYaw, clampedPitch, 0);
    const magLocked = Boolean(lp.magLocked);
    const speedMps = Array.isArray(lp.vel) ? Math.hypot(lp.vel[0] || 0, lp.vel[1] || 0, lp.vel[2] || 0) : 0;

    // Smooth velocity / boost / slipstream / thermocline FOV surge (up to +7.5 deg, respects comfort toggles)
    let rawSurge = THREE.MathUtils.clamp((speedMps - 8.5) * 0.24, 0, 4.2);
    if (lp.tether?.reeling) rawSurge = Math.max(rawSurge, 4.5);
    if ((lp.overdriveTimer || 0) > 0) rawSurge = Math.max(rawSurge, 5.4);
    if (lp.inSlipstream || lp.inThermocline) rawSurge = Math.max(rawSurge, 6.4);
    if ((lp.boostActiveTimer || 0) > 0) rawSurge = 8.0;
    const expF = (rate) => 1.0 - Math.exp(-rate * dt);
    const comfortFovMult = effectiveShake <= 0.05 ? 0.35 : 0.72 + motionBlurScale * 0.28;
    const slowMoFov = kineticSlowMoActive ? -3.5 : 0;
    // Fast <100ms exponential punch decay capped to <= ±3.5 deg
    fovPunchDeg = THREE.MathUtils.clamp(fovPunchDeg, -3.5, 3.5) * Math.exp(-32.0 * dt);
    // Subtle target-framing FOV awareness without ever pulling center aim off crosshair
    let lockFovBias = 0;
    if (lp.lockTargetId && Array.isArray(matchState.enemies)) {
      const target = matchState.enemies.find((e) => e.id === lp.lockTargetId && e.alive);
      if (target && Array.isArray(target.pos)) {
        floatingOrigin.worldToSceneVec(target.pos, _tmpLockPos);
        const tDist = _tmpLockPos.distanceTo(_tmpScenePos);
        if (tDist < 38) lockFovBias = -1.2;
      }
    }
    const targetFovDelta = (magLocked ? -3.0 : Math.min(7.5, rawSurge * comfortFovMult)) + slowMoFov + fovPunchDeg + lockFovBias;
    smoothedFovDelta += (targetFovDelta - smoothedFovDelta) * expF(6.8);

    const targetFov = THREE.MathUtils.clamp(effectiveFovBase + smoothedFovDelta, 46, 100);
    camera.fov += (targetFov - camera.fov) * expF(7.5);
    camera.updateProjectionMatrix();

    // Parallel-rail elevated over-the-shoulder rig (mech sits cleanly in lower-left/right third, ZERO reticle occlusion!)
    smoothedShoulderSign += (targetShoulderSign - smoothedShoulderSign) * expF(11.0);
    recoilPitchKick *= Math.exp(-18.0 * dt);
    recoilYawKick *= Math.exp(-18.0 * dt);

    const geom = FRAME_CAMERA_GEOMETRY[lp.frameId] || FRAME_CAMERA_GEOMETRY.breaker;
    const uwPull = camera.aspect > 2.1 ? Math.min(1.6, (camera.aspect - 2.1) * 1.05) : 0;
    const baseTrailDist = (magLocked ? geom.trailDist - 1.1 : geom.trailDist) + uwPull + ((lp.boostActiveTimer || 0) > 0 ? 1.6 : lp.inSlipstream ? 0.9 : 0);
    const effShoulder = (magLocked ? geom.adsOffset : geom.shoulderOffset) * smoothedShoulderSign;
    const horizRightX = Math.cos(renderYaw);
    const horizRightZ = -Math.sin(renderYaw);
    const horizBackX = Math.sin(renderYaw);
    const horizBackZ = Math.cos(renderYaw);

    // Smoothly damped subtle strafe lead (<= 0.25m, strictly keeps mech clear of center reticle)
    const rawStrafeSpeed = Array.isArray(lp.vel) ? lp.vel[0] * horizRightX + lp.vel[2] * horizRightZ : 0;
    const targetStrafeLead = THREE.MathUtils.clamp(rawStrafeSpeed * 0.015, -0.25, 0.25);
    smoothedStrafeLead = !gameplayLookSnapped
      ? targetStrafeLead
      : smoothedStrafeLead + (targetStrafeLead - smoothedStrafeLead) * expF(10.0);

    const pivotX = _tmpScenePos.x + horizRightX * (effShoulder + smoothedStrafeLead);
    const pivotY = _tmpScenePos.y + geom.pivotHeight;
    const pivotZ = _tmpScenePos.z + horizRightZ * (effShoulder + smoothedStrafeLead);

    const aimFx = -horizBackX * cosP;
    const aimFy = sinP;
    const aimFz = -horizBackZ * cosP;

    // Non-occluding seabed / surface / landmark collision spring-arm:
    // Shortens effTrailDist along -aimDir while PRESERVING full lateral shoulderOffset!
    let resolvedDist = baseTrailDist;
    const pivWorld = floatingOrigin.sceneToWorldVec({ x: pivotX, y: pivotY, z: pivotZ }, _tmpCamWorld);
    const colliders = matchState.landmarkColliders || [];
    for (let c = 0; c < colliders.length; c++) {
      const col = colliders[c];
      if (!col || !col.pos) continue;
      const rad = (col.radiusM || 5.0) + 0.85;
      // Ray from pivot along -aimDir against collider sphere
      const ocX = pivWorld[0] - col.pos[0];
      const ocY = pivWorld[1] - col.pos[1];
      const ocZ = pivWorld[2] - col.pos[2];
      const b = ocX * -aimFx + ocY * -aimFy + ocZ * -aimFz;
      const cTerm = ocX * ocX + ocY * ocY + ocZ * ocZ - rad * rad;
      if (cTerm <= 0) continue; // pivot itself is already grazing/inside cover edge
      const disc = b * b - cTerm;
      if (disc >= 0) {
        const hitT = -b - Math.sqrt(disc);
        if (hitT > 0.6 && hitT < resolvedDist) {
          resolvedDist = Math.max(2.1, hitT - 0.35);
        }
      }
    }

    // Seabed floor & ocean surface ceiling shorten trail distance along -aimDir (never pulls behind mech spine!)
    const testX = pivotX - aimFx * resolvedDist;
    const testY = pivotY - aimFy * resolvedDist;
    const testZ = pivotZ - aimFz * resolvedDist;
    const testWorldX = testX + floatingOrigin.originX;
    const testWorldZ = testZ + floatingOrigin.originZ;
    const seabedSceneY = sampleSeabedHeight(testWorldX, testWorldZ, matchState.seed) - floatingOrigin.originY + 1.15;
    if (testY < seabedSceneY && aimFy > 0.04) {
      const tFloor = (pivotY - seabedSceneY) / aimFy;
      resolvedDist = Math.min(resolvedDist, Math.max(2.4, tFloor));
    }
    const ceilSceneY = -1.2 - floatingOrigin.originY;
    if (testY > ceilSceneY && aimFy < -0.04) {
      const tCeil = (ceilSceneY - pivotY) / (-aimFy);
      resolvedDist = Math.min(resolvedDist, Math.max(2.4, tCeil));
    }

    // Asymmetric spring-arm damping: fast pull-in to avoid clipping, smooth recovery without pumping
    if (!gameplayLookSnapped) {
      effectiveTrailDist = resolvedDist;
    } else if (resolvedDist < effectiveTrailDist) {
      effectiveTrailDist += (resolvedDist - effectiveTrailDist) * expF(28.0);
    } else {
      effectiveTrailDist += (resolvedDist - effectiveTrailDist) * expF(7.5);
    }
    _tmpCamDesired.set(
      pivotX - aimFx * effectiveTrailDist,
      pivotY - aimFy * effectiveTrailDist,
      pivotZ - aimFz * effectiveTrailDist
    );
    const postWorldX = _tmpCamDesired.x + floatingOrigin.originX;
    const postWorldZ = _tmpCamDesired.z + floatingOrigin.originZ;
    const postGroundY = sampleSeabedHeight(postWorldX, postWorldZ, matchState.seed) - floatingOrigin.originY + 1.15;
    if (_tmpCamDesired.y < postGroundY) _tmpCamDesired.y = postGroundY;
    if (_tmpCamDesired.y > ceilSceneY) _tmpCamDesired.y = ceilSceneY;

    if (divePodTimer > 0) {
      divePodTimer = Math.max(0, divePodTimer - dt);
      const u = divePodTimer / DIVE_POD_INTRO_SEC; // 1 -> 0
      const ease = u * u * u;
      _tmpCamDesired.y += ease * 13.5;
      _tmpCamDesired.x += horizBackX * ease * 9.0;
      _tmpCamDesired.z += horizBackZ * ease * 9.0;
    }

    // Zero-lag orbital camera placement around the mech anchor (eliminates chord-swing whip & post-stop drift)
    camera.position.copy(_tmpCamDesired);
    const clampedCurY = Math.max(postGroundY - 0.15, Math.min(ceilSceneY + 0.15, camera.position.y));
    camera.position.y = clampedCurY;

    cameraRig.trauma = Math.max(0, cameraRig.trauma - dt * (magLocked ? 2.4 : 1.6));
    const magStabilize = magLocked ? 0.45 : 1.0;
    const shakeSq = cameraRig.trauma * cameraRig.trauma * effectiveShake * magStabilize;

    // Unshaken forward aim target & exact center-pixel ray (zero lag vs rendered camera.position!)
    const lookDist = 90.0;
    const unshakenLookX = pivotX + aimFx * lookDist;
    const unshakenLookY = pivotY + aimFy * lookDist;
    const unshakenLookZ = pivotZ + aimFz * lookDist;
    const urx = unshakenLookX - camera.position.x;
    const ury = unshakenLookY - camera.position.y;
    const urz = unshakenLookZ - camera.position.z;
    const urLen = Math.hypot(urx, ury, urz) || 1.0;

    unshakenAimRay.origin[0] = camera.position.x + floatingOrigin.originX;
    unshakenAimRay.origin[1] = camera.position.y + floatingOrigin.originY;
    unshakenAimRay.origin[2] = camera.position.z + floatingOrigin.originZ;
    unshakenAimRay.dir[0] = urx / urLen;
    unshakenAimRay.dir[1] = ury / urLen;
    unshakenAimRay.dir[2] = urz / urLen;

    // Parallel-rail look target snapped immediately on mouse look (eliminates rapid-snap aim lag)
    _tmpCamLook.set(
      unshakenLookX + basis.right[0] * (recoilYawKick * 4.0),
      unshakenLookY + recoilPitchKick * lookDist,
      unshakenLookZ + basis.right[2] * (recoilYawKick * 4.0)
    );
    smoothedGameplayLookAt.copy(_tmpCamLook);
    gameplayLookSnapped = true;
    camera.lookAt(smoothedGameplayLookAt);
    // Rotational trauma^2 shake ONLY (never shifts camera.position or unshakenAimRay!)
    if (shakeSq > 0.002) {
      const sYaw = (Math.sin(elapsedSec * 41.3) * 0.65 + Math.sin(elapsedSec * 73.1) * 0.35) * shakeSq * 0.022;
      const sPitch = (Math.cos(elapsedSec * 49.7) * 0.65 + Math.sin(elapsedSec * 83.9) * 0.35) * shakeSq * 0.018;
      const sRoll = Math.sin(elapsedSec * 31.1) * shakeSq * 0.016;
      camera.rotateY(sYaw);
      camera.rotateX(sPitch);
      camera.rotateZ(sRoll);
    }

    updateObstructionDither(dt, _tmpScenePos, occluderMeshes);
  }

  function resetGameplaySnap() {
    gameplayLookSnapped = false;
    smoothedStrafeLead = 0;
  }

  return {
    resetTitleSnap,
    resetGameplaySnap,
    updateGameplayCamera,
    setFovBase,
    setShakeScale,
    triggerDivePodIntro() { divePodTimer = DIVE_POD_INTRO_SEC; },
    skipDivePodIntro() { divePodTimer = 0; },
    isDivePodIntroActive: () => divePodTimer > 0,
    setMotionBlurScale,
    setObstructionDitherEnabled,
    toggleShoulderSide: () => {
      targetShoulderSign = targetShoulderSign > 0 ? -1.0 : 1.0;
      return targetShoulderSign > 0 ? 'right' : 'left';
    },
    getShoulderSide: () => (targetShoulderSign > 0 ? 'right' : 'left'),
    addRecoilKick: (pitchRad = 0.018, yawRad = 0) => {
      recoilPitchKick = THREE.MathUtils.clamp(recoilPitchKick + pitchRad, -0.14, 0.14);
      recoilYawKick = THREE.MathUtils.clamp(recoilYawKick + yawRad, -0.10, 0.10);
    },
    addFovPunch: (deg = 2.0) => {
      fovPunchDeg = THREE.MathUtils.clamp(fovPunchDeg + deg, -4.0, 5.0);
    },
    setKineticSlowMo: (active) => {
      kineticSlowMoActive = Boolean(active);
    },
    getCameraState: () => ({
      fov: camera?.fov ?? fovBase,
      fovBase,
      fovSurgeDelta: +smoothedFovDelta.toFixed(2),
      shoulderSide: targetShoulderSign > 0 ? 'right' : 'left',
      effectiveTrailDist: +effectiveTrailDist.toFixed(2),
      unshakenAimRay: { origin: [...unshakenAimRay.origin], dir: [...unshakenAimRay.dir] },
      shakeScale,
      motionBlurScale,
      obstructionDitherEnabled,
      occludedCount: currentlyOccluding.size,
    }),
    getEffectiveTrailDist: () => effectiveTrailDist,
    getUnshakenAimRay: () => unshakenAimRay,
    dispose: clearAllObstructionFades,
  };
}
