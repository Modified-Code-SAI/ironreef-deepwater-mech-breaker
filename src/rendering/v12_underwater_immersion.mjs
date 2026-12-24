// Ironreef v12.0: 3D Underwater Immersion Rig (NaN-safe GLSL, zero per-frame allocations).
//   1. 128 GPU-instanced Ocean Current Flow Streaks gliding past camera/mech
//   2. 260 Depth-Coupled Bioluminescent Plankton & Biome Snow particles
//   3. Unmistakable 3D Objective Holographic Beacon + Rising Pulse Rings
//   4. Flowing 24-node Sonar Breadcrumb Orbs from Mech -> Active Objective

import * as THREE from 'three';
import { sampleSeabedHeight } from '../sim/world_gen.mjs';

const STREAK_COUNT = 32;
const PLANKTON_COUNT = 260;
const RIBBON_SEGS = 28;
const GATE_COUNT = 14;
const _dummy = new THREE.Object3D();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3(0, 0, 1);
const _dir = new THREE.Vector3();

const BIOME_MOTES_COLOR = [
  new THREE.Color('#a7f3d0'), new THREE.Color('#6ee7b7'), new THREE.Color('#93c5fd'),
  new THREE.Color('#38bdf8'), new THREE.Color('#60a5fa'), new THREE.Color('#a78bfa'),
];

export function createV12UnderwaterImmersion(scene) {
  const root = new THREE.Group();
  root.name = 'Ironreef_V12UnderwaterImmersion'; root.userData.isVFX = true;
  scene.add(root);

  // 1. Ocean Current Flow Streaks (ultra-fine gossamer micro-currents; shown only while swimming >2.4 m/s)
  const streakGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.55, 4, 1, true);
  const streakMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color('#38bdf8') }, uAlpha: { value: 0.022 } },
    vertexShader: `varying vec2 vUv;\nvoid main(){ vUv=uv;\n#ifdef USE_INSTANCING\nvec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.0);\n#else\nvec4 mv=modelViewMatrix*vec4(position,1.0);\n#endif\ngl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main() { float fade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265); gl_FragColor = vec4(uColor, fade * uAlpha); }`,
  });
  const streakMesh = new THREE.InstancedMesh(streakGeo, streakMat, STREAK_COUNT);
  streakMesh.frustumCulled = false; streakMesh.userData.isVFX = true; streakMesh.userData.excludeFromGtao = true;
  streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const streaks = [];
  let sSeed = 918273;
  const srand = () => ((sSeed = (1664525 * sSeed + 1013904223) >>> 0) / 0xffffffff);
  for (let i = 0; i < STREAK_COUNT; i++) {
    streaks.push({ ox: (srand() - 0.5) * 58, oy: (srand() - 0.5) * 30, oz: (srand() - 0.5) * 58, spd: 0.65 + srand() * 0.75, scale: 0.65 + srand() * 0.9 });
  }
  root.add(streakMesh);

  // 2. Depth-Coupled Bioluminescent Plankton / Marine Snow Bokeh Points
  const pPos = new Float32Array(PLANKTON_COUNT * 3);
  const pPhase = new Float32Array(PLANKTON_COUNT);
  const pSize = new Float32Array(PLANKTON_COUNT);
  for (let i = 0; i < PLANKTON_COUNT; i++) {
    pPos[i * 3] = (srand() - 0.5) * 64;
    pPos[i * 3 + 1] = (srand() - 0.5) * 36;
    pPos[i * 3 + 2] = (srand() - 0.5) * 64;
    pPhase[i] = srand() * Math.PI * 2;
    pSize[i] = 2.0 + srand() * 4.5;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#a7f3d0') },
      uBrightness: { value: 0.42 },
    },
    vertexShader: `
      uniform float uTime;
      attribute float aPhase;
      attribute float aSize;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.42 + aPhase) * 0.85;
        p.y = mod(p.y + uTime * 0.35 + aPhase * 3.0 + 18.0, 36.0) - 18.0;
        p.z += cos(uTime * 0.38 + aPhase * 1.3) * 0.85;
        vTwinkle = 0.45 + 0.55 * sin(uTime * 2.1 + aPhase * 5.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(aSize * (56.0 / max(1.0, -mv.z)), 1.5, 11.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uBrightness;
      varying float vTwinkle;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c) * 2.0;
        if (d >= 1.0) discard;
        float glow = pow(max(0.0001, 1.0 - d), 2.1);
        gl_FragColor = vec4(uColor, glow * vTwinkle * uBrightness);
      }
    `,
  });
  const planktonPts = new THREE.Points(pGeo, pMat);
  planktonPts.frustumCulled = false;
  planktonPts.userData.isVFX = true;
  planktonPts.userData.excludeFromGtao = true;
  root.add(planktonPts);

  // 3. Active Objective 3D Holographic Beacon + Rising Pulse Rings (sleek 9m grounded marker)
  const beaconGroup = new THREE.Group();
  beaconGroup.userData.isVFX = true;
  const beaconGeo = new THREE.CylinderGeometry(0.08, 0.68, 9.0, 14, 1, true);
  beaconGeo.translate(0, 4.5, 0);
  const beaconMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color('#f59e0b') },
      uTime: { value: 0 },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalMatrix * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(max(0.0001, clamp(abs(dot(vN, vV)), 0.0, 1.0)), 1.8); float vert = pow(max(0.0001, 1.0 - vUv.y), 2.1) * smoothstep(0.0, 0.12, vUv.y); float pulse = 0.72 + 0.28 * sin(uTime * 3.0 - vUv.y * 8.0); gl_FragColor = vec4(uColor, rim * vert * pulse * 0.13); }`,
  });
  const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconMesh.userData.excludeFromGtao = true;
  beaconGroup.add(beaconMesh);

  const ringGeo = new THREE.TorusGeometry(2.6, 0.09, 6, 32);
  ringGeo.rotateX(Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const ringA = new THREE.Mesh(ringGeo, ringMat);
  const ringB = new THREE.Mesh(ringGeo, ringMat.clone());
  ringA.userData.excludeFromGtao = true;
  ringB.userData.excludeFromGtao = true;
  beaconGroup.add(ringA, ringB);
  beaconGroup.visible = false;
  root.add(beaconGroup);

  // 4. Smooth 56-Segment Single-Profile Seafloor-Hugging Sonar Ribbon + 5 Spaced Hoops
  const ribVerts = new Float32Array((RIBBON_SEGS + 1) * 2 * 3);
  const ribUvs = new Float32Array((RIBBON_SEGS + 1) * 2 * 2);
  const ribIdx = [];
  for (let i = 0; i <= RIBBON_SEGS; i++) {
    const u = i / RIBBON_SEGS, o = i * 2;
    ribUvs[o * 2] = u; ribUvs[o * 2 + 1] = 0;
    ribUvs[(o + 1) * 2] = u; ribUvs[(o + 1) * 2 + 1] = 1;
    if (i < RIBBON_SEGS) {
      const n = (i + 1) * 2;
      ribIdx.push(o, o + 1, n, o + 1, n + 1, n);
    }
  }
  const ribGeo = new THREE.BufferGeometry();
  ribGeo.setAttribute('position', new THREE.BufferAttribute(ribVerts, 3));
  ribGeo.setAttribute('uv', new THREE.BufferAttribute(ribUvs, 2));
  ribGeo.setIndex(ribIdx);
  const ribMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#f59e0b') }, uAlpha: { value: 0.92 } },
    vertexShader: `varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv;
void main(){
  float d = abs(vUv.y - 0.5) * 2.0;
  float edge = 1.0 - smoothstep(0.76, 1.0, d);
  float border = smoothstep(0.56, 0.88, d);
  float core = 1.0 - smoothstep(0.14, 0.56, d);
  float chev = smoothstep(0.16, 0.80, sin((vUv.x * 30.0 - d * 2.1 - uTime * 3.8) * 3.14159265) * 0.5 + 0.5);
  float ends = smoothstep(0.0, 0.04, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x));
  vec3 rimCol = vec3(0.76, 0.34, 0.02);
  vec3 goldCore = mix(uColor, vec3(1.0, 0.84, 0.22), 0.35 + 0.45 * chev);
  vec3 col = mix(goldCore, rimCol, border * 0.72);
  gl_FragColor = vec4(col, clamp(edge * ends * (0.74 + 0.24 * core) * uAlpha, 0.0, 0.94));
}`,
  });
  const ribMesh = new THREE.Mesh(ribGeo, ribMat);
  ribMesh.frustumCulled = false; ribMesh.userData.isVFX = true; ribMesh.userData.excludeFromGtao = true; ribMesh.visible = false;
  root.add(ribMesh);

  const gateGeo = new THREE.ConeGeometry(0.68, 1.42, 3);
  gateGeo.rotateX(Math.PI * 0.5);
  gateGeo.scale(1.0, 0.22, 1.0);
  const gateMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.94, depthWrite: false, blending: THREE.NormalBlending });
  const gateMesh = new THREE.InstancedMesh(gateGeo, gateMat, GATE_COUNT);
  gateMesh.frustumCulled = false; gateMesh.userData.isVFX = true; gateMesh.userData.excludeFromGtao = true;
  gateMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); gateMesh.visible = false;
  root.add(gateMesh);
  const pathPts = Array.from({ length: RIBBON_SEGS + 1 }, () => [0, 0, 0]);
  let lastRibX = 1e9, lastRibY = 1e9, lastRibZ = 1e9, lastRibWpX = 1e9, lastRibWpZ = 1e9, lastRibOx = 1e9, lastRibOz = 1e9;

  let trailTimer = 0;
  const _colTmp = new THREE.Color();

  function triggerBreadcrumbTrail(durationSec = 10.0) {
    trailTimer = Math.max(trailTimer, durationSec);
  }

  function update({
    dt = 0.016,
    elapsedSec = 0,
    player = null,
    floatingOrigin = null,
    waypoint = null,
    inTitleMode = false,
    seed = 1337,
  } = {}) {
    if (!player?.pos) return;
    const ox = floatingOrigin?.originX || 0;
    const oy = floatingOrigin?.originY || 0;
    const oz = floatingOrigin?.originZ || 0;
    const px = player.pos[0] - ox;
    const py = player.pos[1] - oy;
    const pz = player.pos[2] - oz;
    const depthM = Math.max(0, Number(player.depthM) || 0);

    // 1. Ocean Current Flow Streaks (hidden when stationary/walking to prevent razor-thin abyssal lines & save CPU)
    const playerSpd = Math.hypot(player.vel?.[0] || 0, player.vel?.[1] || 0, player.vel?.[2] || 0);
    streakMesh.visible = !inTitleMode && playerSpd > 2.4;
    if (streakMesh.visible) {
      const vx = -(player.vel?.[0] || 0) - 0.8;
      const vy = -(player.vel?.[1] || 0) - 0.08;
      const vz = -(player.vel?.[2] || 0) - 1.1;
      const spd = Math.hypot(vx, vy, vz);
      _dir.set(vx, vy, vz).divideScalar(Math.max(0.01, spd));
      _quat.setFromUnitVectors(_up, _dir);
      streakMat.uniforms.uAlpha.value = Math.min(0.026, (playerSpd - 2.4) * 0.004);
      streakMesh.position.set(px, py + 2.5, pz);
      for (let i = 0; i < STREAK_COUNT; i++) {
        const s = streaks[i];
        const flow = elapsedSec * (2.5 + spd * 0.55) * s.spd;
        const rx = ((((s.ox + _dir.x * flow) + 29) % 58) + 58) % 58 - 29;
        const ry = ((((s.oy + _dir.y * flow) + 15) % 30) + 30) % 30 - 15;
        const rz = ((((s.oz + _dir.z * flow) + 29) % 58) + 58) % 58 - 29;
        _dummy.position.set(rx, ry, rz);
        _dummy.quaternion.copy(_quat);
        const rDist = Math.hypot(rx, ry, rz);
        const lenScale = rDist < 16.0 ? 0.0001 : s.scale * Math.min(1.2, 0.45 + spd * 0.03);
        _dummy.scale.set(rDist < 16.0 ? 0.0001 : 0.65, lenScale, rDist < 16.0 ? 0.0001 : 0.65);
        _dummy.updateMatrix();
        streakMesh.setMatrixAt(i, _dummy.matrix);
      }
      streakMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Depth-Coupled Bioluminescent Plankton
    const bIdx = depthM < 60 ? 0 : depthM < 150 ? 1 : depthM < 320 ? 2 : depthM < 750 ? 3 : depthM < 1350 ? 4 : 5;
    pMat.uniforms.uTime.value = elapsedSec;
    pMat.uniforms.uColor.value.lerp(BIOME_MOTES_COLOR[bIdx], Math.min(1, dt * 1.5));
    pMat.uniforms.uBrightness.value = depthM > 280 ? 0.68 : 0.36;
    planktonPts.position.set(px, py + 2.2, pz);

    // 3. Objective 3D Holographic Beacon
    if (!inTitleMode && waypoint?.worldPos) {
      beaconGroup.visible = true;
      beaconGroup.position.set(waypoint.worldPos[0] - ox, waypoint.worldPos[1] - oy - 1.5, waypoint.worldPos[2] - oz);
      _colTmp.set(waypoint.accentHex || '#f59e0b');
      beaconMat.uniforms.uColor.value.copy(_colTmp);
      beaconMat.uniforms.uTime.value = elapsedSec;
      const tA = (elapsedSec * 0.45) % 1;
      const tB = (elapsedSec * 0.45 + 0.5) % 1;
      ringA.position.y = 0.8 + tA * 5.2;
      ringA.scale.setScalar(0.65 + tA * 0.95);
      ringA.material.color.copy(_colTmp);
      ringA.material.opacity = (1 - tA) * 0.28;
      ringB.position.y = 0.8 + tB * 5.2;
      ringB.scale.setScalar(0.65 + tB * 0.95);
      ringB.material.color.copy(_colTmp);
      ringB.material.opacity = (1 - tB) * 0.28;
    } else {
      beaconGroup.visible = false;
    }

  // 4. Smooth Single-Profile 3D Swimming Sonar Ribbon + 5 Spaced Hoops (auto-clears on >55m warp!)
    if (lastRibX < 1e8 && Math.hypot(player.pos[0] - lastRibX, player.pos[2] - lastRibZ) > 55) { trailTimer = 0; lastRibX = 1e9; }
    if (!inTitleMode && trailTimer > 0 && waypoint?.worldPos) {
      trailTimer = Math.max(0, trailTimer - dt);
      const fade = Math.min(1, trailTimer * 0.48);
      ribMesh.visible = true; gateMesh.visible = true;
      _colTmp.set(waypoint.accentHex || '#f59e0b');
      ribMat.uniforms.uTime.value = elapsedSec; ribMat.uniforms.uColor.value.copy(_colTmp); ribMat.uniforms.uAlpha.value = 0.96 * fade;
      gateMat.color.copy(_colTmp); gateMat.opacity = 0.84 * fade;
      const dx = waypoint.worldPos[0] - player.pos[0], dy = waypoint.worldPos[1] - player.pos[1], dz = waypoint.worldPos[2] - player.pos[2];
      const totalD = Math.max(1, Math.hypot(dx, dy, dz)), span = Math.min(1, 96 / totalD);
      const yaw = Number(player.yaw) || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rgtX = Math.cos(yaw), rgtZ = -Math.sin(yaw);
      const movedRib = Math.hypot(player.pos[0] - lastRibX, player.pos[1] - lastRibY, player.pos[2] - lastRibZ) > 1.4
        || Math.abs(waypoint.worldPos[0] - lastRibWpX) > 0.5 || Math.abs(waypoint.worldPos[2] - lastRibWpZ) > 0.5
        || ox !== lastRibOx || oz !== lastRibOz;
      if (movedRib) {
        lastRibX = player.pos[0]; lastRibY = player.pos[1]; lastRibZ = player.pos[2]; lastRibWpX = waypoint.worldPos[0]; lastRibWpZ = waypoint.worldPos[2]; lastRibOx = ox; lastRibOz = oz;
        const hLen = Math.max(0.01, Math.hypot(dx, dz)), dirX = dx / hLen, dirZ = dz / hLen;
        const p0x = player.pos[0] + fx * 5.2, p0z = player.pos[2] + fz * 5.2;
        const p1x = player.pos[0] + fx * 12.5 + rgtX * 0.4, p1z = player.pos[2] + fz * 12.5 + rgtZ * 0.4;
        const p3x = player.pos[0] + dx * span, p3z = player.pos[2] + dz * span;
        const p2x = player.pos[0] + fx * 22.0 + dirX * Math.min(34.0, totalD * 0.42), p2z = player.pos[2] + fz * 22.0 + dirZ * Math.min(34.0, totalD * 0.42);
        for (let i = 0; i <= RIBBON_SEGS; i++) {
          const u = i / RIBBON_SEGS, omt = 1 - u, b0 = omt * omt * omt, b1 = 3 * omt * omt * u, b2 = 3 * omt * u * u, b3 = u * u * u;
          const wx = b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x;
          const wz = b0 * p0z + b1 * p1z + b2 * p2z + b3 * p3z;
          const sy = sampleSeabedHeight(wx, wz, seed);
          const swimY = player.pos[1] + 0.45 + dy * span * u * 0.36;
          const blend = Math.max(0, Math.min(1, (u - 0.18) / 0.38));
          const wy = Math.max(sy + 0.46, sy + 0.46 + (swimY - (sy + 0.46)) * blend);
          pathPts[i][0] = wx - ox; pathPts[i][1] = wy - oy; pathPts[i][2] = wz - oz;
        }
        const posAttr = ribGeo.getAttribute('position');
        for (let i = 0; i <= RIBBON_SEGS; i++) {
          const cur = pathPts[i], nxt = pathPts[Math.min(RIBBON_SEGS, i + 1)], prv = pathPts[Math.max(0, i - 1)];
          const tx = nxt[0] - prv[0], tz = nxt[2] - prv[2], tl = Math.max(0.001, Math.hypot(tx, tz));
          const sx = (-tz / tl), sz = (tx / tl), o = i * 2;
          const wScale = 0.68 + 0.28 * Math.sin((i / RIBBON_SEGS) * Math.PI);
          posAttr.setXYZ(o, cur[0] - sx * wScale, cur[1] + 0.04, cur[2] - sz * wScale);
          posAttr.setXYZ(o + 1, cur[0] + sx * wScale, cur[1] + 0.04, cur[2] + sz * wScale);
        }
        posAttr.needsUpdate = true;
      }
      for (let i = 0; i < GATE_COUNT; i++) {
        const u = 0.02 + (((i / GATE_COUNT) + elapsedSec * 0.14) % 1) * 0.88;
        const fIdx = Math.min(RIBBON_SEGS - 1, Math.floor(u * RIBBON_SEGS));
        const a = pathPts[fIdx], b = pathPts[fIdx + 1];
        const nearPlayer = Math.hypot(a[0] - px, a[2] - pz) < 3.6;
        _dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        if (_dir.lengthSq() > 1e-6) _dir.normalize(); else _dir.set(0, 0, 1);
        _quat.setFromUnitVectors(_fwd, _dir);
        _dummy.position.set(a[0], a[1] + 0.22, a[2]); _dummy.quaternion.copy(_quat);
        _dummy.scale.setScalar(nearPlayer ? 0.0001 : 0.96 + 0.28 * Math.sin(u * Math.PI));
        _dummy.updateMatrix(); gateMesh.setMatrixAt(i, _dummy.matrix);
      }
      gateMesh.instanceMatrix.needsUpdate = true;
    } else {
      ribMesh.visible = false; gateMesh.visible = false;
    }
  }

  const reset = () => { trailTimer = 0; lastRibX = lastRibY = lastRibZ = lastRibWpX = lastRibWpZ = lastRibOx = lastRibOz = 1e9; ribMesh.visible = false; gateMesh.visible = false; beaconGroup.visible = false; };
  function dispose() {
    scene.remove(root);
    streakGeo.dispose(); streakMat.dispose(); pGeo.dispose(); pMat.dispose(); beaconGeo.dispose(); beaconMat.dispose();
    ringGeo.dispose(); ringMat.dispose(); ringB.material.dispose(); ribGeo.dispose(); ribMat.dispose(); gateGeo.dispose(); gateMat.dispose();
  }
  return { root, triggerBreadcrumbTrail, update, reset, dispose, getTrailState: () => ({ active: trailTimer > 0, ribVisible: ribMesh.visible, gateVisible: gateMesh.visible, trailTimer, worldPts: pathPts.filter((_, i) => i % 3 === 0).map((p) => [p[0], p[1], p[2]]) }) };
}
