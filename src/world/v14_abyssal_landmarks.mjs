// Ironreef v14.0: Sculpted Draco-GLB Deep-Ocean Monument Architecture & Volumetric VFX.
// Zero primitive clay cones, boxy huts, or T-bar arches: hydrates real sculpted Draco GLBs
// (prop_hydrothermal_vent, prop_basalt_arch, prop_sunken_wreck, prop_dive_bell, prop_salvage_beacon,
// prop_scatter_basalt_slab, prop_unstable_reactor_core) + dark volcanic smoke plumes,
// bioluminescent spores, and razor-edged obsidian Abyssal Rift fissure. Strictly <= 350 LOC.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import { computeGroundedPlacement } from '../sim/v11_grounding_math.mjs';

const _dummy = new THREE.Object3D(), _col = new THREE.Color(), _yAxis = new THREE.Vector3(0, 1, 0);
const _qSlope = new THREE.Quaternion(), _qYaw = new THREE.Quaternion(), _eSlope = new THREE.Euler(0, 0, 0, 'XYZ');

function markVfx(obj) { obj.userData.isVFX = true; obj.userData.excludeFromGtao = true; obj.frustumCulled = false; return obj; }

function makeBillowParticleMat(opacity = 0.56) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: opacity } },
    vertexShader: `varying vec2 vUv; varying vec3 vCol; void main() { vUv = uv; vCol = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uOpacity; varying vec2 vUv; varying vec3 vCol;
      float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash2(i), hash2(i+vec2(1.,0.)), f.x), mix(hash2(i+vec2(0.,1.)), hash2(i+vec2(1.,1.)), f.x), f.y); }
      void main() {
        vec2 c = vUv * 2.0 - 1.0; float r = length(c); if (r >= 1.0) discard;
        float n = vnoise(vUv * 4.2 + vec2(0.0, -uTime * 0.45)) * 0.65 + vnoise(vUv * 8.6 + vec2(uTime * 0.2, -uTime * 0.85)) * 0.35;
        float puff = 1.0 - smoothstep(0.16, 1.0, r + (n - 0.5) * 0.44);
        float a = clamp(puff * puff * uOpacity, 0.0, 0.72); if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * (0.68 + 0.42 * n), a);
      }`,
  });
  mat.userData = { excludeFromGtao: true };
  return mat;
}

function makeBioSporeMat() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vCol; void main() { vUv = uv; vCol = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vCol;
      void main() {
        vec2 c = vUv * 2.0 - 1.0; float r2 = dot(c, c); if (r2 >= 1.0) discard;
        float glow = exp(-r2 * 4.6) * (1.0 - smoothstep(0.65, 1.0, sqrt(r2)));
        float a = clamp(glow * 0.42, 0.0, 0.48); if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * 1.15, a);
      }`,
  });
  mat.userData = { excludeFromGtao: true };
  return mat;
}

function makeRiftTearMat() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1.,0.)), f.x), mix(h2(i+vec2(0.,1.)), h2(i+vec2(1.,1.)), f.x), f.y); }
      void main() {
        vec2 p = vUv * 2.0 - 1.0; float r = length(vec2(p.x * 1.45, p.y));
        float ang = atan(p.y, p.x);
        float swirl = vn(vec2(ang * 2.4 + uTime * 1.1, r * 4.5 - uTime * 1.8));
        float turb = (swirl - 0.5) * 0.24;
        float d = r + turb;
        float voidCore = 1.0 - smoothstep(0.18, 0.44, d);
        float plasmaRing = smoothstep(0.28, 0.52, d) * (1.0 - smoothstep(0.52, 0.96, d));
        float outerMist = exp(-max(0.0, d - 0.35) * 3.2) * (0.42 + 0.58 * swirl);
        float a = clamp(max(voidCore * 0.96, (plasmaRing * 0.85 + outerMist * 0.55)), 0.0, 0.98) * (1.0 - smoothstep(0.84, 1.0, r));
        if (a < 0.015) discard;
        vec3 rimCol = mix(vec3(0.46, 0.14, 0.88), vec3(0.18, 0.78, 0.98), swirl) * 1.32;
        vec3 col = mix(vec3(0.01, 0.015, 0.05), rimCol, clamp(plasmaRing * 1.2 + outerMist * (1.0 - voidCore), 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }`,
  });
  mat.userData = { excludeFromGtao: true };
  return mat;
}

const CHASM_POS = [232, -336], TRENCH_POS = [336, -688], HADAL_POS = [739, -1115], GATE_POS = [655, -1072];
const CHASM_SPECS = [
  { key: 'prop_sunken_wreck', dx: 26, dz: 26, yOff: -3.6, rotY: 2.25, scale: 1.45, tint: 0x5d6d7a },
  { key: 'prop_dive_bell', dx: 1.5, dz: -3.5, yOff: -0.25, rotY: 1.45, scale: 2.25, tint: 0x8ea4b5 },
  { key: 'prop_basalt_arch', dx: -17, dz: -8, yOff: -1.5, rotY: 0.65, scale: 2.15, tint: 0x455666 },
  { key: 'prop_basalt_arch', dx: 18, dz: -4, yOff: -1.5, rotY: -0.72, scale: 2.05, tint: 0x455666 },
  { key: 'prop_scatter_basalt_slab', dx: 1.5, dz: -3.5, yOff: -0.55, rotY: 0.8, scale: 3.3, tint: 0x485b6c },
  { key: 'prop_scatter_basalt_slab', dx: -26.5, dz: -18.1, yOff: -0.65, rotY: 0.45, scale: 3.5, tint: 0x506475 },
  { key: 'prop_scatter_basalt_slab', dx: -7, dz: -11, yOff: -0.5, rotY: 0.3, scale: 2.8, tint: 0x3f4e5c },
  { key: 'prop_scatter_basalt_slab', dx: 9, dz: -12, yOff: -0.5, rotY: 1.9, scale: 2.6, tint: 0x3f4e5c },
];
const TRENCH_VENTS = [[-15, 4, 2.75], [14, 2, 3.05], [-7, -7, 3.35], [8, -8, 3.15], [-19, -12, 2.45], [18, -11, 2.55]];
const HADAL_SLABS = [[0, 0, 3.8, 0.2], [-12, 9, 3.1, 1.1], [12, 9, 3.2, -0.9], [-11, -10, 3.0, 2.2], [11, -10, 3.0, -2.0]];
const GATE_SPECS = [
  { key: 'prop_basalt_arch', dx: 0, dz: 0, yOff: -1.8, rotY: 0.0, scale: 3.45, tint: 0x475e75 },
  { key: 'prop_basalt_arch', dx: 0, dz: -24, yOff: -1.8, rotY: 0.14, scale: 2.95, tint: 0x3f566e },
  { key: 'prop_basalt_arch', dx: -20, dz: -10, yOff: -2.0, rotY: 0.55, scale: 2.65, tint: 0x3b4f64 },
  { key: 'prop_basalt_arch', dx: 20, dz: -10, yOff: -2.0, rotY: -0.55, scale: 2.65, tint: 0x3b4f64 },
  { key: 'prop_hydrothermal_vent', dx: -15, dz: 2, yOff: -1.2, rotY: 0.3, scale: 2.8, tint: 0x36475a },
  { key: 'prop_hydrothermal_vent', dx: 15, dz: 2, yOff: -1.2, rotY: 1.8, scale: 2.8, tint: 0x36475a },
  { key: 'prop_salvage_beacon', dx: 0, dz: -5, yOff: -0.6, rotY: 0.25, scale: 2.05, tint: 0x799bb4 },
  { key: 'prop_unstable_reactor_core', dx: 0, dz: 6, yOff: 1.0, rotY: 0.4, scale: 1.75, tint: 0x38bdf8, emissiveHex: 0x0ea5e9, emissiveInt: 0.65 },
  { key: 'prop_scatter_basalt_slab', dx: -11, dz: 7, yOff: -0.6, rotY: 0.6, scale: 3.3, tint: 0x38495c },
  { key: 'prop_scatter_basalt_slab', dx: 11, dz: 7, yOff: -0.6, rotY: 2.1, scale: 3.3, tint: 0x38495c },
];

export function createV14AbyssalLandmarks(scene, floatingOrigin, { seed = 1337, assetLoader = null } = {}) {
  const root = new THREE.Group();
  root.name = 'Ironreef_V14AbyssalLandmarks';
  if (scene) scene.add(root);

  const worldGroup = new THREE.Group(); root.add(worldGroup);
  const chasmFloor = sampleSeabedHeight(CHASM_POS[0], CHASM_POS[1], seed);
  const trenchBaseY = sampleSeabedHeight(TRENCH_POS[0], TRENCH_POS[1], seed);
  const hadalBaseY = sampleSeabedHeight(HADAL_POS[0], HADAL_POS[1], seed);
  const gateBaseY = sampleSeabedHeight(GATE_POS[0], GATE_POS[1], seed);
  const abyss4 = new THREE.Group(); abyss4.position.set(CHASM_POS[0], 0, CHASM_POS[1]);
  const trenchGroup = new THREE.Group(); trenchGroup.position.set(TRENCH_POS[0], 0, TRENCH_POS[1]);
  const cathedral = new THREE.Group(); cathedral.position.set(HADAL_POS[0], 0, HADAL_POS[1]);
  const voidGate = new THREE.Group(); voidGate.position.set(GATE_POS[0], 0, GATE_POS[1]);
  worldGroup.add(abyss4, trenchGroup, cathedral, voidGate);

  const chasmLightPos = new THREE.Vector3(CHASM_POS[0], chasmFloor + 15.0, CHASM_POS[1] - 18.0);
  const trenchLightPos = new THREE.Vector3(TRENCH_POS[0], trenchBaseY + 18.0, TRENCH_POS[1] - 16.0);
  const hadalLightPos = new THREE.Vector3(HADAL_POS[0], hadalBaseY + 18.0, HADAL_POS[1] + 18.0);
  const gateLightPos = new THREE.Vector3(GATE_POS[0], gateBaseY + 24.0, GATE_POS[1] + 22.0);
  const rovingLight = new THREE.PointLight(0xffbe6b, 0, 175, 1.15);
  const accentLight = new THREE.PointLight(0x38bdf8, 0, 145, 1.2);
  rovingLight.visible = true; accentLight.visible = true;
  if (scene) scene.add(rovingLight, accentLight);
  else worldGroup.add(rovingLight, accentLight);

  // Lazy GLB hydration per monument (zero primitive clay cones / boxy huts / T-bar arches!)
  const pendingKeys = new Set();
  const hydrated = { chasm: new Set(), trench: new Set(), cathedral: new Set(), gate: new Set() };

  function ensureGlb(key) {
    if (!assetLoader || !key) return false;
    if (assetLoader.modelCache?.has(key)) return true;
    if (!pendingKeys.has(key) && typeof assetLoader.ensureModelLoaded === 'function') {
      pendingKeys.add(key);
      assetLoader.ensureModelLoaded(key).finally(() => pendingKeys.delete(key));
    }
    return false;
  }

  function placeGlb(parent, key, cx, cz, dx, dz, { yOff = -0.8, rotY = 0, scale = 1.0, tint = null, emissiveHex = null, emissiveInt = 0 } = {}) {
    if (!ensureGlb(key)) return false;
    const inst = assetLoader.instantiateModel(key, { isActor: false, applyUnderwater: true, castShadow: false });
    if (!inst?.root) return false;
    const wx = cx + dx, wz = cz + dz;
    const fpRad = key === 'prop_sunken_wreck' ? 10 : key === 'prop_basalt_arch' ? 7 : 3.2;
    const g = computeGroundedPlacement(wx, wz, fpRad, seed, { extraSinkM: Math.max(0.2, -Math.min(0, yOff)), maxTiltRad: 0.24 });
    inst.root.position.set(dx, g.y + Math.max(0, yOff), dz);
    _eSlope.set(g.tiltPitch * 0.45, 0, g.tiltRoll * 0.45, 'XYZ');
    _qSlope.setFromEuler(_eSlope); _qYaw.setFromAxisAngle(_yAxis, rotY);
    inst.root.quaternion.copy(_qSlope).multiply(_qYaw);
    inst.root.scale.setScalar(scale);
    inst.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = false; o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m) continue;
        if (tint && m.color) m.color.setHex(tint);
        if (emissiveHex && m.emissive) { m.emissive.setHex(emissiveHex); m.emissiveIntensity = emissiveInt; }
        else if (m.emissive) { m.emissive.setHex(0x000000); m.emissiveIntensity = 0; }
        if (typeof m.roughness === 'number') m.roughness = Math.max(m.roughness, 0.72);
      }
      o.updateMatrix(); o.matrixAutoUpdate = false;
    });
    inst.root.updateMatrix(); inst.root.matrixAutoUpdate = false;
    parent.add(inst.root);
    return true;
  }

  const hydrateBudget = { remaining: 1 };
  function hydrateChasm() { for (let i = 0; i < CHASM_SPECS.length && hydrateBudget.remaining > 0; i++) if (!hydrated.chasm.has(i) && placeGlb(abyss4, CHASM_SPECS[i].key, CHASM_POS[0], CHASM_POS[1], CHASM_SPECS[i].dx, CHASM_SPECS[i].dz, CHASM_SPECS[i])) { hydrated.chasm.add(i); hydrateBudget.remaining--; } }
  function hydrateGate() { for (let i = 0; i < GATE_SPECS.length && hydrateBudget.remaining > 0; i++) if (!hydrated.gate.has(i) && placeGlb(voidGate, GATE_SPECS[i].key, GATE_POS[0], GATE_POS[1], GATE_SPECS[i].dx, GATE_SPECS[i].dz, GATE_SPECS[i])) { hydrated.gate.add(i); hydrateBudget.remaining--; } }

  function hydrateTrench() {
    for (let i = 0; i < TRENCH_VENTS.length && hydrateBudget.remaining > 0; i++) {
      if (!hydrated.trench.has(i)) {
        const [vx, vz, sc] = TRENCH_VENTS[i];
        if (placeGlb(trenchGroup, 'prop_hydrothermal_vent', TRENCH_POS[0], TRENCH_POS[1], vx, vz, { yOff: -1.1, rotY: i * 1.15, scale: sc, tint: 0x3b3532, emissiveHex: 0x7c2d12, emissiveInt: 0.42 })) { hydrated.trench.add(i); hydrateBudget.remaining--; break; }
      }
      const slabIdx = 100 + i;
      if (!hydrated.trench.has(slabIdx)) {
        const [vx, vz] = TRENCH_VENTS[i];
        if (placeGlb(trenchGroup, 'prop_scatter_basalt_slab', TRENCH_POS[0], TRENCH_POS[1], vx, vz + 2.5, { yOff: -0.6, rotY: i * 0.8, scale: 2.8, tint: 0x2d323a })) { hydrated.trench.add(slabIdx); hydrateBudget.remaining--; break; }
      }
    }
    if (!hydrated.trench.has(200) && hydrateBudget.remaining > 0) {
      if (placeGlb(trenchGroup, 'prop_sunken_wreck', TRENCH_POS[0], TRENCH_POS[1], 18, 22, { yOff: -2.4, rotY: -2.35, scale: 1.92, tint: 0x526270 })) { hydrated.trench.add(200); hydrateBudget.remaining--; }
    }
  }

  function hydrateCathedral() {
    const archLayout = [[-13, -10, 4.9, 0.32], [13, -10, 4.9, -0.32], [0, -23, 5.4, 0.0], [-21, -2, 4.1, 0.62], [21, -2, 4.1, -0.62]];
    for (let i = 0; i < archLayout.length && hydrateBudget.remaining > 0; i++) {
      if (hydrated.cathedral.has(i)) continue;
      const [ax, az, sc, ry] = archLayout[i];
      if (placeGlb(cathedral, 'prop_basalt_arch', HADAL_POS[0], HADAL_POS[1], ax, az, { yOff: -1.4, rotY: ry, scale: sc, tint: 0x5c7c9a })) { hydrated.cathedral.add(i); hydrateBudget.remaining--; break; }
    }
    for (let i = 0; i < HADAL_SLABS.length && hydrateBudget.remaining > 0; i++) {
      const k = 20 + i;
      if (hydrated.cathedral.has(k)) continue;
      const [sx, sz, sc, ry] = HADAL_SLABS[i];
      if (placeGlb(cathedral, 'prop_scatter_basalt_slab', HADAL_POS[0], HADAL_POS[1], sx, sz, { yOff: -0.6, rotY: ry, scale: sc, tint: 0x354659 })) { hydrated.cathedral.add(k); hydrateBudget.remaining--; break; }
    }
    if (!hydrated.cathedral.has(51) && hydrateBudget.remaining > 0 && placeGlb(cathedral, 'prop_unstable_reactor_core', HADAL_POS[0], HADAL_POS[1], 0, -14, { yOff: 1.4, rotY: 0.0, scale: 1.85, tint: 0x38bdf8, emissiveHex: 0x0ea5e9, emissiveInt: 0.72 })) { hydrated.cathedral.add(51); hydrateBudget.remaining--; }
  }

  // Rising dark volcanic black-smoker plumes anchored tightly onto sculpted hydrothermal vent chimneys (zero detached bright orange blob!)
  const ventAnchors = TRENCH_VENTS.map(([vx, vz, sc]) => [TRENCH_POS[0] + vx, sampleSeabedHeight(TRENCH_POS[0] + vx, TRENCH_POS[1] + vz, seed) + sc * 2.6, TRENCH_POS[1] + vz]);
  const PLUME_CARDS = ventAnchors.length * 10;
  const plumeGeo = new THREE.PlaneGeometry(6.8, 6.8);
  const plumeMat = makeBillowParticleMat(0.38);
  const plumeInst = markVfx(new THREE.InstancedMesh(plumeGeo, plumeMat, PLUME_CARDS));
  for (let i = 0; i < PLUME_CARDS; i++) {
    const frac = (i % 10) / 10;
    _col.setHex(frac < 0.08 ? 0x36180f : frac < 0.42 ? 0x1e2c3a : 0x0e1824);
    plumeInst.setColorAt(i, _col);
  }
  if (plumeInst.instanceColor) plumeInst.instanceColor.needsUpdate = true;
  worldGroup.add(plumeInst);

  // Soft Gaussian bioluminescent deep-sea spores
  const SPORE_COUNT = 52;
  const sporeGeo = new THREE.PlaneGeometry(0.84, 0.84);
  const sporeMat = makeBioSporeMat();
  const sporeInst = markVfx(new THREE.InstancedMesh(sporeGeo, sporeMat, SPORE_COUNT));
  const sporeMeta = Array.from({ length: SPORE_COUNT }, (_, i) => {
    _col.setHex(i % 3 === 0 ? 0x38bdf8 : i % 3 === 1 ? 0x818cf8 : 0x34d399);
    sporeInst.setColorAt(i, _col);
    return { ang: (i / SPORE_COUNT) * Math.PI * 2, rad: 10 + (i % 9) * 4.8, dy: ((i % 7) - 3) * 4.2, speed: 0.12 + (i % 5) * 0.04, phase: i * 0.87 };
  });
  if (sporeInst.instanceColor) sporeInst.instanceColor.needsUpdate = true;
  sporeInst.visible = false; root.add(sporeInst);

  const riftPortalMat = makeRiftTearMat(), riftGroup = new THREE.Group(); riftGroup.visible = false; root.add(riftGroup);
  const riftFunnelGeo = new THREE.CylinderGeometry(0.45, 3.35, 5.4, 24, 1, true); riftFunnelGeo.rotateX(Math.PI * 0.5);
  const riftPortal = markVfx(new THREE.Mesh(riftFunnelGeo, riftPortalMat));
  const riftCore = markVfx(new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050312 })));
  const riftRing = markVfx(new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.14, 8, 32), new THREE.MeshBasicMaterial({ color: 0x6366f1, transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending })));
  const riftRingB = markVfx(new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.10, 8, 28), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })));
  riftGroup.add(riftPortal, riftCore, riftRing, riftRingB);
  const shardGeo = new THREE.OctahedronGeometry(0.62, 0);
  const shardMat = new THREE.MeshStandardMaterial({ color: 0x243447, roughness: 0.68, metalness: 0.42, emissive: 0x1e1b4b, emissiveIntensity: 0.45 });
  const riftShards = Array.from({ length: 6 }, (_, i) => {
    const sh = new THREE.Mesh(shardGeo, shardMat); sh.scale.set(0.62, 1.95, 0.55); riftGroup.add(sh);
    return { sh, ang: (i / 6) * Math.PI * 2, rad: 3.35 + (i % 2) * 0.75, y: (i - 2.5) * 1.45, spd: 0.45 + (i % 2) * 0.25 };
  });
  let riftAnchorWorld = null;

  function update({ elapsedSec = 0, playerPos = null, camera = null, inTitleMode = true, hangarInspect = false, riftActive = false } = {}) {
    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const depthM = playerPos ? Math.max(0, -playerPos[1]) : 0;
    worldGroup.visible = !inTitleMode && !hangarInspect; worldGroup.position.set(-ox, -oy, -oz);
    plumeMat.uniforms.uTime.value = elapsedSec; sporeMat.uniforms.uTime.value = elapsedSec; riftPortalMat.uniforms.uTime.value = elapsedSec;

    hydrateBudget.remaining = 1;
    const inChasm = worldGroup.visible && depthM >= 220 && depthM < 680;
    const inTrench = worldGroup.visible && depthM >= 680 && depthM < 1180;
    const inHadal = worldGroup.visible && depthM >= 1180;
    if (inChasm) hydrateChasm();
    if (inTrench) hydrateTrench();
    if (inHadal) { hydrateCathedral(); hydrateGate(); }
    const showPlumes = inTrench && (!playerPos || Math.hypot(playerPos[0] - TRENCH_POS[0], playerPos[2] - TRENCH_POS[1]) < 260);
    abyss4.visible = inChasm; trenchGroup.visible = inTrench; plumeInst.visible = showPlumes; cathedral.visible = inHadal; voidGate.visible = inHadal;

    if (inHadal) {
      const nearGate = playerPos && Math.hypot(playerPos[0] - GATE_POS[0], playerPos[2] - GATE_POS[1]) < Math.hypot(playerPos[0] - HADAL_POS[0], playerPos[2] - HADAL_POS[1]);
      const baseL = nearGate ? gateLightPos : hadalLightPos;
      rovingLight.position.set(baseL.x - ox, baseL.y - oy, baseL.z - oz); rovingLight.color.setHex(0x67e8f9); rovingLight.intensity = 230;
      accentLight.position.set((nearGate ? GATE_POS[0] : HADAL_POS[0]) - ox, (nearGate ? gateBaseY : hadalBaseY) + 12 - oy, (nearGate ? GATE_POS[1] : HADAL_POS[1]) - 8 - oz);
      accentLight.color.setHex(0xf59e0b); accentLight.intensity = 120;
    } else if (inTrench) {
      rovingLight.position.set(trenchLightPos.x - ox, trenchLightPos.y - oy, trenchLightPos.z - oz); rovingLight.color.setHex(0xd97706); rovingLight.intensity = 108;
      accentLight.position.set(TRENCH_POS[0] + 12 - ox, trenchBaseY + 24 - oy, TRENCH_POS[1] + 10 - oz); accentLight.color.setHex(0x38bdf8); accentLight.intensity = 95;
    } else if (inChasm) {
      rovingLight.position.set(chasmLightPos.x - ox, chasmLightPos.y - oy, chasmLightPos.z - oz); rovingLight.color.setHex(0xffbe6b); rovingLight.intensity = 168;
      accentLight.position.set(CHASM_POS[0] - 24 - ox, chasmFloor + 9 - oy, CHASM_POS[1] - 18 - oz); accentLight.color.setHex(0x67e8f9); accentLight.intensity = 148;
    } else { rovingLight.intensity = 0; accentLight.intensity = 0; }

    if (showPlumes) {
      let idx = 0;
      for (let v = 0; v < ventAnchors.length; v++) {
        const [ax, ay, az] = ventAnchors[v];
        for (let k = 0; k < 10; k++) {
          const cycle = (elapsedSec * 0.16 + k * 0.1 + v * 0.17) % 1.0;
          _dummy.position.set(ax + Math.sin(elapsedSec * 0.7 + k + v) * (0.5 + cycle * 2.2), ay + cycle * 20.0, az + Math.cos(elapsedSec * 0.6 + k) * (0.5 + cycle * 1.8));
          if (camera) _dummy.quaternion.copy(camera.quaternion); else _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(Math.max(0.05, (0.45 + cycle * 1.45) * (1.0 - Math.max(0, cycle - 0.75) * 3.2)));
          _dummy.updateMatrix(); plumeInst.setMatrixAt(idx++, _dummy.matrix);
        }
      }
      plumeInst.instanceMatrix.needsUpdate = true;
    }

    const showSpores = Boolean(!inTitleMode && !hangarInspect && playerPos && depthM > 280);
    sporeInst.visible = showSpores;
    if (showSpores) {
      const px = playerPos[0] - ox, py = playerPos[1] - oy, pz = playerPos[2] - oz;
      for (let i = 0; i < SPORE_COUNT; i++) {
        const m = sporeMeta[i], a = m.ang + elapsedSec * m.speed * 0.2;
        _dummy.position.set(px + Math.cos(a) * m.rad, py + m.dy + Math.sin(elapsedSec * 0.8 + m.phase) * 1.6, pz + Math.sin(a) * m.rad);
        if (camera) _dummy.quaternion.copy(camera.quaternion); else _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(0.45 + 0.35 * Math.sin(elapsedSec * 1.6 + m.phase)); _dummy.updateMatrix(); sporeInst.setMatrixAt(i, _dummy.matrix);
      }
      sporeInst.instanceMatrix.needsUpdate = true;
    }
    if (riftActive && !inTitleMode && !hangarInspect && playerPos) {
      if (!riftAnchorWorld) {
        const rx = playerPos[0] + 2.4, rz = playerPos[2] - 20.0;
        const gy = sampleSeabedHeight(rx, rz, seed);
        riftAnchorWorld = [rx, Math.max(gy + 4.4, playerPos[1] + 2.6), rz];
      }
      riftGroup.visible = true; riftGroup.position.set(riftAnchorWorld[0] - ox, riftAnchorWorld[1] - oy, riftAnchorWorld[2] - oz);
      if (camera) { riftPortal.lookAt(camera.position); }
      riftRing.rotation.set(0.35, elapsedSec * 0.4, elapsedSec * 0.65); riftRingB.rotation.set(-0.55, -elapsedSec * 0.6, elapsedSec * 0.85);
      for (let i = 0; i < riftShards.length; i++) {
        const rs = riftShards[i], a = rs.ang + elapsedSec * rs.spd;
        rs.sh.position.set(Math.cos(a) * rs.rad, rs.y + Math.sin(elapsedSec * 1.4 + i) * 0.45, Math.sin(a) * 1.4);
        rs.sh.rotation.set(elapsedSec * 0.6 + i, a, elapsedSec * 0.4);
      }
    } else { riftGroup.visible = false; riftAnchorWorld = null; }
  }

  return {
    root, update,
    dispose: () => {
      if (rovingLight.parent) rovingLight.parent.remove(rovingLight);
      if (accentLight.parent) accentLight.parent.remove(accentLight);
      worldGroup.traverse?.((o) => {
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
      });
      root.parent?.remove(root);
      plumeGeo.dispose(); plumeMat.dispose(); sporeGeo.dispose(); sporeMat.dispose();
      riftPortal.geometry.dispose(); riftCore.geometry.dispose(); riftCore.material.dispose(); riftRing.geometry.dispose(); riftRing.material.dispose(); riftRingB.geometry.dispose(); riftRingB.material.dispose(); riftPortalMat.dispose(); shardGeo.dispose(); shardMat.dispose();
    },
  };
}
