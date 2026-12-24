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

    // 1. Tumbling sinking gleaming brass/thermal shell casings (quadratic water drag + flutter)
    const shellGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.22, 6);
    shellGeo.rotateZ(Math.PI * 0.5);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xe8b954, metalness: 0.88, roughness: 0.24, emissive: 0x7c450d, emissiveIntensity: 0.42 });
    this.shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, SHELL_POOL_SIZE);
    this.shellMesh.frustumCulled = false; this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shellMesh.userData.isVFX = true; this.shellMesh.userData.excludeFromGtao = true;
    this.shells = [];
    for (let i = 0; i < SHELL_POOL_SIZE; i++) {
      this.shells.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], rot: [0, 0, 0], spin: [0, 0, 0], age: 0, maxAge: 2.2 });
      _dummy.position.set(0, -9999, 0); _dummy.scale.setScalar(0.001); _dummy.updateMatrix(); this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellCursor = 0; this.group.add(this.shellMesh);

    // 2. Supercavitating Plate 03 blazing amber-orange muzzle jets -> white-hot core -> long silver-cyan vapor lances
    const coneGeo = new THREE.CylinderGeometry(0.065, 0.44, 13.4, 10, 1, true);
    coneGeo.translate(0, 6.7, 0);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uCoreColor: { value: new THREE.Color(0xfffbeb) }, uMidColor: { value: new THREE.Color(0xff7a12) }, uRimColor: { value: new THREE.Color(0xdbeafe) } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalMatrix * mat3(instanceMatrix) * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCoreColor; uniform vec3 uMidColor; uniform vec3 uRimColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main() { float ndv = clamp(abs(dot(vN, vV)), 0.0, 1.0); float rim = pow(max(ndv, 0.0001), 0.95); float body = smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.80, 1.0, vUv.y)); float muzzle = 1.0 - smoothstep(0.04, 0.44, vUv.y); vec3 flameCol = mix(uMidColor, uCoreColor, (1.0 - smoothstep(0.0, 0.28, vUv.y)) * ndv); vec3 col = mix(uRimColor * 1.25, flameCol * 2.35, muzzle); gl_FragColor = vec4(col, clamp(rim * body * (0.72 + 0.28 * muzzle), 0.0, 0.98)); }`,
    });
    this.coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, CONE_POOL_SIZE);
    this.coneMesh.frustumCulled = false; this.coneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coneMesh.userData.isVFX = true; this.coneMesh.userData.excludeFromGtao = true;
    this.cones = [];
    for (let i = 0; i < CONE_POOL_SIZE; i++) {
      this.cones.push({ active: false, pos: [0, 0, 0], dir: [0, 0, -1], age: 0, maxAge: 0.14 });
      _dummy.position.set(0, -9999, 0); _dummy.scale.setScalar(0.001); _dummy.updateMatrix(); this.coneMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.coneCursor = 0; this.group.add(this.coneMesh);

    // 3. Boiling [R] Thermal Steam-Vent Plumes & Torpedo Ignition Puffs (billowing lateral white-cyan steam)
    const steamGeo = new THREE.SphereGeometry(0.42, 8, 6);
    const steamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(0xdceff6) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vec3 n = normalMatrix * mat3(instanceMatrix) * normal; vN = n / max(length(n), 0.0001); vV = (-mv.xyz) / max(length(mv.xyz), 0.0001); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main() { float soft = pow(max(clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0001), 3.1); gl_FragColor = vec4(uColor, soft * 0.22); }`,
    });
    this.steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, STEAM_POOL_SIZE);
    this.steamMesh.frustumCulled = false; this.steamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.steamMesh.userData.isVFX = true; this.steamMesh.userData.excludeFromGtao = true;
    this.steams = [];
    for (let i = 0; i < STEAM_POOL_SIZE; i++) {
      this.steams.push({ active: false, pos: [0, 0, 0], vel: [0, 0, 0], scale: 0.5, age: 0, maxAge: 1.2 });
      _dummy.position.set(0, -9999, 0); _dummy.scale.setScalar(0.001); _dummy.updateMatrix(); this.steamMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.steamCursor = 0; this.group.add(this.steamMesh);

    // 4. Instanced Cavitation Shockwave Rings (1 draw call total — sleek subtle vapor rings!)
    this.rings = [];
    const outerGeo = new THREE.TorusGeometry(1.0, 0.014, 6, 28);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xbfe7fb, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
    ringMat.userData = { excludeFromGtao: true };
    this.ringMesh = new THREE.InstancedMesh(outerGeo, ringMat, RING_POOL_SIZE);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.userData.isVFX = true;
    this.ringMesh.userData.excludeFromGtao = true;
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      this.rings.push({ active: false, pos: [0, 0, 0], dir: [0, 1, 0], age: 0, maxAge: 0.34, maxRadius: 2.2 });
      _dummy.position.set(0, -9999, 0); _dummy.scale.setScalar(0.001); _dummy.updateMatrix();
      this.ringMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.group.add(this.ringMesh);
    this.ringCursor = 0;

    // 5. Crisp 3D Volumetric Harpoon Tether Beam + 12-Segment Catenary Guide Line (visible > 1px on Chromium!)
    this.cablePositions = new Float32Array((CABLE_SEGMENTS + 1) * 3);
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.BufferAttribute(this.cablePositions, 3));
    this.cableMat = new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.92 });
    this.cableLine = new THREE.Line(cableGeo, this.cableMat);
    this.cableLine.visible = false; this.cableLine.frustumCulled = false; this.cableLine.userData.isVFX = true; this.cableLine.userData.excludeFromGtao = true;
    const beamGeo = new THREE.CylinderGeometry(0.115, 0.115, 1.0, 6, 1, true); beamGeo.translate(0, 0.5, 0);
    this.cableBeamMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
    this.cableBeam = new THREE.Mesh(beamGeo, this.cableBeamMat);
    this.cableBeam.visible = false; this.cableBeam.frustumCulled = false; this.cableBeam.userData.isVFX = true; this.cableBeam.userData.excludeFromGtao = true;
    this.impactFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), new THREE.MeshBasicMaterial({ color: 0xffa62b, transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.impactFlash.visible = false; this.impactFlash.frustumCulled = false; this.impactFlash.userData.isVFX = true; this.impactFlash.userData.excludeFromGtao = true;
    this.harpoonBurstRem = 0; this.harpoonBurstStart = null; this.harpoonBurstEnd = null; this._warmFrames = 0;
    this.arcPts = new Float32Array(7 * 3);
    const arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPts, 3));
    this.arcLine = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.96 }));
    this.arcLine.visible = false; this.arcLine.frustumCulled = false; this.arcLine.userData.isVFX = true; this.arcLine.userData.excludeFromGtao = true;
    this.arcRem = 0;
    this.group.add(this.cableLine, this.cableBeam, this.impactFlash, this.arcLine);
  }

  spawnShellCasing(pos, rightVec = [1, 0, 0], upVec = [0, 1, 0]) {
    const s = this.shells[this.shellCursor]; this.shellCursor = (this.shellCursor + 1) % SHELL_POOL_SIZE;
    s.active = true; s.age = 0; s.maxAge = 2.1; s.pos[0] = pos[0]; s.pos[1] = pos[1]; s.pos[2] = pos[2];
    const spread = 1.6 + Math.random() * 1.4;
    s.vel[0] = rightVec[0] * spread + (Math.random() - 0.5) * 0.8; s.vel[1] = upVec[1] * 1.4 + Math.random() * 0.6; s.vel[2] = rightVec[2] * spread + (Math.random() - 0.5) * 0.8;
    s.spin[0] = (Math.random() - 0.5) * 9; s.spin[1] = (Math.random() - 0.5) * 9; s.spin[2] = (Math.random() - 0.5) * 9;
  }

  spawnCavitationCone(pos, dir) {
    const c = this.cones[this.coneCursor]; this.coneCursor = (this.coneCursor + 1) % CONE_POOL_SIZE;
    c.active = true; c.age = 0; c.maxAge = 0.34;
    c.pos[0] = pos[0]; c.pos[1] = pos[1]; c.pos[2] = pos[2]; c.dir[0] = dir[0]; c.dir[1] = dir[1]; c.dir[2] = dir[2];
  }
  spawnArcLightning(startPos, endPos) {
    if (!startPos || !endPos) return;
    const attr = this.arcLine.geometry.attributes.position;
    for (let i = 0; i < 7; i++) {
      const t = i / 6, j = i === 0 || i === 6 ? 0 : (i % 2 === 0 ? 0.55 : -0.55);
      attr.setXYZ(i, startPos[0] + (endPos[0] - startPos[0]) * t + j, startPos[1] + (endPos[1] - startPos[1]) * t + Math.abs(j) * 0.4, startPos[2] + (endPos[2] - startPos[2]) * t - j * 0.7);
    }
    attr.needsUpdate = true; this.arcLine.visible = true; this.arcRem = 0.24;
  }
  triggerHarpoonBurst(startPos, endPos, durationSec = 0.72) {
    if (!startPos || !endPos) return;
    this.harpoonBurstStart = [...startPos]; this.harpoonBurstEnd = [...endPos]; this.harpoonBurstRem = durationSec;
    this.updateCatenaryHarpoon(startPos, endPos, true, 0);
    this.impactFlash.position.set(endPos[0], endPos[1], endPos[2]); this.impactFlash.scale.setScalar(1.25); this.impactFlash.visible = true;
  }

  spawnSteamPlume(pos, dir = [0, 1, 0], count = 10) {
    for (let i = 0; i < count; i++) {
      const st = this.steams[this.steamCursor]; this.steamCursor = (this.steamCursor + 1) % STEAM_POOL_SIZE;
      st.active = true; st.age = 0; st.maxAge = 0.7 + Math.random() * 0.65; st.scale = 0.45 + Math.random() * 0.55;
      st.pos[0] = pos[0] + (Math.random() - 0.5) * 1.4; st.pos[1] = pos[1] + (Math.random() - 0.5) * 1.2; st.pos[2] = pos[2] + (Math.random() - 0.5) * 1.4;
      const spd = 2.5 + Math.random() * 4.5;
      st.vel[0] = dir[0] * spd + (Math.random() - 0.5) * 3.8; st.vel[1] = dir[1] * spd * 0.6 + 1.8 + Math.random() * 2.2; st.vel[2] = dir[2] * spd + (Math.random() - 0.5) * 3.8;
    }
  }

  spawnShockwaveRing(pos, maxRadius = 2.4, _hexColor = 0x67e8f9, dir = null) {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % RING_POOL_SIZE;
    r.active = true; r.age = 0; r.maxAge = 0.28; r.maxRadius = Math.min(1.15, maxRadius);
    r.pos[0] = pos[0]; r.pos[1] = pos[1]; r.pos[2] = pos[2];
    if (dir) { r.dir[0] = dir[0]; r.dir[1] = dir[1]; r.dir[2] = dir[2]; }
    else { r.dir[0] = 0; r.dir[1] = 1; r.dir[2] = 0; }
  }

  updateCatenaryHarpoon(startPos, endPos, isTaut = true, timeSec = 0) {
    if (!startPos || !endPos) {
      this.cableLine.visible = false; this.cableBeam.visible = false;
      return;
    }
    this.cableLine.visible = true;
    const dx = endPos[0] - startPos[0], dy = endPos[1] - startPos[1], dz = endPos[2] - startPos[2];
    const len = Math.hypot(dx, dy, dz);
    this.cableBeam.visible = len > 0.5;
    if (len > 0.5) {
      _dir.set(dx / len, dy / len, dz / len); _quat.setFromUnitVectors(_up, _dir);
      this.cableBeam.position.set(startPos[0], startPos[1], startPos[2]);
      this.cableBeam.quaternion.copy(_quat); this.cableBeam.scale.set(1, len, 1);
      this.cableBeamMat.color.setHex(isTaut ? 0x67e8f9 : 0xfbbf24);
    }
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
    if (this.arcRem > 0) { this.arcRem = Math.max(0, this.arcRem - safeDt); if (this.arcRem <= 0) this.arcLine.visible = false; }
    if (this.harpoonBurstRem > 0) {
      this.harpoonBurstRem = Math.max(0, this.harpoonBurstRem - safeDt);
      if (this.harpoonBurstRem > 0 && this.harpoonBurstStart && this.harpoonBurstEnd) {
        this.updateCatenaryHarpoon(this.harpoonBurstStart, this.harpoonBurstEnd, true, timeSec);
        const f = Math.min(1, this.harpoonBurstRem / 0.45);
        this.impactFlash.visible = true; this.impactFlash.scale.setScalar(0.55 + f * 1.05); this.impactFlash.rotation.set(timeSec * 14, timeSec * 18, 0);
      } else { this.impactFlash.visible = false; this.updateCatenaryHarpoon(null, null); }
    } else if (this.impactFlash.visible) { this.impactFlash.visible = false; }
    let dirtyShells = false, activeShells = 0;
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
      activeShells++;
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
    const warm = ++this._warmFrames <= 3;
    this.shellMesh.visible = warm || activeShells > 0;

    let dirtyCones = false, activeCones = 0;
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
      activeCones++;
      const fade = 1.0 - c.age / c.maxAge;
      _dir.set(c.dir[0], c.dir[1], c.dir[2]);
      if (_dir.lengthSq() > 1e-6) _dir.normalize(); else _dir.set(0, 0, -1);
      _quat.setFromUnitVectors(_up, _dir);
      _dummy.position.set(c.pos[0], c.pos[1], c.pos[2]);
      _dummy.quaternion.copy(_quat);
      _dummy.scale.set(fade * 1.1 + 0.15, 1.0 + (1.0 - fade) * 0.9, fade * 1.1 + 0.15);
      _dummy.updateMatrix();
      this.coneMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtyCones) this.coneMesh.instanceMatrix.needsUpdate = true;
    this.coneMesh.visible = warm || activeCones > 0;

    let dirtySteam = false, activeSteam = 0;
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
      activeSteam++;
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
    this.steamMesh.visible = warm || activeSteam > 0;

    let dirtyRings = false, activeRings = 0;
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      dirtyRings = true;
      r.age += safeDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        _dummy.position.set(0, -9999, 0); _dummy.scale.setScalar(0.001); _dummy.updateMatrix();
        this.ringMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      activeRings++;
      const t = r.age / r.maxAge;
      const sc = (0.35 + Math.pow(t, 0.55) * r.maxRadius) * (1.0 - Math.max(0, t - 0.72) * 2.5);
      _dir.set(r.dir[0], r.dir[1], r.dir[2]);
      if (_dir.lengthSq() > 1e-6) _dir.normalize(); else _dir.set(0, 1, 0);
      _quat.setFromUnitVectors(_up, _dir);
      _dummy.position.set(r.pos[0], r.pos[1], r.pos[2]);
      _dummy.quaternion.copy(_quat);
      _dummy.rotateX(Math.PI * 0.5);
      _dummy.scale.setScalar(Math.max(0.01, sc));
      _dummy.updateMatrix();
      this.ringMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dirtyRings) this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringMesh.visible = warm || activeRings > 0;
  }

  onOriginShift(dx, dy, dz) {
    for (const arr of [this.shells, this.cones, this.steams, this.rings]) for (let i = 0; i < arr.length; i++) if (arr[i].active) { arr[i].pos[0] -= dx; arr[i].pos[1] -= dy; arr[i].pos[2] -= dz; }
    if (this.harpoonBurstStart) { this.harpoonBurstStart[0] -= dx; this.harpoonBurstStart[1] -= dy; this.harpoonBurstStart[2] -= dz; }
    if (this.harpoonBurstEnd) { this.harpoonBurstEnd[0] -= dx; this.harpoonBurstEnd[1] -= dy; this.harpoonBurstEnd[2] -= dz; }
    if (this.impactFlash.visible) { this.impactFlash.position.x -= dx; this.impactFlash.position.y -= dy; this.impactFlash.position.z -= dz; }
  }
  reset() {
    for (const arr of [this.shells, this.cones, this.steams, this.rings]) for (let i = 0; i < arr.length; i++) arr[i].active = false;
    this.harpoonBurstRem = 0; this.arcRem = 0;
    this.shellMesh.visible = this.coneMesh.visible = this.steamMesh.visible = this.ringMesh.visible = this.cableLine.visible = this.cableBeam.visible = this.impactFlash.visible = this.arcLine.visible = false;
  }
  dispose() {
    for (const m of [this.shellMesh, this.coneMesh, this.steamMesh, this.ringMesh, this.cableLine, this.cableBeam, this.impactFlash, this.arcLine]) { m.geometry.dispose(); m.material.dispose(); }
    this.group.parent?.remove(this.group);
  }
}
