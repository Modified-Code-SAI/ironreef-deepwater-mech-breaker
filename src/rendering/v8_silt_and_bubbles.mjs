// Ironreef v8.0: Pooled GPU-Instanced Seabed Silt Clouds & Rising Micro-Bubble Columns.
// Triggered by mech footsteps, Space Hydro-Launch, low-altitude dashes, weapon cavitation,
// [R] thermal steam-vent flushes, and blasts. Zero per-frame allocations.

import * as THREE from 'three';

const SILT_POOL = 120;
const BUBBLE_POOL = 240;
const _dummy = new THREE.Object3D();

export class V8SiltAndBubbleSystem {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'Ironreef_V8SiltAndBubbles';
    this.group.userData.isVFX = true;
    scene.add(this.group);

    // 1. Soft translucent sandy silt clouds kicked up off seabed (edge-faded Fresnel shader)
    const siltGeo = new THREE.SphereGeometry(0.85, 7, 5);
    const siltMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0xb0a184) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalMatrix * mat3(instanceMatrix) * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main() { float soft = pow(max(0.0001, clamp(abs(dot(vN, vV)), 0.0, 1.0)), 2.3); gl_FragColor = vec4(uColor, soft * 0.24); }`,
    });
    this.siltMesh = new THREE.InstancedMesh(siltGeo, siltMat, SILT_POOL);
    this.siltMesh.frustumCulled = false;
    this.siltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.siltMesh.userData.isVFX = true;
    this.siltMesh.userData.excludeFromGtao = true;
    siltMat.userData = { excludeFromGtao: true };
    this.silts = [];
    for (let i = 0; i < SILT_POOL; i++) {
      this.silts.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], age: 0, maxAge: 2.4, baseScale: 1.0 });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.siltMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.siltCursor = 0;
    this.group.add(this.siltMesh);

    // 2. Glossy dielectric micro-bubbles (hollow Fresnel rim + bright specular sheen)
    const bubGeo = new THREE.SphereGeometry(0.095, 6, 5);
    const bubMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0xcffafe) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalMatrix * mat3(instanceMatrix) * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float rim = pow(max(0.0001, 1.0 - ndv), 2.1); float spec = pow(max(0.0001, clamp(dot(vN, normalize(vec3(0.35, 0.78, 0.52))), 0.0, 1.0)), 16.0); gl_FragColor = vec4(uColor, clamp(rim * 0.65 + spec * 0.85, 0.0, 0.72)); }`,
    });
    this.bubbleMesh = new THREE.InstancedMesh(bubGeo, bubMat, BUBBLE_POOL);
    this.bubbleMesh.frustumCulled = false;
    this.bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bubbleMesh.userData.isVFX = true;
    this.bubbleMesh.userData.excludeFromGtao = true;
    bubMat.userData = { excludeFromGtao: true };
    this.bubbles = [];
    for (let i = 0; i < BUBBLE_POOL; i++) {
      this.bubbles.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], age: 0, maxAge: 2.0, baseScale: 1.0 });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.bubbleCursor = 0;
    this.group.add(this.bubbleMesh);
  }

  emitSiltBurst(pos, count = 6, spreadMps = 3.2, baseScale = 1.0) {
    if (!pos) return;
    for (let i = 0; i < count; i++) {
      const s = this.silts[this.siltCursor];
      this.siltCursor = (this.siltCursor + 1) % SILT_POOL;
      const a = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * spreadMps;
      s.active = true;
      s.age = 0;
      s.maxAge = 1.6 + Math.random() * 1.4;
      s.baseScale = baseScale * (0.7 + Math.random() * 0.8);
      s.pos[0] = pos[0] + Math.cos(a) * 0.65;
      s.pos[1] = pos[1] + 0.15;
      s.pos[2] = pos[2] + Math.sin(a) * 0.65;
      s.vel[0] = Math.cos(a) * spd;
      s.vel[1] = 0.8 + Math.random() * 1.3;
      s.vel[2] = Math.sin(a) * spd;
    }
  }

  emitBubbles(pos, count = 8, spread = 0.8, riseMps = 3.4, scale = 1.0) {
    if (!pos) return;
    for (let i = 0; i < count; i++) {
      const b = this.bubbles[this.bubbleCursor];
      this.bubbleCursor = (this.bubbleCursor + 1) % BUBBLE_POOL;
      b.active = true;
      b.age = 0;
      b.maxAge = 1.2 + Math.random() * 1.4;
      b.baseScale = scale * (0.55 + Math.random() * 0.9);
      b.pos[0] = pos[0] + (Math.random() - 0.5) * spread;
      b.pos[1] = pos[1] + (Math.random() - 0.5) * spread;
      b.pos[2] = pos[2] + (Math.random() - 0.5) * spread;
      b.vel[0] = (Math.random() - 0.5) * 1.1;
      b.vel[1] = riseMps * (0.65 + Math.random() * 0.7);
      b.vel[2] = (Math.random() - 0.5) * 1.1;
    }
  }

  update(dt = 1 / 60, timeSec = 0) {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    let dirtySilt = false, activeSilts = 0;
    for (let i = 0; i < SILT_POOL; i++) {
      const s = this.silts[i];
      if (!s.active) continue;
      dirtySilt = true;
      s.age += safeDt;
      if (s.age >= s.maxAge) {
        s.active = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.siltMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      activeSilts++;
      const t = s.age / s.maxAge;
      const damp = Math.exp(-1.9 * safeDt);
      s.vel[0] *= damp;
      s.vel[2] *= damp;
      s.vel[1] = (s.vel[1] - 0.42 * safeDt) * Math.exp(-0.9 * safeDt);
      s.pos[0] += s.vel[0] * safeDt;
      s.pos[1] += s.vel[1] * safeDt;
      s.pos[2] += s.vel[2] * safeDt;
      const sc = s.baseScale * (0.6 + t * 2.1) * Math.sin(Math.min(1, t * 1.05) * Math.PI * 0.85 + 0.15);
      _dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
      _dummy.scale.set(sc * 1.25, sc * 0.65, sc * 1.25);
      _dummy.updateMatrix();
      this.siltMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtySilt) this.siltMesh.instanceMatrix.needsUpdate = true;
    this.siltMesh.visible = activeSilts > 0;

    let dirtyBub = false, activeBubs = 0;
    for (let i = 0; i < BUBBLE_POOL; i++) {
      const b = this.bubbles[i];
      if (!b.active) continue;
      dirtyBub = true;
      b.age += safeDt;
      if (b.age >= b.maxAge) {
        b.active = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.bubbleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      activeBubs++;
      const t = b.age / b.maxAge;
      b.pos[0] += (b.vel[0] + Math.sin(timeSec * 6.5 + i * 1.7) * 0.48) * safeDt;
      b.pos[1] += b.vel[1] * safeDt;
      b.pos[2] += (b.vel[2] + Math.cos(timeSec * 5.8 + i * 1.3) * 0.48) * safeDt;
      const sc = b.baseScale * (1.0 - t * 0.65);
      _dummy.position.set(b.pos[0], b.pos[1], b.pos[2]);
      _dummy.scale.setScalar(Math.max(0.01, sc));
      _dummy.updateMatrix();
      this.bubbleMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtyBub) this.bubbleMesh.instanceMatrix.needsUpdate = true;
    this.bubbleMesh.visible = activeBubs > 0;
  }

  onOriginShift(dx, dy, dz) {
    for (let i = 0; i < SILT_POOL; i++) if (this.silts[i].active) { this.silts[i].pos[0] -= dx; this.silts[i].pos[1] -= dy; this.silts[i].pos[2] -= dz; }
    for (let i = 0; i < BUBBLE_POOL; i++) if (this.bubbles[i].active) { this.bubbles[i].pos[0] -= dx; this.bubbles[i].pos[1] -= dy; this.bubbles[i].pos[2] -= dz; }
  }

  reset() {
    for (let i = 0; i < SILT_POOL; i++) this.silts[i].active = false;
    for (let i = 0; i < BUBBLE_POOL; i++) this.bubbles[i].active = false;
    this.siltMesh.visible = false;
    this.bubbleMesh.visible = false;
  }

  dispose() {
    this.siltMesh.geometry.dispose(); this.siltMesh.material.dispose();
    this.bubbleMesh.geometry.dispose(); this.bubbleMesh.material.dispose();
    this.group.parent?.remove(this.group);
  }
}
