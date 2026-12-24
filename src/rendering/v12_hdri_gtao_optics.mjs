// Ironreef v12.0: Forced ACES Filmic Tone Mapping, Real Local Radiance (.hdr) HDRI + PMREM,
// and Always-On Half-Res Area-Capped GTAO (SSAO) with Transparent/VFX/Cutout Exclusion.
// Unified on three@0.187.0 ('three') — uses modern HDRLoader directly.

import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

export const V12_HDRI_MANIFEST = Object.freeze({
  pelagic_snell_reef: './assets/hdri/pelagic_snell_reef_1k.hdr',
  abyssal_trench_biolum: './assets/hdri/abyssal_trench_biolum_1k.hdr',
});

export const V12_GTAO_TIER_SPECS = Object.freeze({
  balanced: Object.freeze({
    aoScale: 0.30, maxPixels: 384 * 216, samples: 4, pdSamples: 4, pdRings: 1,
    radius: 1.25, distanceExponent: 1.8, thickness: 1.0, scale: 1.0, blendIntensity: 0.56,
  }),
  high: Object.freeze({
    aoScale: 0.36, maxPixels: 480 * 270, samples: 6, pdSamples: 4, pdRings: 1,
    radius: 1.32, distanceExponent: 1.8, thickness: 1.0, scale: 1.0, blendIntensity: 0.64,
  }),
  ultra: Object.freeze({
    aoScale: 0.55, maxPixels: 800 * 450, samples: 10, pdSamples: 8, pdRings: 2,
    radius: 1.45, distanceExponent: 1.75, thickness: 1.0, scale: 1.0, blendIntensity: 0.70,
  }),
});

export function getGtaoTierSpec(tierKey = 'high') {
  const key = String(tierKey || 'high').trim().toLowerCase();
  if (key === 'ultra') return V12_GTAO_TIER_SPECS.ultra;
  if (key === 'balanced' || key === 'performance' || key === 'low') return V12_GTAO_TIER_SPECS.balanced;
  return V12_GTAO_TIER_SPECS.high;
}

function materialExcludesGtao(mat) {
  if (!mat) return false;
  if (mat.userData?.excludeFromGtao) return true;
  if (mat.transparent === true) return true;
  if (mat.depthWrite === false) return true;
  if (typeof mat.alphaTest === 'number' && mat.alphaTest > 0.01) return true;
  if (typeof mat.opacity === 'number' && mat.opacity < 0.99) return true;
  return false;
}

/**
 * Returns true if a Three.js object must be hidden from GTAO normal/depth pre-pass
 * to eliminate dark halos around VFX, alpha-cutout foliage cards, lines, sprites, and sky domes.
 */
export function shouldExcludeObjectFromGtao(obj) {
  if (!obj) return true;
  if (obj.isPoints || obj.isLine || obj.isLine2 || obj.isSprite) return true;
  const ud = obj.userData;
  if (ud?.excludeFromGtao || ud?.isVFX || ud?.isVistaLayer || ud?.isCollider) return true;
  if (obj.isMesh && obj.material) {
    if (Array.isArray(obj.material)) {
      for (let i = 0; i < obj.material.length; i++) {
        if (materialExcludesGtao(obj.material[i])) return true;
      }
    } else if (materialExcludesGtao(obj.material)) {
      return true;
    }
  }
  return false;
}

function computeCappedGtaoSize(rawW, rawH, spec) {
  const w = Math.max(16, Number(rawW) || 1280);
  const h = Math.max(16, Number(rawH) || 720);
  let gw = Math.max(16, Math.round(w * spec.aoScale));
  let gh = Math.max(16, Math.round(h * spec.aoScale));
  if (gw * gh > spec.maxPixels) {
    const shrink = Math.sqrt(spec.maxPixels / (gw * gh));
    gw = Math.max(16, Math.round(gw * shrink));
    gh = Math.max(16, Math.round(gh * shrink));
  }
  return [gw, gh];
}

const _gtaoWp = new THREE.Vector3();
const _GTAO_EXCLUDED_NAMES = new Set([
  'Ironreef_V7AmbientFauna', 'Ironreef_V8LivingEcosystem', 'Ironreef_V12UnderwaterImmersion',
  'Ironreef_V2BiolumHazards', 'Ironreef_V2VisualSyncOverlays', 'Ironreef_V16Ores',
  'Ironreef_V16AbyssalFauna', 'Ironreef_V8SiltAndBubbles', 'Ironreef_V8WeaponVFX',
  'Ironreef_OceanVFX', 'Ironreef_V13LootAndGrounding', 'IronreefProjectilesGroup',
  'Ironreef_SchoolingReefFish',
]);
const _GTAO_CULL_PARENT_NAMES = new Set([
  'Ironreef_V8PoiMarkers', 'Ironreef_V2HeroLandmarks', 'Ironreef_SectorLandmarks',
  'Ironreef_V16Caves', 'Ironreef_V5BiomeEvents', 'Ironreef_V3TrenchShelves', 'IronreefActorsGroup',
]);

function hideExcludedSubtree(node, cache, camX, camZ) {
  if (!node || !node.visible) return;
  const ud = node.userData;
  if (ud?.excludeFromGtao || ud?.isVFX || ud?.isVistaLayer || ud?.isCollider || ud?.isCutoutCardCluster || _GTAO_EXCLUDED_NAMES.has(node.name) || node.isPoints || node.isLine || node.isSprite || (node.isMesh && shouldExcludeObjectFromGtao(node))) {
    node.visible = false; cache.push(node); return;
  }
  if (node.name && node.name.startsWith('SeabedChunk_')) {
    _gtaoWp.setFromMatrixPosition(node.matrixWorld);
    const dx = _gtaoWp.x - camX, dz = _gtaoWp.z - camZ;
    if (dx * dx + dz * dz > 2116) { node.visible = false; cache.push(node); return; }
  } else if (node.parent && _GTAO_CULL_PARENT_NAMES.has(node.parent.name)) {
    _gtaoWp.setFromMatrixPosition(node.matrixWorld);
    const dx = _gtaoWp.x - camX, dz = _gtaoWp.z - camZ;
    if (dx * dx + dz * dz > 1444) { node.visible = false; cache.push(node); return; }
  }
  const kids = node.children;
  for (let i = 0; i < kids.length; i++) hideExcludedSubtree(kids[i], cache, camX, camZ);
}

export function installV12FilmicHdriGtaoOptics({
  pipeline,
  sharedUniforms = null,
  qualityTier = 'high',
} = {}) {
  const renderer = pipeline?.renderer || null;
  const scene = pipeline?.scene || null;
  const camera = pipeline?.camera || null;
  const composer = pipeline?.composer || null;

  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }

  let activeTierKey = String(qualityTier || 'high').trim().toLowerCase();
  let activeSpec = getGtaoTierSpec(activeTierKey);
  let lastRawW = 1280;
  let lastRawH = 720;
  let disposed = false;

  // 1. Always-On Half-Res Area-Capped GTAO (SSAO) inserted after RenderPass (index 1)
  let gtaoPass = null;
  if (scene && camera && composer) {
    const sz = renderer && typeof renderer.getDrawingBufferSize === 'function'
      ? renderer.getDrawingBufferSize(new THREE.Vector2(1280, 720))
      : new THREE.Vector2(1280, 720);
    lastRawW = Math.max(16, sz.x || window.innerWidth || 1280);
    lastRawH = Math.max(16, sz.y || window.innerHeight || 720);
    const [initW, initH] = computeCappedGtaoSize(lastRawW, lastRawH, activeSpec);

    gtaoPass = new GTAOPass(scene, camera, initW, initH);
    gtaoPass.output = GTAOPass.OUTPUT.Default;
    gtaoPass.enabled = true;

    // Fast tree-walk exclusion (skips invisible subtrees, VFX, alphaTest & distant >115m terrain chunks)
    gtaoPass._overrideVisibility = function overrideVisibilityFiltered() {
      this._visibilityCache.length = 0;
      const cp = this.camera?.position;
      hideExcludedSubtree(this.scene, this._visibilityCache, cp ? cp.x : 0, cp ? cp.z : 0);
    };

    // Enforce aspect-preserving half-res maxPixels cap + rotation-aware temporal AO reuse
    let gtaoTick = 0, gtaoReady = false, prevCamX = 1e9, prevCamY = 1e9, prevCamZ = 1e9;
    const prevQuat = new THREE.Quaternion();
    const origSetSize = GTAOPass.prototype.setSize, origRender = GTAOPass.prototype.render;
    gtaoPass.setSize = function setSizeCapped(w, h) {
      lastRawW = Math.max(16, Number(w) || lastRawW); lastRawH = Math.max(16, Number(h) || lastRawH); gtaoReady = false;
      const [gw, gh] = computeCappedGtaoSize(lastRawW, lastRawH, activeSpec); origSetSize.call(this, gw, gh);
    };
    gtaoPass.render = function renderTemporalGtao(r, writeBuf, readBuf, dt, mask) {
      const cp = this.camera?.position, cq = this.camera?.quaternion;
      const movedSq = cp ? (cp.x - prevCamX) ** 2 + (cp.y - prevCamY) ** 2 + (cp.z - prevCamZ) ** 2 : 99;
      const rotMoved = cq ? prevQuat.angleTo(cq) > 0.004 : true;
      const tick = gtaoTick++;
      const stride = !rotMoved && movedSq < 0.01 ? 6 : 2;
      if (gtaoReady && activeTierKey !== 'ultra' && this.output === GTAOPass.OUTPUT.Default && !rotMoved && movedSq < 0.8 && (tick % stride) !== 0) {
        this.copyMaterial.uniforms.tDiffuse.value = readBuf.texture; this.copyMaterial.blending = THREE.NoBlending;
        this._renderPass(r, this.copyMaterial, this.renderToScreen ? null : writeBuf);
        this.blendMaterial.uniforms.intensity.value = this.blendIntensity; this.blendMaterial.uniforms.tDiffuse.value = this.pdRenderTarget.texture;
        this._renderPass(r, this.blendMaterial, this.renderToScreen ? null : writeBuf);
        return;
      }
      if (cp) { prevCamX = cp.x; prevCamY = cp.y; prevCamZ = cp.z; }
      if (cq) prevQuat.copy(cq);
      gtaoReady = true; origRender.call(this, r, writeBuf, readBuf, dt, mask);
    };

    composer.insertPass(gtaoPass, 1);
    pipeline.gtaoPass = gtaoPass;
  }

  function applyTier(nextTierKey = 'high') {
    activeTierKey = String(nextTierKey || 'high').trim().toLowerCase();
    activeSpec = getGtaoTierSpec(activeTierKey);
    if (!gtaoPass) return;
    gtaoPass.enabled = true;
    gtaoPass.blendIntensity = activeSpec.blendIntensity;
    gtaoPass.updateGtaoMaterial({ radius: activeSpec.radius, distanceExponent: activeSpec.distanceExponent, thickness: activeSpec.thickness, scale: activeSpec.scale, samples: activeSpec.samples });
    gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 2, rings: activeSpec.pdRings, samples: activeSpec.pdSamples });
    gtaoPass.setSize(lastRawW, lastRawH);
    if (pipeline?.bloomPass) pipeline.bloomPass.enabled = true;
    if (renderer) renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }

  applyTier(activeTierKey);

  // 2. Real Local 32-Bit Radiance (.hdr) HDRI Loader + Cached PMREM Targets
  const hdrLoader = new HDRLoader();
  hdrLoader.setDataType(THREE.HalfFloatType);
  const pmrem = renderer ? new THREE.PMREMGenerator(renderer) : null;
  pmrem?.compileEquirectangularShader?.();

  let pelagicEnvRT = null;
  let abyssalEnvRT = null;
  let primaryPromise = null;
  let abyssalPromise = null;
  let hdriLoaded = false;
  let activeHdriId = 'procedural_fallback';
  let loadError = null;
  let lastDepthM = 0;
  let lastCaveDark = 0;

  function computeDepthEnvIntensity(depthM, caveDark = 0) {
    const hiVis = Boolean(sharedUniforms?.uHighVisibility?.value > 0.5 || sharedUniforms?.uFogRelief?.value > 0.5);
    if (hiVis) return 0.42;
    const tDeep = THREE.MathUtils.smoothstep(Math.max(0, depthM), 55, 350);
    const base = THREE.MathUtils.lerp(0.42, 0.025, tDeep);
    return THREE.MathUtils.lerp(base, 0.02, THREE.MathUtils.clamp(caveDark, 0, 1));
  }

  function applyEnvTexture(id, envRT) {
    if (!scene || !envRT?.texture) return;
    scene.environment = envRT.texture;
    scene.environmentIntensity = computeDepthEnvIntensity(lastDepthM, lastCaveDark);
    scene.userData._v12RealHdriActive = true;
    hdriLoaded = true;
    activeHdriId = id;
  }

  async function loadPrimaryHdri() {
    if (pelagicEnvRT) {
      applyEnvTexture('pelagic_snell_reef', pelagicEnvRT);
      return true;
    }
    if (primaryPromise) return primaryPromise;
    if (!pmrem || !scene) return false;
    primaryPromise = loadEquirectPmrem(V12_HDRI_MANIFEST.pelagic_snell_reef)
      .then((rt) => {
        if (!rt || disposed) return false;
        pelagicEnvRT = rt;
        applyEnvTexture('pelagic_snell_reef', pelagicEnvRT);
        if (typeof setTimeout === 'function' && !disposed) {
          setTimeout(() => { if (!disposed) ensureAbyssalHdriLoading(); }, 1800);
        }
        return true;
      })
      .catch((err) => {
        loadError = String(err?.message || err);
        return false;
      });
    return primaryPromise;
  }

  function ensureAbyssalHdriLoading() {
    if (abyssalEnvRT || abyssalPromise || !pmrem || disposed) return;
    abyssalPromise = loadEquirectPmrem(V12_HDRI_MANIFEST.abyssal_trench_biolum)
      .then((rt) => {
        if (!rt || disposed) return null;
        abyssalEnvRT = rt;
        return rt;
      })
      .catch(() => null);
  }

  async function loadEquirectPmrem(url) {
    const tex = await hdrLoader.loadAsync(url);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if (disposed) { tex.dispose(); return null; }
    if (typeof requestAnimationFrame === 'function') await new Promise((r) => requestAnimationFrame(r));
    if (disposed) { tex.dispose(); return null; }
    const envRT = pmrem.fromEquirectangular(tex);
    tex.dispose();
    return envRT;
  }

  function updateForDepth(depthM = 0, caveDarkness = null) {
    if (disposed || !scene) return;
    const d = Math.max(0, Number(depthM) || 0);
    lastDepthM = d;
    lastCaveDark = THREE.MathUtils.clamp(Number(caveDarkness ?? sharedUniforms?.uCaveDarkness?.value ?? 0) || 0, 0, 1);
    if (d >= 160) ensureAbyssalHdriLoading();
    if (d >= 235 && abyssalEnvRT && activeHdriId !== 'abyssal_trench_biolum') {
      applyEnvTexture('abyssal_trench_biolum', abyssalEnvRT);
    } else if (d <= 205 && pelagicEnvRT && activeHdriId !== 'pelagic_snell_reef') {
      applyEnvTexture('pelagic_snell_reef', pelagicEnvRT);
    } else if (hdriLoaded || scene.environment) {
      scene.environmentIntensity = computeDepthEnvIntensity(lastDepthM, lastCaveDark);
    }
    if (renderer && renderer.toneMapping !== THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
  }

  function getAudit() {
    const tm = renderer?.toneMapping;
    return {
      toneMapping: tm === THREE.ACESFilmicToneMapping ? 'ACESFilmicToneMapping' : String(tm),
      hdriLoaded,
      activeHdriId,
      hdriUrls: { ...V12_HDRI_MANIFEST },
      hdriLoadError: loadError,
      gtaoEnabled: Boolean(gtaoPass?.enabled),
      gtaoSamples: activeSpec.samples,
      gtaoPdSamples: activeSpec.pdSamples,
      gtaoBlendIntensity: activeSpec.blendIntensity,
      gtaoBufferSize: gtaoPass ? [gtaoPass.width, gtaoPass.height] : [0, 0],
      bloomEnabled: Boolean(pipeline?.bloomPass?.enabled),
      bloomThreshold: pipeline?.bloomPass?.threshold ?? null,
      bloomStrength: pipeline?.bloomPass?.strength ?? null,
      pbrMicroVariation: true,
      hasSharedUniforms: Boolean(sharedUniforms),
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (gtaoPass) {
      gtaoPass.gtaoMaterial?.dispose?.();
      gtaoPass.blendMaterial?.dispose?.();
      gtaoPass.dispose?.();
      const idx = composer?.passes ? composer.passes.indexOf(gtaoPass) : -1;
      if (idx >= 0) composer.passes.splice(idx, 1);
      gtaoPass = null;
    }
    if (pelagicEnvRT) { pelagicEnvRT.dispose(); pelagicEnvRT = null; }
    if (abyssalEnvRT) { abyssalEnvRT.dispose(); abyssalEnvRT = null; }
    pmrem?.dispose?.();
    if (scene?.userData) scene.userData._v12RealHdriActive = false;
  }

  const controller = { loadPrimaryHdri, updateForDepth, applyTier, getAudit, dispose, get gtaoPass() { return gtaoPass; } };
  if (pipeline) pipeline.v12HdriGtao = controller;
  return controller;
}
