// Ironreef v7.0: Desktop-Only High-Fidelity Optics Tiers (Balanced / High / Ultra) & PBR Micro-Wear.
// Stabilizes 1024/2048/4096px desktop shadow maps, enriches Beer-Lambert volumetric god-rays
// & 3200K tungsten shoulder floodlight dust shafts, and keeps titanium/ceramic armor crisp.

let THREE = null;
try {
  THREE = await import('three');
} catch (_) {
  THREE = null;
}

export const DESKTOP_OPTICS_PROFILES = Object.freeze({
  balanced: Object.freeze({
    tier: 'desktop_balanced',
    shadowMapSize: 1024,
    shadowFrustumHalf: 52,
    shadowBias: -0.00040,
    shadowNormalBias: 0.028,
    maxDpr: 1.35,
    godRayBoost: 1.02,
    floodDustBoost: 0.96,
    bloomThreshold: 1.08,
    bloomStrength: 0.26,
    bloomRadius: 0.42,
    exposure: 1.06,
    chunkTier: 'balanced',
    vfxTier: 'balanced',
    maxTriBudget: 420000,
  }),
  high: Object.freeze({
    tier: 'desktop_high',
    shadowMapSize: 2048,
    shadowFrustumHalf: 64,
    shadowBias: -0.00032,
    shadowNormalBias: 0.024,
    maxDpr: 1.75,
    godRayBoost: 1.24,
    floodDustBoost: 1.22,
    bloomThreshold: 1.04,
    bloomStrength: 0.30,
    bloomRadius: 0.45,
    exposure: 1.06,
    chunkTier: 'high',
    vfxTier: 'high',
    maxTriBudget: 520000,
  }),
  ultra: Object.freeze({
    tier: 'desktop_ultra',
    shadowMapSize: 4096,
    shadowFrustumHalf: 78,
    shadowBias: -0.00024,
    shadowNormalBias: 0.020,
    maxDpr: 2.0,
    godRayBoost: 1.38,
    floodDustBoost: 1.34,
    bloomThreshold: 1.02,
    bloomStrength: 0.34,
    bloomRadius: 0.48,
    exposure: 1.08,
    chunkTier: 'ultra',
    vfxTier: 'ultra',
    maxTriBudget: 700000,
  }),
});

export const DESKTOP_OPTICS_PROFILE = DESKTOP_OPTICS_PROFILES.high;

function clampNum(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Calibrate loaded mech / enemy PBR materials to eliminate high-frequency bump/roughness sparkle
 * and keep titanium/ceramic bevels clean, solid, and monumental up close.
 */
export function calibrateMechPBRMicroWear(root, { isEnemy = false, maxAniso = 8 } = {}) {
  if (!root || typeof root.traverse !== 'function') return { calibratedMaterials: 0 };
  const maxNormalScale = isEnemy ? 0.76 : 0.98;
  const minRough = 0.92;
  const maxRough = 1.0;
  const minMetal = 0.08;
  const maxMetal = isEnemy ? 0.48 : 0.52;
  const envTarget = isEnemy ? 0.36 : 0.40;

  let calibratedMaterials = 0;

  root.traverse((obj) => {
    if (!obj || !obj.isMesh || !obj.material) return;
    if (obj.userData?.isVFX || obj.userData?.isCollider) return;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (!m || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial)) continue;

      const matName = String(m.name || '');
      const isHeroV6Pbr =
        !isEnemy &&
        (Boolean(m.metalnessMap || m.roughnessMap) || /_(Chassis|Hardware|OpticGlass)_PBR/i.test(matName));
      const isOpticGlass = /OpticGlass/i.test(matName);

      if (isHeroV6Pbr) {
        // Preserve full physically-based map-driven titanium, painted armor, rubber & glossy visor glass!
        if (typeof m.roughness === 'number') {
          m.roughness = m.roughnessMap ? 1.0 : clampNum(m.roughness, 0.08, 0.96);
        }
        if (typeof m.metalness === 'number') {
          m.metalness = m.metalnessMap ? 1.0 : clampNum(m.metalness, 0.0, 1.0);
        }
        m.envMapIntensity = isOpticGlass ? 1.28 : 0.78;
        if (!isOpticGlass && typeof m.metalness === 'number' && !m.metalnessMap) m.metalness = Math.min(m.metalness, 0.58);
        if (!isOpticGlass && typeof m.emissiveIntensity === 'number' && m.emissiveIntensity > 0.95) m.emissiveIntensity = 0.85;
        if (m.normalMap && m.normalScale) {
          const nx = clampNum(Math.abs(m.normalScale.x ?? 0.95), 0.35, 0.98);
          const ny = clampNum(Math.abs(m.normalScale.y ?? 0.95), 0.35, 0.98);
          if (typeof m.normalScale.set === 'function') m.normalScale.set(nx, ny);
          else {
            m.normalScale.x = nx;
            m.normalScale.y = ny;
          }
        }
      } else {
        if (typeof m.roughness === 'number') {
          m.roughness = m.roughnessMap ? 1.0 : clampNum(m.roughness, minRough, maxRough);
        }
        if (typeof m.metalness === 'number') {
          m.metalness = clampNum(m.metalness, minMetal, maxMetal);
        }
        if (typeof m.envMapIntensity === 'number') {
          m.envMapIntensity = Math.min(m.envMapIntensity, envTarget);
        } else {
          m.envMapIntensity = envTarget;
        }

        // Clamp noisy high-frequency normal/bump spikes that create metallic glitter up close
        if (m.normalMap && m.normalScale) {
          const nx = clampNum(Math.abs(m.normalScale.x ?? 0.8), 0.18, maxNormalScale);
          const ny = clampNum(Math.abs(m.normalScale.y ?? 0.8), 0.18, maxNormalScale);
          if (typeof m.normalScale.set === 'function') {
            m.normalScale.set(nx, ny);
          } else {
            m.normalScale.x = nx;
            m.normalScale.y = ny;
          }
        }
      }
      if (m.bumpMap && typeof m.bumpScale === 'number') {
        m.bumpScale = clampNum(m.bumpScale, 0.0, 0.015);
      }

      // Enforce smooth trilinear mipmapping + crisp anisotropy on detail maps to suppress grazing shimmer
      const detailMaps = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap];
      for (let t = 0; t < detailMaps.length; t++) {
        const tex = detailMaps[t];
        if (!tex) continue;
        if (THREE?.LinearMipmapLinearFilter && tex.minFilter !== THREE.LinearMipmapLinearFilter) {
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
        }
        if (typeof tex.anisotropy === 'number') {
          tex.anisotropy = Math.min(maxAniso, Math.max(tex.anisotropy || 4, 4));
        }
      }

      if (m.userData) m.userData._v3PbrCalibrated = true;
      calibratedMaterials++;
    }
  });

  return { calibratedMaterials, isEnemy, maxNormalScale, roughnessRange: [isEnemy ? minRough : 0.08, maxRough] };
}

/**
 * Configure Desktop-First High-Fidelity Tier (2048px stabilized shadows, enriched Beer-Lambert
 * god-rays & 3200K tungsten floodlight dust shafts, rich organic flora) or Mobile Tier
 * (1024px shadows, <= 250K active tris, adaptive DPR <= 1.25).
 */
export function applyV3DesktopOpticsTier({
  renderer = null,
  pipeline = null,
  chunkManager = null,
  vfx = null,
  biolumHazardsRig = null,
  sharedUniforms = null,
  qualityTier = 'high',
} = {}) {
  const tierKey = String(qualityTier || 'high').trim().toLowerCase();
  const profile = DESKTOP_OPTICS_PROFILES[tierKey] || DESKTOP_OPTICS_PROFILES.high;

  // 1. Stabilized Desktop Sun Shadows (1024 balanced / 2048 high / 4096 ultra)
  const activeRenderer = renderer || pipeline?.renderer || null;
  const sunLight = pipeline?.sunLight || null;
  if (activeRenderer) {
    if (activeRenderer.shadowMap) {
      activeRenderer.shadowMap.enabled = true;
      if (THREE?.PCFShadowMap !== undefined) {
        activeRenderer.shadowMap.type = THREE.PCFShadowMap;
      }
    }
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const clampedDpr = Math.round(Math.min(nativeDpr, profile.maxDpr) * 100) / 100;
    if (typeof activeRenderer.setPixelRatio === 'function') {
      activeRenderer.setPixelRatio(clampedDpr);
    }
    if (typeof window !== 'undefined' && typeof activeRenderer.setSize === 'function') {
      activeRenderer.setSize(window.innerWidth, window.innerHeight);
      pipeline?.composer?.setSize?.(window.innerWidth, window.innerHeight);
    }
    if (typeof activeRenderer.toneMappingExposure === 'number') {
      activeRenderer.toneMappingExposure = profile.exposure;
    }
    if (THREE?.ACESFilmicToneMapping !== undefined) {
      activeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    }
  }

  if (sunLight?.shadow) {
    const curW = sunLight.shadow.mapSize?.width ?? sunLight.shadow.mapSize?.x ?? 0;
    const curH = sunLight.shadow.mapSize?.height ?? sunLight.shadow.mapSize?.y ?? 0;
    if (curW !== profile.shadowMapSize || curH !== profile.shadowMapSize) {
      sunLight.shadow.mapSize?.set?.(profile.shadowMapSize, profile.shadowMapSize);
      if (sunLight.shadow.map && typeof sunLight.shadow.map.dispose === 'function') {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    }
    sunLight.shadow.bias = profile.shadowBias;
    sunLight.shadow.normalBias = profile.shadowNormalBias;
    const cam = sunLight.shadow.camera;
    if (cam) {
      const h = profile.shadowFrustumHalf;
      cam.left = -h;
      cam.right = h;
      cam.top = h;
      cam.bottom = -h;
      cam.near = 4;
      cam.far = profile.shadowMapSize >= 4096 ? 290 : 250;
      cam.updateProjectionMatrix?.();
    }
    sunLight.shadow.needsUpdate = true;
  }

  // 2. Refined AgX Bloom threshold (keeps clean titanium highlights crisp without sparkle washout)
  const bloomPass = pipeline?.bloomPass || null;
  if (bloomPass) {
    bloomPass.enabled = true;
    bloomPass.threshold = profile.bloomThreshold;
    bloomPass.strength = profile.bloomStrength;
    bloomPass.radius = profile.bloomRadius;
  }
  pipeline?.v12HdriGtao?.applyTier?.(tierKey);

  // 3. Enrich Beer-Lambert volumetric god-rays & 3200K tungsten shoulder floodlight dust shafts
  if (vfx) {
    vfx.setQualityTier?.(profile.vfxTier);
    vfx.setOpticsBoost?.({
      godRayIntensity: profile.godRayBoost,
      floodDustIntensity: profile.floodDustBoost,
    });
  }
  if (biolumHazardsRig?.setDustShaftIntensity) {
    biolumHazardsRig.setDustShaftIntensity(profile.floodDustBoost);
  }
  if (sharedUniforms?.uEnableGodRays) {
    sharedUniforms.uEnableGodRays.value = 1.0;
  }

  // 4. Scale world chunk LOD & organic flora clusters to selected desktop tier (without double RT resize!)
  if (chunkManager?.setQualityTier) {
    chunkManager.setQualityTier(profile.chunkTier);
  }
  if (pipeline?.setQualityTier) {
    pipeline.setQualityTier(profile.chunkTier, { skipResize: true });
  }

  return {
    tier: profile.tier,
    shadowMapSize: profile.shadowMapSize,
    maxDpr: profile.maxDpr,
    godRayBoost: profile.godRayBoost,
    floodDustBoost: profile.floodDustBoost,
    maxTriBudget: profile.maxTriBudget,
  };
}
