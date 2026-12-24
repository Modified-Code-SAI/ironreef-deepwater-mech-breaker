// Ironreef v16.0: Depth-Scaled Abyssal Megafauna & Creepy Pelagic Wildlife Renderer (<= 350 LOC).
// Hydrates lazy Draco GLBs (fauna_twilight_whale, fauna_abyssal_siphonophore, fauna_hadal_stalker,
// fauna_void_seraph) with sculpted organic fallback silhouettes, zero-GC swim undulation, and aggro biolum.

import * as THREE from 'three';
import { applyUnderwaterObjectShader } from '../rendering/underwater_shader.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

const FAUNA_SPECIES = Object.freeze({
  fauna_twilight_whale: { neutralHex: 0x38bdf8, eyeHex: 0x67e8f9, aggroHex: 0xf43f5e, amp: 0.08, freq: 1.4 },
  fauna_abyssal_siphonophore: { neutralHex: 0x818cf8, eyeHex: 0x22d3ee, aggroHex: 0xfb923c, amp: 0.16, freq: 2.3 },
  fauna_hadal_stalker: { neutralHex: 0x2dd4bf, eyeHex: 0xa855f7, aggroHex: 0xef4444, amp: 0.14, freq: 3.1 },
  fauna_void_seraph: { neutralHex: 0xa855f7, eyeHex: 0x38bdf8, aggroHex: 0xf43f5e, amp: 0.12, freq: 1.8 },
});

const _colNeutral = new THREE.Color(), _colAggro = new THREE.Color();
const _colEyeNeutral = new THREE.Color(), _colEyeAggro = new THREE.Color();

function resolveSpeciesKey(c) {
  const raw = String(c?.modelId || c?.speciesId || c?.species || c?.archetype || '');
  if (FAUNA_SPECIES[raw]) return raw;
  if (/siphon/i.test(raw)) return 'fauna_abyssal_siphonophore';
  if (/stalk/i.test(raw)) return 'fauna_hadal_stalker';
  if (/seraph|void/i.test(raw)) return 'fauna_void_seraph';
  return 'fauna_twilight_whale';
}

function buildWhaleBodyGeo() {
  const pts = [
    new THREE.Vector2(0.02, -4.2), new THREE.Vector2(0.45, -3.5), new THREE.Vector2(1.05, -2.0),
    new THREE.Vector2(1.25, -0.4), new THREE.Vector2(0.95, 1.4), new THREE.Vector2(0.42, 3.2),
    new THREE.Vector2(0.18, 4.4), new THREE.Vector2(0.02, 4.8),
  ];
  const g = new THREE.LatheGeometry(pts, 14);
  g.rotateX(Math.PI * 0.5); // Nose at -Z, tail at +Z
  g.scale(0.88, 0.72, 1.0);
  return g;
}

function buildWingGeo() {
  const s = new THREE.Shape();
  s.moveTo(0, -1.6); s.lineTo(3.4, 0.2); s.lineTo(4.2, 1.4);
  s.lineTo(1.8, 1.2); s.lineTo(0, 0.8); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.06, bevelSegments: 2 });
  g.rotateX(Math.PI * 0.5);
  return g;
}

function buildBellGeo() {
  const pts = [
    new THREE.Vector2(0.02, 0.7), new THREE.Vector2(0.55, 0.55), new THREE.Vector2(0.82, 0.15),
    new THREE.Vector2(0.75, -0.35), new THREE.Vector2(0.35, -0.25), new THREE.Vector2(0.05, 0.2),
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.rotateX(Math.PI * 0.5);
  return g;
}

function buildStalkerGeo() {
  const pts = [
    new THREE.Vector2(0.05, -2.6), new THREE.Vector2(0.62, -1.8), new THREE.Vector2(0.72, -0.5),
    new THREE.Vector2(0.48, 1.0), new THREE.Vector2(0.24, 2.4), new THREE.Vector2(0.04, 3.4),
  ];
  const g = new THREE.LatheGeometry(pts, 12);
  g.rotateX(Math.PI * 0.5);
  g.scale(0.78, 1.08, 1.0);
  return g;
}

export function createV16AbyssalFaunaWorld({
  scene = null,
  assetLoader = null,
  sharedUniforms = null,
  floatingOrigin = null,
} = {}) {
  const group = new THREE.Group();
  group.name = 'Ironreef_V16AbyssalFauna';
  group.visible = false;
  if (scene) scene.add(group);

  const sharedGeos = {
    whaleBody: buildWhaleBodyGeo(),
    wing: buildWingGeo(),
    bell: buildBellGeo(),
    stalker: buildStalkerGeo(),
    eye: new THREE.SphereGeometry(0.14, 8, 6),
    node: new THREE.OctahedronGeometry(0.18, 0),
  };

  const pendingKeys = new Set();
  const requestModel = (key) => {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (!pendingKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingKeys.delete(key));
    }
    return false;
  };

  function buildFallbackRig(speciesKey, bodyMat, biolumMat, eyeMat) {
    const rig = new THREE.Group();
    const parts = [];
    const eyes = [];
    const addM = (geo, mat, parent = rig) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = false;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    if (speciesKey === 'fauna_abyssal_siphonophore') {
      for (let b = 0; b < 5; b++) {
        const seg = new THREE.Group();
        seg.position.set(0, 0, b * 1.45 - 2.6);
        const bell = addM(sharedGeos.bell, bodyMat, seg);
        bell.scale.setScalar(1.05 - b * 0.13);
        const core = addM(sharedGeos.node, biolumMat, seg);
        core.scale.setScalar(0.85 - b * 0.1);
        core.userData.excludeFromGtao = true;
        rig.add(seg);
        parts.push(seg);
      }
    } else if (speciesKey === 'fauna_void_seraph') {
      addM(sharedGeos.stalker, bodyMat, rig).scale.set(1.1, 0.72, 1.25);
      const wingL = addM(sharedGeos.wing, bodyMat, rig);
      wingL.scale.set(-1.15, 1, 1.15);
      const wingR = addM(sharedGeos.wing, bodyMat, rig);
      wingR.scale.set(1.15, 1, 1.15);
      parts.push(wingL, wingR);
      for (let n = 0; n < 4; n++) {
        const nd = addM(sharedGeos.node, biolumMat, rig);
        nd.position.set(0, 0.25, -1.2 + n * 1.45);
        nd.userData.excludeFromGtao = true;
        parts.push(nd);
      }
    } else if (speciesKey === 'fauna_hadal_stalker') {
      addM(sharedGeos.stalker, bodyMat, rig);
      const finL = addM(sharedGeos.wing, bodyMat, rig);
      finL.scale.set(-0.42, 0.6, 0.42); finL.position.set(-0.4, -0.1, -0.4);
      const finR = addM(sharedGeos.wing, bodyMat, rig);
      finR.scale.set(0.42, 0.6, 0.42); finR.position.set(0.4, -0.1, -0.4);
      const lure = addM(sharedGeos.eye, biolumMat, rig);
      lure.position.set(0, 0.82, -2.65); lure.scale.setScalar(1.3);
      lure.userData.excludeFromGtao = true;
      parts.push(finL, finR, lure);
      for (const sx of [-0.36, 0.36]) {
        const eye = addM(sharedGeos.eye, eyeMat, rig);
        eye.position.set(sx, 0.22, -1.95);
        eye.userData.excludeFromGtao = true;
        eyes.push(eye);
      }
    } else {
      // Twilight Whale
      addM(sharedGeos.whaleBody, bodyMat, rig);
      const finL = addM(sharedGeos.wing, bodyMat, rig);
      finL.scale.set(-0.68, 0.9, 0.52); finL.position.set(-0.75, -0.25, -0.8);
      const finR = addM(sharedGeos.wing, bodyMat, rig);
      finR.scale.set(0.68, 0.9, 0.52); finR.position.set(0.75, -0.25, -0.8);
      const fluke = addM(sharedGeos.wing, bodyMat, rig);
      fluke.scale.set(0.45, 0.7, 0.35); fluke.position.set(-1.1, 0, 4.1);
      parts.push(finL, finR, fluke);
      for (let b = 0; b < 3; b++) {
        const nd = addM(sharedGeos.node, biolumMat, rig);
        nd.position.set(0, 0.65 - b * 0.14, -1.6 + b * 1.5);
        nd.userData.excludeFromGtao = true;
      }
      for (const sx of [-0.62, 0.62]) {
        const eye = addM(sharedGeos.eye, eyeMat, rig);
        eye.position.set(sx, 0.18, -2.75);
        eye.userData.excludeFromGtao = true;
        eyes.push(eye);
      }
    }
    return { rig, parts, eyes };
  }

  const FAUNA_POOL = 24;
  const slots = Array.from({ length: FAUNA_POOL }, (_, idx) => {
    const root = new THREE.Group();
    root.name = `Ironreef_AbyssalFauna_${idx}`;
    root.visible = false;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x162235, roughness: 0.42, metalness: 0.16, emissive: 0x0e7490, emissiveIntensity: 0.28,
    });
    const biolumMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8, roughness: 0.25, metalness: 0.0, emissive: 0x22d3ee, emissiveIntensity: 0.95,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9, roughness: 0.2, metalness: 0.0, emissive: 0x67e8f9, emissiveIntensity: 1.25,
    });
    ensureImmutablePbrPlaceholders(bodyMat, { anisotropy: 2 });
    ensureImmutablePbrPlaceholders(biolumMat, { anisotropy: 2 });
    ensureImmutablePbrPlaceholders(eyeMat, { anisotropy: 2 });
    if (sharedUniforms) {
      applyUnderwaterObjectShader(bodyMat, sharedUniforms, { causticIntensity: 0.18, sonarBoost: 1.55 });
    }
    group.add(root);
    return {
      root,
      bodyMat,
      biolumMat,
      eyeMat,
      fallback: null,
      fallbackParts: [],
      fallbackSpecies: null,
      glbRoot: null,
      glbKey: null,
      glbEmissives: [],
      animCtrl: null,
      aggroBlend: 0,
      ownerId: null,
      lastSeenFrame: -1,
    };
  });
  const slotById = new Map();
  let syncFrame = 0;

  function ensureFaunaVisual(slot, speciesKey, allowGlbHydrate = true) {
    if (slot.glbRoot && slot.glbKey === speciesKey) {
      if (slot.fallback) slot.fallback.visible = false;
      slot.glbRoot.visible = true;
      return false;
    }
    if (allowGlbHydrate && requestModel(speciesKey)) {
      const inst = assetLoader.instantiateModel(speciesKey, { isActor: true, isEnemy: true, applyUnderwater: true });
      if (inst?.root) {
        if (slot.glbRoot?.parent) slot.glbRoot.parent.remove(slot.glbRoot);
        if (slot.fallback) slot.fallback.visible = false;
        slot.glbEmissives.length = 0;
        inst.root.traverse((o) => {
          if (!o.isMesh) return;
          if (o.userData?.isCollider) { o.visible = false; return; }
          o.frustumCulled = false;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (let i = 0; i < ms.length; i++) if (ms[i]?.emissive) slot.glbEmissives.push(ms[i]);
        });
        slot.root.add(inst.root); slot.glbRoot = inst.root; slot.glbKey = speciesKey; slot.animCtrl = inst.animCtrl || null;
        return true;
      }
    }
    if (slot.glbRoot && slot.glbKey !== speciesKey) slot.glbRoot.visible = false;
    if (!slot.fallback || slot.fallbackSpecies !== speciesKey) {
      if (slot.fallback?.parent) slot.fallback.parent.remove(slot.fallback);
      const built = buildFallbackRig(speciesKey, slot.bodyMat, slot.biolumMat, slot.eyeMat);
      slot.fallback = built.rig; slot.fallbackParts = built.parts; slot.fallbackSpecies = speciesKey; slot.root.add(built.rig);
    }
    if (slot.fallback) slot.fallback.visible = true;
    return false;
  }
  const setVisible = (vis) => { group.visible = Boolean(vis); };
  function sync(matchState, dt = 0.016, { inTitleMode = false, elapsedSec = 0, localPlayer = null } = {}) {
    if (!matchState || inTitleMode) { if (group.visible) setVisible(false); return; }
    const creatures = Array.isArray(matchState.v16Fauna) ? matchState.v16Fauna : (matchState.v16Fauna?.creatures || matchState.v16Fauna?.fauna || []);
    if (!Array.isArray(creatures) || creatures.length === 0) { if (group.visible) setVisible(false); return; }
    group.visible = true;
    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const lp = localPlayer || matchState.players?.[0] || null;
    const px = lp?.pos?.[0] ?? 0, py = lp?.pos?.[1] ?? -18, pz = lp?.pos?.[2] ?? 0;
    const safeDt = Math.min(Math.max(dt || 0.016, 0), 0.1);
    syncFrame++;
    let hydrateRem = 1;
    for (let i = 0; i < creatures.length; i++) {
      const c = creatures[i];
      if (!c || c.alive === false || (c.hp !== undefined && c.hp <= 0) || !Array.isArray(c.pos)) continue;
      const dx = c.pos[0] - px, dy = c.pos[1] - py, dz = c.pos[2] - pz;
      if (dx * dx + dy * dy + dz * dz > 260 * 260) continue;
      const cid = c.id ?? `idx_${i}`;
      let slot = slotById.get(cid);
      if (!slot) {
        slot = slots.find((s) => s.lastSeenFrame !== syncFrame && s.ownerId === null) || slots.find((s) => s.lastSeenFrame < syncFrame - 1);
        if (!slot) continue;
        if (slot.ownerId !== null) slotById.delete(slot.ownerId);
        slot.ownerId = cid; slot.aggroBlend = 0; slotById.set(cid, slot);
      }
      slot.lastSeenFrame = syncFrame;
      const speciesKey = resolveSpeciesKey(c);
      const spec = FAUNA_SPECIES[speciesKey] || FAUNA_SPECIES.fauna_twilight_whale;
      if (ensureFaunaVisual(slot, speciesKey, hydrateRem > 0)) hydrateRem--;

      const isAggro = Boolean(c.aggro || c.provoked || c.hostile || c.state === 'aggressive' || c.state === 'provoked');
      slot.aggroBlend += ((isAggro ? 1.0 : 0.0) - slot.aggroBlend) * Math.min(1, safeDt * 4.5);

      // Pitch into velocity vector if moving, else explicit pitch
      const vx = c.vel?.[0] ?? 0, vy = c.vel?.[1] ?? 0, vz = c.vel?.[2] ?? 0;
      const hSpd = Math.hypot(vx, vz);
      const swimPitch = hSpd > 0.25 ? Math.atan2(vy, hSpd) : (Number(c.pitch) || 0);
      const yaw = Number.isFinite(c.yaw) ? c.yaw : (hSpd > 0.25 ? Math.atan2(-vx, -vz) : 0);
      const phase = elapsedSec * spec.freq + i * 1.37;
      const sway = Math.sin(phase) * spec.amp;

      slot.root.position.set(c.pos[0] - ox, c.pos[1] - oy, c.pos[2] - oz);
      slot.root.rotation.order = 'YXZ';
      slot.root.rotation.set(THREE.MathUtils.clamp(swimPitch, -0.85, 0.85), yaw + sway * 0.35, sway * 0.55);
      slot.root.scale.setScalar(Math.max(0.25, Number(c.scale) || 1.0));
      slot.root.visible = true;

      if (slot.animCtrl) slot.animCtrl.update?.(safeDt);
      for (let p = 0; p < slot.fallbackParts.length; p++) {
        const pt = slot.fallbackParts[p];
        if (speciesKey === 'fauna_abyssal_siphonophore') {
          pt.position.x = Math.sin(phase - p * 0.85) * 0.42;
          pt.position.y = Math.cos(phase * 0.8 - p * 0.7) * 0.22;
        } else if (speciesKey === 'fauna_void_seraph' && p < 2) {
          pt.rotation.z = Math.sin(phase) * 0.28 * (p === 0 ? 1 : -1);
        } else if (p < 2) {
          pt.rotation.z = Math.sin(phase) * 0.18 * (p === 0 ? 1 : -1);
        }
      }

      const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * (isAggro ? 7.5 : 2.6) + i);
      _colNeutral.setHex(spec.neutralHex);
      _colAggro.setHex(spec.aggroHex);
      _colNeutral.lerp(_colAggro, slot.aggroBlend);
      _colEyeNeutral.setHex(spec.eyeHex);
      _colEyeAggro.setHex(0xfb923c);
      _colEyeNeutral.lerp(_colEyeAggro, slot.aggroBlend);

      slot.biolumMat.emissive.copy(_colNeutral);
      slot.biolumMat.emissiveIntensity = (0.75 + slot.aggroBlend * 0.85) * pulse;
      slot.eyeMat.emissive.copy(_colEyeNeutral);
      slot.eyeMat.emissiveIntensity = (1.1 + slot.aggroBlend * 1.1) * pulse;
      slot.bodyMat.emissive.copy(_colNeutral).multiplyScalar(0.35);
      for (let e = 0; e < slot.glbEmissives.length; e++) {
        slot.glbEmissives[e].emissive.copy(_colNeutral);
        slot.glbEmissives[e].emissiveIntensity = (0.75 + slot.aggroBlend * 0.9) * pulse;
      }
    }
    for (let i = 0; i < FAUNA_POOL; i++) {
      const s = slots[i];
      if (s.lastSeenFrame !== syncFrame) s.root.visible = false;
    }
  }

  function dispose() {
    slotById.clear();
    group.traverse?.((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
    });
    for (const g of Object.values(sharedGeos)) g.dispose();
    for (const s of slots) { s.bodyMat.dispose(); s.biolumMat.dispose(); s.eyeMat.dispose(); }
    if (group.parent) group.parent.remove(group);
  }

  return { group, sync, setVisible, dispose };
}
