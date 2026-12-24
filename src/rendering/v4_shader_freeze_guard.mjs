// Ironreef v4.0: Zero-Freeze Shader & GPU Recompilation Guard.
// Constant SpotLight pool, immutable 2x2 PBR placeholders, safe texture swap, Bayer dither, hitch tracker.
import * as THREE from 'three';
import { applyCharacterWarmRimShader } from '../engine/aaa_render_kernel.mjs';
import { applyLiveryChromaRemapHook, applyUnderwaterFoliageShader, applyUnderwaterObjectShader, createUnderwaterUniforms } from './underwater_shader.mjs';

const _tmpV = new THREE.Vector3();
const _pinnedPrewarmMats = [];

function readVec3(src, out, fx = 0, fy = 0, fz = 0) {
  if (!src) return out.set(fx, fy, fz);
  if (typeof src === 'function') return readVec3(src(), out, fx, fy, fz);
  return Array.isArray(src) ? out.set(src[0] ?? fx, src[1] ?? fy, src[2] ?? fz) : out.set(src.x ?? fx, src.y ?? fy, src.z ?? fz);
}

function forEachMaterial(target, fn) {
  if (!target) return;
  if (Array.isArray(target)) target.forEach(fn);
  else if (typeof target.traverse === 'function') {
    target.traverse((o) => {
      if (!o.isMesh || !o.material || o.userData?.isCollider || o.userData?.isVFX) return;
      if (Array.isArray(o.material)) o.material.forEach(fn); else fn(o.material);
    });
  } else fn(target);
}

/** Pre-allocated constant-size SpotLight pool (never added/removed mid-game => immutable NUM_SPOT_LIGHTS). */
export function createConstantSpotLightPool(scene, { count = 4 } = {}) {
  const poolSize = Math.max(1, Math.floor(Number(count) || 4));
  const group = new THREE.Group();
  group.name = 'Ironreef_ConstantSpotLightPool';
  const slots = Array.from({ length: poolSize }, (_, i) => {
    const light = new THREE.SpotLight('#ffdfa3', 0.0, 95.0, Math.PI * 0.24, 0.65, 1.35);
    light.name = `Ironreef_PooledSpotLight_${i}`; light.castShadow = false; light.visible = true;
    light.position.set(0, -18, 0); light.target.position.set(0, -19, -24);
    group.add(light, light.target);
    return { light, assignedId: null };
  });
  scene?.add?.(group);
  const registry = new Map(), ranked = [], rankedPool = [];
  let activeAssigned = 0;

  function assign(id, spec = {}) {
    if (id == null) return null;
    const key = String(id);
    const r = registry.get(key) || {
      id: key, enabled: true, priority: 0, color: '#ffdfa3', intensity: 0, distance: 95, angle: Math.PI * 0.24, penumbra: 0.65, decay: 1.35,
      position: new THREE.Vector3(), target: new THREE.Vector3(0, 0, -24),
    };
    if (spec.enabled !== undefined) r.enabled = Boolean(spec.enabled);
    if (spec.priority !== undefined) r.priority = Number(spec.priority) || 0;
    if (spec.color !== undefined) r.color = spec.color;
    if (spec.intensity !== undefined) r.intensity = Math.max(0, Number(spec.intensity) || 0);
    if (spec.distance !== undefined) r.distance = Math.max(1, Number(spec.distance) || 95);
    if (spec.angle !== undefined) r.angle = Math.max(0.05, Math.min(Math.PI * 0.49, Number(spec.angle) || 0.75));
    if (spec.penumbra !== undefined) r.penumbra = Math.max(0, Math.min(1, Number(spec.penumbra) || 0.65));
    if (spec.decay !== undefined) r.decay = Math.max(0, Number(spec.decay) || 1.35);
    if (spec.position !== undefined) readVec3(spec.position, r.position);
    if (spec.target !== undefined) readVec3(spec.target, r.target);
    registry.set(key, r);
    return r;
  }

  function release(id) {
    if (id == null) return false;
    const key = String(id);
    const removed = registry.delete(key);
    for (let i = 0; i < slots.length; i++) if (slots[i].assignedId === key) { slots[i].assignedId = null; slots[i].light.intensity = 0; }
    return removed;
  }

  function syncAll(focusPos = null) {
    const hasFocus = focusPos != null;
    if (hasFocus) readVec3(focusPos, _tmpV);
    ranked.length = 0;
    let rIdx = 0;
    for (const rec of registry.values()) {
      if (rec.enabled && rec.intensity > 0.001) {
        const entry = rankedPool[rIdx] || (rankedPool[rIdx] = { rec: null, distSq: 0 });
        entry.rec = rec; entry.distSq = hasFocus ? rec.position.distanceToSquared(_tmpV) : 0;
        ranked[rIdx++] = entry;
      }
    }
    if (ranked.length > 1) ranked.sort((a, b) => (b.rec.priority - a.rec.priority) || (a.distSq - b.distSq));
    activeAssigned = Math.min(poolSize, ranked.length);
    for (let i = 0; i < poolSize; i++) {
      const slot = slots[i], l = slot.light;
      if (i < activeAssigned) {
        const rec = ranked[i].rec;
        slot.assignedId = rec.id;
        l.position.copy(rec.position); l.target.position.copy(rec.target); l.target.updateMatrixWorld();
        if (rec.color?.isColor) l.color.copy(rec.color); else l.color.set(rec.color || '#ffdfa3');
        l.intensity = rec.intensity; l.distance = rec.distance; l.angle = rec.angle; l.penumbra = rec.penumbra; l.decay = rec.decay;
      } else { slot.assignedId = null; l.intensity = 0.0; }
    }
    return activeAssigned;
  }

  const getStats = () => ({ poolSize, activeAssigned, registeredCount: registry.size, totalSpotLightsInScene: poolSize, recompileRisk: 0 });
  const dispose = () => {
    registry.clear();
    for (let i = 0; i < slots.length; i++) { slots[i].assignedId = null; slots[i].light.intensity = 0; }
    if (group.parent) group.parent.remove(group);
  };
  return { group, slots, assign, release, syncAll, getStats, dispose };
}

let _sharedWhiteSrgb = null, _sharedWhiteLinear = null, _sharedFlatNormalLinear = null;
function makeSingletonPlaceholderTex(rgba, isSrgb) {
  const data = new Uint8Array(16);
  for (let i = 0; i < 16; i += 4) { data[i] = rgba[0]; data[i + 1] = rgba[1]; data[i + 2] = rgba[2]; data[i + 3] = rgba[3]; }
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4; tex.channel = 0; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.needsUpdate = true;
  tex.userData = { _v4OwnedPlaceholder: true, _v4SharedSingleton: true };
  return tex;
}
function getSharedPlaceholder(kind) {
  if (kind === 'ws') return _sharedWhiteSrgb || (_sharedWhiteSrgb = makeSingletonPlaceholderTex([255, 255, 255, 255], true));
  if (kind === 'wl') return _sharedWhiteLinear || (_sharedWhiteLinear = makeSingletonPlaceholderTex([255, 255, 255, 255], false));
  return _sharedFlatNormalLinear || (_sharedFlatNormalLinear = makeSingletonPlaceholderTex([128, 128, 255, 255], false));
}

/** Binds shared singleton 2x2 neutral DataTextures to all 6 glTF PBR slots before first render (zero GLSL define swaps, zero leak). */
export function ensureImmutablePbrPlaceholders(materialOrRoot, _opts = {}) {
  forEachMaterial(materialOrRoot, (mat) => {
    if (!mat || !(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) return;
    if (!mat.map) mat.map = getSharedPlaceholder('ws');
    if (!mat.normalMap) { mat.normalMap = getSharedPlaceholder('fn'); if (!mat.normalScale) mat.normalScale = new THREE.Vector2(1, 1); }
    if (!mat.roughnessMap) mat.roughnessMap = getSharedPlaceholder('wl');
    if (!mat.metalnessMap) mat.metalnessMap = getSharedPlaceholder('wl');
    if (!mat.aoMap) { mat.aoMap = getSharedPlaceholder('wl'); if (mat.aoMapIntensity === undefined) mat.aoMapIntensity = 1.0; }
    if (!mat.emissiveMap) mat.emissiveMap = getSharedPlaceholder('ws');
    mat.userData = mat.userData || {};
    mat.userData._v4ImmutablePbrReady = true;
  });
  return materialOrRoot;
}

/** Safely hot-swaps 1K PNG texture data into existing placeholder texture without shader recompiles or WebGL2 errors. */
export function swapTextureImageSafely(existingTex, loadedTex, { isSrgb = null, wrap = null, anisotropy = null } = {}) {
  if (!loadedTex) return existingTex || null;
  if (!existingTex || existingTex.userData?._v4SharedSingleton) {
    const c = typeof loadedTex.clone === 'function' ? loadedTex.clone() : loadedTex;
    if (wrap != null) { c.wrapS = wrap; c.wrapT = wrap; }
    if (isSrgb !== null) c.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (anisotropy != null) c.anisotropy = anisotropy;
    c.needsUpdate = true;
    return c;
  }
  if ((loadedTex.source && existingTex.source === loadedTex.source) || (loadedTex.image && existingTex.image === loadedTex.image)) return existingTex;
  existingTex.dispose?.();
  existingTex.isDataTexture = Boolean(loadedTex.isDataTexture);
  if (loadedTex.source) existingTex.source = loadedTex.source; else if (loadedTex.image) existingTex.image = loadedTex.image;
  if (loadedTex.flipY !== undefined) existingTex.flipY = loadedTex.flipY;
  if (loadedTex.premultiplyAlpha !== undefined) existingTex.premultiplyAlpha = loadedTex.premultiplyAlpha;
  if (loadedTex.unpackAlignment !== undefined) existingTex.unpackAlignment = loadedTex.unpackAlignment;
  if (wrap != null) { existingTex.wrapS = wrap; existingTex.wrapT = wrap; }
  if (isSrgb !== null) existingTex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (anisotropy != null) existingTex.anisotropy = anisotropy;
  existingTex.generateMipmaps = true; existingTex.minFilter = THREE.LinearMipmapLinearFilter; existingTex.magFilter = THREE.LinearFilter;
  existingTex.needsUpdate = true;
  return existingTex;
}

const GLSL_V4_BAYER = /* glsl */ `
  uniform float uOccludeFade;
  float v4OccludeBayer4x4(vec2 p) {
    vec2 c = mod(floor(p), 4.0);
    vec4 row = c.y < 0.5 ? vec4(0.,8.,2.,10.) : c.y < 1.5 ? vec4(12.,4.,14.,6.) : c.y < 2.5 ? vec4(3.,11.,1.,9.) : vec4(15.,7.,13.,5.);
    float m = c.x < 0.5 ? row.x : c.x < 1.5 ? row.y : c.x < 2.5 ? row.z : row.w;
    return (m + 0.5) / 16.0;
  }
`;

/** Injects zero-recompile 4x4 Bayer screen-door fade (uOccludeFade: 1.0 = solid, 0.0 = hidden) without touching mat.transparent. */
function _v4DitherCacheKey() {
  const prevKey = this.userData?._v4PrevKey;
  return `${typeof prevKey === 'function' ? prevKey.call(this) || '' : ''}_v4_occlude_dither`;
}
function _v4DitherOnBeforeCompile(shader, renderer) {
  const ud = this.userData;
  if (typeof ud?._v4PrevCompile === 'function') ud._v4PrevCompile.call(this, shader, renderer);
  shader.uniforms.uOccludeFade = ud._v4OccludeDitherUniform;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${GLSL_V4_BAYER}`)
    .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>\n if (uOccludeFade < 0.995 && (uOccludeFade <= 0.005 || uOccludeFade < v4OccludeBayer4x4(gl_FragCoord.xy))) discard;`);
}

export function applyShaderObstructionDither(materialOrRoot) {
  forEachMaterial(materialOrRoot, (mat) => {
    if (!mat || !(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) return;
    mat.userData = mat.userData || {};
    if (mat.userData._v4OccludeDitherUniform) return;
    mat.userData._v4OccludeDitherUniform = { value: 1.0 };
    mat.userData._v4PrevCompile = mat.onBeforeCompile;
    mat.userData._v4PrevKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = _v4DitherCacheKey;
    mat.onBeforeCompile = _v4DitherOnBeforeCompile;
    mat.needsUpdate = true;
  });
  return materialOrRoot;
}

/** Smoothly updates obstruction fade [0..1] (1.0 = visible, 0.26 = faded) with zero shader recompiles. */
export function setObstructionDitherFade(materialOrRoot, fade01 = 1.0) {
  const fade = Math.max(0.0, Math.min(1.0, Number.isFinite(fade01) ? fade01 : 1.0));
  forEachMaterial(materialOrRoot, (mat) => {
    if (!mat) return;
    if (mat.userData?._v4OccludeDitherUniform) mat.userData._v4OccludeDitherUniform.value = fade;
    else if (mat.transparent && typeof mat.opacity === 'number') mat.opacity = fade;
  });
  return fade;
}

/** Pre-compiles ALL canonical Ironreef GLSL & shadow-depth permutations at boot (zero mid-dive FXC freezes). */
export async function prewarmShaderPermutations(renderer, scene, camera, { sharedUniforms = null, onProgress = null, pipeline = null } = {}) {
  if (!renderer || !scene || !camera) return { compiledPermutations: 0, durationMs: 0, usedCompileAsync: false };
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const u = sharedUniforms || createUnderwaterUniforms();
  const warmGroup = new THREE.Group(); warmGroup.name = 'Ironreef_V4ShaderPrewarmGroup';
  warmGroup.position.copy(camera.position).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), 3.0);
  warmGroup.scale.setScalar(0.01);

  const geos = [], mats = [], skels = [];
  const makeGeo = (withColorAlpha, withSkin, withTangent = false) => {
    const g = new THREE.BoxGeometry(0.2, 0.2, 0.2), n = g.attributes.position.count;
    if (withColorAlpha) { const col = new Float32Array(n * 4); col.fill(1.0); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); }
    if (withTangent) { const tan = new Float32Array(n * 4); for (let i = 0; i < n; i++) { tan[i * 4] = 1; tan[i * 4 + 3] = 1; } g.setAttribute('tangent', new THREE.BufferAttribute(tan, 4)); }
    if (withSkin) {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) sw[i * 4] = 1.0;
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    }
    geos.push(g); return g;
  };
  const makeMat = (opts = {}, phys = false) => {
    const m = phys ? new THREE.MeshPhysicalMaterial({ roughness: 0.14, metalness: 0.0, ...opts }) : new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, ...opts });
    ensureImmutablePbrPlaceholders(m); mats.push(m); return m;
  };
  const addObj = (kind, geo, mat, castShadow = true) => {
    let o;
    if (kind === 'skinned') {
      const b0 = new THREE.Bone(), b1 = new THREE.Bone(); b0.add(b1); b1.position.y = 0.1;
      o = new THREE.SkinnedMesh(geo, mat); o.add(b0); const skel = new THREE.Skeleton([b0, b1]); o.bind(skel); skels.push(skel);
    } else if (kind === 'inst') { o = new THREE.InstancedMesh(geo, mat, 1); o.setMatrixAt(0, new THREE.Matrix4()); }
    else o = new THREE.Mesh(geo, mat);
    o.castShadow = castShadow; o.receiveShadow = true; o.frustumCulled = false; warmGroup.add(o);
  };

  const gPlain = makeGeo(false, false, false), gPlainTan = makeGeo(false, false, true);
  const gColor = makeGeo(true, false, false), gSkinTan = makeGeo(false, true, true);
  const rimSpec = { wrapAmount: 0.08, warmTintHex: '#f59e0b', rimHex: '#67e8f9', rimPower: 4.2, rimStrength: 0.10 };
  const F = THREE.FrontSide, D = THREE.DoubleSide;
  // Exact permutations audited across all 35 GLBs (only {skin:1,tan:1}, {skin:0,tan:0}, {skin:0,tan:1})
  for (const [geo, skirt, phys] of [
    [gPlain, 0, false], [gPlainTan, 0, false], [gPlain, 0.72, false], [gPlainTan, 0.72, false], [gPlain, 0, true],
  ]) { const m = makeMat({ side: F }, phys); applyShaderObstructionDither(m); applyUnderwaterObjectShader(m, u, { sandSkirtHeight: skirt }); addObj('mesh', geo, m, !phys); }
  for (const [geo, vc] of [[gPlain, false], [gPlainTan, false], [gColor, true]]) { const m = makeMat({ vertexColors: vc }); applyUnderwaterObjectShader(m, u, { sandSkirtHeight: 0.72 }); addObj('inst', geo, m, false); }
  for (const [kind, geo, liv] of [['skinned', gSkinTan, true], ['skinned', gSkinTan, false], ['mesh', gPlain, false], ['mesh', gPlainTan, false]]) {
    const m = makeMat({ side: F });
    if (liv) applyLiveryChromaRemapHook(m, { value: 0 }, { value: new THREE.Color(1, 1, 1) });
    applyCharacterWarmRimShader(m, rimSpec); applyUnderwaterObjectShader(m, u, { sandSkirtHeight: 0 }); addObj(kind, geo, m, true);
  }
  for (const [geo, side] of [[gPlain, F], [gPlain, D], [gPlainTan, F]]) { const m = makeMat({ side }); applyUnderwaterObjectShader(m, u, { sandSkirtHeight: 0 }); addObj('mesh', geo, m, false); }
  const mFoliage = makeMat({ alphaTest: 0.22, side: D }); applyUnderwaterFoliageShader(mFoliage, u); addObj('inst', gPlain, mFoliage, false);

  scene.add(warmGroup); onProgress?.(0.25, 'PRE-WARMING SHADERS');
  let usedCompileAsync = false;
  const prevRt = renderer.getRenderTarget(), prevTm = renderer.toneMapping, prevAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : true;
  const ownRt = !pipeline?.composer?.renderTarget1 ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
  const halfRt = pipeline?.composer?.renderTarget1 || ownRt;
  try {
    // Match EffectComposer's exact HalfFloatType / srgb-linear / NoToneMapping pass!
    renderer.setRenderTarget(halfRt); renderer.toneMapping = THREE.NoToneMapping;
    if (typeof renderer.compileAsync === 'function') { usedCompileAsync = true; await renderer.compileAsync(scene, camera); }
    else renderer.compile(scene, camera);
    onProgress?.(0.75, 'PRE-WARMING SHADOW DEPTH');
    if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  } catch (_) { try { renderer.compile(scene, camera); } catch (__) {} }
  finally { renderer.setRenderTarget(prevRt); renderer.toneMapping = prevTm; if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevAuto; }
  // Run full composer once with warmGroup present so GTAOPass MeshNormalMaterial compiles for Mesh/Instanced/Skinned at boot!
  try { pipeline?.composer?.render?.(); } catch (_) {}

  scene.remove(warmGroup); ownRt?.dispose?.();
  skels.forEach((s) => s.dispose?.()); geos.forEach((g) => g.dispose?.());
  // Keep prewarm materials pinned (shared 2x2 singleton textures only) so Three.js never calls gl.deleteProgram()!
  for (let i = 0; i < mats.length; i++) _pinnedPrewarmMats.push(mats[i]);
  const durationMs = +((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2);
  onProgress?.(1.0, 'SHADERS READY');
  return { compiledPermutations: mats.length, durationMs, usedCompileAsync };
}

/** Unfiltered frame-time & hitch tracker (ZERO < 35ms filtering). */
export function createUnfilteredHitchTracker({ windowSize = 180 } = {}) {
  const cap = Math.max(16, Math.floor(Number(windowSize) || 180));
  const dtRing = new Float64Array(cap), workRing = new Float64Array(cap);
  let idx = 0, filled = 0, totalFrames = 0, hitchesOver50ms = 0, maxFrameMs = 0, maxWorkMs = 0, bootDurationMs = 0;

  function recordFrame(rawDtMs, workMs = rawDtMs) {
    const dt = Number.isFinite(rawDtMs) && rawDtMs > 0 ? rawDtMs : 0;
    const wk = Number.isFinite(workMs) && workMs >= 0 ? workMs : dt;
    if (dt <= 0 && wk <= 0) return;
    dtRing[idx] = dt; workRing[idx] = wk; idx = (idx + 1) % cap;
    if (filled < cap) filled++;
    totalFrames++;
    if (wk > maxWorkMs) maxWorkMs = wk;
    const peak = Math.max(dt, wk);
    if (peak > maxFrameMs) maxFrameMs = peak;
    if (peak > 50.0) hitchesOver50ms++;
  }
  const markBootComplete = (ms) => { bootDurationMs = +(Math.max(0, Number(ms) || 0)).toFixed(2); return bootDurationMs; };
  const reset = () => { idx = 0; filled = 0; totalFrames = 0; hitchesOver50ms = 0; maxFrameMs = 0; maxWorkMs = 0; };

  function getTelemetry() {
    if (filled === 0) {
      return { p50FrameMs: 0, p95FrameMs: 0, p99FrameMs: 0, maxFrameMs: 0, p95WorkMs: 0, avgWorkMs: 0, maxWorkMs: 0, hitchesOver50ms, totalFrames, bootDurationMs, fps: 60 };
    }
    const sortedDt = new Array(filled), sortedWk = new Array(filled);
    let sumDt = 0, sumWk = 0;
    for (let i = 0; i < filled; i++) { sortedDt[i] = dtRing[i]; sortedWk[i] = workRing[i]; sumDt += dtRing[i]; sumWk += workRing[i]; }
    sortedDt.sort((a, b) => a - b); sortedWk.sort((a, b) => a - b);
    const pick = (arr, q) => arr[Math.min(filled - 1, Math.floor((filled - 1) * q))];
    return {
      p50FrameMs: +pick(sortedDt, 0.50).toFixed(2), p95FrameMs: +pick(sortedDt, 0.95).toFixed(2), p99FrameMs: +pick(sortedDt, 0.99).toFixed(2),
      maxFrameMs: +maxFrameMs.toFixed(2), p95WorkMs: +pick(sortedWk, 0.95).toFixed(2), avgWorkMs: +(sumWk / filled).toFixed(2),
      maxWorkMs: +maxWorkMs.toFixed(2), hitchesOver50ms, totalFrames, bootDurationMs,
      fps: Math.round(1000 / Math.max(sumDt / filled, 1)),
    };
  }
  return { recordFrame, markBootComplete, reset, getTelemetry, getSnapshot: getTelemetry };
}
