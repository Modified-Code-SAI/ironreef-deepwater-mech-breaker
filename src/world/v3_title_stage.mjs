// Ironreef v3.0: Live-3D Sunlit Coral-Canyon & Dry-Dock Showcase Stage + Smooth Menu Camera Dollies.
// Visible ONLY while inTitleMode is true (hides instantly on gameplay deploy).
// Uses preloaded sculpted neural GLBs, swaying kelp fronds, drifting god-rays, warm rim spotlight & Fresnel halo.

import { createGiantKelpRibbonGeometry, createKelpFrondFallbackTexture } from './ocean_flora_kit.mjs';
import { createSoftFresnelFieldMesh } from '../rendering/v3_combat_vfx_polish.mjs';
import { ensureImmutablePbrPlaceholders } from '../rendering/v4_shader_freeze_guard.mjs';
import { createDryDockTrussBay } from './v9_drydock_truss_kit.mjs';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';
import {
  KELP_PLACEMENTS, ONLINE_SQUAD_PAD_OFFSETS, RAY_CONFIGS,
  STAGE_GODRAY_FS, STAGE_GODRAY_VS, STAGE_PROP_LAYOUT, getMenuCameraPose,
} from './v3_title_stage_config.mjs';

export { ONLINE_SQUAD_PAD_OFFSETS, getMenuCameraPose };

let THREE = null;
try { THREE = await import('three'); } catch (_) { THREE = null; }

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

  // Swaying Coral-Canyon Kelp Fronds (preserve full Plate 04 golden-olive chroma of kelp_giant_frond_albedo.png!)
  const kelpGeo = createGiantKelpRibbonGeometry(THREE);
  const kelpTex = assetLoader?.loadSpriteTex?.('./assets/sprites/kelp_giant_frond_albedo.png', true) || createKelpFrondFallbackTexture(512, THREE);
  const kelpMat = new THREE.MeshStandardMaterial({
    map: kelpTex, color: 0xe6d27a, emissive: 0x524610, emissiveIntensity: 0.56,
    alphaTest: 0.24, side: THREE.DoubleSide, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.04, fog: false,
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
  kelpMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 6.0, 0), 32.0);
  group.add(kelpMesh);

  // Drifting Sunlit God-Ray Light Shafts (5 translucent Fresnel cones, softened so kelp stays rich golden-olive!)
  const rayGeo = new THREE.CylinderGeometry(0.95, 4.4, 24.0, 16, 1, true);
  rayGeo.translate(0, -12.0, 0);
  const raySlots = RAY_CONFIGS.map((cfg, idx) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uColor: { value: new THREE.Color('#c8f7ff') }, uOpacity: { value: 0.10 }, uPhase: { value: cfg.phase } },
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
  const hullMap = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_albedo.png') || null;
  const hullNorm = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_normal.png') || null;
  const hullOrm = assetLoader?.baseTextureCache?.get('./assets/textures/rusted_hull_orm.png') || null;
  const gantryDeckMat = new THREE.MeshStandardMaterial({ color: 0x3a4856, map: hullMap, normalMap: hullNorm, roughnessMap: hullOrm, metalnessMap: hullOrm, aoMap: hullOrm, roughness: 0.54, metalness: 0.66 });
  const gantryCollarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, map: hullMap, normalMap: hullNorm, roughnessMap: hullOrm, metalnessMap: hullOrm, aoMap: hullOrm, roughness: 0.46, metalness: 0.80 });
  const gantryLampMat = new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: new THREE.Color('#f59e0b'), emissiveIntensity: 1.65, roughness: 0.22, metalness: 0.15 });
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
  // Multiplicative warm 3200K deck light pool (zero hard disc edge: Gaussian * (1 - smoothstep(0.5, 1.0, r)))
  const deckPoolGeo = new THREE.PlaneGeometry(6.8, 6.8); deckPoolGeo.rotateX(-Math.PI * 0.5);
  const deckPoolMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
    uniforms: { uPoolColorLinear: { value: new THREE.Vector3(1.18, 0.80, 0.34) } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uPoolColorLinear; varying vec2 vUv; void main() { float r = length(vUv * 2.0 - 1.0); if (r >= 1.0) discard; float g = exp(-(r * r) / (2.0 * 0.42 * 0.42)); float t = 1.0 - smoothstep(0.5, 1.0, r); gl_FragColor = vec4(uPoolColorLinear * (g * t), 1.0); }`,
  });
  deckPoolMat.userData = { excludeFromGtao: true };
  const deckPoolMesh = new THREE.Mesh(deckPoolGeo, deckPoolMat);
  deckPoolMesh.position.set(0, 0.478, 0); deckPoolMesh.userData.isVFX = true; deckPoolMesh.userData.excludeFromGtao = true;
  gantryGroup.add(deckPoolMesh); group.add(gantryGroup);

  // v9.0 Submerged Industrial Steel Truss Gantry Bay (overhead X-trusses, columns, chains, hoist, deck floods, bubbles)
  const trussBay = createDryDockTrussBay({ assetLoader, parentDeckMat: gantryDeckMat });
  group.add(trussBay.group);

  // 2 Gliding Sculpted Pelagic Mantas (real manta_drone GLB in sunlit open ocean behind dry-dock!)
  const titleMantas = [];
  let mantaFetchRequested = false;
  const MANTA_CFGS = [
    { x0: -2.0, y0: 4.3, z0: 7.4, rx: 1.5, rz: 0.9, spd: 0.34, scale: 0.96, phase: 0.4 },
    { x0: 3.1, y0: 4.7, z0: 8.6, rx: 1.6, rz: 1.0, spd: 0.28, scale: 0.82, phase: 2.5 },
  ];
  function ensureTitleMantas() {
    if (titleMantas.length >= MANTA_CFGS.length) return;
    if (!assetLoader?.modelCache?.has('manta_drone')) {
      if (!mantaFetchRequested && typeof assetLoader?.ensureModelLoaded === 'function') {
        mantaFetchRequested = true;
        assetLoader.ensureModelLoaded('manta_drone').catch(() => {});
      }
      return;
    }
    for (let i = titleMantas.length; i < MANTA_CFGS.length; i++) {
      const inst = assetLoader.instantiateModel('manta_drone', { isActor: true, applyUnderwater: true });
      if (!inst?.root) break;
      const cfg = MANTA_CFGS[i];
      inst.root.scale.setScalar(cfg.scale);
      inst.root.position.set(cfg.x0, cfg.y0, cfg.z0);
      inst.root.rotation.y = Math.PI * 0.72;
      inst.root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false; o.receiveShadow = false;
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) { if (m.emissiveIntensity > 0.3) m.emissiveIntensity = 0.22; }
        }
      });
      group.add(inst.root);
      titleMantas.push({ root: inst.root, cfg });
    }
  }

  // Constant-pool studio lights (visible=true always; modulate intensity only -> zero recompiles!):
  // Warm 3200K key carves weathered steel chest armor & yellow hazard stripes; cool 11000K rim separates silhouette.
  const warmRimSpot = new THREE.SpotLight('#ffcb7d', 0.0, 44.0, Math.PI * 0.32, 0.72, 1.15);
  warmRimSpot.name = 'Ironreef_V3TitleWarmRimSpot';
  warmRimSpot.position.set(-5.2, -19.2, -5.4);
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
  ensureTitleMantas();
  const unsubModel = assetLoader?.onModelLoaded?.(() => { hydrateAllAvailable(); ensureTitleMantas(); }) || null;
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

  function update({ inTitleMode = false, hangarInspect = false, uiScreen = 'TITLE', elapsedSec = 0, heroWorldPos = null, seabedY = -26.8, seed = 1337 } = {}) {
    const showStage = Boolean(inTitleMode || hangarInspect);
    if (!showStage) { if (group.visible || warmRimSpot.intensity > 0 || canyonCrownLight.intensity > 0) setVisible(false); return; }
    if (!group.visible) setVisible(true);
    hydrateAllAvailable();
    ensureTitleMantas();
    for (let i = 0; i < titleMantas.length; i++) {
      const m = titleMantas[i], c = m.cfg, a = elapsedSec * c.spd + c.phase;
      m.root.visible = !hangarInspect;
      m.root.position.set(c.x0 + Math.sin(a) * c.rx, c.y0 + Math.sin(a * 1.4) * 0.45, c.z0 + Math.cos(a) * c.rz);
      m.root.rotation.set(Math.sin(a * 1.4) * 0.08, Math.atan2(Math.cos(a) * c.rx, -Math.sin(a) * c.rz), Math.sin(a) * 0.16);
    }

    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const hx = Array.isArray(heroWorldPos) ? heroWorldPos[0] : (heroWorldPos?.x ?? 0);
    const hy = Array.isArray(heroWorldPos) ? heroWorldPos[1] : (heroWorldPos?.y ?? seabedY);
    const hz = Array.isArray(heroWorldPos) ? heroWorldPos[2] : (heroWorldPos?.z ?? 0);
    const midWaterDock = Boolean(hangarInspect && !inTitleMode && hy > seabedY + 2.2);
    const stageBaseY = midWaterDock ? (hy - 0.46) : seabedY;
    const gx = hx - ox, gy = stageBaseY - oy, gz = hz - oz;
    group.position.set(gx, gy, gz);
    // Ground canyon props & kelp to seabed; hide terrain-bound props when staging a mid-water Hangar dock
    propsGroup.visible = !midWaterDock;
    kelpMesh.visible = !midWaterDock;
    if (!midWaterDock) {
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
    }
    warmRimSpot.position.set(gx - 6.8, gy + 7.6, gz - 3.4);
    warmRimSpot.target.position.set(gx, gy + 2.4, gz);
    warmRimSpot.target.updateMatrixWorld();
    warmRimSpot.intensity = hangarInspect ? 34.0 : 32.0;
    canyonCrownLight.position.set(gx + 4.8, gy + 8.4, gz + 6.0);
    canyonCrownLight.intensity = hangarInspect ? 16.0 : 9.0;

    const screen = hangarInspect ? 'MECH_BAY' : String(uiScreen || 'TITLE').toUpperCase();
    kelpMesh.count = KELP_PLACEMENTS.length;

    for (let i = 0; i < raySlots.length; i++) {
      const rs = raySlots[i];
      rs.mesh.visible = !hangarInspect;
      rs.mesh.position.x = rs.cfg.x + Math.sin(elapsedSec * 0.22 + rs.cfg.phase) * 0.85;
      rs.mat.uniforms.uOpacity.value = screen === 'MECH_BAY' ? 0.04 : 0.09;
    }

    dockHalo.setColor(screen === 'MECH_BAY' ? '#f59e0b' : screen === 'ONLINE' ? '#34d399' : '#22d3ee');
    dockHalo.setOpacity(screen === 'MECH_BAY' ? 0.14 : screen === 'ONLINE' ? 0.12 : 0.07);
    dockHalo.setRadius(screen === 'ONLINE' ? 5.2 : 3.45);
    trussBay?.update?.(elapsedSec, hangarInspect);
  }

  function dispose() {
    if (unsubModel) unsubModel(); if (unsubTex) unsubTex();
    for (let i = 0; i < titleMantas.length; i++) {
      titleMantas[i].root.traverse?.((o) => {
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const m of ms) if (m?.userData?.isClonedInstance) try { m.dispose(); } catch (_) {}
      });
    }
    trussBay?.dispose?.();
    kelpGeo.dispose(); kelpMat.dispose(); rayGeo.dispose(); dockHalo.dispose(); deckPoolGeo.dispose(); deckPoolMat.dispose();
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
