// Ironreef v12.0: Modular Additive 3D Mech Upgrade Visuals (Zero GLB Edits, Zero SHA-256 Changes).
// Attaches crisp titanium ballast fins, weapon condenser coils, hydro-optic sonar mast,
// resonance winch rings, and Mk II-V pressure-collar accents to the human player mech.

import * as THREE from 'three';

const SUIT_TIER_COLORS = [0x38bdf8, 0x22d3ee, 0x2dd4bf, 0xfbbf24, 0xf59e0b];

export function attachV12MechUpgradeRig(mechRoot, frameId = 'breaker') {
  if (!mechRoot) return null;
  const grp = new THREE.Group();
  grp.name = 'Ironreef_V12UpgradeRig';
  grp.userData.isVFX = true;

  const geos = [];
  const mats = [];
  const mkGeo = (g) => { geos.push(g); return g; };
  const mkMat = (m) => { mats.push(m); return m; };
  const mark = (mesh) => { mesh.userData.isVFX = true; mesh.userData.excludeFromGtao = true; mesh.castShadow = false; mesh.receiveShadow = false; return mesh; };

  // 1. Armor & Ballast (pressure_hull T1-T5): twin dorsal stabilizer fins + glowing edge trim
  const finGeo = mkGeo(new THREE.BoxGeometry(0.10, 0.92, 0.44));
  const finMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.34, emissive: 0x0e7490, emissiveIntensity: 0.35 }));
  const hullL = mark(new THREE.Mesh(finGeo, finMat)); hullL.position.set(-0.88, 2.55, 0.62); hullL.rotation.set(0.14, 0, 0.16);
  const hullR = mark(new THREE.Mesh(finGeo, finMat)); hullR.position.set(0.88, 2.55, 0.62); hullR.rotation.set(0.14, 0, -0.16);
  const hullGroup = new THREE.Group(); hullGroup.add(hullL, hullR); hullGroup.visible = false;
  grp.add(hullGroup);

  // 2. Weapon Core (T1-T5): twin dorsal amber-heated condenser coils on right pack
  const coilGeo = mkGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.54, 10));
  const coilMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.85, roughness: 0.25, emissive: 0xf59e0b, emissiveIntensity: 0.75 }));
  const wA = mark(new THREE.Mesh(coilGeo, coilMat)); wA.position.set(0.56, 3.22, 0.52); wA.rotation.x = 0.22;
  const wB = mark(new THREE.Mesh(coilGeo, coilMat)); wB.position.set(0.76, 3.16, 0.56); wB.rotation.x = 0.22;
  const weapGroup = new THREE.Group(); weapGroup.add(wA, wB); weapGroup.visible = false;
  grp.add(weapGroup);

  // 3. Sonar & Optics (T1-T5): sleek dorsal telemetry fin + glowing teal beacon tip
  const mastGeo = mkGeo(new THREE.CylinderGeometry(0.025, 0.045, 0.95, 8));
  const mastMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.8, roughness: 0.28 }));
  const tipGeo = mkGeo(new THREE.SphereGeometry(0.095, 10, 8));
  const tipMat = mkMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending }));
  const mast = mark(new THREE.Mesh(mastGeo, mastMat)); mast.position.set(0.42, 3.68, 0.55);
  const tip = mark(new THREE.Mesh(tipGeo, tipMat)); tip.position.set(0.42, 4.18, 0.55);
  const sonarGroup = new THREE.Group(); sonarGroup.add(mast, tip); sonarGroup.visible = false;
  grp.add(sonarGroup);

  // 4. Resonance Winch (T1-T5): energized twin coil rings on left backpack harness
  const winchGeo = mkGeo(new THREE.TorusGeometry(0.24, 0.036, 8, 18));
  const winchMat = mkMat(new THREE.MeshBasicMaterial({ color: 0x2dd4bf, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  const wrA = mark(new THREE.Mesh(winchGeo, winchMat)); wrA.position.set(-0.62, 2.86, 0.62); wrA.rotation.x = Math.PI * 0.5;
  const wrB = mark(new THREE.Mesh(winchGeo, winchMat)); wrB.position.set(-0.62, 2.66, 0.62); wrB.rotation.x = Math.PI * 0.5;
  const winchGroup = new THREE.Group(); winchGroup.add(wrA, wrB); winchGroup.visible = false;
  grp.add(winchGroup);

  // 5. Suit Depth Pressure Collar (Mk II-V)
  const collarGeo = mkGeo(new THREE.TorusGeometry(0.68, 0.032, 8, 24));
  collarGeo.rotateX(Math.PI * 0.5);
  const collarMat = mkMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.68, depthWrite: false, blending: THREE.AdditiveBlending }));
  const collar = mark(new THREE.Mesh(collarGeo, collarMat));
  collar.position.set(0, 3.16, 0.08);
  collar.visible = false;
  grp.add(collar);

  // 6. Cavitation Jets (T1-T5): twin aft hydro-booster thruster cones + cyan emissive ring
  const jetGeo = mkGeo(new THREE.CylinderGeometry(0.11, 0.21, 0.56, 10, 1, true));
  const jetMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.28, emissive: 0x0ea5e9, emissiveIntensity: 0.55, side: THREE.DoubleSide }));
  const jL = mark(new THREE.Mesh(jetGeo, jetMat)); jL.position.set(-0.46, 2.28, 0.78); jL.rotation.x = Math.PI * 0.44;
  const jR = mark(new THREE.Mesh(jetGeo, jetMat)); jR.position.set(0.46, 2.28, 0.78); jR.rotation.x = Math.PI * 0.44;
  const jetGroup = new THREE.Group(); jetGroup.add(jL, jR); jetGroup.visible = false;
  grp.add(jetGroup);

  // 7. Breaker-only twin recessed 3200K warm-tungsten shoulder lamp lenses (zero GLB edits!)
  let lampGroup = null;
  let lampLensMat = null;
  let lampHaloMat = null;
  if (frameId === 'breaker') {
    const spineBone = mechRoot.getObjectByName?.('spine_02') || null;
    const lampHost = spineBone || mechRoot;
    const yBase = spineBone ? 1.21 : 4.426;
    lampGroup = new THREE.Group();
    lampGroup.name = 'Ironreef_BreakerLampLenses';
    lampGroup.userData.isVFX = true;

    const lensGeo = mkGeo(new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5));
    lensGeo.rotateX(-Math.PI * 0.5);
    lensGeo.scale(1.0, 1.0, 0.20);
    lampLensMat = mkMat(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uPulse: { value: 1.0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uPulse; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(dot(vN, vV), 0.0, 1.0); float core = pow(max(0.0001, ndv), 2.8); float rim = pow(max(0.0001, 1.0 - ndv), 2.8); vec3 col = mix(vec3(0.76, 0.42, 0.12), vec3(0.92, 0.78, 0.48), core) + vec3(0.22, 0.50, 0.66) * rim * 0.14; float a = clamp((0.14 + 0.24 * core + 0.06 * rim) * uPulse, 0.0, 0.40); gl_FragColor = vec4(col * (0.28 + 0.10 * uPulse), a); }`,
    }));

    const haloGeo = mkGeo(new THREE.CircleGeometry(0.142, 20));
    lampHaloMat = mkMat(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uPulse: { value: 1.0 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uPulse; varying vec2 vUv; void main() { float d = clamp(length(vUv - vec2(0.5)) * 2.0, 0.0, 1.0); float g = pow(max(0.0001, 1.0 - d), 2.8); vec3 col = mix(vec3(0.38, 0.64, 0.78), vec3(0.88, 0.66, 0.30), pow(max(0.0001, 1.0 - d), 1.4)); gl_FragColor = vec4(col, g * 0.06 * uPulse); }`,
    }));

    for (const sx of [-0.74, 0.74]) {
      const lens = mark(new THREE.Mesh(lensGeo, lampLensMat));
      lens.position.set(sx, yBase, -0.31);
      const halo = mark(new THREE.Mesh(haloGeo, lampHaloMat));
      halo.position.set(sx, yBase, -0.325);
      halo.rotation.y = Math.PI;
      lampGroup.add(lens, halo);
    }
    lampHost.add(lampGroup);
  }

  mechRoot.add(grp);
  return { group: grp, hullGroup, weapGroup, sonarGroup, winchGroup, jetGroup, collar, tipMat, finMat, coilMat, winchMat, jetMat, collarMat, lampGroup, lampLensMat, lampHaloMat, geos, mats };
}

export function updateV12MechUpgradeRig(rig, upgrades = null, suitPressureTier = 1, elapsedSec = 0) {
  if (!rig) return;
  const up = upgrades || {};
  const hT = Number(up.pressure_hull) || 0;
  const wT = Number(up.weapon_core) || 0;
  const sT = Number(up.sonar_optics) || 0;
  const rT = Number(up.resonance_winch) || 0;
  const jT = Number(up.cavitation_jets) || 0;
  const mk = Math.max(1, Math.min(5, Math.floor(Number(suitPressureTier) || 1)));
  const pulse = 0.78 + 0.22 * Math.sin(elapsedSec * 3.8);

  rig.hullGroup.visible = hT >= 1;
  if (hT >= 1) { rig.hullGroup.scale.setScalar(0.86 + hT * 0.08); rig.finMat.emissiveIntensity = 0.25 + hT * 0.14; }
  rig.weapGroup.visible = wT >= 1;
  if (wT >= 1) { rig.weapGroup.scale.setScalar(0.85 + wT * 0.08); rig.coilMat.emissiveIntensity = (0.45 + wT * 0.18) * pulse; }
  rig.sonarGroup.visible = sT >= 1;
  if (sT >= 1) { rig.tipMat.opacity = (0.65 + sT * 0.06) * pulse; }
  rig.winchGroup.visible = rT >= 1;
  if (rT >= 1) { rig.winchMat.opacity = (0.55 + rT * 0.08) * pulse; }
  rig.jetGroup.visible = jT >= 1;
  if (jT >= 1) { rig.jetGroup.scale.setScalar(0.86 + jT * 0.09); rig.jetMat.emissiveIntensity = (0.38 + jT * 0.16) * pulse; }
  rig.collar.visible = mk >= 2;
  if (mk >= 2) { rig.collarMat.color.setHex(SUIT_TIER_COLORS[mk - 1]); rig.collarMat.opacity = (0.42 + mk * 0.08) * pulse; }
  if (rig.lampLensMat && rig.lampHaloMat) {
    const lampPulse = 0.92 + 0.08 * Math.sin(elapsedSec * 4.2);
    rig.lampLensMat.uniforms.uPulse.value = lampPulse;
    rig.lampHaloMat.uniforms.uPulse.value = lampPulse;
  }
}

export function disposeV12MechUpgradeRig(rig) {
  if (!rig) return;
  if (rig.lampGroup?.parent) rig.lampGroup.parent.remove(rig.lampGroup);
  if (rig.group?.parent) rig.group.parent.remove(rig.group);
  for (let i = 0; i < (rig.geos?.length || 0); i++) rig.geos[i].dispose();
  for (let i = 0; i < (rig.mats?.length || 0); i++) rig.mats[i].dispose();
}
