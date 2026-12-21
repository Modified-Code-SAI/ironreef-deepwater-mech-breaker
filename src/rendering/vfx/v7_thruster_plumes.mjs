// Ironreef v7.0: Twin-Layer Fresnel Volumetric Hydro-Jet Thruster Plumes (<= 350 LOC).
// Replaces flat grey single cones with a turbulent outer shroud + hot Mach inner core
// plus cavitation bubble trails scaled dynamically by swim speed and boost state.

import * as THREE from 'three';

export function attachV7MechThrusters(
  thrustersMap,
  mechId,
  mechRoot,
  createBeamMaterial,
  { offsetX = 0.62, offsetY = 2.68, offsetZ = 0.88, colorHex = '#38bdf8' } = {}
) {
  if (!mechRoot) return null;
  if (thrustersMap.has(mechId)) {
    detachV7MechThrusters(thrustersMap, mechId);
  }

  const group = new THREE.Group();
  group.name = `Ironreef_Thrusters_${mechId}`;

  const jetGeo = new THREE.CylinderGeometry(0.11, 0.36, 1.0, 16, 1, true);
  jetGeo.translate(0, -0.5, 0);
  jetGeo.rotateX(Math.PI * 0.5);
  const coreGeo = new THREE.CylinderGeometry(0.06, 0.17, 0.78, 12, 1, true);
  coreGeo.translate(0, -0.39, 0);
  coreGeo.rotateX(Math.PI * 0.5);

  const leftMat = createBeamMaterial({
    colorHex,
    opacity: 0.0,
    fresnelPower: 2.35,
    axialStart: 0.08,
    axialEnd: 0.90,
    isGodRay: false,
  });
  leftMat.uniforms.uIsGodRay.value = 2.0; // Mach turbulence mode
  const rightMat = leftMat.clone();
  const coreMat = createBeamMaterial({
    colorHex: '#e0f2fe',
    opacity: 0.0,
    fresnelPower: 1.55,
    axialStart: 0.06,
    axialEnd: 0.74,
    isGodRay: false,
  });
  coreMat.uniforms.uIsGodRay.value = 2.0;

  const leftCone = new THREE.Mesh(jetGeo, leftMat);
  leftCone.position.set(-offsetX, offsetY, offsetZ);
  leftCone.userData.isVFX = true;
  const leftCore = new THREE.Mesh(coreGeo, coreMat);
  leftCore.position.set(-offsetX, offsetY, offsetZ);
  leftCore.userData.isVFX = true;

  const rightCone = new THREE.Mesh(jetGeo, rightMat);
  rightCone.position.set(offsetX, offsetY, offsetZ);
  rightCone.userData.isVFX = true;
  const rightCore = new THREE.Mesh(coreGeo, coreMat);
  rightCore.position.set(offsetX, offsetY, offsetZ);
  rightCore.userData.isVFX = true;

  group.add(leftCone, rightCone, leftCore, rightCore);
  mechRoot.add(group);

  const rec = {
    group,
    mechRoot,
    leftCone,
    rightCone,
    leftCore,
    rightCore,
    leftMat,
    rightMat,
    coreMat,
    bubbleCd: 0,
  };
  thrustersMap.set(mechId, rec);
  return rec;
}

export function updateV7MechThrusters(
  thrustersMap,
  mechId,
  { speedMps = 0, boostActive = false, colorHex = '#38bdf8', dt = 0.016, elapsedSec = 0, scenePos = null, spawnBurst = null } = {}
) {
  const rec = thrustersMap.get(mechId);
  if (!rec) return;
  const speed01 = THREE.MathUtils.clamp((Number(speedMps) || 0) / 18.0, 0, 1.4);
  const active = speed01 > 0.08 || boostActive;
  rec.group.visible = active;
  if (!active) return;

  const pulse = 0.90 + 0.14 * Math.sin(elapsedSec * (boostActive ? 34.0 : 18.0));
  const jetLen = (boostActive ? 3.25 : 0.72 + speed01 * 1.42) * pulse;
  const jetWid = boostActive ? 1.18 : 0.68 + speed01 * 0.28;
  const opacity = boostActive ? 0.46 : THREE.MathUtils.clamp(speed01 * 0.26, 0.03, 0.30);

  rec.leftCone.scale.set(jetWid, jetWid, jetLen);
  rec.rightCone.scale.set(jetWid, jetWid, jetLen);
  if (rec.leftCore && rec.rightCore) {
    rec.leftCore.scale.set(jetWid * 0.92, jetWid * 0.92, jetLen * (boostActive ? 1.05 : 0.78));
    rec.rightCore.scale.set(jetWid * 0.92, jetWid * 0.92, jetLen * (boostActive ? 1.05 : 0.78));
  }
  rec.leftMat.uniforms.uColor.value.set(boostActive ? '#22d3ee' : colorHex);
  rec.rightMat.uniforms.uColor.value.set(boostActive ? '#22d3ee' : colorHex);
  rec.leftMat.uniforms.uOpacity.value = opacity;
  rec.rightMat.uniforms.uOpacity.value = opacity;
  rec.leftMat.uniforms.uTime.value = elapsedSec;
  rec.rightMat.uniforms.uTime.value = elapsedSec;
  if (rec.coreMat) {
    rec.coreMat.uniforms.uColor.value.set(boostActive ? '#f0f9ff' : '#bae6fd');
    rec.coreMat.uniforms.uOpacity.value = boostActive ? 0.62 : THREE.MathUtils.clamp(speed01 * 0.28, 0.02, 0.34);
    rec.coreMat.uniforms.uTime.value = elapsedSec;
  }

  if (scenePos && spawnBurst && (boostActive || speed01 > 0.55)) {
    rec.bubbleCd -= Math.min(Math.max(dt || 0.016, 0), 0.1);
    if (rec.bubbleCd <= 0) {
      rec.bubbleCd = boostActive ? 0.055 : 0.13;
      spawnBurst(scenePos, {
        hex: boostActive ? '#67e8f9' : '#bae6fd',
        hdrBoost: boostActive ? 1.65 : 1.0,
        count: boostActive ? 5 : 2,
        speed: boostActive ? 2.4 : 1.1,
        spread: 0.65,
        upBias: 1.4,
        lifeSec: boostActive ? 0.68 : 0.85,
        gravity: 1.9,
      });
    }
  }
}

export function detachV7MechThrusters(thrustersMap, mechId) {
  const rec = thrustersMap.get(mechId);
  if (!rec) return;
  if (rec.group.parent) rec.group.parent.remove(rec.group);
  rec.leftCone.geometry.dispose();
  if (rec.leftCore) rec.leftCore.geometry.dispose();
  rec.leftMat.dispose();
  rec.rightMat.dispose();
  if (rec.coreMat) rec.coreMat.dispose();
  thrustersMap.delete(mechId);
}
