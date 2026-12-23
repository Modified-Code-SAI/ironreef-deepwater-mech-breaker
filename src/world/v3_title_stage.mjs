// Ironreef v3.0: Live-3D Sunlit Coral-Canyon & Dry-Dock Showcase Stage + Smooth Menu Camera Dollies.
// Visible ONLY while inTitleMode is true (hides instantly on gameplay deploy).
// Uses preloaded sculpted neural GLBs, swaying kelp fronds, drifting god-rays, warm rim spotlight & Fresnel halo.

import { createGiantKelpRibbonGeometry, createKelpFrondFallbackTexture } from './ocean_flora_kit.mjs';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';
import { createDryDockTrussBay } from './v9_drydock_truss_kit.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

let THREE = null;
try { THREE = await import('three'); } catch (_) { THREE = null; }

const STAGE_GODRAY_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001);
    vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
    gl_Position = projectionMatrix * mv;
  }`;

const STAGE_GODRAY_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity; uniform float uPhase;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main() {
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float fres = pow(max(ndotv, 0.0001), 2.15);
    float axial = smoothstep(0.02, 0.16, vUv.y) * (1.0 - smoothstep(0.36, 1.0, vUv.y));
    float shimmer = 0.65 + 0.35 * sin(vUv.x * 18.85 + uTime * 0.95 + uPhase) * cos(vUv.y * 6.5 - uTime * 0.55);
    float a = clamp(fres * axial * shimmer * uOpacity, 0.0, 0.42);
    if (a < 0.004) discard;
    gl_FragColor = vec4(clamp(max(uColor * (0.95 + 0.35 * fres), vec3(0.0)), vec3(0.0), vec3(3.6)), a);
  }`;

export const ONLINE_SQUAD_PAD_OFFSETS = Object.freeze([
  Object.freeze([0.0, 0.0, 0.0]),
  Object.freeze([-3.9, 0.0, 1.6]),
  Object.freeze([4.2, 0.0, 2.0]),
  Object.freeze([-7.2, 0.0, 4.4]),
]);

const STAGE_PROP_LAYOUT = Object.freeze([
  // Flanking sunlit coral canyon walls & sculpted coral clusters with wide clearance around hero + squad pads
  { key: 'prop_coral_outcrop', pos: [-11.8, -0.6, 5.8], rotY: 0.62, scale: [1.38, 1.32, 1.38], mobile: true },
  { key: 'prop_coral_outcrop', pos: [11.6, -0.8, 5.6], rotY: -1.18, scale: [1.45, 1.24, 1.45], mobile: false },
  { key: 'prop_coral_outcrop', pos: [-6.4, -0.7, 14.8], rotY: 2.25, scale: [1.55, 1.45, 1.55], mobile: false },
  { key: 'prop_scatter_coral_cluster', pos: [-4.15, -0.22, -2.55], rotY: 0.72, scale: [0.96, 0.92, 0.96], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [4.15, -0.20, -2.15], rotY: -0.18, scale: [1.02, 0.96, 1.02], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [-9.2, -0.32, 8.8], rotY: 1.8, scale: [1.36, 1.28, 1.36], mobile: false },
  { key: 'prop_scatter_coral_cluster', pos: [8.8, -0.32, 7.8], rotY: -2.1, scale: [1.30, 1.22, 1.30], mobile: false },
  // Natural un-squashed canyon-edge reef boulders framing the sandy staging terrace (pushed wide for clean Mech Bay close-up framing!)
  { key: 'prop_scatter_reef_boulder', pos: [-9.4, -0.35, -0.9], rotY: 1.35, scale: [1.35, 1.05, 1.35], mobile: true },
  { key: 'prop_scatter_reef_boulder', pos: [9.4, -0.35, -0.6], rotY: -0.95, scale: [1.32, 1.02, 1.32], mobile: true },
  { key: 'prop_scatter_reef_boulder', pos: [-10.4, -0.42, 9.6], rotY: 2.4, scale: [1.48, 1.12, 1.48], mobile: false },
  { key: 'prop_basalt_arch', fallbackKey: 'prop_coral_outcrop', pos: [1.4, -1.1, 16.2], rotY: 0.14, scale: [1.52, 1.38, 1.52], mobile: false },
]);

const KELP_PLACEMENTS = Object.freeze([
  [-7.2, 2.8, 12.5], [-8.8, 6.5, 14.5], [-4.8, 9.2, 13.0], [-11.5, 1.5, 11.5],
  [7.4, 3.2, 12.8], [9.6, 7.2, 14.2], [5.8, 10.6, 13.6], [12.0, 2.1, 11.0],
  [-2.5, 12.4, 15.2], [3.2, 13.0, 14.8], [-10.4, 9.8, 13.2], [10.8, 10.2, 13.4],
  [-6.0, -3.6, 9.8], [6.8, -2.8, 10.2], [-13.2, 5.5, 12.0], [13.0, 6.0, 12.2],
]);

const RAY_CONFIGS = Object.freeze([
  // High-altitude rear-only shafts far behind the dry-dock alcove (ZERO milky lower-leg haze on hero!)
  { x: -7.8, y: 21.0, z: 12.6, rotZ: -0.58, rotX: 0.18, phase: 0.4 },
  { x: 6.4, y: 21.5, z: 14.2, rotZ: -0.52, rotX: 0.14, phase: 2.3 },
]);

/**
 * Smooth 3D desktop menu camera dollies for TITLE, MECH_BAY, ONLINE, and OPTIONS.
 * Frames the hero mech cleanly on the right 65% leaving the left 35% clear for the desktop command dock.
 */
export function getMenuCameraPose(uiScreen = 'TITLE', elapsedSec = 0, _ignoredMobile = false, heroScenePos = null, out = null) {
  const hx = heroScenePos?.x ?? (Array.isArray(heroScenePos) ? heroScenePos[0] : 0);
  const hy = heroScenePos?.y ?? (Array.isArray(heroScenePos) ? heroScenePos[1] : -26.5);
  const hz = heroScenePos?.z ?? (Array.isArray(heroScenePos) ? heroScenePos[2] : 0);
  const t = Number(elapsedSec) || 0;
  const screen = String(uiScreen || 'TITLE').toUpperCase();

  let camX = hx, camY = hy, camZ = hz, lookX = hx, lookY = hy, lookZ = hz;
  let fov = 45, mechYaw = -0.26;
  const mechYOffset = 0.0;

  if (screen === 'MECH_BAY') {
    const orbit = t * 0.28;
    camX = hx + 2.55 + Math.sin(orbit) * 2.40; camY = hy + 2.95 + Math.sin(t * 0.55) * 0.10; camZ = hz - 9.45 + Math.cos(orbit) * 1.05;
    lookX = hx + 1.35; lookY = hy + 2.40; lookZ = hz + 0.25; fov = 45; mechYaw = -0.22;
  } else if (screen === 'ONLINE') {
    const sway = Math.sin(t * 0.22) * 0.85;
    camX = hx + 2.0 + sway; camY = hy + 3.65 + Math.sin(t * 0.4) * 0.12; camZ = hz - 13.4 + Math.cos(t * 0.22) * 0.5;
    lookX = hx + 1.45; lookY = hy + 2.10; lookZ = hz + 1.2; fov = 49; mechYaw = -0.18;
  } else if (screen === 'OPTIONS') {
    const sway = Math.sin(t * 0.16) * 0.65;
    camX = hx + 4.3 + sway; camY = hy + 4.10 + Math.sin(t * 0.35) * 0.12; camZ = hz - 12.8 + Math.cos(t * 0.16) * 0.45;
    lookX = hx + 2.55; lookY = hy + 2.35; lookZ = hz + 1.8; fov = 49; mechYaw = -0.34;
  } else {
    const sway = Math.sin(t * 0.18) * 0.80;
    camX = hx + 2.65 + sway; camY = hy + 3.05 + Math.sin(t * 0.42) * 0.10; camZ = hz - 11.45 + Math.cos(t * 0.18) * 0.42;
    lookX = hx + 1.85; lookY = hy + 2.68; lookZ = hz + 0.45; fov = 46; mechYaw = -0.26;
  }

  if (out) {
    out.position.x = camX; out.position.y = camY; out.position.z = camZ;
    out.lookAt.x = lookX; out.lookAt.y = lookY; out.lookAt.z = lookZ;
    out.fov = fov; out.mechYaw = mechYaw; out.mechYOffset = mechYOffset;
    return out;
  }
  return { position: { x: camX, y: camY, z: camZ }, lookAt: { x: lookX, y: lookY, z: lookZ }, fov, mechYaw, mechYOffset };
}

/** Create the dedicated Live-3D Sunlit Coral-Canyon & Dry-Dock Showcase Stage. */
export function createV3TitleStage({ scene = null, assetLoader = null, sharedUniforms = null, floatingOrigin = null } = {}) {
  if (!THREE) return null;
  const group = new THREE.Group();
  group.name = 'Ironreef_V3TitleStage';
  group.visible = false;
  if (scene) scene.add(group);

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const propsGroup = new THREE.Group();
  propsGroup.name = 'Ironreef_V3TitleProps';
  group.add(propsGroup);

  const slots = STAGE_PROP_LAYOUT.map((spec) => ({ spec, root: null, hydratedKey: null }));

  function hydrateSlot(slot) {
    if (!assetLoader?.modelCache) return;
    const desiredKey = assetLoader.modelCache.has(slot.spec.key)
      ? slot.spec.key
      : slot.spec.fallbackKey && assetLoader.modelCache.has(slot.spec.fallbackKey)
        ? slot.spec.fallbackKey
        : null;
    if (!desiredKey || slot.hydratedKey === desiredKey) return;
    const inst = assetLoader.instantiateModel(desiredKey, { isActor: false, applyUnderwater: true, sandSkirtHeight: 0.55 });
    if (!inst?.root) return;
    if (slot.root?.parent) slot.root.parent.remove(slot.root);
    const r = inst.root;
    r.position.set(slot.spec.pos[0], slot.spec.pos[1], slot.spec.pos[2]);
    r.rotation.set(0, slot.spec.rotY, 0);
    r.scale.set(slot.spec.scale[0], slot.spec.scale[1], slot.spec.scale[2]);
    r.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData?.isCollider) { o.visible = false; return; }
      o.castShadow = slot.spec.mobile;
      o.receiveShadow = true;
    });
    propsGroup.add(r);
    slot.root = r;
    slot.hydratedKey = desiredKey;
  }

  function hydrateAllAvailable() { for (let i = 0; i < slots.length; i++) hydrateSlot(slots[i]); }

  // Swaying Coral-Canyon Kelp Fronds (pre-allocated InstancedMesh, zero untextured primitives)
  const kelpGeo = createGiantKelpRibbonGeometry(THREE);
  const kelpTex = assetLoader?.loadSpriteTex?.('./assets/sprites/kelp_giant_frond_albedo.png', true) || createKelpFrondFallbackTexture(512, THREE);
  const kelpMat = new THREE.MeshStandardMaterial({
    map: kelpTex, color: 0xd9eb9c, alphaTest: 0.24, side: THREE.DoubleSide, roughness: 0.72, metalness: 0.02,
  });
  const kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, KELP_PLACEMENTS.length);
  kelpMesh.name = 'Ironreef_V3TitleKelp';
  kelpMesh.castShadow = false;
  kelpMesh.receiveShadow = true;
  kelpMesh.userData.isCutoutCardCluster = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < KELP_PLACEMENTS.length; i++) {
    const [kx, kz, kh] = KELP_PLACEMENTS[i];
    dummy.position.set(kx, -0.5, kz); dummy.rotation.set(0, i * 1.17, 0); dummy.scale.set(1.12, kh, 1.12);
    dummy.updateMatrix(); kelpMesh.setMatrixAt(i, dummy.matrix);
  }
  kelpMesh.instanceMatrix.needsUpdate = true;
  group.add(kelpMesh);

  // Drifting Sunlit God-Ray Light Shafts (5 translucent Fresnel cones, pure VFX)
  const rayGeo = new THREE.CylinderGeometry(0.95, 4.4, 24.0, 16, 1, true);
  rayGeo.translate(0, -12.0, 0);
  const raySlots = RAY_CONFIGS.map((cfg, idx) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uColor: { value: new THREE.Color('#c8f7ff') }, uOpacity: { value: 0.18 }, uPhase: { value: cfg.phase } },
      vertexShader: STAGE_GODRAY_VS, fragmentShader: STAGE_GODRAY_FS,
    });
    const mesh = new THREE.Mesh(rayGeo, mat);
    mesh.name = `Ironreef_V3TitleGodRay_${idx}`;
    mesh.position.set(cfg.x, cfg.y, cfg.z); mesh.rotation.set(cfg.rotX, 0, cfg.rotZ);
    mesh.userData.isVFX = true;
    group.add(mesh);
    return { cfg, mesh, mat };
  });

  // Subtle recessed perimeter ring around flush dry-dock pad (ZERO milky leg wash!)
  const dockHalo = createSoftFresnelFieldMesh(3.45, '#22d3ee', sharedUniforms, {
    opacity: 0.08, pulseSpeed: 1.4, dashFreq: 16.0, ringRadius: 0.94, ringWidth: 0.025,
  });
  dockHalo.mesh.position.set(0, 0.475, 0);
  group.add(dockHalo.mesh);

  // Submerged Abyssal Dry-Dock Alcove: flush circular brushed-steel deck (r=3.65m, zero boot-clipping bollards!)
  const hullMap = assetLoader?.loadTex?.('./assets/textures/rusted_hull_albedo.png', true, 3, 3) || null;
  const hullNorm = assetLoader?.loadTex?.('./assets/textures/rusted_hull_normal.png', false, 3, 3) || null;
  const hullOrm = assetLoader?.loadTex?.('./assets/textures/rusted_hull_orm.png', false, 3, 3) || null;
  const gantryDeckMat = new THREE.MeshStandardMaterial({
    color: 0x26313d,
    map: hullMap,
    normalMap: hullNorm,
    roughnessMap: hullOrm,
    metalnessMap: hullOrm,
    aoMap: hullOrm,
    roughness: 0.58,
    metalness: 0.72,
  });
  const gantryCollarMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    map: hullMap,
    normalMap: hullNorm,
    roughnessMap: hullOrm,
    metalnessMap: hullOrm,
    aoMap: hullOrm,
    roughness: 0.46,
    metalness: 0.80,
  });
  const gantryLampMat = new THREE.MeshStandardMaterial({
    color: 0xffd28a,
    emissive: new THREE.Color('#f59e0b'),
    emissiveIntensity: 1.65,
    roughness: 0.22,
    metalness: 0.15,
  });
  ensureImmutablePbrPlaceholders(gantryDeckMat, { anisotropy: 4 });
  ensureImmutablePbrPlaceholders(gantryCollarMat, { anisotropy: 4 });
  ensureImmutablePbrPlaceholders(gantryLampMat, { anisotropy: 2 });

  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'Ironreef_V7DryDockAlcove';
  // Raised 40-segment chamfered steel turntable deck (top flush at y = +0.46, deep skirt to -1.04 clears all sand ripples!)
  const deckGeo = new THREE.CylinderGeometry(3.65, 4.55, 1.50, 40);
  deckGeo.translate(0, -0.29, 0);
  const deckMesh = new THREE.Mesh(deckGeo, gantryDeckMat);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  gantryGroup.add(deckMesh);

  // Outer recessed steel coaming bezel
  const collarGeo = new THREE.TorusGeometry(3.62, 0.12, 10, 48);
  collarGeo.rotateX(Math.PI * 0.5);
  collarGeo.translate(0, 0.42, 0);
  const collarMesh = new THREE.Mesh(collarGeo, gantryCollarMat);
  collarMesh.receiveShadow = true;
  gantryGroup.add(collarMesh);

  // 4 Flush embedded deck-strip amber/cyan beacons recessed at r=3.30m (ZERO vertical posts near legs!)
  const stanchionGeo = new THREE.BoxGeometry(0.92, 0.03, 0.08);
  const lampCapGeo = new THREE.BoxGeometry(0.76, 0.036, 0.055);
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + (i * Math.PI) / 2;
    const post = new THREE.Mesh(stanchionGeo, gantryCollarMat);
    post.position.set(Math.cos(ang) * 3.30, 0.468, Math.sin(ang) * 3.30);
    post.rotation.y = -ang + Math.PI * 0.5;
    post.receiveShadow = true;
    const lamp = new THREE.Mesh(lampCapGeo, gantryLampMat);
    lamp.position.set(0, 0.012, 0);
    lamp.userData.isVFX = true;
    post.add(lamp);
    gantryGroup.add(post);
  }
  group.add(gantryGroup);

  // v9.0 Submerged Industrial Steel Truss Gantry Bay (overhead X-trusses, columns, chains, hoist, deck floods, bubbles)
  const trussBay = createDryDockTrussBay({ assetLoader, parentDeckMat: gantryDeckMat });
  group.add(trussBay.group);

  // Constant-pool studio lights (visible=true always; modulate intensity only -> zero recompiles!):
  // Warm 3200K key carves chest armor & metallic bevels; cool 14000K rim separates silhouette from coral canyon.
  const warmRimSpot = new THREE.SpotLight('#ffd49b', 0.0, 40.0, Math.PI * 0.28, 0.72, 1.35);
  warmRimSpot.name = 'Ironreef_V3TitleWarmRimSpot';
  warmRimSpot.position.set(-7.2, -16.8, -5.8);
  warmRimSpot.target.position.set(0.0, -24.4, 0.0);
  warmRimSpot.castShadow = false;
  warmRimSpot.visible = true;
  const canyonCrownLight = new THREE.PointLight('#7dd3fc', 0.0, 32.0, 1.45);
  canyonCrownLight.name = 'Ironreef_V3TitleCanyonCrownLight';
  canyonCrownLight.position.set(4.6, -18.2, 6.2);
  canyonCrownLight.visible = true;
  if (scene) scene.add(warmRimSpot, warmRimSpot.target, canyonCrownLight);
  else group.add(warmRimSpot, warmRimSpot.target, canyonCrownLight);

  hydrateAllAvailable();
  const unsubModel = assetLoader?.onModelLoaded?.(() => hydrateAllAvailable()) || null;
  const unsubTex = assetLoader?.onTextureLoaded?.((url, tex) => {
    if (!tex) return;
    if (url?.endsWith('/kelp_giant_frond_albedo.png')) {
      const cloned = tex.clone(); cloned.colorSpace = THREE.SRGBColorSpace; cloned.needsUpdate = true;
      kelpMat.map = cloned;
    } else if (url?.endsWith('/rusted_hull_albedo.png')) {
      const cloned = tex.clone(); cloned.colorSpace = THREE.SRGBColorSpace; cloned.repeat.set(2, 2);
      cloned.wrapS = THREE.RepeatWrapping; cloned.wrapT = THREE.RepeatWrapping; cloned.needsUpdate = true;
      gantryDeckMat.map = cloned; gantryCollarMat.map = cloned;
    } else if (url?.endsWith('/rusted_hull_normal.png')) {
      const cloned = tex.clone(); cloned.repeat.set(2, 2);
      cloned.wrapS = THREE.RepeatWrapping; cloned.wrapT = THREE.RepeatWrapping; cloned.needsUpdate = true;
      gantryDeckMat.normalMap = cloned; gantryCollarMat.normalMap = cloned;
    } else if (url?.endsWith('/rusted_hull_orm.png')) {
      const cloned = tex.clone(); cloned.repeat.set(2, 2);
      cloned.wrapS = THREE.RepeatWrapping; cloned.wrapT = THREE.RepeatWrapping; cloned.needsUpdate = true;
      gantryDeckMat.roughnessMap = cloned; gantryDeckMat.metalnessMap = cloned; gantryDeckMat.aoMap = cloned;
      gantryCollarMat.roughnessMap = cloned; gantryCollarMat.metalnessMap = cloned; gantryCollarMat.aoMap = cloned;
    }
    trussBay?.syncTexturesFromUrl?.(url, tex);
  }) || null;

  function setVisible(vis) {
    const show = Boolean(vis);
    group.visible = show;
    if (!show) {
      warmRimSpot.intensity = 0.0;
      canyonCrownLight.intensity = 0.0;
    }
  }

  function update({ inTitleMode = false, uiScreen = 'TITLE', elapsedSec = 0, heroWorldPos = null, seabedY = -26.8, seed = 1337 } = {}) {
    if (!inTitleMode) { if (group.visible || warmRimSpot.intensity > 0 || canyonCrownLight.intensity > 0) setVisible(false); return; }
    if (!group.visible) setVisible(true);
    hydrateAllAvailable();

    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const hx = Array.isArray(heroWorldPos) ? heroWorldPos[0] : (heroWorldPos?.x ?? 0);
    const hz = Array.isArray(heroWorldPos) ? heroWorldPos[2] : (heroWorldPos?.z ?? 0);
    const gx = hx - ox, gy = seabedY - oy, gz = hz - oz;
    group.position.set(gx, gy, gz);
    // Ground every canyon prop & kelp stalk to exact world seabed height at its offset
    for (let i = 0; i < slots.length; i++) {
      const sl = slots[i];
      if (!sl.root) continue;
      sl.root.visible = true;
      const py = sampleSeabedHeight(hx + sl.spec.pos[0], hz + sl.spec.pos[2], seed) - seabedY - 0.55;
      sl.root.position.set(sl.spec.pos[0], Math.min(sl.spec.pos[1], py), sl.spec.pos[2]);
    }
    if (kelpMesh.userData._groundedAt !== `${Math.round(hx)}:${Math.round(hz)}`) {
      kelpMesh.userData._groundedAt = `${Math.round(hx)}:${Math.round(hz)}`;
      for (let i = 0; i < KELP_PLACEMENTS.length; i++) {
        const [kx, kz, kh] = KELP_PLACEMENTS[i];
        const ky = sampleSeabedHeight(hx + kx, hz + kz, seed) - seabedY - 0.35;
        dummy.position.set(kx, ky, kz); dummy.rotation.set(0, i * 1.17, 0); dummy.scale.set(1.12, kh, 1.12);
        dummy.updateMatrix(); kelpMesh.setMatrixAt(i, dummy.matrix);
      }
      kelpMesh.instanceMatrix.needsUpdate = true;
    }
    warmRimSpot.position.set(gx - 7.2, gy + 10.0, gz - 5.8);
    warmRimSpot.target.position.set(gx, gy + 2.4, gz);
    warmRimSpot.target.updateMatrixWorld();
    warmRimSpot.intensity = 28.0;
    canyonCrownLight.position.set(gx + 4.6, gy + 8.6, gz + 6.2);
    canyonCrownLight.intensity = 6.5;

    const screen = String(uiScreen || 'TITLE').toUpperCase();
    kelpMesh.count = KELP_PLACEMENTS.length;

    for (let i = 0; i < raySlots.length; i++) {
      const rs = raySlots[i];
      rs.mesh.visible = true;
      rs.mesh.position.x = rs.cfg.x + Math.sin(elapsedSec * 0.22 + rs.cfg.phase) * 0.85;
      rs.mat.uniforms.uOpacity.value = screen === 'MECH_BAY' ? 0.06 : 0.09;
    }

    dockHalo.setColor(screen === 'MECH_BAY' ? '#f59e0b' : screen === 'ONLINE' ? '#34d399' : '#22d3ee');
    dockHalo.setOpacity(screen === 'MECH_BAY' ? 0.14 : screen === 'ONLINE' ? 0.12 : 0.07);
    dockHalo.setRadius(screen === 'ONLINE' ? 5.2 : 3.45);
    trussBay?.update?.(elapsedSec);
  }

  function dispose() {
    if (unsubModel) unsubModel(); if (unsubTex) unsubTex();
    trussBay?.dispose?.();
    kelpGeo.dispose(); kelpMat.dispose(); rayGeo.dispose(); dockHalo.dispose();
    deckGeo.dispose(); collarGeo.dispose(); stanchionGeo.dispose(); lampCapGeo.dispose();
    gantryDeckMat.dispose(); gantryCollarMat.dispose(); gantryLampMat.dispose();
    for (let i = 0; i < raySlots.length; i++) raySlots[i].mat.dispose();
    if (warmRimSpot.parent) warmRimSpot.parent.remove(warmRimSpot);
    if (warmRimSpot.target?.parent) warmRimSpot.target.parent.remove(warmRimSpot.target);
    if (canyonCrownLight.parent) canyonCrownLight.parent.remove(canyonCrownLight);
    if (group.parent) group.parent.remove(group);
  }

  return { group, setVisible, update, getMenuCameraPose, getSquadPadOffsets: () => ONLINE_SQUAD_PAD_OFFSETS, dispose };
}
