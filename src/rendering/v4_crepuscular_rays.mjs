// Ironreef v4.0: Natural Fractured Wave-Caustic Crepuscular Sun Rays.
// Replaces bulky 120m cylinder columns with 14-18 crossed, fanned slender ray-sheet ribbons
// aligned along refracted uSunDir from Snell's window (y = 0), fractured by multi-octave
// domain-warped surface wave-caustic streaks, grazing Fresnel fade, camera-proximity fade,
// and Beer-Lambert depth attenuation (0..125m). Zero per-frame allocations.

import * as THREE from 'three';

const _sunDir = new THREE.Vector3();
const _rayDown = new THREE.Vector3();
const _downAxis = new THREE.Vector3(0, -1, 0);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _sunQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _finalQuat = new THREE.Quaternion();

const TIER_SHEET_RATIOS = Object.freeze({ ultra: 1.0, high: 0.88, auto: 0.88, balanced: 0.62 });

const wrapCentered = (d, span) => ((((d + span * 0.5) % span) + span) % span) - span * 0.5;

function createCrossedRayRibbonGeometry({ topWidth = 17.5, bottomWidth = 35.0, lengthM = 128.0, segsX = 4, segsY = 6 } = {}) {
  const planes = [0, 1.18]; // ~68 deg crossed dihedral curtains eliminate cylindrical silhouette
  const cols = segsX + 1;
  const rows = segsY + 1;
  const perPlane = cols * rows;
  const pos = new Float32Array(perPlane * planes.length * 3);
  const nrm = new Float32Array(perPlane * planes.length * 3);
  const uvs = new Float32Array(perPlane * planes.length * 2);
  const indices = [];

  for (let p = 0; p < planes.length; p++) {
    const ca = Math.cos(planes[p]);
    const sa = Math.sin(planes[p]);
    const sign = p === 0 ? 1.0 : -1.0;
    const base = p * perPlane;
    for (let iy = 0; iy < rows; iy++) {
      const v = iy / segsY;
      const y = -v * lengthM;
      const halfW = (topWidth + (bottomWidth - topWidth) * Math.pow(v, 0.92)) * 0.5;
      const bow = 1.45 * (0.35 + 0.65 * v) * sign;
      for (let ix = 0; ix < cols; ix++) {
        const u = ix / segsX;
        const s = u * 2.0 - 1.0;
        const lx = s * halfW;
        const lz = (1.0 - s * s) * bow;
        const nxL = 2.0 * s * bow;
        const nzL = halfW;
        const nLen = Math.hypot(nxL, nzL) || 1.0;
        const idx = base + iy * cols + ix;
        pos[idx * 3] = lx * ca - lz * sa;
        pos[idx * 3 + 1] = y;
        pos[idx * 3 + 2] = lx * sa + lz * ca;
        nrm[idx * 3] = (nxL * ca - nzL * sa) / nLen;
        nrm[idx * 3 + 1] = 0.0;
        nrm[idx * 3 + 2] = (nxL * sa + nzL * ca) / nLen;
        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;
      }
    }
    for (let iy = 0; iy < segsY; iy++) {
      for (let ix = 0; ix < segsX; ix++) {
        const a = base + iy * cols + ix;
        indices.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

const CREPUSCULAR_VS = /* glsl */ `
  uniform vec3 uOriginOffset;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vViewNrm;
  varying vec3 vViewDir;
  varying float vCamDist;
  void main() {
    vUv = uv;
    vec4 sPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = sPos.xyz + uOriginOffset;
    vec4 mv = viewMatrix * sPos;
    vCamDist = length(mv.xyz);
    vec3 vn = normalMatrix * normal;
    vViewNrm = vn / max(length(vn), 0.0001);
    vViewDir = (-mv.xyz) / max(vCamDist, 0.0001);
    gl_Position = projectionMatrix * mv;
  }
`;

const CREPUSCULAR_FS = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uWaterColor;
  uniform vec3 uCameraWorldPos;
  uniform float uEnableGodRays;
  uniform float uOpacity;
  uniform float uIntensityMult;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vViewNrm;
  varying vec3 vViewDir;
  varying float vCamDist;

  float sampleWaveCausticStreaks(vec2 p, float t, float sheetU) {
    vec2 w1 = vec2(sin(p.y * 0.16 + t * 0.72) + cos(p.x * 0.11 - t * 0.54),
                   cos(p.x * 0.15 - t * 0.64) + sin(p.y * 0.13 + t * 0.48)) * 1.45;
    vec2 q = p + w1;
    vec2 w2 = vec2(sin(q.x * 0.34 - q.y * 0.27 + t * 1.08), cos(q.y * 0.31 + q.x * 0.25 - t * 0.94)) * 0.62;
    vec2 s = q + w2;
    float r1 = 0.5 + 0.5 * sin(s.x * 0.24 + s.y * 0.14 + t * 0.36);
    float r2 = 0.5 + 0.5 * cos(s.x * 0.42 - s.y * 0.28 - t * 0.54);
    float r3 = 0.5 + 0.5 * sin((s.x + s.y) * 0.58 + sheetU * 4.5 + t * 0.65);
    return clamp(pow(max(0.0001, clamp(r1, 0.0001, 1.0)), 1.35) * 0.52 + pow(max(0.0001, clamp(r2, 0.0001, 1.0)), 1.65) * 0.34
               + pow(max(0.0001, clamp(r3, 0.0001, 1.0)), 2.0) * 0.18, 0.0, 1.05);
  }

  void main() {
    if (uEnableGodRays < 0.5 || uOpacity < 0.002) discard;
    float ndotv = abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001)));
    float fresnelFade = pow(max(0.0001, clamp(ndotv, 0.0001, 1.0)), 1.95);
    float edgeX = smoothstep(0.0, 0.28, vUv.x) * (1.0 - smoothstep(0.72, 1.0, vUv.x));
    float axialFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.42, 0.96, vUv.y));
    // Broad player-exclusion fade so shafts never paint milky glare or ruler lines over the mech
    float nearFade = smoothstep(12.0, 28.0, vCamDist);
    float farWrapFade = 1.0 - smoothstep(56.0, 96.0, length(vWorldPos.xz - uCameraWorldPos.xz));
    vec3 fragDirW = (vWorldPos - uCameraWorldPos) / max(length(vWorldPos - uCameraWorldPos), 0.0001);
    float zenithSoften = 1.0 - 0.38 * smoothstep(0.55, 0.92, fragDirW.y);

    vec3 sunD = uSunDir / max(length(uSunDir), 0.0001);
    float fragDepth = max(-vWorldPos.y, 0.0);
    vec2 surfXZ = vWorldPos.xz - sunD.xz * (vWorldPos.y / max(abs(sunD.y), 0.30)) * 0.88;
    float streaks = sampleWaveCausticStreaks(surfXZ * 0.62, uTime * 0.85, vUv.x);
    // Broad organic FBM caustic envelope (ZERO vertical sin(vUv.x*25.13) ruler stripes!)
    float fbmBroad = 0.52 + 0.28 * sin(surfXZ.x * 0.085 + surfXZ.y * 0.045 - uTime * 0.26)
                   + 0.20 * cos(surfXZ.x * 0.042 - surfXZ.y * 0.095 + uTime * 0.19);
    float beamPattern = streaks * clamp(fbmBroad, 0.22, 1.15);

    float depthFade = 1.0 - smoothstep(38.0, 128.0, fragDepth);
    vec3 bl = exp(-clamp(fragDepth, 0.0, 140.0) * vec3(0.036, 0.013, 0.0065));
    vec3 shallowCol = mix(uSunColor, vec3(0.56, 0.94, 0.98), 0.42);
    vec3 deepCol = mix(uWaterColor * 1.45, vec3(0.22, 0.78, 0.94), 0.52);
    vec3 col = mix(deepCol, shallowCol, clamp(bl.r * 0.6 + bl.g * 0.4, 0.0, 1.0));
    col *= (0.72 + 0.44 * beamPattern) * mix(vec3(0.45, 0.78, 0.92), vec3(1.06), bl.g);

    float alpha = clamp(fresnelFade * edgeX * axialFade * nearFade * farWrapFade * depthFade * zenithSoften * beamPattern * uOpacity * uIntensityMult, 0.0, 0.28);
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(2.8)), alpha);
  }
`;

export function createCrepuscularSunRays(sharedUniforms, { sheetCount = 16 } = {}) {
  const totalSheets = Math.max(14, Math.min(18, Math.floor(Number(sheetCount) || 16)));
  const wrapSpanM = 188.0;
  const group = new THREE.Group();
  group.name = 'Ironreef_GodRays';

  const geometry = createCrossedRayRibbonGeometry();
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: sharedUniforms?.uTime || { value: 0.0 },
      uOriginOffset: sharedUniforms?.uOriginOffset || { value: new THREE.Vector3() },
      uSunDir: sharedUniforms?.uSunDir || { value: new THREE.Vector3(0.32, 0.91, 0.26).normalize() },
      uSunColor: sharedUniforms?.uSunColor || { value: new THREE.Color('#fff6e0') },
      uWaterColor: sharedUniforms?.uWaterColor || { value: new THREE.Color('#0e9aa7') },
      uCameraWorldPos: sharedUniforms?.uCameraWorldPos || { value: new THREE.Vector3(0, -18, 0) },
      uEnableGodRays: sharedUniforms?.uEnableGodRays || { value: 1.0 },
      uOpacity: { value: 0.16 },
      uIntensityMult: { value: 1.0 },
    },
    vertexShader: CREPUSCULAR_VS,
    fragmentShader: CREPUSCULAR_FS,
  });

  const sheets = [];
  for (let i = 0; i < totalSheets; i++) {
    const goldenAng = i * 2.399963229728653;
    const rad = 11.0 + Math.sqrt((i + 0.5) / totalSheets) * (wrapSpanM * 0.45);
    const scaleX = 0.72 + ((i * 29 + 7) % 9) * 0.075;
    const scaleY = 0.86 + ((i * 19 + 3) % 7) * 0.045;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Ironreef_CrepuscularSheet_${i}`;
    mesh.userData.isVFX = true;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.scale.set(scaleX, scaleY, scaleX);
    group.add(mesh);
    sheets.push({
      mesh,
      worldBaseX: Math.cos(goldenAng) * rad,
      worldBaseZ: Math.sin(goldenAng) * rad,
      yaw: goldenAng + ((i % 3) - 1) * 0.26,
      phase: i * 1.37,
    });
  }

  let activeSheets = totalSheets;
  let intensityMult = 1.0;

  function setQualityTier(tier = 'auto') {
    const key = String(tier || 'auto').trim().toLowerCase();
    const ratio = TIER_SHEET_RATIOS[key] ?? TIER_SHEET_RATIOS.auto;
    activeSheets = Math.max(4, Math.min(totalSheets, Math.round(totalSheets * ratio)));
    for (let i = 0; i < sheets.length; i++) sheets[i].mesh.visible = i < activeSheets;
    return { tier: key, activeSheets };
  }

  function setIntensityMult(mult = 1.0) {
    intensityMult = THREE.MathUtils.clamp(Number(mult) || 1.0, 0.25, 2.0);
    material.uniforms.uIntensityMult.value = intensityMult;
    return intensityMult;
  }

  function update(elapsedSec, cameraScenePos, { depthM = null, causticStrength = null } = {}) {
    const enabled = (sharedUniforms?.uEnableGodRays?.value ?? 1.0) > 0.5;
    const ox = sharedUniforms?.uOriginOffset?.value?.x || 0;
    const oy = sharedUniforms?.uOriginOffset?.value?.y || 0;
    const oz = sharedUniforms?.uOriginOffset?.value?.z || 0;
    const cx = Array.isArray(cameraScenePos) ? cameraScenePos[0] : (cameraScenePos?.x ?? 0);
    const cy = Array.isArray(cameraScenePos) ? cameraScenePos[1] : (cameraScenePos?.y ?? -18);
    const cz = Array.isArray(cameraScenePos) ? cameraScenePos[2] : (cameraScenePos?.z ?? 0);
    const worldDepthM = depthM != null ? Math.max(0, depthM) : Math.max(0, -(cy + oy));
    const caustic = causticStrength != null ? causticStrength : (sharedUniforms?.uCausticStrength?.value ?? 1.0);

    const camDepthFade = 1.0 - THREE.MathUtils.smoothstep(worldDepthM, 36.0, 128.0);
    const baseOpacity = enabled ? 0.34 * camDepthFade * Math.min(1.30, Math.max(0.0, caustic)) : 0.0;
    group.visible = baseOpacity > 0.003 && activeSheets > 0;
    material.uniforms.uOpacity.value = baseOpacity;
    if (!group.visible) return;

    if (sharedUniforms?.uSunDir?.value) _sunDir.copy(sharedUniforms.uSunDir.value);
    else _sunDir.set(0.32, 0.91, 0.26);
    if (_sunDir.lengthSq() < 1e-6) _sunDir.set(0.32, 0.91, 0.26);
    _sunDir.normalize();
    // Slant shafts dramatically across 30-42 deg diagonal for cinematic depth separation
    _rayDown.set(-_sunDir.x * 1.18 - 0.32, -Math.max(0.52, Math.abs(_sunDir.y)), -_sunDir.z * 1.12 - 0.14).normalize();
    _sunQuat.setFromUnitVectors(_downAxis, _rayDown);

    const leadDist = Math.min(worldDepthM, 72.0) * 0.62;
    const focusX = cx + ox + _sunDir.x * leadDist;
    const focusZ = cz + oz + _sunDir.z * leadDist;

    for (let i = 0; i < sheets.length; i++) {
      const slot = sheets[i];
      const vis = i < activeSheets;
      slot.mesh.visible = vis;
      if (!vis) continue;
      const relX = wrapCentered(slot.worldBaseX + Math.sin(elapsedSec * 0.16 + slot.phase) * 2.2 - focusX, wrapSpanM);
      const relZ = wrapCentered(slot.worldBaseZ + Math.cos(elapsedSec * 0.14 + slot.phase) * 2.2 - focusZ, wrapSpanM);
      slot.mesh.position.set(focusX + relX - ox, -oy - 0.18, focusZ + relZ - oz);
      _yawQuat.setFromAxisAngle(_upAxis, slot.yaw);
      _finalQuat.copy(_sunQuat).multiply(_yawQuat);
      slot.mesh.quaternion.copy(_finalQuat);
    }
  }

  function dispose() {
    if (group.parent) group.parent.remove(group);
    geometry.dispose();
    material.dispose();
  }

  return { group, sheets, material, setQualityTier, setIntensityMult, update, dispose };
}
