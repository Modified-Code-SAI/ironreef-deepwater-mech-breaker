// Ironreef: Physically Based Underwater Atmosphere, Beer-Lambert Absorption,
// Dual-Layer Chromatic Voronoi Caustics & Radial 3D SDF Active Sonar Shader.
// Strictly NaN-guarded GLSL (paired with NaNSanitizerShader & enableSAO: false).

import * as THREE from 'three';
import { BIOMES, getBiomeForDepth } from '../sim/constants.mjs';

export const UNDERWATER_MOOD_PRESETS = Object.freeze([
  {
    id: 'tropical_high_noon',
    label: 'Tropical High Noon',
    sunDir: [0.32, 0.91, 0.26],
    sunColor: '#fff6e0',
    sunIntensityMult: 1.15,
    waterTint: '#14b8c4',
    fogTint: '#0e7c8b',
    hemiSkyMult: 1.08,
    causticMult: 1.15,
    biolumBoost: 0.9,
    exposure: 1.06,
  },
  {
    id: 'golden_reef_dusk',
    label: 'Golden Reef Dusk',
    sunDir: [0.68, 0.56, -0.47],
    sunColor: '#ffbe76',
    sunIntensityMult: 0.95,
    waterTint: '#177e89',
    fogTint: '#124e66',
    hemiSkyMult: 0.92,
    causticMult: 0.92,
    biolumBoost: 1.35,
    exposure: 1.08,
  },
  {
    id: 'abyssal_bioluminescence',
    label: 'Abyssal Bioluminescence',
    sunDir: [-0.28, 0.72, 0.63],
    sunColor: '#7dd3fc',
    sunIntensityMult: 0.55,
    waterTint: '#083a5c',
    fogTint: '#051c36',
    hemiSkyMult: 0.74,
    causticMult: 0.45,
    biolumBoost: 2.15,
    exposure: 1.14,
  },
]);

const DEPTH_STOPS = Object.freeze([
  {
    depth: 0,
    biomeId: 'coral_shelf',
    water: new THREE.Color(BIOMES.coral_shelf.waterColorHex), // #0E9AA7
    fog: new THREE.Color(BIOMES.coral_shelf.fogColorHex),     // #0B6E7D
    fogDensity: 0.0042,
    caustic: 1.0,
    ambient: 0.98,
    sunFactor: 1.0,
    biolum: 0.08,
  },
  {
    depth: 60,
    biomeId: 'kelp_forest',
    water: new THREE.Color(BIOMES.kelp_forest.waterColorHex), // #0B6E69
    fog: new THREE.Color(BIOMES.kelp_forest.fogColorHex),     // #084D4E
    fogDensity: 0.0056,
    caustic: 0.62,
    ambient: 0.76,
    sunFactor: 0.64,
    biolum: 0.22,
  },
  {
    depth: 150,
    biomeId: 'sunken_wreck',
    water: new THREE.Color(BIOMES.sunken_wreck.waterColorHex), // #0D3B66
    fog: new THREE.Color(BIOMES.sunken_wreck.fogColorHex),     // #0A2948
    fogDensity: 0.0072,
    caustic: 0.16,
    ambient: 0.48,
    sunFactor: 0.30,
    biolum: 0.52,
  },
  {
    depth: 280,
    biomeId: 'basalt_canyon',
    water: new THREE.Color(BIOMES.basalt_canyon.waterColorHex), // #091E3A
    fog: new THREE.Color(BIOMES.basalt_canyon.fogColorHex),     // #061326
    fogDensity: 0.0092,
    caustic: 0.02,
    ambient: 0.26,
    sunFactor: 0.10,
    biolum: 0.85,
  },
  {
    depth: 450,
    biomeId: 'hydrothermal_trench',
    water: new THREE.Color(BIOMES.hydrothermal_trench.waterColorHex), // #030712
    fog: new THREE.Color(BIOMES.hydrothermal_trench.fogColorHex),     // #02050D
    fogDensity: 0.0112,
    caustic: 0.0,
    ambient: 0.14,
    sunFactor: 0.03,
    biolum: 1.0,
  },
]);

const _tmpWater = new THREE.Color();
const _tmpFog = new THREE.Color();
const _tmpMoodTint = new THREE.Color();
const _tmpSunCol = new THREE.Color();
const _tmpHemiSky = new THREE.Color();
const _tmpHemiGround = new THREE.Color();
const _tmpSunDir = new THREE.Vector3();

/**
 * Parse `?ab_disable=caustics,beer_lambert,god_rays,marine_snow,sonar_wave` query parameter.
 */
export function parseABDisableFlags(searchStr = null) {
  let raw = '';
  if (typeof searchStr === 'string') {
    raw = searchStr;
  } else if (typeof window !== 'undefined' && window.location) {
    raw = window.location.search || '';
  }
  const params = new URLSearchParams(raw);
  const disabled = new Set();
  const abVal = params.get('ab_disable');
  if (abVal) {
    abVal
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .forEach((k) => disabled.add(k));
  }
  return {
    caustics: !disabled.has('caustics'),
    beer_lambert: !disabled.has('beer_lambert'),
    god_rays: !disabled.has('god_rays'),
    marine_snow: !disabled.has('marine_snow'),
    sonar_wave: !disabled.has('sonar_wave'),
    disabledSet: disabled,
  };
}

/**
 * Creates the shared Three.js uniform dictionary consumed by seabed terrain,
 * world landmarks, kelp forests, and underwater VFX systems.
 */
export function createUnderwaterUniforms({ searchStr = null } = {}) {
  const ab = parseABDisableFlags(searchStr);

  const uniforms = {
    uTime: { value: 0.0 },
    uCameraWorldPos: { value: new THREE.Vector3(0, -18, 0) },
    uOriginOffset: { value: new THREE.Vector3(0, 0, 0) },
    uSunDir: { value: new THREE.Vector3(0.32, 0.91, 0.26).normalize() },
    uSunColor: { value: new THREE.Color('#fff6e0') },
    uWaterColor: { value: new THREE.Color('#0E9AA7') },
    uFogColor: { value: new THREE.Color('#0B6E7D') },
    uFogDensity: { value: 0.0044 },
    uCausticStrength: { value: 1.0 },
    uBiolumColor: { value: new THREE.Color('#22D3EE') },
    uBiolumIntensity: { value: 0.15 },
    // Beer-Lambert per-channel extinction (Red attenuates fastest, Green mid, Blue slowest)
    uAbsorptionCoeff: { value: new THREE.Vector3(0.045, 0.014, 0.0055) },
    // Active 3D SDF Sonar Ring state (true double-rebased world coordinates)
    uSonarOrigin: { value: new THREE.Vector3(0, -24, 0) },
    uSonarRadius: { value: 0.0 },
    uSonarMaxRadius: { value: 420.0 },
    uSonarAlpha: { value: 0.0 },
    uSonarColor: { value: new THREE.Color('#22D3EE') },
    // Accessibility & A/B effect switches
    uHighVisibility: { value: 0.0 },
    uEnableCaustics: { value: ab.caustics ? 1.0 : 0.0 },
    uEnableBeerLambert: { value: ab.beer_lambert ? 1.0 : 0.0 },
    uEnableGodRays: { value: ab.god_rays ? 1.0 : 0.0 },
    uEnableMarineSnow: { value: ab.marine_snow ? 1.0 : 0.0 },
    uEnableSonarWave: { value: ab.sonar_wave ? 1.0 : 0.0 },
  };

  // Internal active sonar pulse animator state
  let sonarActive = false;
  let sonarAge = 0;
  let sonarDuration = 3.2;
  let sonarMaxR = 420.0;

  uniforms.effectFlags = {
    caustics: ab.caustics,
    beer_lambert: ab.beer_lambert,
    god_rays: ab.god_rays,
    marine_snow: ab.marine_snow,
    sonar_wave: ab.sonar_wave,
  };

  uniforms.setEffectEnabled = (name, enabled) => {
    const key = String(name || '').trim().toLowerCase();
    const on = Boolean(enabled);
    if (key === 'caustics') {
      uniforms.effectFlags.caustics = on;
      uniforms.uEnableCaustics.value = on ? 1.0 : 0.0;
    } else if (key === 'beer_lambert') {
      uniforms.effectFlags.beer_lambert = on;
      uniforms.uEnableBeerLambert.value = on ? 1.0 : 0.0;
    } else if (key === 'god_rays') {
      uniforms.effectFlags.god_rays = on;
      uniforms.uEnableGodRays.value = on ? 1.0 : 0.0;
    } else if (key === 'marine_snow') {
      uniforms.effectFlags.marine_snow = on;
      uniforms.uEnableMarineSnow.value = on ? 1.0 : 0.0;
    } else if (key === 'sonar_wave') {
      uniforms.effectFlags.sonar_wave = on;
      uniforms.uEnableSonarWave.value = on ? 1.0 : 0.0;
    }
  };

  uniforms.triggerSonarPulse = (originWorldPos, maxRadiusM = 420.0, durationSec = 3.2) => {
    if (Array.isArray(originWorldPos)) {
      uniforms.uSonarOrigin.value.set(originWorldPos[0] || 0, originWorldPos[1] || 0, originWorldPos[2] || 0);
    } else if (originWorldPos && typeof originWorldPos.x === 'number') {
      uniforms.uSonarOrigin.value.set(originWorldPos.x, originWorldPos.y, originWorldPos.z);
    }
    sonarActive = true;
    sonarAge = 0;
    sonarDuration = Math.max(0.6, durationSec);
    sonarMaxR = Math.max(40.0, maxRadiusM);
    uniforms.uSonarMaxRadius.value = sonarMaxR;
    uniforms.uSonarRadius.value = 1.0;
    uniforms.uSonarAlpha.value = 1.0;
  };

  uniforms.stepSonarPulse = (dt) => {
    if (!sonarActive) {
      if (uniforms.uSonarAlpha.value > 0.001) {
        uniforms.uSonarAlpha.value = Math.max(0.0, uniforms.uSonarAlpha.value - dt * 1.5);
      }
      return;
    }
    sonarAge += Math.max(0, dt);
    const t = Math.min(1.0, sonarAge / sonarDuration);
    // Ease-out expansion so nearby obstacles read crisply first, then sweeps to full 420m horizon
    const eased = 1.0 - Math.pow(1.0 - t, 1.85);
    uniforms.uSonarRadius.value = eased * sonarMaxR;
    // Hold strong alpha through 72% of travel, then smoothly fade out
    const fadeOut = 1.0 - THREE.MathUtils.smoothstep(t, 0.62, 1.0);
    uniforms.uSonarAlpha.value = Math.max(0.0, Math.min(1.0, fadeOut));
    if (t >= 1.0) {
      sonarActive = false;
      uniforms.uSonarAlpha.value = 0.0;
    }
  };

  uniforms.setOriginOffset = (ox, oy, oz) => {
    uniforms.uOriginOffset.value.set(ox, oy, oz);
  };

  return uniforms;
}

/**
 * Injects physically based Beer-Lambert spectral absorption, dual-layer counter-scrolling
 * Voronoi chromatic caustics, camera-distance water scattering, and radial 3D SDF Active Sonar
 * bathymetric contour rings into any `MeshStandardMaterial` or `MeshPhysicalMaterial`.
 */
export function applyUnderwaterSeabedShader(material, sharedUniforms, {
  causticScale = 0.085,
  causticIntensity = 0.72,
  sonarBoost = 1.0,
  receiveScatter = 1.0,
  isSeabedTerrain = true,
} = {}) {
  if (!material || material.userData?.hasIronreefUnderwaterShader) {
    return material;
  }
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) {
    return material;
  }

  material.userData = material.userData || {};
  material.userData.hasIronreefUnderwaterShader = true;

  const prevCompile = material.onBeforeCompile;
  const cacheSuffix = `ironreef_uw_v1_${isSeabedTerrain ? 'ter' : 'obj'}`;
  const prevCacheKey = material.customProgramCacheKey;
  material.customProgramCacheKey = function customProgramCacheKey() {
    let base = '';
    if (typeof prevCacheKey === 'function') {
      try {
        base = prevCacheKey.call(this) || '';
      } catch (_) {
        base = '';
      }
    }
    return `${base}_${cacheSuffix}`;
  };

  material.onBeforeCompile = function onBeforeCompile(shader, renderer) {
    if (typeof prevCompile === 'function') {
      prevCompile.call(this, shader, renderer);
    }

    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uCameraWorldPos = sharedUniforms.uCameraWorldPos;
    shader.uniforms.uOriginOffset = sharedUniforms.uOriginOffset;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uSunColor = sharedUniforms.uSunColor;
    shader.uniforms.uWaterColor = sharedUniforms.uWaterColor;
    shader.uniforms.uFogColor = sharedUniforms.uFogColor;
    shader.uniforms.uFogDensity = sharedUniforms.uFogDensity;
    shader.uniforms.uCausticStrength = sharedUniforms.uCausticStrength;
    shader.uniforms.uBiolumColor = sharedUniforms.uBiolumColor;
    shader.uniforms.uBiolumIntensity = sharedUniforms.uBiolumIntensity;
    shader.uniforms.uAbsorptionCoeff = sharedUniforms.uAbsorptionCoeff;
    shader.uniforms.uSonarOrigin = sharedUniforms.uSonarOrigin;
    shader.uniforms.uSonarRadius = sharedUniforms.uSonarRadius;
    shader.uniforms.uSonarMaxRadius = sharedUniforms.uSonarMaxRadius;
    shader.uniforms.uSonarAlpha = sharedUniforms.uSonarAlpha;
    shader.uniforms.uSonarColor = sharedUniforms.uSonarColor;
    shader.uniforms.uHighVisibility = sharedUniforms.uHighVisibility;
    shader.uniforms.uEnableCaustics = sharedUniforms.uEnableCaustics;
    shader.uniforms.uEnableBeerLambert = sharedUniforms.uEnableBeerLambert;
    shader.uniforms.uEnableSonarWave = sharedUniforms.uEnableSonarWave;

    shader.uniforms.uUwCausticScale = { value: causticScale };
    shader.uniforms.uUwCausticIntensity = { value: causticIntensity };
    shader.uniforms.uUwSonarBoost = { value: sonarBoost };
    shader.uniforms.uUwReceiveScatter = { value: receiveScatter };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uOriginOffset;
         varying vec3 vUwWorldPos;
         varying vec3 vUwWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 uwWorld4 = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           uwWorld4 = instanceMatrix * uwWorld4;
         #endif
         uwWorld4 = modelMatrix * uwWorld4;
         vUwWorldPos = uwWorld4.xyz + uOriginOffset;
         vec3 uwNrmObj = objectNormal;
         #ifdef USE_INSTANCING
           uwNrmObj = mat3(instanceMatrix) * uwNrmObj;
         #endif
         vec3 uwNrmWorld = mat3(modelMatrix) * uwNrmObj;
         float uwNrmLen = max(length(uwNrmWorld), 0.0001);
         vUwWorldNormal = uwNrmWorld / uwNrmLen;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform vec3 uCameraWorldPos;
         uniform vec3 uSunDir;
         uniform vec3 uSunColor;
         uniform vec3 uWaterColor;
         uniform vec3 uFogColor;
         uniform float uFogDensity;
         uniform float uCausticStrength;
         uniform vec3 uBiolumColor;
         uniform float uBiolumIntensity;
         uniform vec3 uAbsorptionCoeff;
         uniform vec3 uSonarOrigin;
         uniform float uSonarRadius;
         uniform float uSonarMaxRadius;
         uniform float uSonarAlpha;
         uniform vec3 uSonarColor;
         uniform float uHighVisibility;
         uniform float uEnableCaustics;
         uniform float uEnableBeerLambert;
         uniform float uEnableSonarWave;
         uniform float uUwCausticScale;
         uniform float uUwCausticIntensity;
         uniform float uUwSonarBoost;
         uniform float uUwReceiveScatter;

         varying vec3 vUwWorldPos;
         varying vec3 vUwWorldNormal;

         vec2 uwHash22(vec2 p) {
           vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
           p3 += dot(p3, p3.yzx + 33.33);
           return fract((p3.xx + p3.yz) * p3.zy);
         }

         // NaN-safe cellular Voronoi ridge evaluator for crisp refracted caustics
         float uwVoronoiCaustic(vec2 uv, float phase) {
           vec2 g = floor(uv);
           vec2 f = fract(uv);
           float md1 = 8.0;
           float md2 = 8.0;
           for (int y = -1; y <= 1; y++) {
             for (int x = -1; x <= 1; x++) {
               vec2 lattice = vec2(float(x), float(y));
               vec2 h = uwHash22(g + lattice);
               vec2 o = 0.5 + 0.42 * sin(phase + 6.2831853 * h);
               vec2 r = lattice + o - f;
               float d = dot(r, r);
               if (d < md1) {
                 md2 = md1;
                 md1 = d;
               } else if (d < md2) {
                 md2 = d;
               }
             }
           }
           float edge = sqrt(max(md2, 0.00001)) - sqrt(max(md1, 0.00001));
           return smoothstep(0.32, 0.02, edge);
         }

         vec3 uwDualVoronoiChromatic(vec2 p, float t) {
           vec2 driftA = vec2(t * 0.24, t * 0.17);
           vec2 driftB = vec2(-t * 0.19, t * 0.27);
           vec2 disp = vec2(0.032, -0.024);

           float cR = uwVoronoiCaustic(p + driftA + disp, t * 1.15) * 0.58
                    + uwVoronoiCaustic(p * 1.43 + driftB + disp * 0.8, -t * 0.95) * 0.52;
           float cG = uwVoronoiCaustic(p + driftA, t * 1.15) * 0.58
                    + uwVoronoiCaustic(p * 1.43 + driftB, -t * 0.95) * 0.52;
           float cB = uwVoronoiCaustic(p + driftA - disp, t * 1.15) * 0.58
                    + uwVoronoiCaustic(p * 1.43 + driftB - disp * 0.8, -t * 0.95) * 0.52;

           vec3 raw = max(vec3(cR, cG, cB), vec3(0.0001));
           return pow(clamp(raw, 0.0001, 1.5), vec3(2.35));
         }`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
          vec3 uwSun = uSunDir / max(length(uSunDir), 0.0001);
          float uwDepth = max(-vUwWorldPos.y, 0.0);
          float uwCamDist = length(vUwWorldPos - uCameraWorldPos);

          // 1. Physically based Beer-Lambert spectral RGB absorption (depth-attenuated sunlight)
          vec3 blExt = exp(-clamp(uwDepth, 0.0, 220.0) * uAbsorptionCoeff);
          // Preserve deep visibility floor so floodlights, bioluminescence & high-vis stay crisp
          vec3 blFloor = mix(vec3(0.11, 0.18, 0.28), vec3(0.36, 0.48, 0.58), uHighVisibility);
          vec3 blTint = max(blExt, blFloor);
          if (uEnableBeerLambert > 0.5) {
            outgoingLight *= mix(vec3(1.0), blTint, 0.72);
          }

          // 2. Dual-layer counter-scrolling Voronoi cellular caustics with RGB chromatic dispersion
          if (uEnableCaustics > 0.5 && uCausticStrength > 0.001) {
            float upFacing = smoothstep(0.05, 0.85, dot(uwN, uwSun));
            float depthFade = (1.0 - smoothstep(8.0, 145.0, uwDepth));
            float distFade = 1.0 - smoothstep(95.0, 260.0, uwCamDist);
            float cMask = upFacing * depthFade * distFade * uCausticStrength * uUwCausticIntensity;
            if (cMask > 0.001) {
              // Skew projection along sun ray so caustics sweep realistically across slopes
              vec2 sunProj = vUwWorldPos.xz - uwSun.xz * (vUwWorldPos.y / max(uwSun.y, 0.25)) * 0.35;
              vec3 cRgb = uwDualVoronoiChromatic(sunProj * uUwCausticScale, uTime);
              vec3 causticLight = cRgb * uSunColor * mix(vec3(0.55, 0.88, 0.96), blExt, 0.45);
              outgoingLight += causticLight * min(cMask, 0.65) * (0.20 + 0.42 * diffuseColor.rgb);
            }
          }

          // 3. Subtle abyssal hydrothermal & vent mineral glow in deep trenches
          float trenchMask = smoothstep(370.0, 520.0, uwDepth);
          if (trenchMask > 0.01) {
            float fissure = smoothstep(0.65, 0.92, sin(vUwWorldPos.x * 0.19) * cos(vUwWorldPos.z * 0.21));
            outgoingLight += vec3(0.85, 0.28, 0.06) * fissure * trenchMask * 0.16;
          }

          // 4. Camera-distance water scattering (keep near-field < 12m crystal-clear so PBR micro-texture pops)
          if (uEnableBeerLambert > 0.5 && uUwReceiveScatter > 0.5) {
            float effDensity = uFogDensity * mix(1.0, 0.55, uHighVisibility);
            float scatterDist = max(0.0, uwCamDist - 12.0);
            float scatterT = 1.0 - exp(-clamp(scatterDist * effDensity, 0.0, 6.0));
            vec3 scatterCol = mix(uWaterColor * 0.58, uFogColor, clamp(scatterDist / 120.0, 0.25, 1.0));
            outgoingLight = mix(outgoingLight, scatterCol, clamp(scatterT * 0.52, 0.0, 0.68));
          }

          // 5. Radial 3D SDF Active Sonar Scan Ring + Bathymetric Contour Gridlines
          if (uEnableSonarWave > 0.5) {
            float sonarDist = length(vUwWorldPos - uSonarOrigin);
            float ringWidth = mix(7.5, 18.0, clamp(uSonarRadius / max(uSonarMaxRadius, 1.0), 0.0, 1.0));
            float delta = sonarDist - uSonarRadius;

            // Crisp leading ping wave + decaying wake behind the wave front
            float leadRing = exp(-clamp((delta * delta) / max(ringWidth * ringWidth * 0.22, 0.5), 0.0, 28.0));
            float trailBand = smoothstep(uSonarRadius, max(0.0, uSonarRadius - 85.0), sonarDist)
                            * step(sonarDist, uSonarRadius + 2.5);

            // Topographic elevation contour lines every 4m + subtle world 16m sonar grid
            float elevFrac = abs(fract(vUwWorldPos.y * 0.25 + 0.5) - 0.5);
            float contourLine = 1.0 - smoothstep(0.018, 0.075, elevFrac);

            vec2 gridCell = abs(fract(vUwWorldPos.xz * 0.0625 + 0.5) - 0.5);
            float gridLine = 1.0 - smoothstep(0.015, 0.055, min(gridCell.x, gridCell.y));

            float slopeEdge = 1.0 - clamp(uwN.y, 0.0, 1.0);
            float pulseEnergy = uSonarAlpha * (
              leadRing * (1.25 + slopeEdge * 0.85) +
              trailBand * (contourLine * 0.85 + gridLine * 0.35 + slopeEdge * 0.22)
            );

            // High-Visibility accessibility mode keeps gentle persistent bathymetric contours in dark abyss
            float hiVisContours = uHighVisibility * smoothstep(140.0, 320.0, uwDepth)
              * (1.0 - smoothstep(40.0, 195.0, uwCamDist))
              * (contourLine * 0.36 + slopeEdge * 0.16);

            float totalSonar = (pulseEnergy + hiVisContours) * uUwSonarBoost;
            outgoingLight += uSonarColor * clamp(totalSonar, 0.0, 0.85);
          }

          // Final NaN/firefly clamp before HDR bloom
          outgoingLight = clamp(max(outgoingLight, vec3(0.0)), vec3(0.0), vec3(18.0));
        }
        #include <opaque_fragment>`
      );
  };

  material.needsUpdate = true;
  return material;
}

/**
 * Convenience helper to apply the underwater shader to every MeshStandardMaterial /
 * MeshPhysicalMaterial inside a loaded GLB prop or scene subgroup.
 */
export function applyUnderwaterObjectShader(rootOrMaterial, sharedUniforms, options = {}) {
  const opts = { isSeabedTerrain: false, causticIntensity: 0.58, sonarBoost: 1.15, ...options };
  if (!rootOrMaterial) return;
  if (rootOrMaterial.isMaterial) {
    applyUnderwaterSeabedShader(rootOrMaterial, sharedUniforms, opts);
    return;
  }
  if (typeof rootOrMaterial.traverse === 'function') {
    rootOrMaterial.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => applyUnderwaterSeabedShader(m, sharedUniforms, opts));
      } else {
        applyUnderwaterSeabedShader(obj.material, sharedUniforms, opts);
      }
    });
  }
}

/**
 * Interpolates underwater atmosphere, Beer-Lambert lighting, fog, and shared shader uniforms
 * smoothly across all 5 depth biomes + 3 lighting moods + High-Visibility accessibility mode.
 */
export function updateUnderwaterAtmosphere(
  scene,
  renderer,
  sharedUniforms,
  cameraWorldPos,
  timeSec = 0,
  moodPresetIndex = 0,
  highVisibilityMode = false,
  lights = null
) {
  const camX = Array.isArray(cameraWorldPos) ? cameraWorldPos[0] : (cameraWorldPos?.x ?? 0);
  const camY = Array.isArray(cameraWorldPos) ? cameraWorldPos[1] : (cameraWorldPos?.y ?? -18);
  const camZ = Array.isArray(cameraWorldPos) ? cameraWorldPos[2] : (cameraWorldPos?.z ?? 0);
  const depthM = Math.max(0, -camY);

  const safeMoodIdx = ((Number(moodPresetIndex) || 0) % UNDERWATER_MOOD_PRESETS.length + UNDERWATER_MOOD_PRESETS.length) % UNDERWATER_MOOD_PRESETS.length;
  const mood = UNDERWATER_MOOD_PRESETS[safeMoodIdx];

  // Continuous multi-stop interpolation across the 5 depth biomes
  let lower = DEPTH_STOPS[0];
  let upper = DEPTH_STOPS[DEPTH_STOPS.length - 1];
  for (let i = 0; i < DEPTH_STOPS.length - 1; i++) {
    if (depthM >= DEPTH_STOPS[i].depth && depthM <= DEPTH_STOPS[i + 1].depth) {
      lower = DEPTH_STOPS[i];
      upper = DEPTH_STOPS[i + 1];
      break;
    }
  }
  if (depthM >= DEPTH_STOPS[DEPTH_STOPS.length - 1].depth) {
    lower = DEPTH_STOPS[DEPTH_STOPS.length - 1];
    upper = lower;
  }

  const span = Math.max(1e-4, upper.depth - lower.depth);
  const t = lower === upper ? 0 : THREE.MathUtils.clamp((depthM - lower.depth) / span, 0, 1);

  _tmpWater.copy(lower.water).lerp(upper.water, t);
  _tmpFog.copy(lower.fog).lerp(upper.fog, t);

  // Apply mood preset color script influence (strongest in upper/mid waters, nuanced in abyss)
  const moodBlend = THREE.MathUtils.lerp(0.32, 0.14, THREE.MathUtils.clamp(depthM / 420, 0, 1));
  _tmpMoodTint.set(mood.waterTint);
  _tmpWater.lerp(_tmpMoodTint, moodBlend);
  _tmpMoodTint.set(mood.fogTint);
  _tmpFog.lerp(_tmpMoodTint, moodBlend);

  let fogDensity = THREE.MathUtils.lerp(lower.fogDensity, upper.fogDensity, t);
  let causticStrength = THREE.MathUtils.lerp(lower.caustic, upper.caustic, t) * mood.causticMult;
  let ambientLevel = THREE.MathUtils.lerp(lower.ambient, upper.ambient, t) * mood.hemiSkyMult;
  let sunFactor = THREE.MathUtils.lerp(lower.sunFactor, upper.sunFactor, t) * mood.sunIntensityMult;
  let biolumIntensity = THREE.MathUtils.lerp(lower.biolum, upper.biolum, t) * mood.biolumBoost;

  const hiVis = Boolean(highVisibilityMode);
  if (hiVis) {
    // Thalassophobia Relief / High-Visibility: lift abyssal blackness & open viewing range
    _tmpWater.lerp(new THREE.Color('#134e6f'), 0.34);
    _tmpFog.lerp(new THREE.Color('#0f3b57'), 0.38);
    fogDensity *= 0.56;
    ambientLevel = Math.max(ambientLevel * 1.45, 0.62);
    sunFactor = Math.max(sunFactor * 1.35, 0.34);
    biolumIntensity = Math.max(biolumIntensity, 0.65);
  }

  // Update shared shader uniforms
  if (sharedUniforms) {
    sharedUniforms.uTime.value = timeSec;
    sharedUniforms.uCameraWorldPos.value.set(camX, camY, camZ);
    _tmpSunDir.set(mood.sunDir[0], mood.sunDir[1], mood.sunDir[2]).normalize();
    sharedUniforms.uSunDir.value.copy(_tmpSunDir);
    sharedUniforms.uSunColor.value.set(mood.sunColor);
    sharedUniforms.uWaterColor.value.copy(_tmpWater);
    sharedUniforms.uFogColor.value.copy(_tmpFog);
    sharedUniforms.uFogDensity.value = fogDensity;
    sharedUniforms.uCausticStrength.value = THREE.MathUtils.clamp(causticStrength, 0, 1.5);
    sharedUniforms.uBiolumIntensity.value = THREE.MathUtils.clamp(biolumIntensity, 0, 2.5);
    sharedUniforms.uHighVisibility.value = hiVis ? 1.0 : 0.0;
  }

  // Sync Three.js scene fog, background, and renderer exposure
  if (scene) {
    if (!scene.fog || !scene.fog.isFogExp2) {
      scene.fog = new THREE.FogExp2(_tmpFog.getHex(), fogDensity);
    } else {
      scene.fog.color.copy(_tmpFog);
      scene.fog.density = fogDensity;
    }
    if (!scene.background || !scene.background.isColor) {
      scene.background = _tmpFog.clone();
    } else {
      scene.background.copy(_tmpFog);
    }
    scene.environmentIntensity = THREE.MathUtils.clamp(0.28 + ambientLevel * 0.78, 0.22, 1.25);
  }

  if (renderer) {
    renderer.toneMappingExposure = mood.exposure * (hiVis ? 1.12 : 1.0);
  }

  // Sync directional sun, hemisphere fill, and radiosity bounce lights if supplied
  if (lights) {
    // Beer-Lambert color-attenuated sun light at current camera depth
    const rExt = Math.exp(-Math.min(depthM, 180) * 0.045);
    const gExt = Math.exp(-Math.min(depthM, 180) * 0.014);
    const bExt = Math.exp(-Math.min(depthM, 180) * 0.0055);
    _tmpSunCol.set(mood.sunColor);
    _tmpSunCol.r *= Math.max(rExt, hiVis ? 0.35 : 0.14);
    _tmpSunCol.g *= Math.max(gExt, hiVis ? 0.55 : 0.32);
    _tmpSunCol.b *= Math.max(bExt, hiVis ? 0.72 : 0.48);

    if (lights.sunLight) {
      lights.sunLight.color.copy(_tmpSunCol);
      lights.sunLight.intensity = THREE.MathUtils.clamp(3.8 * sunFactor, hiVis ? 0.65 : 0.16, 4.6);
      lights.sunLight.position.copy(_tmpSunDir).multiplyScalar(115);
    }
    if (lights.hemiLight) {
      _tmpHemiSky.copy(_tmpWater).multiplyScalar(1.25);
      _tmpHemiGround.copy(_tmpFog).multiplyScalar(0.58);
      lights.hemiLight.color.copy(_tmpHemiSky);
      lights.hemiLight.groundColor.copy(_tmpHemiGround);
      lights.hemiLight.intensity = THREE.MathUtils.clamp(1.15 * ambientLevel, hiVis ? 0.58 : 0.18, 1.45);
    }
    if (lights.bounceLight) {
      lights.bounceLight.color.copy(_tmpWater);
      lights.bounceLight.intensity = THREE.MathUtils.clamp(0.75 * ambientLevel, 0.08, 1.1);
    }
  }

  const activeBiome = getBiomeForDepth(depthM);
  return {
    depthM: +depthM.toFixed(1),
    biomeId: activeBiome.id,
    biomeLabel: activeBiome.label,
    moodIndex: safeMoodIdx,
    moodId: mood.id,
    moodLabel: mood.label,
    causticStrength: +causticStrength.toFixed(3),
    fogDensity: +fogDensity.toFixed(5),
    biolumIntensity: +biolumIntensity.toFixed(3),
    highVisibilityMode: hiVis,
  };
}
