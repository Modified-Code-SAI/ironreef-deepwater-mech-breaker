// Ironreef v2.0: Shared GLSL shaders & seabed-conformed geometry builders for Bioluminescence & Hazards (<= 200 LOC).

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

export function buildTaperedRibbonGeometry(segs = 6, lenM = 12.0, halfW = 0.11) {
  const pos = new Float32Array((segs + 1) * 6);
  const uv = new Float32Array((segs + 1) * 4);
  const idx = new Uint16Array(segs * 6);
  for (let i = 0; i <= segs; i++) {
    const u = i / segs, z = (u - 0.5) * lenM, w = halfW * (0.25 + 0.75 * Math.sin(u * Math.PI));
    pos[i * 6] = -w; pos[i * 6 + 1] = 0; pos[i * 6 + 2] = z;
    pos[i * 6 + 3] = w; pos[i * 6 + 4] = 0; pos[i * 6 + 5] = z;
    uv[i * 4] = u; uv[i * 4 + 1] = 0; uv[i * 4 + 2] = u; uv[i * 4 + 3] = 1;
  }
  for (let i = 0, p = 0; i < segs; i++) {
    const a = i * 2;
    idx[p++] = a; idx[p++] = a + 1; idx[p++] = a + 2; idx[p++] = a + 1; idx[p++] = a + 3; idx[p++] = a + 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

export function buildRadialBrineDiscGeo(rings = 6, segs = 24) {
  const verts = 1 + rings * segs;
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const unitXZ = new Float32Array(verts * 2);
  const radii = new Float32Array(verts);
  uv[0] = 0.5; uv[1] = 0.5;
  let vi = 1;
  for (let r = 1; r <= rings; r++) {
    const rf = r / rings;
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ux = Math.cos(a) * rf, uz = Math.sin(a) * rf;
      unitXZ[vi * 2] = ux; unitXZ[vi * 2 + 1] = uz;
      radii[vi] = rf;
      pos[vi * 3] = ux; pos[vi * 3 + 2] = uz;
      uv[vi * 2] = 0.5 + ux * 0.5; uv[vi * 2 + 1] = 0.5 + uz * 0.5;
      vi++;
    }
  }
  const idx = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs, b0 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      idx.push(a0 + s, a0 + sn, b0 + s, a0 + sn, b0 + sn, b0 + s);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.userData.unitXZ = unitXZ;
  geo.userData.radii = radii;
  return geo;
}

export function conformBrineDiscToSeabed(geo, cx, cz, rad, seed) {
  const posAttr = geo.getAttribute('position');
  const arr = posAttr.array;
  const unitXZ = geo.userData.unitXZ;
  const radii = geo.userData.radii;
  const centerY = sampleSeabedHeight(cx, cz, seed);
  for (let i = 0; i < radii.length; i++) {
    const ux = unitXZ[i * 2] * rad, uz = unitXZ[i * 2 + 1] * rad;
    const rf = radii[i];
    const gy = sampleSeabedHeight(cx + ux, cz + uz, seed);
    const clampedY = Math.min(centerY + 1.45, Math.max(centerY - 3.6, gy));
    const edgeT = THREE.MathUtils.smoothstep(rf, 0.52, 1.0);
    arr[i * 3] = ux;
    arr[i * 3 + 1] = clampedY + 0.42 - edgeT * 1.18;
    arr[i * 3 + 2] = uz;
  }
  posAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

export const BRINE_VS = `
  uniform float uTime; varying vec2 vUv; varying float vWave;
  void main(){
    vUv = uv; vec2 p = uv * 2.0 - 1.0; float r = length(p);
    vWave = sin(p.x*7.5+uTime*2.1)*cos(p.y*7.5-uTime*1.7)*0.22 + sin(r*14.0-uTime*3.1)*0.14;
    vec3 pos = position; pos.y += vWave * (1.0 - smoothstep(0.72, 1.0, r));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }`;
export const BRINE_FS = `
  uniform float uTime; uniform vec3 uFogColor; uniform float uFogRelief; varying vec2 vUv; varying float vWave;
  void main(){
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
    float ang = atan(p.y, p.x + 1e-6);
    float cA = 0.5 + 0.5 * sin(p.x*16.0 + uTime*2.4 + cos(p.y*14.0 - uTime*1.9));
    float cB = 0.5 + 0.5 * sin(r*22.0 - uTime*3.5 + sin(ang*6.0));
    float glint = pow(max(0.0001, clamp(cA*cB, 0.0001, 1.0)), 2.2);
    float foam = smoothstep(0.66, 0.90, r) * (1.0 - smoothstep(0.90, 1.0, r)) * (0.6 + 0.4 * sin(ang*18.0 + uTime*2.8 + vWave*8.0));
    vec3 col = mix(vec3(0.06,0.34,0.26), vec3(0.42,0.96,0.54), glint*0.75 + max(vWave,0.0)*0.65);
    col = mix(col, vec3(0.78,0.98,0.72), clamp(foam*1.25, 0.0, 1.0));
    col = mix(col, uFogColor + vec3(0.12,0.27,0.15), uFogRelief * 0.18);
    float a = clamp((0.52 + glint*0.28 + foam*0.35) * (1.0 - smoothstep(0.76, 0.98, r)), 0.0, 0.86);
    if (a < 0.01) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.2)), a);
  }`;

const DUST_VS = `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001);
    vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
    gl_Position = projectionMatrix * mv;
  }`;
const DUST_FS = `
  uniform float uTime; uniform vec3 uColor; uniform float uOpacity;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
    float fres = pow(max(ndotv, 0.0001), 2.85);
    float axial = smoothstep(0.03, 0.18, vUv.y) * (1.0 - smoothstep(0.36, 1.0, vUv.y));
    float motes = 0.88 + 0.12 * sin(vUv.x * 6.28318 + uTime * 0.65) * cos(vUv.y * 4.2 - uTime * 0.85);
    float a = clamp(fres * axial * motes * uOpacity * 0.45, 0.0, 0.12);
    if (a < 0.004) discard;
    gl_FragColor = vec4(clamp(max(uColor * (0.84 + 0.12 * motes), vec3(0.0)), vec3(0.0), vec3(1.4)), a);
  }`;

const RING_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const RING_FS = `
  uniform vec3 uColor; uniform float uProgress; uniform float uOpacity; varying vec2 vUv;
  void main(){
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
    float ringR = mix(0.54, 0.94, uProgress);
    float dR = (r - ringR) / mix(0.032, 0.016, uProgress);
    float band = exp(-(dR * dR));
    float hex = 0.78 + 0.22 * cos(atan(p.y, p.x + 1e-6)*6.0 + uProgress*8.0);
    vec3 col = mix(uColor*0.92, vec3(0.95,0.98,1.0), band*0.18) * hex;
    float a = clamp(band * (1.0 - smoothstep(0.86, 1.0, r)) * uOpacity, 0.0, 0.11);
    if (a < 0.008) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(1.6)), a);
  }`;

export const THERMO_VS = `
  uniform float uTime; varying vec2 vUv; varying float vPhase;
  void main(){
    vUv = uv; float ph = 0.0;
    #ifdef USE_INSTANCING
      ph = instanceMatrix[3].x * 0.17 + instanceMatrix[3].z * 0.19;
    #endif
    vPhase = ph; vec3 p = position;
    p.y += sin(uv.x*8.0 - uTime*5.2 + ph) * 0.35;
    p.z += (fract(uTime*0.48 + ph*0.15915) - 0.5) * 18.0;
    #ifdef USE_INSTANCING
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
    #else
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    #endif
  }`;
export const THERMO_FS = `
  uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; varying vec2 vUv; varying float vPhase;
  void main(){
    float ends = smoothstep(0.0, 0.20, vUv.x) * (1.0 - smoothstep(0.80, 1.0, vUv.x));
    float edge = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.70, 1.0, vUv.y));
    float flow = 0.5 + 0.5 * sin(vUv.x*20.0 - uTime*9.5 + vPhase);
    float a = clamp(ends * edge * (0.20 + 0.35*flow) * 0.16, 0.0, 0.14);
    if (a < 0.008) discard;
    gl_FragColor = vec4(clamp(max(mix(uColor, uAccent, flow*0.42)*0.78, vec3(0.0)), vec3(0.0), vec3(1.6)), a);
  }`;

export const makeRingMat = (hex) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uColor: { value: new THREE.Color(hex) }, uProgress: { value: 1.0 }, uOpacity: { value: 0.0 } },
  vertexShader: RING_VS, fragmentShader: RING_FS,
});
export const makeDustMat = (uTime, hex = '#ffda9e', opacity = 0.14) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uTime, uColor: { value: new THREE.Color(hex) }, uOpacity: { value: opacity } },
  vertexShader: DUST_VS, fragmentShader: DUST_FS,
});
