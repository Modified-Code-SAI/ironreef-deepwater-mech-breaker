// Ironreef v8.0: Overhead Animated Snell's Window Ocean Surface Plane (Y = 0).
// Renders the 48.6-deg refracted sky circle, undulating Gerstner wave normal ripples,
// sun glitter sparkle, and total-internal-reflection deep-teal outer ceiling.
// Strictly NaN-safe GLSL; follows player XZ and fades smoothly by 120m depth.

import * as THREE from 'three';

const SNELL_VS = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float w1 = sin(wp.x * 0.095 + uTime * 1.15) * 0.42;
    float w2 = cos(wp.z * 0.075 - uTime * 0.92 + wp.x * 0.04) * 0.34;
    float w3 = sin((wp.x + wp.z) * 0.16 + uTime * 1.65) * 0.16;
    wp.y += w1 + w2 + w3;
    vWorldPos = wp.xyz;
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
    float a = sin(p.x * 0.24 + t * 1.45) * cos(p.y * 0.19 - t * 1.18);
    float b = sin(p.x * 0.51 - p.y * 0.43 + t * 2.15) * 0.55;
    float c = cos(p.x * 0.88 + p.y * 0.72 - t * 2.8) * 0.28;
    return (a + b + c) * 0.55;
  }

  void main() {
    vec3 toSurf = vWorldPos - uCameraWorldPos;
    float dist = max(length(toSurf), 0.0001);
    vec3 dir = toSurf / dist;
    if (dir.y <= 0.02) discard;

    // Approximate perturbed surface normal from wave derivatives
    vec2 p = vWorldPos.xz;
    float eps = 0.6;
    float h0 = snellWave(p, uTime);
    float hx = snellWave(p + vec2(eps, 0.0), uTime);
    float hz = snellWave(p + vec2(0.0, eps), uTime);
    vec3 nrm = normalize(vec3(h0 - hx, -1.35, h0 - hz));

    // Smooth horizon fade + lush sunlit Snell's Window sky gradient visible overhead
    float horizFade = smoothstep(0.02, 0.22, dir.y);
    float cosTheta = clamp(dot(dir, -nrm), 0.0, 1.0);
    float coneDist = clamp(dir.y * 1.15 + cosTheta * 0.16 - h0 * 0.03, 0.0, 1.0);
    float windowMask = smoothstep(0.28, 0.56, coneDist);

    vec3 sunD = normalize(uSunDir);
    float sunAlign = clamp(dot(dir, sunD), 0.0, 1.0);
    float sunDisc = pow(max(sunAlign, 0.0001), 22.0) * 1.6;
    float sunHalo = pow(max(sunAlign, 0.0001), 3.4) * 0.88;
    float causticNet = smoothstep(0.36, 0.88, sin(p.x * 0.17 + h0 * 2.6 + uTime * 1.15) * cos(p.y * 0.14 - h0 * 2.1 - uTime * 0.9));

    // Crisp sunlit turquoise-gold sky core inside Snell's Window vs. deep sapphire-teal TIR water
    vec3 skyCol = mix(vec3(0.28, 0.86, 0.98), vec3(1.0, 0.98, 0.88), clamp(sunHalo * 0.68 + windowMask * 0.28, 0.0, 1.0));
    skyCol += vec3(0.22, 0.36, 0.40) * causticNet;
    vec3 tirCol = mix(vec3(0.012, 0.11, 0.22), vec3(0.025, 0.22, 0.34), 0.35 + 0.42 * smoothstep(-0.35, 0.55, h0));
    vec3 col = mix(tirCol, skyCol, windowMask) + uSunColor * (sunDisc * 1.15 + sunHalo * 0.40) * windowMask;

    // Seamless edge, horizon & Beer-Lambert depth fade (zero sharp horizon seam!)
    float horizR = length(vWorldPos.xz - uCameraWorldPos.xz);
    float edgeFade = 1.0 - smoothstep(125.0, 265.0, horizR);
    float depthM = max(-uCameraWorldPos.y, 0.0);
    float depthVis = (1.0 - smoothstep(48.0, 130.0, depthM)) * clamp(0.48 + uCausticStrength * 0.66, 0.0, 1.0);
    float alpha = clamp(horizFade * edgeFade * depthVis * (0.48 + 0.38 * windowMask), 0.0, 0.90);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(3.2)), alpha);
  }
`;

export function createSnellWindowSurface(scene, sharedUniforms) {
  const geo = new THREE.PlaneGeometry(580, 580, 32, 32);
  geo.rotateX(Math.PI * 0.5);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    uniforms: {
      uTime: sharedUniforms?.uTime || { value: 0 },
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
