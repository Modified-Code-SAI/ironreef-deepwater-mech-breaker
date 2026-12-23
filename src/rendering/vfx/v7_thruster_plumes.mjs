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

  // Narrow throat at z=0, wide flare extending AFT (+Z) toward camera (rotateX(+PI/2) maps +Y -> +Z!)
  const jetGeo = new THREE.CylinderGeometry(0.30, 0.105, 1.0, 16, 1, true);
  jetGeo.translate(0, 0.5, 0);
  jetGeo.rotateX(Math.PI * 0.5);
  const coreGeo = new THREE.CylinderGeometry(0.14, 0.055, 0.85, 12, 1, true);
  coreGeo.translate(0, 0.425, 0);
  coreGeo.rotateX(Math.PI * 0.5);
  // Tight recessed nozzle-throat ember core (zero oversized cotton-ball waist puffs!)
  const nozzleGeo = new THREE.SphereGeometry(0.115, 12, 8);
  nozzleGeo.scale(1.0, 1.0, 0.35);

  const leftMat = createBeamMaterial({
    colorHex,
    opacity: 0.0,
    fresnelPower: 1.55,
    axialStart: 0.03,
    axialEnd: 0.90,
    isGodRay: false,
  });
  leftMat.uniforms.uIsGodRay.value = 2.0; // Mach turbulence mode
  const rightMat = leftMat.clone();
  const coreMat = createBeamMaterial({
    colorHex: '#e0f2fe',
    opacity: 0.0,
    fresnelPower: 1.35,
    axialStart: 0.02,
    axialEnd: 0.78,
    isGodRay: false,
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

  // Seated exactly inside twin dorsal nozzle bell mouths, flared steeply downward-aft past torso silhouette
  const nx = offsetX;
  const ny = offsetY;
  const nz = offsetZ;
  const leftCone = new THREE.Mesh(jetGeo, leftMat);
  leftCone.position.set(-nx, ny, nz);
  leftCone.rotation.set(0.66, 0, -0.10);
  leftCone.userData.isVFX = true;
  const leftCore = new THREE.Mesh(coreGeo, coreMat);
  leftCore.position.set(-nx, ny, nz);
  leftCore.rotation.set(0.66, 0, -0.10);
  leftCore.userData.isVFX = true;
  const leftNozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
  leftNozzle.position.set(-nx, ny, nz - 0.03);
  leftNozzle.userData.isVFX = true;

  const rightCone = new THREE.Mesh(jetGeo, rightMat);
  rightCone.position.set(nx, ny, nz);
  rightCone.rotation.set(0.66, 0, 0.10);
  rightCone.userData.isVFX = true;
  const rightCore = new THREE.Mesh(coreGeo, coreMat);
  rightCore.position.set(nx, ny, nz);
  rightCore.rotation.set(0.66, 0, 0.10);
  rightCore.userData.isVFX = true;
  const rightNozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
  rightNozzle.position.set(nx, ny, nz - 0.03);
  rightNozzle.userData.isVFX = true;

  group.add(leftCone, rightCone, leftCore, rightCore, leftNozzle, rightNozzle);
  mechRoot.add(group);

  const rec = {
    group,
    mechRoot,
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

  if (scenePos && spawnBurst && (boostActive || speed01 > 0.55 || hovering)) {
    rec.bubbleCd -= Math.min(Math.max(dt || 0.016, 0), 0.1);
    if (rec.bubbleCd <= 0) {
      rec.bubbleCd = boostActive ? 0.055 : speed01 > 0.55 ? 0.12 : 0.22;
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
