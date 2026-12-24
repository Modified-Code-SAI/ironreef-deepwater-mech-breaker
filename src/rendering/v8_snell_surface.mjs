// Ironreef v8.0: Overhead Animated Snell's Window Ocean Surface Plane (Y = 0).
// Renders the 48.6-deg refracted sky circle, undulating Gerstner wave normal ripples,
// sun glitter sparkle, and total-internal-reflection deep-teal outer ceiling.
// Strictly NaN-safe GLSL; follows player XZ and fades smoothly by 120m depth.

import * as THREE from 'three';

const SNELL_VS = /* glsl */ `
  uniform float uTime;
  uniform vec3 uOriginOffset;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vec3 trueWp = wp.xyz + uOriginOffset;
    float w1 = sin(trueWp.x * 0.095 + uTime * 1.15) * 0.42;
    float w2 = cos(trueWp.z * 0.075 - uTime * 0.92 + trueWp.x * 0.04) * 0.34;
    float w3 = sin((trueWp.x + trueWp.z) * 0.16 + uTime * 1.65) * 0.16;
    wp.y += w1 + w2 + w3;
    vWorldPos = wp.xyz + uOriginOffset;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SNELL_FS = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCameraWorldPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uWaterColor;
  uniform float uCausticStrength;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  float snellWave(vec2 p, float t) {
    float a = sin(dot(p, vec2(0.19, 0.11)) + t * 1.35) * cos(dot(p, vec2(-0.14, 0.23)) - t * 1.12);
    float b = sin(dot(p, vec2(0.31, -0.27)) + t * 1.98) * 0.54;
    float c = cos(dot(p, vec2(-0.43, -0.37)) - t * 2.55) * 0.30;
    float d = sin(dot(p, vec2(0.71, -0.58)) + t * 3.15) * 0.16;
    float e = cos(dot(p, vec2(-0.92, 0.81)) - t * 3.85) * 0.09;
    return (a + b + c + d + e) * 0.56;
  }

  vec2 snellHash2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float snellVoronoiCell(vec2 p, float t) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float md1 = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = snellHash2(n + g);
        o = 0.5 + 0.42 * sin(t * 0.72 + 6.2831 * o);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md1) { md2 = md1; md1 = d; }
        else if (d < md2) { md2 = d; }
      }
    }
    float edge = sqrt(max(md2, 0.0001)) - sqrt(max(md1, 0.0001));
    return 1.0 - smoothstep(0.012, 0.24, edge);
  }

  float snellCausticWeb(vec2 p, float t) {
    mat2 rotA = mat2(0.836, -0.548, 0.548, 0.836);
    mat2 rotB = mat2(0.675, 0.738, -0.738, 0.675);
    vec2 warp = vec2(sin(dot(p, vec2(0.07, 0.05)) + t * 0.55), cos(dot(p, vec2(-0.06, 0.08)) - t * 0.48)) * 0.85;
    float c1 = snellVoronoiCell(rotA * (p * 0.052 + warp) + vec2(t * 0.08, -t * 0.06), t);
    vec2 pb = rotB * (p * 0.041 - warp * 0.65);
    float s1 = 0.5 + 0.5 * sin(pb.x * 3.1 + sin(pb.y * 2.4 - t * 0.7) * 1.4 + t * 0.55);
    float s2 = 0.5 + 0.5 * cos(pb.y * 2.7 - cos(pb.x * 2.2 + t * 0.6) * 1.3 - t * 0.42);
    float organic = pow(max(0.0001, s1 * s2), 0.85);
    float blended = clamp(c1 * 0.34 + organic * 0.66, 0.0, 1.0);
    return blended * blended * 0.78;
  }

  void main() {
    vec3 toSurf = vWorldPos - uCameraWorldPos;
    float dist = max(length(toSurf), 0.0001);
    vec3 dir = toSurf / dist;
    if (dir.y <= 0.02) discard;

    // 5-octave perturbed surface normal from Gerstner-like wave derivatives
    vec2 p = vWorldPos.xz;
    float eps = 0.48;
    float h0 = snellWave(p, uTime);
    float hx = snellWave(p + vec2(eps, 0.0), uTime);
    float hz = snellWave(p + vec2(0.0, eps), uTime);
    vec3 nrm = normalize(vec3((h0 - hx) * 1.45, -1.0, (h0 - hz) * 1.45));

    // Smooth horizon fade + luminous 48.6-deg Snell's Window sky disc
    float horizFade = smoothstep(0.02, 0.20, dir.y);
    float cosTheta = clamp(dot(dir, -nrm), 0.0, 1.0);
    float coneDist = clamp(dir.y * 1.22 + cosTheta * 0.20 - h0 * 0.04, 0.0, 1.0);
    float windowMask = smoothstep(0.24, 0.56, coneDist);

    vec3 sunD = normalize(uSunDir);
    float sunAlign = clamp(dot(dir, sunD), 0.0, 1.0);
    float sunDisc = pow(max(sunAlign, 0.0001), 24.0) * 1.95;
    float sunHalo = pow(max(sunAlign, 0.0001), 3.0) * 1.05;
    vec3 reflDir = reflect(-dir, nrm);
    float sparkle = pow(max(clamp(dot(reflDir, sunD), 0.0, 1.0), 0.0001), 42.0) * 2.15;
    float causticNet = snellCausticWeb(p + nrm.xz * 6.0, uTime);

    // Sparkling azure-turquoise sky core inside Snell's Window vs. rich sapphire-teal TIR water
    // Controlled HDR luminance avoids milky bloom washout across hero helmet near -2m surface!
    float nearSurfaceCalm = smoothstep(2.5, 14.0, max(-uCameraWorldPos.y, 0.0));
    float skyCap = mix(0.92, 1.38, nearSurfaceCalm);
    vec3 skyCol = mix(vec3(0.24, 0.78, 0.90), vec3(0.92, 0.96, 0.88), clamp(sunHalo * 0.50 + windowMask * 0.28, 0.0, 1.0)) * skyCap;
    skyCol += vec3(0.26, 0.48, 0.56) * causticNet + uSunColor * sparkle * (0.34 + 0.22 * nearSurfaceCalm);
    vec3 tirCol = mix(vec3(0.012, 0.12, 0.24), vec3(0.032, 0.26, 0.40), 0.35 + 0.48 * smoothstep(-0.4, 0.6, h0));
    tirCol += vec3(0.06, 0.32, 0.44) * causticNet * 0.62 + uSunColor * sparkle * 0.22;
    vec3 col = mix(tirCol, skyCol, windowMask) + uSunColor * (sunDisc * 0.65 + sunHalo * 0.26) * windowMask * (0.55 + 0.45 * nearSurfaceCalm);

    // Seamless edge, horizon & Beer-Lambert depth fade (zero sharp horizon seam!)
    float horizR = length(vWorldPos.xz - uCameraWorldPos.xz);
    float edgeFade = 1.0 - smoothstep(240.0, 460.0, horizR);
    float depthM = max(-uCameraWorldPos.y, 0.0);
    float depthVis = (1.0 - smoothstep(52.0, 136.0, depthM)) * clamp(0.55 + uCausticStrength * 0.65, 0.0, 1.15);
    float alpha = clamp(horizFade * edgeFade * depthVis * (0.48 + 0.38 * windowMask), 0.0, 0.88);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(1.62)), alpha);
  }
`;

export function createSnellWindowSurface(scene, sharedUniforms) {
  const geo = new THREE.PlaneGeometry(980, 980, 32, 32);
  geo.rotateX(Math.PI * 0.5);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: sharedUniforms?.uTime || { value: 0 },
      uOriginOffset: sharedUniforms?.uOriginOffset || { value: new THREE.Vector3() },
      uCameraWorldPos: sharedUniforms?.uCameraWorldPos || { value: new THREE.Vector3(0, -24, 0) },
      uSunDir: sharedUniforms?.uSunDir || { value: new THREE.Vector3(0.32, 0.91, 0.26) },
      uSunColor: sharedUniforms?.uSunColor || { value: new THREE.Color('#fff6e0') },
      uWaterColor: sharedUniforms?.uWaterColor || { value: new THREE.Color('#0e8fa3') },
      uCausticStrength: sharedUniforms?.uCausticStrength || { value: 1.0 },
    },
    vertexShader: SNELL_VS,
    fragmentShader: SNELL_FS,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Ironreef_SnellWindowSurface';
  mesh.position.set(0, 0, 0);
  mesh.frustumCulled = false;
  mesh.userData.isVistaLayer = true;
  scene.add(mesh);

  function update(playerPos, floatingOrigin) {
    if (!playerPos) return;
    const depthM = Math.max(0, -playerPos[1]);
    mesh.visible = depthM < 128;
    if (!mesh.visible) return;
    const ox = floatingOrigin?.originX || 0;
    const oy = floatingOrigin?.originY || 0;
    const oz = floatingOrigin?.originZ || 0;
    mesh.position.set(playerPos[0] - ox, 0 - oy, playerPos[2] - oz);
  }

  return { mesh, update, dispose: () => { geo.dispose(); mat.dispose(); scene.remove(mesh); } };
}
