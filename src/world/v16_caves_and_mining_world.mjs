// Ironreef v16.0: Enterable 3D Caves, Rare Mineral Veins & Mining Plasma Laser VFX (<= 350 LOC).
// Hydrates lazy Draco GLBs (prop_cave_arch_mouth, prop_ore_*) with sculpted basalt tunnel &
// faceted crystal-cluster fallbacks, cave darkness factor, and tactile mining beam + fracture sparks.

import * as THREE from 'three';
import { applyUnderwaterObjectShader } from '../rendering/underwater_shader.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

const ORE_MODELS = ['prop_ore_coral_quartz', 'prop_ore_abyssal_cobalt', 'prop_ore_hadal_voidcrystal'];
const ORE_COLORS = {
  prop_ore_coral_quartz: 0xf59e0b, prop_ore_abyssal_cobalt: 0x38bdf8, prop_ore_hadal_voidcrystal: 0xa78bfa,
  coral_quartz: 0xf59e0b, scrap_titanium: 0x94a3b8, abyssal_cobalt: 0x38bdf8, hadal_voidcrystal: 0xa78bfa,
};
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();

function buildCaveTunnelFallbackGeo() {
  const segsU = 14, segsV = 5, rInner = 7.4, len = 16.0;
  const pos = [], uvs = [], idx = [];
  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV, z = (v - 0.5) * len;
    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU, ang = -Math.PI * 0.14 + u * Math.PI * 1.28;
      const r = rInner + Math.sin(iu * 2.3 + iv * 1.7) * 0.65 + Math.cos(iu * 4.1 - iv * 2.9) * 0.35;
      pos.push(Math.cos(ang) * r, Math.sin(ang) * r + 1.2, z);
      uvs.push(u * 2.0, v * 2.0);
    }
  }
  const stride = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * stride + iu, b = a + 1, c = a + stride, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function resolveOreModelKey(node) {
  const raw = String(node?.modelId || node?.oreId || node?.oreType || node?.tier || '');
  if (ORE_MODELS.includes(raw)) return raw;
  if (/void|hadal/i.test(raw)) return 'prop_ore_hadal_voidcrystal';
  if (/cobalt|abyss/i.test(raw)) return 'prop_ore_abyssal_cobalt';
  return 'prop_ore_coral_quartz';
}

export function createV16CavesAndMiningWorld({ scene = null, assetLoader = null, sharedUniforms = null, floatingOrigin = null, vfx = null } = {}) {
  const group = new THREE.Group();
  group.name = 'Ironreef_V16CavesAndMining';
  group.visible = false;
  if (scene) scene.add(group);

  const caveGroup = new THREE.Group(); caveGroup.name = 'Ironreef_V16Caves';
  const oreGroup = new THREE.Group(); oreGroup.name = 'Ironreef_V16Ores';
  const beamGroup = new THREE.Group(); beamGroup.name = 'Ironreef_V16MiningBeams';
  group.add(caveGroup, oreGroup, beamGroup);

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const caveFallbackGeo = buildCaveTunnelFallbackGeo();
  const caveAccentGeo = new THREE.OctahedronGeometry(0.32, 0);
  const caveRockMat = new THREE.MeshStandardMaterial({ color: 0x161e29, roughness: 0.92, metalness: 0.06, side: THREE.DoubleSide });
  const caveAccentMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, emissive: 0x22d3ee, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1 });
  const oreBaseGeo = new THREE.DodecahedronGeometry(0.85, 0); oreBaseGeo.scale(1.15, 0.52, 1.15);
  const oreSpireGeo = new THREE.ConeGeometry(0.34, 1.55, 6, 1); oreSpireGeo.translate(0, 0.775, 0);
  const oreBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.86, metalness: 0.14 });
  ensureImmutablePbrPlaceholders(caveRockMat, { anisotropy: 2 });
  ensureImmutablePbrPlaceholders(caveAccentMat, { anisotropy: 2 });
  ensureImmutablePbrPlaceholders(oreBaseMat, { anisotropy: 2 });
  if (sharedUniforms) {
    applyUnderwaterObjectShader(caveRockMat, sharedUniforms, { causticIntensity: 0.05, sonarBoost: 1.55 });
    applyUnderwaterObjectShader(oreBaseMat, sharedUniforms, { causticIntensity: 0.15, sonarBoost: 1.35 });
  }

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

  const CAVE_POOL = 56;
  const caveSlots = Array.from({ length: CAVE_POOL }, (_, idx) => {
    const slot = new THREE.Group(); slot.name = `Ironreef_CaveSeg_${idx}`; slot.visible = false;
    const fb = new THREE.Group();
    const arch = new THREE.Mesh(caveFallbackGeo, caveRockMat); arch.castShadow = false; arch.receiveShadow = true; fb.add(arch);
    for (let k = -1; k <= 1; k += 2) {
      const gem = new THREE.Mesh(caveAccentGeo, caveAccentMat);
      gem.position.set(k * 5.2, 4.8, k * 2.4); gem.userData.excludeFromGtao = true; fb.add(gem);
    }
    slot.add(fb); caveGroup.add(slot);
    return { root: slot, fallback: fb, glbRoot: null };
  });

  const ORE_POOL = 40;
  const oreSlots = Array.from({ length: ORE_POOL }, (_, idx) => {
    const slot = new THREE.Group(); slot.name = `Ironreef_OreNode_${idx}`; slot.visible = false;
    const crysMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.72, roughness: 0.24, metalness: 0.18 });
    ensureImmutablePbrPlaceholders(crysMat, { anisotropy: 2 });
    if (sharedUniforms) applyUnderwaterObjectShader(crysMat, sharedUniforms, { causticIntensity: 0.25, sonarBoost: 1.65 });
    const fb = new THREE.Group();
    const rock = new THREE.Mesh(oreBaseGeo, oreBaseMat); rock.position.y = 0.22; fb.add(rock);
    for (const [sx, sy, sz, rx, rz, sc] of [[0, 0.2, 0, 0.08, 0.1, 1.05], [-0.36, 0.15, 0.24, 0.28, -0.35, 0.76], [0.34, 0.15, -0.2, -0.26, 0.34, 0.82], [0.14, 0.14, 0.36, 0.34, 0.18, 0.68]]) {
      const sp = new THREE.Mesh(oreSpireGeo, crysMat);
      sp.position.set(sx, sy, sz); sp.rotation.set(rx, sc * 2.1, rz); sp.scale.setScalar(sc); sp.userData.excludeFromGtao = true; fb.add(sp);
    }
    slot.add(fb); oreGroup.add(slot);
    return { root: slot, fallback: fb, crysMat, glbRoot: null, glbKey: null, glbEmissives: [] };
  });

  const beamCoreGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.0, 10, 1, true); beamCoreGeo.translate(0, 0.5, 0); beamCoreGeo.rotateX(Math.PI * 0.5);
  const beamSheathGeo = new THREE.CylinderGeometry(0.14, 0.18, 1.0, 12, 1, true); beamSheathGeo.translate(0, 0.5, 0); beamSheathGeo.rotateX(Math.PI * 0.5);
  const impactRingGeo = new THREE.TorusGeometry(0.62, 0.045, 8, 22);

  const BEAM_POOL = 4;
  const beamSlots = Array.from({ length: BEAM_POOL }, (_, idx) => {
    const grp = new THREE.Group(); grp.name = `Ironreef_MiningBeam_${idx}`; grp.userData.isVFX = true; grp.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending });
    const sheathMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uColorA: { value: new THREE.Color('#22d3ee') }, uColorB: { value: new THREE.Color('#fbbf24') } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColorA; uniform vec3 uColorB; varying vec2 vUv;
        void main() { float e = smoothstep(0.12, 0.88, 0.5 + 0.5 * sin(vUv.y * 42.0 - uTime * 28.0)); gl_FragColor = vec4(mix(uColorA, uColorB, e * 0.72) * (1.2 + e * 0.85), clamp(0.32 + e * 0.52, 0.0, 0.85)); }`,
    });
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending });
    const core = new THREE.Mesh(beamCoreGeo, coreMat), sheath = new THREE.Mesh(beamSheathGeo, sheathMat), ring = new THREE.Mesh(impactRingGeo, ringMat);
    core.userData.isVFX = sheath.userData.isVFX = ring.userData.isVFX = true;
    core.userData.excludeFromGtao = sheath.userData.excludeFromGtao = ring.userData.excludeFromGtao = true;
    grp.add(core, sheath); beamGroup.add(grp, ring); ring.visible = false;
    return { grp, core, sheath, ring, coreMat, sheathMat, ringMat, sparkCd: 0 };
  });

  function ensureCaveGlb(slot) {
    if (slot.glbRoot) return true;
    if (!requestModel('prop_cave_arch_mouth')) return false;
    const inst = assetLoader.instantiateModel('prop_cave_arch_mouth', { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.85 });
    if (!inst?.root) return false;
    inst.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = false; o.receiveShadow = true;
    });
    slot.fallback.visible = false; slot.root.add(inst.root); slot.glbRoot = inst.root;
    return true;
  }

  function ensureOreGlb(slot, key) {
    if (slot.glbRoot && slot.glbKey === key) return true;
    if (!requestModel(key)) return false;
    const inst = assetLoader.instantiateModel(key, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.35 });
    if (!inst?.root) return false;
    if (slot.glbRoot?.parent) slot.glbRoot.parent.remove(slot.glbRoot);
    slot.glbEmissives.length = 0;
    inst.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = false; o.receiveShadow = true;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < ms.length; i++) if (ms[i]?.emissive) slot.glbEmissives.push(ms[i]);
    });
    slot.fallback.visible = false; slot.root.add(inst.root); slot.glbRoot = inst.root; slot.glbKey = key;
    return true;
  }

  function setVisible(vis) { group.visible = Boolean(vis); }

  function sync(matchState, dt = 0.016, { inTitleMode = false, elapsedSec = 0, localPlayer = null, getMuzzleScenePos = null } = {}) {
    if (!matchState || inTitleMode) { if (group.visible) setVisible(false); return { caveDarkness: 0 }; }
    const caves = Array.isArray(matchState.v16Caves)
      ? matchState.v16Caves
      : (matchState.v16Caves?.caves || matchState.v16Mining?.caves || []);
    const nodes = matchState.v16Mining?.nodes || [];
    const players = matchState.players || [];
    group.visible = true;

    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const lp = localPlayer || players[0] || null;
    const px = lp?.pos?.[0] ?? 0, py = lp?.pos?.[1] ?? -18, pz = lp?.pos?.[2] ?? 0;

    let caveUsed = 0, hydrateRem = 1, maxCaveDark = Number(matchState.v16Caves?.playerCaveDarkness ?? lp?.caveDarkness) || 0;
    for (let c = 0; c < caves.length && caveUsed < CAVE_POOL; c++) {
      const cave = caves[c]; if (!cave) continue;
      const segs = Array.isArray(cave.segments) && cave.segments.length > 0 ? cave.segments : [cave];
      for (let s = 0; s < segs.length && caveUsed < CAVE_POOL; s++) {
        const seg = segs[s];
        const pos = Array.isArray(seg?.pos)
          ? seg.pos
          : (Number.isFinite(seg?.x) ? [seg.x, seg.y, seg.z] : cave.pos);
        if (!Array.isArray(pos) || pos.length < 3) continue;
        const dx = pos[0] - px, dy = pos[1] - py, dz = pos[2] - pz, distSq = dx * dx + dy * dy + dz * dz;
        const rad = Math.max(6.0, Number(seg.outerHalfW || seg.innerHalfW || seg.radiusM || cave.radiusM || 10.0));
        if (distSq < rad * rad * 1.44) maxCaveDark = Math.max(maxCaveDark, Math.min(1.0, (1.0 - Math.min(1.0, Math.sqrt(distSq) / (rad * 1.2))) * 1.65));
        if (distSq > 96 * 96) continue;
        const slot = caveSlots[caveUsed++];
        slot.root.position.set(pos[0] - ox, pos[1] - oy, pos[2] - oz);
        slot.root.rotation.set(0, Number(seg.yaw ?? cave.yaw) || 0, 0);
        if (Number.isFinite(seg.scale ?? cave.scale)) {
          slot.root.scale.setScalar(Math.max(0.5, Number(seg.scale ?? cave.scale)));
        } else if (Number.isFinite(seg.innerHalfW) && Number.isFinite(seg.lengthM)) {
          slot.root.scale.set(
            Math.max(0.6, seg.innerHalfW / 6.8),
            Math.min(2.6, Math.max(0.6, (seg.innerHeight || 9.0) / 8.5)),
            Math.max(0.6, seg.lengthM / 15.5)
          );
        } else {
          slot.root.scale.setScalar(1.0);
        }
        slot.root.visible = true;
        if (hydrateRem > 0 && !slot.glbRoot && ensureCaveGlb(slot)) hydrateRem--;
      }
    }
    for (let i = caveUsed; i < CAVE_POOL; i++) caveSlots[i].root.visible = false;

    let oreUsed = 0;
    for (let i = 0; i < nodes.length && oreUsed < ORE_POOL; i++) {
      const n = nodes[i];
      if (!n || !Array.isArray(n.pos) || n.depleted || n.alive === false) continue;
      const maxHp = Math.max(1, Number(n.maxHp ?? n.amountMax) || 100), hp = Number(n.hp ?? n.remaining ?? maxHp);
      if (hp <= 0) continue;
      const dx = n.pos[0] - px, dy = n.pos[1] - py, dz = n.pos[2] - pz;
      if (dx * dx + dy * dy + dz * dz > 88 * 88) continue;
      const slot = oreSlots[oreUsed++], modelKey = resolveOreModelKey(n);
      const colorHex = n.colorHex || ORE_COLORS[n.oreId] || ORE_COLORS[modelKey] || 0x38bdf8;
      const frac = THREE.MathUtils.clamp(hp / maxHp, 0.28, 1.0);
      const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * 3.4 + i * 1.1);
      slot.root.position.set(n.pos[0] - ox, n.pos[1] - oy, n.pos[2] - oz);
      slot.root.rotation.set(0, Number(n.yaw) || (i * 1.37), 0);
      slot.root.scale.setScalar(Math.max(0.5, Number(n.scale) || 1.0) * (0.45 + 0.55 * frac));
      slot.root.visible = true;
      if (hydrateRem > 0 && !(slot.glbRoot && slot.glbKey === modelKey) && ensureOreGlb(slot, modelKey)) hydrateRem--;
      slot.crysMat.color.set(colorHex); slot.crysMat.emissive.set(colorHex);
      slot.crysMat.emissiveIntensity = (0.55 + (1.0 - frac) * 0.65) * pulse;
      for (let e = 0; e < slot.glbEmissives.length; e++) {
        const em = slot.glbEmissives[e];
        if (!em.emissiveMap && em.emissive.r === 0 && em.emissive.g === 0 && em.emissive.b === 0) em.emissive.set(colorHex);
        em.emissiveIntensity = (0.38 + (1.0 - frac) * 0.65) * pulse;
      }
    }
    for (let i = oreUsed; i < ORE_POOL; i++) oreSlots[i].root.visible = false;

    let beamUsed = 0;
    const safeDt = Math.min(Math.max(dt || 0.016, 0), 0.1);
    for (let i = 0; i < players.length && beamUsed < BEAM_POOL; i++) {
      const p = players[i], mb = p?.miningBeam;
      if (!p?.alive || !mb?.active) continue;
      let tPos = mb.targetPos;
      const tid = mb.targetNodeId || mb.targetId;
      if (!Array.isArray(tPos) && tid) {
        const hitNode = nodes.find((nd) => nd && nd.id === tid);
        if (hitNode?.pos) tPos = hitNode.pos;
      }
      if (!Array.isArray(tPos) || tPos.length < 3) continue;
      const slot = beamSlots[beamUsed++];
      if (!getMuzzleScenePos || !getMuzzleScenePos(p.id, _tmpA)) {
        _tmpA.set((p.pos?.[0] ?? 0) - ox, (p.pos?.[1] ?? -18) - oy + 2.4, (p.pos?.[2] ?? 0) - oz);
      }
      _tmpB.set(tPos[0] - ox, tPos[1] - oy + 0.65, tPos[2] - oz);
      const dist = Math.max(0.25, _tmpA.distanceTo(_tmpB)), throb = 0.85 + 0.22 * Math.sin(elapsedSec * 24.0 + i);
      slot.grp.position.copy(_tmpA); slot.grp.lookAt(_tmpB); slot.grp.visible = true;
      slot.core.scale.set(throb, throb, dist); slot.sheath.scale.set(throb * 1.15, throb * 1.15, dist);
      slot.ring.position.copy(_tmpB); slot.ring.rotation.set(elapsedSec * 5.2, elapsedSec * 3.8, 0);
      slot.ring.scale.setScalar(0.65 + 0.35 * Math.sin(elapsedSec * 14.0)); slot.ring.visible = true;
      slot.sparkCd -= safeDt;
      if (slot.sparkCd <= 0 && vfx) {
        slot.sparkCd = 0.065;
        vfx.velocitySparks?.spawn?.(_tmpB, { colorHex: '#fbbf24', count: 5, speed: 7.5, scale: 0.72, lifeSec: 0.28, gravity: -1.4 });
        vfx.vfxPool?.spawnBurst?.(_tmpB, { hex: '#22d3ee', hdrBoost: 1.5, count: 2, speed: 2.5, spread: 0.75, upBias: 0.8, lifeSec: 0.35, gravity: 1.2 });
      }
    }
    for (let i = beamUsed; i < BEAM_POOL; i++) { beamSlots[i].grp.visible = false; beamSlots[i].ring.visible = false; }
    return { caveDarkness: THREE.MathUtils.clamp(maxCaveDark, 0, 1) };
  }

  function dispose() {
    group.traverse?.((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
    });
    caveFallbackGeo.dispose(); caveAccentGeo.dispose(); caveRockMat.dispose(); caveAccentMat.dispose();
    oreBaseGeo.dispose(); oreSpireGeo.dispose(); oreBaseMat.dispose();
    beamCoreGeo.dispose(); beamSheathGeo.dispose(); impactRingGeo.dispose();
    for (const s of oreSlots) s.crysMat.dispose();
    for (const b of beamSlots) { b.coreMat.dispose(); b.sheathMat.dispose(); b.ringMat.dispose(); }
    if (group.parent) group.parent.remove(group);
  }

  return { group, sync, setVisible, dispose };
}
