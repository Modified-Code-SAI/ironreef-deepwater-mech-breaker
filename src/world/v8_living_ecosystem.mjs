// Ironreef v8.0: Story POIs, Snapped Amber Power Cables, Showcase Caustic Shaft
// & Active Sonar 3D Acoustic Guide Thread. Extends v7_ambient_fauna.mjs cleanly
// (zero primitive stand-in creatures). Zero per-frame heap allocations.

import * as THREE from 'three';
import { V8_CABLE_TRAILS, V8_WORLD_POIS, getPoiWorldPos } from '../sim/v8_open_world_campaign.mjs';
import { V13_EXTRA_POIS, getV13PoiWorldPos } from '../sim/v13_sovereign_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { computeGroundedPlacement } from '../sim/v11_grounding_math.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

const _yAxis = new THREE.Vector3(0, 1, 0);
const _qSlope = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _eSlope = new THREE.Euler(0, 0, 0, 'XYZ');
const BASE_VISTA_SPECS = Object.freeze([
  { key: 'prop_sunken_wreck', x: 27.6, z: -24.4, yOff: 5.2, rot: [-0.14, 2.62, -0.05], scale: [1.16, 1.16, 1.16] },
  { key: 'prop_basalt_arch', x: -8.5, z: -25.0, yOff: -1.3, rot: [0.02, 0.48, 0.0], scale: [1.92, 2.02, 1.92] },
  { key: 'prop_coral_outcrop', x: -1.5, z: -18.5, yOff: -0.75, rot: [0.03, 0.55, -0.02], scale: [1.52, 1.38, 1.44] },
  { key: 'prop_coral_outcrop', x: 24.0, z: -13.5, yOff: -0.82, rot: [-0.03, 1.84, 0.04], scale: [1.48, 1.32, 1.42] },
  { key: 'prop_scatter_coral_cluster', x: 4.8, z: -13.2, yOff: -0.28, rot: [0, 0.9, 0], scale: [1.38, 1.32, 1.38] },
  { key: 'prop_scatter_coral_cluster', x: 21.8, z: -11.2, yOff: -0.28, rot: [0, -0.4, 0], scale: [1.36, 1.28, 1.36] },
  { key: 'prop_scatter_reef_boulder', x: 7.5, z: -18.5, yOff: -0.40, rot: [0.05, 0.45, -0.04], scale: [1.28, 1.22, 1.28] },
  { key: 'prop_scatter_reef_boulder', x: 19.2, z: -18.2, yOff: -0.42, rot: [-0.04, -1.2, 0.03], scale: [1.24, 1.14, 1.24] },
]);

export function createV8LivingEcosystem(scene, floatingOrigin, sharedUniforms, { seed = 1337, assetLoader = null } = {}) {
  const root = new THREE.Group();
  root.name = 'Ironreef_V8LivingEcosystem';
  scene.add(root);

  // 1. Soft overhead volumetric showcase light shaft (Title & Hangar — zero untextured box primitives)
  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'Ironreef_V8ShowcaseShafts';
  const shaftGeo = new THREE.CylinderGeometry(1.6, 5.2, 22, 16, 1, true);
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0x67e8f9) } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(max(clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0001), 1.8); float fade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y)); gl_FragColor = vec4(uColor, rim * fade * 0.14); }`,
  });
  const shaftL = new THREE.Mesh(shaftGeo, shaftMat);
  shaftL.userData.excludeFromGtao = true;
  shaftL.position.set(14.0, sampleSeabedHeight(14, 0, seed) + 10.5, 0.2);
  gantryGroup.add(shaftL);
  root.add(gantryGroup);

  // 3. Weathered Armored Seabed Power-Cable Trails & Warm 3200K Amber Junction Lanterns
  const cableGroup = new THREE.Group();
  cableGroup.name = 'Ironreef_V8CableTrails';
  cableGroup.userData.excludeFromGtao = true;
  const buoyBaseGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.56, 8);
  const buoyBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.62, metalness: 0.58 });
  ensureImmutablePbrPlaceholders(buoyBaseMat, { anisotropy: 2 });
  const buoyCapGeo = new THREE.SphereGeometry(0.14, 8, 8);
  const buoyMatAmber = new THREE.MeshBasicMaterial({ color: 0xffb648 });
  const buoyMatCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const cableEntries = [];
  const buoyPlacements = [];
  for (let c = 0; c < V8_CABLE_TRAILS.length; c++) {
    const tr = V8_CABLE_TRAILS[c];
    const ctrlPts = tr.waypoints.map((w) => new THREE.Vector3(w[0], w[1], w[2]));
    const rawCurve = new THREE.CatmullRomCurve3(ctrlPts);
    const huggedPts = [];
    for (let s = 0; s <= 36; s++) {
      const p = rawCurve.getPoint(s / 36);
      const gy = sampleSeabedHeight(p.x, p.z, seed);
      huggedPts.push(new THREE.Vector3(p.x, gy + 0.14, p.z));
    }
    const curve = new THREE.CatmullRomCurve3(huggedPts);
    const tubeGeo = new THREE.TubeGeometry(curve, 44, 0.085, 6, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x1b2634, roughness: 0.68, metalness: 0.42,
      emissive: new THREE.Color(tr.colorHex), emissiveIntensity: 0.10,
    });
    ensureImmutablePbrPlaceholders(tubeMat, { anisotropy: 2 });
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    cableGroup.add(mesh);
    const isCyan = tr.colorHex === '#22D3EE';
    for (let p = 4; p < huggedPts.length; p += 9) {
      const hp = huggedPts[p];
      if (Math.hypot(hp.x - 96, hp.z + 230) < 46) continue;
      buoyPlacements.push({ hp, isCyan });
    }
    cableEntries.push({ mesh, worldPts: huggedPts });
  }
  if (buoyPlacements.length > 0) {
    const _dm = new THREE.Object3D();
    const baseInst = new THREE.InstancedMesh(buoyBaseGeo, buoyBaseMat, buoyPlacements.length);
    const cyanList = buoyPlacements.filter((b) => b.isCyan);
    const amberList = buoyPlacements.filter((b) => !b.isCyan);
    buoyPlacements.forEach((b, idx) => { _dm.position.set(b.hp.x, b.hp.y + 0.24, b.hp.z); _dm.updateMatrix(); baseInst.setMatrixAt(idx, _dm.matrix); });
    baseInst.instanceMatrix.needsUpdate = true; cableGroup.add(baseInst);
    if (cyanList.length > 0) {
      const cInst = new THREE.InstancedMesh(buoyCapGeo, buoyMatCyan, cyanList.length);
      cyanList.forEach((b, idx) => { _dm.position.set(b.hp.x, b.hp.y + 0.56, b.hp.z); _dm.updateMatrix(); cInst.setMatrixAt(idx, _dm.matrix); });
      cInst.instanceMatrix.needsUpdate = true; cableGroup.add(cInst);
    }
    if (amberList.length > 0) {
      const aInst = new THREE.InstancedMesh(buoyCapGeo, buoyMatAmber, amberList.length);
      amberList.forEach((b, idx) => { _dm.position.set(b.hp.x, b.hp.y + 0.56, b.hp.z); _dm.updateMatrix(); aInst.setMatrixAt(idx, _dm.matrix); });
      aInst.instanceMatrix.needsUpdate = true; cableGroup.add(aInst);
    }
  }
  root.add(cableGroup);

  // 4. Story Observation Cupolas (hydrated from real sculpted prop_dive_bell GLBs — zero primitive cylinders!)
  const poiGroup = new THREE.Group();
  poiGroup.name = 'Ironreef_V8PoiMarkers';
  const beaconMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0x38bdf8) } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(max(clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0001), 1.6); float fade = pow(max(1.0 - vUv.y, 0.0001), 2.2) * smoothstep(0.0, 0.14, vUv.y); gl_FragColor = vec4(uColor, fade * rim * 0.07); }`,
  });
  const beamGeo = new THREE.CylinderGeometry(0.04, 0.65, 8.5, 12, 1, true);
  beamGeo.translate(0, 4.25, 0);
  const beamPositions = [];
  const storyDomeSpots = [];
  for (let i = 0; i < V8_WORLD_POIS.length; i++) {
    const poi = V8_WORLD_POIS[i];
    if (poi.kind === 'hub') continue;
    const wp = getPoiWorldPos(poi, seed);
    const groundY = sampleSeabedHeight(wp[0], wp[2], seed);
    if (poi.kind === 'story_dome' && poi.id !== 'poi_abyss_4' && poi.id !== 'poi_station_abyss4') {
      storyDomeSpots.push({ x: wp[0], y: groundY, z: wp[2], rotY: i * 1.1 });
    }
    beamPositions.push([wp[0], groundY - 0.55, wp[2]]);
  }
  for (let i = 0; i < V13_EXTRA_POIS.length; i++) {
    const wp = getV13PoiWorldPos(V13_EXTRA_POIS[i], seed);
    const groundY = sampleSeabedHeight(wp[0], wp[2], seed);
    beamPositions.push([wp[0], groundY - 0.55, wp[2]]);
  }
  if (beamPositions.length > 0) {
    const _bm = new THREE.Object3D();
    const beamInst = new THREE.InstancedMesh(beamGeo, beaconMat, beamPositions.length);
    beamInst.userData.excludeFromGtao = true;
    beamPositions.forEach((bp, idx) => { _bm.position.set(bp[0], bp[1], bp[2]); _bm.updateMatrix(); beamInst.setMatrixAt(idx, _bm.matrix); });
    beamInst.instanceMatrix.needsUpdate = true;
    poiGroup.add(beamInst);
  }
  root.add(poiGroup);

  // 5. Active Sonar [Q] 3D Acoustic Guide Thread leading to active Story Mission / Waypoint
  const GUIDE_SEGS = 14;
  const guidePos = new Float32Array((GUIDE_SEGS + 1) * 3);
  const guideGeo = new THREE.BufferGeometry();
  guideGeo.setAttribute('position', new THREE.BufferAttribute(guidePos, 3));
  const guideMat = new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.0 });
  const guideLine = new THREE.Line(guideGeo, guideMat);
  guideLine.frustumCulled = false;
  guideLine.userData.isVFX = true;
  root.add(guideLine);
  let guideTimer = 0;
  let vistaHydrated = false;
  const hydratedVistaIdx = new Set();
  const hydratedVistaRoots = [];
  const pendingVistaKeys = new Set();
  function requestVistaGlb(key) {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (!pendingVistaKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingVistaKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingVistaKeys.delete(key));
    }
    return false;
  }

  const vistaSpecs = [...BASE_VISTA_SPECS, ...storyDomeSpots.map((d) => ({ key: 'prop_dive_bell', x: d.x, z: d.z, yOff: 1.4, rot: [0, d.rotY, 0], scale: [1.75, 1.75, 1.75] }))];
  function hydrateVistaLandmarks() {
    if (vistaHydrated || !assetLoader?.modelCache) return;
    let built = 0;
    for (let i = 0; i < vistaSpecs.length && built < 1; i++) {
      if (hydratedVistaIdx.has(i)) continue;
      const s = vistaSpecs[i];
      if (!requestVistaGlb(s.key)) continue;
      const inst = assetLoader.instantiateModel(s.key, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.45 });
      if (!inst?.root) continue;
      const fpRad = s.key === 'prop_sunken_wreck' ? 4.5 : s.key === 'prop_coral_outcrop' ? 4.2 : 2.1;
      const sinkM = s.yOff >= 0 ? 0.15 : Math.max(0.42, -s.yOff);
      const g = computeGroundedPlacement(s.x, s.z, fpRad, seed, { extraSinkM: sinkM, maxTiltRad: s.key === 'prop_sunken_wreck' ? 0.12 : 0.30 });
      inst.root.position.set(s.x, g.y + Math.max(0, s.yOff), s.z);
      _eSlope.set(s.rot[0] + g.tiltPitch * 0.6, 0, s.rot[2] + g.tiltRoll * 0.6, 'XYZ');
      _qSlope.setFromEuler(_eSlope); _qYaw.setFromAxisAngle(_yAxis, s.rot[1]);
      inst.root.quaternion.copy(_qSlope).multiply(_qYaw);
      if (Array.isArray(s.scale)) inst.root.scale.set(s.scale[0], s.scale[1], s.scale[2]);
      else inst.root.scale.setScalar(s.scale);
      const isFarVista = s.key === 'prop_sunken_wreck' || s.key === 'prop_basalt_arch';
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData?.isCollider) o.visible = false;
        o.castShadow = false;
        if (isFarVista) o.receiveShadow = false;
        if ((s.key === 'prop_sunken_wreck' || s.key === 'prop_dive_bell') && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (let mi = 0; mi < mats.length; mi++) {
            const m = mats[mi];
            if (m && typeof m.emissiveIntensity === 'number' && m.emissiveIntensity > 0.16) m.emissiveIntensity = 0.16;
            if (m?.color && m.color.r > 0.58 && m.color.g > 0.25 && m.color.b < 0.38) m.color.setHex(0x615548);
          }
        }
        o.updateMatrix(); o.matrixAutoUpdate = false;
      });
      inst.root.updateMatrix(); inst.root.matrixAutoUpdate = false;
      poiGroup.add(inst.root);
      hydratedVistaRoots.push({ root: inst.root, wx: s.x, wz: s.z });
      hydratedVistaIdx.add(i);
      built++;
    }
    if (hydratedVistaIdx.size === vistaSpecs.length) vistaHydrated = true;
  }

  function triggerAcousticGuide() {
    guideTimer = 6.5;
  }

  function update(playerPos, guidanceTargetPos, dt = 1 / 60, timeSec = 0, { showcaseMode = false } = {}) {
    hydrateVistaLandmarks();
    const ox = floatingOrigin?.originX || 0;
    const oy = floatingOrigin?.originY || 0;
    const oz = floatingOrigin?.originZ || 0;
    cableGroup.visible = !showcaseMode;
    poiGroup.visible = !showcaseMode;
    gantryGroup.visible = showcaseMode;
    gantryGroup.position.set(-ox, -oy, -oz);
    cableGroup.position.set(-ox, -oy, -oz);
    poiGroup.position.set(-ox, -oy, -oz);
    const hasPos = playerPos != null;
    const px = hasPos ? (Array.isArray(playerPos) ? playerPos[0] : playerPos.x) : 0;
    const pz = hasPos ? (Array.isArray(playerPos) ? playerPos[2] : playerPos.z) : 0;
    for (let i = 0; i < hydratedVistaRoots.length; i++) {
      const vr = hydratedVistaRoots[i];
      if (showcaseMode || !hasPos) { vr.root.visible = true; continue; }
      const dx = vr.wx - px, dz = vr.wz - pz;
      vr.root.visible = (dx * dx + dz * dz) <= 9025;
    }

    // Legacy 1px THREE.Line retired in favor of v12 smooth volumetric seafloor-hugging Sonar Ribbon
    guideLine.visible = false;
    if (guideTimer > 0) guideTimer = Math.max(0, guideTimer - dt);
  }

  hydrateVistaLandmarks();
  function dispose() {
    root.traverse?.((o) => {
      if (o.isMesh && o.geometry && !o.userData?.isShared) o.geometry.dispose?.();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
    });
    shaftGeo.dispose(); shaftMat.dispose(); buoyBaseGeo.dispose(); buoyBaseMat.dispose();
    buoyCapGeo.dispose(); buoyMatAmber.dispose(); buoyMatCyan.dispose(); beamGeo.dispose(); beaconMat.dispose();
    guideGeo.dispose(); guideMat.dispose();
    if (root.parent) root.parent.remove(root);
  }
  return { root, triggerAcousticGuide, update, dispose, isVistaHydrated: () => vistaHydrated, getHydratedVistaCount: () => hydratedVistaIdx.size };
}
