// Ironreef v13.0: 3D Volumetric Rarity Loot Beams, Spinning Relic Crystals,
// Pickup Burst Rings & Height-Faded Multiplicative Boot Contact Shadow Decal.
// Zero per-frame heap allocations, strictly NaN-safe GLSL, excludeFromGtao = true.

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

const MAX_LOOT_SLOTS = 24;
const _tmpCol = new THREE.Color();

export function createV13LootAndGroundingVfx(scene) {
  const root = new THREE.Group();
  root.name = 'Ironreef_V13LootAndGrounding';
  root.userData.isVFX = true;
  scene.add(root);

  // 1. Height-Faded Multiplicative Oval Boot Contact Shadow Decal (eliminates floating-feet gap!)
  const shadowGeo = new THREE.PlaneGeometry(3.4, 3.4);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uAlpha: { value: 0.48 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uAlpha;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        p.x *= 0.88;
        float r = length(p);
        if (r >= 1.0) discard;
        float g = exp(-(r * r) / (2.0 * 0.40 * 0.40));
        float taper = 1.0 - smoothstep(0.45, 1.0, r);
        gl_FragColor = vec4(0.015, 0.035, 0.06, clamp(g * taper * uAlpha, 0.0, 0.62));
      }
    `,
  });
  shadowMat.userData = { excludeFromGtao: true };
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.name = 'Ironreef_V13BootContactShadow';
  contactShadow.userData.isVFX = true;
  contactShadow.userData.excludeFromGtao = true;
  contactShadow.renderOrder = 2;
  contactShadow.visible = false;
  root.add(contactShadow);

  // 2. Pooled 3D Rarity Loot Crystals + Subtle 2.1m Crystalline Shimmer (zero tall salmon-pink cones!)
  const crystalGeo = new THREE.OctahedronGeometry(0.46, 0);
  const beamGeo = new THREE.CylinderGeometry(0.03, 0.20, 2.1, 10, 1, true);
  beamGeo.translate(0, 1.05, 0);
  const haloGeo = new THREE.TorusGeometry(0.74, 0.038, 6, 20);
  haloGeo.rotateX(Math.PI * 0.5);

  const beamVS = `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`;
  const beamFS = `uniform vec3 uColor; uniform float uTime; uniform float uIntensity; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float rim = pow(max(0.0001, ndv), 3.6); float vert = pow(max(0.0001, 1.0 - vUv.y), 2.6) * smoothstep(0.0, 0.16, vUv.y); float shimmer = 0.78 + 0.22 * sin(uTime * 3.8 - vUv.y * 8.0); float a = clamp(rim * vert * shimmer * 0.13, 0.0, 0.15); if (a < 0.006) discard; gl_FragColor = vec4(uColor * (0.82 * uIntensity), a); }`;

  const slots = [];
  for (let i = 0; i < MAX_LOOT_SLOTS; i++) {
    const grp = new THREE.Group();
    grp.visible = false;
    grp.userData.isVFX = true;
    const cMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 1.35,
      roughness: 0.18, metalness: 0.25,
    });
    const bMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color('#22d3ee') }, uTime: { value: 0 }, uIntensity: { value: 1.0 } },
      vertexShader: beamVS, fragmentShader: beamFS,
    });
    bMat.userData = { excludeFromGtao: true };
    const hMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    hMat.userData = { excludeFromGtao: true };

    const crystal = new THREE.Mesh(crystalGeo, cMat);
    crystal.userData.isVFX = true;
    crystal.userData.excludeFromGtao = true;
    const beam = new THREE.Mesh(beamGeo, bMat);
    beam.userData.isVFX = true;
    beam.userData.excludeFromGtao = true;
    const halo = new THREE.Mesh(haloGeo, hMat);
    halo.userData.isVFX = true;
    halo.userData.excludeFromGtao = true;
    grp.add(crystal, beam, halo);
    root.add(grp);
    slots.push({ grp, crystal, beam, halo, cMat, bMat, hMat });
  }

  // 3. Pickup Celebration Shockwave Ring
  const burstGeo = new THREE.TorusGeometry(1.1, 0.09, 8, 28);
  burstGeo.rotateX(Math.PI * 0.5);
  const burstMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  burstMat.userData = { excludeFromGtao: true };
  const burstMesh = new THREE.Mesh(burstGeo, burstMat);
  burstMesh.visible = false;
  burstMesh.userData.isVFX = true;
  burstMesh.userData.excludeFromGtao = true;
  root.add(burstMesh);
  let burstAge = 1.0;

  function triggerPickupBurst(worldPos, colorHex = '#F59E0B', floatingOrigin = null, seed = 1337) {
    if (!Array.isArray(worldPos)) return;
    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;
    const gy = sampleSeabedHeight(worldPos[0], worldPos[2], seed);
    burstMesh.position.set(worldPos[0] - ox, gy + 0.16 - oy, worldPos[2] - oz);
    burstMat.color.set(colorHex || '#F59E0B');
    burstAge = 0;
    burstMesh.visible = true;
  }

  function update({
    dt = 0.016, elapsedSec = 0, player = null, floatingOrigin = null,
    lootDrops = [], inTitleMode = false, hangarInspect = false, seed = 1337,
  } = {}) {
    const ox = floatingOrigin?.originX || 0, oy = floatingOrigin?.originY || 0, oz = floatingOrigin?.originZ || 0;

    // Update boot contact shadow cleanly on seabed OR on Dry-Dock steel turntable!
    if (player?.pos && player.alive !== false) {
      const px = player.pos[0], py = player.pos[1], pz = player.pos[2];
      const gy = sampleSeabedHeight(px, pz, seed);
      if (inTitleMode || hangarInspect) {
        const dockTopY = (hangarInspect && !inTitleMode && py > gy + 2.2) ? (py + 0.04) : (gy + 0.485);
        contactShadow.position.set(px - ox, dockTopY - oy, pz - oz);
        contactShadow.scale.set(1.05, 1.0, 1.05);
        shadowMat.uniforms.uAlpha.value = 0.56;
        contactShadow.visible = true;
      } else {
        const clearance = py - gy;
        if (clearance >= -0.6 && clearance <= 3.2) {
          const fade = Math.max(0, Math.min(1, 1.0 - Math.max(0, clearance) / 3.2));
          contactShadow.position.set(px - ox, gy + 0.09 - oy, pz - oz);
          contactShadow.scale.setScalar(0.85 + Math.max(0, clearance) * 0.25);
          shadowMat.uniforms.uAlpha.value = 0.52 * fade * fade;
          contactShadow.visible = fade > 0.02;
        } else {
          contactShadow.visible = false;
        }
      }
    } else {
      contactShadow.visible = false;
    }

    // Update 3D volumetric rarity loot drops
    const showDrops = !inTitleMode && !hangarInspect && Array.isArray(lootDrops);
    const n = showDrops ? Math.min(MAX_LOOT_SLOTS, lootDrops.length) : 0;
    for (let i = 0; i < MAX_LOOT_SLOTS; i++) {
      const sl = slots[i];
      if (i >= n) { sl.grp.visible = false; continue; }
      const d = lootDrops[i];
      if (!d || d.collected || !Array.isArray(d.pos)) { sl.grp.visible = false; continue; }
      sl.grp.visible = true;
      const bob = Math.sin(elapsedSec * 3.2 + i * 1.4) * 0.28;
      sl.grp.position.set(d.pos[0] - ox, d.pos[1] + bob - oy, d.pos[2] - oz);
      sl.crystal.rotation.y = elapsedSec * 2.4 + i;
      sl.crystal.rotation.x = Math.sin(elapsedSec * 1.6 + i) * 0.35;
      sl.halo.rotation.z = elapsedSec * 1.8;
      const isHigh = d.rarityId === 'mythic' || d.rarityId === 'sovereign';
      sl.beam.scale.set(isHigh ? 1.4 : 1.0, isHigh ? 1.55 : d.rarityId === 'abyssal' ? 1.2 : 0.85, isHigh ? 1.4 : 1.0);
      _tmpCol.set(d.colorHex || '#22d3ee');
      sl.cMat.color.copy(_tmpCol);
      sl.cMat.emissive.copy(_tmpCol);
      sl.bMat.uniforms.uColor.value.copy(_tmpCol);
      sl.bMat.uniforms.uTime.value = elapsedSec;
      sl.bMat.uniforms.uIntensity.value = isHigh ? 1.45 : 1.0;
      sl.hMat.color.copy(_tmpCol);
    }

    // Step pickup celebration burst (grounded seabed ripple, never slicing across mech thighs!)
    if (burstAge < 0.55) {
      burstAge += Math.min(0.05, Math.max(0, dt));
      const t01 = Math.min(1, burstAge / 0.55);
      burstMesh.scale.setScalar(0.85 + t01 * 1.65);
      burstMat.opacity = (1.0 - t01) * 0.42;
      if (t01 >= 1) burstMesh.visible = false;
    }
  }

  function onOriginShift(dx, dy, dz) {
    if (burstMesh.visible) { burstMesh.position.x -= dx; burstMesh.position.y -= dy; burstMesh.position.z -= dz; }
  }
  function reset() {
    burstAge = 1.0; burstMesh.visible = false; contactShadow.visible = false;
    for (let i = 0; i < slots.length; i++) slots[i].grp.visible = false;
  }
  function dispose() {
    scene.remove(root);
    shadowGeo.dispose(); shadowMat.dispose();
    crystalGeo.dispose(); beamGeo.dispose(); haloGeo.dispose();
    burstGeo.dispose(); burstMat.dispose();
    for (let i = 0; i < slots.length; i++) {
      slots[i].cMat.dispose(); slots[i].bMat.dispose(); slots[i].hMat.dispose();
    }
  }

  return { root, triggerPickupBurst, update, onOriginShift, reset, dispose };
}
