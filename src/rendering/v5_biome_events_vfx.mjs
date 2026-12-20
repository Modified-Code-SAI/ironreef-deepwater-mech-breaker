// Ironreef v5.0: Dynamic Mid-Dive Ocean Events VFX Pool
// Renders Destructible Coral Cover Pillars + volumetric silt stealth clouds,
// Harpoon-Towable Unstable Reactor Cores + 1900K warning rings, and
// the Leviathan Overhead Pass abyssal silhouette. Zero untextured primitives.

import * as THREE from 'three';
import { createSoftFresnelFieldMesh } from './v3_combat_vfx_polish.mjs';
import { ensureImmutablePbrPlaceholders } from './v4_shader_freeze_guard.mjs';

const SILT_CLOUD_VS = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalMatrix * normal;
    vN = n / max(length(n), 0.0001);
    vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
    gl_Position = projectionMatrix * mv;
  }
`;

const SILT_CLOUD_FS = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec3 vN;
  varying vec3 vV;
  varying vec2 vUv;
  void main() {
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float body = pow(max(ndotv, 0.0001), 1.65);
    float swirl = 0.72 + 0.28 * sin(vUv.x * 18.0 + uTime * 0.85) * cos(vUv.y * 12.0 - uTime * 0.52);
    float a = clamp(body * swirl * uOpacity, 0.0, 0.44);
    if (a < 0.008) discard;
    gl_FragColor = vec4(uColor * (0.85 + 0.25 * swirl), a);
  }
`;

const _tmpForward = new THREE.Vector3();

function loadTiledPbr(assetLoader, baseName) {
  if (!assetLoader?.loadTex) return { map: null, normalMap: null, ormMap: null };
  return {
    map: assetLoader.loadTex(`./assets/textures/${baseName}_albedo.png`, true, 2, 2),
    normalMap: assetLoader.loadTex(`./assets/textures/${baseName}_normal.png`, false, 2, 2),
    ormMap: assetLoader.loadTex(`./assets/textures/${baseName}_orm.png`, false, 2, 2),
  };
}

export function createV5BiomeEventsVFX({
  scene = null,
  assetLoader = null,
  sharedUniforms = null,
  floatingOrigin = null,
} = {}) {
  const group = new THREE.Group();
  group.name = 'Ironreef_V5BiomeEvents';
  group.visible = false;
  if (scene) scene.add(group);

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const pendingKeys = new Set();

  function requestGlb(key) {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (!pendingKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingKeys.delete(key));
    }
    return false;
  }

  // 1. Destructible Coral Cover Pillars (6 slots) + Fresnel Silt Stealth Clouds (6 slots)
  const basaltTex = loadTiledPbr(assetLoader, 'basalt_cliff');
  const pillarGeo = new THREE.CylinderGeometry(2.05, 3.15, 1.0, 9, 2);
  pillarGeo.translate(0, 0.5, 0);
  const pillarFallbackMat = new THREE.MeshStandardMaterial({
    color: 0x8ea6a2,
    map: basaltTex.map || null,
    normalMap: basaltTex.normalMap || null,
    roughnessMap: basaltTex.ormMap || null,
    metalnessMap: basaltTex.ormMap || null,
    aoMap: basaltTex.ormMap || null,
    roughness: 0.86,
    metalness: 0.05,
  });
  ensureImmutablePbrPlaceholders(pillarFallbackMat, { anisotropy: 4 });

  const pillarSlots = Array.from({ length: 6 }, (_, i) => {
    const root = new THREE.Group();
    root.name = `Ironreef_CoralPillar_${i}`;
    root.visible = false;
    const fallback = new THREE.Mesh(pillarGeo, pillarFallbackMat);
    fallback.castShadow = true;
    fallback.receiveShadow = true;
    root.add(fallback);
    group.add(root);
    return { root, fallback, glbRoot: null };
  });

  const siltGeo = new THREE.SphereGeometry(1.0, 18, 12);
  const siltSlots = Array.from({ length: 6 }, (_, i) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime,
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color('#6b8f94') },
      },
      vertexShader: SILT_CLOUD_VS,
      fragmentShader: SILT_CLOUD_FS,
    });
    const mesh = new THREE.Mesh(siltGeo, mat);
    mesh.name = `Ironreef_SiltCloud_${i}`;
    mesh.visible = false;
    mesh.userData.isVFX = true;
    group.add(mesh);
    return { mesh, mat };
  });

  // 2. Harpoon-Towable Unstable Reactor Cores (4 slots) + 1900K Warning Fresnel Ring
  const hullTex = loadTiledPbr(assetLoader, 'rusted_hull');
  const coreGeo = new THREE.CylinderGeometry(1.15, 1.15, 2.4, 12, 1);
  const coreFallbackMat = new THREE.MeshStandardMaterial({
    color: 0xc2916c,
    map: hullTex.map || null,
    normalMap: hullTex.normalMap || null,
    roughnessMap: hullTex.ormMap || null,
    metalnessMap: hullTex.ormMap || null,
    aoMap: hullTex.ormMap || null,
    emissive: new THREE.Color('#ff5a1f'),
    emissiveIntensity: 1.15,
    roughness: 0.42,
    metalness: 0.62,
  });
  ensureImmutablePbrPlaceholders(coreFallbackMat, { anisotropy: 4 });

  const coreSlots = Array.from({ length: 4 }, (_, i) => {
    const root = new THREE.Group();
    root.name = `Ironreef_UnstableReactorCore_${i}`;
    root.visible = false;
    const fallback = new THREE.Mesh(coreGeo, coreFallbackMat);
    fallback.castShadow = true;
    fallback.receiveShadow = true;
    root.add(fallback);
    const warnRing = createSoftFresnelFieldMesh(3.4, '#ff5a1f', sharedUniforms, {
      opacity: 0.42,
      pulseSpeed: 5.5,
      dashFreq: 8.0,
      ringRadius: 0.80,
      ringWidth: 0.08,
    });
    warnRing.mesh.position.y = -0.35;
    root.add(warnRing.mesh);
    group.add(root);
    return { root, fallback, glbRoot: null, warnRing };
  });

  // 3. Leviathan Overhead Pass Silhouette (1 slot)
  const leviathanGroup = new THREE.Group();
  leviathanGroup.name = 'Ironreef_LeviathanOverheadPass';
  leviathanGroup.visible = false;
  leviathanGroup.userData.isVFX = true;
  const levMat = new THREE.MeshBasicMaterial({
    color: 0x07192c,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const levBodyGeo = new THREE.CapsuleGeometry(3.2, 26.0, 6, 12);
  levBodyGeo.rotateX(Math.PI * 0.5);
  const levFallback = new THREE.Mesh(levBodyGeo, levMat);
  levFallback.userData.isVFX = true;
  leviathanGroup.add(levFallback);
  group.add(leviathanGroup);
  let levGlbRoot = null;

  function hydrateSlotGlb(slot, key, scaleVec = null, isActor = false) {
    if (slot.glbRoot || !requestGlb(key)) return;
    const inst = assetLoader.instantiateModel(key, { isActor, applyUnderwater: true, sandSkirtHeight: isActor ? 0 : 0.45 });
    if (!inst?.root) return;
    if (scaleVec) inst.root.scale.set(scaleVec[0], scaleVec[1], scaleVec[2]);
    inst.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = true;
      o.receiveShadow = true;
    });
    slot.root.add(inst.root);
    slot.fallback.visible = false;
    slot.glbRoot = inst.root;
  }

  function hydrateLeviathanGlb() {
    if (levGlbRoot || !requestGlb('charybdis_leviathan')) return;
    const inst = assetLoader.instantiateModel('charybdis_leviathan', { isActor: true, applyUnderwater: true });
    if (!inst?.root) return;
    inst.root.scale.setScalar(1.35);
    inst.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.userData.isVFX = true;
    });
    leviathanGroup.add(inst.root);
    levFallback.visible = false;
    levGlbRoot = inst.root;
  }

  function setVisible(vis) {
    group.visible = Boolean(vis);
  }

  function sync(matchState, _dt = 0.016, { inTitleMode = false, elapsedSec = 0 } = {}) {
    const ev = matchState?.v5Events;
    if (!ev || inTitleMode) {
      if (group.visible) group.visible = false;
      return;
    }
    group.visible = true;

    const ox = floatingOrigin?.originX || 0;
    const oy = floatingOrigin?.originY || 0;
    const oz = floatingOrigin?.originZ || 0;

    // Destructible Coral Cover Pillars
    const pillars = ev.destructiblePillars || [];
    for (let i = 0; i < pillarSlots.length; i++) {
      const slot = pillarSlots[i];
      const p = pillars[i];
      if (!p || !p.alive || !p.pos) {
        slot.root.visible = false;
        continue;
      }
      slot.root.visible = true;
      slot.root.position.set(p.pos[0] - ox, p.pos[1] - oy, p.pos[2] - oz);
      const hScale = Math.max(0.5, Number(p.heightM) || 10.0);
      if (slot.glbRoot) {
        slot.glbRoot.scale.set(1.0, hScale / 9.5, 1.0);
      } else {
        slot.fallback.scale.set((p.radiusM || 3.2) / 3.15, hScale, (p.radiusM || 3.2) / 3.15);
        hydrateSlotGlb(slot, 'prop_destructible_coral_pillar', [1.0, hScale / 9.5, 1.0], false);
      }
    }

    // Silt Stealth Clouds
    const clouds = ev.siltClouds || [];
    for (let i = 0; i < siltSlots.length; i++) {
      const slot = siltSlots[i];
      const c = clouds[i];
      if (!c || !c.pos || (c.remainingSec ?? 0) <= 0) {
        slot.mesh.visible = false;
        continue;
      }
      const life01 = Math.min(1, c.remainingSec / 12.0);
      const rad = Math.max(4, Number(c.radiusM) || 14.0) * (1.0 + (1.0 - life01) * 0.25);
      slot.mesh.visible = true;
      slot.mesh.position.set(c.pos[0] - ox, c.pos[1] - oy, c.pos[2] - oz);
      slot.mesh.scale.set(rad, rad * 0.62, rad);
      slot.mat.uniforms.uOpacity.value = Math.min(0.42, life01 * 0.45);
    }

    // Harpoon-Towable Unstable Reactor Cores
    const cores = ev.reactorCores || [];
    for (let i = 0; i < coreSlots.length; i++) {
      const slot = coreSlots[i];
      const c = cores[i];
      if (!c || !c.alive || !c.pos) {
        slot.root.visible = false;
        continue;
      }
      slot.root.visible = true;
      slot.root.position.set(c.pos[0] - ox, c.pos[1] - oy, c.pos[2] - oz);
      slot.root.rotation.y = elapsedSec * 0.9 + i * 1.4;
      const pulse = 0.68 + 0.32 * Math.sin(elapsedSec * (c.towedByPlayerId ? 12.0 : 5.5) + i);
      slot.warnRing.setOpacity(Math.min(0.65, 0.36 * pulse + (c.towedByPlayerId ? 0.22 : 0)));
      slot.warnRing.setColor(c.towedByPlayerId ? '#fbbf24' : '#ff5a1f');
      hydrateSlotGlb(slot, 'prop_unstable_reactor_core', [1.0, 1.0, 1.0], false);
    }

    // Leviathan Overhead Pass
    const pass = ev.overheadPass;
    if (pass && pass.active && pass.startPos && pass.endPos) {
      const t = Math.max(0, Math.min(1, Number(pass.progress01) || 0));
      const wx = pass.startPos[0] + (pass.endPos[0] - pass.startPos[0]) * t;
      const wy = pass.startPos[1] + (pass.endPos[1] - pass.startPos[1]) * t;
      const wz = pass.startPos[2] + (pass.endPos[2] - pass.startPos[2]) * t;
      leviathanGroup.visible = true;
      leviathanGroup.position.set(wx - ox, wy - oy, wz - oz);
      _tmpForward.set(
        pass.endPos[0] - pass.startPos[0],
        pass.endPos[1] - pass.startPos[1],
        pass.endPos[2] - pass.startPos[2]
      );
      if (_tmpForward.lengthSq() > 0.001) {
        leviathanGroup.rotation.y = Math.atan2(_tmpForward.x, _tmpForward.z);
      }
      hydrateLeviathanGlb();
    } else {
      leviathanGroup.visible = false;
    }
  }

  function dispose() {
    pillarGeo.dispose();
    pillarFallbackMat.dispose();
    siltGeo.dispose();
    for (const s of siltSlots) s.mat.dispose();
    coreGeo.dispose();
    coreFallbackMat.dispose();
    for (const c of coreSlots) c.warnRing.dispose();
    levBodyGeo.dispose();
    levMat.dispose();
    if (group.parent) group.parent.remove(group);
  }

  return { group, sync, setVisible, dispose };
}
