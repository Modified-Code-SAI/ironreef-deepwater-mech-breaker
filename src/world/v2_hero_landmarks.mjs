// Ironreef v2.0: Colossal Navigable Depth-Tier Hero Landmarks & Wreck SOS Beacons.
// Assembles Sunken Kelp Cathedral Arch (-55..-120m), Breached Dreadnought Reactor Bay (-145..-255m),
// and Hadopelagic Caldera Ring (-320..-520m) strictly from sculpted neural Draco GLBs +
// diegetic emissive navigation light strips & SOS strobe emitters (ZERO untextured structural primitives!).

import * as THREE from 'three';

const LANDMARK_BLUEPRINTS = Object.freeze({
  kelp_cathedral_arch: {
    stripHex: '#22d3ee', cradleHex: '#5eead4', stripCount: 4, stripSpan: 24, stripY: 11.5,
    parts: [
      { key: 'prop_basalt_arch', pos: [0, -1.2, 0], rotY: 0, scale: 2.35 },
      { key: 'prop_basalt_arch', pos: [0, -1.5, -18], rotY: Math.PI * 0.12, scale: 1.95 },
      { key: 'prop_coral_outcrop', pos: [-22, -0.8, 9], rotY: 0.7, scale: 2.1 },
      { key: 'prop_coral_outcrop', pos: [22, -0.8, -9], rotY: -1.1, scale: 2.0 },
    ],
  },
  dreadnought_reactor_bay: {
    stripHex: '#f59e0b', cradleHex: '#fb923c', stripCount: 6, stripSpan: 28, stripY: 9.0,
    parts: [
      { key: 'prop_sunken_wreck', pos: [-21, -2.0, 0], rotY: 0.14, scale: 2.05 },
      { key: 'prop_sunken_wreck', pos: [21, -2.0, -4], rotY: Math.PI - 0.14, scale: 2.05 },
      { key: 'prop_basalt_arch', pos: [0, -1.5, -24], rotY: Math.PI * 0.5, scale: 2.45 },
      { key: 'prop_basalt_arch', pos: [0, -1.5, 22], rotY: Math.PI * 0.5, scale: 2.2 },
    ],
  },
  hadal_caldera_ring: {
    stripHex: '#ff6b14', cradleHex: '#f43f5e', stripCount: 6, stripSpan: 34, stripY: 8.5,
    parts: [
      { key: 'prop_hydrothermal_vent', pos: [34, -1.2, 0], rotY: 0.0, scale: 2.3 },
      { key: 'prop_hydrothermal_vent', pos: [17, -1.2, 29.5], rotY: 1.05, scale: 2.15 },
      { key: 'prop_hydrothermal_vent', pos: [-17, -1.2, 29.5], rotY: 2.1, scale: 2.35 },
      { key: 'prop_hydrothermal_vent', pos: [-34, -1.2, 0], rotY: 3.14, scale: 2.2 },
      { key: 'prop_hydrothermal_vent', pos: [-17, -1.2, -29.5], rotY: 4.18, scale: 2.3 },
      { key: 'prop_hydrothermal_vent', pos: [17, -1.2, -29.5], rotY: 5.23, scale: 2.15 },
      { key: 'prop_basalt_arch', pos: [0, -1.8, -36], rotY: 0.0, scale: 2.65 },
    ],
  },
});

const STRIP_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const STRIP_FS = `
  uniform float uTime; uniform vec3 uColor; uniform float uPulse; varying vec2 vUv;
  void main(){
    float run = 0.55 + 0.45 * sin(vUv.x * 22.0 - uTime * 3.4);
    float edge = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y));
    float ends = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
    float a = clamp(edge * ends * run * 0.72 * uPulse, 0.0, 0.85);
    if (a < 0.01) discard;
    gl_FragColor = vec4(clamp(max(uColor * (1.25 + run * 0.85) * uPulse, vec3(0.0)), vec3(0.0), vec3(4.5)), a);
  }`;
const SOS_BEAM_FS = `
  uniform float uTime; uniform vec3 uColor; uniform float uStrobe; varying vec2 vUv;
  void main(){
    float fade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
    float band = 0.65 + 0.35 * sin(vUv.y * 18.0 - uTime * 5.2);
    float a = clamp(fade * band * 0.36 * uStrobe, 0.0, 0.75);
    if (a < 0.008) discard;
    gl_FragColor = vec4(clamp(max(uColor * 1.65, vec3(0.0)), vec3(0.0), vec3(4.8)), a);
  }`;

function makeStripMat(hex, uTime) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime, uColor: { value: new THREE.Color(hex) }, uPulse: { value: 1.0 } },
    vertexShader: STRIP_VS, fragmentShader: STRIP_FS,
  });
}

function makeSosBeamMat(uTime) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime, uColor: { value: new THREE.Color('#f43f5e') }, uStrobe: { value: 1.0 } },
    vertexShader: STRIP_VS, fragmentShader: SOS_BEAM_FS,
  });
}

function countMeshTriangles(root) {
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.userData?.isCollider || !o.geometry) return;
    const idx = o.geometry.index;
    tris += idx ? Math.floor(idx.count / 3) : Math.floor((o.geometry.attributes?.position?.count || 0) / 3);
  });
  return tris;
}

export function createV2HeroLandmarkManager(scene, assetLoader, sharedUniforms, options = {}) {
  const group = new THREE.Group();
  group.name = 'Ironreef_V2HeroLandmarks';
  if (scene) scene.add(group);

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const floatingOrigin = options.floatingOrigin || null;
  let activeAssetLoader = assetLoader || null;

  // Shared VFX-only geometries (emissive navigation light strips & SOS strobes — zero structural primitives)
  const stripGeo = new THREE.PlaneGeometry(14.0, 0.42, 1, 1);
  const cradleRingGeo = new THREE.RingGeometry(4.2, 5.1, 28);
  cradleRingGeo.rotateX(-Math.PI * 0.5);
  const sosBeamGeo = new THREE.CylinderGeometry(0.22, 0.85, 32.0, 10, 1, true);
  sosBeamGeo.translate(0, 16.0, 0);
  const sosRingGeo = new THREE.RingGeometry(2.4, 2.95, 24);
  sosRingGeo.rotateX(-Math.PI * 0.5);

  const landmarks = new Map();
  const sosNodes = new Map();
  const pendingKeys = new Set();

  let qualityTier = 'auto';
  let cullDistM = 285.0;
  let enableShadows = true;

  const getOriginOffset = () => {
    if (floatingOrigin) return [floatingOrigin.originX || 0, floatingOrigin.originY || 0, floatingOrigin.originZ || 0];
    const o = sharedUniforms?.uOriginOffset?.value;
    return [o?.x || 0, o?.y || 0, o?.z || 0];
  };

  function requestModelLazily(key, allowLazyLoad) {
    if (!activeAssetLoader || !key) return false;
    if (activeAssetLoader.modelCache?.has(key)) return true;
    if (allowLazyLoad && !pendingKeys.has(key) && typeof activeAssetLoader.ensureModelLoaded === 'function') {
      pendingKeys.add(key);
      activeAssetLoader.ensureModelLoaded(key).finally(() => pendingKeys.delete(key));
    }
    return false;
  }

  function hydrateLandmarkParts(rec, allowLazyLoad) {
    const bp = LANDMARK_BLUEPRINTS[rec.spec.landmarkType];
    if (!bp) return;
    let added = false;
    for (let i = 0; i < bp.parts.length; i++) {
      if (rec.hydratedParts.has(i)) continue;
      const part = bp.parts[i];
      if (!requestModelLazily(part.key, allowLazyLoad)) continue;
      const inst = activeAssetLoader.instantiateModel(part.key, {
        isActor: false, applyUnderwater: true, sandSkirtHeight: 0.9,
      });
      if (!inst?.root) continue;
      inst.root.position.set(part.pos[0], part.pos[1], part.pos[2]);
      inst.root.rotation.y = part.rotY;
      inst.root.scale.setScalar(part.scale * (rec.spec.scale || 1.0));
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData?.isCollider) { o.visible = false; return; }
        o.castShadow = enableShadows;
        o.receiveShadow = true;
        o.userData.isHeroLandmarkOccluder = true;
        rec.occluders.push(o);
      });
      rec.root.add(inst.root);
      rec.hydratedParts.add(i);
      added = true;
    }
    if (added) rec.tris = countMeshTriangles(rec.root);
  }

  function ensureLandmark(lm) {
    let rec = landmarks.get(lm.id);
    if (rec) return rec;
    const bp = LANDMARK_BLUEPRINTS[lm.landmarkType] || LANDMARK_BLUEPRINTS.kelp_cathedral_arch;
    const root = new THREE.Group();
    root.name = `HeroLandmark_${lm.id}`;
    root.rotation.y = lm.yaw || 0;

    const stripMats = [];
    for (let i = 0; i < bp.stripCount; i++) {
      const ang = (i / bp.stripCount) * Math.PI * 2;
      const mat = makeStripMat(bp.stripHex, uTime);
      const strip = new THREE.Mesh(stripGeo, mat);
      strip.userData.isVFX = true;
      strip.position.set(Math.cos(ang) * bp.stripSpan, bp.stripY, Math.sin(ang) * bp.stripSpan);
      strip.rotation.y = -ang + Math.PI * 0.5;
      root.add(strip);
      stripMats.push(mat);
    }

    const cradleMat = new THREE.MeshBasicMaterial({
      color: bp.cradleHex, transparent: true, opacity: 0.44,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const cradleRing = new THREE.Mesh(cradleRingGeo, cradleMat);
    cradleRing.position.set(0, 4.4, 0);
    cradleRing.userData.isVFX = true;
    root.add(cradleRing);

    group.add(root);
    rec = { spec: lm, root, hydratedParts: new Set(), stripMats, cradleMat, cradleRing, occluders: [], tris: 0 };
    landmarks.set(lm.id, rec);
    return rec;
  }

  function ensureSosNode(beacon) {
    let rec = sosNodes.get(beacon.id);
    if (rec) return rec;
    const root = new THREE.Group();
    root.name = `WreckSOS_${beacon.id}`;
    const beamMat = makeSosBeamMat(uTime);
    const beam = new THREE.Mesh(sosBeamGeo, beamMat);
    beam.userData.isVFX = true;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e, transparent: true, opacity: 0.55,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const ringMesh = new THREE.Mesh(sosRingGeo, ringMat);
    ringMesh.position.y = 0.25;
    ringMesh.userData.isVFX = true;
    root.add(beam, ringMesh);
    group.add(root);
    rec = { root, hydratedGlb: false, beamMat, ringMat, ringMesh, tris: 0 };
    sosNodes.set(beacon.id, rec);
    return rec;
  }

  function setQualityTier(tier = 'auto') {
    qualityTier = String(tier || 'auto').toLowerCase();
    const isMobile = qualityTier === 'mobile' || (qualityTier === 'auto' && typeof window !== 'undefined' && window.innerWidth <= 768);
    cullDistM = isMobile ? 180.0 : qualityTier === 'balanced' ? 225.0 : 285.0;
    enableShadows = !isMobile && qualityTier !== 'balanced';
    for (const rec of landmarks.values()) {
      for (let i = 0; i < rec.occluders.length; i++) rec.occluders[i].castShadow = enableShadows;
    }
  }

  function sync(simState, dt = 0.016) {
    if (!simState) return;
    const [ox, oy, oz] = getOriginOffset();
    const lp = simState.players?.[0] || null;
    const px = lp?.pos?.[0] ?? 0;
    const pz = lp?.pos?.[2] ?? 0;
    const isActiveDive = (simState.tick || 0) > 2 || (simState.timeSec || 0) > 0.05;
    const t = uTime.value || 0;
    const bioBoost = 1.0 + (sharedUniforms?.uBiolumPulse?.value || 0) * 0.85;

    const lmList = Array.isArray(simState.heroLandmarks) ? simState.heroLandmarks : [];
    const seenLm = new Set();
    for (let i = 0; i < lmList.length; i++) {
      const lm = lmList[i];
      if (!lm || !lm.pos) continue;
      seenLm.add(lm.id);
      const rec = ensureLandmark(lm);
      const distXZ = Math.hypot(lm.pos[0] - px, lm.pos[2] - pz);
      rec.root.visible = distXZ <= cullDistM + (lm.radiusM || 50);
      if (!rec.root.visible) continue;
      rec.root.position.set(lm.pos[0] - ox, lm.pos[1] - oy, lm.pos[2] - oz);
      hydrateLandmarkParts(rec, isActiveDive && distXZ <= cullDistM + 55);
      for (let s = 0; s < rec.stripMats.length; s++) rec.stripMats[s].uniforms.uPulse.value = bioBoost;
      rec.cradleRing.rotation.z = t * 0.45 + i;
      rec.cradleMat.opacity = Math.min(0.85, (0.34 + 0.14 * Math.sin(t * 2.8 + i)) * bioBoost);
    }
    for (const [id, rec] of landmarks.entries()) {
      if (!seenLm.has(id)) rec.root.visible = false;
    }

    const sosList = Array.isArray(simState.sosBeacons) ? simState.sosBeacons : [];
    const seenSos = new Set();
    for (let i = 0; i < sosList.length; i++) {
      const b = sosList[i];
      if (!b || !b.pos) continue;
      seenSos.add(b.id);
      const rec = ensureSosNode(b);
      const distXZ = Math.hypot(b.pos[0] - px, b.pos[2] - pz);
      rec.root.visible = distXZ <= cullDistM;
      if (!rec.root.visible) continue;
      rec.root.position.set(b.pos[0] - ox, b.pos[1] - oy, b.pos[2] - oz);
      if (!rec.hydratedGlb && requestModelLazily('prop_salvage_beacon', isActiveDive)) {
        const inst = activeAssetLoader.instantiateModel('prop_salvage_beacon', {
          isActor: false, applyUnderwater: true, sandSkirtHeight: 0.45,
        });
        if (inst?.root) {
          inst.root.scale.setScalar(0.85);
          rec.root.add(inst.root);
          rec.hydratedGlb = true;
          rec.tris = countMeshTriangles(rec.root);
        }
      }
      const sosPulse = b.scanned ? 0.55 : (Math.sin(t * 7.5 + i) > 0.15 ? 1.35 : 0.25);
      const hex = b.scanned ? 0x22d3ee : (b.scanProgress || 0) > 0.05 ? 0xfbbf24 : 0xf43f5e;
      rec.beamMat.uniforms.uColor.value.setHex(hex);
      rec.beamMat.uniforms.uStrobe.value = sosPulse;
      rec.ringMat.color.setHex(hex);
      rec.ringMat.opacity = b.scanned ? 0.28 : 0.48 + 0.28 * Math.min(1, b.scanProgress || 0);
      rec.ringMesh.scale.setScalar(1.0 + (b.scanProgress || 0) * 0.45);
    }
    for (const [id, rec] of sosNodes.entries()) {
      if (!seenSos.has(id)) rec.root.visible = false;
    }
    void dt;
  }

  function getOccluderMeshes() {
    const out = [];
    for (const rec of landmarks.values()) {
      if (!rec.root.visible) continue;
      for (let i = 0; i < rec.occluders.length; i++) out.push(rec.occluders[i]);
    }
    return out;
  }

  function getTriangleCount() {
    let total = 0;
    for (const rec of landmarks.values()) if (rec.root.visible) total += rec.tris;
    for (const rec of sosNodes.values()) if (rec.root.visible) total += rec.tris;
    return total;
  }

  function setAssetLoader(loader) { activeAssetLoader = loader || activeAssetLoader; }

  function dispose() {
    stripGeo.dispose(); cradleRingGeo.dispose(); sosBeamGeo.dispose(); sosRingGeo.dispose();
    for (const rec of landmarks.values()) {
      for (const m of rec.stripMats) m.dispose();
      rec.cradleMat.dispose();
    }
    for (const rec of sosNodes.values()) { rec.beamMat.dispose(); rec.ringMat.dispose(); }
    landmarks.clear(); sosNodes.clear();
    if (group.parent) group.parent.remove(group);
  }

  return { group, sync, getOccluderMeshes, getTriangleCount, setQualityTier, setAssetLoader, dispose };
}
