/**
 * AAA Zero-Allocation Spell/Combat VFX Pool & NeoDark Studio HUD / Settings Kit
 * Copy directly into `src/vfx/aaa_vfx_and_hud_kit.js` in any Three.js build.
 *
 * Solves two notorious browser-game bugs permanently:
 *  1. Zero "Black Square" Particle/Decal Artifacts: `createSoftGlowTexture()` synthesizes a
 *     smooth Gaussian radial falloff with strict 0-alpha borders, `depthWrite: false`,
 *     `polygonOffset`, and finite HDR color clamping (`<= 12.0`).
 *  2. Zero Mid-Combat Garbage-Collection Stutter: `AAAVFXPool` pre-allocates ring-buffered
 *     particle bursts, expanding shockwave rings, ground enemy-attack telegraph decals, and
 *     dynamic `SlashRibbonTrail` weapon/projectile arcs at startup.
 *  3. Studio NeoDark Glass HUD (`createAAANeoDarkHUD`): Title/Attract overlay, delayed white
 *     damage-trail health/shield bars, `LMB/RMB/Q/F/E` ability cooldown hotbar, floating
 *     world-to-screen crit/damage numbers, live `FPS · Quality` badge, and `Esc` Settings Drawer.
 */

import * as THREE from 'three';

const _poolColorTmp = new THREE.Color();

export function createFeatheredImpactFlareTexture(rays = 12, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - cx) / cx;
      const dy = (y - cx) / cx;
      const r = Math.hypot(dx, dy);
      const idx = (y * size + x) * 4;
      if (r >= 1.0) {
        d[idx + 3] = 0;
        continue;
      }
      const ang = Math.atan2(dy, dx);
      const star = Math.pow(0.5 + 0.5 * Math.cos(ang * rays), 3.2);
      const core = Math.pow(1.0 - r, 2.6);
      const spikes = star * Math.pow(1.0 - r, 1.35) * 0.85;
      const a = Math.min(1.0, core + spikes);
      d[idx + 0] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftGlowTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half - 2);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.72)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)'); // Strict 0 alpha border prevents square edges!
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class AAAVFXPool {
  constructor(scene, { maxParticles = 1200, maxRings = 24, maxTelegraphs = 16 } = {}) {
    this.scene = scene;
    this.softTex = typeof document !== 'undefined' ? createSoftGlowTexture(128) : null;

    // 1. Pre-allocated GPU Particle Pool (zero allocations on spawnBurst!)
    this.maxParticles = maxParticles;
    this.pCursor = 0;
    this.pPos = new Float32Array(maxParticles * 3);
    this.pCol = new Float32Array(maxParticles * 3);
    this.pVel = new Float32Array(maxParticles * 3);
    this.pLife = new Float32Array(maxParticles);
    this.pMaxLife = new Float32Array(maxParticles);
    this.pGrav = new Float32Array(maxParticles);
    this._particlesDirty = true;

    for (let i = 0; i < maxParticles; i++) {
      this.pPos[i * 3 + 1] = -9999;
      this.pLife[i] = 0;
      this.pMaxLife[i] = 1;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));

    const pMat = new THREE.PointsMaterial({
      size: 0.16, // Tight crisp spark size so particles never blur over character silhouettes!
      map: this.softTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false, // Mandatory: prevents black-square occlusion cards!
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(pGeo, pMat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    // 2. Ring-buffered Shockwave Pool
    this.rings = [];
    this.ringCursor = 0;
    const ringGeo = new THREE.RingGeometry(0.62, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < maxRings; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, age: 0, dur: 0.4, maxR: 4.0, active: false });
    }

    // 3. Ring-buffered Enemy Attack Ground Telegraph Decals (fair, readable combat cues!)
    this.telegraphs = [];
    this.teleCursor = 0;
    const diskGeo = new THREE.CircleGeometry(1.0, 48);
    diskGeo.rotateX(-Math.PI / 2);
    const borderGeo = new THREE.RingGeometry(0.93, 1.0, 48);
    borderGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < maxTelegraphs; i++) {
      const group = new THREE.Group();
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const rimMat = new THREE.MeshBasicMaterial({
        color: 0xff9f43,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const fillMesh = new THREE.Mesh(diskGeo, fillMat);
      const rimMesh = new THREE.Mesh(borderGeo, rimMat);
      group.add(fillMesh, rimMesh);
      group.visible = false;
      scene.add(group);
      this.telegraphs.push({ group, fillMesh, rimMesh, age: 0, dur: 1.0, radius: 3.0, active: false });
    }

    // 4. Ring-buffered Tapered Crescent Swing Arcs (emitted on active attack frames even on whiff!)
    this.crescents = [];
    this.crescentCursor = 0;
    const cresTex = typeof document !== 'undefined' ? createFeatheredCrescentTexture() : null;
    const cresGeo = new THREE.RingGeometry(0.58, 1.0, 72, 2, -Math.PI * 0.62, Math.PI * 1.24);
    cresGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: cresTex,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.NormalBlending, // Daytime-safe color retention!
      });
      const mesh = new THREE.Mesh(cresGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.crescents.push({ mesh, age: 0, dur: 0.22, radius: 2.2, active: false });
    }

    // 5. Ring-buffered 12-Ray Feathered Radial Impact Flares (replaces flat polygon stars!)
    this.flares = [];
    this.flareCursor = 0;
    const flareTex = typeof document !== 'undefined' ? createFeatheredImpactFlareTexture(12, 256) : null;
    const flareGeo = new THREE.PlaneGeometry(1.0, 1.0);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd28a,
        map: flareTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
      });
      const mesh = new THREE.Mesh(flareGeo, mat);
      mesh.visible = false;
      mesh.userData.isVFX = true;
      scene.add(mesh);
      this.flares.push({ mesh, age: 0, dur: 0.16, scale: 1.8, active: false });
    }
  }

  spawnBurst(origin, {
    hex = '#ffaa44',
    hdrBoost = 2.2,
    count = 28,
    speed = 6.5,
    spread = 1.0,
    upBias = 2.2,
    lifeSec = 0.55,
    gravity = -12.0,
  } = {}) {
    const c = _poolColorTmp.set(hex);
    this._particlesDirty = true;
    // Clamp finite HDR multiplier <= 10.0 so bloom stays crisp and NaN-free
    const boost = Math.min(Math.max(hdrBoost, 0.2), 10.0);
    const cr = c.r * boost;
    const cg = c.g * boost;
    const cb = c.b * boost;

    for (let n = 0; n < count; n++) {
      const i = this.pCursor;
      this.pCursor = (this.pCursor + 1) % this.maxParticles;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speed * (0.4 + Math.random() * 0.85);

      this.pPos[i * 3 + 0] = origin.x + (Math.random() - 0.5) * 0.15;
      this.pPos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.15;
      this.pPos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.15;

      this.pVel[i * 3 + 0] = Math.sin(phi) * Math.cos(theta) * spd * spread;
      this.pVel[i * 3 + 1] = Math.abs(Math.cos(phi)) * spd + upBias;
      this.pVel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd * spread;

      this.pCol[i * 3 + 0] = cr;
      this.pCol[i * 3 + 1] = cg;
      this.pCol[i * 3 + 2] = cb;

      const dur = lifeSec * (0.65 + Math.random() * 0.55);
      this.pLife[i] = dur;
      this.pMaxLife[i] = dur;
      this.pGrav[i] = gravity;
    }
  }

  spawnShockwaveRing(origin, { hex = '#70d6ff', maxRadius = 5.5, durationSec = 0.38, yOffset = 0.08 } = {}) {
    const slot = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    slot.active = true;
    slot.age = 0;
    slot.dur = Math.max(durationSec, 0.08);
    slot.maxR = maxRadius;
    slot.mesh.position.set(origin.x, origin.y + yOffset, origin.z);
    slot.mesh.scale.setScalar(0.2);
    slot.mesh.material.color.set(hex).multiplyScalar(2.4);
    slot.mesh.material.opacity = 0.9;
    slot.mesh.visible = true;
  }

  /**
   * Emits a daytime-safe tapered crescent weapon/ability swing arc on `move_swing` active frames (even on whiff!).
   */
  spawnSlashCrescent(origin, { yawRad = 0, pitchTiltRad = 0.18, radius = 2.1, durationSec = 0.22, hex = '#f59e0b' } = {}) {
    const slot = this.crescents[this.crescentCursor];
    this.crescentCursor = (this.crescentCursor + 1) % this.crescents.length;
    slot.active = true;
    slot.age = 0;
    slot.dur = Math.max(durationSec, 0.08);
    slot.radius = radius;
    slot.mesh.position.set(origin.x, origin.y, origin.z);
    slot.mesh.rotation.set(pitchTiltRad, yawRad, 0);
    slot.mesh.scale.setScalar(radius * 0.72);
    slot.mesh.material.color.set(hex);
    slot.mesh.material.opacity = 0.92;
    slot.mesh.visible = true;
  }

  spawnImpactFlare(origin, camera = null, { hex = '#ffd28a', scale = 1.9, durationSec = 0.16 } = {}) {
    const slot = this.flares[this.flareCursor];
    this.flareCursor = (this.flareCursor + 1) % this.flares.length;
    slot.active = true;
    slot.age = 0;
    slot.dur = Math.max(durationSec, 0.06);
    slot.scale = scale;
    slot.mesh.position.set(origin.x, origin.y, origin.z);
    if (camera) slot.mesh.quaternion.copy(camera.quaternion);
    slot.mesh.rotation.z = Math.random() * Math.PI * 2;
    slot.mesh.scale.setScalar(scale * 0.45);
    slot.mesh.material.color.set(hex);
    slot.mesh.material.opacity = 0.95;
    slot.mesh.visible = true;
  }

  spawnTelegraphDecal(origin, { radius = 3.2, windupSec = 0.95, hex = '#ff3b30', yOffset = 0.05 } = {}) {
    const slot = this.telegraphs[this.teleCursor];
    this.teleCursor = (this.teleCursor + 1) % this.telegraphs.length;
    slot.active = true;
    slot.age = 0;
    slot.dur = Math.max(windupSec, 0.15);
    slot.radius = radius;
    slot.group.position.set(origin.x, origin.y + yOffset, origin.z);
    slot.rimMesh.scale.setScalar(radius);
    slot.fillMesh.scale.setScalar(0.05);
    slot.fillMesh.material.color.set(hex);
    slot.rimMesh.material.color.set(hex).multiplyScalar(2.0);
    slot.fillMesh.material.opacity = 0.28;
    slot.rimMesh.material.opacity = 0.85;
    slot.group.visible = true;
  }

  update(dt) {
    // Update particles (skip GPU buffer uploads when pool is idle!)
    let anyActive = false;
    let diedThisFrame = false;
    for (let i = 0; i < this.maxParticles; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) {
        this.pPos[i * 3 + 1] = -9999;
        diedThisFrame = true;
        continue;
      }
      anyActive = true;
      this.pVel[i * 3 + 1] += this.pGrav[i] * dt;
      this.pVel[i * 3 + 0] *= 1.0 - Math.min(0.9, dt * 2.2);
      this.pVel[i * 3 + 2] *= 1.0 - Math.min(0.9, dt * 2.2);

      this.pPos[i * 3 + 0] += this.pVel[i * 3 + 0] * dt;
      this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt;
      this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;

      const fade = Math.max(0, this.pLife[i] / this.pMaxLife[i]);
      this.pCol[i * 3 + 0] *= 0.96 + 0.04 * fade;
      this.pCol[i * 3 + 1] *= 0.96 + 0.04 * fade;
      this.pCol[i * 3 + 2] *= 0.96 + 0.04 * fade;
    }
    if (anyActive || diedThisFrame || this._particlesDirty) {
      this._particlesDirty = false;
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }

    // Update shockwave rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const t = Math.min(1.0, r.age / r.dur);
      const ease = 1.0 - Math.pow(1.0 - t, 3);
      r.mesh.scale.setScalar(0.2 + ease * r.maxR);
      r.mesh.material.opacity = (1.0 - t) * 0.88;
      if (t >= 1.0) {
        r.active = false;
        r.mesh.visible = false;
      }
    }

    // Update enemy attack telegraphs
    for (const tg of this.telegraphs) {
      if (!tg.active) continue;
      tg.age += dt;
      const t = Math.min(1.0, tg.age / tg.dur);
      tg.fillMesh.scale.setScalar(Math.max(0.05, t * tg.radius));
      tg.fillMesh.material.opacity = 0.18 + 0.35 * t;
      if (t >= 1.0) {
        tg.active = false;
        tg.group.visible = false;
      }
    }

    // Update tapered slash crescents
    for (const cr of this.crescents) {
      if (!cr.active) continue;
      cr.age += dt;
      const t = Math.min(1.0, cr.age / cr.dur);
      cr.mesh.scale.setScalar(cr.radius * (0.78 + 0.34 * t));
      cr.mesh.rotation.y += dt * 4.5;
      cr.mesh.material.opacity = (1.0 - t * t) * 0.92;
      if (t >= 1.0) {
        cr.active = false;
        cr.mesh.visible = false;
      }
    }

    // Update 12-ray feathered impact flares
    for (const fl of this.flares) {
      if (!fl.active) continue;
      fl.age += dt;
      const t = Math.min(1.0, fl.age / fl.dur);
      fl.mesh.scale.setScalar(fl.scale * (0.45 + 0.75 * Math.sin(t * Math.PI * 0.5)));
      fl.mesh.material.opacity = (1.0 - t * t) * 0.95;
      if (t >= 1.0) {
        fl.active = false;
        fl.mesh.visible = false;
      }
    }
  }
}

/**
 * Creates a feathered tapered crescent texture so slash arcs have razor-sharp tips,
 * rich saturated color on bright daytime/snow stages (`NormalBlending` core), and zero rectangular borders.
 */
export function createFeatheredCrescentTexture(width = 256, height = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const d = img.data;

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1); // 0 = outer blade edge, 1 = inner trail fade
    const radialFade = Math.pow(1.0 - v, 1.85) * Math.sin(Math.min(1.0, v * 5.5) * Math.PI * 0.5);
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1); // 0..1 along swing arc -> sin(pi*u) tapers both tips cleanly to 0!
      const tipTaper = Math.pow(Math.sin(u * Math.PI), 0.75);
      const alpha = Math.max(0, Math.min(1, radialFade * tipTaper));
      const idx = (y * width + x) * 4;
      // Slightly brighter hot leading blade edge (v < 0.22), rich saturated body behind it
      const edgeHot = v < 0.22 ? 255 : 225;
      d[idx + 0] = edgeHot;
      d[idx + 1] = edgeHot;
      d[idx + 2] = edgeHot;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let _sharedCrescentTex = null;
function getSharedCrescentTexture() {
  if (!_sharedCrescentTex && typeof document !== 'undefined') {
    _sharedCrescentTex = createFeatheredCrescentTexture(512, 96);
  }
  return _sharedCrescentTex;
}

/**
 * Dual-Layer Daytime-Safe Tapered Sword / Melee / Projectile Ribbon Trail:
 *  - Saturated `NormalBlending` core mesh (preserves vibrant crimson/gold/cobalt even on bright white snow/daylight!)
 *  - Subtle `AdditiveBlending` leading-edge rim (adds HDR bloom pop on dark stages without white-clipping!)
 */
export class SlashRibbonTrail {
  constructor(scene, { controlPoints = 12, renderSegments = 64, hex = '#38bdf8', edgeHex = '#e0f2fe' } = {}) {
    this.controlPoints = Math.max(4, controlPoints);
    this.renderSegments = Math.max(48, renderSegments);
    this.segments = this.renderSegments;
    this.baseHistory = [];
    this.tipHistory = [];
    this.positions = new Float32Array(this.renderSegments * 2 * 3);
    const uvs = new Float32Array(this.renderSegments * 2 * 2);
    for (let i = 0; i < this.renderSegments; i++) {
      const u = i / Math.max(this.renderSegments - 1, 1);
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 1.0; // inner base
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 0.0; // outer blade tip
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const indices = [];
    for (let i = 0; i < this.renderSegments - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setIndex(indices);

    const tex = getSharedCrescentTexture();

    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex),
      map: tex,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, coreMat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.isVFX = true;

    const edgeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(edgeHex).multiplyScalar(1.45),
      map: tex,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.edgeMesh = new THREE.Mesh(geo, edgeMat);
    this.edgeMesh.frustumCulled = false;
    this.edgeMesh.visible = false;
    this.edgeMesh.userData.isVFX = true;

    scene.add(this.mesh, this.edgeMesh);
  }

  pushSample(baseWorldPos, tipWorldPos, active = true) {
    if (!active) {
      this.baseHistory.length = 0;
      this.tipHistory.length = 0;
      this.mesh.visible = false;
      this.edgeMesh.visible = false;
      return;
    }
    if (!this._vecPool) {
      this._vecPool = [];
      for (let k = 0; k < this.controlPoints * 2; k++) this._vecPool.push(new THREE.Vector3());
      this._poolCursor = 0;
    }
    const bv = this.baseHistory.length >= this.controlPoints ? this.baseHistory.pop() : this._vecPool[this._poolCursor++ % this._vecPool.length];
    const tv = this.tipHistory.length >= this.controlPoints ? this.tipHistory.pop() : this._vecPool[this._poolCursor++ % this._vecPool.length];
    bv.set(baseWorldPos.x, baseWorldPos.y, baseWorldPos.z);
    tv.set(tipWorldPos.x, tipWorldPos.y, tipWorldPos.z);
    this.baseHistory.unshift(bv);
    this.tipHistory.unshift(tv);

    const n = this.baseHistory.length;
    if (n < 2) {
      this.mesh.visible = false;
      this.edgeMesh.visible = false;
      return;
    }

    const segs = this.renderSegments;
    const inv = (n - 1) / (segs - 1);
    const cr = (p0, p1, p2, p3, t) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    };
    const bh = this.baseHistory, th = this.tipHistory;
    for (let i = 0; i < segs; i++) {
      const u = i / (segs - 1);
      const taper = 1.0 - 0.72 * u * u;
      const f = i * inv;
      const i1 = Math.min(n - 1, Math.floor(f));
      const t = f - i1;
      const i0 = Math.max(0, i1 - 1), i2 = Math.min(n - 1, i1 + 1), i3 = Math.min(n - 1, i1 + 2);
      const b0 = bh[i0], b1 = bh[i1], b2 = bh[i2], b3 = bh[i3];
      const t0 = th[i0], t1 = th[i1], t2 = th[i2], t3 = th[i3];
      const bx = cr(b0.x, b1.x, b2.x, b3.x, t);
      const by = cr(b0.y, b1.y, b2.y, b3.y, t);
      const bz = cr(b0.z, b1.z, b2.z, b3.z, t);
      const tx = bx + (cr(t0.x, t1.x, t2.x, t3.x, t) - bx) * taper;
      const ty = by + (cr(t0.y, t1.y, t2.y, t3.y, t) - by) * taper;
      const tz = bz + (cr(t0.z, t1.z, t2.z, t3.z, t) - bz) * taper;
      const o = i * 6;
      this.positions[o + 0] = bx; this.positions[o + 1] = by; this.positions[o + 2] = bz;
      this.positions[o + 3] = tx; this.positions[o + 4] = ty; this.positions[o + 5] = tz;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.visible = true;
    this.edgeMesh.visible = true;
  }

  dispose() {
    if (this.mesh?.parent) this.mesh.parent.remove(this.mesh);
    if (this.edgeMesh?.parent) this.edgeMesh.parent.remove(this.edgeMesh);
    try { this.mesh?.geometry?.dispose?.(); } catch (_) {}
    try {
      const m = this.mesh?.material?.map;
      if (m && m !== _sharedCrescentTex) m.dispose?.();
    } catch (_) {}
    try { this.mesh?.material?.dispose?.(); } catch (_) {}
    try { this.edgeMesh?.material?.dispose?.(); } catch (_) {}
  }
}

/**
 * Sleek NeoDark Studio HUD, Delayed-Trail Health Bar, Ability Cooldown Hotbar,
 * Floating Crit/Damage Numbers & Pause/Quality/Audio Settings Drawer.
 */
export function createAAANeoDarkHUD({
  title = 'AETHERGUARD',
  subtitle = 'VERTICAL SLICE',
  abilities = [
    { key: 'LMB', icon: 'strike' },
    { key: 'RMB', icon: 'shield' },
    { key: 'Q', icon: 'dash' },
    { key: 'E', icon: 'ultimate' },
  ],
  onStart = () => {},
  onQualityChange = () => {},
  onVolumeChange = () => {},
  onRestart = () => {},
} = {}) {
  const isAgentMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('agent') === '1';
  // Self-hosted OFL-1.1 fonts are bundled via @fontsource (zero external Google Fonts CDN request).

  const SVG_MAP = {
    strike: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14.5 4.5L19.5 9.5L9 20H4V15L14.5 4.5Z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3L19 6V12C19 16.5 15.8 20.2 12 21.5C8.2 20.2 5 16.5 5 12V6L12 3Z"/></svg>',
    dash: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M13 3L4 14H12L11 21L20 10H12L13 3Z"/></svg>',
    ultimate: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="7"/><path d="M12 2V6M12 18V22M2 12H6M18 12H22"/></svg>',
  };

  const style = document.createElement('style');
  style.textContent = `
    .aaa-hud-root { position:fixed; inset:0; pointer-events:none; font-family:'Chakra Petch',sans-serif; color:#f8fafc; user-select:none; z-index:20; }
    .aaa-chamfer { background:rgba(10,14,22,0.84); border-left:3px solid #f59e0b; clip-path:polygon(10px 0,100% 0,calc(100% - 10px) 100%,0 100%); }
    .aaa-top-bar { display:flex; justify-content:space-between; align-items:center; padding:14px 22px; }
    .aaa-pill { padding:5px 14px; font-size:12px; letter-spacing:0.1em; text-transform:uppercase; font-weight:700; color:#e2e8f0; }
    .aaa-hp-wrap { position:fixed; left:22px; bottom:22px; width:256px; padding:10px 14px; }
    .aaa-hp-label { display:flex; justify-content:space-between; font-size:12px; font-weight:700; letter-spacing:0.08em; margin-bottom:5px; }
    .aaa-hp-track { position:relative; height:10px; background:rgba(255,255,255,0.1); clip-path:polygon(6px 0,100% 0,calc(100% - 6px) 100%,0 100%); overflow:hidden; }
    .aaa-hp-trail { position:absolute; inset:0; width:100%; background:#f8fafc; transition:width 0.45s cubic-bezier(0.22,1,0.36,1); }
    .aaa-hp-fill { position:absolute; inset:0; width:100%; background:linear-gradient(90deg,#10b981,#34d399); transition:width 0.08s linear; }
    .aaa-hotbar { position:fixed; bottom:22px; right:22px; display:flex; gap:8px; }
    .aaa-slot { position:relative; width:50px; height:50px; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#f8fafc; }
    .aaa-slot-key { position:absolute; top:3px; left:6px; font-size:12px; font-weight:700; color:#fbbf24; }
    .aaa-slot-cd { position:absolute; inset:0; background:rgba(8,11,18,0.86); display:none; align-items:center; justify-content:center; font-size:14px; font-weight:700; color:#f8fafc; }
    .aaa-left-blade { position:fixed; inset:0 auto 0 0; width:min(360px,34vw); background:linear-gradient(90deg,rgba(7,10,17,0.92) 0%,rgba(7,10,17,0.72) 82%,transparent 100%); display:flex; flex-direction:column; justify-content:center; padding:36px 32px; pointer-events:auto; z-index:40; }
    .aaa-btn { pointer-events:auto; cursor:pointer; padding:12px 24px; border:0; border-left:4px solid #fef08a; background:linear-gradient(135deg,#f59e0b,#d97706); color:#090d16; font-family:'Russo One',sans-serif; font-size:14px; letter-spacing:0.1em; text-transform:uppercase; clip-path:polygon(10px 0,100% 0,calc(100% - 10px) 100%,0 100%); transition:transform 0.12s ease; text-align:left; }
    .aaa-btn:hover { transform:translateX(4px); }
    .aaa-dmg { position:fixed; pointer-events:none; font-family:'Russo One',sans-serif; text-shadow:0 2px 8px rgba(0,0,0,0.88); transform:translate(-50%,-50%); animation:aaaFloatUp 0.72s ease-out forwards; }
    @keyframes aaaFloatUp { 0% { opacity:1; transform:translate(-50%,-50%) scale(1.15); } 100% { opacity:0; transform:translate(-50%,-115%) scale(0.9); } }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'aaa-hud-root';
  root.innerHTML = `
    <div class="aaa-top-bar">
      <div class="aaa-chamfer aaa-pill" id="aaa-obj-pill">${title}</div>
      <div class="aaa-chamfer aaa-pill" id="aaa-perf-pill" style="display:${isAgentMode ? 'block' : 'none'};pointer-events:auto;cursor:pointer;">60 FPS</div>
    </div>
    <div class="aaa-chamfer aaa-hp-wrap">
      <div class="aaa-hp-label"><span>HP</span><span id="aaa-hp-text">100</span></div>
      <div class="aaa-hp-track"><div class="aaa-hp-trail" id="aaa-hp-trail"></div><div class="aaa-hp-fill" id="aaa-hp-fill"></div></div>
    </div>
    <div class="aaa-hotbar">
      ${abilities
        .map((a, idx) => {
          const iconKey = a.icon || (idx === 0 ? 'strike' : idx === 1 ? 'shield' : idx === 2 ? 'dash' : 'ultimate');
          return `
        <div class="aaa-chamfer aaa-slot" data-slot="${idx}">
          <span class="aaa-slot-key">${a.key}</span>
          ${SVG_MAP[iconKey] || SVG_MAP.strike}
          <div class="aaa-slot-cd" id="aaa-cd-${idx}"></div>
        </div>`;
        })
        .join('')}
    </div>
  `;
  document.body.appendChild(root);

  // Live-3D Asymmetric Left-Blade Title Menu (keeps right 66% + center 3D hero showcase completely open!)
  const attract = document.createElement('div');
  attract.className = 'aaa-left-blade';
  attract.innerHTML = `
    <div style="font-size:12px;letter-spacing:0.22em;color:#fbbf24;font-weight:700;margin-bottom:8px;">${subtitle}</div>
    <div style="font-family:'Russo One',sans-serif;font-size:38px;letter-spacing:0.05em;line-height:1.05;margin-bottom:24px;">${title}</div>
    <button class="aaa-btn" id="aaa-start-btn">PLAY</button>
  `;
  document.body.appendChild(attract);

  // Left-Blade Esc Pause & Quality/Audio Drawer (styled inputs, zero center occlusion)
  const settings = document.createElement('div');
  settings.className = 'aaa-left-blade';
  settings.style.display = 'none';
  settings.innerHTML = `
    <div style="font-family:'Russo One',sans-serif;font-size:20px;letter-spacing:0.08em;margin-bottom:18px;">PAUSED</div>
    <label style="display:block;font-size:12px;letter-spacing:0.1em;color:#cbd5e1;margin-bottom:6px;">QUALITY</label>
    <select id="aaa-qual-sel" style="width:100%;padding:9px 10px;background:#0f172a;color:#f8fafc;border:1px solid rgba(245,158,11,0.45);font-family:'Chakra Petch',sans-serif;margin-bottom:16px;">
      <option value="auto">AUTO 60 FPS</option>
      <option value="ultra">ULTRA</option>
      <option value="high">HIGH</option>
      <option value="performance">PERFORMANCE</option>
    </select>
    <label style="display:block;font-size:12px;letter-spacing:0.1em;color:#cbd5e1;margin-bottom:6px;">AUDIO</label>
    <input id="aaa-vol-rng" type="range" min="0" max="100" value="85" style="width:100%;accent-color:#f59e0b;background:#1e293b;margin-bottom:22px;" />
    <div style="display:flex;flex-direction:column;gap:10px;">
      <button class="aaa-btn" id="aaa-resume-btn">RESUME</button>
      <button class="aaa-btn" id="aaa-restart-btn" style="background:rgba(30,41,59,0.9);color:#f8fafc;border-left-color:#38bdf8;">RESTART</button>
    </div>
  `;
  document.body.appendChild(settings);

  attract.querySelector('#aaa-start-btn').addEventListener('click', () => {
    attract.style.display = 'none';
    onStart();
  });

  const toggleSettings = () => {
    settings.style.display = settings.style.display === 'none' ? 'flex' : 'none';
  };
  root.querySelector('#aaa-perf-pill').addEventListener('click', toggleSettings);
  settings.querySelector('#aaa-resume-btn').addEventListener('click', toggleSettings);
  settings.querySelector('#aaa-restart-btn').addEventListener('click', () => {
    settings.style.display = 'none';
    onRestart();
  });
  settings.querySelector('#aaa-qual-sel').addEventListener('change', (e) => onQualityChange(e.target.value));
  settings.querySelector('#aaa-vol-rng').addEventListener('input', (e) => onVolumeChange(Number(e.target.value) / 100));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && attract.style.display === 'none') toggleSettings();
  });

  return {
    setHealth(cur, max) {
      const pct = Math.max(0, Math.min(100, (cur / Math.max(max, 1)) * 100));
      root.querySelector('#aaa-hp-fill').style.width = `${pct}%`;
      root.querySelector('#aaa-hp-trail').style.width = `${pct}%`;
      root.querySelector('#aaa-hp-text').textContent = `${Math.ceil(cur)}`;
    },
    setObjectiveText(text) {
      const words = String(text || '').trim().split(/\s+/).slice(0, 4).join(' ');
      root.querySelector('#aaa-obj-pill').textContent = words;
    },
    setPerfBadge(fps, tierName = 'AUTO') {
      if (!isAgentMode) return;
      root.querySelector('#aaa-perf-pill').textContent = `${fps} FPS · ${String(tierName).toUpperCase()}`;
    },
    setCooldown(slotIdx, remainingSec) {
      const el = root.querySelector(`#aaa-cd-${slotIdx}`);
      if (!el) return;
      if (remainingSec > 0.05) {
        el.style.display = 'flex';
        el.textContent = remainingSec >= 1 ? Math.ceil(remainingSec) : remainingSec.toFixed(1);
      } else {
        el.style.display = 'none';
      }
    },
    spawnDamageNumber(screenX, screenY, amount, isCrit = false) {
      const el = document.createElement('div');
      el.className = 'aaa-dmg';
      el.style.left = `${screenX}px`;
      el.style.top = `${screenY}px`;
      el.style.fontSize = isCrit ? '24px' : '16px';
      el.style.color = isCrit ? '#fbbf24' : '#f8fafc';
      el.textContent = isCrit ? `${Math.round(amount)}!` : `${Math.round(amount)}`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 750);
    },
  };
}

/**
 * Emoji-Free Painted Portrait Fighter / Party Roster Strip (v12.0).
 * Uses real cropped Nano Banana 3 character portrait PNGs (`./assets/ui/portrait_<id>.png`
 * generated by `scripts/crop_hud_portraits.py`) and strips any Unicode emoji surrogates!
 */
export function createFighterPortraitStrip(fighters = []) {
  const stripEmojis = (s) => String(s || '').replace(/\p{Extended_Pictographic}/gu, '').trim();
  const bar = document.createElement('div');
  bar.style.cssText =
    'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);display:flex;gap:16px;z-index:25;pointer-events:none;font-family:system-ui,-apple-system,sans-serif;';

  const cards = fighters.map((f, idx) => {
    const cleanName = stripEmojis(f.name || `HERO ${idx + 1}`);
    const accent = f.accentHex || '#f59e0b';
    const card = document.createElement('div');
    card.style.cssText =
      `display:flex;align-items:center;gap:12px;padding:8px 14px;border-radius:14px;` +
      `background:rgba(10,14,22,0.84);backdrop-filter:blur(12px);border:2px solid ${accent};min-width:168px;box-shadow:0 8px 24px rgba(0,0,0,0.45);`;

    const img = document.createElement('img');
    img.src = f.portraitUrl || './assets/references/04_character_hero_design.png';
    img.alt = cleanName;
    img.style.cssText =
      `width:54px;height:54px;border-radius:10px;object-fit:cover;object-position:center 18%;border:1px solid rgba(255,255,255,0.28);background:#1e293b;`;

    const info = document.createElement('div');
    const valEl = document.createElement('div');
    valEl.style.cssText = 'font-size:26px;font-weight:900;color:#f8fafc;line-height:1.0;text-shadow:0 2px 6px rgba(0,0,0,0.7);';
    valEl.textContent = f.valueText || '0%';

    const nameEl = document.createElement('div');
    nameEl.style.cssText = 'font-size:12px;font-weight:800;letter-spacing:0.07em;color:#cbd5e1;text-transform:uppercase;margin-top:4px;';
    nameEl.textContent = cleanName;

    const stocksEl = document.createElement('div');
    stocksEl.style.cssText = 'display:flex;gap:4px;margin-top:5px;';
    const renderStocks = (n) => {
      stocksEl.innerHTML = '';
      for (let s = 0; s < Math.max(0, n); s++) {
        const dot = document.createElement('span');
        dot.style.cssText = `width:8px;height:8px;border-radius:999px;background:${accent};display:inline-block;`;
        stocksEl.appendChild(dot);
      }
    };
    renderStocks(f.stocks ?? 3);

    info.append(valEl, nameEl, stocksEl);
    card.append(img, info);
    bar.appendChild(card);
    return { valEl, renderStocks };
  });

  document.body.appendChild(bar);
  return {
    element: bar,
    updateFighter(idx, { valueText, stocks } = {}) {
      const c = cards[idx];
      if (!c) return;
      if (valueText !== undefined) c.valEl.textContent = stripEmojis(valueText);
      if (stocks !== undefined) c.renderStocks(stocks);
    },
  };
}


/**
 * v12.0 Hollow-Core Anime Ki Aura & Stepped Flame Sheath (`createAnimeKiAura`)
 * Eliminates the milky-gray "frosted plastic bag" aura shell artifact by forcing
 * center-body view-aligned opacity (`abs(dot(N, V)) > 0.56`) strictly to `0.00`
 * so the character's face, hair, and costume remain 100% razor-sharp inside an
 * upward-roaring, alpha-eroded, dual-tone stepped rim flame!
 */
export function createAnimeKiAura({
  innerColor = 0xfff3b0,
  outerColor = 0xff9e00,
  radius = 0.84,
  height = 2.28,
  intensity = 1.35,
} = {}) {
  const group = new THREE.Group();
  group.name = 'AAA_AnimeKiAura';

  // Slightly tapered flame-plume silhouette cone/lathe open at top & bottom
  const points = [];
  const segsY = 24;
  for (let i = 0; i <= segsY; i++) {
    const t = i / segsY;
    const profile = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1.0 + 0.16 * Math.sin(t * 9.0));
    points.push(new THREE.Vector2(Math.max(0.06, radius * profile), t * height));
  }
  const geo = new THREE.LatheGeometry(points, 40);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: intensity },
      uInnerColor: { value: new THREE.Color(innerColor) },
      uOuterColor: { value: new THREE.Color(outerColor) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        // Subtle upward flame flutter on silhouette vertices
        float wave = sin(uv.y * 14.0 - uTime * 9.5 + position.x * 5.0) * 0.045 * uv.y;
        vec3 displaced = position + normal * wave;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float flameFbm(vec2 uv) {
        float n = 0.0;
        n += 0.55 * valueNoise(uv);
        n += 0.30 * valueNoise(uv * 2.3 + vec2(1.7, -3.1));
        n += 0.15 * valueNoise(uv * 5.1 - vec2(2.4, 4.8));
        return n;
      }

      void main() {
        // CRITICAL HOLLOW-CORE MASK: zero opacity directly over character center!
        float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
        float rimMask = 1.0 - smoothstep(0.10, 0.60, ndotv);

        // Upward-scrolling serrated anime flame tongues
        vec2 scrollUv = vec2(vUv.x * 9.0, vUv.y * 4.5 - uTime * 2.9);
        float noiseVal = flameFbm(scrollUv);
        float verticalFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.24, 1.0, vUv.y));

        float rawFlame = rimMask * verticalFade * (noiseVal * 1.35);
        // Crisp cel-stepped anime bands instead of milky gray fog!
        float outerBand = smoothstep(0.24, 0.31, rawFlame);
        float innerBand = smoothstep(0.48, 0.56, rawFlame);
        if (outerBand <= 0.01) discard;

        vec3 col = mix(uOuterColor, uInnerColor, innerBand) * uIntensity;
        float alpha = clamp(outerBand * 0.82, 0.0, 0.92);
        gl_FragColor = vec4(min(col, vec3(8.0)), alpha);
      }
    `,
  });

  const plumeMesh = new THREE.Mesh(geo, mat);
  group.add(plumeMesh);

  // Ground pulsing Ki shock-ring at feet
  const groundRingGeo = new THREE.RingGeometry(radius * 0.65, radius * 1.18, 40);
  groundRingGeo.rotateX(-Math.PI * 0.5);
  const groundRingMat = new THREE.MeshBasicMaterial({
    color: outerColor,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
  groundRing.position.y = 0.03;
  group.add(groundRing);

  return {
    group,
    setActive(active) {
      group.visible = Boolean(active);
    },
    setColors(innerHex, outerHex) {
      mat.uniforms.uInnerColor.value.set(innerHex);
      mat.uniforms.uOuterColor.value.set(outerHex);
      groundRingMat.color.set(outerHex);
    },
    update(dt, elapsedSec) {
      if (!group.visible) return;
      const t = elapsedSec !== undefined ? elapsedSec : mat.uniforms.uTime.value + dt;
      mat.uniforms.uTime.value = t;
      const pulse = 0.94 + 0.10 * Math.sin(t * 16.0);
      groundRing.scale.setScalar(pulse);
      groundRingMat.opacity = 0.42 + 0.20 * Math.sin(t * 16.0);
    },
  };
}

/**
 * v12.0 HDR Core + Scrolling Helical Plasma Sheath Energy Beam (`createAnimeEnergyBeam`)
 * Built for signature beam attacks and mid-air Beam Clashes.
 */
export function createAnimeEnergyBeam({
  coreColor = 0xffffff,
  sheathColor = 0x38bdf8,
  radius = 0.28,
} = {}) {
  const group = new THREE.Group();
  const coreGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 1.0, 20, 1, true);
  coreGeo.translate(0, 0.5, 0);
  coreGeo.rotateX(Math.PI * 0.5);

  const sheathGeo = new THREE.CylinderGeometry(radius, radius * 0.92, 1.0, 24, 1, true);
  sheathGeo.translate(0, 0.5, 0);
  sheathGeo.rotateX(Math.PI * 0.5);

  const coreMat = new THREE.MeshBasicMaterial({
    color: coreColor,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sheathMat = new THREE.MeshBasicMaterial({
    color: sheathColor,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  const sheathMesh = new THREE.Mesh(sheathGeo, sheathMat);
  const headSphere = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.45, 20, 16), sheathMat);
  group.add(coreMesh, sheathMesh, headSphere);
  group.visible = false;

  return {
    group,
    fire(originVec3, targetVec3, elapsedSec = 0) {
      group.visible = true;
      group.position.copy(originVec3);
      group.lookAt(targetVec3);
      const dist = Math.max(0.5, originVec3.distanceTo(targetVec3));
      const wobble = 1.0 + 0.12 * Math.sin(elapsedSec * 28.0);
      coreMesh.scale.set(1, 1, dist);
      sheathMesh.scale.set(wobble, wobble, dist);
      headSphere.position.set(0, 0, dist);
      headSphere.scale.setScalar(wobble);
    },
    hide() {
      group.visible = false;
    },
  };
}
