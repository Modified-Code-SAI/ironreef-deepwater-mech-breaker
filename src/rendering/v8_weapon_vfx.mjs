// Ironreef v8.0: Zero-GC Pooled Riot 5-Tier Underwater Weapon VFX System.
// Supercavitating vapor cones, sinking brass shell casings (InstancedMesh), 12-segment
// catenary harpoon cable, 2-stage torpedo ignition & spiral bubble trails, [R] boiling
// steam-vent plumes, and dark-backed pressurized blast shockwaves.

import * as THREE from 'three';

const SHELL_POOL_SIZE = 96;
const STEAM_POOL_SIZE = 64;
const RING_POOL_SIZE = 18;
const CONE_POOL_SIZE = 32;
const CABLE_SEGMENTS = 12;

const _dummy = new THREE.Object3D();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();

export class V8WeaponVFXSystem {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'Ironreef_V8WeaponVFX';
    this.group.userData.isVFX = true;
    scene.add(this.group);

    // 1. Tumbling sinking brass/thermal shell casings (quadratic water drag + flutter)
    const shellGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6);
    shellGeo.rotateZ(Math.PI * 0.5);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xd4a44d,
      metalness: 0.92,
      roughness: 0.28,
      emissive: 0x4b2a08,
      emissiveIntensity: 0.35,
    });
    this.shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, SHELL_POOL_SIZE);
    this.shellMesh.frustumCulled = false;
    this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shellMesh.userData.isVFX = true;
    this.shellMesh.userData.excludeFromGtao = true;
    this.shells = [];
    for (let i = 0; i < SHELL_POOL_SIZE; i++) {
      this.shells.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], rot: [0, 0, 0], spin: [0, 0, 0], age: 0, maxAge: 2.2 });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellCursor = 0;
    this.group.add(this.shellMesh);

    // 2. Supercavitating 2-tone amber-gold core + aqua vapor-cone tracers (slimmed for crisp Plate 03 readability)
    const coneGeo = new THREE.ConeGeometry(0.072, 1.48, 10, 1, true);
    coneGeo.translate(0, -0.74, 0);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uCoreColor: { value: new THREE.Color(0xfde68a) },
        uMidColor: { value: new THREE.Color(0xf97316) },
        uRimColor: { value: new THREE.Color(0x38bdf8) },
      },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCoreColor; uniform vec3 uMidColor; uniform vec3 uRimColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float rim = pow(max(ndv, 0.0001), 1.45); float tip = smoothstep(0.0, 0.24, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y)); vec3 flameCol = mix(uMidColor, uCoreColor, smoothstep(0.45, 0.92, vUv.y) * ndv); vec3 col = mix(uRimColor * 0.72, flameCol * 1.15, smoothstep(0.35, 0.85, ndv)); gl_FragColor = vec4(col, rim * tip * 0.52); }`,
    });
    this.coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, CONE_POOL_SIZE);
    this.coneMesh.frustumCulled = false;
    this.coneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coneMesh.userData.isVFX = true;
    this.coneMesh.userData.excludeFromGtao = true;
    this.cones = [];
    for (let i = 0; i < CONE_POOL_SIZE; i++) {
      this.cones.push({ active: false, pos: [0, 0, 0], dir: [0, 0, -1], age: 0, maxAge: 0.14 });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.coneMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.coneCursor = 0;
    this.group.add(this.coneMesh);

    // 3. Boiling [R] Thermal Steam-Vent Plumes & Torpedo Ignition Puffs (billowing lateral white-cyan steam)
    const steamGeo = new THREE.SphereGeometry(0.36, 10, 8);
    const steamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(0xe6f8fd) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main() { float soft = pow(max(clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0001), 2.35); gl_FragColor = vec4(uColor, soft * 0.22); }`,
    });
    this.steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, STEAM_POOL_SIZE);
    this.steamMesh.frustumCulled = false;
    this.steamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.steamMesh.userData.isVFX = true;
    this.steamMesh.userData.excludeFromGtao = true;
    this.steams = [];
    for (let i = 0; i < STEAM_POOL_SIZE; i++) {
      this.steams.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], scale: 0.5, age: 0, maxAge: 1.2 });
      _dummy.position.set(0, -9999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.steamMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.steamCursor = 0;
    this.group.add(this.steamMesh);

    // 4. Dark-Backed Pressurized Shockwave Rings (Riot 5-tier crisp razor edge + subtle backing)
    this.rings = [];
    const outerGeo = new THREE.TorusGeometry(1.0, 0.018, 6, 48);
    const backGeo = new THREE.TorusGeometry(1.005, 0.032, 6, 48);
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const grp = new THREE.Group();
      const bright = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      const dark = new THREE.Mesh(
        backGeo,
        new THREE.MeshBasicMaterial({ color: 0x0d0a12, transparent: true, opacity: 0.0, depthWrite: false })
      );
      dark.userData.excludeFromGtao = true;
      bright.userData.excludeFromGtao = true;
      grp.add(dark, bright);
      grp.visible = false;
      grp.userData.isVFX = true;
      grp.userData.excludeFromGtao = true;
      this.group.add(grp);
      this.rings.push({ grp, bright, dark, active: false, age: 0, maxAge: 0.48, maxRadius: 8 });
    }
    this.ringCursor = 0;

    // 5. 12-Segment Catenary Harpoon Cable (slack sinusoidal whip -> taut cyan tension line)
    this.cablePositions = new Float32Array((CABLE_SEGMENTS + 1) * 3);
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.BufferAttribute(this.cablePositions, 3));
    this.cableMat = new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.92 });
    this.cableLine = new THREE.Line(cableGeo, this.cableMat);
    this.cableLine.visible = false;
    this.cableLine.frustumCulled = false;
    this.cableLine.userData.isVFX = true;
    this.cableLine.userData.excludeFromGtao = true;
    this.group.add(this.cableLine);
  }

  spawnShellCasing(pos, rightVec = [1, 0, 0], upVec = [0, 1, 0]) {
    const s = this.shells[this.shellCursor];
    this.shellCursor = (this.shellCursor + 1) % SHELL_POOL_SIZE;
    s.active = true;
    s.age = 0;
    s.maxAge = 2.1;
    s.pos[0] = pos[0]; s.pos[1] = pos[1]; s.pos[2] = pos[2];
    const spread = 1.6 + Math.random() * 1.4;
    s.vel[0] = rightVec[0] * spread + (Math.random() - 0.5) * 0.8;
    s.vel[1] = upVec[1] * 1.4 + Math.random() * 0.6;
    s.vel[2] = rightVec[2] * spread + (Math.random() - 0.5) * 0.8;
    s.spin[0] = (Math.random() - 0.5) * 9;
    s.spin[1] = (Math.random() - 0.5) * 9;
    s.spin[2] = (Math.random() - 0.5) * 9;
  }

  spawnCavitationCone(pos, dir) {
    const c = this.cones[this.coneCursor];
    this.coneCursor = (this.coneCursor + 1) % CONE_POOL_SIZE;
    c.active = true;
    c.age = 0;
    c.maxAge = 0.14;
    c.pos[0] = pos[0]; c.pos[1] = pos[1]; c.pos[2] = pos[2];
    c.dir[0] = dir[0]; c.dir[1] = dir[1]; c.dir[2] = dir[2];
  }

  spawnSteamPlume(pos, dir = [0, 1, 0], count = 10) {
    for (let i = 0; i < count; i++) {
      const st = this.steams[this.steamCursor];
      this.steamCursor = (this.steamCursor + 1) % STEAM_POOL_SIZE;
      st.active = true;
      st.age = 0;
      st.maxAge = 0.7 + Math.random() * 0.65;
      st.scale = 0.45 + Math.random() * 0.55;
      st.pos[0] = pos[0] + (Math.random() - 0.5) * 1.4;
      st.pos[1] = pos[1] + (Math.random() - 0.5) * 1.2;
      st.pos[2] = pos[2] + (Math.random() - 0.5) * 1.4;
      const spd = 2.5 + Math.random() * 4.5;
      st.vel[0] = dir[0] * spd + (Math.random() - 0.5) * 3.8;
      st.vel[1] = dir[1] * spd * 0.6 + 1.8 + Math.random() * 2.2;
      st.vel[2] = dir[2] * spd + (Math.random() - 0.5) * 3.8;
    }
  }

  spawnShockwaveRing(pos, maxRadius = 2.8, hexColor = 0x67e8f9) {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % RING_POOL_SIZE;
    r.active = true;
    r.age = 0;
    r.maxAge = 0.26;
    r.maxRadius = Math.min(3.2, maxRadius);
    r.grp.position.set(pos[0], pos[1], pos[2]);
    r.grp.rotation.set(Math.PI * 0.5 + (Math.random() - 0.5) * 0.25, Math.random() * Math.PI, 0);
    r.bright.material.color.setHex(hexColor);
    r.grp.visible = true;
  }

  updateCatenaryHarpoon(startPos, endPos, isTaut = true, timeSec = 0) {
    if (!startPos || !endPos) {
      this.cableLine.visible = false;
      return;
    }
    this.cableLine.visible = true;
    const dx = endPos[0] - startPos[0];
    const dy = endPos[1] - startPos[1];
    const dz = endPos[2] - startPos[2];
    const len = Math.hypot(dx, dy, dz);
    const sag = isTaut ? Math.min(0.45, len * 0.012) : Math.min(2.8, len * 0.085);
    const attr = this.cableLine.geometry.attributes.position;
    for (let i = 0; i <= CABLE_SEGMENTS; i++) {
      const t = i / CABLE_SEGMENTS;
      const arch = 4 * t * (1 - t);
      const whip = isTaut ? Math.sin(t * Math.PI * 3 + timeSec * 28) * 0.04 : Math.sin(t * Math.PI * 2 + timeSec * 16) * 0.55;
      attr.setXYZ(
        i,
        startPos[0] + dx * t + whip * arch * 0.35,
        startPos[1] + dy * t - sag * arch,
        startPos[2] + dz * t + whip * arch * 0.35
      );
    }
    attr.needsUpdate = true;
    this.cableMat.color.setHex(isTaut ? 0x67e8f9 : 0xfbbf24);
  }

  update(dt = 1 / 60, timeSec = 0) {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    let dirtyShells = false;
    for (let i = 0; i < SHELL_POOL_SIZE; i++) {
      const s = this.shells[i];
      if (!s.active) continue;
      dirtyShells = true;
      s.age += safeDt;
      if (s.age >= s.maxAge) {
        s.active = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.shellMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      // Sinking brass drag + buoyant flutter wobble
      s.vel[1] -= 3.6 * safeDt;
      const damp = Math.exp(-2.8 * safeDt);
      s.vel[0] *= damp; s.vel[1] *= damp; s.vel[2] *= damp;
      s.pos[0] += (s.vel[0] + Math.sin(timeSec * 8 + i) * 0.35) * safeDt;
      s.pos[1] += s.vel[1] * safeDt;
      s.pos[2] += (s.vel[2] + Math.cos(timeSec * 7 + i) * 0.35) * safeDt;
      s.rot[0] += s.spin[0] * safeDt; s.rot[1] += s.spin[1] * safeDt; s.rot[2] += s.spin[2] * safeDt;
      _dummy.position.set(s.pos[0], s.pos[1], s.pos[2]);
      _dummy.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
      _dummy.scale.setScalar(Math.max(0.01, 1.0 - s.age / s.maxAge * 0.35));
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtyShells) this.shellMesh.instanceMatrix.needsUpdate = true;

    let dirtyCones = false;
    for (let i = 0; i < CONE_POOL_SIZE; i++) {
      const c = this.cones[i];
      if (!c.active) continue;
      dirtyCones = true;
      c.age += safeDt;
      if (c.age >= c.maxAge) {
        c.active = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.coneMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const fade = 1.0 - c.age / c.maxAge;
      _dir.set(c.dir[0], c.dir[1], c.dir[2]).normalize();
      _quat.setFromUnitVectors(_up, _dir);
      _dummy.position.set(c.pos[0], c.pos[1], c.pos[2]);
      _dummy.quaternion.copy(_quat);
      _dummy.scale.set(fade * 1.1 + 0.15, 1.0 + (1.0 - fade) * 0.9, fade * 1.1 + 0.15);
      _dummy.updateMatrix();
      this.coneMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtyCones) this.coneMesh.instanceMatrix.needsUpdate = true;

    let dirtySteam = false;
    for (let i = 0; i < STEAM_POOL_SIZE; i++) {
      const st = this.steams[i];
      if (!st.active) continue;
      dirtySteam = true;
      st.age += safeDt;
      if (st.age >= st.maxAge) {
        st.active = false;
        _dummy.position.set(0, -9999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.steamMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const t = st.age / st.maxAge;
      const damp = Math.exp(-3.1 * safeDt);
      st.vel[0] *= damp; st.vel[2] *= damp;
      st.vel[1] += 2.2 * safeDt;
      st.pos[0] += st.vel[0] * safeDt;
      st.pos[1] += st.vel[1] * safeDt;
      st.pos[2] += st.vel[2] * safeDt;
      const sc = st.scale * (0.65 + t * 2.2) * (1.0 - t * 0.45);
      _dummy.position.set(st.pos[0], st.pos[1], st.pos[2]);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(Math.max(0.01, sc));
      _dummy.updateMatrix();
      this.steamMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtySteam) this.steamMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += safeDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.grp.visible = false;
        continue;
      }
      const t = r.age / r.maxAge;
      const sc = 0.6 + Math.pow(t, 0.55) * r.maxRadius;
      r.grp.scale.setScalar(sc);
      r.bright.material.opacity = (1.0 - t) * 0.44;
      r.dark.material.opacity = (1.0 - t) * 0.42;
    }
  }
}
