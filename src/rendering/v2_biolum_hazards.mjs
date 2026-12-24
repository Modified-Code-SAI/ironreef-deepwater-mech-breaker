// Ironreef v2.0: Reactive Bioluminescence Controller, Brine-Pool Halocline Shader,
// Thermocline Shear Ribbon Pool, 3200K Volumetric Floodlight Dust Shafts,
// Gold Counter-Pulse Parry Shockwave, Crimson Unblockable Rings & Overdrive Surge VFX.
// Zero per-frame allocations (everything pooled at init).

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

const FRAME_OVERDRIVE_HEX = Object.freeze({ breaker: '#22d3ee', goliath: '#f59e0b', specter: '#c084fc' });
const _dummy = new THREE.Object3D();
const _tmpCam = new THREE.Vector3();

function buildTaperedRibbonGeometry(segs = 6, lenM = 14.0, halfW = 0.55) {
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

function buildRadialBrineDiscGeo(rings = 6, segs = 24) {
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

function conformBrineDiscToSeabed(geo, cx, cz, rad, seed) {
  const posAttr = geo.getAttribute('position');
  const arr = posAttr.array;
  const unitXZ = geo.userData.unitXZ;
  const radii = geo.userData.radii;
  for (let i = 0; i < radii.length; i++) {
    const ux = unitXZ[i * 2] * rad, uz = unitXZ[i * 2 + 1] * rad;
    const rf = radii[i];
    const gy = sampleSeabedHeight(cx + ux, cz + uz, seed);
    const edgeT = THREE.MathUtils.smoothstep(rf, 0.52, 1.0);
    arr[i * 3] = ux;
    arr[i * 3 + 1] = gy + 0.45 - edgeT * 1.12;
    arr[i * 3 + 2] = uz;
  }
  posAttr.needsUpdate = true;
  geo.computeBoundingSphere();
}

const BRINE_VS = `
  uniform float uTime; varying vec2 vUv; varying float vWave;
  void main(){
    vUv = uv; vec2 p = uv * 2.0 - 1.0; float r = length(p);
    vWave = sin(p.x*7.5+uTime*2.1)*cos(p.y*7.5-uTime*1.7)*0.22 + sin(r*14.0-uTime*3.1)*0.14;
    vec3 pos = position; pos.y += vWave * (1.0 - smoothstep(0.72, 1.0, r));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }`;
const BRINE_FS = `
  uniform float uTime; uniform vec3 uFogColor; uniform float uFogRelief; varying vec2 vUv; varying float vWave;
  void main(){
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
    float ang = atan(p.y, p.x);
    float cA = 0.5 + 0.5 * sin(p.x*16.0 + uTime*2.4 + cos(p.y*14.0 - uTime*1.9));
    float cB = 0.5 + 0.5 * sin(r*22.0 - uTime*3.5 + sin(ang*6.0));
    float glint = pow(clamp(cA*cB, 0.0001, 1.0), 2.2);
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
    float ndotv = abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001)));
    float fres = pow(clamp(ndotv, 0.0001, 1.0), 2.1);
    float axial = smoothstep(0.02, 0.14, vUv.y) * (1.0 - smoothstep(0.32, 1.0, vUv.y));
    float motes = 0.72 + 0.28 * sin(vUv.y*34.0 - uTime*2.8 + sin(vUv.x*24.0 + uTime*1.4));
    float a = clamp(fres * axial * motes * uOpacity, 0.0, 0.55);
    if (a < 0.004) discard;
    gl_FragColor = vec4(clamp(max(uColor * (0.95 + 0.35*motes), vec3(0.0)), vec3(0.0), vec3(4.0)), a);
  }`;

const RING_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const RING_FS = `
  uniform vec3 uColor; uniform float uProgress; uniform float uOpacity; varying vec2 vUv;
  void main(){
    vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
    float ringR = mix(0.54, 0.94, uProgress);
    float dR = (r - ringR) / mix(0.032, 0.016, uProgress);
    float band = exp(-(dR * dR));
    float inner = 0.0;
    float hex = 0.78 + 0.22 * cos(atan(p.y, p.x)*6.0 + uProgress*8.0);
    vec3 col = mix(uColor*0.92, vec3(0.95,0.98,1.0), band*0.18) * hex;
    float a = clamp((band + inner) * (1.0 - smoothstep(0.86, 1.0, r)) * uOpacity, 0.0, 0.11);
    if (a < 0.008) discard;
    gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(1.6)), a);
  }`;

const THERMO_VS = `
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
const THERMO_FS = `
  uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; varying vec2 vUv; varying float vPhase;
  void main(){
    float ends = smoothstep(0.0, 0.20, vUv.x) * (1.0 - smoothstep(0.80, 1.0, vUv.x));
    float edge = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.70, 1.0, vUv.y));
    float flow = 0.5 + 0.5 * sin(vUv.x*20.0 - uTime*9.5 + vPhase);
    float a = clamp(ends * edge * (0.28 + 0.42*flow) * 0.55, 0.0, 0.72);
    if (a < 0.008) discard;
    gl_FragColor = vec4(clamp(max(mix(uColor, uAccent, flow*0.55)*1.25, vec3(0.0)), vec3(0.0), vec3(4.0)), a);
  }`;

const makeRingMat = (hex) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uColor: { value: new THREE.Color(hex) }, uProgress: { value: 1.0 }, uOpacity: { value: 0.0 } },
  vertexShader: RING_VS, fragmentShader: RING_FS,
});
const makeDustMat = (uTime, hex = '#ffda9e', opacity = 0.14) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { uTime, uColor: { value: new THREE.Color(hex) }, uOpacity: { value: opacity } },
  vertexShader: DUST_VS, fragmentShader: DUST_FS,
});

export function createV2BiolumHazardsRig(scene, sharedUniforms) {
  const root = new THREE.Group(); root.name = 'Ironreef_V2BiolumHazards'; if (scene) scene.add(root);
  const uTime = sharedUniforms?.uTime || { value: 0.0 };
  const uFogColor = sharedUniforms?.uFogColor || { value: new THREE.Color('#0B6E7D') };
  const uFogRelief = sharedUniforms?.uFogRelief || { value: 0.0 };

  // 1. Brine-Pool Halocline Pool (6 seabed-conformed subdivided radial discs — zero floating edges!)
  const brineSlots = Array.from({ length: 6 }, (_, i) => {
    const geo = buildRadialBrineDiscGeo(6, 24);
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime, uFogColor, uFogRelief }, vertexShader: BRINE_VS, fragmentShader: BRINE_FS });
    const mesh = new THREE.Mesh(geo, mat); mesh.name = `Ironreef_BrineHalocline_${i}`; mesh.visible = false; mesh.userData.isVFX = true; root.add(mesh);
    return { mesh, geo, mat, lastKey: '' };
  });

  // 2. Thermocline Shear Ribbon Pool (64 instanced ribbons, 1 draw call)
  const MAX_RIBBONS = 64, thermoGeo = buildTaperedRibbonGeometry(6, 15.0, 0.62);
  const thermoMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime, uColor: { value: new THREE.Color('#38bdf8') }, uAccent: { value: new THREE.Color('#a7f3d0') } },
    vertexShader: THERMO_VS, fragmentShader: THERMO_FS,
  });
  const thermoInst = new THREE.InstancedMesh(thermoGeo, thermoMat, MAX_RIBBONS);
  thermoInst.name = 'Ironreef_ThermoclineRibbons'; thermoInst.frustumCulled = false; thermoInst.visible = false; thermoInst.userData.isVFX = true; root.add(thermoInst);

  // 3. Volumetric 3200K Tungsten Shoulder Floodlight Dust Shafts (pooled pair)
  const shaftGeo = new THREE.CylinderGeometry(0.22, 4.4, 24.0, 14, 1, true); shaftGeo.translate(0, -12.0, 0); shaftGeo.rotateX(Math.PI * 0.5);
  const shaftMat = makeDustMat(uTime, '#ffda9e', 0.14), floodShaftGroup = new THREE.Group(); floodShaftGroup.name = 'Ironreef_VolumetricFloodDustShafts';
  for (const sx of [-0.98, 0.98]) { const m = new THREE.Mesh(shaftGeo, shaftMat); m.position.set(sx, 3.2, -0.6); m.userData.isVFX = true; m.userData.excludeFromGtao = true; floodShaftGroup.add(m); }
  floodShaftGroup.visible = false; root.add(floodShaftGroup);

  // 4. Pooled Parry Rings (4), Overdrive Bursts (4) & Crimson Unblockable Rings (6)
  const ringGeo = new THREE.PlaneGeometry(2.0, 2.0, 1, 1), surgeColGeo = new THREE.CylinderGeometry(2.6, 3.6, 11.0, 14, 1, true);
  const parrySlots = Array.from({ length: 4 }, () => { const mat = makeRingMat('#fbbf24'), mesh = new THREE.Mesh(ringGeo, mat); mesh.visible = false; mesh.userData.isVFX = true; root.add(mesh); return { mesh, mat, active: false, age: 0, dur: 0.48, maxScale: 6.5 }; });
  const overdriveSlots = Array.from({ length: 4 }, () => { const ringMat = makeRingMat('#22d3ee'), colMat = makeDustMat(uTime, '#22d3ee', 0.36), grp = new THREE.Group(), rMesh = new THREE.Mesh(ringGeo, ringMat), cMesh = new THREE.Mesh(surgeColGeo, colMat); rMesh.userData.isVFX = true; cMesh.userData.isVFX = true; grp.add(rMesh, cMesh); grp.visible = false; root.add(grp); return { grp, rMesh, cMesh, ringMat, colMat, active: false, age: 0, dur: 0.72 }; });
  const unblockableSlots = Array.from({ length: 6 }, () => { const mat = makeRingMat('#ef4444'), mesh = new THREE.Mesh(ringGeo, mat); mesh.visible = false; mesh.userData.isVFX = true; root.add(mesh); return { mesh, mat }; });

  let parryCursor = 0, overdriveCursor = 0, fogReliefEnabled = false, motionBlurAmount = 0.0, biolumLevel = 0.0;
  let dustShaftIntensity = 1.0;
  let lastParryFlashTime = -10, lastOverdriveTime = -10;

  function toSceneVec(worldPos, out) {
    const ox = sharedUniforms?.uOriginOffset?.value?.x || 0;
    const oy = sharedUniforms?.uOriginOffset?.value?.y || 0;
    const oz = sharedUniforms?.uOriginOffset?.value?.z || 0;
    const x = Array.isArray(worldPos) ? worldPos[0] : (worldPos?.x ?? 0);
    const y = Array.isArray(worldPos) ? worldPos[1] : (worldPos?.y ?? 0);
    const z = Array.isArray(worldPos) ? worldPos[2] : (worldPos?.z ?? 0);
    return out.set(x - ox, y - oy, z - oz);
  }

  function pulseBiolum(worldPos, strength = 1.0, hex = '#22d3ee') {
    biolumLevel = Math.min(1.65, Math.max(biolumLevel, strength));
    if (sharedUniforms?.triggerBiolumPulse) sharedUniforms.triggerBiolumPulse(worldPos, biolumLevel, hex);
    else if (sharedUniforms?.uBiolumPulse) sharedUniforms.uBiolumPulse.value = biolumLevel;
  }

  function triggerParryFlash(pos, success = true) {
    const nowT = uTime.value || 0;
    if (Math.abs(nowT - lastParryFlashTime) < 0.08 && !success) return;
    lastParryFlashTime = nowT;
    const slot = parrySlots[parryCursor++ % parrySlots.length];
    slot.active = true; slot.age = 0; slot.dur = success ? 0.56 : 0.28; slot.maxScale = success ? 9.5 : 4.2;
    toSceneVec(pos, slot.mesh.position); slot.mesh.position.y += 1.6;
    slot.mat.uniforms.uColor.value.set(success ? '#fbbf24' : '#38bdf8');
    slot.mat.uniforms.uProgress.value = 0; slot.mat.uniforms.uOpacity.value = success ? 0.48 : 0.22;
    slot.mesh.visible = true;
    pulseBiolum(pos, success ? 0.75 : 0.28, success ? '#fbbf24' : '#22d3ee');
  }

  function triggerOverdriveBurst(pos, frameId = 'breaker') {
    const nowT = uTime.value || 0;
    if (Math.abs(nowT - lastOverdriveTime) < 0.08) return;
    lastOverdriveTime = nowT;
    const slot = overdriveSlots[overdriveCursor++ % overdriveSlots.length];
    const hex = FRAME_OVERDRIVE_HEX[frameId] || '#22d3ee';
    slot.active = true; slot.age = 0; slot.dur = 0.78;
    toSceneVec(pos, slot.grp.position); slot.grp.position.y += 1.8;
    slot.ringMat.uniforms.uColor.value.set(hex); slot.colMat.uniforms.uColor.value.set(hex);
    slot.colMat.uniforms.uOpacity.value = 0.42; slot.grp.visible = true;
    pulseBiolum(pos, 1.55, hex);
  }

  function setFogRelief(enabled) {
    fogReliefEnabled = Boolean(enabled);
    if (sharedUniforms?.setFogRelief) sharedUniforms.setFogRelief(fogReliefEnabled);
    else if (sharedUniforms?.uFogRelief) sharedUniforms.uFogRelief.value = fogReliefEnabled ? 1.0 : 0.0;
  }

  function setMotionBlurAmount(amount) { motionBlurAmount = THREE.MathUtils.clamp(Number(amount) || 0, 0, 1); }
  function setDustShaftIntensity(mult) { dustShaftIntensity = THREE.MathUtils.clamp(Number(mult) || 1.0, 0.35, 2.0); }

  function update(simState, events = [], playerPos = null, timeSec = 0, dt = 0.016) {
    const safeDt = Math.min(Math.max(Number(dt) || 0.016, 0), 0.1);
    const ox = sharedUniforms?.uOriginOffset?.value?.x || 0;
    const oy = sharedUniforms?.uOriginOffset?.value?.y || 0;
    const oz = sharedUniforms?.uOriginOffset?.value?.z || 0;
    const camW = sharedUniforms?.uCameraWorldPos?.value;
    _tmpCam.set((camW?.x || 0) - ox, (camW?.y || -18) - oy, (camW?.z || 10) - oz);

    if (Array.isArray(events)) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev) continue;
        if (ev.kind === 'parry_success' && ev.pos) triggerParryFlash(ev.pos, true);
        else if (ev.kind === 'parry_activate' && ev.pos) triggerParryFlash(ev.pos, false);
        else if (ev.kind === 'overdrive_start' && ev.pos) triggerOverdriveBurst(ev.pos, ev.frameId || 'breaker');
        else if (ev.kind === 'boost_dash' && ev.pos) pulseBiolum(ev.pos, 0.78, '#38bdf8');
        else if (ev.kind === 'acoustic' && ev.event?.type === 'sonar_ping') pulseBiolum(ev.event.origin, 1.35, '#22d3ee');
        else if (ev.kind === 'relic_collected' && ev.pos) pulseBiolum(ev.pos, 1.15, '#5eead4');
      }
    }
    biolumLevel = Math.max(0, biolumLevel - safeDt * 0.75);
    if (sharedUniforms?.uBiolumPulse) sharedUniforms.uBiolumPulse.value = biolumLevel;

    // Brine Pools (seabed-conformed per vertex, outer rim tucked cleanly beneath terrain)
    const pools = Array.isArray(simState?.brinePools) ? simState.brinePools : [];
    const worldSeed = simState?.seed ?? 1337;
    let bpUsed = 0;
    for (let i = 0; i < pools.length && bpUsed < brineSlots.length; i++) {
      const bp = pools[i]; if (!bp?.pos) continue;
      const slot = brineSlots[bpUsed++];
      const rad = Math.max(8.0, bp.radiusM || 22.0);
      const key = `${Math.round(bp.pos[0])}:${Math.round(bp.pos[2])}:${Math.round(rad)}:${worldSeed}`;
      if (slot.lastKey !== key) {
        conformBrineDiscToSeabed(slot.geo, bp.pos[0], bp.pos[2], rad, worldSeed);
        slot.lastKey = key;
      }
      slot.mesh.position.set(bp.pos[0] - ox, -oy, bp.pos[2] - oz);
      slot.mesh.scale.set(1.0, 1.0, 1.0);
      slot.mesh.visible = true;
    }
    for (let i = bpUsed; i < brineSlots.length; i++) brineSlots[i].mesh.visible = false;

    // Thermocline Shear Ribbons
    const thermos = Array.isArray(simState?.thermoclines) ? simState.thermoclines : [];
    let ribCount = 0;
    const perT = thermos.length > 0 ? Math.max(8, Math.floor(MAX_RIBBONS / thermos.length)) : 0;
    for (let tIdx = 0; tIdx < thermos.length && ribCount < MAX_RIBBONS; tIdx++) {
      const th = thermos[tIdx]; if (!th?.pos || !th.dir) continue;
      const yaw = Math.atan2(th.dir[0], th.dir[2]), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const len = th.lengthM || 100, wid = th.widthM || 20, hgt = th.heightM || 16;
      for (let k = 0; k < perT && ribCount < MAX_RIBBONS; k++) {
        const fL = ((k / perT) - 0.5) * len * 0.85, fW = ((((k * 37) % 11) / 10) - 0.5) * wid * 0.85, fH = ((((k * 53) % 9) / 8) - 0.5) * hgt * 0.72;
        _dummy.position.set(th.pos[0] + th.dir[0] * fL + rx * fW - ox, th.pos[1] + fH - oy, th.pos[2] + th.dir[2] * fL + rz * fW - oz);
        _dummy.rotation.set(0, yaw, ((k % 3) - 1) * 0.35);
        _dummy.scale.set(0.85 + (k % 3) * 0.25, 1.0, 0.9 + (th.speedMps || 15) * 0.04);
        _dummy.updateMatrix();
        thermoInst.setMatrixAt(ribCount++, _dummy.matrix);
      }
    }
    thermoInst.count = ribCount; thermoInst.visible = ribCount > 0;
    if (ribCount > 0) thermoInst.instanceMatrix.needsUpdate = true;

    // 3200K Volumetric Floodlight Dust Shafts
    const lp = simState?.players?.[0] || null;
    const posSrc = playerPos || lp?.pos || null;
    if (lp && lp.alive && lp.floodlightOn !== false && posSrc) {
      toSceneVec(posSrc, floodShaftGroup.position);
      floodShaftGroup.rotation.order = 'YXZ';
      floodShaftGroup.rotation.set(lp.pitch || 0, lp.yaw || 0, lp.roll || 0);
      const depthM = Math.max(0, -(Array.isArray(posSrc) ? posSrc[1] : posSrc.y));
      shaftMat.uniforms.uOpacity.value = (0.07 + THREE.MathUtils.smoothstep(depthM, 25.0, 220.0) * 0.14) * (fogReliefEnabled ? 1.18 : 1.0) * (1.0 + motionBlurAmount * 0.15) * dustShaftIntensity;
      floodShaftGroup.visible = true;
    } else floodShaftGroup.visible = false;

    // Step Parry / Overdrive / Crimson Unblockable pools
    for (let i = 0; i < parrySlots.length; i++) {
      const s = parrySlots[i]; if (!s.active) continue;
      s.age += safeDt; const t01 = Math.min(1, s.age / s.dur);
      if (t01 >= 1) { s.active = false; s.mesh.visible = false; continue; }
      const ease = 1 - Math.pow(1 - t01, 3);
      s.mesh.scale.setScalar(1.2 + ease * s.maxScale); s.mesh.lookAt(_tmpCam);
      s.mat.uniforms.uProgress.value = ease; s.mat.uniforms.uOpacity.value = (1 - t01 * t01) * 0.92;
    }
    for (let i = 0; i < overdriveSlots.length; i++) {
      const s = overdriveSlots[i]; if (!s.active) continue;
      s.age += safeDt; const t01 = Math.min(1, s.age / s.dur);
      if (t01 >= 1) { s.active = false; s.grp.visible = false; continue; }
      const ease = 1 - Math.pow(1 - t01, 2.6);
      s.rMesh.scale.setScalar(1.8 + ease * 11.5); s.rMesh.lookAt(_tmpCam);
      s.ringMat.uniforms.uProgress.value = ease; s.ringMat.uniforms.uOpacity.value = (1 - t01) * 0.88;
      s.cMesh.scale.set(0.6 + ease * 2.1, 0.8 + ease * 0.9, 0.6 + ease * 2.1); s.colMat.uniforms.uOpacity.value = (1 - t01) * 0.36;
    }
    const enemies = Array.isArray(simState?.enemies) ? simState.enemies : [];
    let unbUsed = 0;
    for (let i = 0; i < enemies.length && unbUsed < unblockableSlots.length; i++) {
      const e = enemies[i];
      if (!e || !e.alive || e.telegraphType !== 'unblockable' || !e.pos) continue;
      const slot = unblockableSlots[unbUsed++];
      toSceneVec(e.pos, slot.mesh.position); slot.mesh.position.y += (e.radiusM || 2.5) * 0.4;
      slot.mesh.lookAt(_tmpCam);
      const prog = (timeSec * 1.85 + i * 0.31) % 1.0;
      slot.mesh.scale.setScalar(Math.max(3.6, (e.radiusM || 3.0) * (1.8 + prog * 0.9)));
      slot.mat.uniforms.uProgress.value = prog; slot.mat.uniforms.uOpacity.value = (1.0 - prog * 0.65) * 0.85;
      slot.mesh.visible = true;
    }
    for (let i = unbUsed; i < unblockableSlots.length; i++) unblockableSlots[i].mesh.visible = false;
  }

  function dispose() {
    thermoGeo.dispose(); thermoMat.dispose();
    shaftGeo.dispose(); shaftMat.dispose(); ringGeo.dispose(); surgeColGeo.dispose();
    for (const s of brineSlots) { s.geo.dispose(); s.mat.dispose(); }
    for (const s of parrySlots) s.mat.dispose();
    for (const s of overdriveSlots) { s.ringMat.dispose(); s.colMat.dispose(); }
    for (const s of unblockableSlots) s.mat.dispose();
    if (root.parent) root.parent.remove(root);
  }

  return {
    root, update, setFogRelief, setMotionBlurAmount, setDustShaftIntensity, getMotionBlurAmount: () => motionBlurAmount,
    triggerParryFlash, triggerOverdriveBurst, dispose,
  };
}
