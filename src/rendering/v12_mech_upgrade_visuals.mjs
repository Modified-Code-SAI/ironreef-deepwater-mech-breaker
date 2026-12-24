// Ironreef v16.0: Hard-Surface Modular 3D Mech Upgrade Visuals (<= 350 LOC).
// Parented to `spine_02` with socket-centered sub-groups (zero 0,0,0 scale drift),
// beveled titanium/ceramic ExtrudeGeometry & closed-manifold LatheGeometry assemblies.

import * as THREE from 'three';

const SUIT_TIER_COLORS = [0x38bdf8, 0x22d3ee, 0x2dd4bf, 0xfbbf24, 0xf59e0b];

// Anchors expressed in `spine_02` local space (+X right, +Y up, +Z aft)
const CHASSIS_ANCHORS = Object.freeze({
  breaker: Object.freeze({
    spineY: 3.216,
    hull: { x: 0.74, y: 0.34, z: 0.10, rx: 0.12, rz: 0.22 },
    weap: { x: 0.44, y: 0.08, z: 0.58, rx: 0.14 },
    sonar: { x: -0.32, y: 0.56, z: 0.34, rx: -0.10 },
    winch: { x: -0.52, y: 0.04, z: 0.52, rx: 0.08 },
    collar: { x: 0.0, y: 0.62, z: -0.02, rx: 0.12, scale: 1.0 },
    jet: { x: 0.48, y: -0.46, z: 0.76, tiltX: 0.5934, scale: 1.0 },
  }),
  goliath: Object.freeze({
    spineY: 3.484,
    hull: { x: 0.96, y: 0.38, z: 0.12, rx: 0.10, rz: 0.18 },
    weap: { x: 0.58, y: 0.14, z: 0.74, rx: 0.16 },
    sonar: { x: -0.42, y: 0.62, z: 0.46, rx: -0.08 },
    winch: { x: -0.68, y: 0.08, z: 0.68, rx: 0.08 },
    collar: { x: 0.0, y: 0.68, z: 0.0, rx: 0.10, scale: 1.24 },
    jet: { x: 0.74, y: -0.52, z: 0.92, tiltX: 0.7330, scale: 1.32 },
  }),
  specter: Object.freeze({
    spineY: 3.015,
    hull: { x: 0.56, y: 0.28, z: 0.06, rx: 0.14, rz: 0.26 },
    weap: { x: 0.34, y: 0.04, z: 0.44, rx: 0.12 },
    sonar: { x: -0.24, y: 0.48, z: 0.28, rx: -0.14 },
    winch: { x: -0.38, y: -0.02, z: 0.42, rx: 0.08 },
    collar: { x: 0.0, y: 0.52, z: -0.04, rx: 0.14, scale: 0.84 },
    jet: { x: 0.32, y: -0.24, z: 0.56, tiltX: 0.5236, scale: 0.86 },
  }),
});

function buildBevelShape(pts, depth, bevel = 0.016) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  geo.center();
  return geo;
}

function buildClosedCowlingGeo(innerR, outerR, len) {
  const pts = [
    new THREE.Vector2(innerR * 0.92, 0.0), new THREE.Vector2(outerR * 0.88, 0.0),
    new THREE.Vector2(outerR * 1.02, len * 0.28), new THREE.Vector2(outerR * 1.08, len * 0.86),
    new THREE.Vector2(outerR * 0.98, len), new THREE.Vector2(innerR * 1.12, len),
    new THREE.Vector2(innerR * 0.92, len * 0.35), new THREE.Vector2(innerR * 0.92, 0.0),
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.rotateX(Math.PI * 0.5);
  return geo;
}

function buildCollarArchGeo(innerR, outerR, height) {
  const shape = new THREE.Shape(), segs = 18, startA = -Math.PI * 0.18, endA = Math.PI * 1.18;
  for (let i = 0; i <= segs; i++) {
    const a = startA + (i / segs) * (endA - startA);
    const x = Math.cos(a) * outerR, y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = startA + (i / segs) * (endA - startA);
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.016, bevelSegments: 2 });
  geo.rotateX(Math.PI * 0.5); geo.center();
  return geo;
}

export function attachV12MechUpgradeRig(mechRoot, frameId = 'breaker') {
  if (!mechRoot) return null;
  const spec = CHASSIS_ANCHORS[frameId] || CHASSIS_ANCHORS.breaker;
  const spineBone = mechRoot.getObjectByName?.('spine_02') || mechRoot.getObjectByName?.('Spine02') || null;
  const host = spineBone || mechRoot;

  const grp = new THREE.Group();
  grp.name = 'Ironreef_V12UpgradeRig';
  grp.userData.isVFX = true;
  if (!spineBone) grp.position.y = spec.spineY;

  const geos = [], mats = [];
  const mkGeo = (g) => { geos.push(g); return g; };
  const mkMat = (m) => { mats.push(m); return m; };
  const mark = (mesh) => { mesh.userData.isVFX = true; mesh.userData.excludeFromGtao = true; mesh.castShadow = mesh.receiveShadow = false; return mesh; };
  const mkSocket = (parent, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const a = new THREE.Group(); a.position.set(x, y, z); a.rotation.set(rx, ry, rz); a.userData.isVFX = true; parent.add(a); return a;
  };
  const alloyMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x3b4754, metalness: 0.85, roughness: 0.38, side: THREE.FrontSide }));
  const ceramicMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.0, roughness: 0.48, side: THREE.FrontSide }));

  // 1. Pressure Hull (T1-T5): chamfered ExtrudeGeometry shoulder pauldrons & recessed trim
  const hullGeo = mkGeo(buildBevelShape([[-0.18, -0.22], [0.16, -0.26], [0.24, 0.08], [0.12, 0.28], [-0.16, 0.22]], 0.14, 0.022));
  const hullTrimGeo = mkGeo(buildBevelShape([[-0.08, -0.14], [0.06, -0.16], [0.09, 0.12], [-0.06, 0.14]], 0.04, 0.008));
  const finMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x2b3644, metalness: 0.0, roughness: 0.46, emissive: 0x0e7490, emissiveIntensity: 0.22, side: THREE.FrontSide }));
  const hullGroup = new THREE.Group(); hullGroup.visible = false;
  const hullAnchorL = mkSocket(hullGroup, -spec.hull.x, spec.hull.y, spec.hull.z, spec.hull.rx, 0.18, spec.hull.rz);
  const hullAnchorR = mkSocket(hullGroup, spec.hull.x, spec.hull.y, spec.hull.z, spec.hull.rx, -0.18, -spec.hull.rz);
  for (const [anc, sgn] of [[hullAnchorL, -1], [hullAnchorR, 1]]) {
    const plate = mark(new THREE.Mesh(hullGeo, alloyMat)); plate.rotation.y = Math.PI * 0.5;
    const trim = mark(new THREE.Mesh(hullTrimGeo, finMat)); trim.position.set(sgn * 0.06, 0.02, 0.0); trim.rotation.y = Math.PI * 0.5;
    anc.add(plate, trim);
  }
  grp.add(hullGroup);

  // 2. Weapon Core (T1-T5): armored dorsal heat-sink housing + 3 solid cooling fins + recessed amber channel
  const weapBodyGeo = mkGeo(buildBevelShape([[-0.12, -0.24], [0.12, -0.24], [0.10, 0.24], [-0.10, 0.24]], 0.16, 0.016));
  const weapFinGeo = mkGeo(buildBevelShape([[-0.13, -0.025], [0.13, -0.025], [0.11, 0.025], [-0.11, 0.025]], 0.18, 0.008));
  const weapCoreGeo = mkGeo(buildBevelShape([[-0.035, -0.18], [0.035, -0.18], [0.035, 0.18], [-0.035, 0.18]], 0.05, 0.005));
  const coilMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.85, roughness: 0.34, emissive: 0xf59e0b, emissiveIntensity: 0.55, side: THREE.FrontSide }));
  const weapGroup = new THREE.Group(); weapGroup.visible = false;
  const weapAnchor = mkSocket(weapGroup, spec.weap.x, spec.weap.y, spec.weap.z, spec.weap.rx, 0, 0);
  weapAnchor.add(mark(new THREE.Mesh(weapBodyGeo, alloyMat)));
  for (let fi = -1; fi <= 1; fi++) { const fin = mark(new THREE.Mesh(weapFinGeo, ceramicMat)); fin.position.set(0, fi * 0.11, 0.03); weapAnchor.add(fin); }
  const wStrip = mark(new THREE.Mesh(weapCoreGeo, coilMat)); wStrip.position.set(0, 0, 0.08); weapAnchor.add(wStrip);
  grp.add(weapGroup);

  // 3. Sonar & Optics (T1-T5): compact dorsal hydro-optic sensor pod + swept telemetry fin
  const podGeo = mkGeo(buildBevelShape([[-0.09, -0.16], [0.09, -0.16], [0.06, 0.22], [-0.07, 0.16]], 0.12, 0.014));
  const finGeo = mkGeo(buildBevelShape([[0, 0], [0.16, 0.06], [0.12, 0.34], [0, 0.26]], 0.036, 0.006));
  const eyeGeo = mkGeo(new THREE.SphereGeometry(0.052, 10, 8));
  const tipMat = mkMat(new THREE.MeshStandardMaterial({ color: 0x0e7490, metalness: 0.0, roughness: 0.34, emissive: 0x22d3ee, emissiveIntensity: 0.72, side: THREE.FrontSide }));
  const sonarGroup = new THREE.Group(); sonarGroup.visible = false;
  const sonarAnchor = mkSocket(sonarGroup, spec.sonar.x, spec.sonar.y, spec.sonar.z, spec.sonar.rx, 0, 0);
  const podMesh = mark(new THREE.Mesh(podGeo, ceramicMat)); podMesh.rotation.x = Math.PI * 0.5;
  const mastFin = mark(new THREE.Mesh(finGeo, alloyMat)); mastFin.position.set(0, 0.08, 0.02); mastFin.rotation.y = -Math.PI * 0.5;
  const eyeMesh = mark(new THREE.Mesh(eyeGeo, tipMat)); eyeMesh.position.set(0, 0.03, -0.14);
  sonarAnchor.add(podMesh, mastFin, eyeMesh);
  grp.add(sonarGroup);

  // 4. Resonance Winch (T1-T5): solid machined alloy tensioner drum & housing (zero floating hula-hoops!)
  const winchBoxGeo = mkGeo(buildBevelShape([[-0.13, -0.15], [0.13, -0.15], [0.13, 0.15], [-0.13, 0.15]], 0.16, 0.016));
  const drumGeo = mkGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.22, 14));
  drumGeo.rotateZ(Math.PI * 0.5);
  const seamGeo = mkGeo(new THREE.CylinderGeometry(0.092, 0.092, 0.045, 14));
  seamGeo.rotateZ(Math.PI * 0.5);
  const winchMat = mkMat(new THREE.MeshStandardMaterial({
    color: 0x134e4a, metalness: 0.0, roughness: 0.40, emissive: 0x2dd4bf, emissiveIntensity: 0.58, side: THREE.FrontSide,
  }));
  const winchGroup = new THREE.Group();
  winchGroup.visible = false;
  const winchAnchor = mkSocket(winchGroup, spec.winch.x, spec.winch.y, spec.winch.z, spec.winch.rx, 0, 0);
  winchAnchor.add(mark(new THREE.Mesh(winchBoxGeo, alloyMat)));
  const drum = mark(new THREE.Mesh(drumGeo, ceramicMat)); drum.position.set(0, 0.02, 0.07);
  const seam = mark(new THREE.Mesh(seamGeo, winchMat)); seam.position.set(0, 0.02, 0.07);
  winchAnchor.add(drum, seam);
  grp.add(winchGroup);

  // 5. Suit Depth Pressure Collar (Mk II-V): tight beveled neck arch (zero floating additive torus!)
  const collarGeo = mkGeo(buildCollarArchGeo(0.32 * spec.collar.scale, 0.48 * spec.collar.scale, 0.10));
  const collarSeamGeo = mkGeo(buildCollarArchGeo(0.34 * spec.collar.scale, 0.45 * spec.collar.scale, 0.032));
  const collarMat = mkMat(new THREE.MeshStandardMaterial({
    color: 0x0e7490, metalness: 0.0, roughness: 0.42, emissive: 0x22d3ee, emissiveIntensity: 0.48, side: THREE.FrontSide,
  }));
  const collarGroup = new THREE.Group();
  collarGroup.visible = false;
  const collarAnchor = mkSocket(collarGroup, spec.collar.x, spec.collar.y, spec.collar.z, spec.collar.rx, 0, 0);
  const collarArmor = mark(new THREE.Mesh(collarGeo, alloyMat));
  const collarSeam = mark(new THREE.Mesh(collarSeamGeo, collarMat));
  collarSeam.position.y = 0.042;
  collarAnchor.add(collarArmor, collarSeam);
  grp.add(collarGroup);

  // 6. Cavitation Jets (T1-T5): twin closed-manifold thruster cowlings seated flush around dorsal bells
  const cowlGeo = mkGeo(buildClosedCowlingGeo(0.18 * spec.jet.scale, 0.27 * spec.jet.scale, 0.44 * spec.jet.scale));
  const jetRingGeo = mkGeo(new THREE.TorusGeometry(0.24 * spec.jet.scale, 0.018, 8, 18));
  const jetMat = mkMat(new THREE.MeshStandardMaterial({
    color: 0x334155, metalness: 0.85, roughness: 0.36, emissive: 0x0ea5e9, emissiveIntensity: 0.46, side: THREE.FrontSide,
  }));
  const jetGroup = new THREE.Group();
  jetGroup.visible = false;
  const jetAnchorL = mkSocket(jetGroup, -spec.jet.x, spec.jet.y, spec.jet.z, spec.jet.tiltX, 0, -0.06);
  const jetAnchorR = mkSocket(jetGroup, spec.jet.x, spec.jet.y, spec.jet.z, spec.jet.tiltX, 0, 0.06);
  for (const anc of [jetAnchorL, jetAnchorR]) {
    const cowl = mark(new THREE.Mesh(cowlGeo, alloyMat));
    cowl.position.z = -0.22 * spec.jet.scale;
    const jRing = mark(new THREE.Mesh(jetRingGeo, jetMat));
    jRing.position.z = 0.14 * spec.jet.scale;
    anc.add(cowl, jRing);
  }
  grp.add(jetGroup);

  // 7. Breaker-only twin recessed 3200K warm-tungsten shoulder lamp lenses
  let lampGroup = null;
  let lampLensMat = null;
  let lampHaloMat = null;
  if (frameId === 'breaker') {
    const yBase = spineBone ? 1.21 : 4.426;
    lampGroup = new THREE.Group();
    lampGroup.name = 'Ironreef_BreakerLampLenses';
    lampGroup.userData.isVFX = true;

    const lensGeo = mkGeo(new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5));
    lensGeo.rotateX(-Math.PI * 0.5);
    lensGeo.scale(1.0, 1.0, 0.20);
    lampLensMat = mkMat(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending,
      uniforms: { uPulse: { value: 1.0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uPulse; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(dot(vN, vV), 0.0, 1.0); float core = pow(max(0.0001, ndv), 2.8); float rim = pow(max(0.0001, 1.0 - ndv), 2.8); vec3 col = mix(vec3(0.76, 0.42, 0.12), vec3(0.92, 0.78, 0.48), core) + vec3(0.22, 0.50, 0.66) * rim * 0.14; float a = clamp((0.14 + 0.24 * core + 0.06 * rim) * uPulse, 0.0, 0.40); gl_FragColor = vec4(col * (0.28 + 0.10 * uPulse), a); }`,
    }));

    const haloGeo = mkGeo(new THREE.CircleGeometry(0.142, 20));
    lampHaloMat = mkMat(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.AdditiveBlending,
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
    host.add(lampGroup);
  }

  host.add(grp);
  return {
    group: grp,
    hullGroup, hullAnchorL, hullAnchorR,
    weapGroup, weapAnchor,
    sonarGroup, sonarAnchor,
    winchGroup, winchAnchor,
    jetGroup, jetAnchorL, jetAnchorR,
    collar: collarGroup, collarAnchor,
    tipMat, finMat, coilMat, winchMat, jetMat, collarMat,
    lampGroup, lampLensMat, lampHaloMat, geos, mats,
  };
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
  const pulse = 0.80 + 0.20 * Math.sin(elapsedSec * 3.8);

  rig.hullGroup.visible = hT >= 1;
  if (hT >= 1) {
    const sc = 0.90 + hT * 0.06;
    rig.hullAnchorL.scale.setScalar(sc);
    rig.hullAnchorR.scale.setScalar(sc);
    rig.finMat.emissiveIntensity = 0.18 + hT * 0.10;
  }
  rig.weapGroup.visible = wT >= 1;
  if (wT >= 1) {
    rig.weapAnchor.scale.setScalar(0.90 + wT * 0.06);
    rig.coilMat.emissiveIntensity = (0.38 + wT * 0.14) * pulse;
  }
  rig.sonarGroup.visible = sT >= 1;
  if (sT >= 1) {
    rig.sonarAnchor.scale.setScalar(0.90 + sT * 0.05);
    rig.tipMat.emissiveIntensity = (0.52 + sT * 0.16) * pulse;
  }
  rig.winchGroup.visible = rT >= 1;
  if (rT >= 1) {
    rig.winchAnchor.scale.setScalar(0.90 + rT * 0.06);
    rig.winchMat.emissiveIntensity = (0.42 + rT * 0.14) * pulse;
  }
  rig.jetGroup.visible = jT >= 1;
  if (jT >= 1) {
    const jSc = 0.92 + jT * 0.05;
    rig.jetAnchorL.scale.setScalar(jSc);
    rig.jetAnchorR.scale.setScalar(jSc);
    rig.jetMat.emissiveIntensity = (0.34 + jT * 0.12) * pulse;
  }
  rig.collar.visible = mk >= 2;
  if (mk >= 2) {
    rig.collarAnchor.scale.setScalar(0.96 + (mk - 2) * 0.03);
    rig.collarMat.emissive.setHex(SUIT_TIER_COLORS[mk - 1]);
    rig.collarMat.emissiveIntensity = (0.36 + mk * 0.10) * pulse;
  }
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
