// Ironreef v3.0: Live-3D Sunlit Coral-Canyon & Dry-Dock Showcase Stage + Smooth Menu Camera Dollies.
// Visible ONLY while inTitleMode is true (hides instantly on gameplay deploy).
// Uses preloaded sculpted neural GLBs, swaying kelp fronds, drifting god-rays, warm rim spotlight & Fresnel halo.

import { createGiantKelpRibbonGeometry, createKelpFrondFallbackTexture } from './ocean_flora_kit.mjs';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';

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
  { key: 'prop_scatter_coral_cluster', pos: [-3.55, -0.22, -2.35], rotY: 0.9, scale: [0.96, 0.92, 0.96], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [3.35, -0.20, -1.65], rotY: -0.65, scale: [1.02, 0.96, 1.02], mobile: true },
  { key: 'prop_scatter_coral_cluster', pos: [-9.2, -0.32, 8.8], rotY: 1.8, scale: [1.36, 1.28, 1.36], mobile: false },
  { key: 'prop_scatter_coral_cluster', pos: [8.8, -0.32, 7.8], rotY: -2.1, scale: [1.30, 1.22, 1.30], mobile: false },
  // Natural un-squashed canyon-edge reef boulders framing the sandy staging terrace (zero clipping under boots)
  { key: 'prop_scatter_reef_boulder', pos: [-7.6, -0.35, -0.9], rotY: 1.35, scale: [1.35, 1.05, 1.35], mobile: true },
  { key: 'prop_scatter_reef_boulder', pos: [7.4, -0.35, -0.6], rotY: -0.95, scale: [1.32, 1.02, 1.32], mobile: true },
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
  { x: -3.2, y: 18.8, z: 5.2, rotZ: -0.24, rotX: 0.14, phase: 0.0 },
  { x: 4.4, y: 19.5, z: 5.8, rotZ: -0.22, rotX: 0.12, phase: 1.4 },
  { x: -6.8, y: 18.0, z: 8.2, rotZ: -0.26, rotX: 0.16, phase: 2.7 },
  { x: 7.6, y: 19.0, z: 8.4, rotZ: -0.20, rotX: 0.10, phase: 4.1 },
  { x: 0.8, y: 20.0, z: 11.4, rotZ: -0.23, rotX: 0.14, phase: 5.3 },
]);

/**
 * Smooth 3D menu camera dollies for TITLE, MECH_BAY, ONLINE, and OPTIONS.
 * Desktop TITLE frames hero on the right 65% (leaving left 35% clean for the Bathysphere Glass-Blade Dock);
 * Mobile portrait (390x844) frames hero in the upper 48% viewport so bottom-docked UI never covers the mech.
 */
export function getMenuCameraPose(uiScreen = 'TITLE', elapsedSec = 0, isMobile = false, heroScenePos = null, out = null) {
  const hx = heroScenePos?.x ?? (Array.isArray(heroScenePos) ? heroScenePos[0] : 0);
  const hy = heroScenePos?.y ?? (Array.isArray(heroScenePos) ? heroScenePos[1] : -26.5);
  const hz = heroScenePos?.z ?? (Array.isArray(heroScenePos) ? heroScenePos[2] : 0);
  const t = Number(elapsedSec) || 0;
  const screen = String(uiScreen || 'TITLE').toUpperCase();

  let camX = hx, camY = hy, camZ = hz, lookX = hx, lookY = hy, lookZ = hz;
  let fov = 46, mechYaw = -0.26;
  const mechYOffset = 0.0;

  if (screen === 'MECH_BAY') {
    const orbit = t * 0.30;
    if (isMobile) {
      camX = hx + Math.sin(orbit) * 4.4; camY = hy + 2.75 + Math.sin(t * 0.65) * 0.12; camZ = hz - 9.8 + Math.cos(orbit) * 1.1;
      lookX = hx; lookY = hy - 0.35; lookZ = hz; fov = 48; mechYaw = -0.18;
    } else {
      camX = hx + 2.2 + Math.sin(orbit) * 2.55; camY = hy + 2.55 + Math.sin(t * 0.55) * 0.14; camZ = hz - 7.35 + Math.cos(orbit) * 1.25;
      lookX = hx + 1.25; lookY = hy + 2.15; lookZ = hz + 0.25; fov = 43; mechYaw = -0.22;
    }
  } else if (screen === 'ONLINE') {
    const sway = Math.sin(t * 0.22) * 0.95;
    if (isMobile) {
      camX = hx + 0.9 + sway * 0.45; camY = hy + 3.85; camZ = hz - 15.2;
      lookX = hx - 0.6; lookY = hy - 0.55; lookZ = hz + 1.4; fov = 54; mechYaw = -0.16;
    } else {
      camX = hx + 1.9 + sway; camY = hy + 3.55 + Math.sin(t * 0.4) * 0.14; camZ = hz - 13.2 + Math.cos(t * 0.22) * 0.55;
      lookX = hx + 1.55; lookY = hy + 2.05; lookZ = hz + 1.2; fov = 50; mechYaw = -0.18;
    }
  } else if (screen === 'OPTIONS') {
    const sway = Math.sin(t * 0.16) * 0.7;
    if (isMobile) {
      camX = hx + 2.1 + sway * 0.4; camY = hy + 3.6; camZ = hz - 13.8;
      lookX = hx; lookY = hy - 0.45; lookZ = hz + 0.9; fov = 52; mechYaw = -0.32;
    } else {
      camX = hx + 4.2 + sway; camY = hy + 4.05 + Math.sin(t * 0.35) * 0.14; camZ = hz - 12.6 + Math.cos(t * 0.16) * 0.5;
      lookX = hx + 2.65; lookY = hy + 2.30; lookZ = hz + 1.8; fov = 50; mechYaw = -0.34;
    }
  } else {
    const sway = Math.sin(t * 0.20) * 0.85;
    if (isMobile) {
      camX = hx + 1.45 + sway * 0.42; camY = hy + 2.75 + Math.sin(t * 0.48) * 0.10; camZ = hz - 12.2 + Math.cos(t * 0.20) * 0.38;
      lookX = hx; lookY = hy - 0.62; lookZ = hz; fov = 52; mechYaw = -0.22;
    } else {
      camX = hx + 2.55 + sway; camY = hy + 2.60 + Math.sin(t * 0.45) * 0.12; camZ = hz - 9.45 + Math.cos(t * 0.20) * 0.48;
      lookX = hx + 1.92; lookY = hy + 2.22; lookZ = hz + 0.45; fov = 46; mechYaw = -0.26;
    }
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

  const dockHalo = createSoftFresnelFieldMesh(2.05, '#38bdf8', sharedUniforms, {
    opacity: 0.18, pulseSpeed: 1.9, dashFreq: 12.0, ringRadius: 0.84, ringWidth: 0.055,
  });
  dockHalo.mesh.position.set(0, 0.03, 0);
  group.add(dockHalo.mesh);

  // PBR-Textured Bathysphere Launch Gantry Pad (grounds Title mech flush at y=0, zero untextured primitives)
  const hullMap = assetLoader?.loadTex?.('./assets/textures/rusted_hull_albedo.png', true, 2, 2) || null;
  const hullNorm = assetLoader?.loadTex?.('./assets/textures/rusted_hull_normal.png', false, 2, 2) || null;
  const hullOrm = assetLoader?.loadTex?.('./assets/textures/rusted_hull_orm.png', false, 2, 2) || null;
  const gantryDeckMat = new THREE.MeshStandardMaterial({
    color: 0x2a333f,
    map: hullMap,
    normalMap: hullNorm,
    roughnessMap: hullOrm,
    metalnessMap: hullOrm,
    aoMap: hullOrm,
    roughness: 0.56,
    metalness: 0.68,
  });
  const gantryCollarMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    map: hullMap,
    normalMap: hullNorm,
    roughnessMap: hullOrm,
    metalnessMap: hullOrm,
    aoMap: hullOrm,
    roughness: 0.48,
    metalness: 0.42,
  });
  const gantryLampMat = new THREE.MeshStandardMaterial({
    color: 0xffd28a,
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 2.0,
    roughness: 0.25,
    metalness: 0.15,
  });
  ensureImmutablePbrPlaceholders(gantryDeckMat, { anisotropy: 4 });
  ensureImmutablePbrPlaceholders(gantryCollarMat, { anisotropy: 4 });
  ensureImmutablePbrPlaceholders(gantryLampMat, { anisotropy: 2 });

  const gantryGroup = new THREE.Group();
  gantryGroup.name = 'Ironreef_V5LaunchGantryPad';
  const deckGeo = new THREE.CylinderGeometry(2.65, 3.30, 0.76, 8);
  deckGeo.translate(0, -0.26, 0);
  const deckMesh = new THREE.Mesh(deckGeo, gantryDeckMat);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = true;
  gantryGroup.add(deckMesh);

  const collarGeo = new THREE.CylinderGeometry(2.85, 2.95, 0.08, 8, 1, true);
  collarGeo.translate(0, 0.08, 0);
  const collarMesh = new THREE.Mesh(collarGeo, gantryCollarMat);
  collarMesh.receiveShadow = true;
  gantryGroup.add(collarMesh);

  const stanchionGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.92, 6);
  stanchionGeo.translate(0, 0.46, 0);
  const lampCapGeo = new THREE.BoxGeometry(0.22, 0.12, 0.22);
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + (i * Math.PI) / 2;
    const post = new THREE.Mesh(stanchionGeo, gantryDeckMat);
    post.position.set(Math.cos(ang) * 2.48, 0.06, Math.sin(ang) * 2.48);
    post.rotation.y = -ang;
    post.castShadow = true;
    post.receiveShadow = true;
    const lamp = new THREE.Mesh(lampCapGeo, gantryLampMat);
    lamp.position.set(0, 0.94, 0);
    lamp.userData.isVFX = true;
    post.add(lamp);
    gantryGroup.add(post);
  }
  group.add(gantryGroup);

  // Attach stage lights directly to scene with visible=true permanently (modulate intensity only!)
  // so TITLE -> PLAYING NEVER mutates NUM_SPOT_LIGHTS / NUM_POINT_LIGHTS or triggers full-scene recompiles!
  const warmRimSpot = new THREE.SpotLight('#ffcb77', 0.0, 38.0, Math.PI * 0.26, 0.78, 1.4);
  warmRimSpot.name = 'Ironreef_V3TitleWarmRimSpot';
  warmRimSpot.position.set(-7.5, -17.6, 6.8);
  warmRimSpot.target.position.set(0.0, -24.6, 0.0);
  warmRimSpot.castShadow = false;
  warmRimSpot.visible = true;
  const canyonCrownLight = new THREE.PointLight('#67e8f9', 0.0, 28.0, 1.6);
  canyonCrownLight.name = 'Ironreef_V3TitleCanyonCrownLight';
  canyonCrownLight.position.set(2.8, -16.3, 4.2);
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
  }) || null;

  function setVisible(vis) {
    const show = Boolean(vis);
    group.visible = show;
    if (!show) {
      warmRimSpot.intensity = 0.0;
      canyonCrownLight.intensity = 0.0;
    }
  }

  function update({ inTitleMode = false, uiScreen = 'TITLE', elapsedSec = 0, isMobile = false, heroWorldPos = null, seabedY = -26.8 } = {}) {
    if (!inTitleMode) { if (group.visible || warmRimSpot.intensity > 0 || canyonCrownLight.intensity > 0) setVisible(false); return; }
    if (!group.visible) setVisible(true);
    hydrateAllAvailable();

    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const hx = Array.isArray(heroWorldPos) ? heroWorldPos[0] : (heroWorldPos?.x ?? 0);
    const hz = Array.isArray(heroWorldPos) ? heroWorldPos[2] : (heroWorldPos?.z ?? 0);
    const gx = hx - ox, gy = seabedY - oy, gz = hz - oz;
    group.position.set(gx, gy, gz);
    warmRimSpot.position.set(gx - 7.5, gy + 9.2, gz + 6.8);
    warmRimSpot.target.position.set(gx, gy + 2.2, gz);
    warmRimSpot.target.updateMatrixWorld();
    warmRimSpot.intensity = 20.0;
    canyonCrownLight.position.set(gx + 2.8, gy + 10.5, gz + 4.2);
    canyonCrownLight.intensity = 3.2;

    const screen = String(uiScreen || 'TITLE').toUpperCase();
    kelpMesh.count = isMobile ? 8 : KELP_PLACEMENTS.length;
    for (let i = 0; i < slots.length; i++) if (slots[i].root) slots[i].root.visible = !isMobile || slots[i].spec.mobile;

    const rayCount = isMobile ? 3 : raySlots.length;
    for (let i = 0; i < raySlots.length; i++) {
      const rs = raySlots[i];
      rs.mesh.visible = i < rayCount;
      if (!rs.mesh.visible) continue;
      rs.mesh.position.x = rs.cfg.x + Math.sin(elapsedSec * 0.28 + rs.cfg.phase) * 0.95;
      rs.mat.uniforms.uOpacity.value = screen === 'MECH_BAY' ? 0.10 : 0.14;
    }

    dockHalo.setColor(screen === 'MECH_BAY' ? '#f59e0b' : screen === 'ONLINE' ? '#34d399' : '#38bdf8');
    dockHalo.setOpacity(screen === 'MECH_BAY' ? 0.36 : screen === 'ONLINE' ? 0.26 : 0.18);
    dockHalo.setRadius(screen === 'ONLINE' ? 4.4 : 2.05);
  }

  function dispose() {
    if (unsubModel) unsubModel(); if (unsubTex) unsubTex();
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
