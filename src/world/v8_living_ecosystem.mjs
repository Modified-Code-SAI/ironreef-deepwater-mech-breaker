// Ironreef v8.0: Story POIs, Snapped Amber Power Cables, Showcase Caustic Shaft
// & Active Sonar 3D Acoustic Guide Thread. Extends v7_ambient_fauna.mjs cleanly
// (zero primitive stand-in creatures). Zero per-frame heap allocations.

import * as THREE from 'three';
import { V8_CABLE_TRAILS, V8_WORLD_POIS, getPoiWorldPos } from '../sim/v8_open_world_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { computeGroundedPlacement } from '../sim/v11_grounding_math.mjs';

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
  const buoyBaseGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.56, 8);
  const buoyBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.62, metalness: 0.58 });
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
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    cableGroup.add(mesh);
    const isCyan = tr.colorHex === '#22D3EE';
    for (let p = 4; p < huggedPts.length; p += 9) buoyPlacements.push({ hp: huggedPts[p], isCyan });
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

  // 4. Story Observation Dome Markers & Soft-Gradient Sonar Columns
  const poiGroup = new THREE.Group();
  poiGroup.name = 'Ironreef_V8PoiMarkers';
  const domeGeo = new THREE.SphereGeometry(5.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    roughness: 0.14,
    metalness: 0.15,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.28,
    side: THREE.DoubleSide,
  });
  const baseGeo = new THREE.CylinderGeometry(6.1, 6.8, 1.8, 12);
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.55 });
  const beaconMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0x38bdf8) } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(max(clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0001), 1.6); float fade = pow(max(1.0 - vUv.y, 0.0001), 2.2) * smoothstep(0.0, 0.14, vUv.y); gl_FragColor = vec4(uColor, fade * rim * 0.09); }`,
  });
  const beamGeo = new THREE.CylinderGeometry(0.04, 0.85, 14, 14, 1, true);
  beamGeo.translate(0, 7, 0);
  const beamPositions = [];
  for (let i = 0; i < V8_WORLD_POIS.length; i++) {
    const poi = V8_WORLD_POIS[i];
    if (poi.kind === 'hub') continue;
    const wp = getPoiWorldPos(poi, seed);
    const groundY = sampleSeabedHeight(wp[0], wp[2], seed);
    if (poi.kind === 'story_dome') {
      const holder = new THREE.Group();
      holder.position.set(wp[0], groundY - 0.55, wp[2]);
      const base = new THREE.Mesh(baseGeo, baseMat);
      const dome = new THREE.Mesh(domeGeo, domeMat);
      dome.position.y = 0.6;
      holder.add(base, dome);
      poiGroup.add(holder);
    }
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

  function hydrateVistaLandmarks() {
    if (vistaHydrated || !assetLoader?.modelCache) return;
    // Grounded coral canyon + perched Carrier IX Bow in open canyon gap (walk lane [8..20, 0..-16] open, zero floating props!)
    const specs = [
      { key: 'prop_sunken_wreck', x: 25.0, z: -21.0, yOff: 0.25, rot: [0.12, -0.82, -0.20], scale: [1.18, 1.18, 1.18] },
      { key: 'prop_coral_outcrop', x: 0.5, z: -21.5, yOff: -0.75, rot: [0.03, 0.55, -0.02], scale: [1.46, 1.18, 1.32] },
      { key: 'prop_coral_outcrop', x: -7.5, z: -27.5, yOff: -0.78, rot: [0.02, 2.38, 0.03], scale: [1.34, 1.64, 1.50] },
      { key: 'prop_coral_outcrop', x: -18.5, z: -15.5, yOff: -0.78, rot: [0.04, 4.12, -0.04], scale: [1.62, 1.32, 1.44] },
      { key: 'prop_coral_outcrop', x: 32.5, z: -19.5, yOff: -0.72, rot: [-0.02, -1.05, 0.03], scale: [1.28, 1.42, 1.35] },
      { key: 'prop_coral_outcrop', x: 28.5, z: -14.0, yOff: -0.82, rot: [-0.03, 1.84, 0.04], scale: [1.54, 1.24, 1.40] },
      // Foreground & midground multi-species organic reef dressing
      { key: 'prop_scatter_coral_cluster', x: 5.5, z: -14.5, yOff: -0.28, rot: [0, 0.9, 0], scale: [1.18, 1.18, 1.18] },
      { key: 'prop_scatter_coral_cluster', x: 21.2, z: -12.5, yOff: -0.28, rot: [0, -0.4, 0], scale: [1.16, 1.16, 1.16] },
      { key: 'prop_scatter_reef_boulder', x: 7.5, z: -19.5, yOff: -0.40, rot: [0.05, 0.45, -0.04], scale: [1.22, 1.22, 1.22] },
      { key: 'prop_scatter_reef_boulder', x: 30.5, z: -15.5, yOff: -0.40, rot: [-0.03, -1.2, 0.04], scale: [1.18, 1.18, 1.18] },
      { key: 'prop_scatter_sponge_rubble', x: 8.8, z: -11.5, yOff: -0.26, rot: [0, 1.2, 0], scale: [1.15, 1.15, 1.15] },
      { key: 'prop_scatter_sponge_rubble', x: 11.2, z: -25.5, yOff: -0.28, rot: [0, 2.3, 0], scale: [1.24, 1.24, 1.24] },
    ];
    for (let i = 0; i < specs.length; i++) {
      if (hydratedVistaIdx.has(i)) continue;
      const s = specs[i];
      if (!assetLoader.modelCache.has(s.key)) continue;
      const inst = assetLoader.instantiateModel(s.key, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.45 });
      if (!inst?.root) continue;
      const fpRad = s.key === 'prop_sunken_wreck' ? 4.5 : s.key === 'prop_coral_outcrop' ? 4.2 : 2.1;
      const g = computeGroundedPlacement(s.x, s.z, fpRad, seed, { extraSinkM: Math.max(0.42, -s.yOff), maxTiltRad: 0.30 });
      inst.root.position.set(s.x, g.y, s.z);
      inst.root.rotation.order = 'YXZ';
      inst.root.rotation.set(s.rot[0] + g.tiltPitch * 0.6, s.rot[1], s.rot[2] + g.tiltRoll * 0.6);
      if (Array.isArray(s.scale)) inst.root.scale.set(s.scale[0], s.scale[1], s.scale[2]);
      else inst.root.scale.setScalar(s.scale);
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData?.isCollider) o.visible = false;
        if (s.key !== 'prop_sunken_wreck') o.castShadow = false;
        if (s.key === 'prop_sunken_wreck' && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (let mi = 0; mi < mats.length; mi++) {
            const m = mats[mi];
            if (m && typeof m.emissiveIntensity === 'number' && m.emissiveIntensity > 0.38) m.emissiveIntensity = 0.38;
            // Weather flat bright orange/yellow bollards & lifebuoy on Carrier IX hull into muted aged bronze-rust
            if (m?.color && m.color.r > 0.58 && m.color.g > 0.25 && m.color.b < 0.38) m.color.setHex(0x615548);
          }
        }
      });
      poiGroup.add(inst.root);
      hydratedVistaIdx.add(i);
    }
    if (hydratedVistaIdx.size === specs.length) vistaHydrated = true;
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

    if (!showcaseMode && guideTimer > 0 && playerPos && guidanceTargetPos) {
      guideTimer = Math.max(0, guideTimer - dt);
      const fade = Math.min(1, guideTimer / 1.8) * (0.65 + 0.3 * Math.sin(timeSec * 7.5));
      guideMat.opacity = fade * 0.85;
      const attr = guideLine.geometry.attributes.position;
      const dx = guidanceTargetPos[0] - playerPos[0];
      const dy = guidanceTargetPos[1] - playerPos[1];
      const dz = guidanceTargetPos[2] - playerPos[2];
      const maxLen = Math.min(1, 95 / Math.max(1, Math.hypot(dx, dy, dz)));
      for (let i = 0; i <= GUIDE_SEGS; i++) {
        const t = (i / GUIDE_SEGS) * maxLen;
        attr.setXYZ(
          i,
          playerPos[0] + dx * t - ox,
          playerPos[1] + 2.2 + dy * t + Math.sin((i / GUIDE_SEGS) * Math.PI) * 3.5 - oy,
          playerPos[2] + dz * t - oz
        );
      }
      attr.needsUpdate = true;
      guideLine.visible = true;
    } else {
      guideLine.visible = false;
    }
  }

  return { root, triggerAcousticGuide, update, isVistaHydrated: () => vistaHydrated, getHydratedVistaCount: () => hydratedVistaIdx.size };
}
