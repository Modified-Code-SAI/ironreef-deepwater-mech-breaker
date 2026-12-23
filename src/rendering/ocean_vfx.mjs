// Ironreef: Underwater Atmospheric & Combat VFX Studio System.
// Manages Snell's-window ocean canopy with seamless horizon fog fade, sun-aligned Fresnel-faded
// god rays, dual Mech shoulder floodlights, 2,500-mote GPU-wrapped marine snow & bioluminescent
// plankton, hydrothermal black-smoker billowing plumes + 1800K magma embers + micro-bubble columns,
// 64-segment cavitation wakes, seabed silt plumes, harpoon tether beams, 3D sonar shell,
// and hollow-core stagger/overdrive auras.

import * as THREE from 'three';
import {
  applyCharacterWarmRimShader,
  createGroundedContactShadow,
  triggerTintedHitFlash,
} from '../engine/aaa_render_kernel.mjs';
import {
  AAAVFXPool,
  SlashRibbonTrail,
} from '../engine/aaa_vfx_and_hud_kit.mjs';
import {
  createDiegeticStaggerSparks,
  createSoftFresnelFieldMesh,
} from './v3_combat_vfx_polish.mjs';
import { createCrepuscularSunRays } from './v4_crepuscular_rays.mjs';
import { createConstantSpotLightPool } from './v4_shader_freeze_guard.mjs';
import {
  attachV7MechThrusters,
  detachV7MechThrusters,
  updateV7MechThrusters,
} from './vfx/v7_thruster_plumes.mjs';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _vF = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vDown = new THREE.Vector3(0, -1, 0);
const _vFwdZ = new THREE.Vector3(0, 0, 1);
const _quat = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _colorTmp = new THREE.Color();
const _scaleTmp = new THREE.Vector3();

/**
 * Zero-allocation ring-buffered underwater refraction shockwave pool.
 * Renders billboarded Fresnel/chromatic-caustic distortion rings with strict 0-alpha borders.
 */
export function createRefractionShockwavePool(parent, { maxWaves = 18 } = {}) {
  const count = Math.max(4, Math.floor(maxWaves));
  const geo = new THREE.PlaneGeometry(2.0, 2.0, 1, 1);
  const slots = [];
  let cursor = 0;

  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#22d3ee') },
        uProgress: { value: 1.0 },
        uOpacity: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uProgress;
        uniform float uOpacity;
        varying vec2 vUv;

        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r >= 0.995) discard;

          // Expanding sleek underwater cavitation refraction ripple (thin realistic caustic ring, zero opaque donut)
          float ringR = mix(0.24, 0.88, uProgress);
          float bandW = mix(0.085, 0.032, uProgress);
          float dMain = (r - ringR) / max(bandW, 0.01);
          float mainRing = exp(-(dMain * dMain));
          float dIn = (r - ringR * 0.74) / max(bandW * 0.65, 0.01);
          float innerRing = exp(-(dIn * dIn)) * 0.34;
          float edgeMask = 1.0 - smoothstep(0.84, 0.99, r);

          // Chromatic water-refraction edge shift (cyan outer, white-gold hot crest)
          float ang = atan(p.y, p.x);
          float caustic = 0.84 + 0.16 * sin(ang * 10.0 + uProgress * 12.0);
          vec3 col = mix(uColor * 1.15, vec3(0.88, 0.98, 1.0), mainRing * 0.44) * caustic;
          col += vec3(0.24, 0.82, 1.0) * innerRing * 0.45;

          float alpha = clamp((mainRing + innerRing) * edgeMask * uOpacity, 0.0, 0.22);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.0)), alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `Ironreef_RefractionWave_${i}`;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.userData.isVFX = true;
    parent.add(mesh);
    slots.push({ mesh, mat, age: 0, dur: 0.42, baseScale: 1.6, active: false });
  }

  return {
    slots,
    spawn(scenePos, camera = null, { colorHex = '#22d3ee', scale = 1.6, durationSec = 0.42 } = {}) {
      const slot = slots[cursor];
      cursor = (cursor + 1) % count;
      const sx = Array.isArray(scenePos) ? scenePos[0] : (scenePos?.x ?? 0);
      const sy = Array.isArray(scenePos) ? scenePos[1] : (scenePos?.y ?? 0);
      const sz = Array.isArray(scenePos) ? scenePos[2] : (scenePos?.z ?? 0);

      slot.active = true;
      slot.age = 0;
      slot.dur = Math.max(0.12, durationSec);
      slot.baseScale = Math.max(0.4, scale);
      slot.mesh.position.set(sx, sy, sz);
      if (camera && camera.quaternion) {
        slot.mesh.quaternion.copy(camera.quaternion);
      }
      slot.mesh.scale.setScalar(slot.baseScale * 0.48);
      slot.mat.uniforms.uColor.value.set(colorHex);
      slot.mat.uniforms.uProgress.value = 0.0;
      slot.mat.uniforms.uOpacity.value = 0.18;
      slot.mesh.visible = true;
    },
    update(dt, camScenePos = null) {
      if (dt <= 0) return;
      const hasCamPos = camScenePos != null;
      const cx = hasCamPos ? (Array.isArray(camScenePos) ? camScenePos[0] : (camScenePos.x ?? 0)) : 0;
      const cy = hasCamPos ? (Array.isArray(camScenePos) ? camScenePos[1] : (camScenePos.y ?? 0)) : 0;
      const cz = hasCamPos ? (Array.isArray(camScenePos) ? camScenePos[2] : (camScenePos.z ?? 0)) : 0;

      for (let i = 0; i < count; i++) {
        const s = slots[i];
        if (!s.active) continue;
        s.age += dt;
        const t = Math.min(1.0, s.age / s.dur);
        if (t >= 1.0) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }
        const ease = 1.0 - Math.pow(1.0 - t, 3.0);
        s.mesh.scale.setScalar(s.baseScale * (0.48 + ease * 1.85));
        s.mat.uniforms.uProgress.value = ease;
        s.mat.uniforms.uOpacity.value = (1.0 - t * t) * 0.18;
        if (hasCamPos) {
          s.mesh.lookAt(cx, cy, cz);
        }
      }
    },
    shiftOrigin(dx, dy, dz) {
      for (let i = 0; i < count; i++) {
        const s = slots[i];
        if (!s.active) continue;
        s.mesh.position.set(s.mesh.position.x - dx, s.mesh.position.y - dy, s.mesh.position.z - dz);
      }
    },
    dispose() {
      for (let i = 0; i < count; i++) {
        if (slots[i].mesh.parent) slots[i].mesh.parent.remove(slots[i].mesh);
        slots[i].mat.dispose();
      }
      geo.dispose();
    },
  };
}

/**
 * Zero-allocation instanced velocity-stretched spark burst pool.
 * Single draw call using crossed tapered diamond quads stretched along each spark's velocity vector.
 */
export function createVelocitySparkBurstPool(parent, { maxSparks = 280 } = {}) {
  const count = Math.max(32, Math.floor(maxSparks));

  // Fine underwater weld/cavitation micro-spark needle along +Z (crisp metallic fleck, zero chunky triangles)
  const positions = new Float32Array([
    // Horizontal micro-needle
    0, 0, 0.34,
    0.028, 0, 0.02,
    0, 0, -0.34,
    -0.028, 0, 0.02,
    // Vertical micro-needle
    0, 0, 0.34,
    0, 0.028, 0.02,
    0, 0, -0.34,
    0, -0.028, 0.02,
  ]);
  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const instMesh = new THREE.InstancedMesh(geo, mat, count);
  instMesh.name = 'Ironreef_VelocitySparks';
  instMesh.frustumCulled = false;
  instMesh.castShadow = false;
  instMesh.receiveShadow = false;
  instMesh.userData.isVFX = true;

  const pPos = new Float32Array(count * 3);
  const pVel = new Float32Array(count * 3);
  const pLife = new Float32Array(count);
  const pMaxLife = new Float32Array(count);
  const pScale = new Float32Array(count);
  const pGrav = new Float32Array(count);

  _mat4.makeScale(0, 0, 0);
  _colorTmp.setHex(0x22d3ee);
  for (let i = 0; i < count; i++) {
    pLife[i] = 0;
    pMaxLife[i] = 1;
    instMesh.setMatrixAt(i, _mat4);
    instMesh.setColorAt(i, _colorTmp);
  }
  instMesh.instanceMatrix.needsUpdate = true;
  if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
  parent.add(instMesh);

  let cursor = 0;
  let activeCount = 0;

  return {
    mesh: instMesh,
    spawn(scenePos, {
      colorHex = '#22d3ee',
      count: burstCount = 14,
      speed = 13.0,
      scale = 1.0,
      lifeSec = 0.46,
      gravity = -2.2,
      dir = null,
      coneSpread = 0.45,
    } = {}) {
      const sx = Array.isArray(scenePos) ? scenePos[0] : (scenePos?.x ?? 0);
      const sy = Array.isArray(scenePos) ? scenePos[1] : (scenePos?.y ?? 0);
      const sz = Array.isArray(scenePos) ? scenePos[2] : (scenePos?.z ?? 0);
      const nSparks = Math.min(count, Math.max(1, Math.floor(burstCount)));

      let hasDir = false;
      if (dir) {
        const dx = Array.isArray(dir) ? dir[0] : (dir.x ?? 0);
        const dy = Array.isArray(dir) ? dir[1] : (dir.y ?? 0);
        const dz = Array.isArray(dir) ? dir[2] : (dir.z ?? 0);
        const dLen = Math.hypot(dx, dy, dz);
        if (dLen > 1e-4) {
          _vE.set(dx / dLen, dy / dLen, dz / dLen);
          _vF.crossVectors(_vE, Math.abs(_vE.y) < 0.9 ? _vUp : _vFwdZ).normalize();
          _vC.crossVectors(_vE, _vF).normalize();
          hasDir = true;
        }
      }

      _colorTmp.set(colorHex);
      for (let k = 0; k < nSparks; k++) {
        const i = cursor;
        cursor = (cursor + 1) % count;
        if (pLife[i] <= 0) activeCount++;

        const theta = Math.random() * Math.PI * 2;
        const spd = speed * (0.48 + Math.random() * 0.85);

        pPos[i * 3 + 0] = sx + (Math.random() - 0.5) * 0.14;
        pPos[i * 3 + 1] = sy + (Math.random() - 0.5) * 0.14;
        pPos[i * 3 + 2] = sz + (Math.random() - 0.5) * 0.14;

        if (hasDir) {
          const spread = Math.random() * coneSpread;
          const ca = Math.cos(theta) * spread;
          const sa = Math.sin(theta) * spread;
          const vx = _vE.x + _vF.x * ca + _vC.x * sa;
          const vy = _vE.y + _vF.y * ca + _vC.y * sa;
          const vz = _vE.z + _vF.z * ca + _vC.z * sa;
          const vl = Math.hypot(vx, vy, vz) || 1.0;
          pVel[i * 3 + 0] = (vx / vl) * spd;
          pVel[i * 3 + 1] = (vy / vl) * spd;
          pVel[i * 3 + 2] = (vz / vl) * spd;
        } else {
          const cosPhi = Math.random() * 2 - 1;
          const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
          pVel[i * 3 + 0] = sinPhi * Math.cos(theta) * spd;
          pVel[i * 3 + 1] = cosPhi * spd + 1.4;
          pVel[i * 3 + 2] = sinPhi * Math.sin(theta) * spd;
        }

        const dur = Math.max(0.12, lifeSec * (0.65 + Math.random() * 0.55));
        pLife[i] = dur;
        pMaxLife[i] = dur;
        pScale[i] = scale * (0.72 + Math.random() * 0.65);
        pGrav[i] = gravity;

        // Alternate bright incandescent white-core sparks with saturated tint sparks
        if (k % 3 === 0) {
          _vD.set(
            Math.min(2.2, _colorTmp.r * 1.4 + 0.55),
            Math.min(2.2, _colorTmp.g * 1.4 + 0.55),
            Math.min(2.2, _colorTmp.b * 1.4 + 0.55)
          );
          instMesh.setColorAt(i, _colorTmp.setRGB(_vD.x, _vD.y, _vD.z));
          _colorTmp.set(colorHex);
        } else {
          instMesh.setColorAt(i, _colorTmp);
        }
      }
      if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      if (dt <= 0 || activeCount <= 0) return;
      const drag = Math.max(0.1, 1.0 - Math.min(0.88, dt * 3.1));
      let anyDirty = false;
      let aliveNow = 0;

      for (let i = 0; i < count; i++) {
        const rem = pLife[i];
        if (rem <= 0) continue;
        anyDirty = true;
        const nextRem = rem - dt;
        if (nextRem <= 0) {
          pLife[i] = 0;
          _mat4.makeScale(0, 0, 0);
          instMesh.setMatrixAt(i, _mat4);
          continue;
        }
        pLife[i] = nextRem;
        aliveNow++;

        const o = i * 3;
        pVel[o + 0] *= drag;
        pVel[o + 1] = pVel[o + 1] * drag + pGrav[i] * dt;
        pVel[o + 2] *= drag;

        pPos[o + 0] += pVel[o + 0] * dt;
        pPos[o + 1] += pVel[o + 1] * dt;
        pPos[o + 2] += pVel[o + 2] * dt;

        const vx = pVel[o + 0];
        const vy = pVel[o + 1];
        const vz = pVel[o + 2];
        const spd = Math.hypot(vx, vy, vz);
        const life01 = nextRem / pMaxLife[i];
        const sc = pScale[i];

        if (spd > 0.01) {
          _vC.set(vx / spd, vy / spd, vz / spd);
          _quat.setFromUnitVectors(_vFwdZ, _vC);
        } else {
          _quat.identity();
        }
        _vA.set(pPos[o + 0], pPos[o + 1], pPos[o + 2]);
        const width = sc * (0.38 + 0.42 * life01);
        const stretch = sc * Math.min(1.45, 0.24 + spd * 0.055) * (0.35 + 0.65 * life01);
        _scaleTmp.set(width, width, stretch);
        _mat4.compose(_vA, _quat, _scaleTmp);
        instMesh.setMatrixAt(i, _mat4);
      }

      activeCount = aliveNow;
      if (anyDirty) {
        instMesh.instanceMatrix.needsUpdate = true;
      }
    },
    shiftOrigin(dx, dy, dz) {
      if (activeCount <= 0) return;
      for (let i = 0; i < count; i++) {
        if (pLife[i] <= 0) continue;
        pPos[i * 3 + 0] -= dx;
        pPos[i * 3 + 1] -= dy;
        pPos[i * 3 + 2] -= dz;
      }
    },
    dispose() {
      if (instMesh.parent) instMesh.parent.remove(instMesh);
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Zero-allocation directional gun-barrel muzzle flash, radiant tip halo & cavitation plume pool oriented along +Z.
 */
function createMuzzleFlashPool(parent, { maxFlashes = 16 } = {}) {
  const count = Math.max(4, Math.floor(maxFlashes));
  // Crossed forward-jetting flare ribbons along +Z (aMode=0) + tight radial-disc barrel starburst quad (aMode=1)
  const pos = new Float32Array([
    // Horizontal flare ribbon (mode 0)
    -0.36, 0, -0.06,   0.36, 0, -0.06,   0.11, 0, 2.85,  -0.11, 0, 2.85,
    // Vertical flare ribbon (mode 0)
    0, -0.36, -0.06,   0, 0.36, -0.06,   0, 0.11, 2.85,   0, -0.11, 2.85,
    // Transverse barrel-tip symmetric square quad for soft radial disc + 6-point plasma star (mode 1)
    -0.44, -0.44, 0.14,   0.44, -0.44, 0.14,   0.44, 0.44, 0.14,   -0.44, 0.44, 0.14,
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,  0, 1,
  ]);
  const modes = new Float32Array([
    0, 0, 0, 0,
    0, 0, 0, 0,
    1, 1, 1, 1,
  ]);
  const idx = new Uint16Array([
    0, 1, 2,  0, 2, 3,
    4, 5, 6,  4, 6, 7,
    8, 9, 10,  8, 10, 11,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aMode', new THREE.BufferAttribute(modes, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();

  const haloGeo = new THREE.SphereGeometry(0.10, 12, 8);
  const slots = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#38bdf8') },
        uAlpha: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aMode;
        varying vec2 vUv;
        varying float vMode;
        void main() {
          vUv = uv;
          vMode = aMode;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec2 vUv;
        varying float vMode;
        void main() {
          float core = 0.0;
          if (vMode > 0.5) {
            // Symmetric radial-disc falloff reaching exact 0.0 at r >= 0.88 before every quad edge (zero hard diamonds!)
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r >= 0.90) discard;
            float disc = 1.0 - smoothstep(0.05, 0.88, r);
            float ang = atan(p.y, p.x);
            float spike = 0.62 + 0.38 * pow(clamp(0.5 + 0.5 * cos(ang * 6.0), 0.0001, 1.0), 2.4);
            core = pow(clamp(disc, 0.0001, 1.0), 1.6) * mix(1.0, spike, smoothstep(0.14, 0.58, r));
          } else {
            // Smoothly feathered axial ribbon fading to exact 0.0 on all 4 polygon edges
            float across = 1.0 - smoothstep(0.0, 0.88, abs(vUv.x * 2.0 - 1.0));
            float axial = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
            core = pow(clamp(across, 0.0001, 1.0), 1.55) * axial;
          }
          vec3 col = mix(uColor * 2.15, vec3(1.0, 0.99, 0.94) * 2.05, clamp(core * 0.82, 0.0, 1.0));
          float a = clamp(core * uAlpha, 0.0, 0.96);
          if (a < 0.01) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(6.2)), a);
        }
      `,
    });
    const haloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#38bdf8') },
        uAlpha: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalMatrix * normal;
          vN = n / max(length(n), 0.0001);
          vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float ndotv = clamp(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001)), 0.0, 1.0);
          float core = pow(max(ndotv, 0.0001), 2.1);
          vec3 col = mix(uColor * 2.0, vec3(1.0, 0.99, 0.94) * 2.4, clamp(core * 0.85, 0.0, 1.0));
          float a = clamp(core * uAlpha * 0.58, 0.0, 0.62);
          if (a < 0.01) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(6.5)), a);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `Ironreef_MuzzleFlash_${i}`;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.userData.isVFX = true;
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.set(0, 0, 0.14);
    haloMesh.frustumCulled = false;
    haloMesh.userData.isVFX = true;
    mesh.add(haloMesh);
    parent.add(mesh);
    slots.push({ mesh, mat, haloMesh, haloMat, age: 0, dur: 0.165, baseScale: 1.0, active: false });
  }

  return {
    slots,
    spawn(scenePos, dir = null, { colorHex = '#38bdf8', scale = 1.0, durationSec = 0.165 } = {}) {
      const slot = slots[cursor];
      cursor = (cursor + 1) % count;
      const sx = Array.isArray(scenePos) ? scenePos[0] : (scenePos?.x ?? 0);
      const sy = Array.isArray(scenePos) ? scenePos[1] : (scenePos?.y ?? 0);
      const sz = Array.isArray(scenePos) ? scenePos[2] : (scenePos?.z ?? 0);

      slot.active = true;
      slot.age = 0;
      slot.dur = Math.max(0.06, durationSec);
      slot.baseScale = Math.max(0.45, scale);
      slot.mesh.position.set(sx, sy, sz);

      if (dir) {
        const dx = Array.isArray(dir) ? dir[0] : (dir.x ?? 0);
        const dy = Array.isArray(dir) ? dir[1] : (dir.y ?? 0);
        const dz = Array.isArray(dir) ? dir[2] : (dir.z ?? -1);
        const dLen = Math.hypot(dx, dy, dz);
        if (dLen > 1e-4) {
          _vE.set(dx / dLen, dy / dLen, dz / dLen);
          _quat.setFromUnitVectors(_vFwdZ, _vE);
          _quatB.setFromAxisAngle(_vFwdZ, Math.random() * Math.PI * 2);
          slot.mesh.quaternion.copy(_quat).multiply(_quatB);
        }
      }
      slot.mesh.scale.set(slot.baseScale * 0.95, slot.baseScale * 0.95, slot.baseScale * 0.88);
      slot.mat.uniforms.uColor.value.set(colorHex);
      slot.mat.uniforms.uAlpha.value = 0.98;
      slot.haloMat.uniforms.uColor.value.set(colorHex);
      slot.haloMat.uniforms.uAlpha.value = 0.96;
      slot.mesh.visible = true;
    },
    update(dt) {
      if (dt <= 0) return;
      for (let i = 0; i < count; i++) {
        const s = slots[i];
        if (!s.active) continue;
        s.age += dt;
        const t = Math.min(1.0, s.age / s.dur);
        if (t >= 1.0) {
          s.active = false;
          s.mesh.visible = false;
          continue;
        }
        const grow = 0.88 + t * 0.52;
        const fade = (1.0 - t) * (1.0 - t * 0.45);
        s.mesh.scale.set(s.baseScale * (1.0 - t * 0.20), s.baseScale * (1.0 - t * 0.20), s.baseScale * grow);
        s.mat.uniforms.uAlpha.value = fade * 0.98;
        s.haloMat.uniforms.uAlpha.value = (1.0 - t) * (1.0 - t) * 0.96;
      }
    },
    shiftOrigin(dx, dy, dz) {
      for (let i = 0; i < count; i++) {
        const s = slots[i];
        if (!s.active) continue;
        s.mesh.position.set(s.mesh.position.x - dx, s.mesh.position.y - dy, s.mesh.position.z - dz);
      }
    },
    dispose() {
      for (let i = 0; i < count; i++) {
        if (slots[i].mesh.parent) slots[i].mesh.parent.remove(slots[i].mesh);
        slots[i].mat.dispose();
        slots[i].haloMat.dispose();
      }
      geo.dispose();
      haloGeo.dispose();
    },
  };
}

const VFX_QUALITY_TIERS = Object.freeze({
  ultra: Object.freeze({
    tier: 'ultra',
    godRayCount: 14,
    marineSnowRatio: 1.0,
    ventEmissionRate: 1.25,
  }),
  high: Object.freeze({
    tier: 'high',
    godRayCount: 12,
    marineSnowRatio: 0.85,
    ventEmissionRate: 1.0,
  }),
  auto: Object.freeze({
    tier: 'auto',
    godRayCount: 12,
    marineSnowRatio: 0.85,
    ventEmissionRate: 1.0,
  }),
  balanced: Object.freeze({
    tier: 'balanced',
    godRayCount: 7,
    marineSnowRatio: 0.48,
    ventEmissionRate: 0.55,
  }),
  mobile: Object.freeze({
    tier: 'mobile',
    godRayCount: 4,
    marineSnowRatio: 0.30,
    ventEmissionRate: 0.45,
  }),
});

/**
 * Convenience wrapper around AAA warm-rim character shading tuned for deepwater titanium mechs.
 */
export function applyMechWarmRimShader(rootOrMat, {
  wrapAmount = 0.24,
  warmTintHex = '#f59e0b',
  rimHex = '#67e8f9',
  rimPower = 2.9,
  rimStrength = 0.48,
} = {}) {
  return applyCharacterWarmRimShader(rootOrMat, {
    wrapAmount,
    warmTintHex,
    rimHex,
    rimPower,
    rimStrength: Math.min(Math.max(Number(rimStrength) || 0, 0), 0.48),
  });
}

/**
 * Grounded soft contact shadow blob for diver-mechs and seabed walkers.
 */
export function createMechContactShadow(radius = 2.4, { opacity = 0.52, yOffset = 0.06 } = {}) {
  return createGroundedContactShadow(radius, { opacity, yOffset });
}

/**
 * Tinted golden-amber hit flash (0xffd28a @ 0.24) preserving armor textures on hit frames.
 */
export function triggerMechHitFlash(characterRoot, {
  tintHex = 0xffd28a,
  intensity = 0.24,
  durationMs = 95,
} = {}) {
  return triggerTintedHitFlash(characterRoot, { tintHex, intensity, durationMs });
}

/**
 * Build a Fresnel-faded, edge-feathered volumetric cone ShaderMaterial (zero hard plane edges).
 */
function createVolumetricBeamMaterial({
  colorHex = '#ffe2a8',
  opacity = 0.22,
  fresnelPower = 2.1,
  axialStart = 0.04,
  axialEnd = 0.96,
  isGodRay = false,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0.0 },
      uFresnelPow: { value: fresnelPower },
      uAxialStart: { value: axialStart },
      uAxialEnd: { value: axialEnd },
      uIsGodRay: { value: isGodRay ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNrm;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec3 vn = normalMatrix * normal;
        vViewNrm = vn / max(length(vn), 0.0001);
        vViewDir = (-mvPos.xyz) / max(length(mvPos.xyz), 0.0001);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uFresnelPow;
      uniform float uAxialStart;
      uniform float uAxialEnd;
      uniform float uIsGodRay;
      varying vec2 vUv;
      varying vec3 vViewNrm;
      varying vec3 vViewDir;

      void main() {
        // Grazing angle fade eliminates hard silhouette cone edges completely
        float ndotv = abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001)));
        float edgeFade = pow(clamp(ndotv, 0.0001, 1.0), uFresnelPow);

        // Smooth fade at both emitter tip and far end (soft axial falloff)
        float topFade = smoothstep(0.0, max(uAxialStart, 0.001), vUv.y);
        float bottomFade = 1.0 - smoothstep(uAxialEnd * 0.38, 1.0, vUv.y);
        float axialFade = topFade * bottomFade;

        // Multi-band shimmering caustic curtains along sun shafts OR turbulent Mach rings for hydro-jet thrusters
        float shimmer = 1.0;
        if (uIsGodRay > 1.5) {
          float mach = 0.76 + 0.24 * sin(vUv.y * 34.0 - uTime * 46.0);
          float swirl = 0.82 + 0.18 * sin(vUv.x * 25.13 + vUv.y * 14.0 - uTime * 28.0);
          shimmer = mach * swirl;
        } else if (uIsGodRay > 0.5) {
          float bandA = 0.5 + 0.5 * sin(vUv.x * 18.84955 + uTime * 1.12) * cos(vUv.y * 7.5 - uTime * 0.68);
          float bandB = 0.5 + 0.5 * sin(vUv.x * 37.69911 - vUv.y * 12.0 - uTime * 1.55);
          shimmer = 0.58 + 0.28 * bandA + 0.20 * bandB;
        }

        float alpha = clamp(edgeFade * axialFade * shimmer * uOpacity, 0.0, 0.85);
        if (alpha < 0.003) discard;
        vec3 hdrCol = clamp(max(uColor * (0.85 + 0.40 * edgeFade), vec3(0.0)), vec3(0.0), vec3(6.0));
        gl_FragColor = vec4(hdrCol, alpha);
      }
    `,
  });
}

export class OceanVFXSystem {
  constructor(scene, sharedUniforms, {
    marineSnowCount = 2500,
    maxParticles = 1400,
    godRayCount = 16,
    maxVentPuffs = 320,
  } = {}) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.root = new THREE.Group();
    this.root.name = 'Ironreef_OceanVFX';
    this.scene.add(this.root);

    this._maxMarineSnowCount = Math.max(100, Math.floor(marineSnowCount));
    this._maxGodRayCount = Math.max(14, Math.min(18, Math.floor(godRayCount) || 16));
    this._activeGodRayCount = this._maxGodRayCount;
    this._godRayOpticsMult = 1.0;
    this._floodDustOpticsMult = 1.0;
    this._ventEmissionScale = 1.0;
    this.qualityTier = 'auto';

    // Zero-allocation GPU combat burst / shockwave / flare / telegraph pool
    this.vfxPool = new AAAVFXPool(this.root, {
      maxParticles,
      maxRings: 28,
      maxTelegraphs: 18,
    });

    // Zero-allocation underwater refraction shockwaves, directional muzzle flashes & velocity-stretched sparks
    this.refractionShockwaves = createRefractionShockwavePool(this.root, { maxWaves: 18 });
    this.velocitySparks = createVelocitySparkBurstPool(this.root, { maxSparks: 280 });
    this.muzzleFlashes = createMuzzleFlashPool(this.root, { maxFlashes: 16 });

    // Constant pre-allocated pool of 4 SpotLights at boot so NUM_SPOT_LIGHTS NEVER mutates mid-game!
    this._spotLightPool = createConstantSpotLightPool(this.scene, { count: 4 });
    this._spotLightFocus = null;

    // Shared projectile geometry/material cache (low-draw-call, zero per-shot shader compiles)
    this._projAssetCache = null;

    // Pooled tactical world VFX group (Lift-Bag rigs, sea-mines, salvage drops, decoys, sightlines, Charybdis nodes & vortex)
    this.tacticalGroup = new THREE.Group();
    this.tacticalGroup.name = 'Ironreef_TacticalWorldVFX';
    this.root.add(this.tacticalGroup);
    this._tacticalVfxVisible = true;
    this._tacticalPools = null;
    this._leakCooldowns = new Map();

    // Subsystem collections
    this._mechWakes = new Map();       // mechId -> { left: SlashRibbonTrail, right: SlashRibbonTrail }
    this._projectileWakes = new Map(); // projId -> { trail: SlashRibbonTrail, lastSeen: number }
    this._freeProjectileWakes = [];    // Zero-GC reusable pool of 24 pre-allocated SlashRibbonTrails
    for (let i = 0; i < 24; i++) {
      this._freeProjectileWakes.push(
        new SlashRibbonTrail(this.root, {
          controlPoints: 10,
          renderSegments: 64,
          hex: '#38bdf8',
          edgeHex: '#ffffff',
        })
      );
    }
    this._floodlights = new Map();     // mechId -> { group, leftSpot, rightSpot, leftMat, rightMat, enabled, hasSpotLights }
    this._thrusters = new Map();       // mechId -> { group, leftCone, rightCone, leftMat, rightMat, bubbleCd }
    this._tethers = new Map();         // tetherId -> { group, cableMesh, pulseMesh, coreMat, pulseMat }
    this._auras = new Map();           // entityId -> { aura, root, mode }
    this._siltCooldowns = new Map();   // mechId -> remaining sec
    this._ventTimers = new Map();      // ventKey -> { smokeCd, emberCd, bubbleCd }
    this._seenVentKeys = new Set();
    this._ambientBubbleCd = 0.25;

    // Pre-allocated pool of 3 warm 1800K magma PointLights for nearest hydrothermal vents
    // Keep always visible=true (intensity=0 when idle) so Three.js NUM_POINT_LIGHTS stays constant
    // and never triggers mid-gameplay whole-scene GLSL shader recompilation!
    this._ventLights = [];
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xff6b14, 0.0, 46.0, 1.75);
      pl.castShadow = false;
      pl.visible = true;
      pl.name = `Ironreef_VentMagmaLight_${i}`;
      this.root.add(pl);
      this._ventLights.push(pl);
    }
    this._nearestVentsTmp = [];

    this._elapsedSec = 0;
    this._suppressSurfaceCanopy = false;

    // 1. Overhead Snell's-window refracting ocean surface canopy (y = 0)
    this._initOceanSurfaceCanopy();

    // 2. Fresnel-faded sun-aligned volumetric god-ray shafts
    this._initGodRays(this._maxGodRayCount);

    // 3. 2,500-mote camera-wrapped 3D Marine Snow & Bioluminescent Plankton GPU Points
    this._initMarineSnow(this._maxMarineSnowCount);

    // 4. Dedicated GPU billowing hydrothermal black-smoker mineral cloud pool
    this._initVentPlumeSystem(maxVentPuffs);

    // 5. Expanding 3D Active Sonar Acoustic Shell
    this._initSonarShell();

    // 6. Pre-allocated Tactical World VFX Pools
    this._initTacticalWorldPools();

    // Apply default 'auto' quality scaling
    this.setQualityTier('auto');
  }

  _initOceanSurfaceCanopy() {
    const geo = new THREE.PlaneGeometry(640, 640, 56, 56);
    geo.rotateX(Math.PI / 2); // Faces downward (-Y) toward underwater camera

    this.surfaceMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uSunDir: this.sharedUniforms.uSunDir,
        uSunColor: this.sharedUniforms.uSunColor,
        uWaterColor: this.sharedUniforms.uWaterColor,
        uFogColor: this.sharedUniforms.uFogColor,
        uOriginOffset: this.sharedUniforms.uOriginOffset,
        uCameraWorldPos: this.sharedUniforms.uCameraWorldPos,
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uOriginOffset;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;
        void main() {
          vec4 wPos = modelMatrix * vec4(position, 1.0);
          vec2 xz = wPos.xz + uOriginOffset.xz;
          float w1 = sin(xz.x * 0.085 + uTime * 1.45) * cos(xz.y * 0.072 - uTime * 1.12) * 0.65;
          float w2 = sin((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.24;
          wPos.y += w1 + w2;
          vWorldPos = wPos.xyz + uOriginOffset;
          vWaveSlope = vec2(
            cos(xz.x * 0.085 + uTime * 1.45) * 0.18 + cos((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.12,
            -sin(xz.y * 0.072 - uTime * 1.12) * 0.16 - cos((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.12
          );
          gl_Position = projectionMatrix * viewMatrix * wPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uWaterColor;
        uniform vec3 uFogColor;
        uniform vec3 uCameraWorldPos;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;

        void main() {
          vec3 toSurf = vWorldPos - uCameraWorldPos;
          float dist = max(length(toSurf), 0.001);
          vec3 viewDir = toSurf / dist;

          // Strictly NaN-safe refracted normal with multi-octave surface wave ripple perturbation
          vec3 rawSurfN = vec3(vWaveSlope.x, -1.0, vWaveSlope.y);
          vec3 surfN = rawSurfN / max(length(rawSurfN), 0.0001);
          float cosTheta = clamp(dot(viewDir, -surfN), 0.0, 1.0);
          float rippleA = 0.5 + 0.5 * sin(vWorldPos.x * 0.42 + uTime * 2.0 + sin(vWorldPos.z * 0.26 - uTime * 1.1) * 1.4);
          float rippleB = 0.5 + 0.5 * cos(vWorldPos.z * 0.54 - vWorldPos.x * 0.28 - uTime * 1.65);
          float rippleWeb = clamp(rippleA * 0.58 + rippleB * 0.42, 0.0, 1.0);

          // Organic rippled Snell's Window falloff so overhead zenith never blows out into a solid white orb
          float rippledCos = clamp(cosTheta + (rippleWeb - 0.5) * 0.14, 0.0, 1.0);
          float snellWindow = smoothstep(0.28, 0.88, rippledCos);

          // Fractured solar refraction shimmer broken up by surface wave facets (below bloom washout threshold)
          vec3 sunD = uSunDir / max(length(uSunDir), 0.0001);
          float sunAlign = clamp(dot(viewDir, sunD), 0.0001, 1.0);
          float sunHalo = pow(sunAlign, 10.0) * snellWindow * (0.45 + 0.55 * rippleWeb);
          float sunSparkle = pow(sunAlign, 36.0) * snellWindow * pow(clamp(rippleWeb, 0.0001, 1.0), 1.8);

          vec3 skyRefract = mix(uWaterColor * 1.12, vec3(0.36, 0.82, 0.90), 0.46)
            + uSunColor * (0.11 + 0.34 * sunHalo + 0.42 * sunSparkle);
          vec3 totalInternalReflect = mix(uFogColor * 0.92, uWaterColor * 0.62, rippleWeb * 0.38);
          vec3 col = mix(totalInternalReflect, skyRefract, snellWindow);

          // Smooth outer horizon fade merging seamlessly into uFogColor with zero hard disc edge
          float horizDist = length(vWorldPos.xz - uCameraWorldPos.xz);
          float horizonFade = 1.0 - smoothstep(65.0, 265.0, horizDist);
          float colorMerge = smoothstep(0.0, 0.78, horizonFade);
          col = mix(uFogColor, col, colorMerge);

          // Smoothly fade surface canopy to exact 0.0 in deep water (zero abyssal glow at -450m!)
          float depthFade = 1.0 - smoothstep(15.0, 140.0, max(-uCameraWorldPos.y, 0.0));
          float smoothAlpha = horizonFade * horizonFade;
          float alpha = clamp(smoothAlpha * (0.20 + 0.54 * snellWindow) * depthFade, 0.0, 0.80);
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(1.12)), alpha);
        }
      `,
    });

    this.surfaceMesh = new THREE.Mesh(geo, this.surfaceMat);
    this.surfaceMesh.name = 'Ironreef_OceanSurfaceCanopy';
    this.surfaceMesh.position.set(0, 0, 0);
    this.surfaceMesh.frustumCulled = false;
    this.surfaceMesh.userData.isVFX = true;
    this.surfaceMesh.userData.isVistaLayer = true;
    this.root.add(this.surfaceMesh);
  }

  _initGodRays(count) {
    this.crepuscularRays = createCrepuscularSunRays(this.sharedUniforms, {
      sheetCount: Math.max(14, Math.min(18, Math.floor(count) || 16)),
    });
    this.godRayGroup = this.crepuscularRays.group;
    this.godRaySlots = this.crepuscularRays.sheets || [];
    this.godRayMat = this.crepuscularRays.material || null;
    this.root.add(this.godRayGroup);
  }

  _initMarineSnow(count) {
    const boxSize = 110.0;
    const basePos = new Float32Array(count * 3);
    const seedAttr = new Float32Array(count * 3); // x: phase, y: size, z: biolum tendency

    let s = 918273645 >>> 0;
    const rand = () => {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 0xffffffff;
    };

    for (let i = 0; i < count; i++) {
      basePos[i * 3 + 0] = (rand() - 0.5) * boxSize;
      basePos[i * 3 + 1] = (rand() - 0.5) * boxSize;
      basePos[i * 3 + 2] = (rand() - 0.5) * boxSize;

      seedAttr[i * 3 + 0] = rand() * Math.PI * 2;
      seedAttr[i * 3 + 1] = 0.65 + rand() * 1.45;
      seedAttr[i * 3 + 2] = rand();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedAttr, 3));

    this.marineSnowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uCameraScenePos: { value: new THREE.Vector3(0, -18, 0) },
        uOriginOffset: this.sharedUniforms.uOriginOffset,
        uBoxSize: { value: boxSize },
        uBiolumIntensity: this.sharedUniforms.uBiolumIntensity,
        uWaterColor: this.sharedUniforms.uWaterColor,
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.0) : 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform vec3 uCameraScenePos;
        uniform vec3 uOriginOffset;
        uniform float uBoxSize;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vBiolumMix;
        varying float vHuePick;
        varying float vPulse;

        void main() {
          float halfBox = uBoxSize * 0.5;
          // Organic slow marine drift + gentle rising/sinking currents
          vec3 drift = vec3(
            sin(uTime * 0.28 + aSeed.x) * 2.4 + uTime * 0.45,
            cos(uTime * 0.22 + aSeed.x * 1.3) * 1.6 - uTime * 0.18,
            cos(uTime * 0.25 + aSeed.x * 0.8) * 2.4
          );

          // Wrap particle volume infinitely around camera with zero CPU updates
          vec3 worldSeed = position + drift - uOriginOffset;
          vec3 rel = mod(worldSeed - uCameraScenePos + halfBox, uBoxSize) - halfBox;
          vec3 scenePos = uCameraScenePos + rel;

          // Keep motes submerged below ocean surface Y=0
          float worldY = scenePos.y + uOriginOffset.y;
          float submergedMask = 1.0 - smoothstep(-2.5, 0.0, worldY);

          float dist = length(rel);
          float distFade = (1.0 - smoothstep(halfBox * 0.55, halfBox * 0.96, dist)) * smoothstep(3.2, 7.5, dist);
          vAlpha = distFade * submergedMask;

          float depth = max(-worldY, 0.0);
          vBiolumMix = smoothstep(95.0, 290.0, depth);
          vHuePick = aSeed.z;
          vPulse = 0.65 + 0.35 * sin(uTime * (1.8 + aSeed.z * 2.2) + aSeed.x);

          vec4 mvPos = modelViewMatrix * vec4(scenePos, 1.0);
          float ptSize = (2.0 + aSeed.y * 2.8) * uPixelRatio * (26.0 / max(-mvPos.z, 3.8));
          gl_PointSize = clamp(ptSize, 1.2, 7.2);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uBiolumIntensity;
        uniform vec3 uWaterColor;
        varying float vAlpha;
        varying float vBiolumMix;
        varying float vHuePick;
        varying float vPulse;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv);
          if (r > 0.5) discard;
          float bokeh = pow(clamp(1.0 - r * 2.0, 0.0, 1.0), 2.4);

          // Soft depth-tinted bokeh motes (#7dd3fc shallow -> abyssal cyan / warm hydrothermal ash)
          vec3 shallowCol = mix(vec3(0.49, 0.83, 0.99), uWaterColor * 1.25 + vec3(0.18), 0.42);
          vec3 bioCyan = vec3(0.16, 0.78, 0.96) * 1.12;
          vec3 warmAsh = vec3(0.68, 0.54, 0.46) * 0.95;
          vec3 deepCol = mix(bioCyan, warmAsh, smoothstep(0.55, 0.92, vHuePick));

          float deepFactor = clamp(vBiolumMix * 0.85 + uBiolumIntensity * 0.30, 0.0, 1.0);
          vec3 col = mix(shallowCol, deepCol, deepFactor) * vPulse;
          float a = clamp(bokeh * vAlpha * mix(0.24, 0.36, deepFactor), 0.0, 0.36);
          if (a < 0.008) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(2.4)), a);
        }
      `,
    });

    this.marineSnowPoints = new THREE.Points(geo, this.marineSnowMat);
    this.marineSnowPoints.name = 'Ironreef_MarineSnowPlankton';
    this.marineSnowPoints.frustumCulled = false;
    this.marineSnowPoints.userData.isVFX = true;
    this.root.add(this.marineSnowPoints);
  }

  /**
   * Dedicated zero-allocation GPU billowing dark mineral black-smoker puff pool.
   * Uses NormalBlending so dense dark hydrothermal smoke clouds read crisply in deep trenches,
   * rising 12-26m while expanding and showing warm 1800K chimney-mouth underglow.
   */
  _initVentPlumeSystem(maxPuffs = 320) {
    this._maxVentPuffs = Math.max(64, Math.floor(maxPuffs));
    this._puffCursor = 0;
    this._puffPos = new Float32Array(this._maxVentPuffs * 3);
    this._puffParams = new Float32Array(this._maxVentPuffs * 4); // age01, baseSize, spinPhase, heat01
    this._puffVel = new Float32Array(this._maxVentPuffs * 3);
    this._puffAge = new Float32Array(this._maxVentPuffs);
    this._puffMaxAge = new Float32Array(this._maxVentPuffs);

    for (let i = 0; i < this._maxVentPuffs; i++) {
      this._puffPos[i * 3 + 1] = -99999;
      this._puffParams[i * 4 + 0] = 1.0;
      this._puffAge[i] = 0;
      this._puffMaxAge[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._puffPos, 3));
    geo.setAttribute('aPuff', new THREE.BufferAttribute(this._puffParams, 4));

    this.ventPlumeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uFogColor: this.sharedUniforms.uFogColor,
        uFogDensity: this.sharedUniforms.uFogDensity,
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.0) : 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPuff;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAge01;
        varying float vPhase;
        varying float vHeat01;
        varying float vCamDist;

        void main() {
          vAge01 = clamp(aPuff.x, 0.0, 1.0);
          vPhase = aPuff.z;
          vHeat01 = clamp(aPuff.w, 0.0, 1.0);

          if (vAge01 >= 0.999) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vCamDist = max(-mvPos.z, 0.5);
          // Expand thick volcanic mineral plume smoothly as it billows upward from chimney fissures
          float expand = 1.0 + vAge01 * 2.65;
          float worldDiam = aPuff.y * expand;
          float ptSize = worldDiam * 240.0 * uPixelRatio / max(vCamDist, 2.2);
          gl_PointSize = clamp(ptSize, 3.0, 160.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying float vAge01;
        varying float vPhase;
        varying float vHeat01;
        varying float vCamDist;

        void main() {
          if (vAge01 >= 0.999) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv);
          if (r >= 0.5) discard;

          // Billowing rotating procedural smoke lobes with strict 0-alpha outer border
          float ang = vPhase + vAge01 * 1.45;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
          float lobe = 0.5 + 0.28 * sin(ruv.x * 11.5 + vPhase) * cos(ruv.y * 10.5 - vPhase)
                     + 0.22 * cos((ruv.x - ruv.y) * 16.0 + uTime * 0.9);
          float radialSoft = 1.0 - smoothstep(0.06, 0.50, r + (0.5 - lobe) * 0.14);

          float fadeIn = smoothstep(0.0, 0.14, vAge01);
          float fadeOut = 1.0 - smoothstep(0.52, 1.0, vAge01);
          float fogAtten = exp(-clamp(max(0.0, vCamDist - 25.0) * uFogDensity * 0.85, 0.0, 4.5));

          // Dense dark volcanic sulfide mineral smoke + intense 1800K magma under-illumination near mouth (vAge01 < 0.30)
          vec3 darkCore = vec3(0.032, 0.036, 0.048);
          vec3 mineralRim = vec3(0.11, 0.13, 0.16);
          vec3 smokeCol = mix(mineralRim, darkCore, 1.0 - smoothstep(0.04, 0.45, r));

          float mouthGlow = (1.0 - smoothstep(0.0, 0.30, vAge01)) * vHeat01 * smoothstep(0.08, 0.48, uv.y + 0.38);
          smokeCol += vec3(1.18, 0.42, 0.06) * mouthGlow * 1.35;

          // Merge distant smoke softly into deep trench fog
          smokeCol = mix(uFogColor * 0.80, smokeCol, clamp(fogAtten, 0.20, 1.0));

          float alpha = clamp(radialSoft * fadeIn * fadeOut * fogAtten * 0.86, 0.0, 0.90);
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(clamp(max(smokeCol, vec3(0.0)), vec3(0.0), vec3(6.0)), alpha);
        }
      `,
    });

    this.ventPlumePoints = new THREE.Points(geo, this.ventPlumeMat);
    this.ventPlumePoints.name = 'Ironreef_HydrothermalBlackSmokers';
    this.ventPlumePoints.frustumCulled = false;
    this.ventPlumePoints.userData.isVFX = true;
    this.root.add(this.ventPlumePoints);
  }

  _spawnVentSmokePuff(sx, sy, sz, {
    baseSize = 1.35,
    riseSpeed = 3.2,
    lifeSec = 5.6,
    heat01 = 0.85,
  } = {}) {
    const i = this._puffCursor;
    this._puffCursor = (this._puffCursor + 1) % this._maxVentPuffs;

    this._puffPos[i * 3 + 0] = sx + (Math.random() - 0.5) * 0.9;
    this._puffPos[i * 3 + 1] = sy + (Math.random() - 0.5) * 0.45;
    this._puffPos[i * 3 + 2] = sz + (Math.random() - 0.5) * 0.9;

    const driftAng = Math.random() * Math.PI * 2;
    const driftSpd = 0.25 + Math.random() * 0.65;
    this._puffVel[i * 3 + 0] = Math.cos(driftAng) * driftSpd;
    this._puffVel[i * 3 + 1] = riseSpeed * (0.85 + Math.random() * 0.35);
    this._puffVel[i * 3 + 2] = Math.sin(driftAng) * driftSpd;

    const dur = Math.max(1.5, lifeSec * (0.82 + Math.random() * 0.36));
    this._puffAge[i] = 0.001;
    this._puffMaxAge[i] = dur;

    this._puffParams[i * 4 + 0] = 0.001;
    this._puffParams[i * 4 + 1] = baseSize * (0.8 + Math.random() * 0.45);
    this._puffParams[i * 4 + 2] = Math.random() * Math.PI * 2;
    this._puffParams[i * 4 + 3] = heat01;
  }

  _updateVentPlumePuffs(dt) {
    if (!this.ventPlumePoints || dt <= 0) return;
    let dirty = false;
    const t = this._elapsedSec;
    for (let i = 0; i < this._maxVentPuffs; i++) {
      const maxAge = this._puffMaxAge[i];
      if (maxAge <= 0) continue;
      dirty = true;
      const nextAge = this._puffAge[i] + dt;
      if (nextAge >= maxAge) {
        this._puffAge[i] = 0;
        this._puffMaxAge[i] = 0;
        this._puffPos[i * 3 + 1] = -99999;
        this._puffParams[i * 4 + 0] = 1.0;
        continue;
      }
      this._puffAge[i] = nextAge;
      const age01 = nextAge / maxAge;
      const phase = this._puffParams[i * 4 + 2];

      // Gentle buoyant turbulent curl as smoke plume rises 12-26m above vent chimney
      const curlX = Math.sin(t * 0.85 + phase + age01 * 4.5) * 0.55;
      const curlZ = Math.cos(t * 0.78 + phase * 1.3 + age01 * 4.2) * 0.55;
      const buoyDecel = 1.0 - age01 * 0.32;

      this._puffPos[i * 3 + 0] += (this._puffVel[i * 3 + 0] + curlX) * dt;
      this._puffPos[i * 3 + 1] += this._puffVel[i * 3 + 1] * buoyDecel * dt;
      this._puffPos[i * 3 + 2] += (this._puffVel[i * 3 + 2] + curlZ) * dt;
      this._puffParams[i * 4 + 0] = age01;
    }

    if (dirty) {
      this.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
      this.ventPlumePoints.geometry.attributes.aPuff.needsUpdate = true;
    }
  }

  /**
   * Synchronize active hydrothermal vent black-smoker clouds, 1800K magma embers,
   * and rising silvery-cyan micro-bubble columns for vents within 260m of camera,
   * plus gentle rising ambient reef micro-bubbles in shallow waters.
   */
  syncHydrothermalVentPlumes(worldVents = [], floatingOrigin = null, dt = 0.016) {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    const rate = Math.max(0.1, this._ventEmissionScale);

    const camW = this.sharedUniforms.uCameraWorldPos.value;
    const ox = this.sharedUniforms.uOriginOffset.value.x;
    const oy = this.sharedUniforms.uOriginOffset.value.y;
    const oz = this.sharedUniforms.uOriginOffset.value.z;
    const maxDistSq = 260.0 * 260.0;

    this._seenVentKeys.clear();
    this._nearestVentsTmp.length = 0;
    let activeCount = 0;

    if (Array.isArray(worldVents)) {
      for (let i = 0; i < worldVents.length; i++) {
        const vent = worldVents[i];
        if (!vent) continue;

        const vx = Number.isFinite(vent.x) ? vent.x : (Array.isArray(vent.position) ? vent.position[0] : NaN);
        const vy = Number.isFinite(vent.y) ? vent.y : (Array.isArray(vent.position) ? vent.position[1] : NaN);
        const vz = Number.isFinite(vent.z) ? vent.z : (Array.isArray(vent.position) ? vent.position[2] : NaN);
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) continue;

        const dx = vx - camW.x;
        const dy = vy - camW.y;
        const dz = vz - camW.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > maxDistSq) continue;

        activeCount++;
        const key = vent.id != null ? String(vent.id) : `${Math.round(vx)}:${Math.round(vz)}`;
        this._seenVentKeys.add(key);

        let timer = this._ventTimers.get(key);
        if (!timer) {
          timer = {
            smokeCd: Math.random() * 0.12,
            emberCd: Math.random() * 0.25,
            bubbleCd: Math.random() * 0.28,
          };
          this._ventTimers.set(key, timer);
        }

        timer.smokeCd -= safeDt;
        timer.emberCd -= safeDt;
        timer.bubbleCd -= safeDt;

        // Convert vent world coordinates to scene-local coordinates
        if (floatingOrigin && typeof floatingOrigin.worldToScene === 'function') {
          floatingOrigin.worldToScene(vx, vy, vz, _vA);
        } else {
          _vA.set(vx - ox, vy - oy, vz - oz);
        }
        const scale = Number.isFinite(vent.scale) && vent.scale > 0.1 ? vent.scale : 1.0;
        const mouthX = _vA.x;
        const mouthY = _vA.y + 5.2 * scale;
        const mouthZ = _vA.z;

        if (distSq < 115.0 * 115.0) {
          this._nearestVentsTmp.push({ distSq, x: mouthX, y: mouthY + 0.8, z: mouthZ, phase: (vx * 0.13 + vz * 0.09) });
        }

        // 1. Thick overlapping dark mineral black-smoker clouds rising straight from glowing fissures
        if (timer.smokeCd <= 0) {
          timer.smokeCd = (0.075 + Math.random() * 0.025) / rate;
          const puffCount = rate >= 1.05 ? 3 : 2;
          for (let p = 0; p < puffCount; p++) {
            this._spawnVentSmokePuff(
              mouthX + (Math.random() - 0.5) * 0.85 * scale,
              mouthY + (Math.random() - 0.35) * 0.55 * scale,
              mouthZ + (Math.random() - 0.5) * 0.85 * scale,
              {
                baseSize: (2.0 + Math.random() * 1.2) * Math.min(scale, 1.45),
                riseSpeed: 2.3 + Math.random() * 1.25,
                lifeSec: 4.5 + Math.random() * 1.8,
                heat01: 0.95,
              }
            );
          }
        }

        // 2. Glowing 1800K orange magma embers (#ff6b14) near chimney mouths
        if (timer.emberCd <= 0 && distSq < 185 * 185) {
          timer.emberCd = (0.26 + Math.random() * 0.14) / rate;
          this.vfxPool.spawnBurst(
            {
              x: mouthX + (Math.random() - 0.5) * 1.4 * scale,
              y: mouthY - 0.4 * scale,
              z: mouthZ + (Math.random() - 0.5) * 1.4 * scale,
            },
            {
              hex: '#ff6b14',
              hdrBoost: 2.6,
              count: Math.max(2, Math.round(4 * rate)),
              speed: 1.6,
              spread: 0.85,
              upBias: 2.8,
              lifeSec: 1.45,
              gravity: 0.85, // Buoyant upward thermal draft
            }
          );
        }

        // 3. Rising silvery-cyan hydrothermal micro-bubble columns
        if (timer.bubbleCd <= 0 && distSq < 210 * 210) {
          timer.bubbleCd = (0.30 + Math.random() * 0.16) / rate;
          this.vfxPool.spawnBurst(
            {
              x: mouthX + (Math.random() - 0.5) * 2.2 * scale,
              y: _vA.y + 4.8 * scale,
              z: mouthZ + (Math.random() - 0.5) * 2.2 * scale,
            },
            {
              hex: '#a5f3fc',
              hdrBoost: 1.35,
              count: Math.max(2, Math.round(5 * rate)),
              speed: 0.9,
              spread: 0.65,
              upBias: 2.4,
              lifeSec: 2.15,
              gravity: 2.1, // Crisp rising micro-bubble column
            }
          );
        }
      }
    }

    // Prune timers for vents no longer within 260m range
    for (const key of this._ventTimers.keys()) {
      if (!this._seenVentKeys.has(key)) {
        this._ventTimers.delete(key);
      }
    }

    // 4. Gentle rising ambient reef micro-bubbles in shallow sunlit waters (< 95m depth)
    const camDepthM = Math.max(0, -camW.y);
    if (camDepthM < 95.0) {
      this._ambientBubbleCd -= safeDt;
      if (this._ambientBubbleCd <= 0) {
        this._ambientBubbleCd = (0.52 + Math.random() * 0.34) / rate;
        const ang = Math.random() * Math.PI * 2;
        const rad = 14.0 + Math.random() * 26.0;
        const bWorldX = camW.x + Math.cos(ang) * rad;
        const bWorldY = Math.min(-4.0, camW.y - 4.0 - Math.random() * 8.0);
        const bWorldZ = camW.z + Math.sin(ang) * rad;
        if (floatingOrigin && typeof floatingOrigin.worldToScene === 'function') {
          floatingOrigin.worldToScene(bWorldX, bWorldY, bWorldZ, _vB);
        } else {
          _vB.set(bWorldX - ox, bWorldY - oy, bWorldZ - oz);
        }
        this.vfxPool.spawnBurst(_vB, {
          hex: '#bae6fd',
          hdrBoost: 0.85,
          count: Math.max(2, Math.round(3 * rate)),
          speed: 0.42,
          spread: 0.50,
          upBias: 1.50,
          lifeSec: 2.2,
          gravity: 1.55,
        });
      }
    }

    // Assign 3 pooled warm 1800K magma PointLights to the nearest active vents for real-time rock glow
    if (this._ventLights && this._ventLights.length > 0) {
      if (this._nearestVentsTmp.length > 1) {
        this._nearestVentsTmp.sort((a, b) => a.distSq - b.distSq);
      }
      const depthGain = THREE.MathUtils.smoothstep(Math.max(0, -camW.y), 160.0, 360.0);
      for (let i = 0; i < this._ventLights.length; i++) {
        const pl = this._ventLights[i];
        const nv = this._nearestVentsTmp[i];
        if (nv && depthGain > 0.05) {
          const flicker = 0.82 + 0.18 * Math.sin(this._elapsedSec * 7.4 + nv.phase) * Math.cos(this._elapsedSec * 4.3 + nv.phase * 1.7);
          const distFade = 1.0 - THREE.MathUtils.smoothstep(Math.sqrt(nv.distSq), 65.0, 115.0);
          pl.position.set(nv.x, nv.y, nv.z);
          pl.intensity = 22.0 * flicker * depthGain * distFade;
        } else {
          pl.intensity = 0.0;
        }
      }
    }

    return activeCount;
  }

  /**
   * Dynamically scale marine snow draw range, visible god-ray shaft count,
   * and hydrothermal plume emission rate for 'auto' | 'ultra' | 'high' | 'balanced'.
   */
  setQualityTier(tier = 'auto') {
    const raw = String(tier || 'auto').trim().toLowerCase();
    const isNarrowMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 768 || (window.matchMedia?.('(pointer: coarse)')?.matches && window.innerWidth <= 960));
    const key =
      raw === 'performance'
        ? 'balanced'
        : raw === 'auto' && isNarrowMobile
          ? 'mobile'
          : VFX_QUALITY_TIERS[raw]
            ? raw
            : 'auto';
    const cfg = VFX_QUALITY_TIERS[key];
    this.qualityTier = cfg.tier;

    // 1. Scale marine snow GPU Points draw range cleanly with zero buffer reallocation
    const snowCount = Math.max(100, Math.round(this._maxMarineSnowCount * cfg.marineSnowRatio));
    if (this.marineSnowPoints?.geometry) {
      this.marineSnowPoints.geometry.setDrawRange(0, snowCount);
    }

    // 2. Scale visible fractured crepuscular ray-sheet count cleanly by quality tier
    const rayTier = this.crepuscularRays?.setQualityTier?.(cfg.tier);
    this._activeGodRayCount = rayTier?.activeSheets ?? Math.min(this.godRaySlots.length, cfg.godRayCount);

    // 3. Scale hydrothermal plume & ambient bubble emission rate
    this._ventEmissionScale = cfg.ventEmissionRate;

    return {
      tier: this.qualityTier,
      marineSnowDrawCount: snowCount,
      godRayCount: this._activeGodRayCount,
      ventEmissionRate: this._ventEmissionScale,
    };
  }

  /**
   * Apply Desktop-First / Mobile optics multipliers for volumetric god-rays and 3200K floodlight shafts.
   */
  setOpticsBoost({ godRayIntensity = 1.0, floodDustIntensity = 1.0 } = {}) {
    this._godRayOpticsMult = THREE.MathUtils.clamp(Number(godRayIntensity) || 1.0, 0.35, 2.0);
    this._floodDustOpticsMult = THREE.MathUtils.clamp(Number(floodDustIntensity) || 1.0, 0.35, 2.0);
    this.crepuscularRays?.setIntensityMult?.(this._godRayOpticsMult);
    return {
      godRayIntensity: this._godRayOpticsMult,
      floodDustIntensity: this._floodDustOpticsMult,
    };
  }

  _initSonarShell() {
    const geo = new THREE.SphereGeometry(1.0, 40, 28);
    this.sonarShellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: this.sharedUniforms.uSonarColor,
        uAlpha: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vViewNrm;
        varying vec3 vViewDir;
        varying float vLocalY;
        void main() {
          vLocalY = position.y;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vec3 vn = normalMatrix * normal;
          vViewNrm = vn / max(length(vn), 0.0001);
          vViewDir = (-mvPos.xyz) / max(length(mvPos.xyz), 0.0001);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec3 vViewNrm;
        varying vec3 vViewDir;
        varying float vLocalY;
        void main() {
          float ndotv = abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001)));
          float rim = pow(clamp(1.0 - ndotv, 0.0001, 1.0), 4.6);
          float vertBand = smoothstep(-0.35, 0.15, vLocalY) * (1.0 - smoothstep(0.55, 0.96, vLocalY));
          float a = rim * vertBand * uAlpha * 0.095;
          if (a < 0.004) discard;
          gl_FragColor = vec4(clamp(max(uColor * 1.05, vec3(0.0)), vec3(0.0), vec3(1.8)), a);
        }
      `,
    });

    this.sonarShellMesh = new THREE.Mesh(geo, this.sonarShellMat);
    this.sonarShellMesh.name = 'Ironreef_SonarAcousticShell';
    this.sonarShellMesh.visible = false;
    this.sonarShellMesh.frustumCulled = false;
    this.sonarShellMesh.userData.isVFX = true;
    this.root.add(this.sonarShellMesh);
  }

  /**
   * Attach dual shoulder 3200K tungsten volumetric floodlight cones backed by the constant
   * pre-allocated SpotLight pool (zero runtime THREE.SpotLight scene additions => zero shader freezes!).
   */
  attachMechFloodlights(mechId, mechRoot, {
    useSpotLights = true,
    shoulderOffsetX = 0.92,
    shoulderOffsetY = 3.25,
    shoulderOffsetZ = -0.55,
    beamLength = 30.0,
    beamRadius = 5.4,
    colorHex = '#ffdfa3',
    range = 95,
    priority = null,
    enabled = true,
  } = {}) {
    if (!mechRoot) return null;
    if (this._floodlights.has(mechId)) {
      this.detachMechFloodlights(mechId);
    }

    const group = new THREE.Group();
    group.name = `Ironreef_Floodlights_${mechId}`;

    // Cone geometry oriented along -Z (mech forward!)
    const coneGeo = new THREE.CylinderGeometry(0.16, beamRadius, beamLength, 20, 1, true);
    coneGeo.translate(0, -beamLength * 0.5, 0);
    coneGeo.rotateX(-Math.PI * 0.5); // apex at 0, widens toward -Z

    // High Fresnel power + gentle axial fade keep cones whisper-soft in sunlit shallows (never opaque tubes)
    const leftMat = createVolumetricBeamMaterial({
      colorHex,
      opacity: 0.045,
      fresnelPower: 2.75,
      axialStart: 0.12,
      axialEnd: 0.88,
    });
    const rightMat = leftMat.clone();

    const leftCone = new THREE.Mesh(coneGeo, leftMat);
    leftCone.position.set(-shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
    leftCone.userData.isVFX = true;

    const rightCone = new THREE.Mesh(coneGeo, rightMat);
    rightCone.position.set(shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
    rightCone.userData.isVFX = true;

    group.add(leftCone, rightCone);
    leftCone.visible = Boolean(enabled);
    rightCone.visible = Boolean(enabled);
    group.visible = true;
    mechRoot.add(group);

    const lightPriority = priority != null ? Number(priority) : (mechId === 'p1' ? 10 : 1);
    const leftPoolId = `${mechId}:L`;
    const rightPoolId = `${mechId}:R`;
    if (useSpotLights && this._spotLightPool) {
      this._spotLightPool.assign(leftPoolId, { color: colorHex, distance: range, priority: lightPriority, enabled: Boolean(enabled), intensity: 0 });
      this._spotLightPool.assign(rightPoolId, { color: colorHex, distance: range, priority: lightPriority, enabled: Boolean(enabled), intensity: 0 });
    }

    const rec = {
      group,
      mechRoot,
      leftCone,
      rightCone,
      leftMat,
      rightMat,
      leftPoolId,
      rightPoolId,
      leftOriginLocal: new THREE.Vector3(-shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ),
      rightOriginLocal: new THREE.Vector3(shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ),
      leftTargetLocal: new THREE.Vector3(-shoulderOffsetX * 0.35, shoulderOffsetY - 1.4, shoulderOffsetZ - 26),
      rightTargetLocal: new THREE.Vector3(shoulderOffsetX * 0.35, shoulderOffsetY - 1.4, shoulderOffsetZ - 26),
      colorHex,
      range: Number(range) || 95,
      priority: lightPriority,
      enabled: Boolean(enabled),
      hasSpotLights: Boolean(useSpotLights),
    };
    this._floodlights.set(mechId, rec);
    return rec;
  }

  detachMechFloodlights(mechId) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return;
    if (this._spotLightPool) {
      this._spotLightPool.release(rec.leftPoolId);
      this._spotLightPool.release(rec.rightPoolId);
    }
    if (rec.group.parent) rec.group.parent.remove(rec.group);
    rec.leftCone.geometry.dispose();
    rec.leftMat.dispose();
    rec.rightMat.dispose();
    this._floodlights.delete(mechId);
  }

  getSpotLightPoolStats() {
    return this._spotLightPool ? this._spotLightPool.getStats() : null;
  }

  setSpotLightFocus(scenePos) {
    if (!scenePos) {
      this._spotLightFocus = null;
      return;
    }
    if (!this._spotLightFocus) this._spotLightFocus = new THREE.Vector3();
    if (Array.isArray(scenePos)) {
      this._spotLightFocus.set(scenePos[0] ?? 0, scenePos[1] ?? -18, scenePos[2] ?? 0);
    } else {
      this._spotLightFocus.set(scenePos.x ?? 0, scenePos.y ?? -18, scenePos.z ?? 0);
    }
  }

  /**
   * Attach twin dorsal hydro-jet thruster plumes pointing aft (+Z) on a Diver-Mech.
   * Plume length, HDR brightness, and cavitation bubbles scale dynamically with swim speed & boost.
   */
  attachMechThrusters(mechId, mechRoot, opts = {}) {
    return attachV7MechThrusters(this._thrusters, mechId, mechRoot, createVolumetricBeamMaterial, opts);
  }

  updateMechThrusters(mechId, speedMps = 0, boostActive = false, colorHex = '#38bdf8', dt = 0.016, scenePos = null, hovering = false) {
    updateV7MechThrusters(this._thrusters, mechId, {
      speedMps,
      boostActive,
      hovering,
      colorHex,
      dt,
      elapsedSec: this._elapsedSec,
      scenePos,
      spawnBurst: (pos, cfg) => this.vfxPool.spawnBurst(pos, cfg),
    });
  }

  detachMechThrusters(mechId) {
    detachV7MechThrusters(this._thrusters, mechId);
  }

  setFloodlightsEnabled(mechId, enabled) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return false;
    rec.enabled = Boolean(enabled);
    rec.group.visible = true;
    if (rec.leftCone) rec.leftCone.visible = rec.enabled;
    if (rec.rightCone) rec.rightCone.visible = rec.enabled;
    if (rec.hasSpotLights && this._spotLightPool) {
      this._spotLightPool.assign(rec.leftPoolId, { enabled: rec.enabled, intensity: rec.enabled ? undefined : 0.0 });
      this._spotLightPool.assign(rec.rightPoolId, { enabled: rec.enabled, intensity: rec.enabled ? undefined : 0.0 });
    }
    return rec.enabled;
  }

  toggleFloodlights(mechId) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return false;
    return this.setFloodlightsEnabled(mechId, !rec.enabled);
  }

  /**
   * Update 64-segment hydro-jet cavitation bubble ribbon trails for a diver-mech.
   */
  updateMechWake(mechId, scenePos, forwardDir, rightDir, speedMps = 0, isBoosting = false, accentHex = '#22d3ee') {
    let pair = this._mechWakes.get(mechId);
    if (!pair) {
      pair = {
        left: new SlashRibbonTrail(this.root, {
          controlPoints: 14,
          renderSegments: 64,
          hex: accentHex,
          edgeHex: '#e0f2fe',
        }),
        right: new SlashRibbonTrail(this.root, {
          controlPoints: 14,
          renderSegments: 64,
          hex: accentHex,
          edgeHex: '#e0f2fe',
        }),
      };
      this._mechWakes.set(mechId, pair);
    }

    const active = speedMps > 5.2 || isBoosting;
    if (!active) {
      pair.left.pushSample(_vA, _vB, false);
      pair.right.pushSample(_vA, _vB, false);
      return;
    }

    const px = Array.isArray(scenePos) ? scenePos[0] : scenePos.x;
    const py = Array.isArray(scenePos) ? scenePos[1] : scenePos.y;
    const pz = Array.isArray(scenePos) ? scenePos[2] : scenePos.z;
    const fx = Array.isArray(forwardDir) ? forwardDir[0] : forwardDir.x;
    const fy = Array.isArray(forwardDir) ? forwardDir[1] : forwardDir.y;
    const fz = Array.isArray(forwardDir) ? forwardDir[2] : forwardDir.z;
    const rx = Array.isArray(rightDir) ? rightDir[0] : rightDir.x;
    const ry = Array.isArray(rightDir) ? rightDir[1] : rightDir.y;
    const rz = Array.isArray(rightDir) ? rightDir[2] : rightDir.z;

    const width = isBoosting ? 0.34 : THREE.MathUtils.clamp(speedMps * 0.018, 0.14, 0.28);
    const backDist = 1.15;
    const jetHeight = 2.94;

    // Left thruster nozzle wake
    _vA.set(px - fx * backDist - rx * 0.56, py + jetHeight, pz - fz * backDist - rz * 0.56);
    _vB.set(_vA.x - rx * width, _vA.y - width * 0.25, _vA.z - rz * width);
    pair.left.pushSample(_vA, _vB, true);

    // Right thruster nozzle wake
    _vA.set(px - fx * backDist + rx * 0.56, py + jetHeight, pz - fz * backDist + rz * 0.56);
    _vB.set(_vA.x + rx * width, _vA.y - width * 0.25, _vA.z + rz * width);
    pair.right.pushSample(_vA, _vB, true);
  }

  /**
   * Update 64-segment cavitation ribbon wake behind homing torpedoes or harpoon darts (zero-GC pooled).
   */
  updateProjectileWake(projId, scenePos, velDir, { hex = '#38bdf8', edgeHex = '#ffffff', halfWidth = 0.24 } = {}) {
    // Sleek supercavitating vapor thread (55% tighter than v8 to prevent fuzzy corner smears)
    halfWidth = Math.min(Number(halfWidth) || 0.11, projId && String(projId).includes('torp') ? 0.14 : 0.11);
    let rec = this._projectileWakes.get(projId);
    if (!rec) {
      let trail = this._freeProjectileWakes.pop();
      if (!trail) {
        // Reclaim oldest active trail cleanly without allocating new GPU buffers mid-combat
        let oldestId = null;
        let oldestTs = Infinity;
        for (const [id, r] of this._projectileWakes.entries()) {
          if (r.lastSeen < oldestTs) {
            oldestTs = r.lastSeen;
            oldestId = id;
          }
        }
        if (oldestId !== null) {
          trail = this._projectileWakes.get(oldestId).trail;
          this._projectileWakes.delete(oldestId);
        } else {
          trail = new SlashRibbonTrail(this.root, {
            controlPoints: 10,
            renderSegments: 64,
            hex,
            edgeHex,
          });
        }
      }
      trail.pushSample(_vA, _vB, false);
      if (trail.mesh?.material?.color) trail.mesh.material.color.set(hex);
      if (trail.edgeMesh?.material?.color) trail.edgeMesh.material.color.set(edgeHex).multiplyScalar(1.45);
      rec = {
        trail,
        lastSeen: this._elapsedSec,
      };
      this._projectileWakes.set(projId, rec);
    }
    rec.lastSeen = this._elapsedSec;

    const px = Array.isArray(scenePos) ? scenePos[0] : scenePos.x;
    const py = Array.isArray(scenePos) ? scenePos[1] : scenePos.y;
    const pz = Array.isArray(scenePos) ? scenePos[2] : scenePos.z;
    _vC.set(
      Array.isArray(velDir) ? velDir[0] : velDir.x,
      Array.isArray(velDir) ? velDir[1] : velDir.y,
      Array.isArray(velDir) ? velDir[2] : velDir.z
    );
    if (_vC.lengthSq() < 1e-4) _vC.set(0, 0, -1);
    else _vC.normalize();

    // Build stable perpendicular vector for ribbon width
    _vA.crossVectors(_vC, _vUp);
    if (_vA.lengthSq() < 1e-4) _vA.set(1, 0, 0);
    else _vA.normalize();

    _vB.set(px + _vA.x * halfWidth, py + _vA.y * halfWidth, pz + _vA.z * halfWidth);
    _vA.set(px - _vA.x * halfWidth, py - _vA.y * halfWidth, pz - _vA.z * halfWidth);
    rec.trail.pushSample(_vA, _vB, true);
  }

  pruneStaleProjectileWakes(maxIdleSec = 0.22) {
    for (const [id, rec] of this._projectileWakes.entries()) {
      if (this._elapsedSec - rec.lastSeen > maxIdleSec) {
        rec.trail.pushSample(_vA, _vB, false);
        this._freeProjectileWakes.push(rec.trail);
        this._projectileWakes.delete(id);
      }
    }
  }

  /**
   * Emit seabed silt bursts when skimming < 3m above seabed terrain.
   */
  emitSeabedSkimSilt(mechId, mechScenePos, seabedY, speedMps, dt, biomeId = 'coral_shelf') {
    const prevCd = this._siltCooldowns.get(mechId) || 0;
    const nextCd = Math.max(0, prevCd - dt);
    this._siltCooldowns.set(mechId, nextCd);

    const px = Array.isArray(mechScenePos) ? mechScenePos[0] : mechScenePos.x;
    const py = Array.isArray(mechScenePos) ? mechScenePos[1] : mechScenePos.y;
    const pz = Array.isArray(mechScenePos) ? mechScenePos[2] : mechScenePos.z;
    const clearance = py - seabedY;
    if (clearance >= 3.0 || speedMps < 3.5 || nextCd > 0) return false;

    this._siltCooldowns.set(mechId, 0.09);
    const biomeColorMap = {
      coral_shelf: '#99d5cf',
      kelp_forest: '#4b8f7b',
      sunken_wreck: '#6e7c85',
      basalt_canyon: '#435266',
      hydrothermal_trench: '#5c4b42',
    };
    this.vfxPool.spawnBurst(
      { x: px, y: seabedY + 0.35, z: pz },
      {
        hex: biomeColorMap[biomeId] || '#7fb3b8',
        hdrBoost: 0.75,
        count: 10,
        speed: 3.2 + Math.min(speedMps * 0.14, 3.5),
        spread: 1.35,
        upBias: 1.4,
        lifeSec: 0.95,
        gravity: -0.6, // Suspended neutrally-drifting underwater silt
      }
    );
    return true;
  }

  /**
   * Glowing cabled Anchor-Harpoon tether beam connecting diver-mech winch to latched rock/enemy.
   */
  updateHarpoonTether(tetherId, startScenePos, endScenePos, tension01 = 0.65, active = true) {
    let rec = this._tethers.get(tetherId);
    if (!active) {
      if (rec) rec.group.visible = false;
      return;
    }

    if (!rec) {
      const group = new THREE.Group();
      group.name = `Ironreef_HarpoonTether_${tetherId}`;

      const coreGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 10, 1, true);
      coreGeo.translate(0, 0.5, 0);
      coreGeo.rotateX(Math.PI * 0.5);

      const sheathGeo = new THREE.CylinderGeometry(0.16, 0.14, 1.0, 12, 1, true);
      sheathGeo.translate(0, 0.5, 0);
      sheathGeo.rotateX(Math.PI * 0.5);

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const pulseMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: this.sharedUniforms.uTime,
          uColor: { value: new THREE.Color('#22d3ee') },
          uTension: { value: 0.65 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uTension;
          varying vec2 vUv;
          void main() {
            float wave = 0.5 + 0.5 * sin(vUv.y * 36.0 - uTime * (14.0 + uTension * 12.0));
            float pulse = smoothstep(0.35, 0.95, wave);
            float alpha = 0.25 + 0.65 * pulse;
            vec3 col = mix(uColor, vec3(1.0, 0.72, 0.24), clamp(uTension * 0.65, 0.0, 0.85)) * (1.2 + pulse * 1.4);
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(6.0)), alpha);
          }
        `,
      });

      const cableMesh = new THREE.Mesh(coreGeo, coreMat);
      const pulseMesh = new THREE.Mesh(sheathGeo, pulseMat);
      cableMesh.userData.isVFX = true;
      pulseMesh.userData.isVFX = true;
      group.add(cableMesh, pulseMesh);
      this.root.add(group);
      rec = { group, cableMesh, pulseMesh, coreMat, pulseMat };
      this._tethers.set(tetherId, rec);
    }

    _vA.set(
      Array.isArray(startScenePos) ? startScenePos[0] : startScenePos.x,
      Array.isArray(startScenePos) ? startScenePos[1] : startScenePos.y,
      Array.isArray(startScenePos) ? startScenePos[2] : startScenePos.z
    );
    _vB.set(
      Array.isArray(endScenePos) ? endScenePos[0] : endScenePos.x,
      Array.isArray(endScenePos) ? endScenePos[1] : endScenePos.y,
      Array.isArray(endScenePos) ? endScenePos[2] : endScenePos.z
    );

    const dist = Math.max(0.25, _vA.distanceTo(_vB));
    rec.group.visible = true;
    rec.group.position.copy(_vA);
    rec.group.lookAt(_vB);
    rec.cableMesh.scale.set(1, 1, dist);
    rec.pulseMesh.scale.set(1 + tension01 * 0.35, 1 + tension01 * 0.35, dist);
    rec.pulseMat.uniforms.uTension.value = THREE.MathUtils.clamp(tension01, 0, 1);
  }

  /**
   * Attach a sleek soft-edge Fresnel volumetric projection & diegetic chassis stagger arc rig
   * around a mech or staggered target (zero solid leg ribbon hoops or flat discs).
   */
  attachOverdriveAura(entityId, targetRoot, { radius = 2.1, height = 5.2, mode = 'overdrive' } = {}) {
    if (!targetRoot) return null;
    if (this._auras.has(entityId)) {
      this.detachOverdriveAura(entityId);
    }
    const aura = createDiegeticStaggerSparks(radius, height, this.sharedUniforms, { mode });
    if (!aura) return null;
    aura.group.name = `Ironreef_OverloadArc_${entityId}`;
    targetRoot.add(aura.group);
    const rec = { aura, root: targetRoot, mode };
    this._auras.set(entityId, rec);
    return aura;
  }

  setOverdriveAuraState(entityId, active, mode = 'overdrive') {
    const rec = this._auras.get(entityId);
    if (!rec) return;
    if (mode !== rec.mode) {
      rec.mode = mode;
      if (mode === 'stagger') {
        rec.aura.setColors(0xfef08a, 0xf97316);
      } else if (mode === 'parryable') {
        rec.aura.setColors(0xfef9c3, 0xfbbf24);
      } else if (mode === 'unblockable') {
        rec.aura.setColors(0xfecdd3, 0xef4444);
      } else {
        rec.aura.setColors(0xe0f2fe, 0x22d3ee);
      }
    }
    rec.aura.setActive(Boolean(active));
  }

  detachOverdriveAura(entityId) {
    const rec = this._auras.get(entityId);
    if (!rec) return;
    if (rec.aura.group.parent) rec.aura.group.parent.remove(rec.aura.group);
    if (typeof rec.aura.dispose === 'function') rec.aura.dispose();
    this._auras.delete(entityId);
  }

  /**
   * Spawn underwater cavitation impact burst using smooth GLSL refraction shockwaves,
   * directional velocity-stretched sparks, and buoyant cavitation bubbles (zero flat cartoon rings/stars).
   */
  spawnCavitationImpact(scenePos, camera = null, { hex, colorHex, isCrit = false, radius = 5.5, scale = 1.0 } = {}) {
    const col = hex || colorHex || '#22d3ee';
    const sc = Number.isFinite(scale) && scale > 0 ? scale : 1.0;
    const waveScale = Math.min(3.8, (isCrit ? 2.15 : 1.35) * Math.min(2.0, 0.72 + sc * 0.28) * Math.max(0.75, radius / 5.5));
    // Riot 5-tier 4-phase impact: hot amber-white core spike + crisp sparks + buoyant bubbles
    this.vfxPool.spawnBurst(scenePos, {
      hex: '#1c1917',
      hdrBoost: 0.5,
      count: Math.min(10, isCrit ? 8 : 5),
      speed: 2.2,
      spread: 0.6,
      upBias: 0.4,
      lifeSec: 0.32,
      gravity: 0.2,
    });
    this.vfxPool.spawnBurst(scenePos, {
      hex: isCrit ? '#fde68a' : '#ffedd5',
      hdrBoost: isCrit ? 2.4 : 1.75,
      count: isCrit ? 24 : Math.min(20, Math.round(12 * Math.min(sc, 1.5))),
      speed: (isCrit ? 8.2 : 5.4) * Math.min(1.35, 0.8 + sc * 0.2),
      spread: 1.0,
      upBias: 1.65,
      lifeSec: 0.62,
      gravity: 1.85,
    });
    if (this.refractionShockwaves) {
      this.refractionShockwaves.spawn(scenePos, camera, {
        colorHex: isCrit ? '#f59e0b' : col,
        scale: waveScale,
        durationSec: isCrit ? 0.44 : 0.34,
      });
      // Riot 5-tier heavy impact secondary delayed wave + white-hot core burst
      if (isCrit || sc >= 1.55) {
        this.refractionShockwaves.spawn(scenePos, camera, {
          colorHex: '#fef3c7',
          scale: waveScale * 0.62,
          durationSec: 0.24,
        });
      }
    }
    if (isCrit || sc >= 1.55) {
      this.vfxPool.spawnBurst(scenePos, {
        hex: '#fffbeb',
        hdrBoost: 3.1,
        count: Math.min(18, Math.round(10 * Math.min(sc, 1.8))),
        speed: 4.2,
        spread: 0.55,
        upBias: 0.6,
        lifeSec: 0.24,
        gravity: 0.4,
      });
    }
    if (this.velocitySparks) {
      this.velocitySparks.spawn(scenePos, {
        colorHex: isCrit ? '#fbbf24' : col,
        count: isCrit ? 18 : 10,
        speed: isCrit ? 14.5 : 10.0,
        scale: isCrit ? 1.25 : 0.88,
        lifeSec: isCrit ? 0.46 : 0.34,
        gravity: -1.6,
      });
    }
  }

  /**
   * Crisp zero-allocation directional underwater weapon muzzle flash + forward cavitation sparks & bubble puff
   * oriented along barrel aim vector `dir` directly at the barrel tip socket.
   */
  spawnMuzzleFlash(scenePos, camera = null, { colorHex = '#ff9e2c', scale = 1.0, dir = null } = {}) {
    if (!scenePos) return;
    const sc = Number.isFinite(scale) && scale > 0 ? scale : 1.0;
    const flashCol = colorHex === '#38bdf8' ? '#ff9e2c' : colorHex;
    if (this.muzzleFlashes) {
      this.muzzleFlashes.spawn(scenePos, dir, {
        colorHex: flashCol,
        scale: 0.92 * sc,
        durationSec: 0.115,
      });
    }
    if (this.velocitySparks) {
      this.velocitySparks.spawn(scenePos, {
        colorHex: '#fbbf24',
        count: Math.max(9, Math.round(11 * sc)),
        speed: 17.5 * sc,
        scale: 0.92 * sc,
        lifeSec: 0.22,
        gravity: 0.45,
        dir,
        coneSpread: 0.30,
      });
    }
    this.vfxPool.spawnBurst(scenePos, {
      hex: '#e0f2fe',
      hdrBoost: 1.15,
      count: Math.max(3, Math.round(4 * sc)),
      speed: 2.8,
      spread: 0.48,
      upBias: 1.05,
      lifeSec: 0.36,
      gravity: 1.9,
    });
  }

  spawnShockPulseDome(scenePos, camera = null, { colorHex = '#22d3ee', radius = 16.0 } = {}) {
    if (!scenePos) return;
    const waveScale = THREE.MathUtils.clamp(radius * 0.22, 1.8, 5.2);
    this.spawnShockwaveAndSparks(scenePos, camera, {
      colorHex,
      scale: waveScale,
      sparkCount: 24,
    });
    this.vfxPool.spawnBurst(scenePos, {
      hex: '#67e8f9',
      hdrBoost: 2.2,
      count: 28,
      speed: 11.5,
      spread: 1.3,
      upBias: 1.8,
      lifeSec: 0.75,
      gravity: 2.1,
    });
  }

  spawnHydroGrazeFlare(scenePos, camera = null) {
    if (!scenePos) return;
    this.spawnShockwaveAndSparks(scenePos, camera, {
      colorHex: '#38bdf8',
      scale: 0.68,
      sparkCount: 7,
    });
  }

  spawnBoostCavitationBurst(scenePos, camera = null, colorHex = '#38bdf8') {
    if (!scenePos) return;
    if (this.refractionShockwaves) {
      this.refractionShockwaves.spawn(scenePos, camera, {
        colorHex,
        scale: 1.35,
        durationSec: 0.28,
      });
    }
    this.vfxPool.spawnBurst(scenePos, {
      hex: '#bae6fd',
      hdrBoost: 1.15,
      count: 10,
      speed: 5.5,
      spread: 0.95,
      upBias: 1.6,
      lifeSec: 0.65,
      gravity: 2.2,
    });
  }

  spawnHarpoonLatchSparks(scenePos, isTerrain = false) {
    if (!scenePos) return;
    if (this.velocitySparks) {
      this.velocitySparks.spawn(scenePos, {
        colorHex: isTerrain ? '#fde68a' : '#f97316',
        count: isTerrain ? 12 : 18,
        speed: isTerrain ? 9.5 : 13.0,
        scale: isTerrain ? 0.95 : 1.2,
        lifeSec: 0.42,
        gravity: -2.0,
      });
    }
  }

  /**
   * Spawn a zero-allocation underwater refraction shockwave + velocity-stretched spark burst.
   */
  spawnShockwaveAndSparks(scenePos, camera = null, { colorHex = '#22d3ee', scale = 1.6, sparkCount = 14 } = {}) {
    if (!scenePos) return;
    const sc = Number.isFinite(scale) && scale > 0 ? scale : 1.6;
    const count = Number.isFinite(sparkCount) && sparkCount > 0 ? Math.floor(sparkCount) : 14;
    if (this.refractionShockwaves) {
      this.refractionShockwaves.spawn(scenePos, camera, {
        colorHex,
        scale: sc,
        durationSec: 0.36 + Math.min(sc * 0.06, 0.24),
      });
    }
    if (this.velocitySparks) {
      this.velocitySparks.spawn(scenePos, {
        colorHex,
        count,
        speed: 9.5 + sc * 3.4,
        scale: Math.min(1.8, 0.72 + sc * 0.24),
        lifeSec: 0.40 + Math.min(sc * 0.06, 0.24),
        gravity: -2.2,
      });
    }
  }

  /**
   * Lazily build and cache shared geometries & ShaderMaterials for distinct custom projectiles.
   */
  _ensureProjectileAssetCache() {
    if (this._projAssetCache) return this._projAssetCache;

    const uTime = this.sharedUniforms?.uTime || { value: 0.0 };

    const makeFresnelGlowMat = ({ coreHex, rimHex, pulseFreq = 0.0, pulseAmp = 0.0, opacity = 0.94, additive = true }) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTime,
          uCoreCol: { value: new THREE.Color(coreHex) },
          uRimCol: { value: new THREE.Color(rimHex) },
          uPulseFreq: { value: pulseFreq },
          uPulseAmp: { value: pulseAmp },
          uOpacity: { value: opacity },
        },
        vertexShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec3 n = normalMatrix * normal;
            vN = n / max(length(n), 0.0001);
            vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uCoreCol;
          uniform vec3 uRimCol;
          uniform float uPulseFreq;
          uniform float uPulseAmp;
          uniform float uOpacity;
          varying vec3 vN;
          varying vec3 vV;
          varying vec2 vUv;
          void main() {
            float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
            float core = pow(max(ndotv, 0.0001), 1.55);
            float rim = pow(clamp(1.0 - ndotv, 0.0001, 1.0), 1.85);
            float axialFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.74, 1.0, vUv.y));
            float pulse = 1.0 + sin(uTime * uPulseFreq + vUv.y * 12.0) * uPulseAmp;
            vec3 col = mix(uRimCol * 1.08, uCoreCol * 1.38, core) * pulse;
            col += uRimCol * rim * 0.85 * pulse;
            float alpha = clamp((0.28 + core * 0.48 + rim * 0.36) * axialFade * uOpacity, 0.0, 0.78);
            if (alpha < 0.01) discard;
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(1.85)), alpha);
          }
        `,
      });

    // Geometries aligned along +Z (slimmed open-ended tracers so zero cream-white bars blow out bloom)
    const cavOuterGeo = new THREE.CylinderGeometry(0.018, 0.055, 1.35, 10, 1, true);
    cavOuterGeo.rotateX(Math.PI * 0.5);
    const cavCoreGeo = new THREE.CylinderGeometry(0.010, 0.028, 1.05, 8, 1, true);
    cavCoreGeo.rotateX(Math.PI * 0.5);
    cavCoreGeo.translate(0, 0, 0.08);

    const plasmaOuterGeo = new THREE.CylinderGeometry(0.026, 0.072, 1.55, 10, 1, true);
    plasmaOuterGeo.rotateX(Math.PI * 0.5);
    const plasmaCoreGeo = new THREE.CylinderGeometry(0.014, 0.038, 1.22, 8, 1, true);
    plasmaCoreGeo.rotateX(Math.PI * 0.5);
    plasmaCoreGeo.translate(0, 0, 0.10);

    const railNeedleGeo = new THREE.CylinderGeometry(0.012, 0.032, 2.0, 8, 1, true);
    railNeedleGeo.rotateX(Math.PI * 0.5);
    const railSheathGeo = new THREE.CylinderGeometry(0.026, 0.062, 1.7, 8, 1, true);
    railSheathGeo.rotateX(Math.PI * 0.5);
    railSheathGeo.translate(0, 0, -0.10);

    const mortarOrbGeo = new THREE.SphereGeometry(0.36, 16, 12);
    const mortarRimGeo = new THREE.TorusGeometry(0.52, 0.048, 8, 24);

    const empBodyGeo = new THREE.SphereGeometry(0.32, 16, 12);
    empBodyGeo.scale(0.82, 0.82, 2.05);
    const empAuraGeo = new THREE.TorusGeometry(0.46, 0.042, 8, 24);

    const lanceCoreGeo = new THREE.CylinderGeometry(0.018, 0.048, 1.9, 10, 1, true);
    lanceCoreGeo.rotateX(Math.PI * 0.5);
    const lanceSheathGeo = new THREE.CylinderGeometry(0.042, 0.105, 1.65, 10, 1, true);
    lanceSheathGeo.rotateX(Math.PI * 0.5);

    const plasmaOrbGeo = new THREE.SphereGeometry(0.44, 16, 12);
    const plasmaOrbHaloGeo = new THREE.SphereGeometry(0.60, 14, 10);

    const mats = {
      cavAlphaOuter: makeFresnelGlowMat({ coreHex: '#fde68a', rimHex: '#f59e0b', pulseFreq: 18.0, pulseAmp: 0.10, opacity: 0.74 }),
      cavBravoOuter: makeFresnelGlowMat({ coreHex: '#fed7aa', rimHex: '#ea580c', pulseFreq: 18.0, pulseAmp: 0.10, opacity: 0.74 }),
      cavCore: new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending }),
      plasmaOuter: makeFresnelGlowMat({ coreHex: '#fdba74', rimHex: '#ea580c', pulseFreq: 22.0, pulseAmp: 0.16, opacity: 0.76 }),
      plasmaCore: new THREE.MeshBasicMaterial({ color: 0xfed7aa, transparent: true, opacity: 0.76, depthWrite: false, blending: THREE.AdditiveBlending }),
      railNeedle: new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.80, depthWrite: false, blending: THREE.AdditiveBlending }),
      railSheath: makeFresnelGlowMat({ coreHex: '#38bdf8', rimHex: '#0284c7', pulseFreq: 28.0, pulseAmp: 0.15, opacity: 0.54 }),
      mortarFriendly: makeFresnelGlowMat({ coreHex: '#fef08a', rimHex: '#f97316', pulseFreq: 14.0, pulseAmp: 0.26, opacity: 0.95 }),
      mortarEnemy: makeFresnelGlowMat({ coreHex: '#fca5a5', rimHex: '#ef4444', pulseFreq: 16.0, pulseAmp: 0.30, opacity: 0.96 }),
      mortarRimFriendly: makeFresnelGlowMat({ coreHex: '#fbbf24', rimHex: '#ea580c', pulseFreq: 16.0, pulseAmp: 0.35, opacity: 0.78 }),
      mortarRimEnemy: makeFresnelGlowMat({ coreHex: '#fb7185', rimHex: '#dc2626', pulseFreq: 20.0, pulseAmp: 0.38, opacity: 0.82 }),
      empShell: makeFresnelGlowMat({ coreHex: '#38bdf8', rimHex: '#a855f7', pulseFreq: 24.0, pulseAmp: 0.32, opacity: 0.94 }),
      empRing: makeFresnelGlowMat({ coreHex: '#c084fc', rimHex: '#22d3ee', pulseFreq: 28.0, pulseAmp: 0.35, opacity: 0.80 }),
      shockCore: makeFresnelGlowMat({ coreHex: '#e0f2fe', rimHex: '#22d3ee', pulseFreq: 26.0, pulseAmp: 0.16, opacity: 0.96 }),
      shockSheath: makeFresnelGlowMat({ coreHex: '#f0abfc', rimHex: '#d946ef', pulseFreq: 22.0, pulseAmp: 0.26, opacity: 0.72 }),
      orbCore: makeFresnelGlowMat({ coreHex: '#fda4af', rimHex: '#e11d48', pulseFreq: 12.0, pulseAmp: 0.22, opacity: 0.95 }),
      orbHalo: makeFresnelGlowMat({ coreHex: '#c084fc', rimHex: '#9333ea', pulseFreq: 16.0, pulseAmp: 0.28, opacity: 0.46 }),
      parryGoldCore: makeFresnelGlowMat({ coreHex: '#fef9c3', rimHex: '#f59e0b', pulseFreq: 28.0, pulseAmp: 0.28, opacity: 0.96 }),
      parryGoldSheath: makeFresnelGlowMat({ coreHex: '#fde047', rimHex: '#d97706', pulseFreq: 24.0, pulseAmp: 0.30, opacity: 0.72 }),
    };

    this._projAssetCache = {
      geos: {
        cavOuterGeo,
        cavCoreGeo,
        plasmaOuterGeo,
        plasmaCoreGeo,
        railNeedleGeo,
        railSheathGeo,
        mortarOrbGeo,
        mortarRimGeo,
        empBodyGeo,
        empAuraGeo,
        lanceCoreGeo,
        lanceSheathGeo,
        plasmaOrbGeo,
        plasmaOrbHaloGeo,
      },
      mats,
    };
    return this._projAssetCache;
  }

  /**
   * Create visually distinct, low-draw-call VFX projectile meshes (all marked userData.isVFX = true).
   */
  createCustomProjectileMesh(type, team = 'alpha') {
    const { geos, mats } = this._ensureProjectileAssetCache();
    const group = new THREE.Group();
    group.name = `Ironreef_Proj_${type}_${team}`;
    group.userData.isVFX = true;

    const addPart = (geo, mat, rotX = 0, rotY = 0) => {
      const m = new THREE.Mesh(geo, mat);
      if (rotX) m.rotation.x = rotX;
      if (rotY) m.rotation.y = rotY;
      m.userData.isVFX = true;
      m.castShadow = false;
      m.receiveShadow = false;
      group.add(m);
      return m;
    };

    if (type === 'cavitation_bolt') {
      addPart(geos.cavOuterGeo, team === 'bravo' ? mats.cavBravoOuter : mats.cavAlphaOuter);
      addPart(geos.cavCoreGeo, mats.cavCore);
    } else if (type === 'plasma_lance') {
      addPart(geos.plasmaOuterGeo, mats.plasmaOuter);
      addPart(geos.plasmaCoreGeo, mats.plasmaCore);
    } else if (type === 'rail_flechette') {
      addPart(geos.railNeedleGeo, mats.railNeedle);
      addPart(geos.railSheathGeo, mats.railSheath);
    } else if (type === 'depth_mortar' || type === 'enemy_mortar') {
      const isEnemy = type === 'enemy_mortar' || team === 'hostile';
      addPart(geos.mortarOrbGeo, isEnemy ? mats.mortarEnemy : mats.mortarFriendly);
      addPart(geos.mortarRimGeo, isEnemy ? mats.mortarRimEnemy : mats.mortarRimFriendly, Math.PI * 0.5, 0);
    } else if (type === 'emp_torpedo') {
      addPart(geos.empBodyGeo, mats.empShell);
      const ringA = addPart(geos.empAuraGeo, mats.empRing);
      ringA.position.z = 0.25;
      const ringB = addPart(geos.empAuraGeo, mats.empRing, Math.PI * 0.25, Math.PI * 0.25);
      ringB.position.z = -0.25;
    } else if (type === 'shock_lance') {
      addPart(geos.lanceCoreGeo, mats.shockCore);
      addPart(geos.lanceSheathGeo, mats.shockSheath);
    } else if (type === 'kraken_lance' || type === 'enemy_bolt') {
      addPart(geos.lanceCoreGeo, mats.parryGoldCore);
      addPart(geos.lanceSheathGeo, mats.parryGoldSheath);
    } else if (type === 'plasma_orb') {
      addPart(geos.plasmaOrbGeo, mats.orbCore);
      addPart(geos.plasmaOrbHaloGeo, mats.orbHalo);
    } else {
      addPart(geos.cavOuterGeo, team === 'bravo' ? mats.cavBravoOuter : mats.cavAlphaOuter);
      addPart(geos.cavCoreGeo, mats.cavCore);
    }

    return group;
  }

  /**
   * Toggle visibility of the pooled tactical world VFX group (e.g., hide cleanly during LookDev presets).
   */
  setTacticalVfxVisible(visible) {
    this._tacticalVfxVisible = Boolean(visible);
    if (this.tacticalGroup) {
      this.tacticalGroup.visible = this._tacticalVfxVisible && this.root.visible;
    }
  }

  /**
   * Pre-allocate zero-GC tactical world VFX pools inside `this.tacticalGroup`.
   */
  _initTacticalWorldPools() {
    const uTime = this.sharedUniforms?.uTime || { value: 0.0 };
    const markVfx = (obj) => {
      obj.userData.isVFX = true;
      obj.castShadow = false;
      obj.receiveShadow = false;
      return obj;
    };

    // Shared geometries
    const buoyGeo = new THREE.SphereGeometry(1.15, 16, 12);
    buoyGeo.scale(1.0, 1.35, 1.0);
    const collarGeo = new THREE.CylinderGeometry(0.68, 0.82, 0.95, 12);
    const beaconColGeo = new THREE.CylinderGeometry(0.12, 1.05, 12.0, 16, 1, true);
    beaconColGeo.translate(0, 6.0, 0);

    const mineBodyGeo = new THREE.IcosahedronGeometry(1.05, 1);
    const mineHaloGeo = new THREE.SphereGeometry(1.75, 16, 12);
    const mineRingGeo = new THREE.TorusGeometry(1.45, 0.06, 8, 24);
    const mineTetherGeo = new THREE.CylinderGeometry(0.045, 0.045, 14.0, 6, 1, true);
    mineTetherGeo.translate(0, -7.0, 0);

    const makeSoftZoneRingMat = (colorHex = '#f59e0b', opacity = 0.34) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime,
          uColor: { value: new THREE.Color(colorHex) },
          uOpacity: { value: opacity },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0 || r < 0.72) discard;
            float dBand = (r - 0.90) / 0.06;
            float band = exp(-(dBand * dBand));
            float ang = atan(p.y, p.x);
            float dash = 0.62 + 0.38 * smoothstep(-0.2, 0.4, sin(ang * 12.0 - uTime * 2.4));
            float alpha = clamp(band * dash * uOpacity, 0.0, 0.72);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(clamp(max(uColor * 1.45, vec3(0.0)), vec3(0.0), vec3(4.0)), alpha);
          }
        `,
      });
    const zoneDiscGeo = new THREE.PlaneGeometry(2.0, 2.0, 1, 1);
    zoneDiscGeo.rotateX(-Math.PI * 0.5);

    const canisterGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.45, 10);
    const canisterRingGeo = new THREE.TorusGeometry(1.15, 0.06, 8, 24);
    const canisterBeamGeo = new THREE.CylinderGeometry(0.18, 0.62, 18.0, 12, 1, true);
    canisterBeamGeo.translate(0, 9.0, 0);

    const decoyCoreGeo = new THREE.OctahedronGeometry(0.55, 0);
    const decoyRingGeo = new THREE.TorusGeometry(1.35, 0.055, 8, 28);
    decoyRingGeo.rotateX(Math.PI * 0.5);

    const sightCoreGeo = new THREE.CylinderGeometry(0.015, 0.024, 1.0, 8, 1, true);
    sightCoreGeo.translate(0, 0.5, 0);
    sightCoreGeo.rotateX(Math.PI * 0.5);
    const sightOuterGeo = new THREE.CylinderGeometry(0.042, 0.072, 1.0, 10, 1, true);
    sightOuterGeo.translate(0, 0.5, 0);
    sightOuterGeo.rotateX(Math.PI * 0.5);

    const weakNodeGeo = new THREE.SphereGeometry(0.76, 16, 12);
    const weakNodeRingGeo = new THREE.SphereGeometry(1.18, 16, 12);

    const vortexFunnelGeo = new THREE.CylinderGeometry(28.0, 4.5, 34.0, 32, 4, true);

    const telegraphPlaneGeo = new THREE.PlaneGeometry(2.0, 2.0, 1, 1);
    const shieldTetherCoreGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.0, 8, 1, true);
    shieldTetherCoreGeo.translate(0, 0.5, 0);
    shieldTetherCoreGeo.rotateX(Math.PI * 0.5);
    const shieldTetherOuterGeo = new THREE.CylinderGeometry(0.22, 0.22, 1.0, 10, 1, true);
    shieldTetherOuterGeo.translate(0, 0.5, 0);
    shieldTetherOuterGeo.rotateX(Math.PI * 0.5);
    const shieldHaloGeo = new THREE.SphereGeometry(1.0, 18, 12);

    // 1. Extraction Lift-Bag Rigs (pool 8)
    const extractions = [];
    for (let i = 0; i < 8; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_ExtractionRig_${i}`;
      const rigGroup = markVfx(new THREE.Group());

      const buoyMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: new THREE.Color('#f59e0b'),
        emissiveIntensity: 1.15,
        roughness: 0.35,
        metalness: 0.25,
      });
      const collarMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: new THREE.Color('#0ea5e9'),
        emissiveIntensity: 0.45,
        roughness: 0.45,
        metalness: 0.65,
      });
      const buoyMesh = markVfx(new THREE.Mesh(buoyGeo, buoyMat));
      buoyMesh.position.y = 2.0;
      const collarMesh = markVfx(new THREE.Mesh(collarGeo, collarMat));
      collarMesh.position.y = 0.65;
      rigGroup.add(buoyMesh, collarMesh);

      const beaconMat = createVolumetricBeamMaterial({
        colorHex: '#f59e0b',
        opacity: 0.09,
        fresnelPower: 2.4,
        axialStart: 0.08,
        axialEnd: 0.76,
        isGodRay: false,
      });
      const beaconMesh = markVfx(new THREE.Mesh(beaconColGeo, beaconMat));

      const ringMat = makeSoftZoneRingMat('#f59e0b', 0.36);
      const ringMesh = markVfx(new THREE.Mesh(zoneDiscGeo, ringMat));
      ringMesh.position.y = 0.25;

      group.add(rigGroup, beaconMesh, ringMesh);
      group.visible = false;
      this.tacticalGroup.add(group);
      extractions.push({ group, rigGroup, fallbackMeshes: [buoyMesh, collarMesh], hasGlb: false, buoyMat, beaconMesh, beaconMat, ringMesh, ringMat });
    }

    // 2. Magnetic Sea-Mines (pool 24)
    const mineBodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e2530,
      emissive: new THREE.Color('#450a0a'),
      emissiveIntensity: 0.45,
      roughness: 0.42,
      metalness: 0.78,
    });
    const mineTetherMat = new THREE.MeshBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const seaMines = [];
    for (let i = 0; i < 24; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_SeaMine_${i}`;
      const body = markVfx(new THREE.Group());
      const fallbackMineMesh = markVfx(new THREE.Mesh(mineBodyGeo, mineBodyMat));
      body.add(fallbackMineMesh);
      const tether = markVfx(new THREE.Mesh(mineTetherGeo, mineTetherMat));
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const halo = markVfx(new THREE.Mesh(mineHaloGeo, haloMat));
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf87171,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = markVfx(new THREE.Mesh(mineRingGeo, ringMat));
      ring.rotation.x = Math.PI * 0.5;

      group.add(body, tether, halo, ring);
      group.visible = false;
      this.tacticalGroup.add(group);
      seaMines.push({ group, body, fallbackMesh: fallbackMineMesh, hasGlb: false, tether, halo, haloMat, ring, ringMat });
    }

    // 3. Salvage Drop Canisters (pool 16)
    const canisterBodyMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color('#d97706'),
      emissiveIntensity: 1.05,
      roughness: 0.32,
      metalness: 0.62,
    });
    const salvageDrops = [];
    for (let i = 0; i < 16; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_SalvageDrop_${i}`;
      const body = markVfx(new THREE.Group());
      const fallbackCanister = markVfx(new THREE.Mesh(canisterGeo, canisterBodyMat));
      body.add(fallbackCanister);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = markVfx(new THREE.Mesh(canisterRingGeo, ringMat));
      const beamMat = createVolumetricBeamMaterial({
        colorHex: '#fbbf24',
        opacity: 0.20,
        fresnelPower: 1.9,
        axialStart: 0.05,
        axialEnd: 0.92,
      });
      const beam = markVfx(new THREE.Mesh(canisterBeamGeo, beamMat));
      group.add(body, ring, beam);
      group.visible = false;
      this.tacticalGroup.add(group);
      salvageDrops.push({ group, body, fallbackMesh: fallbackCanister, hasGlb: false, ring, ringMat, beamMat });
    }

    // 4. Acoustic Decoys (pool 10)
    const decoyCoreMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const decoys = [];
    for (let i = 0; i < 10; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_AcousticDecoy_${i}`;
      const core = markVfx(new THREE.Group());
      const fallbackCore = markVfx(new THREE.Mesh(decoyCoreGeo, decoyCoreMat));
      core.add(fallbackCore);
      const rings = [];
      for (let r = 0; r < 3; r++) {
        const rMat = new THREE.MeshBasicMaterial({
          color: 0x22d3ee,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const rMesh = markVfx(new THREE.Mesh(decoyRingGeo, rMat));
        group.add(rMesh);
        rings.push({ mesh: rMesh, mat: rMat });
      }
      group.add(core);
      group.visible = false;
      this.tacticalGroup.add(group);
      decoys.push({ group, core, fallbackMesh: fallbackCore, hasGlb: false, rings });
    }

    // 5. Siren Angler Targeting Sightlines (pool 8 — slim Fresnel + camera-near-plane faded laser beam)
    const makeSightBeamMat = (colorHex, opacity, fresnelPow = 1.6) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
          uOpacity: { value: opacity },
          uFresnelPow: { value: fresnelPow },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          varying float vViewDepth;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewDepth = max(-mv.z, 0.0);
            vec3 n = normalMatrix * normal;
            vN = n / max(length(n), 0.0001);
            vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uFresnelPow;
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          varying float vViewDepth;
          void main() {
            // Smoothly fade beam near camera lens & mech ankles so it NEVER cuts across foreground like a solid bar
            float camFade = smoothstep(5.5, 15.0, vViewDepth);
            float ndotv = clamp(abs(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001))), 0.0, 1.0);
            float softEdge = pow(max(ndotv, 0.0001), uFresnelPow);
            float axial = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));
            float alpha = clamp(softEdge * axial * camFade * uOpacity, 0.0, 0.62);
            if (alpha < 0.005) discard;
            gl_FragColor = vec4(clamp(max(uColor * 1.25, vec3(0.0)), vec3(0.0), vec3(3.2)), alpha);
          }
        `,
      });
    const sightlines = [];
    for (let i = 0; i < 8; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_SirenSightline_${i}`;
      const coreMat = makeSightBeamMat('#ffd5e5', 0.52, 1.35);
      const outerMat = makeSightBeamMat('#f43f5e', 0.22, 2.35);
      const core = markVfx(new THREE.Mesh(sightCoreGeo, coreMat));
      const outer = markVfx(new THREE.Mesh(sightOuterGeo, outerMat));
      group.add(core, outer);
      group.visible = false;
      this.tacticalGroup.add(group);
      sightlines.push({ group, core, outer, coreMat, outerMat });
    }

    // 6. Charybdis Leviathan Bioluminescent Weak Nodes (pool 8 — soft Fresnel glowing organs, zero flat discs/hoops)
    const makeWeakOrganMat = (coreHex, edgeHex, opacity, corePow = 2.2) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uCoreCol: { value: new THREE.Color(coreHex) },
          uEdgeCol: { value: new THREE.Color(edgeHex) },
          uOpacity: { value: opacity },
          uCorePow: { value: corePow },
        },
        vertexShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec3 n = normalMatrix * normal;
            vN = n / max(length(n), 0.0001);
            vV = (-mv.xyz) / max(length(mv.xyz), 0.0001);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uCoreCol;
          uniform vec3 uEdgeCol;
          uniform float uOpacity;
          uniform float uCorePow;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            float ndotv = clamp(dot(vN / max(length(vN), 0.0001), vV / max(length(vV), 0.0001)), 0.0, 1.0);
            float glow = pow(max(ndotv, 0.0001), uCorePow);
            vec3 col = mix(uEdgeCol, uCoreCol, glow) * (1.1 + glow * 0.9);
            float alpha = clamp(glow * uOpacity, 0.0, 0.88);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), alpha);
          }
        `,
      });
    const weakNodes = [];
    for (let i = 0; i < 8; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_LeviathanWeakNode_${i}`;
      const sphereMat = makeWeakOrganMat('#e0f2fe', '#38bdf8', 0.85, 2.0);
      const ringMat = makeWeakOrganMat('#fb7185', '#f43f5e', 0.34, 3.2);
      const sphere = markVfx(new THREE.Mesh(weakNodeGeo, sphereMat));
      const ring = markVfx(new THREE.Mesh(weakNodeRingGeo, ringMat));
      group.add(sphere, ring);
      group.visible = false;
      this.tacticalGroup.add(group);
      weakNodes.push({ group, sphere, ring, sphereMat, ringMat });
    }

    // 7. Charybdis Maelstrom Vortex Funnels (pool 2)
    const vortexes = [];
    for (let i = 0; i < 2; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_MaelstromVortex_${i}`;
      const funnelMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime,
          uColorA: { value: new THREE.Color('#06b6d4') },
          uColorB: { value: new THREE.Color('#8b5cf6') },
          uOpacity: { value: 0.58 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 p = position;
            float twist = uTime * 3.8 + uv.y * 5.2;
            float wobble = sin(twist + atan(p.z, p.x) * 3.0) * (0.45 + uv.y * 1.1);
            p.x += wobble;
            p.z += cos(twist + atan(p.z, p.x) * 3.0) * (0.45 + uv.y * 1.1);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float spiral = sin(vUv.x * 37.69911 + vUv.y * 16.0 - uTime * 8.5);
            float ribbons = smoothstep(0.15, 0.92, 0.5 + 0.5 * spiral);
            float vFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
            vec3 col = mix(uColorB, uColorA, ribbons) * (1.15 + ribbons * 0.95);
            float alpha = clamp(ribbons * vFade * uOpacity, 0.0, 0.85);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(5.0)), alpha);
          }
        `,
      });
      const funnel = markVfx(new THREE.Mesh(vortexFunnelGeo, funnelMat));
      const fieldA = createSoftFresnelFieldMesh(1.0, '#22d3ee', this.sharedUniforms, {
        opacity: 0.56, pulseSpeed: 4.5, dashFreq: 6.0, ringRadius: 0.84, ringWidth: 0.095,
      });
      const fieldB = createSoftFresnelFieldMesh(1.0, '#8b5cf6', this.sharedUniforms, {
        opacity: 0.48, pulseSpeed: -5.2, dashFreq: 8.0, ringRadius: 0.82, ringWidth: 0.095,
      });
      const ringA = fieldA.mesh;
      ringA.scale.setScalar(22.0);
      const ringB = fieldB.mesh;
      ringB.scale.setScalar(13.5);
      ringB.position.y = -4.5;
      group.add(funnel, ringA, ringB);
      group.visible = false;
      this.tacticalGroup.add(group);
      vortexes.push({ group, funnel, funnelMat, ringA, ringB, fieldA, fieldB });
    }

    // 8. v2.0 Gold Parryable vs Crimson Unblockable Telegraph Rings (pool 10)
    const telegraphRings = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime,
          uColor: { value: new THREE.Color('#fbbf24') },
          uOpacity: { value: 0.78 },
          uParryable: { value: 1.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uParryable;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv * 2.0 - 1.0;
            float r = length(p);
            if (r > 1.0 || r < 0.72) discard;
            float ang = atan(p.y, p.x);
            float dOut = (r - 0.87) / 0.024;
            float outer = exp(-(dOut * dOut));
            // Crisp single segmented tactical chevron ring (eliminates blurry double orange donut!)
            float segFreq = mix(10.0, 4.0, uParryable);
            float spin = mix(-6.2, 3.8, uParryable);
            float pattern = smoothstep(0.14, 0.56, sin(ang * segFreq + uTime * spin));
            float flash = 0.86 + 0.14 * sin(uTime * mix(16.0, 11.0, uParryable));
            vec3 col = mix(uColor * 1.15, vec3(1.0, 0.98, 0.88), outer * 0.22) * flash;
            float alpha = clamp(outer * pattern * uOpacity, 0.0, 0.54);
            if (alpha < 0.008) discard;
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(2.4)), alpha);
          }
        `,
      });
      const mesh = markVfx(new THREE.Mesh(telegraphPlaneGeo, mat));
      mesh.name = `Ironreef_TelegraphRing_${i}`;
      mesh.visible = false;
      this.tacticalGroup.add(mesh);
      telegraphRings.push({ mesh, mat });
    }

    // 9. v2.0 Shield-Tender Energy Tether Beam + Buff Halo Pool (pool 8)
    const shieldTethers = [];
    for (let i = 0; i < 8; i++) {
      const group = markVfx(new THREE.Group());
      group.name = `Ironreef_ShieldTenderTether_${i}`;
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const outerMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime,
          uColorA: { value: new THREE.Color('#38bdf8') },
          uColorB: { value: new THREE.Color('#fbbf24') },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          varying vec2 vUv;
          void main() {
            float flow = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 11.5);
            float pulse = smoothstep(0.22, 0.95, flow);
            vec3 col = mix(uColorA, uColorB, pulse * 0.45) * (1.25 + pulse * 0.9);
            float alpha = clamp(0.24 + pulse * 0.52, 0.0, 0.80);
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(4.5)), alpha);
          }
        `,
      });
      const haloMat = makeWeakOrganMat('#67e8f9', '#fbbf24', 0.34, 2.8);
      const core = markVfx(new THREE.Mesh(shieldTetherCoreGeo, coreMat));
      const outer = markVfx(new THREE.Mesh(shieldTetherOuterGeo, outerMat));
      const halo = markVfx(new THREE.Mesh(shieldHaloGeo, haloMat));
      group.add(core, outer);
      group.visible = false;
      halo.visible = false;
      this.tacticalGroup.add(group, halo);
      shieldTethers.push({ group, core, outer, halo, coreMat, outerMat, haloMat });
    }

    this._tacticalPools = {
      sharedGeos: [
        buoyGeo, collarGeo, beaconColGeo, zoneDiscGeo,
        mineBodyGeo, mineHaloGeo, mineRingGeo, mineTetherGeo,
        canisterGeo, canisterRingGeo, canisterBeamGeo,
        decoyCoreGeo, decoyRingGeo,
        sightCoreGeo, sightOuterGeo,
        weakNodeGeo, weakNodeRingGeo,
        vortexFunnelGeo,
        telegraphPlaneGeo, shieldTetherCoreGeo, shieldTetherOuterGeo, shieldHaloGeo,
      ],
      sharedMats: [mineBodyMat, mineTetherMat, canisterBodyMat, decoyCoreMat],
      extractions,
      seaMines,
      salvageDrops,
      decoys,
      sightlines,
      weakNodes,
      vortexes,
      telegraphRings,
      shieldTethers,
    };
  }

  /**
   * Hydrate pooled tactical objects (Lift-Bag Rigs, Magnetic Sea-Mines, Salvage Canisters, Acoustic Decoys)
   * with real sculpted Draco `.glb` templates once loaded, eliminating any untextured primitives.
   */
  setTacticalPropTemplates({ liftBag = null, seaMine = null, salvageCanister = null, acousticDecoy = null } = {}) {
    if (!this._tacticalPools) return;
    const pools = this._tacticalPools;
    const prepClone = (tpl, scale = 1.0, yOffset = 0.0) => {
      const clone = tpl.clone(true);
      clone.scale.setScalar(scale);
      clone.position.y = yOffset;
      clone.traverse((o) => {
        if (o.isMesh) {
          if (/^(UCX|UBX|USP|UCP)_/i.test(o.name || '')) {
            o.visible = false;
            o.userData.isCollider = true;
          } else {
            o.castShadow = false;
            o.receiveShadow = true;
          }
        }
      });
      return clone;
    };

    if (liftBag) {
      for (const slot of pools.extractions) {
        if (slot.hasGlb) continue;
        for (const fm of slot.fallbackMeshes || []) fm.visible = false;
        slot.rigGroup.add(prepClone(liftBag, 1.0, 0.0));
        slot.hasGlb = true;
      }
    }
    if (seaMine) {
      for (const slot of pools.seaMines) {
        if (slot.hasGlb) continue;
        if (slot.fallbackMesh) slot.fallbackMesh.visible = false;
        // Center 2.2m bottom-pivoted sea-mine cleanly at its floating origin
        slot.body.add(prepClone(seaMine, 1.0, -1.1));
        slot.hasGlb = true;
      }
    }
    if (salvageCanister) {
      for (const slot of pools.salvageDrops) {
        if (slot.hasGlb) continue;
        if (slot.fallbackMesh) slot.fallbackMesh.visible = false;
        slot.body.add(prepClone(salvageCanister, 1.0, -0.75));
        slot.hasGlb = true;
      }
    }
    if (acousticDecoy) {
      for (const slot of pools.decoys) {
        if (slot.hasGlb) continue;
        if (slot.fallbackMesh) slot.fallbackMesh.visible = false;
        slot.core.add(prepClone(acousticDecoy, 1.0, -0.8));
        slot.hasGlb = true;
      }
    }
  }

  _worldPosToScene(pos, floatingOrigin, outVec) {
    const wx = Array.isArray(pos) ? (pos[0] || 0) : (pos?.x || 0);
    const wy = Array.isArray(pos) ? (pos[1] || 0) : (pos?.y || 0);
    const wz = Array.isArray(pos) ? (pos[2] || 0) : (pos?.z || 0);
    if (floatingOrigin && typeof floatingOrigin.worldToScene === 'function') {
      floatingOrigin.worldToScene(wx, wy, wz, outVec);
    } else {
      const ox = this.sharedUniforms?.uOriginOffset?.value?.x || 0;
      const oy = this.sharedUniforms?.uOriginOffset?.value?.y || 0;
      const oz = this.sharedUniforms?.uOriginOffset?.value?.z || 0;
      outVec.set(wx - ox, wy - oy, wz - oz);
    }
    return outVec;
  }

  /**
   * Synchronize pooled tactical world VFX: Lift-Bag extraction rigs, Magnetic Sea-Mines,
   * Salvage Drop Canisters, Acoustic Decoys, Siren Angler Sightlines, Charybdis Weak Nodes
   * & Maelstrom Vortex, and critical hull damage distress leaks. Zero per-frame allocations!
   */
  syncTacticalWorldVFX(
    { extractions = [], seaMines = [], salvageDrops = [], decoys = [], enemies = [], players = [] } = {},
    floatingOrigin = null,
    elapsedSec = this._elapsedSec,
    dt = 0.016
  ) {
    if (!this._tacticalPools || !this.tacticalGroup) return;
    if (!this.root.visible || !this._tacticalVfxVisible) {
      this.tacticalGroup.visible = false;
      return;
    }
    this.tacticalGroup.visible = true;

    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    const t = Number.isFinite(elapsedSec) ? elapsedSec : this._elapsedSec;
    const pools = this._tacticalPools;
    const refPos = Array.isArray(players) && players.length > 0 ? players[0]?.pos : null;

    // 1. Surface Lift-Bag Extraction Rigs (culled beyond 220m underwater fog horizon)
    let extUsed = 0;
    if (Array.isArray(extractions)) {
      for (let i = 0; i < extractions.length && extUsed < pools.extractions.length; i++) {
        const ex = extractions[i];
        if (!ex || !ex.pos || ex.status === 'completed') continue;
        if (refPos) {
          const dx = ex.pos[0] - refPos[0];
          const dy = ex.pos[1] - refPos[1];
          const dz = ex.pos[2] - refPos[2];
          if (dx * dx + dy * dy + dz * dz > 220 * 220) continue;
        }
        const slot = pools.extractions[extUsed++];
        this._worldPosToScene(ex.pos, floatingOrigin, _vA);
        slot.group.position.copy(_vA);
        slot.group.visible = true;

        const isActive = ex.status === 'active';
        const dur = Math.max(1.0, Number(ex.durationSec) || 35.0);
        const prog = isActive ? THREE.MathUtils.clamp((Number(ex.progressSec) || 0) / dur, 0, 1) : 0;
        const bob = Math.sin(t * (isActive ? 4.2 : 1.8) + i) * 0.45;

        // Lift-bag rises smoothly with extraction progress
        slot.rigGroup.position.set(0, 1.2 + prog * 18.0 + bob, 0);
        slot.rigGroup.rotation.y = t * (isActive ? 1.4 : 0.4) + i;
        const bagInflate = 1.0 + prog * 0.45;
        slot.rigGroup.scale.set(bagInflate, 1.0 + prog * 0.35, bagInflate);

        if (isActive) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 7.5);
          slot.buoyMat.color.setHex(0x22d3ee);
          slot.buoyMat.emissive.setHex(0x38bdf8);
          slot.buoyMat.emissiveIntensity = 1.35 + prog * 1.6 + pulse * 0.5;
          slot.beaconMat.uniforms.uColor.value.setHex(0x22d3ee).lerp(_colorTmp.setHex(0xfbbf24), 1.0 - prog);
          slot.beaconMat.uniforms.uOpacity.value = 0.22 + prog * 0.34 + pulse * 0.08;
          slot.ringMat.uniforms.uColor.value.setHex(0x22d3ee);
          slot.ringMat.uniforms.uOpacity.value = 0.42 + pulse * 0.26;
        } else {
          slot.buoyMat.color.setHex(0xf59e0b);
          slot.buoyMat.emissive.setHex(0xd97706);
          slot.buoyMat.emissiveIntensity = 0.95;
          slot.beaconMat.uniforms.uColor.value.setHex(0xf59e0b);
          slot.beaconMat.uniforms.uOpacity.value = 0.12 + 0.04 * Math.sin(t * 2.2 + i);
          slot.ringMat.uniforms.uColor.value.setHex(0xf59e0b);
          slot.ringMat.uniforms.uOpacity.value = 0.24;
        }
        slot.beaconMat.uniforms.uTime.value = t;
        const zoneRad = Number(ex.radiusM) > 1 ? Number(ex.radiusM) : 18.0;
        slot.ringMesh.scale.setScalar(zoneRad);
      }
    }
    for (let i = extUsed; i < pools.extractions.length; i++) {
      pools.extractions[i].group.visible = false;
    }

    // 2. Magnetic Sea-Mines (culled beyond 150m underwater fog horizon to save ~250K-380K tris)
    let mineUsed = 0;
    if (Array.isArray(seaMines)) {
      for (let i = 0; i < seaMines.length && mineUsed < pools.seaMines.length; i++) {
        const m = seaMines[i];
        if (!m || !m.pos || m.detonated || m.alive === false) continue;
        if (refPos) {
          const dx = m.pos[0] - refPos[0];
          const dy = m.pos[1] - refPos[1];
          const dz = m.pos[2] - refPos[2];
          if (dx * dx + dy * dy + dz * dz > 115 * 115) continue;
        }
        const slot = pools.seaMines[mineUsed++];
        this._worldPosToScene(m.pos, floatingOrigin, _vA);
        const bob = Math.sin(t * 1.6 + i * 1.3) * 0.38;
        slot.group.position.set(_vA.x, _vA.y + bob, _vA.z);
        slot.group.visible = true;

        const isArmed = (Number(m.armedTimer) || 0) > 0 || Boolean(m.triggered) || Boolean(m.armed);
        const freq = isArmed ? 11.2 : 2.6; // 4x+ faster warning pulse when armed/triggered
        const pulse = 0.5 + 0.5 * Math.sin(t * freq + i);
        slot.body.rotation.y = t * (isArmed ? 2.4 : 0.45) + i;
        slot.halo.scale.setScalar((isArmed ? 1.15 : 0.92) + pulse * (isArmed ? 0.55 : 0.16));
        slot.haloMat.color.setHex(isArmed ? 0xff2a2a : 0xdc2626);
        slot.haloMat.opacity = isArmed ? 0.26 + pulse * 0.52 : 0.10 + pulse * 0.16;
        slot.ring.rotation.z = t * (isArmed ? 3.8 : 0.8);
        slot.ringMat.opacity = isArmed ? 0.55 + pulse * 0.42 : 0.28 + pulse * 0.24;
      }
    }
    for (let i = mineUsed; i < pools.seaMines.length; i++) {
      pools.seaMines[i].group.visible = false;
    }

    // 3. Salvage Drop Canisters (culled beyond 220m underwater fog horizon)
    let dropUsed = 0;
    if (Array.isArray(salvageDrops)) {
      for (let i = 0; i < salvageDrops.length && dropUsed < pools.salvageDrops.length; i++) {
        const d = salvageDrops[i];
        if (!d || !d.pos || d.claimed || d.collected || d.alive === false) continue;
        if (refPos) {
          const dx = d.pos[0] - refPos[0];
          const dy = d.pos[1] - refPos[1];
          const dz = d.pos[2] - refPos[2];
          if (dx * dx + dy * dy + dz * dz > 220 * 220) continue;
        }
        const slot = pools.salvageDrops[dropUsed++];
        this._worldPosToScene(d.pos, floatingOrigin, _vA);
        const bob = Math.sin(t * 2.4 + i * 1.7) * 0.42;
        slot.group.position.set(_vA.x, _vA.y + bob, _vA.z);
        slot.group.visible = true;
        slot.body.rotation.y = t * 1.2 + i;
        slot.body.rotation.z = Math.sin(t * 1.8 + i) * 0.16;
        slot.ring.rotation.x = t * 1.6 + i;
        slot.ring.rotation.y = t * 2.1;
        slot.beamMat.uniforms.uOpacity.value = 0.16 + 0.08 * Math.sin(t * 3.2 + i);
      }
    }
    for (let i = dropUsed; i < pools.salvageDrops.length; i++) {
      pools.salvageDrops[i].group.visible = false;
    }

    // 4. Acoustic Decoys
    let decoyUsed = 0;
    if (Array.isArray(decoys)) {
      for (let i = 0; i < decoys.length && decoyUsed < pools.decoys.length; i++) {
        const dc = decoys[i];
        if (!dc || !dc.pos || dc.alive === false || (dc.ttl !== undefined && dc.ttl <= 0)) continue;
        const slot = pools.decoys[decoyUsed++];
        this._worldPosToScene(dc.pos, floatingOrigin, _vA);
        slot.group.position.copy(_vA);
        slot.group.visible = true;
        slot.core.rotation.y = t * 3.5;
        for (let r = 0; r < slot.rings.length; r++) {
          const phase = (t * 1.45 + r / slot.rings.length) % 1.0;
          const ringObj = slot.rings[r];
          ringObj.mesh.position.y = (phase - 0.5) * 3.2;
          ringObj.mesh.scale.setScalar(0.55 + phase * 2.4);
          ringObj.mat.opacity = (1.0 - phase) * 0.78;
        }
      }
    }
    for (let i = decoyUsed; i < pools.decoys.length; i++) {
      pools.decoys[i].group.visible = false;
    }

    // 5 & 6. Siren Angler Sightlines + Charybdis Weak Nodes & Maelstrom Vortex + Enemy Hull Leaks
    let sightUsed = 0;
    let nodeUsed = 0;
    let vortexUsed = 0;
    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e || !e.alive || !e.pos) continue;

        // Siren Angler & Kraken-Core Targeting Sightline (gold parryable vs crimson unblockable)
        if (
          (e.archetype === 'siren_angler' || e.archetype === 'kraken_core') &&
          (Number(e.telegraphTimer) || 0) > 0 &&
          sightUsed < pools.sightlines.length
        ) {
          const slot = pools.sightlines[sightUsed++];
          this._worldPosToScene(e.pos, floatingOrigin, _vA);
          const dir = Array.isArray(e.telegraphDir) ? e.telegraphDir : [0, 0, -1];
          const dLen = Math.hypot(dir[0] || 0, dir[1] || 0, dir[2] || 0) || 1;
          const beamLen = e.archetype === 'kraken_core' ? 115.0 : 78.0;
          _vB.set(
            _vA.x + (dir[0] / dLen) * beamLen,
            _vA.y + (dir[1] / dLen) * beamLen,
            _vA.z + (dir[2] / dLen) * beamLen
          );
          slot.group.position.copy(_vA);
          slot.group.lookAt(_vB);
          slot.group.visible = true;

          const isParryable = e.telegraphType === 'parryable';
          const flicker = 0.68 + 0.32 * Math.sin(t * 28.0 + i);
          const widthMult = e.archetype === 'kraken_core' ? 1.55 : 1.0;
          slot.core.scale.set(flicker * widthMult, flicker * widthMult, beamLen);
          slot.outer.scale.set((1.0 + 0.25 * flicker) * widthMult, (1.0 + 0.25 * flicker) * widthMult, beamLen);
          if (isParryable) {
            slot.coreMat.uniforms.uColor.value.setHex(e.telegraphTimer < 0.35 ? 0xffffff : 0xfef08a);
            slot.outerMat.uniforms.uColor.value.setHex(0xfbbf24);
          } else {
            slot.coreMat.uniforms.uColor.value.setHex(e.telegraphTimer < 0.35 ? 0xffffff : 0xfda4af);
            slot.outerMat.uniforms.uColor.value.setHex(0xef4444);
          }
          slot.outerMat.uniforms.uOpacity.value = 0.26 + 0.24 * flicker;
        }

        // Charybdis Leviathan Multi-Segment Weak Nodes & Maelstrom Vortex
        if (e.archetype === 'charybdis_leviathan') {
          if (Array.isArray(e.weakNodes)) {
            for (let w = 0; w < e.weakNodes.length && nodeUsed < pools.weakNodes.length; w++) {
              const wn = e.weakNodes[w];
              if (!wn || wn.alive === false || (wn.hp !== undefined && wn.hp <= 0)) continue;
              const seg = Array.isArray(e.segments) ? e.segments[wn.segIndex] : null;
              const segPos = seg ? (Array.isArray(seg) ? seg : seg.pos || seg) : e.pos;
              const slot = pools.weakNodes[nodeUsed++];
              this._worldPosToScene(segPos, floatingOrigin, _vA);
              slot.group.position.copy(_vA);
              slot.group.visible = true;

              const pulse = 0.5 + 0.5 * Math.sin(t * 6.5 + w * 1.4);
              slot.sphere.scale.setScalar(0.82 + pulse * 0.28);
              slot.ring.scale.setScalar(0.95 + pulse * 0.32);
              slot.sphereMat.uniforms.uOpacity.value = 0.55 + pulse * 0.30;
              slot.ringMat.uniforms.uOpacity.value = 0.20 + pulse * 0.22;
            }
          }

          if ((Number(e.vortexTimer) || 0) > 0 && vortexUsed < pools.vortexes.length) {
            const slot = pools.vortexes[vortexUsed++];
            this._worldPosToScene(e.pos, floatingOrigin, _vA);
            slot.group.position.copy(_vA);
            slot.group.rotation.y = t * 2.8;
            slot.group.visible = true;
            const pulse = 0.92 + 0.14 * Math.sin(t * 8.0);
            slot.ringA.scale.setScalar(22.0 * pulse);
            slot.ringB.scale.setScalar(13.5 * (1.08 - (pulse - 0.92)));
            slot.funnelMat.uniforms.uOpacity.value = 0.45 + 0.20 * Math.min(1, e.vortexTimer);
          }
        }

        // Critical Hull Damage Leaks (< 30% HP) for alive enemies
        if (e.maxHp > 0 && e.hp / e.maxHp < 0.30) {
          this._stepHullLeakEmitter(`en:${e.id}`, e.pos, floatingOrigin, safeDt, '#fb923c');
        }
      }
    }
    for (let i = sightUsed; i < pools.sightlines.length; i++) {
      pools.sightlines[i].group.visible = false;
    }
    for (let i = nodeUsed; i < pools.weakNodes.length; i++) {
      pools.weakNodes[i].group.visible = false;
    }
    for (let i = vortexUsed; i < pools.vortexes.length; i++) {
      pools.vortexes[i].group.visible = false;
    }

    // 7. Critical Hull Damage Leaks (< 30% HP) for alive players
    if (Array.isArray(players)) {
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!p || !p.alive || !p.pos) continue;
        if (p.maxHp > 0 && p.hp / p.maxHp < 0.30) {
          this._stepHullLeakEmitter(`pl:${p.id}`, p.pos, floatingOrigin, safeDt, '#38bdf8');
        }
      }
    }

    // 8 & 9. Gold Parryable vs Crimson Unblockable Telegraph Rings + Shield-Tender Energy Tethers
    this.syncTelegraphRings(enemies, floatingOrigin, t);
    this.syncShieldTenderTethers(enemies, floatingOrigin, t);
  }

  /**
   * Sync gold parryable (#fbbf24) vs crimson unblockable (#ef4444) telegraph rings around active enemies.
   */
  syncTelegraphRings(enemies = [], floatingOrigin = null, elapsedSec = this._elapsedSec) {
    const rings = this._tacticalPools?.telegraphRings;
    if (!rings) return;
    let used = 0;
    const camW = this.sharedUniforms?.uCameraWorldPos?.value;
    const ox = this.sharedUniforms?.uOriginOffset?.value?.x || 0;
    const oy = this.sharedUniforms?.uOriginOffset?.value?.y || 0;
    const oz = this.sharedUniforms?.uOriginOffset?.value?.z || 0;
    const camSceneX = camW ? camW.x - ox : 0;
    const camSceneY = camW ? camW.y - oy : -18;
    const camSceneZ = camW ? camW.z - oz : 10;

    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length && used < rings.length; i++) {
        const e = enemies[i];
        if (!e || !e.alive || !e.pos) continue;
        const activeTelegraph =
          e.telegraphType === 'parryable' ||
          e.telegraphType === 'unblockable' ||
          e.telegraphTimer > 0 ||
          e.ramTelegraphTimer > 0 ||
          e.vortexTimer > 0 ||
          e.laserActiveTimer > 0;
        if (!activeTelegraph) continue;
        const isParryable =
          e.telegraphType === 'parryable' ||
          (!e.telegraphType && (e.ramTelegraphTimer > 0 || e.drainActive));
        const slot = rings[used++];
        this._worldPosToScene(e.pos, floatingOrigin, _vA);
        slot.mesh.position.set(_vA.x, _vA.y + (e.radiusM || 2.0) * 0.45, _vA.z);
        slot.mesh.lookAt(camSceneX, camSceneY, camSceneZ);
        const pulse = 1.0 + 0.14 * Math.sin(elapsedSec * (isParryable ? 12.0 : 18.0) + i);
        const sc = Math.max(2.4, (e.radiusM || 2.2) * 1.65) * pulse;
        slot.mesh.scale.setScalar(sc);
        slot.mat.uniforms.uColor.value.setHex(isParryable ? 0xfbbf24 : 0xef4444);
        slot.mat.uniforms.uParryable.value = isParryable ? 1.0 : 0.0;
        slot.mat.uniforms.uOpacity.value = isParryable ? 0.84 : 0.88;
        slot.mesh.visible = true;
      }
    }
    for (let i = used; i < rings.length; i++) {
      rings[i].mesh.visible = false;
    }
  }

  /**
   * Sync Shield-Tender Drone energy tether beams and protective buff halos to tethered allies.
   */
  syncShieldTenderTethers(enemies = [], floatingOrigin = null, elapsedSec = this._elapsedSec) {
    const tethers = this._tacticalPools?.shieldTethers;
    if (!tethers) return;
    let used = 0;
    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length && used < tethers.length; i++) {
        const tender = enemies[i];
        if (!tender || !tender.alive || tender.archetype !== 'shield_tender' || !tender.tetherTargetId) continue;
        const ally = enemies.find((o) => o && o.alive && o.id === tender.tetherTargetId);
        if (!ally || !ally.pos) continue;
        const slot = tethers[used++];
        this._worldPosToScene(tender.pos, floatingOrigin, _vA);
        this._worldPosToScene(ally.pos, floatingOrigin, _vB);
        _vA.y += 1.0;
        _vB.y += (ally.radiusM || 2.2) * 0.5;
        const dist = Math.max(0.25, _vA.distanceTo(_vB));
        slot.group.position.copy(_vA);
        slot.group.lookAt(_vB);
        slot.core.scale.set(1.0, 1.0, dist);
        const pulse = 1.0 + 0.18 * Math.sin(elapsedSec * 9.5 + i);
        slot.outer.scale.set(pulse, pulse, dist);
        slot.group.visible = true;

        slot.halo.position.copy(_vB);
        slot.halo.scale.setScalar(Math.max(1.8, (ally.radiusM || 2.4) * 1.28) * (0.96 + 0.06 * pulse));
        slot.halo.visible = true;
      }
    }
    for (let i = used; i < tethers.length; i++) {
      tethers[i].group.visible = false;
      tethers[i].halo.visible = false;
    }
  }

  _stepHullLeakEmitter(key, worldPos, floatingOrigin, dt, sparkHex) {
    const rem = (this._leakCooldowns.get(key) || 0) - dt;
    if (rem > 0) {
      this._leakCooldowns.set(key, rem);
      return;
    }
    this._leakCooldowns.set(key, 0.18 + Math.random() * 0.08);
    if (this._leakCooldowns.size > 64) this._leakCooldowns.clear();

    this._worldPosToScene(worldPos, floatingOrigin, _vA);
    // Subtle rising distress bubbles + intermittent electrical hull spark
    this.vfxPool.spawnBurst(_vA, {
      hex: '#bae6fd',
      hdrBoost: 1.05,
      count: 3,
      speed: 1.25,
      spread: 0.75,
      upBias: 2.2,
      lifeSec: 1.05,
      gravity: 1.85,
    });
    if (Math.random() < 0.45) {
      this.vfxPool.spawnBurst(_vA, {
        hex: sparkHex,
        hdrBoost: 2.2,
        count: 4,
        speed: 4.5,
        spread: 1.0,
        upBias: 0.8,
        lifeSec: 0.34,
        gravity: -1.8,
      });
    }
  }

  /**
   * Shift all scene-local VFX buffers when FloatingOriginManager recenters by (dx, dy, dz).
   */
  onOriginShift(dx, dy, dz) {
    // 1. Shift particle positions inside AAAVFXPool
    const pPos = this.vfxPool.pPos;
    for (let i = 0; i < this.vfxPool.maxParticles; i++) {
      if (this.vfxPool.pLife[i] <= 0) continue;
      pPos[i * 3 + 0] -= dx;
      pPos[i * 3 + 1] -= dy;
      pPos[i * 3 + 2] -= dz;
    }
    for (const r of this.vfxPool.rings) {
      if (r.active) r.mesh.position.set(r.mesh.position.x - dx, r.mesh.position.y - dy, r.mesh.position.z - dz);
    }
    for (const f of this.vfxPool.flares) {
      if (f.active) f.mesh.position.set(f.mesh.position.x - dx, f.mesh.position.y - dy, f.mesh.position.z - dz);
    }
    for (const tg of this.vfxPool.telegraphs) {
      if (tg.active) tg.group.position.set(tg.group.position.x - dx, tg.group.position.y - dy, tg.group.position.z - dz);
    }
    for (const cr of this.vfxPool.crescents) {
      if (cr.active) cr.mesh.position.set(cr.mesh.position.x - dx, cr.mesh.position.y - dy, cr.mesh.position.z - dz);
    }
    if (this.refractionShockwaves) this.refractionShockwaves.shiftOrigin(dx, dy, dz);
    if (this.velocitySparks) this.velocitySparks.shiftOrigin(dx, dy, dz);
    if (this.muzzleFlashes) this.muzzleFlashes.shiftOrigin(dx, dy, dz);

    // 2. Shift active hydrothermal black-smoker billowing puffs cleanly across origin recenter
    if (this._puffPos && this._puffMaxAge) {
      let puffDirty = false;
      for (let i = 0; i < this._maxVentPuffs; i++) {
        if (this._puffMaxAge[i] <= 0) continue;
        this._puffPos[i * 3 + 0] -= dx;
        this._puffPos[i * 3 + 1] -= dy;
        this._puffPos[i * 3 + 2] -= dz;
        puffDirty = true;
      }
      if (puffDirty && this.ventPlumePoints?.geometry?.attributes?.position) {
        this.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
      }
    }

    // 3. Shift ribbon trail control point histories cleanly so wakes never streak across screen
    const shiftTrail = (trail) => {
      for (let i = 0; i < trail.baseHistory.length; i++) {
        trail.baseHistory[i].x -= dx;
        trail.baseHistory[i].y -= dy;
        trail.baseHistory[i].z -= dz;
      }
      for (let i = 0; i < trail.tipHistory.length; i++) {
        trail.tipHistory[i].x -= dx;
        trail.tipHistory[i].y -= dy;
        trail.tipHistory[i].z -= dz;
      }
    };
    for (const pair of this._mechWakes.values()) {
      shiftTrail(pair.left);
      shiftTrail(pair.right);
    }
    for (const rec of this._projectileWakes.values()) {
      shiftTrail(rec.trail);
    }
  }

  /**
   * Return all active 64-segment SlashRibbonTrails for `auditSceneVisualFidelity({ ribbonTrails })`.
   */
  getAllRibbonTrails() {
    const out = [];
    for (const pair of this._mechWakes.values()) {
      out.push(pair.left, pair.right);
    }
    for (const rec of this._projectileWakes.values()) {
      out.push(rec.trail);
    }
    return out;
  }

  setSurfaceCanopySuppressed(suppressed) {
    this._suppressSurfaceCanopy = Boolean(suppressed);
    if (this.surfaceMesh) {
      this.surfaceMesh.visible = !this._suppressSurfaceCanopy;
    }
    if (this._suppressSurfaceCanopy) {
      // Clear lingering gameplay biolum/floodlight pulses so LookDev reference plates stay calibrated
      if (this.sharedUniforms?.uBiolumPulse) this.sharedUniforms.uBiolumPulse.value = 0.0;
      if (this._spotLightPool) {
        for (const rec of this._floodlights.values()) {
          if (!rec.hasSpotLights) continue;
          this._spotLightPool.assign(rec.leftPoolId, { enabled: false, intensity: 0.0 });
          this._spotLightPool.assign(rec.rightPoolId, { enabled: false, intensity: 0.0 });
        }
        this._spotLightPool.syncAll(null);
      }
    }
  }

  _isHierarchyVisible(obj) {
    let cur = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return Boolean(obj);
  }

  /**
   * Keeps ALL pooled VFX, projectile tracers, muzzle flashes + halos, shockwaves, sparks,
   * sonar shell, ribbons, thrusters, tactical overlays, and FLIP_SIDED basic/depth dummies
   * visibly positioned inside camera frustum with non-zero alpha through EffectComposer's
   * live `pipeline.renderFrame()` pre-warm pass (shadowMap=true, HalfFloat HDR), then
   * cleanly restores everything when the returned cleanup callback runs.
   */
  beginComposerPrewarm(camera) {
    if (!camera) return () => {};
    if (this._activeComposerWarmCleanup) return this._activeComposerWarmCleanup;
    const restoreVis = [];
    const restoreCustom = [];
    const showTemp = (obj) => {
      if (!obj) return;
      restoreVis.push([obj, obj.visible, obj.frustumCulled]);
      obj.visible = true;
      obj.frustumCulled = false;
    };

    const warmPos = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(4.5).add(camera.position);
    const moveTemp = (obj, scale = null) => {
      if (!obj) return;
      const pPos = obj.position.clone();
      const pSc = obj.scale.clone();
      obj.position.copy(warmPos);
      if (scale != null) obj.scale.setScalar(scale);
      restoreCustom.push(() => {
        obj.position.copy(pPos);
        obj.scale.copy(pSc);
      });
    };

    showTemp(this.root);
    showTemp(this.surfaceMesh);
    showTemp(this.godRayGroup);
    showTemp(this.marineSnowPoints);
    showTemp(this.ventPlumePoints);
    showTemp(this.sonarShellMesh);
    showTemp(this.tacticalGroup);
    showTemp(this.velocitySparks?.mesh);

    if (this.sonarShellMesh && this.sonarShellMat?.uniforms?.uAlpha) {
      moveTemp(this.sonarShellMesh, 0.35);
      const pA = this.sonarShellMat.uniforms.uAlpha.value;
      this.sonarShellMat.uniforms.uAlpha.value = 0.45;
      restoreCustom.push(() => { this.sonarShellMat.uniforms.uAlpha.value = pA; });
    }
    if (this.refractionShockwaves?.slots?.[0]?.mesh) {
      showTemp(this.refractionShockwaves.slots[0].mesh);
    }
    if (this.muzzleFlashes?.slots?.[0]?.mesh) {
      showTemp(this.muzzleFlashes.slots[0].mesh);
    }
    if (this.vfxPool) {
      showTemp(this.vfxPool.points);
      if (this.vfxPool.rings?.[0]?.mesh) { showTemp(this.vfxPool.rings[0].mesh); moveTemp(this.vfxPool.rings[0].mesh, 0.15); }
      if (this.vfxPool.telegraphs?.[0]?.group) { showTemp(this.vfxPool.telegraphs[0].group); moveTemp(this.vfxPool.telegraphs[0].group, 0.15); }
      if (this.vfxPool.slashArcs?.[0]?.mesh) { showTemp(this.vfxPool.slashArcs[0].mesh); moveTemp(this.vfxPool.slashArcs[0].mesh, 0.15); }
    }
    if (this._freeProjectileWakes?.[0]) {
      const wake = this._freeProjectileWakes[0];
      showTemp(wake.mesh);
      showTemp(wake.edgeMesh);
      if (typeof wake.pushSample === 'function') {
        const b1 = warmPos.clone().add(new THREE.Vector3(-0.08, -0.04, 0));
        const t1 = warmPos.clone().add(new THREE.Vector3(0.08, 0.04, 0));
        const b2 = b1.clone().add(new THREE.Vector3(0, 0, -0.25));
        const t2 = t1.clone().add(new THREE.Vector3(0, 0, -0.25));
        wake.pushSample(b1, t1, true);
        wake.pushSample(b2, t2, true);
        restoreCustom.push(() => { wake.clear?.(); });
      }
    }
    for (const pair of this._mechWakes.values()) {
      showTemp(pair.left?.mesh);
      showTemp(pair.left?.edgeMesh);
      showTemp(pair.right?.mesh);
      showTemp(pair.right?.edgeMesh);
      break;
    }
    for (const rec of this._thrusters.values()) {
      showTemp(rec.group);
      showTemp(rec.leftCone);
      showTemp(rec.rightCone);
      const pL = rec.leftMat?.uniforms?.uOpacity?.value ?? 0;
      const pR = rec.rightMat?.uniforms?.uOpacity?.value ?? 0;
      if (rec.leftMat?.uniforms?.uOpacity) rec.leftMat.uniforms.uOpacity.value = 0.35;
      if (rec.rightMat?.uniforms?.uOpacity) rec.rightMat.uniforms.uOpacity.value = 0.35;
      restoreCustom.push(() => {
        if (rec.leftMat?.uniforms?.uOpacity) rec.leftMat.uniforms.uOpacity.value = pL;
        if (rec.rightMat?.uniforms?.uOpacity) rec.rightMat.uniforms.uOpacity.value = pR;
      });
      break;
    }
    for (const rec of this._floodlights.values()) {
      showTemp(rec.group);
      showTemp(rec.leftCone);
      showTemp(rec.rightCone);
      break;
    }
    if (this._tacticalPools) {
      const tp = this._tacticalPools;
      const showMove = (obj) => { if (obj) { showTemp(obj); moveTemp(obj, 0.08); } };
      showMove(tp.extractions?.[0]?.group);
      showMove(tp.seaMines?.[0]?.group);
      showMove(tp.salvageDrops?.[0]?.group);
      showMove(tp.decoys?.[0]?.group);
      showMove(tp.sightlines?.[0]?.group);
      showMove(tp.weakNodes?.[0]?.group);
      showMove(tp.vortexes?.[0]?.group);
      if (tp.telegraphRings?.[0]?.mesh) {
        showMove(tp.telegraphRings[0].mesh);
        const trMat = tp.telegraphRings[0].mat;
        if (trMat?.uniforms?.uOpacity) {
          const pOp = trMat.uniforms.uOpacity.value;
          trMat.uniforms.uOpacity.value = 0.55;
          restoreCustom.push(() => { trMat.uniforms.uOpacity.value = pOp; });
        }
      }
      showMove(tp.shieldTethers?.[0]?.group);
      showMove(tp.shieldTethers?.[0]?.halo);
    }
    for (const rec of this._auras.values()) {
      showTemp(rec.aura?.group);
      break;
    }

    // Create a temporary dummy group right inside camera frustum for ALL projectile, thruster,
    // tether & negative-scale FLIP_SIDED MeshBasic/MeshDepth shaders
    const warmGroup = new THREE.Group();
    warmGroup.name = 'Ironreef_ShaderWarmupTmp';
    warmGroup.position.copy(warmPos);
    warmGroup.scale.setScalar(0.015);
    const projTypes = ['cavitation_bolt', 'plasma_lance', 'rail_flechette', 'depth_mortar', 'emp_torpedo', 'shock_lance', 'plasma_orb'];
    for (const pt of projTypes) {
      warmGroup.add(this.createCustomProjectileMesh(pt, 'alpha'));
    }
    warmGroup.add(this.createCustomProjectileMesh('cavitation_bolt', 'bravo'));
    warmGroup.add(this.createCustomProjectileMesh('depth_mortar', 'hostile'));

    const tempDisposables = [];
    if (this._thrusters.size === 0) {
      const g = new THREE.CylinderGeometry(0.11, 0.34, 1.0, 8, 1, true);
      const m = createVolumetricBeamMaterial({ colorHex: '#38bdf8', opacity: 0.35, fresnelPower: 1.75 });
      warmGroup.add(new THREE.Mesh(g, m));
      tempDisposables.push(g, m);
    }
    // Pre-compile FLIP_SIDED MeshBasicMaterial (35-41ms!) and MeshDepthMaterial + FLIP_SIDED (2.1ms!) inside EffectComposer
    const flipGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    const flipBasicMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
    const flipBasicAddMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
    const flipStdMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7, metalness: 0.1 });
    const flipM1 = new THREE.Mesh(flipGeo, flipBasicMat); flipM1.scale.set(-1, 1, 1);
    const flipM2 = new THREE.Mesh(flipGeo, flipBasicAddMat); flipM2.scale.set(-1, 1, 1);
    const flipM3 = new THREE.Mesh(flipGeo, flipStdMat); flipM3.scale.set(-1, 1, 1); flipM3.castShadow = true; flipM3.receiveShadow = true;
    warmGroup.add(flipM1, flipM2, flipM3);
    tempDisposables.push(flipGeo, flipBasicMat, flipBasicAddMat, flipStdMat);

    warmGroup.traverse((o) => { if (o.isMesh || o.isPoints) o.frustumCulled = false; });
    this.root.add(warmGroup);

    // Pre-create one tether shader right in front of camera
    const tEnd = warmPos.clone().add(new THREE.Vector3(0.25, 0, -0.25));
    this.updateHarpoonTether('__prewarm__', warmPos, tEnd, 0.5, true);

    const mfSlot = this.muzzleFlashes?.slots?.[0];
    if (mfSlot?.mesh && mfSlot.mat?.uniforms?.uAlpha) {
      const pPos = mfSlot.mesh.position.clone();
      const pSc = mfSlot.mesh.scale.clone();
      const pA = mfSlot.mat.uniforms.uAlpha.value;
      const pHA = mfSlot.haloMat?.uniforms?.uAlpha?.value ?? 0;
      mfSlot.mesh.position.copy(warmPos);
      mfSlot.mesh.scale.setScalar(0.18);
      mfSlot.mat.uniforms.uAlpha.value = 0.65;
      if (mfSlot.haloMat?.uniforms?.uAlpha) mfSlot.haloMat.uniforms.uAlpha.value = 0.65;
      restoreCustom.push(() => {
        mfSlot.mesh.position.copy(pPos);
        mfSlot.mesh.scale.copy(pSc);
        mfSlot.mat.uniforms.uAlpha.value = pA;
        if (mfSlot.haloMat?.uniforms?.uAlpha) mfSlot.haloMat.uniforms.uAlpha.value = pHA;
      });
    }
    const swSlot = this.refractionShockwaves?.slots?.[0];
    if (swSlot?.mesh && swSlot.mat?.uniforms?.uOpacity && swSlot.mat?.uniforms?.uProgress) {
      const pPos = swSlot.mesh.position.clone();
      const pSc = swSlot.mesh.scale.clone();
      const pOp = swSlot.mat.uniforms.uOpacity.value;
      const pPr = swSlot.mat.uniforms.uProgress.value;
      swSlot.mesh.position.copy(warmPos);
      swSlot.mesh.scale.setScalar(0.18);
      swSlot.mat.uniforms.uOpacity.value = 0.55;
      swSlot.mat.uniforms.uProgress.value = 0.35;
      restoreCustom.push(() => {
        swSlot.mesh.position.copy(pPos);
        swSlot.mesh.scale.copy(pSc);
        swSlot.mat.uniforms.uOpacity.value = pOp;
        swSlot.mat.uniforms.uProgress.value = pPr;
      });
    }
    if (this.velocitySparks?.mesh) {
      const spMesh = this.velocitySparks.mesh;
      const prevM = new THREE.Matrix4();
      spMesh.getMatrixAt(0, prevM);
      _scaleTmp.set(0.4, 0.4, 0.8);
      _quat.identity();
      _mat4.compose(warmPos, _quat, _scaleTmp);
      spMesh.setMatrixAt(0, _mat4);
      spMesh.instanceMatrix.needsUpdate = true;
      restoreCustom.push(() => {
        spMesh.setMatrixAt(0, prevM);
        spMesh.instanceMatrix.needsUpdate = true;
      });
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this._activeComposerWarmCleanup = null;
      for (let i = restoreCustom.length - 1; i >= 0; i--) restoreCustom[i]();
      this.updateHarpoonTether('__prewarm__', [0, -20, 0], [0, -20, -1], 0.0, false);
      this.root.remove(warmGroup);
      for (let i = 0; i < tempDisposables.length; i++) tempDisposables[i].dispose?.();
      for (let i = restoreVis.length - 1; i >= 0; i--) {
        restoreVis[i][0].visible = restoreVis[i][1];
        restoreVis[i][0].frustumCulled = restoreVis[i][2];
      }
    };
    this._activeComposerWarmCleanup = cleanup;
    return cleanup;
  }

  /**
   * Boot-time GLSL ShaderMaterial pre-warming (`renderer.compile`) across all pooled VFX,
   * sonar shell, refraction waves, tactical overlays, projectiles, tethers, and overload auras.
   * When `beginComposerPrewarm()` is already active (from `visualSync.prewarmProjectiles()`),
   * leaves everything visible so EffectComposer's `pipeline.renderFrame()` compiles matching HDR PSOs!
   */
  prewarmShaders(renderer, camera, { keepVisible = false } = {}) {
    if (!renderer || !camera || typeof renderer.compile !== 'function') return () => {};
    if (this._activeComposerWarmCleanup) {
      try { renderer.compile(this.scene, camera); } catch (_) {}
      return keepVisible ? this._activeComposerWarmCleanup : () => {};
    }
    const cleanup = this.beginComposerPrewarm(camera);
    try { renderer.compile(this.scene, camera); } catch (_) {}
    if (keepVisible) return cleanup;
    cleanup();
    return () => {};
  }

  /**
   * Per-frame update syncing ocean surface, sun-angled god rays, marine snow, floodlights,
   * hydrothermal vent plumes, sonar shell, overdrive auras, and pooled combat VFX.
   */
  update(dt, elapsedSec, cameraScenePos, { highVisibilityMode = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    this._elapsedSec = elapsedSec;

    const cx = Array.isArray(cameraScenePos) ? cameraScenePos[0] : (cameraScenePos?.x ?? 0);
    const cy = Array.isArray(cameraScenePos) ? cameraScenePos[1] : (cameraScenePos?.y ?? -18);
    const cz = Array.isArray(cameraScenePos) ? cameraScenePos[2] : (cameraScenePos?.z ?? 0);
    const ox = this.sharedUniforms.uOriginOffset.value.x;
    const oy = this.sharedUniforms.uOriginOffset.value.y;
    const oz = this.sharedUniforms.uOriginOffset.value.z;
    const worldDepthM = Math.max(0, -(cy + oy));

    // 1. Keep Snell's-window ocean canopy centered on camera XZ at true world Y=0 (scene Y = -oy)
    this.surfaceMesh.position.set(cx, -oy, cz);
    this.surfaceMesh.visible = !this._suppressSurfaceCanopy && worldDepthM < 142.0;

    // 2. Update fractured wave-caustic crepuscular sun-ray ribbons (0..125m depth)
    _vD.set(cx, cy, cz);
    this.crepuscularRays?.update?.(elapsedSec, _vD, {
      depthM: worldDepthM,
      causticStrength: this.sharedUniforms.uCausticStrength.value,
    });

    // 3. Update GPU-wrapped Marine Snow & Bioluminescent Plankton
    this.marineSnowPoints.visible = this.sharedUniforms.uEnableMarineSnow.value > 0.5;
    if (this.marineSnowPoints.visible) {
      this.marineSnowMat.uniforms.uCameraScenePos.value.set(cx, cy, cz);
    }

    // 4. Soften shoulder floodlight cones in sunlit shallows & ramp intensity smoothly into deep water
    //    via the constant pre-allocated SpotLight pool (zero scene light add/remove!)
    const depthDarkness = THREE.MathUtils.smoothstep(worldDepthM, 34.0, 240.0);
    const spotPower = (highVisibilityMode ? 48.0 : 32.0) * (0.36 + depthDarkness * 1.48);
    const baseConeOp = highVisibilityMode ? 0.052 : 0.028;
    const deepConeAdd = highVisibilityMode ? 0.165 : 0.128;
    const beamOpacity = (baseConeOp + depthDarkness * deepConeAdd) * this._floodDustOpticsMult;

    // Keep LookDev dioramas free of frozen combat bioluminescence sweeps
    if (this._suppressSurfaceCanopy && this.sharedUniforms?.uBiolumPulse) {
      this.sharedUniforms.uBiolumPulse.value = 0.0;
    }

    for (const rec of this._floodlights.values()) {
      const active = Boolean(!this._suppressSurfaceCanopy && rec.enabled && this._isHierarchyVisible(rec.mechRoot));
      if (rec.leftCone) rec.leftCone.visible = active;
      if (rec.rightCone) rec.rightCone.visible = active;
      if (active) {
        rec.leftMat.uniforms.uOpacity.value = beamOpacity;
        rec.rightMat.uniforms.uOpacity.value = beamOpacity;
        rec.leftMat.uniforms.uTime.value = elapsedSec;
        rec.rightMat.uniforms.uTime.value = elapsedSec;
      }
      if (rec.hasSpotLights && this._spotLightPool) {
        if (active) {
          rec.group.updateMatrixWorld();
          _vA.copy(rec.leftOriginLocal).applyMatrix4(rec.group.matrixWorld);
          _vB.copy(rec.leftTargetLocal).applyMatrix4(rec.group.matrixWorld);
          this._spotLightPool.assign(rec.leftPoolId, {
            enabled: true,
            position: _vA,
            target: _vB,
            color: rec.colorHex,
            intensity: spotPower,
            distance: rec.range,
            priority: rec.priority,
          });
          _vA.copy(rec.rightOriginLocal).applyMatrix4(rec.group.matrixWorld);
          _vB.copy(rec.rightTargetLocal).applyMatrix4(rec.group.matrixWorld);
          this._spotLightPool.assign(rec.rightPoolId, {
            enabled: true,
            position: _vA,
            target: _vB,
            color: rec.colorHex,
            intensity: spotPower,
            distance: rec.range,
            priority: rec.priority,
          });
        } else {
          this._spotLightPool.assign(rec.leftPoolId, { enabled: false, intensity: 0.0 });
          this._spotLightPool.assign(rec.rightPoolId, { enabled: false, intensity: 0.0 });
        }
      }
    }
    this._spotLightPool?.syncAll(this._spotLightFocus || _vD);

    // 5. Update 3D Expanding Sonar Acoustic Shell (hide when camera is inside so it never veils the lens)
    const sonarEnabled = this.sharedUniforms.uEnableSonarWave.value > 0.5;
    const sAlpha = this.sharedUniforms.uSonarAlpha.value;
    const sRad = this.sharedUniforms.uSonarRadius.value;
    if (sonarEnabled && sAlpha > 0.01 && sRad > 1.0) {
      const so = this.sharedUniforms.uSonarOrigin.value;
      const sx = so.x - ox;
      const sy = so.y - oy;
      const sz = so.z - oz;
      const camDist = Math.hypot(cx - sx, cy - sy, cz - sz);
      if (camDist > sRad * 1.15) {
        this.sonarShellMesh.visible = true;
        this.sonarShellMesh.position.set(sx, sy, sz);
        this.sonarShellMesh.scale.setScalar(sRad);
        this.sonarShellMat.uniforms.uAlpha.value = sAlpha;
      } else {
        this.sonarShellMesh.visible = false;
      }
    } else {
      this.sonarShellMesh.visible = false;
    }

    // 6. Update Hollow-Core Overdrive / Stagger Auras
    for (const rec of this._auras.values()) {
      rec.aura.update(safeDt, elapsedSec);
    }

    // 7. Advance hydrothermal black-smoker billowing plumes, prune stale wakes & step pooled VFX
    this._updateVentPlumePuffs(safeDt);
    this.pruneStaleProjectileWakes();
    this.vfxPool.update(safeDt);
    _vD.set(cx, cy, cz);
    if (this.refractionShockwaves) this.refractionShockwaves.update(safeDt, _vD);
    if (this.velocitySparks) this.velocitySparks.update(safeDt);
    if (this.muzzleFlashes) this.muzzleFlashes.update(safeDt);
    if (this.tacticalGroup) {
      this.tacticalGroup.visible = this._tacticalVfxVisible && this.root.visible;
    }
  }

  resetMatchState() {
    for (const w of this._mechWakes.values()) {
      try {
        w.left?.pushSample?.(null, null, false);
        w.right?.pushSample?.(null, null, false);
      } catch (_) {}
    }
    for (const pw of this._projectileWakes.values()) {
      try {
        pw.trail?.pushSample?.(null, null, false);
        if (this._freeProjectileWakes && this._freeProjectileWakes.length < 24) {
          this._freeProjectileWakes.push(pw.trail);
        } else {
          pw.trail?.dispose?.();
        }
      } catch (_) {}
    }
    this._projectileWakes.clear();
    for (const t of this._tethers.values()) {
      try {
        if (t.group?.parent) t.group.parent.remove(t.group);
        t.coreMat?.dispose?.();
        t.pulseMat?.dispose?.();
      } catch (_) {}
    }
    this._tethers.clear();
    this._leakCooldowns.clear();
    this._siltCooldowns.clear();
    this._ventTimers.clear();
    this._seenVentKeys.clear();
  }

  dispose() {
    this.surfaceMesh.geometry.dispose();
    this.surfaceMat.dispose();
    if (this.crepuscularRays) {
      this.crepuscularRays.dispose();
      this.crepuscularRays = null;
    }
    this.marineSnowPoints.geometry.dispose();
    this.marineSnowMat.dispose();
    if (this.ventPlumePoints) {
      this.ventPlumePoints.geometry.dispose();
      this.ventPlumeMat.dispose();
    }
    this.sonarShellMesh.geometry.dispose();
    this.sonarShellMat.dispose();
    if (this.refractionShockwaves) this.refractionShockwaves.dispose();
    if (this.velocitySparks) this.velocitySparks.dispose();
    if (this.muzzleFlashes) this.muzzleFlashes.dispose();
    if (this._spotLightPool) this._spotLightPool.dispose();
    if (this._projAssetCache) {
      for (const g of Object.values(this._projAssetCache.geos)) g.dispose();
      for (const m of Object.values(this._projAssetCache.mats)) m.dispose();
      this._projAssetCache = null;
    }
    if (this._tacticalPools) {
      for (const g of this._tacticalPools.sharedGeos) g.dispose();
      for (const m of this._tacticalPools.sharedMats) m.dispose();
      for (const s of this._tacticalPools.extractions) {
        s.buoyMat.dispose();
        s.beaconMat.dispose();
        s.ringMat.dispose();
      }
      for (const s of this._tacticalPools.seaMines) {
        s.haloMat.dispose();
        s.ringMat.dispose();
      }
      for (const s of this._tacticalPools.salvageDrops) {
        s.ringMat.dispose();
        s.beamMat.dispose();
      }
      for (const s of this._tacticalPools.decoys) {
        for (const r of s.rings) r.mat.dispose();
      }
      for (const s of this._tacticalPools.sightlines) {
        s.coreMat.dispose();
        s.outerMat.dispose();
      }
      for (const s of this._tacticalPools.weakNodes) {
        s.sphereMat.dispose();
        s.ringMat.dispose();
      }
      for (const s of this._tacticalPools.vortexes) {
        s.funnelMat.dispose();
        s.fieldA?.dispose?.();
        s.fieldB?.dispose?.();
      }
      for (const s of this._tacticalPools.telegraphRings || []) {
        s.mat.dispose();
      }
      for (const s of this._tacticalPools.shieldTethers || []) {
        s.coreMat.dispose();
        s.outerMat.dispose();
        s.haloMat.dispose();
      }
      this._tacticalPools = null;
    }
    for (const w of this._mechWakes.values()) {
      try { w.left?.dispose?.(); w.right?.dispose?.(); } catch (_) {}
    }
    this._mechWakes.clear();
    for (const pw of this._projectileWakes.values()) {
      try { pw.trail?.dispose?.(); } catch (_) {}
    }
    this._projectileWakes.clear();
    if (this._freeProjectileWakes) {
      for (let i = 0; i < this._freeProjectileWakes.length; i++) {
        try { this._freeProjectileWakes[i]?.dispose?.(); } catch (_) {}
      }
      this._freeProjectileWakes.length = 0;
    }
    for (const id of Array.from(this._floodlights.keys())) {
      this.detachMechFloodlights(id);
    }
    for (const id of Array.from(this._thrusters.keys())) {
      this.detachMechThrusters(id);
    }
    for (const id of Array.from(this._auras.keys())) {
      this.detachOverdriveAura(id);
    }
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
