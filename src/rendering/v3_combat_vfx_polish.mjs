// Ironreef v3.0: Soft-Edge Fresnel Volumetric Ground Projections, Diegetic Chassis Stagger Arcs,
// Cursed Relic Glowing Carrier Orbitals & Depth-Tier Elite Mutator Crests.
// Zero flat ground-ring discs, zero untextured solid primitives, zero per-frame allocations.

let THREE = null;
try { THREE = await import('three'); } catch (_) { THREE = null; }

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const FRESNEL_FIELD_VS = /* glsl */ `
  varying vec2 vUv; varying vec3 vViewNrm; varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vec3 vn = normalMatrix * normal;
    vViewNrm = vn / max(length(vn), 0.0001);
    vViewDir = (-mvPos.xyz) / max(length(mvPos.xyz), 0.0001);
    gl_Position = projectionMatrix * mvPos;
  }`;

const FRESNEL_FIELD_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity;
  uniform float uPulseSpeed; uniform float uDashFreq; uniform float uRingRadius; uniform float uRingWidth;
  varying vec2 vUv; varying vec3 vViewNrm; varying vec3 vViewDir;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float ndotv = clamp(abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001))), 0.0, 1.0);
    float viewSoft = 0.38 + 0.62 * pow(max(ndotv, 0.0001), 0.55);
    float dBand = (r - uRingRadius) / max(uRingWidth * 0.82, 0.018);
    float band = exp(-(dBand * dBand));
    float dHalo = (r - uRingRadius * 0.56) / max(uRingWidth * 2.1, 0.05);
    float innerHalo = exp(-(dHalo * dHalo)) * 0.06;
    float fillDisk = (1.0 - smoothstep(uRingRadius - 0.04, uRingRadius + 0.02, r)) * 0.16;
    float radialFade = (1.0 - smoothstep(0.88, 1.0, r)) * smoothstep(0.04, 0.24, r);
    float tick = 0.72 + 0.28 * smoothstep(-0.25, 0.45, sin(atan(p.y, p.x) * uDashFreq - uTime * uPulseSpeed));
    float breath = 0.88 + 0.12 * sin(uTime * (uPulseSpeed * 1.15) - r * 5.0);
    float alpha = clamp((band * tick * 0.95 + (innerHalo + fillDisk) * 0.85) * radialFade * viewSoft * breath * uOpacity, 0.0, 0.76);
    if (alpha < 0.006) discard;
    vec3 hdrCol = mix(uColor * 1.28, vec3(0.95, 0.99, 1.0), band * 0.32);
    gl_FragColor = vec4(clamp(max(hdrCol, vec3(0.0)), vec3(0.0), vec3(4.2)), alpha);
  }`;

const ARC_SPARK_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uInnerColor; uniform vec3 uOuterColor; uniform float uIntensity; uniform float uPhase;
  varying vec2 vUv;
  void main() {
    if (uIntensity < 0.01) discard;
    float endFade = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
    float boltY = 0.5 + 0.12 * sin(vUv.x * 26.0 - uTime * 22.0 + uPhase) * cos(vUv.x * 11.0 + uTime * 13.0);
    float dBolt = (vUv.y - boltY) / 0.045;
    float core = exp(-(dBolt * dBolt));
    float crackle = smoothstep(0.32, 0.92, 0.5 + 0.5 * sin(vUv.x * 19.0 + uTime * 18.0 + uPhase));
    float alpha = clamp(core * endFade * (0.45 + 0.55 * crackle) * 0.30 * uIntensity, 0.0, 0.30);
    if (alpha < 0.008) discard;
    vec3 col = mix(uOuterColor, uInnerColor, core * 0.78) * (1.15 + crackle * 0.95) * uIntensity;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), alpha);
  }`;

const ORB_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
    float core = exp(-r * r * 9.0);
    float dOrb = (r - 0.56) / 0.16;
    float halo = exp(-(dOrb * dOrb)) * 0.55;
    float a = clamp((core + halo) * (1.0 - smoothstep(0.82, 1.0, r)) * uOpacity * (0.84 + 0.16 * sin(uTime * 6.5)), 0.0, 0.92);
    if (a < 0.008) discard;
    vec3 col = mix(uColor * 1.4, vec3(1.0, 0.98, 0.92), core * 0.65);
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.8)), a);
  }`;

const CREST_FS = /* glsl */ `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float dCa = abs(p.y - (0.35 - abs(p.x) * 0.72)) / 0.11;
    float cA = exp(-(dCa * dCa));
    float dCb = abs(p.y + 0.18 - (0.35 - abs(p.x) * 0.72)) / 0.10;
    float cB = exp(-(dCb * dCb)) * 0.72;
    float clip = (1.0 - smoothstep(0.62, 0.92, abs(p.x))) * (1.0 - smoothstep(0.74, 0.98, abs(p.y)));
    float a = clamp((cA + cB) * clip * uOpacity * (0.78 + 0.22 * sin(uTime * 7.2)), 0.0, 0.88);
    if (a < 0.008) discard;
    vec3 col = mix(uColor * 1.35, vec3(1.0, 0.99, 0.92), cA * 0.45);
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), a);
  }`;

/** Soft-edge Fresnel volumetric projection field replacing flat ground-ring discs. */
export function createSoftFresnelFieldMesh(
  radius = 2.4,
  colorHex = '#22d3ee',
  sharedUniforms = null,
  { opacity = 0.56, pulseSpeed = 2.6, dashFreq = 8.0, ringRadius = 0.80, ringWidth = 0.085 } = {}
) {
  if (!THREE) return null;
  const r = Math.max(0.25, Number(radius) || 2.4);
  const geometry = new THREE.PlaneGeometry(r * 2.0, r * 2.0, 1, 1);
  geometry.rotateX(-Math.PI * 0.5);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: sharedUniforms?.uTime || { value: 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uPulseSpeed: { value: pulseSpeed },
      uDashFreq: { value: dashFreq },
      uRingRadius: { value: ringRadius },
      uRingWidth: { value: ringWidth },
    },
    vertexShader: FRESNEL_FIELD_VS,
    fragmentShader: FRESNEL_FIELD_FS,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.isVFX = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh, material, geometry,
    setColor(hex) { material.uniforms.uColor.value.set(hex); },
    setOpacity(a) { material.uniforms.uOpacity.value = Math.max(0, Math.min(1, Number(a) || 0)); },
    setRadius(nextR) { const s = Math.max(0.1, (Number(nextR) || r) / r); mesh.scale.set(s, 1.0, s); },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

function buildCurvedArcRibbonGeo(radius, arcSpanRad, bandHeight, segs = 14) {
  const pos = new Float32Array((segs + 1) * 6);
  const uv = new Float32Array((segs + 1) * 4);
  const idx = new Uint16Array(segs * 6);
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const a = (u - 0.5) * arcSpanRad;
    const hh = bandHeight * (0.35 + 0.65 * Math.sin(u * Math.PI));
    const cx = Math.cos(a) * radius;
    const cz = Math.sin(a) * radius;
    pos[i * 6] = cx; pos[i * 6 + 1] = -hh; pos[i * 6 + 2] = cz;
    pos[i * 6 + 3] = cx; pos[i * 6 + 4] = hh; pos[i * 6 + 5] = cz;
    uv[i * 4] = u; uv[i * 4 + 1] = 0; uv[i * 4 + 2] = u; uv[i * 4 + 3] = 1;
  }
  for (let i = 0, p = 0; i < segs; i++) {
    const a = i * 2;
    idx[p++] = a; idx[p++] = a + 1; idx[p++] = a + 2;
    idx[p++] = a + 1; idx[p++] = a + 3; idx[p++] = a + 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Sleek Fresnel volumetric projection + crackling chassis stagger arcs replacing leg ribbon hoops. */
export function createDiegeticStaggerSparks(radius = 2.0, height = 4.6, sharedUniforms = null, { mode = 'overdrive' } = {}) {
  if (!THREE) return null;
  const isStagger = mode === 'stagger';
  const r = Math.max(0.95, Number(radius) || 2.0);
  const h = Math.max(2.0, Number(height) || 4.6);
  const group = new THREE.Group();
  group.userData.isVFX = true;

  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const baseProjection = createSoftFresnelFieldMesh(r * 1.02, isStagger ? '#f97316' : '#22d3ee', sharedUniforms, {
    opacity: 0.0, pulseSpeed: 3.4, dashFreq: 10.0, ringRadius: 0.84, ringWidth: 0.065,
  });
  baseProjection.mesh.position.y = 0.16;
  group.add(baseProjection.mesh);

  const arcGeo = buildCurvedArcRibbonGeo(r * 0.88, Math.PI * 0.36, Math.min(0.16, h * 0.034), 14);
  const arcConfigs = [
    { y: h * 0.54, rotY: 0.35, tiltZ: 0.32, phase: 0.0 },
    { y: h * 0.66, rotY: Math.PI * 0.85, tiltZ: -0.28, phase: 2.1 },
    { y: h * 0.42, rotY: -Math.PI * 0.62, tiltZ: 0.22, phase: 4.3 },
  ];
  const arcMats = [];
  const arcMeshes = [];
  for (let i = 0; i < arcConfigs.length; i++) {
    const cfg = arcConfigs[i];
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: {
        uTime, uInnerColor: { value: new THREE.Color(isStagger ? 0xfef08a : 0xe0f2fe) },
        uOuterColor: { value: new THREE.Color(isStagger ? 0xf97316 : 0x22d3ee) },
        uIntensity: { value: 0.0 }, uPhase: { value: cfg.phase },
      },
      vertexShader: QUAD_VS, fragmentShader: ARC_SPARK_FS,
    });
    const mesh = new THREE.Mesh(arcGeo, mat);
    mesh.position.y = cfg.y;
    mesh.rotation.set(0, cfg.rotY, cfg.tiltZ);
    mesh.userData.isVFX = true;
    group.add(mesh);
    arcMats.push(mat);
    arcMeshes.push(mesh);
  }
  group.visible = false;

  let targetActive = false;
  let curIntensity = 0.0;
  return {
    group,
    setActive(v) { targetActive = Boolean(v); if (targetActive) group.visible = true; },
    setColors(innerHex, outerHex) {
      baseProjection.setColor(outerHex);
      for (let i = 0; i < arcMats.length; i++) {
        arcMats[i].uniforms.uInnerColor.value.set(innerHex);
        arcMats[i].uniforms.uOuterColor.value.set(outerHex);
      }
    },
    update(dt = 0.016, elapsedSec = 0) {
      curIntensity += ((targetActive ? 1.0 : 0.0) - curIntensity) * Math.min(1.0, (dt || 0.016) * 9.0);
      baseProjection.setOpacity(curIntensity * 0.10);
      for (let i = 0; i < arcMats.length; i++) {
        arcMats[i].uniforms.uIntensity.value = curIntensity;
        arcMeshes[i].rotation.y = arcConfigs[i].rotY + elapsedSec * (i % 2 === 0 ? 1.85 : -1.55);
      }
      group.visible = curIntensity > 0.015;
    },
    dispose() {
      baseProjection.dispose(); arcGeo.dispose();
      for (let i = 0; i < arcMats.length; i++) arcMats[i].dispose();
    },
  };
}

/** Pooled glowing Cursed Relic carrier orbital rig (3 orbiting soft-Fresnel energy orbs above dorsal chassis). */
export function createCursedRelicOrbitalRig(sharedUniforms = null) {
  if (!THREE) return null;
  const group = new THREE.Group();
  group.userData.isVFX = true;
  const geo = new THREE.PlaneGeometry(0.95, 0.95, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: sharedUniforms?.uTime || { value: 0.0 }, uColor: { value: new THREE.Color('#f59e0b') }, uOpacity: { value: 0.85 } },
    vertexShader: QUAD_VS, fragmentShader: ORB_FS,
  });
  const orbs = Array.from({ length: 3 }, () => { const m = new THREE.Mesh(geo, mat); m.userData.isVFX = true; group.add(m); return m; });
  group.visible = false;
  return {
    group,
    sync(scenePos, curseStacks, colorHex, elapsedSec, cameraPos) {
      const stacks = Math.max(0, Math.min(3, Math.ceil(Number(curseStacks) || 0)));
      if (stacks <= 0 || !scenePos) { group.visible = false; return; }
      group.visible = true;
      group.position.set(scenePos.x, scenePos.y + 3.45, scenePos.z);
      mat.uniforms.uColor.value.set(colorHex || '#f59e0b');
      mat.uniforms.uOpacity.value = 0.68 + Math.min(0.24, stacks * 0.08);
      for (let i = 0; i < orbs.length; i++) {
        orbs[i].visible = i < stacks;
        if (i >= stacks) continue;
        const ang = elapsedSec * 2.3 + (i * Math.PI * 2) / stacks;
        orbs[i].position.set(Math.cos(ang) * 1.45, Math.sin(elapsedSec * 3.1 + i * 1.7) * 0.28, Math.sin(ang) * 1.45);
        if (cameraPos) orbs[i].lookAt(cameraPos);
      }
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

/** Pooled soft-shader Depth-Tier Elite mutator crest floating above mutated Elites. */
export function createEliteMutatorCrestRig(sharedUniforms = null) {
  if (!THREE) return null;
  const geo = new THREE.PlaneGeometry(2.1, 1.35, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: sharedUniforms?.uTime || { value: 0.0 }, uColor: { value: new THREE.Color('#fbbf24') }, uOpacity: { value: 0.84 } },
    vertexShader: QUAD_VS, fragmentShader: CREST_FS,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.isVFX = true;
  mesh.visible = false;
  return {
    mesh,
    sync(scenePos, yOffset, colorHex, cameraPos) {
      if (!scenePos) { mesh.visible = false; return; }
      mesh.visible = true;
      mesh.position.set(scenePos.x, scenePos.y + yOffset, scenePos.z);
      mat.uniforms.uColor.value.set(colorHex || '#fbbf24');
      if (cameraPos) mesh.lookAt(cameraPos);
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
