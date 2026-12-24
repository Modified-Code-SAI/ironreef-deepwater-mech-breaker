// Ironreef v3.0: Physical Dive-Bell Extraction Gates, Translucent Cross-Shelf Sonar-Beacon Shafts,
// Shelf I/II/III Anchor Lighting & Organic Reef/Vent Flora Cluster Generator.
// GLB-backed (prop_dive_bell.glb with clean fallback to preloaded prop_salvage_beacon.glb),
// zero Box/Cylinder structural stand-ins, zero flat ground-ring discs.

import { clamp, hash2i, smoothstep } from '../sim/prng.mjs';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';

let THREE = null;
try { THREE = await import('three'); } catch (_) { THREE = null; }

const SHELF_COLORS = Object.freeze({ 1: '#22d3ee', 2: '#f59e0b', 3: '#38bdf8' });

const BEACON_SHAFT_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001);
    vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
    gl_Position = projectionMatrix * mv;
  }`;

const BEACON_SHAFT_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform float uPulseSpeed;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float edgeSoft = pow(max(ndotv, 0.0001), 3.8);
    float verticalFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.18, 0.88, vUv.y));
    float sonarWave = 0.62 + 0.38 * sin(vUv.y * 24.0 - uTime * uPulseSpeed);
    float dSw = fract(vUv.y * 2.2 - uTime * 0.42) - 0.5;
    float ringSweep = exp(-(dSw * dSw) * 34.0) * 0.38;
    float alpha = clamp(edgeSoft * verticalFade * (sonarWave + ringSweep) * uOpacity, 0.0, 0.16);
    if (alpha < 0.005) discard;
    vec3 col = mix(uColor * 1.15, vec3(0.92, 0.98, 1.0), ringSweep * 0.45);
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(3.2)), alpha);
  }`;

/**
 * Deterministic organic colony density factor in [0, 1] for deep-trench jellyfish and
 * bioluminescent flora. Replaces uniform cyan confetti grids with curved domain-warped
 * reef/vent colonies separated by dark open abyssal clearings.
 */
export function computeOrganicFloraClusterFactor(x, z, seed = 1337, depthM = 180) {
  const s = (Number(seed) || 1337) >>> 0;
  const d = Math.max(0, Number(depthM) || 0);
  const warpX = x + Math.sin(z * 0.029 + (s & 255) * 0.03) * 14.5 + Math.cos((x + z) * 0.017) * 8.5;
  const warpZ = z + Math.cos(x * 0.027 - ((s >> 8) & 255) * 0.03) * 14.5 - Math.sin((x - z) * 0.019) * 8.5;

  const cellSize = d >= 140 ? 46.0 : 58.0;
  const gx = warpX / cellSize;
  const gz = warpZ / cellSize;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);

  let bestInfluence = 0.0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cz = iz + dz;
      const richness = hash2i(cx, cz, s + 7331);
      if (richness < 0.52) continue;
      const ox = 0.18 + hash2i(cx, cz, s + 7393) * 0.64;
      const oz = 0.18 + hash2i(cx, cz, s + 7451) * 0.64;
      const dist = Math.hypot((cx + ox) - gx, (cz + oz) - gz);
      const colonyRadius = (d >= 140 ? 0.34 : 0.44) + (richness - 0.52) * 0.34;
      const inf = (1.0 - smoothstep(colonyRadius * 0.25, colonyRadius, dist)) * (0.62 + (richness - 0.52) * 0.79);
      if (inf > bestInfluence) bestInfluence = inf;
    }
  }
  return clamp(bestInfluence, 0.0, 1.0);
}

/** Create pooled physical Dive-Bell Extraction Gates + cross-shelf sonar-beacon sightlines & anchor lighting. */
export function createV3TrenchShelfVisuals({ scene = null, assetLoader = null, sharedUniforms = null, floatingOrigin = null } = {}) {
  if (!THREE) return null;
  const group = new THREE.Group();
  group.name = 'Ironreef_V3TrenchShelves';
  group.visible = false;
  if (scene) scene.add(group);

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const shaftGeo = new THREE.CylinderGeometry(1.15, 2.45, 56.0, 16, 1, true);
  shaftGeo.translate(0, 28.0, 0);

  const POOL_SIZE = 4;
  const pendingModelKeys = new Set();

  const slots = Array.from({ length: POOL_SIZE }, (_, idx) => {
    const root = new THREE.Group();
    root.name = `Ironreef_DiveBellGate_${idx}`;
    root.visible = false;

    const modelAnchor = new THREE.Group();
    modelAnchor.name = `Ironreef_DiveBellModel_${idx}`;
    root.add(modelAnchor);

    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uColor: { value: new THREE.Color('#22d3ee') }, uOpacity: { value: 0.09 }, uPulseSpeed: { value: 3.4 } },
      vertexShader: BEACON_SHAFT_VS, fragmentShader: BEACON_SHAFT_FS,
    });
    const shaftMesh = new THREE.Mesh(shaftGeo, shaftMat);
    shaftMesh.name = `Ironreef_DiveBellShaft_${idx}`;
    shaftMesh.userData.isVFX = true;
    root.add(shaftMesh);

    const fieldHalo = createSoftFresnelFieldMesh(5.8, '#22d3ee', sharedUniforms, {
      opacity: 0.22, pulseSpeed: 2.2, dashFreq: 10.0, ringRadius: 0.86, ringWidth: 0.055,
    });
    fieldHalo.mesh.position.y = 0.22;
    root.add(fieldHalo.mesh);
    group.add(root);

    return { root, modelAnchor, glbRoot: null, hydratedKey: null, shaftMesh, shaftMat, fieldHalo };
  });

  // Keep anchorLight directly on scene with visible=true permanently (modulate intensity only)
  // so NUM_POINT_LIGHTS stays 100% immutable and NEVER triggers mid-dive shader recompiles!
  const anchorLight = new THREE.PointLight('#22d3ee', 0.0, 68.0, 1.45);
  anchorLight.name = 'Ironreef_DiveBellAnchorLight';
  anchorLight.castShadow = false;
  anchorLight.visible = true;
  if (scene) scene.add(anchorLight);
  else group.add(anchorLight);

  function requestLazily(key) {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (!pendingModelKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingModelKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingModelKeys.delete(key));
    }
    return false;
  }

  function ensureSlotModel(slot, allowFetch) {
    if (!assetLoader) return false;
    const bellReady = allowFetch ? requestLazily('prop_dive_bell') : Boolean(assetLoader.modelCache?.has('prop_dive_bell'));
    const fallbackReady = allowFetch ? requestLazily('prop_salvage_beacon') : Boolean(assetLoader.modelCache?.has('prop_salvage_beacon'));
    const desiredKey = bellReady ? 'prop_dive_bell' : fallbackReady ? 'prop_salvage_beacon' : null;
    if (!desiredKey) return Boolean(slot.glbRoot);
    if (slot.hydratedKey === desiredKey && slot.glbRoot) return true;

    const inst = assetLoader.instantiateModel(desiredKey, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.65 });
    if (!inst?.root) return Boolean(slot.glbRoot);
    if (slot.glbRoot?.parent) slot.glbRoot.parent.remove(slot.glbRoot);
    const meshRoot = inst.root;
    meshRoot.scale.setScalar(desiredKey === 'prop_dive_bell' ? 1.0 : 1.58);
    meshRoot.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (let mi = 0; mi < ms.length; mi++) {
          const m = ms[mi];
          if (m && typeof m.emissiveIntensity === 'number' && m.emissiveIntensity > 0.14) m.emissiveIntensity = 0.14;
        }
      }
    });
    slot.modelAnchor.add(meshRoot);
    slot.glbRoot = meshRoot;
    slot.hydratedKey = desiredKey;
    return true;
  }

  const unsubModel = assetLoader?.onModelLoaded?.((key) => {
    if (key === 'prop_dive_bell' || key === 'prop_salvage_beacon') {
      for (let i = 0; i < slots.length; i++) if (slots[i].root.visible) ensureSlotModel(slots[i], false);
    }
  }) || null;

  function setVisible(vis) {
    group.visible = Boolean(vis);
    if (!group.visible) anchorLight.intensity = 0.0;
  }

  function sync(matchState, dt = 0.016, { inTitleMode = false, elapsedSec = 0, localPlayer = null } = {}) {
    void dt;
    if (!matchState || inTitleMode) { if (group.visible) setVisible(false); return; }
    const rawBells = matchState.v3Tier?.diveBells || matchState.diveBells || [];
    if (!Array.isArray(rawBells) || rawBells.length === 0) { if (group.visible) setVisible(false); return; }
    group.visible = true;

    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const lp = localPlayer || matchState.players?.[0] || null;
    const px = lp?.pos?.[0] ?? 0, py = lp?.pos?.[1] ?? -18, pz = lp?.pos?.[2] ?? 0;

    let nearestDistSq = Infinity, nx = 0, ny = 0, nz = 0, nCol = '#22d3ee', nInt = 22.0;
    let used = 0;

    for (let i = 0; i < rawBells.length && used < POOL_SIZE; i++) {
      const bell = rawBells[i];
      if (!bell || !Array.isArray(bell.pos) || bell.pos.length < 3) continue;
      const slot = slots[used++];
      const shelfIdx = Math.max(1, Math.min(3, Number(bell.shelfTier || bell.tier || bell.shelfIndex || (i + 1)) || 1));
      const status = String(bell.status || 'ready').toLowerCase();
      const action = String(bell.action || bell.mode || '').toLowerCase();
      const isBanking = status === 'banking' || status === 'active' || action === 'bank';
      const isDescending = status === 'descending' || action === 'descend';
      const isCompleted = status === 'completed' || status === 'extracted';
      const colorHex = isBanking ? '#fbbf24' : isDescending ? '#34d399' : isCompleted ? '#64748b' : SHELF_COLORS[shelfIdx] || '#22d3ee';

      const sx = bell.pos[0] - ox, sy = bell.pos[1] - oy, sz = bell.pos[2] - oz;
      slot.root.position.set(sx, sy, sz);
      slot.root.visible = true;
      ensureSlotModel(slot, true);

      const pulse = 0.85 + 0.15 * Math.sin(elapsedSec * (isBanking || isDescending ? 7.5 : 2.8) + i * 1.3);
      slot.shaftMat.uniforms.uColor.value.set(colorHex);
      slot.shaftMat.uniforms.uOpacity.value = isCompleted ? 0.04 : isBanking || isDescending ? 0.14 * pulse : 0.09 * pulse;
      slot.shaftMat.uniforms.uPulseSpeed.value = isBanking || isDescending ? 6.8 : 3.2;
      slot.shaftMesh.scale.set(isBanking ? 1.25 : 1.0, 1.0, isBanking ? 1.25 : 1.0);

      slot.fieldHalo.setColor(colorHex);
      slot.fieldHalo.setRadius(Math.max(5.5, Number(bell.radiusM) || 8.5));
      slot.fieldHalo.setOpacity(isCompleted ? 0.14 : isBanking || isDescending ? 0.62 * pulse : 0.38 * pulse);

      const dSq = (bell.pos[0] - px) ** 2 + (bell.pos[1] - py) ** 2 + (bell.pos[2] - pz) ** 2;
      if (dSq < nearestDistSq && !isCompleted) {
        nearestDistSq = dSq; nx = sx; ny = sy + 11.5; nz = sz; nCol = isBanking ? '#f59e0b' : '#22d3ee';
        nInt = (isBanking || isDescending ? 24.0 : 14.0) + smoothstep(80, 340, Math.max(0, -bell.pos[1])) * 8.0;
      }
    }

    for (let i = used; i < POOL_SIZE; i++) slots[i].root.visible = false;

    if (nearestDistSq < 180 * 180) {
      anchorLight.position.set(nx, ny, nz);
      anchorLight.color.set(nCol);
      anchorLight.intensity = nInt;
    } else {
      anchorLight.intensity = 0.0;
    }
  }

  function dispose() {
    if (unsubModel) unsubModel();
    shaftGeo.dispose();
    for (let i = 0; i < slots.length; i++) { slots[i].shaftMat.dispose(); slots[i].fieldHalo.dispose(); }
    if (anchorLight.parent) anchorLight.parent.remove(anchorLight);
    if (group.parent) group.parent.remove(group);
  }

  return { group, sync, setVisible, dispose };
}
