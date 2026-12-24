// Ironreef: Physically Based Underwater Atmosphere, Beer-Lambert Absorption,
// Multi-Biome Triplanar Seabed Splatting, Organic Sand-Skirt Grounding,
// GPU Reactive Foliage & Sightline Dither, Domain-Warped Chromatic Voronoi Caustics,
// Mie Forward Sun-Scattering, and Radial 3D SDF Active Sonar Shader.
// Strictly NaN-guarded GLSL (paired with NaNSanitizerShader & enableSAO: false).

import * as THREE from 'three';
import { BIOMES, getBiomeForDepth } from '../sim/constants.mjs';
import { getSharedCausticLutTexture } from './caustic_lut.mjs';

export const UNDERWATER_MOOD_PRESETS = Object.freeze([
  {
    id: 'tropical_high_noon',
    label: 'Tropical High Noon',
    sunDir: [0.54, 0.74, 0.40],
    sunColor: '#fff3d6',
    sunIntensityMult: 1.22,
    waterTint: '#0e9fb0',
    fogTint: '#0a6578',
    hemiSkyMult: 0.94,
    causticMult: 1.08,
    biolumBoost: 0.95,
    exposure: 1.04,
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
    water: new THREE.Color('#12a6b8'),
    fog: new THREE.Color('#0c7288'),
    fogDensity: 0.0036,
    caustic: 1.0,
    ambient: 0.96,
    sunFactor: 1.0,
    biolum: 0.08,
  },
  {
    depth: 80,
    biomeId: 'kelp_forest',
    water: new THREE.Color(BIOMES.kelp_forest.waterColorHex), // #0B6E69
    fog: new THREE.Color(BIOMES.kelp_forest.fogColorHex),     // #084D4E
    fogDensity: 0.0072,
    caustic: 0.56,
    ambient: 0.58,
    sunFactor: 0.45,
    biolum: 0.24,
  },
  {
    depth: 180,
    biomeId: 'sunken_wreck',
    water: new THREE.Color('#061528'),
    fog: new THREE.Color('#040d1b'),
    fogDensity: 0.0096,
    caustic: 0.08,
    ambient: 0.24,
    sunFactor: 0.12,
    biolum: 0.58,
  },
  {
    depth: 320,
    biomeId: 'basalt_canyon',
    water: new THREE.Color('#030a16'),
    fog: new THREE.Color('#02060d'),
    fogDensity: 0.0120,
    caustic: 0.0,
    ambient: 0.045,
    sunFactor: 0.01,
    biolum: 1.15,
  },
  {
    depth: 600,
    biomeId: 'abyssal_trench',
    water: new THREE.Color('#01050c'),
    fog: new THREE.Color('#010308'),
    fogDensity: 0.0145,
    caustic: 0.0,
    ambient: 0.012,
    sunFactor: 0.0,
    biolum: 1.85,
  },
  {
    depth: 1850,
    biomeId: 'hadal_void',
    water: new THREE.Color('#01040a'),
    fog: new THREE.Color('#010308'),
    fogDensity: 0.0145,
    caustic: 0.0,
    ambient: 0.012,
    sunFactor: 0.0,
    biolum: 1.85,
  },
]);

const _caveBlackWater = new THREE.Color('#01040a');
const _caveBlackFog = new THREE.Color('#010308');

const _tmpWater = new THREE.Color();
const _tmpFog = new THREE.Color();
const _tmpMoodTint = new THREE.Color();
const _tmpSunCol = new THREE.Color();
const _tmpHemiSky = new THREE.Color();
const _tmpHemiGround = new THREE.Color();
const _tmpSunDir = new THREE.Vector3();
const _hiVisWaterTint = new THREE.Color('#134e6f');
const _hiVisFogTint = new THREE.Color('#0f3b57');

// Shared strictly NaN-safe GLSL noise, domain-warped Voronoi caustics, triplanar, and Bayer helpers
const GLSL_UW_COMMON_HELPERS = /* glsl */ `
  vec2 uwHash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float uwHash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float uwValueNoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = uwHash21(i);
    float b = uwHash21(i + vec2(1.0, 0.0));
    float c = uwHash21(i + vec2(0.0, 1.0));
    float d = uwHash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // Multi-scale organic wave domain warping so caustics read crisp and watery (never blocky)
  vec2 uwWaveWarp(vec2 p, float t) {
    vec2 w1 = vec2(
      sin(p.y * 1.32 + t * 0.88) + cos(p.x * 0.82 - t * 0.64),
      cos(p.x * 1.24 - t * 0.78) + sin(p.y * 0.94 + t * 0.72)
    ) * 0.25;
    vec2 q = p + w1;
    vec2 w2 = vec2(
      sin(q.x * 2.35 - q.y * 1.85 + t * 1.38),
      cos(q.y * 2.25 + q.x * 1.78 - t * 1.26)
    ) * 0.11;
    return p + w1 + w2;
  }

  // Fast tileable Voronoi-ridge LUT sampler (3 chromatic taps instead of 54 nested loop iterations!)
  vec3 uwDualVoronoiChromatic(vec2 p, float t) {
    vec2 wpA = uwWaveWarp(p * 0.145 + vec2(t * 0.026, t * 0.019), t);
    vec2 wpB = uwWaveWarp(p * 0.212 + vec2(-t * 0.021, t * 0.030), -t * 0.85);
    vec2 disp = vec2(0.0022, -0.0017);

    float cR = texture2D(uCausticLut, wpA + disp).r * 0.56
             + texture2D(uCausticLut, wpB + disp * 0.85).g * 0.52;
    float cG = texture2D(uCausticLut, wpA).r * 0.56
             + texture2D(uCausticLut, wpB).g * 0.52;
    float cB = texture2D(uCausticLut, wpA - disp).r * 0.56
             + texture2D(uCausticLut, wpB - disp * 0.85).g * 0.52;

    vec3 raw = max(vec3(cR, cG, cB), vec3(0.0001));
    return pow(max(vec3(0.0001), clamp(raw, 0.0001, 1.6)), vec3(1.58));
  }

  vec3 uwBiomeSedimentColor(float depthM) {
    vec3 coralSand = vec3(0.54, 0.51, 0.42);
    vec3 kelpRock = vec3(0.22, 0.34, 0.28);
    vec3 wreckSilt = vec3(0.22, 0.26, 0.30);
    vec3 basaltSilt = vec3(0.13, 0.16, 0.21);
    vec3 obsidianAsh = vec3(0.08, 0.09, 0.12);
    vec3 c = mix(coralSand, kelpRock, smoothstep(28.0, 68.0, depthM));
    c = mix(c, wreckSilt, smoothstep(110.0, 175.0, depthM));
    c = mix(c, basaltSilt, smoothstep(200.0, 290.0, depthM));
    c = mix(c, obsidianAsh, smoothstep(330.0, 430.0, depthM));
    return c;
  }
`;

const GLSL_UW_TRIPLANAR_HELPERS = /* glsl */ `
  mat2 uwRot37() {
    return mat2(0.7986, -0.6018, 0.6018, 0.7986);
  }

  vec3 uwSampleRotatedOctave2D(sampler2D tex, vec2 p, float baseScale, float worldNoise) {
    vec2 uvA = p * baseScale;
    vec2 uvB = (uwRot37() * p) * (baseScale * 0.37);
    vec3 colA = texture2D(tex, uvA).rgb;
    vec3 colB = texture2D(tex, uvB).rgb;
    float mixW = clamp(0.32 + 0.34 * smoothstep(0.22, 0.78, worldNoise), 0.18, 0.68);
    float crevice = mix(0.84, 1.06, smoothstep(0.18, 0.72, worldNoise));
    return clamp((mix(colA, colB, mixW) + (colA - colB) * 0.24) * crevice, vec3(0.02), vec3(1.5));
  }

  vec3 uwTriplanarBlend(vec3 n) {
    vec3 w = max(abs(n) - 0.15, vec3(0.0001));
    w = pow(max(w, vec3(0.0001)), vec3(4.0));
    return w / max(w.x + w.y + w.z, 0.0001);
  }

  vec3 uwSampleTriplanar(sampler2D tex, vec3 wp, vec3 triW, float scale) {
    vec3 cx = texture2D(tex, wp.zy * scale).rgb;
    vec3 cy = texture2D(tex, wp.xz * scale).rgb;
    vec3 cz = texture2D(tex, wp.xy * scale).rgb;
    return cx * triW.x + cy * triW.y + cz * triW.z;
  }

  vec3 uwSampleTriplanarStochastic(sampler2D tex, vec3 wp, vec3 triW, float scale, float worldNoise) {
    mat2 rot = uwRot37();
    vec3 primary = uwSampleTriplanar(tex, wp, triW, scale);
    float s2 = scale * 0.37;
    vec3 cx2 = texture2D(tex, (rot * wp.zy) * s2).rgb;
    vec3 cy2 = texture2D(tex, (rot * wp.xz) * s2).rgb;
    vec3 cz2 = texture2D(tex, (rot * wp.xy) * s2).rgb;
    vec3 octave = cx2 * triW.x + cy2 * triW.y + cz2 * triW.z;
    float mixW = clamp(0.30 + 0.34 * smoothstep(0.24, 0.78, worldNoise), 0.18, 0.66);
    float crevice = mix(0.84, 1.05, smoothstep(0.20, 0.76, worldNoise));
    return clamp((mix(primary, octave, mixW) + (primary - octave) * 0.22) * crevice, vec3(0.02), vec3(1.5));
  }

  vec3 uwSampleTriplanarNormalDelta(sampler2D tex, vec3 wp, vec3 triW, float scale) {
    vec2 tnx = texture2D(tex, wp.zy * scale).xy * 2.0 - 1.0;
    vec2 tny = texture2D(tex, wp.xz * scale).xy * 2.0 - 1.0;
    vec2 tnz = texture2D(tex, wp.xy * scale).xy * 2.0 - 1.0;
    vec3 dx = vec3(0.0, tnx.y, tnx.x);
    vec3 dy = vec3(tny.x, 0.0, tny.y);
    vec3 dz = vec3(tnz.x, tnz.y, 0.0);
    return dx * triW.x + dy * triW.y + dz * triW.z;
  }
`;

// Jorge Jimenez Interleaved Gradient Noise (replaces coarse 4x4 Bayer checkerboard on foliage sightline fades)
const GLSL_UW_IGN_HELPER = /* glsl */ `
  float uwInterleavedGradientNoise(vec2 pos) {
    return fract(52.9829189 * fract(dot(pos, vec2(0.06711056, 0.00583715))));
  }
`;

function asLiveUniformRef(ref, fallbackValue = null) {
  if (ref && typeof ref === 'object' && 'value' in ref) {
    return ref;
  }
  return { value: ref !== undefined ? ref : fallbackValue };
}

function bindSharedUnderwaterUniforms(shader, sharedUniforms) {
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
  shader.uniforms.uCausticLut = sharedUniforms.uCausticLut || { value: getSharedCausticLutTexture() };
  shader.uniforms.uFocusMechWorldPos = sharedUniforms.uFocusMechWorldPos;
  shader.uniforms.uFocusMechVelocity = sharedUniforms.uFocusMechVelocity;
  shader.uniforms.uEnableSightlineFade = sharedUniforms.uEnableSightlineFade;
  shader.uniforms.uBiolumPulse = sharedUniforms.uBiolumPulse || { value: 0.0 };
  shader.uniforms.uBiolumOrigin = sharedUniforms.uBiolumOrigin || { value: new THREE.Vector3(0, -24, 0) };
  shader.uniforms.uBiolumPulseColor = sharedUniforms.uBiolumPulseColor || { value: new THREE.Color('#22D3EE') };
  shader.uniforms.uFogRelief = sharedUniforms.uFogRelief || { value: 0.0 };
  shader.uniforms.uCaveDarkness = sharedUniforms.uCaveDarkness || { value: 0.0 };
}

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
 * world landmarks, kelp forests, reactive foliage, and underwater VFX systems.
 */
export function createUnderwaterUniforms({ searchStr = null } = {}) {
  const ab = parseABDisableFlags(searchStr);

  const uniforms = {
    uTime: { value: 0.0 },
    uCameraWorldPos: { value: new THREE.Vector3(0, -18, 0) },
    uPlayerWorldPos: { value: new THREE.Vector3(14, -22, 0) },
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
    // Focus player mech world-space state for GPU foliage wake bending & sightline capsule fade
    uFocusMechWorldPos: { value: new THREE.Vector3(0, -18, 0) },
    uFocusMechVelocity: { value: new THREE.Vector3(0, 0, 0) },
    uEnableSightlineFade: { value: 1.0 },
    // Accessibility & A/B effect switches
    uHighVisibility: { value: 0.0 },
    uFogRelief: { value: 0.0 },
    uCaveDarkness: { value: 0.0 },
    // v2.0 Reactive Bioluminescence wave state (sonar / parry / boost pulses)
    uBiolumPulse: { value: 0.0 },
    uBiolumOrigin: { value: new THREE.Vector3(0, -24, 0) },
    uBiolumPulseColor: { value: new THREE.Color('#22D3EE') },
    uEnableCaustics: { value: ab.caustics ? 1.0 : 0.0 },
    uEnableBeerLambert: { value: ab.beer_lambert ? 1.0 : 0.0 },
    uEnableGodRays: { value: ab.god_rays ? 1.0 : 0.0 },
    uEnableMarineSnow: { value: ab.marine_snow ? 1.0 : 0.0 },
    uEnableSonarWave: { value: ab.sonar_wave ? 1.0 : 0.0 },
    uCausticLut: { value: getSharedCausticLutTexture() },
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
    } else if (key === 'sightline_fade') {
      uniforms.uEnableSightlineFade.value = on ? 1.0 : 0.0;
    }
  };

  uniforms.setFocusMechState = (pos, vel = null) => {
    if (pos) {
      const px = Array.isArray(pos) ? pos[0] : pos.x;
      const py = Array.isArray(pos) ? pos[1] : pos.y;
      const pz = Array.isArray(pos) ? pos[2] : pos.z;
      if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)) {
        uniforms.uFocusMechWorldPos.value.set(px, py, pz);
      }
    }
    if (vel) {
      const vx = Array.isArray(vel) ? vel[0] : vel.x;
      const vy = Array.isArray(vel) ? vel[1] : vel.y;
      const vz = Array.isArray(vel) ? vel[2] : vel.z;
      if (Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz)) {
        uniforms.uFocusMechVelocity.value.set(vx, vy, vz);
      } else {
        uniforms.uFocusMechVelocity.value.set(0, 0, 0);
      }
    }
  };

  uniforms.triggerSonarPulse = (originWorldPos, maxRadiusM = 420.0, durationSec = 3.2) => {
    if (Array.isArray(originWorldPos)) {
      const ox = Number.isFinite(originWorldPos[0]) ? originWorldPos[0] : 0;
      const oy = Number.isFinite(originWorldPos[1]) ? originWorldPos[1] : 0;
      const oz = Number.isFinite(originWorldPos[2]) ? originWorldPos[2] : 0;
      uniforms.uSonarOrigin.value.set(ox, oy, oz);
    } else if (originWorldPos && typeof originWorldPos.x === 'number') {
      const ox = Number.isFinite(originWorldPos.x) ? originWorldPos.x : 0;
      const oy = Number.isFinite(originWorldPos.y) ? originWorldPos.y : 0;
      const oz = Number.isFinite(originWorldPos.z) ? originWorldPos.z : 0;
      uniforms.uSonarOrigin.value.set(ox, oy, oz);
    }
    sonarActive = true;
    sonarAge = 0;
    sonarDuration = Math.max(0.6, Number.isFinite(durationSec) ? durationSec : 3.2);
    sonarMaxR = Math.max(40.0, Number.isFinite(maxRadiusM) ? maxRadiusM : 420.0);
    uniforms.uSonarMaxRadius.value = sonarMaxR;
    uniforms.uSonarRadius.value = 1.0;
    uniforms.uSonarAlpha.value = 1.0;
  };

  uniforms.stepSonarPulse = (dt) => {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (!sonarActive) {
      if (uniforms.uSonarAlpha.value > 0.001) {
        uniforms.uSonarAlpha.value = Math.max(0.0, uniforms.uSonarAlpha.value - safeDt * 1.5);
      }
      return;
    }
    sonarAge += safeDt;
    const t = Math.min(1.0, sonarAge / Math.max(sonarDuration, 0.0001));
    // Ease-out expansion so nearby obstacles read crisply first, then sweeps to full 420m horizon
    const eased = 1.0 - Math.pow(Math.max(0.0, 1.0 - t), 1.85);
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
    const sx = Number.isFinite(ox) ? ox : 0;
    const sy = Number.isFinite(oy) ? oy : 0;
    const sz = Number.isFinite(oz) ? oz : 0;
    uniforms.uOriginOffset.value.set(sx, sy, sz);
  };

  uniforms.setFogRelief = (enabled) => {
    uniforms.uFogRelief.value = enabled ? 1.0 : 0.0;
  };

  uniforms.setCaveDarkness = (val) => {
    uniforms.uCaveDarkness.value = THREE.MathUtils.clamp(Number(val) || 0, 0, 1);
  };

  uniforms.triggerBiolumPulse = (originWorldPos, strength = 1.0, colorHex = '#22D3EE') => {
    if (Array.isArray(originWorldPos)) {
      const ox = Number.isFinite(originWorldPos[0]) ? originWorldPos[0] : 0;
      const oy = Number.isFinite(originWorldPos[1]) ? originWorldPos[1] : -24;
      const oz = Number.isFinite(originWorldPos[2]) ? originWorldPos[2] : 0;
      uniforms.uBiolumOrigin.value.set(ox, oy, oz);
    } else if (originWorldPos && typeof originWorldPos.x === 'number') {
      uniforms.uBiolumOrigin.value.set(
        Number.isFinite(originWorldPos.x) ? originWorldPos.x : 0,
        Number.isFinite(originWorldPos.y) ? originWorldPos.y : -24,
        Number.isFinite(originWorldPos.z) ? originWorldPos.z : 0
      );
    }
    uniforms.uBiolumPulse.value = Math.max(uniforms.uBiolumPulse.value, THREE.MathUtils.clamp(Number(strength) || 1.0, 0, 2.0));
    if (colorHex) uniforms.uBiolumPulseColor.value.set(colorHex);
  };

  return uniforms;
}

function _uwObjCacheKey() {
  const opts = this.userData?._irUwOpts;
  const prevCacheKey = opts?.prevCacheKey;
  let base = '';
  if (typeof prevCacheKey === 'function') {
    try { base = prevCacheKey.call(this) || ''; } catch (_) { base = ''; }
  }
  return `${base}_${opts?.cacheSuffix || 'ironreef_uw_v2_obj'}`;
}

function _uwObjOnBeforeCompile(shader, renderer) {
  const opts = this.userData?._irUwOpts;
  if (!opts) return;
  const { prevCompile, sharedUniforms, causticScale, causticIntensity, sonarBoost, receiveScatter, isSeabedTerrain, biomeTextures, hasSandSkirt, safeSkirtHeight } = opts;
  const material = this;
  if (typeof prevCompile === 'function') {
    prevCompile.call(this, shader, renderer);
  }

  bindSharedUnderwaterUniforms(shader, sharedUniforms);

  shader.uniforms.uUwCausticScale = { value: causticScale };
  shader.uniforms.uUwCausticIntensity = { value: causticIntensity };
  shader.uniforms.uUwSonarBoost = { value: sonarBoost };
  shader.uniforms.uUwReceiveScatter = { value: receiveScatter };

  if (isSeabedTerrain) {
    const bioTex = biomeTextures || material.userData?.biomeTextures || null;
    shader.uniforms.tKelpRockMap = asLiveUniformRef(bioTex?.tKelpRockMap, null);
    shader.uniforms.tKelpRockNormal = asLiveUniformRef(bioTex?.tKelpRockNormal, null);
    shader.uniforms.tBasaltMap = asLiveUniformRef(bioTex?.tBasaltMap, null);
    shader.uniforms.tBasaltNormal = asLiveUniformRef(bioTex?.tBasaltNormal, null);
    shader.uniforms.tObsidianMap = asLiveUniformRef(bioTex?.tObsidianMap, null);
    shader.uniforms.tObsidianNormal = asLiveUniformRef(bioTex?.tObsidianNormal, null);
    shader.uniforms.uBiomeTexReady = asLiveUniformRef(
      bioTex?.uBiomeTexReady,
      new THREE.Vector3(0, 0, 0)
    );
  } else if (hasSandSkirt) {
    shader.uniforms.uUwSandSkirtHeight = { value: safeSkirtHeight };
  }

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
       uniform vec3 uOriginOffset;
       varying vec3 vUwWorldPos;
       varying vec3 vUwWorldNormal;
       ${hasSandSkirt ? 'varying float vUwLocalY;' : ''}`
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
       ${hasSandSkirt ? 'vUwLocalY = transformed.y;' : ''}
       vec3 uwNrmObj = objectNormal;
       #ifdef USE_INSTANCING
         uwNrmObj = mat3(instanceMatrix) * uwNrmObj;
       #endif
       vec3 uwNrmWorld = mat3(modelMatrix) * uwNrmObj;
         float uwNrmLen = max(length(uwNrmWorld), 0.0001);
         vUwWorldNormal = uwNrmWorld / uwNrmLen;`
      );

    const terrainUniformDecl = isSeabedTerrain
      ? /* glsl */ `
         uniform sampler2D tKelpRockMap;
         uniform sampler2D tKelpRockNormal;
         uniform sampler2D tBasaltMap;
         uniform sampler2D tBasaltNormal;
         uniform sampler2D tObsidianMap;
         uniform sampler2D tObsidianNormal;
         uniform vec3 uBiomeTexReady;
         ${GLSL_UW_TRIPLANAR_HELPERS}
        `
      : '';

    const skirtUniformDecl = hasSandSkirt
      ? /* glsl */ `
         uniform float uUwSandSkirtHeight;
         varying float vUwLocalY;
        `
      : '';

    shader.fragmentShader = shader.fragmentShader.replace(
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
       uniform float uFogRelief;
       uniform float uCaveDarkness;
       uniform float uBiolumPulse;
       uniform vec3 uBiolumOrigin;
       uniform vec3 uBiolumPulseColor;
       uniform float uEnableCaustics;
       uniform float uEnableBeerLambert;
       uniform float uEnableSonarWave;
       uniform sampler2D uCausticLut;
       uniform float uUwCausticScale;
       uniform float uUwCausticIntensity;
       uniform float uUwSonarBoost;
       uniform float uUwReceiveScatter;
       ${terrainUniformDecl}
       ${skirtUniformDecl}

       varying vec3 vUwWorldPos;
       varying vec3 vUwWorldNormal;
       ${GLSL_UW_COMMON_HELPERS}`
    );

    if (isSeabedTerrain) {
      // Multi-biome dual-scale & 3-axis world-space triplanar seabed splatting
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
             float uwDepth = max(-vUwWorldPos.y, 0.0);
             // Wrap to 256m tile lattice so world-space UVs stay Float32-crisp past 50km
             vec3 uwWrap = mod(vUwWorldPos, 256.0);
             float uwMacroN = uwValueNoise2(vUwWorldPos.xz * 0.024);
             float uwMicroN = uwValueNoise2(vUwWorldPos.xz * 0.11);
             float biomeJitter = (uwMacroN - 0.5) * 18.0 + (uwMicroN - 0.5) * 6.0;

             // 1. Coral sand stochastic rotated dual-octave sampling (rich golden-teal troughs vs sunlit crests!)
             #ifdef USE_MAP
               vec3 sandDual = uwSampleRotatedOctave2D(map, uwWrap.xz, 0.375, uwMacroN * 0.72 + uwMicroN * 0.28);
               vec3 vColTint = vec3(1.0);
               #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
                 vColTint = vColor.rgb;
               #endif
               float sandTrough = smoothstep(0.24, 0.78, uwMacroN * 0.65 + uwMicroN * 0.35);
               vec3 sandChroma = mix(vec3(0.56, 0.72, 0.76), vec3(0.94, 0.88, 0.74), sandTrough);
               diffuseColor.rgb = sandDual * diffuse * vColTint * sandChroma * (0.78 + 0.24 * uwMacroN);
             #endif

             // 2. Geological biome splat weights (height-lerped cliff rock stratification slope > 22 deg)
             float slope = 1.0 - abs(uwN.y);
             float cliffMask = smoothstep(0.075, 0.38, slope);
             float strataBand = 0.88 + 0.12 * sin(uwWrap.y * 1.45 + uwMacroN * 4.2);
             float creviceAO = mix(1.0, 0.78 + 0.22 * uwMicroN, cliffMask);
             float kelpWeight = smoothstep(28.0, 62.0, uwDepth + biomeJitter)
                              * (1.0 - smoothstep(125.0, 165.0, uwDepth + biomeJitter));
             float basaltDepthW = smoothstep(155.0, 210.0, uwDepth + biomeJitter)
                                * (1.0 - smoothstep(335.0, 380.0, uwDepth + biomeJitter));
             float basaltWeight = clamp(max(cliffMask, basaltDepthW), 0.0, 1.0);
             float obsidianWeight = smoothstep(310.0, 375.0, uwDepth + biomeJitter);
             float macroShade = (0.86 + 0.26 * uwMacroN) * strataBand * creviceAO;

             // Blend kelp_rock across mid-depths (28..165m) with rotated 37-deg 0.37x octave
             if (uBiomeTexReady.x > 0.5 && kelpWeight > 0.001) {
               vec3 kelpCol = uwSampleRotatedOctave2D(tKelpRockMap, uwWrap.xz, 0.25, uwMacroN * 0.68 + uwMicroN * 0.32) * macroShade;
               diffuseColor.rgb = mix(diffuseColor.rgb, kelpCol, clamp(kelpWeight * 0.88, 0.0, 1.0));
             }

             // Project basalt_cliff & vent_obsidian via triplanar ONLY when active (zero wasted noise on shallow coral sand!)
             if (basaltWeight > 0.001 || obsidianWeight > 0.001) {
               vec3 triW = uwTriplanarBlend(uwN);
               if (basaltWeight > 0.001) {
                 vec3 basaltCol;
                 if (uBiomeTexReady.y > 0.5) {
                   basaltCol = uwSampleTriplanarStochastic(tBasaltMap, uwWrap, triW, 0.1875, uwMacroN) * macroShade;
                 } else {
                   vec2 wallUv = abs(uwN.x) > abs(uwN.z) ? uwWrap.zy : uwWrap.xy;
                   float pr = uwValueNoise2(wallUv * 0.18) * 0.65 + uwValueNoise2(wallUv * 0.62 + vec2(3.7, 1.9)) * 0.35;
                   basaltCol = mix(vec3(0.06, 0.085, 0.115), vec3(0.16, 0.19, 0.23), pr) * macroShade;
                 }
                 diffuseColor.rgb = mix(diffuseColor.rgb, basaltCol, clamp(basaltWeight, 0.0, 1.0));
               }
               if (obsidianWeight > 0.001) {
                 vec3 obsCol;
                 if (uBiomeTexReady.z > 0.5) {
                   obsCol = uwSampleTriplanarStochastic(tObsidianMap, uwWrap, triW, 0.1875, uwMacroN) * macroShade;
                 } else {
                   vec2 wallUv = abs(uwN.x) > abs(uwN.z) ? uwWrap.zy : uwWrap.xy;
                   float pr = uwValueNoise2(wallUv * 0.18) * 0.65 + uwValueNoise2(wallUv * 0.62 + vec2(3.7, 1.9)) * 0.35;
                   obsCol = mix(vec3(0.04, 0.055, 0.08), vec3(0.11, 0.14, 0.18), pr) * macroShade;
                 }
                 diffuseColor.rgb = mix(diffuseColor.rgb, obsCol, clamp(obsidianWeight, 0.0, 1.0));
               }
             }
           }`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             float visRel = clamp(max(uHighVisibility, uFogRelief), 0.0, 1.0);
             float uwD = max(-vUwWorldPos.y, 0.0);
             vec3 ambExt = exp(-clamp(uwD, 0.0, 260.0) * uAbsorptionCoeff);
             vec3 ambFloor = mix(vec3(0.010, 0.016, 0.028), vec3(0.36, 0.48, 0.58), visRel);
             vec3 ambTint = max(ambExt, ambFloor);
             float caveMask = mix(1.0, 0.015, clamp(uCaveDarkness, 0.0, 1.0) * (1.0 - visRel));
             reflectedLight.indirectDiffuse *= ambTint * caveMask;
             reflectedLight.indirectSpecular *= ambTint * caveMask;
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
             float uwDepth = max(-vUwWorldPos.y, 0.0);
             vec3 uwWrap = mod(vUwWorldPos, 256.0);
             float slope = 1.0 - abs(uwN.y);
             float cliffMask = smoothstep(0.075, 0.38, slope);
             float kelpWeight = smoothstep(28.0, 62.0, uwDepth) * (1.0 - smoothstep(125.0, 165.0, uwDepth));
             float basaltDepthW = smoothstep(155.0, 210.0, uwDepth) * (1.0 - smoothstep(335.0, 380.0, uwDepth));
             float basaltWeight = clamp(max(cliffMask, basaltDepthW), 0.0, 1.0);
             float obsidianWeight = smoothstep(310.0, 375.0, uwDepth);
             // Strip stretched planar vMapUv sand normal perturbation on steep cliffs & deep volcanic trenches!
             normal = normalize(mix(normal, nonPerturbedNormal, clamp(max(cliffMask, obsidianWeight), 0.0, 1.0)));

             vec3 worldNDelta = vec3(0.0);
             #ifdef USE_NORMALMAP
               float shallowSandW = 1.0 - clamp(kelpWeight + basaltWeight + obsidianWeight, 0.0, 1.0);
               if (shallowSandW > 0.05) {
                 vec2 sn = texture2D(normalMap, uwWrap.xz * 0.375).xy * 2.0 - 1.0;
                 worldNDelta += vec3(sn.x, 0.0, sn.y) * shallowSandW * 0.68;
               }
             #endif
             if (uBiomeTexReady.x > 0.5 && kelpWeight > 0.01) {
               vec2 kn = texture2D(tKelpRockNormal, uwWrap.xz * 0.25).xy * 2.0 - 1.0;
               worldNDelta += vec3(kn.x, 0.0, kn.y) * kelpWeight * 0.55;
             }
             vec3 triW = uwTriplanarBlend(uwN);
             if (uBiomeTexReady.y > 0.5 && basaltWeight > 0.01) {
               worldNDelta += uwSampleTriplanarNormalDelta(tBasaltNormal, uwWrap, triW, 0.1875) * basaltWeight * 0.72;
             }
             if (uBiomeTexReady.z > 0.5 && obsidianWeight > 0.01) {
               worldNDelta += uwSampleTriplanarNormalDelta(tObsidianNormal, uwWrap, triW, 0.1875) * obsidianWeight * 0.68;
             }
             // Near-field rotated dual-octave micro-ripple normal detail (floor-only: masked off steep cliffs to eliminate vertical UV stretch!)
             float nearDetailFade = (1.0 - smoothstep(16.0, 68.0, length(vUwWorldPos - uCameraWorldPos))) * (1.0 - cliffMask);
             if (nearDetailFade > 0.01) {
               vec2 mpA = uwWrap.xz * 1.65;
               vec2 mpB = vec2(mpA.x * 0.7986 - mpA.y * 0.6018, mpA.x * 0.6018 + mpA.y * 0.7986) * 2.15;
               float e = 0.08;
               float h0 = uwValueNoise2(mpA) * 0.6 + uwValueNoise2(mpB) * 0.4;
               float hx = uwValueNoise2(mpA + vec2(e, 0.0)) * 0.6 + uwValueNoise2(mpB + vec2(e, 0.0)) * 0.4;
               float hz = uwValueNoise2(mpA + vec2(0.0, e)) * 0.6 + uwValueNoise2(mpB + vec2(0.0, e)) * 0.4;
               worldNDelta += vec3(h0 - hx, 0.0, h0 - hz) * (1.85 * nearDetailFade);
             }
             if (dot(worldNDelta, worldNDelta) > 0.00001) {
               vec3 viewNDelta = mat3(viewMatrix) * worldNDelta;
               vec3 perturbed = normal + viewNDelta;
               normal = perturbed / max(length(perturbed), 0.0001);
             }
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
             float uwDepth = max(-vUwWorldPos.y, 0.0);
             float slope = 1.0 - abs(uwN.y);
             float cliffMask = smoothstep(0.075, 0.38, slope);
             vec2 rProj = abs(uwN.y) > 0.55 ? vUwWorldPos.xz : (abs(uwN.x) > abs(uwN.z) ? vUwWorldPos.zy : vUwWorldPos.xy);
             float rMac = uwValueNoise2(rProj * 0.024);
             float rMeso = uwValueNoise2(rProj * 0.11 + vec2(11.3, 4.7));
             float rMic = uwValueNoise2(rProj * 0.62 - vec2(5.1, 9.2));
             float rVar = (rMac - 0.5) * 0.18 + (rMeso - 0.5) * 0.12 + (rMic - 0.5) * 0.07;

             float kelpW = smoothstep(28.0, 62.0, uwDepth) * (1.0 - smoothstep(125.0, 165.0, uwDepth));
             float basaltDepthW = smoothstep(155.0, 210.0, uwDepth) * (1.0 - smoothstep(335.0, 380.0, uwDepth));
             float basaltW = clamp(max(cliffMask, basaltDepthW), 0.0, 1.0);
             float obsidianW = smoothstep(310.0, 375.0, uwDepth);

             float rSand = clamp(0.81 + rVar * 0.72, 0.70, 0.92);
             float rKelp = clamp(0.66 + rVar * 0.95, 0.50, 0.82);
             float rBasalt = clamp(0.82 + rVar * 0.55, 0.74, 0.94);
             float rObs = clamp(0.76 + rVar * 0.50, 0.68, 0.88);

             float bioRough = mix(rSand, rKelp, clamp(kelpW * 0.88, 0.0, 1.0));
             bioRough = mix(bioRough, rBasalt, clamp(basaltW * 0.94, 0.0, 1.0));
             bioRough = mix(bioRough, rObs, clamp(obsidianW * 0.95, 0.0, 1.0));

             // Toksvig geometric specular AA using world-space normal derivatives (safe before normal_fragment_begin)
             vec3 dNdx = dFdx(vUwWorldNormal);
             vec3 dNdy = dFdy(vUwWorldNormal);
             float variance = min(0.18, max(dot(dNdx, dNdx), dot(dNdy, dNdy)));
             roughnessFactor = sqrt(clamp(bioRough * bioRough + variance * 0.55, 0.0036, 1.0));
           }`
        );
    } else if (hasSandSkirt) {
      // Organic seabed sediment skirt & contact crevice darkening for grounded rocks, corals, wrecks, vents
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             float uwDepth = max(-vUwWorldPos.y, 0.0);
             float skirtH = max(uUwSandSkirtHeight, 0.0001);
             float skirtWave = (uwValueNoise2(vUwWorldPos.xz * 0.85) - 0.5) * 0.28 * skirtH;
             float localNorm = clamp((vUwLocalY + skirtWave) / skirtH, 0.0, 1.0);
             float sandSkirtBlend = 1.0 - smoothstep(0.0, 1.0, localNorm);
             vec3 sedimentTint = uwBiomeSedimentColor(uwDepth);
             // Contact crevice darkening + strict anti-blowout cap on sunlit calcareous coral/limestone tops (S2-02)
             float contactAO = mix(0.54, 1.0, smoothstep(0.0, 0.55, localNorm));
             float topFacing = smoothstep(0.28, 0.80, vUwWorldNormal.y);
             vec3 tonedProp = min(diffuseColor.rgb, mix(vec3(0.76, 0.75, 0.72), vec3(0.52, 0.51, 0.46), topFacing));
             diffuseColor.rgb = mix(tonedProp, sedimentTint, sandSkirtBlend * 0.72) * contactAO;
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             float skirtH = max(uUwSandSkirtHeight, 0.0001);
             float localNorm = clamp(vUwLocalY / skirtH, 0.0, 1.0);
             float sandSkirtBlend = 1.0 - smoothstep(0.0, 1.0, localNorm);
             float wetMacro = uwValueNoise2(vUwWorldPos.xz * 0.14 + vec2(vUwWorldPos.y * 0.12));
             float wetMeso = uwValueNoise2(vUwWorldPos.xz * 0.65 - vec2(vUwWorldPos.y * 0.45));
             float wetMicro = uwValueNoise2(vUwWorldPos.xz * 2.4 + vec2(vUwWorldPos.y * 1.9));
             float rProp = clamp(roughnessFactor + (wetMacro - 0.5) * 0.24 + (wetMeso - 0.5) * 0.14 + (wetMicro - 0.5) * 0.08, 0.44, 0.94);
             rProp = mix(rProp, clamp(0.92 + (wetMicro - 0.5) * 0.06, 0.88, 0.96), sandSkirtBlend * 0.85);
             vec3 dNdx = dFdx(vUwWorldNormal);
             vec3 dNdy = dFdy(vUwWorldNormal);
             float variance = min(0.16, max(dot(dNdx, dNdx), dot(dNdy, dNdy)));
             roughnessFactor = sqrt(clamp(rProp * rProp + variance * 0.5, 0.0036, 1.0));
           }`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             float visRel = clamp(max(uHighVisibility, uFogRelief), 0.0, 1.0);
             float uwD = max(-vUwWorldPos.y, 0.0);
             vec3 ambExt = exp(-clamp(uwD, 0.0, 260.0) * uAbsorptionCoeff);
             vec3 ambFloor = mix(vec3(0.010, 0.016, 0.028), vec3(0.36, 0.48, 0.58), visRel);
             vec3 ambTint = max(ambExt, ambFloor);
             float caveMask = mix(1.0, 0.015, clamp(uCaveDarkness, 0.0, 1.0) * (1.0 - visRel));
             reflectedLight.indirectDiffuse *= ambTint * caveMask;
             reflectedLight.indirectSpecular *= ambTint * caveMask;
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float propDetailFade = 1.0 - smoothstep(14.0, 48.0, length(vUwWorldPos - uCameraWorldPos));
             if (propDetailFade > 0.01) {
               vec2 pp = vUwWorldPos.xz * 1.85 + vec2(vUwWorldPos.y * 1.35, -vUwWorldPos.y * 0.95);
               float e = 0.08;
               float h0 = uwValueNoise2(pp);
               float hx = uwValueNoise2(pp + vec2(e, 0.0));
               float hz = uwValueNoise2(pp + vec2(0.0, e));
               vec3 pDelta = vec3(h0 - hx, 0.0, h0 - hz) * (1.25 * propDetailFade);
               vec3 perturbed = normal + mat3(viewMatrix) * pDelta;
               normal = perturbed / max(length(perturbed), 0.0001);
             }
           }`
        );
    } else {
      // Actors (Hero + Enemy mechs, Dry-Dock gantry): Plate 01/04/06 weathered matte cast olive-gunmetal PBR,
      // calm non-chrome metalness, suppressed HDRI cobalt specular glare, ochre stripe preservation!
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           {
             float isHazard = smoothstep(0.08, 0.24, diffuseColor.r - diffuseColor.b);
             float isCobaltArmor = smoothstep(0.02, 0.14, diffuseColor.b - diffuseColor.r) * (1.0 - isHazard);
             float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
             vec3 weatheredSteel = vec3(0.76, 0.79, 0.74) * max(luma, 0.08) * 0.82;
             vec3 gunmetal = mix(diffuseColor.rgb * vec3(0.76, 0.78, 0.77), weatheredSteel, isCobaltArmor * 0.78);
             vec3 ochre = diffuseColor.rgb * vec3(1.08, 0.98, 0.82);
             diffuseColor.rgb = mix(gunmetal, ochre, isHazard);
           }`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           {
             float notGlass = smoothstep(0.16, 0.28, roughnessFactor);
             float mMac = uwValueNoise2(vUwWorldPos.xz * 0.85 + vec2(vUwWorldPos.y * 0.65));
             float mMeso = uwValueNoise2(vUwWorldPos.xz * 3.1 - vec2(vUwWorldPos.y * 2.3));
             float mMic = uwValueNoise2(vUwWorldPos.xy * 11.5 + vec2(vUwWorldPos.z * 9.7));
             float wearDelta = ((mMac - 0.5) * 0.065 + (mMeso - 0.5) * 0.03 + (mMic - 0.5) * 0.018) * notGlass;
             float rAct = mix(clamp(roughnessFactor + wearDelta, 0.08, 0.98), clamp(max(0.74, roughnessFactor * 0.45 + 0.52 + wearDelta), 0.74, 0.96), notGlass);
             vec3 dNdx = dFdx(vUwWorldNormal);
             vec3 dNdy = dFdy(vUwWorldNormal);
             float variance = min(0.12, max(dot(dNdx, dNdx), dot(dNdy, dNdy)));
             roughnessFactor = sqrt(clamp(rAct * rAct + variance * 0.42, 0.0036, 1.0));
           }`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
           {
             float notGlassM = smoothstep(0.16, 0.28, roughnessFactor);
             metalnessFactor = mix(metalnessFactor, clamp(metalnessFactor * 0.36, 0.10, 0.30), notGlassM);
           }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           totalEmissiveRadiance = min(totalEmissiveRadiance, vec3(0.68, 0.68, 0.64));`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
           {
             float visRel = clamp(max(uHighVisibility, uFogRelief), 0.0, 1.0);
             float uwD = max(-vUwWorldPos.y, 0.0);
             vec3 ambExt = exp(-clamp(uwD, 0.0, 260.0) * uAbsorptionCoeff);
             vec3 ambFloor = mix(vec3(0.010, 0.016, 0.028), vec3(0.36, 0.48, 0.58), visRel);
             vec3 ambTint = max(ambExt, ambFloor);
             float caveMask = mix(1.0, 0.015, clamp(uCaveDarkness, 0.0, 1.0) * (1.0 - visRel));
             reflectedLight.indirectDiffuse *= ambTint * caveMask;
             reflectedLight.indirectSpecular *= ambTint * caveMask;
             float armorMask = smoothstep(0.20, 0.38, roughnessFactor);
             reflectedLight.indirectSpecular *= mix(1.0, 0.28, armorMask);
             reflectedLight.directSpecular = min(reflectedLight.directSpecular, mix(vec3(4.0), vec3(0.32), armorMask));
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float notGlassN = smoothstep(0.18, 0.32, roughnessFactor);
             float actDetailFade = (1.0 - smoothstep(10.0, 32.0, length(vUwWorldPos - uCameraWorldPos))) * notGlassN;
             if (actDetailFade > 0.01) {
               vec2 ap = vUwWorldPos.xy * 8.4 + vec2(vUwWorldPos.z * 6.2, -vUwWorldPos.z * 4.8);
               float e = 0.09;
               float h0 = uwValueNoise2(ap);
               float hx = uwValueNoise2(ap + vec2(e, 0.0));
               float hy = uwValueNoise2(ap + vec2(0.0, e));
               vec3 aDelta = vec3(h0 - hx, h0 - hy, 0.0) * (0.55 * actDetailFade);
               vec3 perturbed = normal + mat3(viewMatrix) * aDelta;
               normal = perturbed / max(length(perturbed), 0.0001);
             }
           }`
        );
    }

    // Common underwater Beer-Lambert, organic caustics, trench micro-fissures, Mie water scatter & Active Sonar
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `{
        vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
        vec3 uwSun = uSunDir / max(length(uSunDir), 0.0001);
        float uwDepth = max(-vUwWorldPos.y, 0.0);
        vec3 camToFrag = vUwWorldPos - uCameraWorldPos;
        float uwCamDist = length(camToFrag);
        vec3 camToFragDir = camToFrag / max(uwCamDist, 0.0001);

        // 1. Physically based Beer-Lambert spectral RGB absorption (full ambient extinction + path absorption;
        //    near floodlight-lit surfaces stay crisp while distant abyssal geometry fades cleanly into darkness)
        float visRelief = clamp(max(uHighVisibility, uFogRelief), 0.0, 1.0);
        vec3 blExt = exp(-clamp(uwDepth, 0.0, 260.0) * uAbsorptionCoeff);
        vec3 camExt = exp(-clamp(uwCamDist * 0.42, 0.0, 180.0) * uAbsorptionCoeff);
        vec3 blFloor = mix(vec3(0.010, 0.016, 0.028), vec3(0.36, 0.48, 0.58), visRelief);
        vec3 pathFloor = mix(vec3(0.08, 0.14, 0.22), vec3(0.45, 0.58, 0.68), visRelief);
        vec3 pathTint = max(camExt, pathFloor);
        ${!isSeabedTerrain && !hasSandSkirt
          ? 'float actorNear = 1.0 - smoothstep(4.5, 22.0, uwCamDist); pathTint = mix(pathTint, vec3(1.0, 0.96, 0.88), actorNear * 0.82);'
          : ''}
        if (uEnableBeerLambert > 0.5) {
          outgoingLight *= pathTint;
        }

        // 2. Domain-warped dual-layer counter-scrolling Voronoi cellular caustics with RGB chromatic dispersion
        if (uEnableCaustics > 0.5 && uCausticStrength > 0.001) {
          float upFacing = smoothstep(0.05, 0.85, dot(uwN, uwSun));
          float depthFade = 1.0 - smoothstep(8.0, 145.0, uwDepth);
          float distFade = 1.0 - smoothstep(95.0, 260.0, uwCamDist);
          float cMask = upFacing * depthFade * distFade * uCausticStrength * uUwCausticIntensity;
          if (cMask > 0.001) {
            // Skew projection along sun ray so caustics sweep realistically across slopes
            vec2 sunProj = vUwWorldPos.xz - uwSun.xz * (vUwWorldPos.y / max(uwSun.y, 0.25)) * 0.35;
            vec3 cRgb = uwDualVoronoiChromatic(sunProj * uUwCausticScale, uTime);
            vec3 causticLight = cRgb * uSunColor * mix(vec3(0.62, 0.94, 1.0), blExt, 0.35);
            ${isSeabedTerrain
              ? 'float shelfBoost = mix(1.06, 0.88, smoothstep(14.0, 56.0, uwDepth)); outgoingLight += causticLight * min(cMask * shelfBoost, 1.38) * (0.48 + 0.62 * diffuseColor.rgb);'
              : hasSandSkirt
                ? 'float shallowPropMask = (1.0 - smoothstep(18.0, 52.0, uwDepth)); outgoingLight += causticLight * min(cMask, 0.28) * 0.13 * (0.24 + 0.36 * diffuseColor.rgb) * (0.30 + 0.70 * shallowPropMask);'
                : 'float shallowActorMask = (1.0 - smoothstep(20.0, 55.0, uwDepth)); outgoingLight += causticLight * min(cMask, 0.42) * mix(0.16, 0.34, float(uUwReceiveScatter > 0.5)) * (0.28 + 0.46 * diffuseColor.rgb) * (0.35 + 0.65 * shallowActorMask);'}
          }
        }

        // 3. Subtle 3-axis triplanar bioluminescent mineral fissures past 520m (zero stretched diagonal bands!)
        float trenchMask = smoothstep(520.0, 1150.0, uwDepth);
        if (trenchMask > 0.005) {
          vec3 vTri = max(abs(uwN) - 0.18, vec3(0.0001));
          vTri = pow(max(vTri, vec3(0.0001)), vec3(4.0));
          vTri /= max(vTri.x + vTri.y + vTri.z, 0.0001);
          float vX = uwValueNoise2(vUwWorldPos.zy * 0.34);
          float vY = uwValueNoise2(vUwWorldPos.xz * 0.34);
          float vZ = uwValueNoise2(vUwWorldPos.xy * 0.34);
          float vNoise = vX * vTri.x + vY * vTri.y + vZ * vTri.z;
          float vFine = uwValueNoise2((vUwWorldPos.xz + vUwWorldPos.yy) * 0.72);
          float microVein = smoothstep(0.76, 0.94, vNoise) * smoothstep(0.55, 0.88, vFine);
          float biolPulse = 0.72 + 0.28 * sin(uTime * 1.1 + vUwWorldPos.y * 0.14);
          vec3 abyssTint = mix(vec3(0.08, 0.68, 0.88), vec3(0.38, 0.36, 0.92), smoothstep(950.0, 1650.0, uwDepth));
          outgoingLight += abyssTint * microVein * trenchMask * biolPulse * 0.16;
        }

        // 4. Camera-distance water scattering + directional Mie forward sun-scattering
        if (uEnableBeerLambert > 0.5 && uUwReceiveScatter > 0.5) {
          float effDensity = uFogDensity * mix(1.0, 0.50, visRelief);
          float scatterDist = max(0.0, uwCamDist - 12.0);
          float scatterT = 1.0 - exp(-clamp(scatterDist * effDensity, 0.0, 6.0));
          float miePhase = pow(max(0.0001, clamp(dot(camToFragDir, uwSun), 0.0001, 1.0)), 5.0);
          float mieDepthAtten = 1.0 - smoothstep(55.0, 230.0, uwDepth);
          vec3 mieGlow = uSunColor * blExt * miePhase * mieDepthAtten * (0.24 + 0.32 * clamp(uCausticStrength, 0.0, 1.2));
          vec3 scatterCol = mix(uWaterColor * 0.58, uFogColor, clamp(scatterDist / 120.0, 0.25, 1.0)) + mieGlow;
          outgoingLight = mix(outgoingLight, scatterCol, clamp(scatterT * 0.52, 0.0, 0.68));
        }

        // 4a. Subtle cool pelagic bounce & sculpted back-rim fill on upward backlit Snell-window camera pitch
        //     (strictly gated on camToFragDir.y > 0.22 & near-camera actor range so LookDev plates stay 100% untouched)
        if (uUwReceiveScatter > 0.5 && camToFragDir.y > 0.22) {
          float upViewMask = smoothstep(0.22, 0.62, camToFragDir.y)
            * (1.0 - smoothstep(45.0, 120.0, uwDepth))
            * (1.0 - smoothstep(14.0, 28.0, uwCamDist));
          if (upViewMask > 0.002) {
            float faceCam = clamp(dot(uwN, -camToFragDir), 0.0, 1.0);
            float bevelRim = pow(max(0.0001, clamp(1.0 - faceCam, 0.0001, 1.0)), 2.0) * 0.18 + faceCam * 0.06;
            vec3 pelagicBounce = mix(uWaterColor * 1.15, vec3(0.46, 0.90, 0.98), 0.50);
            outgoingLight += pelagicBounce * bevelRim * upViewMask * (0.38 + 0.62 * diffuseColor.rgb) * clamp(uCausticStrength, 0.25, 1.2);
          }
        }

        // 4b. v2.0 Reactive Bioluminescence Sweep (sonar, parry, hydro-boost emissive response)
        //     Excluded within 6.5m of origin so reactive pulses illuminate reefs without coating the player mech!
        if (uBiolumPulse > 0.005) {
          float bioDist = length(vUwWorldPos - uBiolumOrigin);
          float bioRange = smoothstep(6.5, 14.0, bioDist) * (1.0 - smoothstep(18.0, 58.0, bioDist));
          float bioWave = 0.55 + 0.45 * sin(bioDist * 0.36 - uTime * 7.5);
          float bioCrevice = 0.35 + 0.65 * (1.0 - abs(uwN.y));
          float bioVein = smoothstep(0.42, 0.86, uwValueNoise2(vUwWorldPos.xz * 0.28 + vec2(uTime * 0.12)));
          float bioAmount = uBiolumPulse * bioRange * bioWave * (0.25 + 0.75 * bioVein * bioCrevice);
          outgoingLight += uBiolumPulseColor * clamp(bioAmount * 0.34, 0.0, 0.32);
        }

        // 5. Radial 3D SDF Active Sonar Scan Ring + Bathymetric Contour Gridlines (NaN-safe smoothstep)
        if (uEnableSonarWave > 0.5 && (uSonarAlpha > 0.001 || uHighVisibility > 0.5)) {
          float sonarDist = length(vUwWorldPos - uSonarOrigin);
          float ringWidth = mix(7.5, 18.0, clamp(uSonarRadius / max(uSonarMaxRadius, 1.0), 0.0, 1.0));
          float delta = sonarDist - uSonarRadius;

          float leadRing = exp(-clamp((delta * delta) / max(ringWidth * ringWidth * 0.22, 0.5), 0.0, 28.0));
          float sHi = max(uSonarRadius, 0.001);
          float sLo = min(max(0.0, uSonarRadius - 85.0), sHi - 0.0005);
          float trailBand = (1.0 - smoothstep(sLo, sHi, sonarDist))
                          * step(sonarDist, uSonarRadius + 2.5);

          // Crisp holographic cyan Active-Sonar bathymetry contours every 1.5m + 8m spatial grid
          float elevFrac = abs(fract(vUwWorldPos.y * 0.6667 + 0.5) - 0.5);
          float contourLine = 1.0 - smoothstep(0.014, 0.058, elevFrac);

          vec2 gridCell = abs(fract(vUwWorldPos.xz * 0.125 + 0.5) - 0.5);
          float gridLine = 1.0 - smoothstep(0.012, 0.044, min(gridCell.x, gridCell.y));

          float slopeEdge = 1.0 - clamp(uwN.y, 0.0, 1.0);
          // Keep hero mech & immediate 6m launch zone crisp (never bleached by own [Q] ping!)
          float selfClear = smoothstep(6.0, 16.0, sonarDist);
          float pulseEnergy = uSonarAlpha * selfClear * (
            leadRing * (0.95 + slopeEdge * 0.65) +
            trailBand * (contourLine * 0.48 + gridLine * 0.20 + slopeEdge * 0.16)
          );

          // High-Visibility accessibility mode keeps gentle persistent bathymetric contours in dark abyss
          float hiVisContours = uHighVisibility * smoothstep(140.0, 320.0, uwDepth)
            * (1.0 - smoothstep(40.0, 195.0, uwCamDist))
            * (contourLine * 0.36 + slopeEdge * 0.16);

          float abyssSonarBoost = 1.0 + smoothstep(140.0, 380.0, uwDepth) * 1.45 + clamp(uCaveDarkness, 0.0, 1.0) * 1.10;
          float totalSonar = (pulseEnergy * abyssSonarBoost + hiVisContours) * uUwSonarBoost;
          float sonarCap = mix(0.46, 1.18, clamp(smoothstep(120.0, 360.0, uwDepth) * 0.75 + clamp(uCaveDarkness, 0.0, 1.0) * 0.35, 0.0, 1.0));
          outgoingLight += uSonarColor * clamp(totalSonar, 0.0, sonarCap);
        }

        // Final NaN/firefly clamp before HDR bloom
        outgoingLight = clamp(max(outgoingLight, vec3(0.0)), vec3(0.0), vec3(18.0));
      }
      #include <opaque_fragment>`
    );
}

/**
 * Injects physically based Beer-Lambert spectral absorption, dual-scale multi-biome triplanar
 * seabed splatting (or organic sand-skirt grounding for seabed props), domain-warped dual-layer
 * Voronoi chromatic caustics, Mie forward sun-scattering, and radial 3D SDF Active Sonar
 * bathymetric contour rings into any `MeshStandardMaterial` or `MeshPhysicalMaterial`.
 */
export function _v7LiveryCacheKey() {
  const prevKey = this.userData?._v7LiveryPrevKey;
  return `${typeof prevKey === 'function' ? prevKey.call(this) || '' : ''}_v7_livery_remap`;
}

export function _v7LiveryOnBeforeCompile(shader, renderer) {
  const ud = this.userData;
  if (typeof ud?._v7LiveryPrevCompile === 'function') ud._v7LiveryPrevCompile.call(this, shader, renderer);
  shader.uniforms.uLiveryStr = ud._liveryRemapStrength;
  shader.uniforms.uLiveryCol = ud._liveryRemapColor;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uLiveryStr;\nuniform vec3 uLiveryCol;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (uLiveryStr > 0.01) {
        float livLum = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.03);
        float paintMask = smoothstep(0.025, 0.12, livLum);
        vec3 remapped = uLiveryCol * clamp(livLum * 3.1 + 0.10, 0.16, 1.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, remapped, uLiveryStr * paintMask);
      }`);
}

export function applyLiveryChromaRemapHook(material, uLiveryStr, uLiveryCol) {
  if (!material || material.userData?._hasLiveryRemapHook) return material;
  material.userData = material.userData || {};
  material.userData._hasLiveryRemapHook = true;
  material.userData._liveryRemapStrength = uLiveryStr;
  material.userData._liveryRemapColor = uLiveryCol;
  material.userData._v7LiveryPrevCompile = material.onBeforeCompile;
  material.userData._v7LiveryPrevKey = material.customProgramCacheKey;
  material.customProgramCacheKey = _v7LiveryCacheKey;
  material.onBeforeCompile = _v7LiveryOnBeforeCompile;
  material.needsUpdate = true;
  return material;
}

export function applyUnderwaterSeabedShader(material, sharedUniforms, options = {}) {
  const {
    causticScale = 0.085,
    causticIntensity = 0.72,
    sonarBoost = 1.0,
    receiveScatter = 1.0,
    isSeabedTerrain = true,
    sandSkirtHeight = 0.0,
    biomeTextures = null,
  } = options;

  if (!material || material.userData?.hasIronreefUnderwaterShader) {
    return material;
  }
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) {
    return material;
  }

  material.userData = material.userData || {};
  material.userData.hasIronreefUnderwaterShader = true;

  const safeSkirtHeight = !isSeabedTerrain ? Math.max(0.0, Number(sandSkirtHeight) || 0.0) : 0.0;
  const hasSandSkirt = !isSeabedTerrain && safeSkirtHeight > 0.0;
  const modeTag = isSeabedTerrain ? 'ter' : (hasSandSkirt ? 'objskt' : 'obj');
  material.userData._irUwOpts = {
    prevCompile: material.onBeforeCompile,
    prevCacheKey: material.customProgramCacheKey,
    cacheSuffix: `ironreef_uw_v2_${modeTag}`,
    sharedUniforms, causticScale, causticIntensity, sonarBoost, receiveScatter,
    isSeabedTerrain, biomeTextures, hasSandSkirt, safeSkirtHeight,
  };
  material.customProgramCacheKey = _uwObjCacheKey;
  material.onBeforeCompile = _uwObjOnBeforeCompile;
  material.needsUpdate = true;
  return material;
}

/**
 * Single NaN-safe GPU underwater foliage shader hook for giant kelp, seagrass, sea-fans,
 * and abyssal whip-coral/tube-worms:
 *  1. Root-locked (`uv.y == 0`) multi-axis 3D ocean-current wave sway + blade flutter.
 *  2. GPU Mech-Wake Bending radially away from `uFocusMechWorldPos` + velocity trailing wake.
 *  3. Backlit Subsurface Sunlight Glow + deep-water bioluminescent tip accent.
 *  4. Third-Person Sightline Capsule Fade (4x4 Bayer screen-door dither) so dense flora never
 *     blocks the player mech or crosshair while preserving clean alphaTest depth sorting.
 *  5. Full Beer-Lambert extinction, organic caustics, Mie scatter, Active Sonar, and HDR clamp.
 */
function _uwFolCacheKey() {
  const o = this.userData?._irFolOpts;
  let base = '';
  if (o && typeof o.prevCacheKey === 'function') {
    try { base = o.prevCacheKey.call(this) || ''; } catch (_) { base = ''; }
  }
  return `${base}_ironreef_uw_foliage_v2_ign`;
}

function _uwFolOnBeforeCompile(shader, renderer) {
  const o = this.userData?._irFolOpts;
  if (!o) return;
  if (typeof o.prevCompile === 'function') o.prevCompile.call(this, shader, renderer);
  bindSharedUnderwaterUniforms(shader, o.sharedUniforms);
  shader.uniforms.uFoliageSwaySpeed = { value: o.swaySpeed };
  shader.uniforms.uFoliageSwayAmp = { value: o.swayAmplitude };
  shader.uniforms.uFoliageSubsurfaceCol = { value: o.sssCol };
  shader.uniforms.uFoliageSubsurfaceStrength = { value: o.subsurfaceStrength };
  shader.uniforms.uFoliageBendRadius = { value: o.bendRadius };
  shader.uniforms.uFoliageBendStrength = { value: o.bendStrength };
  shader.uniforms.uFoliageSightlineRadius = { value: o.sightlineFadeRadius };
  shader.uniforms.uUwCausticScale = { value: 0.085 };
  shader.uniforms.uUwCausticIntensity = { value: o.causticIntensity };
  shader.uniforms.uUwSonarBoost = { value: o.sonarBoost };
  shader.vertexShader = shader.vertexShader
    .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform vec3 uOriginOffset;
         uniform vec3 uFocusMechWorldPos;
         uniform vec3 uFocusMechVelocity;
         uniform float uFoliageSwaySpeed;
         uniform float uFoliageSwayAmp;
         uniform float uFoliageBendRadius;
         uniform float uFoliageBendStrength;
         varying vec3 vUwWorldPos;
         varying vec3 vUwWorldNormal;
         varying float vFoliageHeight01;`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 uwScene4 = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           uwScene4 = instanceMatrix * uwScene4;
         #endif
         uwScene4 = modelMatrix * uwScene4;
         vec3 uwScenePre = uwScene4.xyz;
         vec3 uwWorldPre = uwScenePre + uOriginOffset;

         // 1. Root-locked weight along local vertical height (y == 0 stays anchored to seabed rock,
         //    and tiered kelp frond cards sway continuously in phase with the central stipe!)
         float rootW = clamp(transformed.y, 0.0, 1.0);
         float swayW = rootW * rootW;
         vFoliageHeight01 = rootW;

         // Multi-axis 3D ocean-current swell + high-frequency blade flutter
         float wavePhase = uwWorldPre.x * 0.14 + uwWorldPre.z * 0.11 + uTime * uFoliageSwaySpeed;
         float swellX = sin(wavePhase) * 0.66 + cos(wavePhase * 0.53 + uwWorldPre.y * 0.18) * 0.34;
         float swellZ = cos(wavePhase * 0.87 + 1.25) * 0.66 + sin(wavePhase * 0.47 - uwWorldPre.x * 0.09) * 0.34;
         float flutter = sin(uTime * uFoliageSwaySpeed * 3.35 + uwWorldPre.y * 2.15 + uv.x * 6.2831853) * 0.17;
         vec3 uwSwayDisp = vec3(
           (swellX + flutter) * uFoliageSwayAmp,
           -abs(swellX * swellZ) * uFoliageSwayAmp * 0.16,
           (swellZ - flutter * 0.82) * uFoliageSwayAmp
         ) * swayW;

         // 2. GPU Mech-Wake Bending: radial push away from uFocusMechWorldPos + velocity wake
         vec3 fromMech = uwWorldPre - uFocusMechWorldPos;
         float mechDist = sqrt(max(dot(fromMech, fromMech), 0.0001));
         float bendR = max(uFoliageBendRadius, 0.001);
         float prox = 1.0 - smoothstep(0.35, bendR, mechDist);
         vec3 radialVec = vec3(fromMech.x, fromMech.y * 0.25, fromMech.z);
         float radialLen = max(length(radialVec), 0.0001);
         vec3 radialPush = (radialVec / radialLen) * (prox * uFoliageBendStrength);
         vec3 safeMechVel = clamp(uFocusMechVelocity, vec3(-32.0), vec3(32.0));
         vec3 wakePush = safeMechVel * 0.08 * prox;
         vec3 uwWakeDisp = clamp(radialPush + wakePush, vec3(-3.6), vec3(3.6)) * swayW;

         vec3 uwDisplacedScenePos = uwScenePre + uwSwayDisp + uwWakeDisp;
         vec4 mvPosition = viewMatrix * vec4(uwDisplacedScenePos, 1.0);
         gl_Position = projectionMatrix * mvPosition;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vUwWorldPos = uwDisplacedScenePos + uOriginOffset;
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
         uniform float uFogRelief;
         uniform float uCaveDarkness;
         uniform float uBiolumPulse;
         uniform vec3 uBiolumOrigin;
         uniform vec3 uBiolumPulseColor;
         uniform float uEnableCaustics;
         uniform float uEnableBeerLambert;
         uniform float uEnableSonarWave;
         uniform sampler2D uCausticLut;
         uniform vec3 uFocusMechWorldPos;
         uniform float uEnableSightlineFade;
         uniform vec3 uFoliageSubsurfaceCol;
         uniform float uFoliageSubsurfaceStrength;
         uniform float uFoliageSightlineRadius;
         uniform float uUwCausticScale;
         uniform float uUwCausticIntensity;
         uniform float uUwSonarBoost;

         varying vec3 vUwWorldPos;
         varying vec3 vUwWorldNormal;
         varying float vFoliageHeight01;
         ${GLSL_UW_COMMON_HELPERS}
         ${GLSL_UW_IGN_HELPER}`
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
         // 4. Third-Person Sightline Capsule Fade (Interleaved Gradient Noise — zero 4x4 checkerboard)
         if (uEnableSightlineFade > 0.5 && uFoliageSightlineRadius > 0.001) {
           vec3 segAB = uFocusMechWorldPos - uCameraWorldPos;
           float segLenSq = dot(segAB, segAB);
           if (segLenSq > 0.25) {
             vec3 segAP = vUwWorldPos - uCameraWorldPos;
             float tSeg = dot(segAP, segAB) / max(segLenSq, 0.0001);
             if (tSeg >= 0.05 && tSeg <= 0.92) {
               vec3 closestPt = uCameraWorldPos + segAB * tSeg;
               float capsuleDist = length(vUwWorldPos - closestPt);
               if (capsuleDist < uFoliageSightlineRadius) {
                 float fadeT = smoothstep(uFoliageSightlineRadius * 0.28, uFoliageSightlineRadius, capsuleDist);
                 float ign = uwInterleavedGradientNoise(gl_FragCoord.xy);
                 if (fadeT < ign) discard;
               }
             }
           }
         }`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 uwN = vUwWorldNormal / max(length(vUwWorldNormal), 0.0001);
          vec3 uwSun = uSunDir / max(length(uSunDir), 0.0001);
          float uwDepth = max(-vUwWorldPos.y, 0.0);
          vec3 camToFrag = vUwWorldPos - uCameraWorldPos;
          float uwCamDist = length(camToFrag);
          vec3 viewToFrag = camToFrag / max(uwCamDist, 0.0001);

          // 1. Physically based Beer-Lambert spectral RGB absorption (full path + ambient extinction)
          float visRelief = clamp(max(uHighVisibility, uFogRelief), 0.0, 1.0);
          vec3 blExt = exp(-clamp(uwDepth, 0.0, 260.0) * uAbsorptionCoeff);
          vec3 camExt = exp(-clamp(uwCamDist * 0.42, 0.0, 180.0) * uAbsorptionCoeff);
          vec3 ambFloor = mix(vec3(0.010, 0.016, 0.028), vec3(0.36, 0.48, 0.58), visRelief);
          vec3 ambTint = max(blExt, ambFloor);
          float caveMask = mix(1.0, 0.015, clamp(uCaveDarkness, 0.0, 1.0) * (1.0 - visRelief));
          vec3 pathFloor = mix(vec3(0.08, 0.14, 0.22), vec3(0.45, 0.58, 0.68), visRelief);
          if (uEnableBeerLambert > 0.5) {
            outgoingLight *= max(camExt, pathFloor) * mix(vec3(1.0), ambTint, smoothstep(60.0, 320.0, uwDepth)) * caveMask;
          }

          // 3. Backlit Subsurface Sunlight Glow + subtle deep-water & reactive bioluminescent tip accent
          float sssPhase = pow(max(0.0001, clamp(dot(viewToFrag, uwSun), 0.0001, 1.0)), 2.4);
          vec3 sssGlow = uFoliageSubsurfaceCol * sssPhase * uFoliageSubsurfaceStrength * blExt
                       * (0.38 + 0.62 * diffuseColor.rgb);
          outgoingLight += sssGlow;

          float tipMask = smoothstep(0.55, 1.0, clamp(vFoliageHeight01, 0.0, 1.0));
          float deepTip = 0.18 + 0.62 * smoothstep(55.0, 240.0, uwDepth);
          outgoingLight += uBiolumColor * uBiolumIntensity * tipMask * deepTip;
          if (uBiolumPulse > 0.005) {
            float bioDist = length(vUwWorldPos - uBiolumOrigin);
            float bioRange = 1.0 - smoothstep(4.0, 56.0, bioDist);
            float bioShimmer = 0.5 + 0.5 * sin(bioDist * 0.42 - uTime * 8.2 + vFoliageHeight01 * 4.5);
            float reactiveTip = smoothstep(0.22, 1.0, clamp(vFoliageHeight01, 0.0, 1.0));
            outgoingLight += uBiolumPulseColor * clamp(uBiolumPulse * bioRange * bioShimmer * reactiveTip * 1.15, 0.0, 1.45);
          }

          // 4. Organic domain-warped Voronoi caustics dancing on swaying blades
          if (uEnableCaustics > 0.5 && uCausticStrength > 0.001) {
            float upFacing = 0.35 + 0.65 * smoothstep(-0.2, 0.85, abs(dot(uwN, uwSun)));
            float depthFade = 1.0 - smoothstep(8.0, 145.0, uwDepth);
            float distFade = 1.0 - smoothstep(85.0, 220.0, uwCamDist);
            float cMask = upFacing * depthFade * distFade * uCausticStrength * uUwCausticIntensity;
            if (cMask > 0.001) {
              vec2 sunProj = vUwWorldPos.xz - uwSun.xz * (vUwWorldPos.y / max(uwSun.y, 0.25)) * 0.35;
              vec3 cRgb = uwDualVoronoiChromatic(sunProj * uUwCausticScale, uTime);
              vec3 causticLight = cRgb * uSunColor * mix(vec3(0.55, 0.88, 0.96), blExt, 0.45);
              outgoingLight += causticLight * min(cMask, 0.58) * (0.20 + 0.48 * diffuseColor.rgb);
            }
          }

          // 5. Camera-distance water scattering + directional Mie forward sun-scattering
          if (uEnableBeerLambert > 0.5) {
            float effDensity = uFogDensity * mix(1.0, 0.50, visRelief);
            float scatterDist = max(0.0, uwCamDist - 10.0);
            float scatterT = 1.0 - exp(-clamp(scatterDist * effDensity, 0.0, 6.0));
            float miePhase = pow(max(0.0001, clamp(dot(viewToFrag, uwSun), 0.0001, 1.0)), 5.0);
            float mieDepthAtten = 1.0 - smoothstep(55.0, 230.0, uwDepth);
            vec3 mieGlow = uSunColor * blExt * miePhase * mieDepthAtten * (0.24 + 0.30 * clamp(uCausticStrength, 0.0, 1.2));
            vec3 scatterCol = mix(uWaterColor * 0.58, uFogColor, clamp(scatterDist / 120.0, 0.25, 1.0)) + mieGlow;
            outgoingLight = mix(outgoingLight, scatterCol, clamp(scatterT * 0.52, 0.0, 0.68));
          }

          // 6. Active Sonar 3D SDF Scan Ring sweep (ordered non-NaN edge guards)
          if (uEnableSonarWave > 0.5 && uSonarAlpha > 0.001) {
            float sonarDist = length(vUwWorldPos - uSonarOrigin);
            float ringWidth = mix(7.5, 18.0, clamp(uSonarRadius / max(uSonarMaxRadius, 1.0), 0.0, 1.0));
            float delta = sonarDist - uSonarRadius;
            float leadRing = exp(-clamp((delta * delta) / max(ringWidth * ringWidth * 0.22, 0.5), 0.0, 28.0));
            float fHi = max(uSonarRadius, 0.001);
            float fLo = min(max(0.0, uSonarRadius - 55.0), fHi - 0.0005);
            float trailBand = (1.0 - smoothstep(fLo, fHi, sonarDist))
                            * step(sonarDist, uSonarRadius + 2.5);
            float elevFrac = abs(fract(vUwWorldPos.y * 0.25 + 0.5) - 0.5);
            float contourLine = 1.0 - smoothstep(0.06, 0.24, elevFrac);
            float selfClear = smoothstep(6.0, 16.0, sonarDist);
            float pulseEnergy = uSonarAlpha * selfClear * (leadRing * 0.38 + trailBand * contourLine * 0.08);
            float totalSonar = pulseEnergy * uUwSonarBoost;
            outgoingLight += uSonarColor * clamp(totalSonar, 0.0, 0.16);
          }

          // Final NaN/firefly clamp before HDR bloom
          outgoingLight = clamp(max(outgoingLight, vec3(0.0)), vec3(0.0), vec3(18.0));
        }
        #include <opaque_fragment>`
      );
}

export function applyUnderwaterFoliageShader(material, sharedUniforms, options = {}) {
  const {
    swaySpeed = 1.15, swayAmplitude = 0.38, subsurfaceColor = '#5eead4', subsurfaceStrength = 0.58,
    bendRadius = 5.4, bendStrength = 1.45, sightlineFadeRadius = 1.45, causticIntensity = 0.65, sonarBoost = 0.65,
  } = options;
  if (!material || material.userData?.hasIronreefFoliageShader) return material;
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) return material;
  material.userData = material.userData || {};
  material.userData.hasIronreefFoliageShader = true;
  material.userData.hasIronreefUnderwaterShader = true;
  if (material.alphaTest > 0 && typeof material.alphaToCoverage === 'boolean') material.alphaToCoverage = true;
  material.userData._irFolOpts = {
    prevCompile: material.onBeforeCompile, prevCacheKey: material.customProgramCacheKey, sharedUniforms,
    swaySpeed: Number.isFinite(swaySpeed) ? swaySpeed : 1.15,
    swayAmplitude: Number.isFinite(swayAmplitude) ? swayAmplitude : 0.38,
    sssCol: new THREE.Color(subsurfaceColor),
    subsurfaceStrength: Number.isFinite(subsurfaceStrength) ? subsurfaceStrength : 0.58,
    bendRadius: Math.max(0.25, Number.isFinite(bendRadius) ? bendRadius : 5.4),
    bendStrength: Number.isFinite(bendStrength) ? bendStrength : 1.45,
    sightlineFadeRadius: Math.max(0.0, Number.isFinite(sightlineFadeRadius) ? sightlineFadeRadius : 1.45),
    causticIntensity: Number.isFinite(causticIntensity) ? causticIntensity : 0.65,
    sonarBoost: Number.isFinite(sonarBoost) ? sonarBoost : 0.15,
  };
  material.customProgramCacheKey = _uwFolCacheKey;
  material.onBeforeCompile = _uwFolOnBeforeCompile;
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
  const moodBlend = THREE.MathUtils.lerp(0.32, 0.14, THREE.MathUtils.clamp(depthM / 1500, 0, 1));
  _tmpMoodTint.set(mood.waterTint);
  _tmpWater.lerp(_tmpMoodTint, moodBlend);
  _tmpMoodTint.set(mood.fogTint);
  _tmpFog.lerp(_tmpMoodTint, moodBlend);

  let fogDensity = THREE.MathUtils.lerp(lower.fogDensity, upper.fogDensity, t);
  let causticStrength = THREE.MathUtils.lerp(lower.caustic, upper.caustic, t) * mood.causticMult;
  let ambientLevel = THREE.MathUtils.lerp(lower.ambient, upper.ambient, t) * mood.hemiSkyMult;
  let sunFactor = THREE.MathUtils.lerp(lower.sunFactor, upper.sunFactor, t) * mood.sunIntensityMult;
  let biolumIntensity = THREE.MathUtils.lerp(lower.biolum, upper.biolum, t) * mood.biolumBoost;

  const hiVis = Boolean(highVisibilityMode) || Boolean(sharedUniforms?.uFogRelief?.value > 0.5);
  const rawCaveDark = lights?.caveDarkness !== undefined ? Number(lights.caveDarkness) : Number(sharedUniforms?.uCaveDarkness?.value);
  const caveDark = hiVis ? 0.0 : THREE.MathUtils.clamp(rawCaveDark || 0, 0, 1);
  if (caveDark > 0.001) {
    _tmpWater.lerp(_caveBlackWater, caveDark * 0.90);
    _tmpFog.lerp(_caveBlackFog, caveDark * 0.92);
    fogDensity = THREE.MathUtils.lerp(fogDensity, Math.max(fogDensity, 0.0155), caveDark);
    ambientLevel = THREE.MathUtils.lerp(ambientLevel, 0.015, caveDark);
    sunFactor = THREE.MathUtils.lerp(sunFactor, 0.0, caveDark);
    causticStrength *= (1.0 - caveDark);
    biolumIntensity = Math.max(biolumIntensity, 1.45 * caveDark);
  }
  if (hiVis) {
    // Thalassophobia Relief / High-Visibility: lift abyssal blackness & open viewing range
    _tmpWater.lerp(_hiVisWaterTint, 0.34);
    _tmpFog.lerp(_hiVisFogTint, 0.38);
    fogDensity *= 0.56;
    ambientLevel = Math.max(ambientLevel * 1.45, 0.62);
    sunFactor = Math.max(sunFactor * 1.35, 0.34);
    biolumIntensity = Math.max(biolumIntensity, 0.65);
  }

  // Update shared shader uniforms (wrap uTime cleanly to prevent float32 timer drift)
  if (sharedUniforms) {
    sharedUniforms.uTime.value = timeSec % 3600.0;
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
    if (!scene.userData?._v12RealHdriActive) {
      scene.environmentIntensity = hiVis
        ? THREE.MathUtils.clamp(0.42 + ambientLevel * 0.65, 0.42, 1.15)
        : THREE.MathUtils.clamp(0.018 + ambientLevel * 0.44, 0.018, 0.46);
    }
  }

  if (renderer) {
    renderer.toneMappingExposure = mood.exposure * (hiVis ? 1.12 : 1.0);
  }

  // Sync directional sun, hemisphere fill, and radiosity bounce lights if supplied
  if (lights) {
    // Beer-Lambert color-attenuated sun light at current camera depth
    const rExt = Math.exp(-Math.min(depthM, 260) * 0.045);
    const gExt = Math.exp(-Math.min(depthM, 260) * 0.014);
    const bExt = Math.exp(-Math.min(depthM, 260) * 0.0055);
    _tmpSunCol.set(mood.sunColor);
    _tmpSunCol.r *= Math.max(rExt, hiVis ? 0.35 : 0.0);
    _tmpSunCol.g *= Math.max(gExt, hiVis ? 0.55 : 0.0);
    _tmpSunCol.b *= Math.max(bExt, hiVis ? 0.72 : 0.0);

    if (lights.sunLight) {
      lights.sunLight.color.copy(_tmpSunCol);
      lights.sunLight.intensity = THREE.MathUtils.clamp(4.15 * sunFactor, hiVis ? 0.68 : 0.0, 4.9);
      lights.sunLight.position.copy(_tmpSunDir).multiplyScalar(115);
    }
    if (lights.hemiLight) {
      _tmpHemiSky.copy(_tmpWater).multiplyScalar(1.12);
      _tmpHemiGround.copy(_tmpFog).multiplyScalar(0.46);
      lights.hemiLight.color.copy(_tmpHemiSky);
      lights.hemiLight.groundColor.copy(_tmpHemiGround);
      lights.hemiLight.intensity = THREE.MathUtils.clamp(0.88 * ambientLevel, hiVis ? 0.54 : 0.018, 1.18);
    }
    if (lights.bounceLight) {
      lights.bounceLight.color.copy(_tmpWater);
      const bounceRaw = hiVis ? 0.50 * ambientLevel : Math.max(0, (ambientLevel - 0.04) * 0.52);
      lights.bounceLight.intensity = THREE.MathUtils.clamp(bounceRaw, hiVis ? 0.14 : 0.0, 0.82);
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
