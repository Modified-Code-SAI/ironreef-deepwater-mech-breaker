// Ironreef: Seamless Depth-Graded Ocean Dome, Title/Mech-Bay Showcase Camera & 3P Gameplay Camera Rig.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { buildBasisFromEuler } from '../sim/physics.mjs';

const _domeZenithTint = new THREE.Color('#5be3ee');
const _domeAbyssTint = new THREE.Color('#031024');
const _tmpScenePos = new THREE.Vector3();
const _tmpCamDesired = new THREE.Vector3();
const _tmpCamLook = new THREE.Vector3();
const _tmpCamWorld = [0, 0, 0];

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

  const oceanDomeGeo = new THREE.SphereGeometry(520, 40, 24);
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

export function createCameraController({ camera, cameraRig, floatingOrigin }) {
  let titleCameraSnapped = false;

  function resetTitleSnap() {
    titleCameraSnapped = false;
  }

  function updateGameplayCamera(dt, { matchState, lp, elapsedSec, inTitleMode, uiScreen, userFov, userScreenShake }) {
    if (!lp || !matchState) return;

    floatingOrigin.worldToSceneVec(lp.pos, _tmpScenePos);

    if (inTitleMode) {
      const reefFloorY = sampleSeabedHeight(lp.pos[0], lp.pos[2], matchState.seed) - floatingOrigin.originY;
      const mechDisplayY = reefFloorY + 3.2 + Math.sin(elapsedSec * 1.35) * 0.22;
      const isMechBay = uiScreen === 'MECH_BAY';
      const targetFov = isMechBay ? 45 : 50;
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5.0);
      camera.updateProjectionMatrix();

      const orbitAng = elapsedSec * (isMechBay ? 0.28 : 0.14);
      const distMult = isMechBay ? 0.84 : 1.0;
      _tmpCamDesired.set(
        _tmpScenePos.x + (4.35 + Math.sin(orbitAng) * 1.15) * distMult,
        mechDisplayY + 2.05 + Math.sin(elapsedSec * 0.45) * 0.18,
        _tmpScenePos.z + (-7.65 + Math.cos(orbitAng) * 0.85) * distMult
      );
      const titleWorld = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
      const titleGroundY =
        sampleSeabedHeight(titleWorld[0], titleWorld[2], matchState.seed) - floatingOrigin.originY + 2.0;
      if (_tmpCamDesired.y < titleGroundY) _tmpCamDesired.y = titleGroundY;
      if (_tmpCamDesired.y > -2.5) _tmpCamDesired.y = -2.5;

      if (!titleCameraSnapped) {
        camera.position.copy(_tmpCamDesired);
        titleCameraSnapped = true;
      } else {
        camera.position.lerp(_tmpCamDesired, Math.min(1, dt * 3.8));
      }
      camera.lookAt(_tmpScenePos.x + (isMechBay ? 1.45 : 1.85), mechDisplayY + 1.95, _tmpScenePos.z + 1.8);
      return;
    }

    const basis = buildBasisFromEuler(lp.yaw, lp.pitch, 0);
    const boostFovAdd = lp.boostActiveTimer > 0 ? 7.5 : lp.tether?.reeling ? 4.5 : 0;
    camera.fov += (userFov + boostFovAdd - camera.fov) * Math.min(1, dt * 7.5);
    camera.updateProjectionMatrix();

    const trailDist = 9.2 + (lp.boostActiveTimer > 0 ? 1.8 : 0);
    _tmpCamDesired.set(
      _tmpScenePos.x - basis.forward[0] * trailDist + basis.right[0] * 1.4,
      _tmpScenePos.y - basis.forward[1] * trailDist + 3.2,
      _tmpScenePos.z - basis.forward[2] * trailDist + basis.right[2] * 1.4
    );

    const camWorld = floatingOrigin.sceneToWorldVec(_tmpCamDesired, _tmpCamWorld);
    const colliders = matchState.landmarkColliders || [];
    for (let c = 0; c < colliders.length; c++) {
      const col = colliders[c];
      const minR = (col.radiusM || 5.0) + 1.5;
      const dx = camWorld[0] - col.pos[0];
      const dy = camWorld[1] - col.pos[1];
      const dz = camWorld[2] - col.pos[2];
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > 0.0001 && dSq < minR * minR) {
        const d = Math.sqrt(dSq);
        const push = minR - d;
        _tmpCamDesired.x += (dx / d) * push;
        _tmpCamDesired.y += (dy / d) * push;
        _tmpCamDesired.z += (dz / d) * push;
        camWorld[0] += (dx / d) * push;
        camWorld[1] += (dy / d) * push;
        camWorld[2] += (dz / d) * push;
      }
    }
    const camGroundY = sampleSeabedHeight(camWorld[0], camWorld[2], matchState.seed) - floatingOrigin.originY + 1.8;
    if (_tmpCamDesired.y < camGroundY) _tmpCamDesired.y = camGroundY;
    if (_tmpCamDesired.y > -1.2) _tmpCamDesired.y = -1.2;

    camera.position.lerp(_tmpCamDesired, Math.min(1, dt * 9.5));

    cameraRig.trauma = Math.max(0, cameraRig.trauma - dt * 1.6);
    const shake = cameraRig.trauma * cameraRig.trauma * 0.42 * userScreenShake;
    if (shake > 0.002) {
      camera.position.x += Math.sin(elapsedSec * 47.0) * shake;
      camera.position.y += Math.cos(elapsedSec * 53.0) * shake;
    }

    _tmpCamLook.set(
      _tmpScenePos.x + basis.forward[0] * 18.0,
      _tmpScenePos.y + 2.2 + basis.forward[1] * 14.0,
      _tmpScenePos.z + basis.forward[2] * 18.0
    );
    camera.lookAt(_tmpCamLook);
  }

  return {
    resetTitleSnap,
    updateGameplayCamera,
  };
}
