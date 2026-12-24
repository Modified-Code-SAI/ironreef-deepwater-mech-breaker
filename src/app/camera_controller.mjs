// Ironreef: Title/Mech-Bay Showcase Camera & 3P Gameplay Camera Rig.
// Shoulder pose math, ocean dome, and obstruction dither tracker live in `./camera_dome_and_pose.mjs`.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { buildBasisFromEuler } from '../sim/physics.mjs';
import { getMenuCameraPose } from '../world/v3_title_stage.mjs';
import {
  FRAME_CAMERA_GEOMETRY,
  computeShoulderCameraPose,
  createObstructionDitherTracker,
  createOceanDome,
} from './camera_dome_and_pose.mjs';

export { FRAME_CAMERA_GEOMETRY, computeShoulderCameraPose, createOceanDome };

const _tmpScenePos = new THREE.Vector3();
const _tmpInterpLpPos = [0, 0, 0];
const _tmpCamDesired = new THREE.Vector3();
const _tmpCamLook = new THREE.Vector3();
const _tmpCamWorld = [0, 0, 0];
const _tmpHeroBase = new THREE.Vector3();
const _tmpLockPos = new THREE.Vector3();
const _tmpMenuPose = {
  position: new THREE.Vector3(),
  lookAt: new THREE.Vector3(),
  fov: 46,
  mechYaw: -0.26,
  mechYOffset: 0.0,
};

export function createCameraController({
  camera,
  cameraRig,
  floatingOrigin,
  enableCameraObstructionDither = true,
  getOccluderMeshes = null,
} = {}) {
  let titleCameraSnapped = false;
  let wasHangarInspect = false;
  const smoothedMenuLookAt = new THREE.Vector3();
  const smoothedGameplayLookAt = new THREE.Vector3();
  const smoothedCinematicLookAt = new THREE.Vector3();
  const cinematicFocus = {
    active: false,
    camWorldPos: [0, -18, 0],
    lookAtWorldPos: [0, -18, -20],
    fov: 50,
    blendRate: 4.5,
    snapped: false,
  };
  let gameplayLookSnapped = false;
  let fovBase = 62;
  let shakeScale = 1.0;
  let motionBlurScale = 0.35;
  let smoothedFovDelta = 0;
  let targetShoulderSign = 1.0;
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

  const ditherTracker = createObstructionDitherTracker({
    camera,
    enabled: enableCameraObstructionDither,
    getOccluderMeshes,
  });

  function clearAllObstructionFades() { ditherTracker.clearAll(); }

  function resetTitleSnap() {
    titleCameraSnapped = false;
    gameplayLookSnapped = false;
    smoothedStrafeLead = 0;
    ditherTracker.clearAll();
  }

  function setFovBase(deg) {
    const val = Number(deg);
    if (Number.isFinite(val)) fovBase = THREE.MathUtils.clamp(val, 48, 92);
    return fovBase;
  }

  function setShakeScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val)) shakeScale = THREE.MathUtils.clamp(val, 0, 2.0);
    return shakeScale;
  }

  function setMotionBlurScale(scale) {
    const val = Number(scale);
    if (Number.isFinite(val)) motionBlurScale = THREE.MathUtils.clamp(val, 0, 1.0);
    return motionBlurScale;
  }

  function setObstructionDitherEnabled(enabled) {
    return ditherTracker.setEnabled(enabled);
  }

  function updateGameplayCamera(
    dt,
    { matchState, lp, elapsedSec, inTitleMode, uiScreen, userFov, userScreenShake, occluderMeshes = null, alpha = 1.0, pendingLookDelta = null, hangarInspect = false } = {}
  ) {
    if (!lp || !matchState) return;
    fovBase = Number.isFinite(userFov) ? THREE.MathUtils.clamp(userFov, 48, 92) : fovBase;
    shakeScale = Number.isFinite(userScreenShake) ? THREE.MathUtils.clamp(userScreenShake, 0, 2.0) : shakeScale;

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
      if (ditherTracker.hasActiveFades()) ditherTracker.clearAll();
      const zp = Math.max(0, Number(globalThis.__ironreefHangarZoomPulse) || 0);
      globalThis.__ironreefHangarZoomPulse = zp > 0.001 ? zp * Math.exp(-4.8 * dt) : 0;
      const hYaw = (Number(lp.yaw) || 0) - 0.34 + (Number(globalThis.__ironreefHangarYawOffset) || 0);
      const dX = -Math.sin(hYaw), dZ = -Math.cos(hYaw), rX = -Math.cos(hYaw), rZ = Math.sin(hYaw);
      const hDist = 12.6 - zp * 1.15;
      _tmpCamDesired.set(_tmpScenePos.x + dX * hDist, _tmpScenePos.y + 3.45, _tmpScenePos.z + dZ * hDist);
      const hw = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
      const hGround = sampleSeabedHeight(hw[0], hw[2], matchState.seed) - floatingOrigin.originY + 1.35;
      _tmpCamDesired.y = Math.max(hGround, Math.min(-1.2 - floatingOrigin.originY, _tmpCamDesired.y));
      _tmpCamLook.set(_tmpScenePos.x - rX * 2.15, _tmpScenePos.y + 2.85, _tmpScenePos.z - rZ * 2.15);
      const nextHFov = !wasHangarInspect ? 47 : camera.fov + (47 - zp * 1.8 - camera.fov) * Math.min(1, dt * 8.0);
      if (Math.abs(nextHFov - camera.fov) > 0.01) { camera.fov = nextHFov; camera.updateProjectionMatrix(); }
      if (!wasHangarInspect) { camera.position.copy(_tmpCamDesired); wasHangarInspect = true; }
      else camera.position.lerp(_tmpCamDesired, Math.min(1, dt * 9.0));
      camera.lookAt(_tmpCamLook);
      return;
    }
    wasHangarInspect = false;

    if (cinematicFocus.active) {
      if (ditherTracker.hasActiveFades()) ditherTracker.clearAll();
      floatingOrigin.worldToSceneVec(cinematicFocus.camWorldPos, _tmpCamDesired);
      floatingOrigin.worldToSceneVec(cinematicFocus.lookAtWorldPos, _tmpCamLook);
      const cinGround = sampleSeabedHeight(cinematicFocus.camWorldPos[0], cinematicFocus.camWorldPos[2], matchState.seed) - floatingOrigin.originY + 1.5;
      _tmpCamDesired.y = Math.max(cinGround, Math.min(-1.4 - floatingOrigin.originY, _tmpCamDesired.y));
      const cAlpha = cinematicFocus.snapped ? Math.min(1, dt * cinematicFocus.blendRate) : 1.0;
      const nextCFov = camera.fov + (cinematicFocus.fov - camera.fov) * cAlpha;
      if (Math.abs(nextCFov - camera.fov) > 0.01) { camera.fov = nextCFov; camera.updateProjectionMatrix(); }
      if (!cinematicFocus.snapped) {
        camera.position.copy(_tmpCamDesired);
        smoothedCinematicLookAt.copy(_tmpCamLook);
        cinematicFocus.snapped = true;
      } else {
        camera.position.lerp(_tmpCamDesired, cAlpha);
        smoothedCinematicLookAt.lerp(_tmpCamLook, cAlpha);
      }
      camera.lookAt(smoothedCinematicLookAt);
      gameplayLookSnapped = false;
      return;
    }

    if (inTitleMode) {
      gameplayLookSnapped = false;
      if (ditherTracker.hasActiveFades()) ditherTracker.clearAll();
      const reefFloorY = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed) - floatingOrigin.originY;
      _tmpHeroBase.set(_tmpScenePos.x, reefFloorY, _tmpScenePos.z);
      getMenuCameraPose(uiScreen || 'TITLE', elapsedSec, false, _tmpHeroBase, _tmpMenuPose);
      const nextMFov = camera.fov + (_tmpMenuPose.fov - camera.fov) * Math.min(1, dt * 5.0);
      if (Math.abs(nextMFov - camera.fov) > 0.01) { camera.fov = nextMFov; camera.updateProjectionMatrix(); }

      _tmpCamDesired.copy(_tmpMenuPose.position);
      const titleWorld = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
      const titleGroundY = sampleSeabedHeight(titleWorld[0], titleWorld[2], matchState.seed) - floatingOrigin.originY + 1.65;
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

    const pendingYaw = Number.isFinite(pendingLookDelta?.yaw) ? pendingLookDelta.yaw : 0;
    const pendingPitch = Number.isFinite(pendingLookDelta?.pitch) ? pendingLookDelta.pitch : 0;
    const renderYaw = (Number(lp.yaw) || 0) + pendingYaw;
    const clampedPitch = THREE.MathUtils.clamp((Number(lp.pitch) || 0) + pendingPitch, -1.31, 1.31);
    const cosP = Math.cos(clampedPitch), sinP = Math.sin(clampedPitch);
    const basis = buildBasisFromEuler(renderYaw, clampedPitch, 0);
    const magLocked = Boolean(lp.magLocked);
    const speedMps = Array.isArray(lp.vel) ? Math.hypot(lp.vel[0] || 0, lp.vel[1] || 0, lp.vel[2] || 0) : 0;

    let rawSurge = THREE.MathUtils.clamp((speedMps - 8.5) * 0.24, 0, 4.2);
    if (lp.tether?.reeling) rawSurge = Math.max(rawSurge, 4.5);
    if ((lp.overdriveTimer || 0) > 0) rawSurge = Math.max(rawSurge, 5.4);
    if (lp.inSlipstream || lp.inThermocline) rawSurge = Math.max(rawSurge, 6.4);
    if ((lp.boostActiveTimer || 0) > 0) rawSurge = 8.0;
    const expF = (rate) => 1.0 - Math.exp(-rate * dt);
    const comfortFovMult = shakeScale <= 0.05 ? 0.35 : 0.72 + motionBlurScale * 0.28;
    const slowMoFov = kineticSlowMoActive ? -3.5 : 0;
    fovPunchDeg = THREE.MathUtils.clamp(fovPunchDeg, -3.5, 3.5) * Math.exp(-32.0 * dt);
    let lockFovBias = 0;
    if (lp.lockTargetId && Array.isArray(matchState.enemies)) {
      const target = matchState.enemies.find((e) => e.id === lp.lockTargetId && e.alive);
      if (target && Array.isArray(target.pos)) {
        floatingOrigin.worldToSceneVec(target.pos, _tmpLockPos);
        if (_tmpLockPos.distanceTo(_tmpScenePos) < 38) lockFovBias = -1.2;
      }
    }
    const targetFovDelta = (magLocked ? -3.0 : Math.min(7.5, rawSurge * comfortFovMult)) + slowMoFov + fovPunchDeg + lockFovBias;
    smoothedFovDelta += (targetFovDelta - smoothedFovDelta) * expF(6.8);
    const nextGFov = camera.fov + (THREE.MathUtils.clamp(fovBase + smoothedFovDelta, 46, 100) - camera.fov) * expF(7.5);
    if (Math.abs(nextGFov - camera.fov) > 0.01) { camera.fov = nextGFov; camera.updateProjectionMatrix(); }

    smoothedShoulderSign += (targetShoulderSign - smoothedShoulderSign) * expF(11.0);
    recoilPitchKick *= Math.exp(-18.0 * dt);
    recoilYawKick *= Math.exp(-18.0 * dt);

    const geom = FRAME_CAMERA_GEOMETRY[lp.frameId] || FRAME_CAMERA_GEOMETRY.breaker;
    const uwPull = camera.aspect > 2.1 ? Math.min(1.6, (camera.aspect - 2.1) * 1.05) : 0;
    const baseTrailDist = (magLocked ? geom.trailDist - 1.1 : geom.trailDist) + uwPull + ((lp.boostActiveTimer || 0) > 0 ? 1.6 : lp.inSlipstream ? 0.9 : 0);
    const effShoulder = (magLocked ? geom.adsOffset : geom.shoulderOffset) * smoothedShoulderSign;
    const horizRightX = Math.cos(renderYaw), horizRightZ = -Math.sin(renderYaw);
    const horizBackX = Math.sin(renderYaw), horizBackZ = Math.cos(renderYaw);

    const rawStrafeSpeed = Array.isArray(lp.vel) ? lp.vel[0] * horizRightX + lp.vel[2] * horizRightZ : 0;
    const targetStrafeLead = THREE.MathUtils.clamp(rawStrafeSpeed * 0.015, -0.25, 0.25);
    smoothedStrafeLead = !gameplayLookSnapped ? targetStrafeLead : smoothedStrafeLead + (targetStrafeLead - smoothedStrafeLead) * expF(10.0);

    const pivotX = _tmpScenePos.x + horizRightX * (effShoulder + smoothedStrafeLead);
    const pivotY = _tmpScenePos.y + geom.pivotHeight;
    const pivotZ = _tmpScenePos.z + horizRightZ * (effShoulder + smoothedStrafeLead);
    const aimFx = -horizBackX * cosP, aimFy = sinP, aimFz = -horizBackZ * cosP;

    let resolvedDist = baseTrailDist;
    const pivWorld = floatingOrigin.sceneToWorldVec({ x: pivotX, y: pivotY, z: pivotZ }, _tmpCamWorld);
    const colliders = matchState.landmarkColliders || [];
    for (let c = 0; c < colliders.length; c++) {
      const col = colliders[c];
      if (!col || !col.pos) continue;
      const rad = (col.radiusM || 5.0) + 0.85;
      const ocX = pivWorld[0] - col.pos[0], ocY = pivWorld[1] - col.pos[1], ocZ = pivWorld[2] - col.pos[2];
      const b = ocX * -aimFx + ocY * -aimFy + ocZ * -aimFz;
      const cTerm = ocX * ocX + ocY * ocY + ocZ * ocZ - rad * rad;
      if (cTerm <= 0) {
        resolvedDist = Math.min(resolvedDist, Math.max(2.1, Math.min(baseTrailDist, 3.2)));
        continue;
      }
      const disc = b * b - cTerm;
      if (disc >= 0) {
        const hitT = -b - Math.sqrt(disc);
        if (hitT > 0.6 && hitT < resolvedDist) resolvedDist = Math.max(2.1, hitT - 0.35);
      }
    }

    for (const frac of [0.4, 0.7, 1.0]) {
      const sampleD = resolvedDist * frac;
      const sx = pivotX - aimFx * sampleD, sy = pivotY - aimFy * sampleD, sz = pivotZ - aimFz * sampleD;
      const sFloor = sampleSeabedHeight(sx + floatingOrigin.originX, sz + floatingOrigin.originZ, matchState.seed) - floatingOrigin.originY + 1.15;
      if (sy < sFloor) {
        const safeD = aimFy > 0.04 ? Math.max(2.2, (pivotY - sFloor) / aimFy) : Math.max(2.2, sampleD - 0.6);
        resolvedDist = Math.min(resolvedDist, safeD);
      }
    }
    const testY = pivotY - aimFy * resolvedDist;
    const ceilSceneY = -1.2 - floatingOrigin.originY;
    if (testY > ceilSceneY && aimFy < -0.04) resolvedDist = Math.min(resolvedDist, Math.max(2.4, (ceilSceneY - pivotY) / (-aimFy)));

    if (!gameplayLookSnapped) effectiveTrailDist = resolvedDist;
    else if (resolvedDist < effectiveTrailDist) effectiveTrailDist += (resolvedDist - effectiveTrailDist) * expF(28.0);
    else effectiveTrailDist += (resolvedDist - effectiveTrailDist) * expF(7.5);

    _tmpCamDesired.set(pivotX - aimFx * effectiveTrailDist, pivotY - aimFy * effectiveTrailDist, pivotZ - aimFz * effectiveTrailDist);
    const postGroundY = sampleSeabedHeight(_tmpCamDesired.x + floatingOrigin.originX, _tmpCamDesired.z + floatingOrigin.originZ, matchState.seed) - floatingOrigin.originY + 1.15;
    if (_tmpCamDesired.y < postGroundY) _tmpCamDesired.y = postGroundY;
    if (_tmpCamDesired.y > ceilSceneY) _tmpCamDesired.y = ceilSceneY;

    if (divePodTimer > 0) {
      divePodTimer = Math.max(0, divePodTimer - dt);
      const u = divePodTimer / DIVE_POD_INTRO_SEC, ease = u * u * u;
      _tmpCamDesired.y += ease * 13.5; _tmpCamDesired.x += horizBackX * ease * 9.0; _tmpCamDesired.z += horizBackZ * ease * 9.0;
    }

    camera.position.copy(_tmpCamDesired);
    camera.position.y = Math.max(postGroundY - 0.15, Math.min(ceilSceneY + 0.15, camera.position.y));

    cameraRig.trauma = Math.max(0, cameraRig.trauma - dt * (magLocked ? 2.4 : 1.6));
    const shakeSq = cameraRig.trauma * cameraRig.trauma * shakeScale * (magLocked ? 0.45 : 1.0);
    const lookDist = 90.0;
    const unshakenLookX = pivotX + aimFx * lookDist, unshakenLookY = pivotY + aimFy * lookDist, unshakenLookZ = pivotZ + aimFz * lookDist;
    const urx = unshakenLookX - camera.position.x, ury = unshakenLookY - camera.position.y, urz = unshakenLookZ - camera.position.z;
    const urLen = Math.hypot(urx, ury, urz) || 1.0;

    unshakenAimRay.origin[0] = camera.position.x + floatingOrigin.originX;
    unshakenAimRay.origin[1] = camera.position.y + floatingOrigin.originY;
    unshakenAimRay.origin[2] = camera.position.z + floatingOrigin.originZ;
    unshakenAimRay.dir[0] = urx / urLen; unshakenAimRay.dir[1] = ury / urLen; unshakenAimRay.dir[2] = urz / urLen;

    _tmpCamLook.set(unshakenLookX + basis.right[0] * (recoilYawKick * 4.0), unshakenLookY + recoilPitchKick * lookDist, unshakenLookZ + basis.right[2] * (recoilYawKick * 4.0));
    smoothedGameplayLookAt.copy(_tmpCamLook);
    gameplayLookSnapped = true;
    camera.lookAt(smoothedGameplayLookAt);
    if (shakeSq > 0.002) {
      camera.rotateY((Math.sin(elapsedSec * 41.3) * 0.65 + Math.sin(elapsedSec * 73.1) * 0.35) * shakeSq * 0.022);
      camera.rotateX((Math.cos(elapsedSec * 49.7) * 0.65 + Math.sin(elapsedSec * 83.9) * 0.35) * shakeSq * 0.018);
      camera.rotateZ(Math.sin(elapsedSec * 31.1) * shakeSq * 0.016);
    }
    ditherTracker.update(dt, _tmpScenePos, occluderMeshes);
  }

  function resetGameplaySnap() {
    gameplayLookSnapped = false;
    smoothedStrafeLead = 0;
    smoothedFovDelta = 0;
    fovPunchDeg = 0;
    recoilPitchKick = 0;
    recoilYawKick = 0;
    divePodTimer = 0;
    wasHangarInspect = false;
    cinematicFocus.active = false;
    cinematicFocus.snapped = false;
    effectiveTrailDist = 9.2;
    if (camera) {
      camera.fov = fovBase;
      camera.updateProjectionMatrix();
    }
    ditherTracker.clearAll();
  }

  function setCinematicFocus({ active = true, camWorldPos = null, lookAtWorldPos = null, fov = 50, snap = false, blendRate = 4.5 } = {}) {
    if (!active) {
      cinematicFocus.active = false;
      cinematicFocus.snapped = false;
      resetGameplaySnap();
      return;
    }
    if (Array.isArray(camWorldPos) && camWorldPos.length >= 3) {
      cinematicFocus.camWorldPos[0] = camWorldPos[0];
      cinematicFocus.camWorldPos[1] = camWorldPos[1];
      cinematicFocus.camWorldPos[2] = camWorldPos[2];
    }
    if (Array.isArray(lookAtWorldPos) && lookAtWorldPos.length >= 3) {
      cinematicFocus.lookAtWorldPos[0] = lookAtWorldPos[0];
      cinematicFocus.lookAtWorldPos[1] = lookAtWorldPos[1];
      cinematicFocus.lookAtWorldPos[2] = lookAtWorldPos[2];
    }
    cinematicFocus.fov = THREE.MathUtils.clamp(Number(fov) || 50, 38, 78);
    cinematicFocus.blendRate = Math.max(1.5, Math.min(14.0, Number(blendRate) || 4.5));
    if (snap || !cinematicFocus.active) cinematicFocus.snapped = false;
    cinematicFocus.active = true;
  }

  return {
    camera,
    resetTitleSnap,
    resetGameplaySnap,
    setCinematicFocus,
    clearCinematicFocus: () => setCinematicFocus({ active: false }),
    isCinematicFocusActive: () => cinematicFocus.active,
    updateGameplayCamera, setFovBase, setShakeScale,
    triggerDivePodIntro() { divePodTimer = DIVE_POD_INTRO_SEC; },
    skipDivePodIntro() { divePodTimer = 0; },
    isDivePodIntroActive: () => divePodTimer > 0,
    setMotionBlurScale, setObstructionDitherEnabled,
    toggleShoulderSide: () => ((targetShoulderSign = targetShoulderSign > 0 ? -1.0 : 1.0) > 0 ? 'right' : 'left'),
    getShoulderSide: () => (targetShoulderSign > 0 ? 'right' : 'left'),
    addRecoilKick: (pitchRad = 0.018, yawRad = 0) => {
      recoilPitchKick = THREE.MathUtils.clamp(recoilPitchKick + pitchRad, -0.14, 0.14);
      recoilYawKick = THREE.MathUtils.clamp(recoilYawKick + yawRad, -0.10, 0.10);
    },
    addFovPunch: (deg = 2.0) => { fovPunchDeg = THREE.MathUtils.clamp(fovPunchDeg + deg, -4.0, 5.0); },
    setKineticSlowMo: (active) => { kineticSlowMoActive = Boolean(active); },
    getCameraState: () => ({
      fov: camera?.fov ?? fovBase, fovBase,
      fovSurgeDelta: +smoothedFovDelta.toFixed(2),
      shoulderSide: targetShoulderSign > 0 ? 'right' : 'left',
      effectiveTrailDist: +effectiveTrailDist.toFixed(2),
      unshakenAimRay: { origin: [...unshakenAimRay.origin], dir: [...unshakenAimRay.dir] },
      shakeScale, motionBlurScale,
      obstructionDitherEnabled: ditherTracker.isEnabled(),
      occludedCount: ditherTracker.getOccludedCount(),
    }),
    getEffectiveTrailDist: () => effectiveTrailDist,
    getUnshakenAimRay: () => unshakenAimRay,
    clearAllObstructionFades,
    dispose: clearAllObstructionFades,
  };
}
