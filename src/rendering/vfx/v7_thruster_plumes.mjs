// Ironreef v16.0: Twin-Layer Fresnel Volumetric Hydro-Jet Thruster Plumes (<= 350 LOC).
// Parented directly to the dorsal `spine_02` bone with calibrated per-chassis nozzle tables
// so plumes, embers, cavitation bubbles, and wakes stay 100% welded during turns, leans, and pitch.

import * as THREE from 'three';

const CHASSIS_NOZZLE_SPECS = Object.freeze({
  breaker: Object.freeze({ x: 0.48, yRoot: 2.62, zRoot: 0.88, tiltX: 0.5934, toeZ: 0.06, scale: 1.00 }),
  goliath: Object.freeze({ x: 0.74, yRoot: 2.82, zRoot: 1.08, tiltX: 0.7330, toeZ: 0.07, scale: 1.24 }),
  specter: Object.freeze({ x: 0.32, yRoot: 2.74, zRoot: 0.72, tiltX: 0.5236, toeZ: 0.05, scale: 0.88 }),
});

const _tmpL = new THREE.Vector3();
const _tmpR = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();
const _tmpRootPos = new THREE.Vector3();
const _tmpSpinePos = new THREE.Vector3();

function resolveSpineBone(mechRoot) {
  if (!mechRoot) return null;
  return mechRoot.getObjectByName?.('spine_02') || mechRoot.getObjectByName?.('Spine02') || mechRoot;
}

export function getNozzleWorldPositions(thrustersMap, mechId, outL, outR, outDir = null) {
  const rec = thrustersMap?.get?.(mechId);
  if (!rec || !rec.leftNozzle || !rec.rightNozzle) return false;
  if (rec.mechRoot) rec.mechRoot.updateMatrixWorld(true);
  else rec.group?.updateMatrixWorld?.(true);
  if (outL) rec.leftNozzle.getWorldPosition(outL);
  if (outR) rec.rightNozzle.getWorldPosition(outR);
  if (outDir && rec.leftCone) {
    rec.leftCone.getWorldQuaternion(_tmpQ);
    outDir.set(0, 0, 1).applyQuaternion(_tmpQ).normalize();
  }
  return true;
}

export function attachV7MechThrusters(
  thrustersMap,
  mechId,
  mechRoot,
  createBeamMaterial,
  { frameId = 'breaker', offsetX = null, offsetY = null, offsetZ = null, tiltX = null, colorHex = '#38bdf8' } = {}
) {
  if (!mechRoot) return null;
  if (thrustersMap.has(mechId)) {
    detachV7MechThrusters(thrustersMap, mechId);
  }

  const spec = CHASSIS_NOZZLE_SPECS[frameId] || CHASSIS_NOZZLE_SPECS.breaker;
  const nx = Number.isFinite(offsetX) ? offsetX : spec.x;
  const nyRoot = Number.isFinite(offsetY) ? offsetY : spec.yRoot;
  const nzRoot = Number.isFinite(offsetZ) ? offsetZ : spec.zRoot;
  const coneTiltX = Number.isFinite(tiltX) ? tiltX : spec.tiltX;
  const bellScale = spec.scale;

  const spineBone = resolveSpineBone(mechRoot);
  mechRoot.updateMatrixWorld(true);
  mechRoot.getWorldPosition(_tmpRootPos);
  spineBone.getWorldPosition(_tmpSpinePos);
  const spineLocalCenter = new THREE.Vector3(0, nyRoot, nzRoot);
  if (spineBone !== mechRoot) {
    mechRoot.localToWorld(spineLocalCenter);
    spineBone.worldToLocal(spineLocalCenter);
  }

  const group = new THREE.Group();
  group.name = `Ironreef_Thrusters_${mechId}`;
  group.userData.isVFX = true;
  group.userData.excludeFromGtao = true;

  const jetGeo = new THREE.CylinderGeometry(0.28 * bellScale, 0.10 * bellScale, 1.0, 16, 1, true);
  jetGeo.translate(0, 0.5, 0);
  jetGeo.rotateX(Math.PI * 0.5);
  const coreGeo = new THREE.CylinderGeometry(0.13 * bellScale, 0.052 * bellScale, 0.84, 12, 1, true);
  coreGeo.translate(0, 0.42, 0);
  coreGeo.rotateX(Math.PI * 0.5);
  const nozzleGeo = new THREE.SphereGeometry(0.11 * bellScale, 12, 8);
  nozzleGeo.scale(1.0, 1.0, 0.35);

  const leftMat = createBeamMaterial({
    colorHex, opacity: 0.0, fresnelPower: 1.55, axialStart: 0.03, axialEnd: 0.90, isGodRay: false,
  });
  leftMat.uniforms.uIsGodRay.value = 2.0;
  const rightMat = leftMat.clone();
  const coreMat = createBeamMaterial({
    colorHex: '#e0f2fe', opacity: 0.0, fresnelPower: 1.35, axialStart: 0.02, axialEnd: 0.78, isGodRay: false,
  });
  coreMat.uniforms.uIsGodRay.value = 2.0;
  const nozzleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color('#67e8f9') },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float glow = pow(max(ndv, 0.0001), 3.6); vec3 col = mix(uColor, vec3(0.96, 0.99, 1.0), glow * 0.78) * 1.18; gl_FragColor = vec4(col, glow * uOpacity); }`,
  });

  const mark = (m) => {
    m.userData.isVFX = true;
    m.userData.excludeFromGtao = true;
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  };

  const ly = spineLocalCenter.y;
  const lz = spineLocalCenter.z;

  const leftCone = mark(new THREE.Mesh(jetGeo, leftMat));
  leftCone.position.set(-nx, ly, lz);
  leftCone.rotation.set(coneTiltX, 0, -spec.toeZ);
  const leftCore = mark(new THREE.Mesh(coreGeo, coreMat));
  leftCore.position.set(-nx, ly, lz);
  leftCore.rotation.set(coneTiltX, 0, -spec.toeZ);
  const leftNozzle = mark(new THREE.Mesh(nozzleGeo, nozzleMat));
  leftNozzle.position.set(-nx, ly, lz - 0.02);

  const rightCone = mark(new THREE.Mesh(jetGeo, rightMat));
  rightCone.position.set(nx, ly, lz);
  rightCone.rotation.set(coneTiltX, 0, spec.toeZ);
  const rightCore = mark(new THREE.Mesh(coreGeo, coreMat));
  rightCore.position.set(nx, ly, lz);
  rightCore.rotation.set(coneTiltX, 0, spec.toeZ);
  const rightNozzle = mark(new THREE.Mesh(nozzleGeo, nozzleMat));
  rightNozzle.position.set(nx, ly, lz - 0.02);

  group.add(leftCone, rightCone, leftCore, rightCore, leftNozzle, rightNozzle);
  spineBone.add(group);

  const rec = {
    group,
    mechRoot,
    spineBone,
    frameId,
    leftCone,
    rightCone,
    leftCore,
    rightCore,
    leftNozzle,
    rightNozzle,
    leftMat,
    rightMat,
    coreMat,
    nozzleMat,
    bubbleCd: 0,
    bubbleToggle: false,
  };
  thrustersMap.set(mechId, rec);
  return rec;
}

export function updateV7MechThrusters(
  thrustersMap,
  mechId,
  { speedMps = 0, boostActive = false, hovering = false, colorHex = '#38bdf8', dt = 0.016, elapsedSec = 0, scenePos = null, spawnBurst = null } = {}
) {
  const rec = thrustersMap.get(mechId);
  if (!rec) return;
  const speed01 = THREE.MathUtils.clamp((Number(speedMps) || 0) / 18.0, 0, 1.4);
  const active = speed01 > 0.08 || boostActive || hovering;
  rec.group.visible = active;
  if (!active) return;

  const eff = Math.max(speed01, hovering ? 0.56 : 0);
  const pulse = 0.90 + 0.14 * Math.sin(elapsedSec * (boostActive ? 34.0 : 18.0));
  const jetLen = (boostActive ? 3.10 : 1.25 + eff * 1.45) * pulse;
  const jetWid = boostActive ? 1.15 : 0.80 + eff * 0.28;
  const opacity = boostActive ? 0.86 : THREE.MathUtils.clamp(eff * 0.72, 0.44, 0.74);

  rec.leftCone.scale.set(jetWid, jetWid, jetLen);
  rec.rightCone.scale.set(jetWid, jetWid, jetLen);
  if (rec.leftCore && rec.rightCore) {
    rec.leftCore.scale.set(jetWid * 0.95, jetWid * 0.95, jetLen * (boostActive ? 1.05 : 0.84));
    rec.rightCore.scale.set(jetWid * 0.95, jetWid * 0.95, jetLen * (boostActive ? 1.05 : 0.84));
  }
  rec.leftMat.uniforms.uColor.value.set(boostActive ? '#22d3ee' : colorHex);
  rec.rightMat.uniforms.uColor.value.set(boostActive ? '#22d3ee' : colorHex);
  rec.leftMat.uniforms.uOpacity.value = opacity;
  rec.rightMat.uniforms.uOpacity.value = opacity;
  rec.leftMat.uniforms.uTime.value = elapsedSec;
  rec.rightMat.uniforms.uTime.value = elapsedSec;
  if (rec.coreMat) {
    rec.coreMat.uniforms.uColor.value.set(boostActive ? '#f0f9ff' : '#bae6fd');
    rec.coreMat.uniforms.uOpacity.value = boostActive ? 0.96 : THREE.MathUtils.clamp(eff * 0.84, 0.56, 0.86);
    rec.coreMat.uniforms.uTime.value = elapsedSec;
  }
  if (rec.nozzleMat?.uniforms?.uOpacity) {
    rec.nozzleMat.uniforms.uOpacity.value = boostActive ? 0.88 : 0.68;
  }

  if (spawnBurst && (boostActive || speed01 > 0.55 || hovering)) {
    rec.bubbleCd -= Math.min(Math.max(dt || 0.016, 0), 0.1);
    if (rec.bubbleCd <= 0) {
      rec.bubbleCd = boostActive ? 0.055 : speed01 > 0.55 ? 0.12 : 0.22;
      const hasNozzles = getNozzleWorldPositions(thrustersMap, mechId, _tmpL, _tmpR, _tmpDir);
      if (hasNozzles) {
        const cfg = {
          hex: boostActive ? '#67e8f9' : '#bae6fd',
          hdrBoost: boostActive ? 1.55 : 1.15,
          count: boostActive ? 3 : 2,
          speed: boostActive ? 2.2 : 1.05,
          spread: 0.45,
          upBias: 0.85,
          lifeSec: boostActive ? 0.65 : 0.80,
          gravity: 1.85,
        };
        if (boostActive) {
          spawnBurst(_tmpL.addScaledVector(_tmpDir, 0.35), cfg);
          spawnBurst(_tmpR.addScaledVector(_tmpDir, 0.35), cfg);
        } else {
          rec.bubbleToggle = !rec.bubbleToggle;
          const nozzle = rec.bubbleToggle ? _tmpL : _tmpR;
          spawnBurst(nozzle.addScaledVector(_tmpDir, 0.28), cfg);
        }
      } else if (scenePos) {
        spawnBurst(scenePos, {
          hex: boostActive ? '#67e8f9' : '#bae6fd',
          hdrBoost: boostActive ? 1.55 : 1.15,
          count: boostActive ? 4 : 2,
          speed: boostActive ? 2.2 : 1.05,
          spread: 0.62,
          upBias: 1.35,
          lifeSec: boostActive ? 0.65 : 0.80,
          gravity: 1.85,
        });
      }
    }
  }
}

export function detachV7MechThrusters(thrustersMap, mechId) {
  const rec = thrustersMap.get(mechId);
  if (!rec) return;
  if (rec.group.parent) rec.group.parent.remove(rec.group);
  rec.leftCone.geometry.dispose();
  if (rec.leftCore) rec.leftCore.geometry.dispose();
  if (rec.leftNozzle) rec.leftNozzle.geometry.dispose();
  rec.leftMat.dispose();
  rec.rightMat.dispose();
  if (rec.coreMat) rec.coreMat.dispose();
  if (rec.nozzleMat) rec.nozzleMat.dispose();
  thrustersMap.delete(mechId);
}
