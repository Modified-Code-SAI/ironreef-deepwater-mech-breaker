// Ironreef v8.0: Story POIs, Snapped Amber Power Cables, Showcase Caustic Shaft
// & Active Sonar 3D Acoustic Guide Thread. Extends v7_ambient_fauna.mjs cleanly
// (zero primitive stand-in creatures). Zero per-frame heap allocations.

import * as THREE from 'three';
import { V8_CABLE_TRAILS, V8_WORLD_POIS, getPoiWorldPos } from '../sim/v8_open_world_campaign.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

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
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(clamp(abs(dot(vN, vV)), 0.0, 1.0), 1.8); float fade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.55, vUv.y); gl_FragColor = vec4(uColor, rim * fade * 0.14); }`,
  });
  const shaftL = new THREE.Mesh(shaftGeo, shaftMat);
  shaftL.position.set(14.0, sampleSeabedHeight(14, 0, seed) + 10.5, 0.2);
  gantryGroup.add(shaftL);
  root.add(gantryGroup);

  // 3. Glowing Snapped Seabed Power-Cable Trails & Compact Relay Junction Nodes
  const cableGroup = new THREE.Group();
  cableGroup.name = 'Ironreef_V8CableTrails';
  const buoyBaseGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.34, 8);
  const buoyBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 });
  const buoyCapGeo = new THREE.SphereGeometry(0.15, 8, 8);
  const buoyMatAmber = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const buoyMatCyan = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const cableEntries = [];
  for (let c = 0; c < V8_CABLE_TRAILS.length; c++) {
    const tr = V8_CABLE_TRAILS[c];
    const pts = tr.waypoints.map((w) => {
      const gy = sampleSeabedHeight(w[0], w[2], seed);
      return new THREE.Vector3(w[0], Math.max(gy + 0.35, w[1]), w[2]);
    });
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 0.14, 6, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x1e2e40,
      roughness: 0.62,
      metalness: 0.48,
      emissive: new THREE.Color(tr.colorHex),
      emissiveIntensity: 0.55,
    });
    const mesh = new THREE.Mesh(tubeGeo, tubeMat);
    cableGroup.add(mesh);
    const bMat = tr.colorHex === '#22D3EE' ? buoyMatCyan : buoyMatAmber;
    for (let p = 1; p < pts.length; p++) {
      const base = new THREE.Mesh(buoyBaseGeo, buoyBaseMat);
      base.position.set(pts[p].x, pts[p].y + 0.16, pts[p].z);
      const cap = new THREE.Mesh(buoyCapGeo, bMat);
      cap.position.set(pts[p].x, pts[p].y + 0.42, pts[p].z);
      cableGroup.add(base, cap);
    }
    cableEntries.push({ mesh, worldPts: pts });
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
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; void main() { float fade = pow(1.0 - vUv.y, 2.2) * smoothstep(0.0, 0.12, vUv.y); gl_FragColor = vec4(uColor, fade * 0.28); }`,
  });
  const beamGeo = new THREE.CylinderGeometry(0.10, 0.34, 24, 10, 1, true);
  beamGeo.translate(0, 12, 0);
  for (let i = 0; i < V8_WORLD_POIS.length; i++) {
    const poi = V8_WORLD_POIS[i];
    if (poi.kind === 'hub') continue;
    const wp = getPoiWorldPos(poi, seed);
    const holder = new THREE.Group();
    holder.position.set(wp[0], wp[1] - 2.4, wp[2]);
    if (poi.kind === 'story_dome') {
      const base = new THREE.Mesh(baseGeo, baseMat);
      const dome = new THREE.Mesh(domeGeo, domeMat);
      dome.position.y = 0.6;
      holder.add(base, dome);
    }
    const beam = new THREE.Mesh(beamGeo, beaconMat);
    holder.add(beam);
    poiGroup.add(holder);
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
    const specs = [
      { key: 'prop_coral_outcrop', x: 1.5, z: -19.5, yOff: -0.35, rot: [0, 0.7, 0], scale: 1.35 },
      { key: 'prop_coral_outcrop', x: 27.5, z: -22.5, yOff: -0.35, rot: [0, -1.1, 0], scale: 1.28 },
      { key: 'prop_scatter_coral_cluster', x: 4.2, z: -34.0, yOff: -0.3, rot: [0, 1.4, 0], scale: 1.25 },
      { key: 'prop_sunken_wreck', x: -16.0, z: -72.0, yOff: 14.0, rot: [0.08, 0.65, -0.18], scale: 2.2 },
    ];
    for (let i = 0; i < specs.length; i++) {
      if (hydratedVistaIdx.has(i)) continue;
      const s = specs[i];
      if (!assetLoader.modelCache.has(s.key)) continue;
      const inst = assetLoader.instantiateModel(s.key, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.45 });
      if (!inst?.root) continue;
      const gy = sampleSeabedHeight(s.x, s.z, seed);
      inst.root.position.set(s.x, gy + s.yOff, s.z);
      inst.root.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      inst.root.scale.setScalar(s.scale);
      inst.root.traverse((o) => { if (o.isMesh && o.userData?.isCollider) o.visible = false; });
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

  return { root, triggerAcousticGuide, update };
}
