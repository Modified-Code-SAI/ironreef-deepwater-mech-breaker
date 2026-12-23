// Ironreef v2.0: Colossal Navigable Depth-Tier Hero Landmarks & Wreck SOS Beacons.
// Assembles Sunken Kelp Cathedral Arch (-55..-120m), Breached Dreadnought Reactor Bay (-145..-255m),
// and Hadopelagic Caldera Ring (-320..-520m) strictly from sculpted neural Draco GLBs +
// diegetic emissive navigation light strips & SOS strobe emitters (ZERO untextured structural primitives!).

import * as THREE from 'three';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';
import { computeGroundedPlacement, localToWorldXZ } from '../sim/v11_grounding_math.mjs';

const PART_FOOTPRINT_RADIUS = Object.freeze({
  prop_basalt_arch: 9.0,
  prop_sunken_wreck: 14.0,
  prop_coral_outcrop: 5.0,
  prop_salvage_beacon: 2.5,
});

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
  hadal_abyss_citadel: {
    stripHex: '#38bdf8', cradleHex: '#818cf8', stripCount: 6, stripSpan: 34, stripY: 8.5,
    parts: [
      { key: 'prop_basalt_arch', pos: [30, -1.6, 0], rotY: 0.0, scale: 2.25 },
      { key: 'prop_basalt_arch', pos: [-30, -1.6, 0], rotY: 3.14, scale: 2.25 },
      { key: 'prop_basalt_arch', pos: [0, -1.8, -32], rotY: Math.PI * 0.5, scale: 2.6 },
      { key: 'prop_sunken_wreck', pos: [0, -2.0, 26], rotY: 0.35, scale: 1.95 },
      { key: 'prop_salvage_beacon', pos: [16, -0.5, 16], rotY: 0.8, scale: 1.4 },
      { key: 'prop_salvage_beacon', pos: [-16, -0.5, -16], rotY: -0.8, scale: 1.4 },
    ],
  },
});
// Alias for legacy callers
const resolveBlueprint = (lmType) =>
  LANDMARK_BLUEPRINTS[lmType] ||
  (lmType === 'hadal_caldera_ring' ? LANDMARK_BLUEPRINTS.hadal_abyss_citadel : LANDMARK_BLUEPRINTS.kelp_cathedral_arch);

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
const SOS_BEAM_VS = `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vec3 n=normalMatrix*normal; vN=n/max(length(n),0.0001); vV=(-mv.xyz)/max(length(mv.xyz),0.0001); gl_Position=projectionMatrix*mv; }`;
const SOS_BEAM_FS = `
  uniform float uTime; uniform vec3 uColor; uniform float uStrobe; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float edgeSoft = pow(max(ndotv, 0.0001), 2.8);
    float fade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.28, 1.0, vUv.y));
    float band = 0.65 + 0.35 * sin(vUv.y * 14.0 - uTime * 4.4);
    float a = clamp(edgeSoft * fade * band * 0.22 * uStrobe, 0.0, 0.16);
    if (a < 0.006) discard;
    gl_FragColor = vec4(clamp(max(uColor * 1.35, vec3(0.0)), vec3(0.0), vec3(3.2)), a);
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
    vertexShader: SOS_BEAM_VS, fragmentShader: SOS_BEAM_FS,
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

  // Shared VFX-only geometries (emissive navigation light strips & SOS strobes — zero structural primitives or flat ground rings)
  const stripGeo = new THREE.PlaneGeometry(14.0, 0.42, 1, 1);
  const sosBeamGeo = new THREE.CylinderGeometry(0.90, 1.55, 20.0, 16, 1, true);
  sosBeamGeo.translate(0, 10.0, 0);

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

  function hydrateLandmarkParts(rec, allowLazyLoad, budget) {
    const bp = resolveBlueprint(rec.spec.landmarkType);
    if (!bp || (budget && budget.remaining <= 0)) return;
    const seed = options.seed ?? 1337;
    const lmPos = rec.spec.pos || [0, 0, 0];
    const lmYaw = rec.spec.yaw || 0;
    const lmScale = rec.spec.scale || 1.0;
    let added = false;
    for (let i = 0; i < bp.parts.length; i++) {
      if (rec.hydratedParts.has(i)) continue;
      if (budget && budget.remaining <= 0) break;
      const part = bp.parts[i];
      if (!requestModelLazily(part.key, allowLazyLoad)) continue;
      const inst = activeAssetLoader.instantiateModel(part.key, {
        isActor: false, applyUnderwater: true, sandSkirtHeight: 0.9,
      });
      if (!inst?.root) continue;
      // Ground EACH child part individually to true seabed height at its rotated world (wx, wz)!
      const [wx, wz] = localToWorldXZ(lmPos[0], lmPos[2], part.pos[0], part.pos[2], lmYaw);
      const partRad = (PART_FOOTPRINT_RADIUS[part.key] || 5.0) * (part.scale * lmScale) * 0.55;
      const grounded = computeGroundedPlacement(wx, wz, partRad, seed, {
        extraSinkM: 0.85,
        maxTiltRad: 0.34,
      });
      inst.root.position.set(part.pos[0], grounded.y - lmPos[1], part.pos[2]);
      inst.root.rotation.order = 'YXZ';
      inst.root.rotation.set(grounded.tiltPitch, part.rotY, grounded.tiltRoll);
      inst.root.scale.setScalar(part.scale * lmScale);
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.userData?.isCollider) { o.visible = false; return; }
        o.castShadow = enableShadows; o.receiveShadow = true;
        o.userData.isHeroLandmarkOccluder = true;
        rec.occluders.push(o);
      });
      rec.root.add(inst.root);
      rec.hydratedParts.add(i);
      added = true;
      if (budget) budget.remaining--;
      break;
    }
    if (added) rec.tris = countMeshTriangles(rec.root);
  }

  function ensureLandmark(lm) {
    let rec = landmarks.get(lm.id);
    if (rec) return rec;
    const bp = resolveBlueprint(lm.landmarkType);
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

    const cradleField = createSoftFresnelFieldMesh(5.1, bp.cradleHex, sharedUniforms, {
      opacity: 0.44, pulseSpeed: 2.0, dashFreq: 8.0, ringRadius: 0.84, ringWidth: 0.075,
    });
    const cradleRing = cradleField.mesh;
    cradleRing.position.set(0, 4.4, 0);
    root.add(cradleRing);

    group.add(root);
    rec = { spec: lm, root, hydratedParts: new Set(), stripMats, cradleField, cradleRing, occluders: [], tris: 0 };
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
    const ringField = createSoftFresnelFieldMesh(2.95, '#f43f5e', sharedUniforms, {
      opacity: 0.55, pulseSpeed: 3.4, dashFreq: 8.0, ringRadius: 0.82, ringWidth: 0.08,
    });
    const ringMesh = ringField.mesh;
    ringMesh.position.y = 0.25;
    root.add(beam, ringMesh);
    group.add(root);
    rec = { root, hydratedGlb: false, beamMat, ringField, ringMesh, tris: 0 };
    sosNodes.set(beacon.id, rec);
    return rec;
  }

  function setQualityTier(tier = 'high') {
    qualityTier = String(tier || 'high').toLowerCase();
    cullDistM = qualityTier === 'balanced' ? 110.0 : qualityTier === 'ultra' ? 240.0 : 145.0;
    enableShadows = qualityTier === 'ultra';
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
    const hydrateBudget = { remaining: 1 };
    for (let i = 0; i < lmList.length; i++) {
      const lm = lmList[i];
      if (!lm || !lm.pos) continue;
      seenLm.add(lm.id);
      const rec = ensureLandmark(lm);
      const distXZ = Math.hypot(lm.pos[0] - px, lm.pos[2] - pz);
      rec.root.visible = distXZ <= cullDistM + Math.min(35, lm.radiusM || 35);
      if (!rec.root.visible) continue;
      rec.root.position.set(lm.pos[0] - ox, lm.pos[1] - oy, lm.pos[2] - oz);
      hydrateLandmarkParts(rec, isActiveDive && distXZ <= cullDistM + 45, hydrateBudget);
      for (let s = 0; s < rec.stripMats.length; s++) rec.stripMats[s].uniforms.uPulse.value = bioBoost;
      rec.cradleRing.rotation.y = t * 0.45 + i;
      rec.cradleField.setOpacity(Math.min(0.85, (0.34 + 0.14 * Math.sin(t * 2.8 + i)) * bioBoost));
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
      rec.root.visible = distXZ <= cullDistM + 35;
      if (!rec.root.visible) continue;
      rec.root.position.set(b.pos[0] - ox, b.pos[1] - oy, b.pos[2] - oz);
      if (!rec.hydratedGlb && hydrateBudget.remaining > 0 && requestModelLazily('prop_salvage_beacon', isActiveDive)) {
        const inst = activeAssetLoader.instantiateModel('prop_salvage_beacon', {
          isActor: false, applyUnderwater: true, sandSkirtHeight: 0.45,
        });
        if (inst?.root) {
          inst.root.scale.setScalar(0.85);
          inst.root.traverse((o) => { if (o.isMesh && !o.userData?.isCollider) o.castShadow = enableShadows; });
          rec.root.add(inst.root); rec.hydratedGlb = true; hydrateBudget.remaining--;
          rec.tris = countMeshTriangles(rec.root);
        }
      }
      const sosPulse = b.scanned ? 0.55 : (Math.sin(t * 7.5 + i) > 0.15 ? 1.35 : 0.25);
      const hex = b.scanned ? 0x22d3ee : (b.scanProgress || 0) > 0.05 ? 0xfbbf24 : 0xf43f5e;
      rec.beamMat.uniforms.uColor.value.setHex(hex);
      rec.beamMat.uniforms.uStrobe.value = sosPulse;
      rec.ringField.setColor(hex);
      rec.ringField.setOpacity(b.scanned ? 0.28 : 0.48 + 0.28 * Math.min(1, b.scanProgress || 0));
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

  function disposeClonedMats(root) {
    root.traverse?.((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
    });
  }
  function clearMatchEntities() {
    for (const rec of landmarks.values()) {
      for (const m of rec.stripMats) m.dispose();
      rec.cradleField.dispose(); disposeClonedMats(rec.root); group.remove(rec.root);
    }
    for (const rec of sosNodes.values()) {
      rec.beamMat.dispose(); rec.ringField.dispose(); disposeClonedMats(rec.root); group.remove(rec.root);
    }
    landmarks.clear(); sosNodes.clear(); pendingKeys.clear();
  }
  function dispose() {
    clearMatchEntities(); stripGeo.dispose(); sosBeamGeo.dispose();
    if (group.parent) group.parent.remove(group);
  }
  return { group, sync, getOccluderMeshes, getTriangleCount, setQualityTier, setAssetLoader, clearMatchEntities, dispose };
}
