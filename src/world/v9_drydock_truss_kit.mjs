// Ironreef v9.0: Submerged Industrial Steel Truss Gantry Bay Kit (<= 350 LOC).
// Attaches modular weathered PBR I-beams, X-braced overhead gantries, perimeter columns,
// draped mooring chains, overhead hoist pulley hook, warm 3200K low-profile deck floods,
// and rising dry-dock micro-bubbles around Ironreef_V7DryDockAlcove without leg clipping.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

const BUBBLE_COUNT = 38;

function makeBeam(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, cast = false) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

const _m4Tmp = new THREE.Matrix4();
const _qTmp = new THREE.Quaternion();
const _eTmp = new THREE.Euler();
const _pTmp = new THREE.Vector3();
const _sTmp = new THREE.Vector3(1, 1, 1);

function pushBoxPart(parts, w, h, d, x, y, z, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  _eTmp.set(0, 0, rz); _qTmp.setFromEuler(_eTmp); _pTmp.set(x, y, z);
  _m4Tmp.compose(_pTmp, _qTmp, _sTmp); g.applyMatrix4(_m4Tmp); parts.push(g);
}
function mergePartsToMesh(parts, mat) {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  const m = new THREE.Mesh(merged, mat); m.castShadow = false; m.receiveShadow = true; return m;
}
function buildTrussSpan({ length, height, depth, chordSize, strutSize, bays, mat }) {
  const parts = [], halfH = height * 0.5, halfD = depth * 0.5, bayW = length / bays;
  const diagLen = Math.hypot(bayW, height), diagAng = Math.atan2(height, bayW);
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) pushBoxPart(parts, length, chordSize, chordSize, 0, sy * halfH, sz * halfD);
  for (let i = 0; i <= bays; i++) {
    const x = -length * 0.5 + i * bayW;
    for (const sz of [-1, 1]) pushBoxPart(parts, strutSize, height, strutSize, x, 0, sz * halfD);
    if (i < bays) {
      const cx = x + bayW * 0.5, flip = i % 2 === 0 ? 1 : -1;
      for (const sz of [-1, 1]) pushBoxPart(parts, diagLen, strutSize * 0.78, strutSize * 0.78, cx, 0, sz * halfD, flip * diagAng);
      pushBoxPart(parts, strutSize * 0.75, strutSize * 0.75, depth, cx, halfH, 0);
      pushBoxPart(parts, strutSize * 0.75, strutSize * 0.75, depth, cx, -halfH, 0);
    }
  }
  return mergePartsToMesh(parts, mat);
}

function buildDrapedChain(start, end, sagM, mat) {
  const pts = [];
  const segs = 12;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const arch = 4 * t * (1 - t);
    pts.push(new THREE.Vector3(
      start[0] + (end[0] - start[0]) * t,
      start[1] + (end[1] - start[1]) * t - sagM * arch,
      start[2] + (end[2] - start[2]) * t
    ));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 18, 0.055, 6, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

export function createDryDockTrussBay({ assetLoader = null, parentDeckMat = null } = {}) {
  const group = new THREE.Group();
  group.name = 'Ironreef_V9DryDockTrussBay';

  const steelAlbedo = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_albedo.png') || null;
  const steelNorm = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_normal.png') || null;
  const steelOrm = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_orm.png') || null;

  const trussMat = parentDeckMat
    ? parentDeckMat.clone()
    : new THREE.MeshStandardMaterial({
      color: 0x3b4858,
      map: steelAlbedo,
      normalMap: steelNorm,
      roughnessMap: steelOrm,
      metalnessMap: steelOrm,
      aoMap: steelOrm,
      roughness: 0.56,
      metalness: 0.78,
    });
  trussMat.color.setHex(0x526678);
  trussMat.roughness = trussMat.roughnessMap ? 0.92 : 0.54;
  trussMat.metalness = trussMat.metalnessMap ? 0.78 : 0.38;
  trussMat.envMapIntensity = 0.74;
  ensureImmutablePbrPlaceholders(trussMat, { anisotropy: 4 });

  const chainMat = new THREE.MeshStandardMaterial({
    color: 0x242c36,
    roughness: 0.46,
    metalness: 1.0,
  });
  ensureImmutablePbrPlaceholders(chainMat, { anisotropy: 2 });

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0x7c5824,
    roughness: 0.64,
    metalness: 0.0,
  });
  ensureImmutablePbrPlaceholders(hazardMat, { anisotropy: 2 });

  const floodBulbMat = new THREE.MeshBasicMaterial({
    color: 0xfad282,
  });
  floodBulbMat.userData = { excludeFromGtao: true };

  // 1. Rear vertical support columns (merged into 2 draw calls total)
  const colPositions = [[-6.8, 7.2], [6.8, 7.2], [-8.8, 2.2], [8.8, 2.2]];
  const colSteelParts = [], colBandParts = [];
  for (let i = 0; i < colPositions.length; i++) {
    const [cx, cz] = colPositions[i];
    pushBoxPart(colSteelParts, 0.68, 12.2, 0.68, cx, 5.4, cz);
    pushBoxPart(colSteelParts, 1.55, 0.65, 1.55, cx, -0.35, cz);
    pushBoxPart(colSteelParts, 0.78, 0.28, 0.78, cx, 1.68, cz);
    pushBoxPart(colBandParts, 0.75, 0.16, 0.75, cx, 1.9, cz);
  }
  group.add(mergePartsToMesh(colSteelParts, trussMat), mergePartsToMesh(colBandParts, hazardMat));

  // 2. Overhead cantilevered horizontal truss beams (y = 9.4m — frames Breaker/Goliath/Specter with zero crop)
  const rearSpan = buildTrussSpan({
    length: 14.8, height: 1.08, depth: 0.96, chordSize: 0.16, strutSize: 0.085, bays: 8, mat: trussMat,
  });
  rearSpan.position.set(0, 9.5, 7.2);
  group.add(rearSpan);

  const sideSpanL = buildTrussSpan({
    length: 12.8, height: 0.96, depth: 0.88, chordSize: 0.15, strutSize: 0.08, bays: 7, mat: trussMat,
  });
  sideSpanL.position.set(-6.9, 9.5, 1.4);
  sideSpanL.rotation.y = Math.PI * 0.5;
  group.add(sideSpanL);

  const sideSpanR = buildTrussSpan({
    length: 12.8, height: 0.96, depth: 0.88, chordSize: 0.15, strutSize: 0.08, bays: 7, mat: trussMat,
  });
  sideSpanR.position.set(6.9, 9.5, 1.4);
  sideSpanR.rotation.y = Math.PI * 0.5;
  group.add(sideSpanR);

  // Diagonal overhead cross-brace above rear-center (adds authentic gantry depth!)
  const crossDiag = buildTrussSpan({
    length: 14.8, height: 0.78, depth: 0.72, chordSize: 0.12, strutSize: 0.07, bays: 9, mat: trussMat,
  });
  crossDiag.position.set(0.2, 10.6, 1.6);
  crossDiag.rotation.y = 0.24;
  group.add(crossDiag);

  // 3. Overhead hoist trolley & suspended forged steel pulley hook (offset right so helmet stays clear)
  const hoistGroup = new THREE.Group();
  hoistGroup.position.set(3.4, 9.8, 2.2);
  const trolley = makeBeam(new THREE.BoxGeometry(1.15, 0.45, 0.88), hazardMat, 0, -0.35, 0, 0, 0, 0, false);
  const cable = makeBeam(new THREE.CylinderGeometry(0.032, 0.032, 2.7, 6), chainMat, 0, -1.85, 0, 0, 0, 0, false);
  const pulley = makeBeam(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 12), trussMat, 0, -3.22, 0, 0, 0, Math.PI * 0.5, false);
  const hook = makeBeam(new THREE.TorusGeometry(0.22, 0.052, 6, 14, Math.PI * 1.4), chainMat, 0, -3.56, 0, 0, 0, -Math.PI * 0.65, false);
  hoistGroup.add(trolley, cable, pulley, hook);
  group.add(hoistGroup);

  // 4. Draped steel mooring chains connecting deck anchor eyes to rear gantry columns
  group.add(buildDrapedChain([-3.72, 0.36, 1.2], [-6.5, 2.1, 7.0], 0.92, chainMat));
  group.add(buildDrapedChain([3.72, 0.36, 1.2], [6.5, 2.1, 7.0], 0.92, chainMat));
  group.add(buildDrapedChain([-6.5, 9.1, 7.0], [-4.8, 9.2, 2.4], 0.55, chainMat));
  group.add(buildDrapedChain([6.5, 9.1, 7.0], [4.6, 9.2, 2.6], 0.62, chainMat));

  // 5. Rear access catwalk ramp behind turntable (grounds the dock into the coral reef)
  const ramp = makeBeam(new THREE.BoxGeometry(2.6, 0.22, 4.4), trussMat, 0, 0.16, 5.2, 0.08, 0, 0, false);
  const railGeo = new THREE.BoxGeometry(0.06, 0.72, 0.06);
  const topRailGeo = new THREE.BoxGeometry(0.06, 0.06, 4.2);
  for (const sx of [-1.22, 1.22]) {
    group.add(makeBeam(railGeo, hazardMat, sx, 0.62, 3.6, 0, 0, 0, false));
    group.add(makeBeam(railGeo, hazardMat, sx, 0.44, 6.8, 0, 0, 0, false));
    group.add(makeBeam(topRailGeo, hazardMat, sx, 0.88, 5.2, 0.08, 0, 0, false));
  }
  group.add(ramp);

  // 6. 4 Low-profile corner deck floodlight housings (height 0.30m @ r = 3.55m — ZERO leg clipping!)
  const housingGeo = new THREE.BoxGeometry(0.46, 0.26, 0.30);
  const lensGeo = new THREE.BoxGeometry(0.36, 0.16, 0.05);
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + (i * Math.PI) / 2;
    const fx = Math.cos(ang) * 3.55;
    const fz = Math.sin(ang) * 3.55;
    const lamp = new THREE.Group();
    lamp.position.set(fx, 0.56, fz);
    lamp.lookAt(0, 1.85, 0);
    lamp.add(makeBeam(housingGeo, trussMat, 0, 0, 0, 0, 0, 0, false));
    const lens = new THREE.Mesh(lensGeo, floodBulbMat);
    lens.position.set(0, 0.01, 0.14);
    lens.userData.isVFX = true;
    lens.userData.excludeFromGtao = true;
    lamp.add(lens);
    group.add(lamp);
  }

  // 7. Plate 06 Enclosed Flooded Steel Dry-Dock Bay (visible exclusively during Hangar inspection!)
  const hangarBay = new THREE.Group();
  hangarBay.name = 'Ironreef_Plate06HangarBay';
  hangarBay.visible = false;
  const bayWallMat = new THREE.MeshStandardMaterial({
    color: 0x1d2e3f, map: steelAlbedo, normalMap: steelNorm, normalScale: new THREE.Vector2(0.32, 0.32), roughnessMap: steelOrm, metalnessMap: steelOrm, aoMap: steelOrm,
    roughness: 0.64, metalness: 0.68, envMapIntensity: 0.54,
  });
  ensureImmutablePbrPlaceholders(bayWallMat, { anisotropy: 4 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x152230, roughness: 0.88, metalness: 0.28, envMapIntensity: 0.22 });
  ensureImmutablePbrPlaceholders(ceilingMat, { anisotropy: 2 });
  const skylightMat = new THREE.MeshBasicMaterial({ color: 0x2c9ec4, transparent: true, opacity: 0.28, side: THREE.DoubleSide });
  skylightMat.userData = { excludeFromGtao: true };
  // Ribbed metallic dark-steel dry-dock bulkhead wall at z=9.2 + smooth matte coffered ceiling (zero grazing speckle!)
  hangarBay.add(makeBeam(new THREE.BoxGeometry(26.0, 9.6, 0.6), bayWallMat, 0, 4.0, 9.4));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(0.6, 9.6, 22.0), bayWallMat, -12.0, 4.0, 0.2));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(0.6, 9.6, 22.0), bayWallMat, 12.0, 4.0, 0.2));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(26.0, 0.6, 22.0), bayWallMat, 0, -0.78, 0.2));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(26.0, 0.55, 8.6), ceilingMat, 0, 7.1, -6.2));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(26.0, 0.55, 7.2), ceilingMat, 0, 7.1, 6.8));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(8.6, 0.55, 5.4), ceilingMat, -8.8, 7.1, 0.7));
  hangarBay.add(makeBeam(new THREE.BoxGeometry(8.6, 0.55, 5.4), ceilingMat, 9.0, 7.1, 0.7));
  const skyPane = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 3.8), skylightMat);
  skyPane.rotation.x = Math.PI * 0.5; skyPane.position.set(0.1, 7.42, 0.7); skyPane.userData.isVFX = true;
  hangarBay.add(skyPane, makeBeam(new THREE.BoxGeometry(9.2, 0.24, 0.24), trussMat, 0.1, 7.02, 0.7), makeBeam(new THREE.BoxGeometry(0.24, 0.24, 4.4), trussMat, 0.1, 7.02, 0.7));
  const ribGeo = new THREE.BoxGeometry(0.56, 8.6, 1.05), panelGeo = new THREE.BoxGeometry(2.8, 3.1, 0.24), catGeo = new THREE.BoxGeometry(22.0, 0.20, 1.85);
  const girderGeo = new THREE.BoxGeometry(24.0, 0.46, 0.92), pipeGeo = new THREE.CylinderGeometry(0.11, 0.11, 8.4, 8);
  const pendShadeGeo = new THREE.ConeGeometry(0.52, 0.34, 10, 1, true), pendBulbGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const pendMat = new THREE.MeshBasicMaterial({ color: 0xe2b164 }); pendMat.userData = { excludeFromGtao: true };
  for (let rx = -10; rx <= 10; rx += 3.33) {
    hangarBay.add(makeBeam(ribGeo, trussMat, rx, 3.8, 8.75));
    if (rx < 9.5) hangarBay.add(makeBeam(panelGeo, trussMat, rx + 1.66, 2.0, 9.02), makeBeam(panelGeo, trussMat, rx + 1.66, 5.4, 9.02));
  }
  for (const px of [-5.2, -4.75, 4.9, 5.35]) hangarBay.add(makeBeam(pipeGeo, chainMat, px, 3.8, 8.35));
  for (const gy of [0.35, 4.15, 6.95]) hangarBay.add(makeBeam(girderGeo, trussMat, 0, gy, 8.65));
  // Upper steel maintenance catwalk + bolted handrail stanchions right in upper Hangar frame!
  hangarBay.add(makeBeam(catGeo, trussMat, 0, 4.15, 7.85), makeBeam(new THREE.BoxGeometry(22.0, 0.07, 0.07), hazardMat, 0, 5.10, 6.98));
  const postGeo = new THREE.BoxGeometry(0.08, 0.96, 0.08), pendCableGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6);
  for (let px = -9; px <= 9; px += 3) hangarBay.add(makeBeam(postGeo, trussMat, px, 4.62, 6.98));
  for (const [lx, lz] of [[-4.4, 4.4], [4.6, 4.4], [-4.2, -0.6], [4.8, -0.6]]) {
    hangarBay.add(makeBeam(pendCableGeo, chainMat, lx, 6.2, lz), makeBeam(pendShadeGeo, trussMat, lx, 5.42, lz));
    const pb = new THREE.Mesh(pendBulbGeo, pendMat); pb.position.set(lx, 5.26, lz); pb.userData.isVFX = true; pb.userData.excludeFromGtao = true;
    hangarBay.add(pb);
  }
  const craneMastGeo = new THREE.BoxGeometry(0.56, 7.6, 0.56), craneBaseGeo = new THREE.BoxGeometry(1.35, 0.50, 1.35);
  const craneArmGeo = new THREE.BoxGeometry(0.30, 0.34, 4.8), craneBandGeo = new THREE.BoxGeometry(0.64, 0.20, 0.64);
  for (const [cx, cz, dir] of [[-8.6, 7.0, 1], [8.6, 6.8, -1]]) {
    const craneGrp = new THREE.Group(); craneGrp.position.set(cx, 0, cz); craneGrp.rotation.y = dir * 0.42;
    craneGrp.add(makeBeam(craneBaseGeo, trussMat, 0, -0.45, 0), makeBeam(craneMastGeo, trussMat, 0, 3.4, 0), makeBeam(craneArmGeo, trussMat, 0, 5.65, -2.2, 0.14, 0, 0), makeBeam(craneBandGeo, hazardMat, 0, 2.2, 0));
    hangarBay.add(craneGrp);
  }
  hangarBay.traverse((o) => { if (o !== hangarBay) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
  group.add(hangarBay);

  // 8. Ambient rising dry-dock micro-bubbles (hollow-core Fresnel translucent shader outside turntable!)
  const bubGeo = new THREE.SphereGeometry(0.055, 8, 7);
  const bubMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV;\nvoid main() {\n#ifdef USE_INSTANCING\n vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 wn = mat3(instanceMatrix) * normal;\n#else\n vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 wn = normal;\n#endif\n vec3 n = normalMatrix * wn; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float fres = pow(max(1.0 - ndv, 0.0001), 2.5); gl_FragColor = vec4(vec3(0.56, 0.90, 1.0) * 1.15, fres * 0.42); }`,
  });
  bubMat.userData = { excludeFromGtao: true };
  const bubMesh = new THREE.InstancedMesh(bubGeo, bubMat, BUBBLE_COUNT);
  bubMesh.userData.isVFX = true;
  bubMesh.userData.excludeFromGtao = true;
  bubMesh.frustumCulled = false;
  const bubSeeds = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const r = 4.8 + ((i * 19) % 10) * 0.48;
    bubSeeds.push({
      x: Math.cos(a) * r,
      z: Math.sin(a) * r + 2.4,
      phase: (i * 0.37) % 1.0,
      speed: 0.09 + ((i * 13) % 7) * 0.018,
      scale: 0.65 + ((i * 11) % 6) * 0.18,
    });
  }
  group.add(bubMesh);

  function syncTexturesFromUrl(url, tex) {
    if (!tex) return;
    if (url?.endsWith('/rusted_hull_albedo.png')) {
      const c = tex.clone(); c.colorSpace = THREE.SRGBColorSpace; c.repeat.set(2, 2);
      c.wrapS = THREE.RepeatWrapping; c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true;
      trussMat.map = c; bayWallMat.map = c;
    } else if (url?.endsWith('/rusted_hull_normal.png')) {
      const c = tex.clone(); c.repeat.set(2, 2);
      c.wrapS = THREE.RepeatWrapping; c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true;
      trussMat.normalMap = c; bayWallMat.normalMap = c;
    } else if (url?.endsWith('/rusted_hull_orm.png')) {
      const c = tex.clone(); c.repeat.set(2, 2);
      c.wrapS = THREE.RepeatWrapping; c.wrapT = THREE.RepeatWrapping; c.needsUpdate = true;
      trussMat.roughnessMap = c; trussMat.metalnessMap = c; trussMat.aoMap = c;
      bayWallMat.roughnessMap = c; bayWallMat.metalnessMap = c; bayWallMat.aoMap = c;
    }
  }

  function update(elapsedSec = 0, hangarInspect = false) {
    hangarBay.visible = Boolean(hangarInspect);
    const t = Number(elapsedSec) || 0;
    hoistGroup.rotation.z = Math.sin(t * 0.55) * 0.025;
    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const b = bubSeeds[i];
      const u = (b.phase + t * b.speed) % 1.0;
      const y = 0.2 + u * 10.5;
      const swayX = Math.sin(t * 1.4 + i) * 0.22;
      const swayZ = Math.cos(t * 1.15 + i * 1.3) * 0.18;
      dummy.position.set(b.x + swayX, y, b.z + swayZ);
      dummy.scale.setScalar(b.scale * (0.7 + u * 0.55));
      dummy.updateMatrix();
      bubMesh.setMatrixAt(i, dummy.matrix);
    }
    bubMesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    const seenGeo = new Set();
    group.traverse((o) => { if (o.isMesh && o.geometry && !seenGeo.has(o.geometry)) { seenGeo.add(o.geometry); o.geometry.dispose(); } });
    trussMat.dispose();
    bayWallMat.dispose();
    ceilingMat.dispose();
    skylightMat.dispose();
    pendMat.dispose();
    chainMat.dispose();
    hazardMat.dispose();
    floodBulbMat.dispose();
    bubGeo.dispose();
    bubMat.dispose();
  }

  return { group, syncTexturesFromUrl, update, dispose };
}
