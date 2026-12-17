// Ironreef: Underwater Atmospheric & Combat VFX Studio System.
// Manages Snell's-window ocean canopy with seamless horizon fog fade, sun-aligned Fresnel-faded
// god rays, dual Mech shoulder floodlights, 2,500-mote GPU-wrapped marine snow & bioluminescent
// plankton, hydrothermal black-smoker billowing plumes + 1800K magma embers + micro-bubble columns,
// 64-segment cavitation wakes, seabed silt plumes, harpoon tether beams, 3D sonar shell,
// and hollow-core stagger/overdrive auras.

import * as THREE from 'three';
import {
  applyCharacterWarmRimShader,
  createGroundedContactShadow,
  triggerTintedHitFlash,
} from '../engine/aaa_render_kernel.mjs';
import {
  AAAVFXPool,
  SlashRibbonTrail,
  createAnimeKiAura,
} from '../engine/aaa_vfx_and_hud_kit.mjs';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vDown = new THREE.Vector3(0, -1, 0);
const _quat = new THREE.Quaternion();

const VFX_QUALITY_TIERS = Object.freeze({
  ultra: Object.freeze({
    tier: 'ultra',
    godRayCount: 14,
    marineSnowRatio: 1.0,
    ventEmissionRate: 1.25,
  }),
  high: Object.freeze({
    tier: 'high',
    godRayCount: 12,
    marineSnowRatio: 0.85,
    ventEmissionRate: 1.0,
  }),
  auto: Object.freeze({
    tier: 'auto',
    godRayCount: 12,
    marineSnowRatio: 0.85,
    ventEmissionRate: 1.0,
  }),
  balanced: Object.freeze({
    tier: 'balanced',
    godRayCount: 7,
    marineSnowRatio: 0.48,
    ventEmissionRate: 0.55,
  }),
});

/**
 * Convenience wrapper around AAA warm-rim character shading tuned for deepwater titanium mechs.
 */
export function applyMechWarmRimShader(rootOrMat, {
  wrapAmount = 0.24,
  warmTintHex = '#f59e0b',
  rimHex = '#67e8f9',
  rimPower = 2.9,
  rimStrength = 0.48,
} = {}) {
  return applyCharacterWarmRimShader(rootOrMat, {
    wrapAmount,
    warmTintHex,
    rimHex,
    rimPower,
    rimStrength,
  });
}

/**
 * Grounded soft contact shadow blob for diver-mechs and seabed walkers.
 */
export function createMechContactShadow(radius = 2.4, { opacity = 0.52, yOffset = 0.06 } = {}) {
  return createGroundedContactShadow(radius, { opacity, yOffset });
}

/**
 * Tinted golden-amber hit flash (0xffd28a @ 0.24) preserving armor textures on hit frames.
 */
export function triggerMechHitFlash(characterRoot, {
  tintHex = 0xffd28a,
  intensity = 0.24,
  durationMs = 95,
} = {}) {
  return triggerTintedHitFlash(characterRoot, { tintHex, intensity, durationMs });
}

/**
 * Build a Fresnel-faded, edge-feathered volumetric cone ShaderMaterial (zero hard plane edges).
 */
function createVolumetricBeamMaterial({
  colorHex = '#ffe2a8',
  opacity = 0.22,
  fresnelPower = 2.1,
  axialStart = 0.04,
  axialEnd = 0.96,
  isGodRay = false,
} = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0.0 },
      uFresnelPow: { value: fresnelPower },
      uAxialStart: { value: axialStart },
      uAxialEnd: { value: axialEnd },
      uIsGodRay: { value: isGodRay ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNrm;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec3 vn = normalMatrix * normal;
        vViewNrm = vn / max(length(vn), 0.0001);
        vViewDir = (-mvPos.xyz) / max(length(mvPos.xyz), 0.0001);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uFresnelPow;
      uniform float uAxialStart;
      uniform float uAxialEnd;
      uniform float uIsGodRay;
      varying vec2 vUv;
      varying vec3 vViewNrm;
      varying vec3 vViewDir;

      void main() {
        // Grazing angle fade eliminates hard silhouette cone edges completely
        float ndotv = abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001)));
        float edgeFade = pow(clamp(ndotv, 0.0001, 1.0), uFresnelPow);

        // Smooth fade at both emitter tip and far end (soft axial falloff)
        float topFade = smoothstep(0.0, max(uAxialStart, 0.001), vUv.y);
        float bottomFade = 1.0 - smoothstep(uAxialEnd * 0.38, 1.0, vUv.y);
        float axialFade = topFade * bottomFade;

        // Multi-band shimmering caustic curtains along sun shafts
        float shimmer = 1.0;
        if (uIsGodRay > 0.5) {
          float bandA = 0.5 + 0.5 * sin(vUv.x * 18.84955 + uTime * 1.12) * cos(vUv.y * 7.5 - uTime * 0.68);
          float bandB = 0.5 + 0.5 * sin(vUv.x * 37.69911 - vUv.y * 12.0 - uTime * 1.55);
          shimmer = 0.58 + 0.28 * bandA + 0.20 * bandB;
        }

        float alpha = clamp(edgeFade * axialFade * shimmer * uOpacity, 0.0, 0.85);
        if (alpha < 0.003) discard;
        vec3 hdrCol = clamp(max(uColor * (0.85 + 0.40 * edgeFade), vec3(0.0)), vec3(0.0), vec3(6.0));
        gl_FragColor = vec4(hdrCol, alpha);
      }
    `,
  });
}

export class OceanVFXSystem {
  constructor(scene, sharedUniforms, {
    marineSnowCount = 2500,
    maxParticles = 1400,
    godRayCount = 14,
    maxVentPuffs = 320,
  } = {}) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.root = new THREE.Group();
    this.root.name = 'Ironreef_OceanVFX';
    this.scene.add(this.root);

    this._maxMarineSnowCount = Math.max(100, Math.floor(marineSnowCount));
    this._maxGodRayCount = Math.max(14, Math.floor(godRayCount));
    this._activeGodRayCount = this._maxGodRayCount;
    this._ventEmissionScale = 1.0;
    this.qualityTier = 'auto';

    // Zero-allocation GPU combat burst / shockwave / flare / telegraph pool
    this.vfxPool = new AAAVFXPool(this.root, {
      maxParticles,
      maxRings: 28,
      maxTelegraphs: 18,
    });

    // Subsystem collections
    this._mechWakes = new Map();       // mechId -> { left: SlashRibbonTrail, right: SlashRibbonTrail }
    this._projectileWakes = new Map(); // projId -> { trail: SlashRibbonTrail, lastSeenTime: number }
    this._floodlights = new Map();     // mechId -> { group, leftSpot, rightSpot, leftMat, rightMat, enabled, hasSpotLights }
    this._tethers = new Map();         // tetherId -> { group, cableMesh, pulseMesh, coreMat, pulseMat }
    this._auras = new Map();           // entityId -> { aura, root, mode }
    this._siltCooldowns = new Map();   // mechId -> remaining sec
    this._ventTimers = new Map();      // ventKey -> { smokeCd, emberCd, bubbleCd }
    this._seenVentKeys = new Set();
    this._ambientBubbleCd = 0.25;

    this._elapsedSec = 0;
    this._suppressSurfaceCanopy = false;

    // 1. Overhead Snell's-window refracting ocean surface canopy (y = 0)
    this._initOceanSurfaceCanopy();

    // 2. Fresnel-faded sun-aligned volumetric god-ray shafts
    this._initGodRays(this._maxGodRayCount);

    // 3. 2,500-mote camera-wrapped 3D Marine Snow & Bioluminescent Plankton GPU Points
    this._initMarineSnow(this._maxMarineSnowCount);

    // 4. Dedicated GPU billowing hydrothermal black-smoker mineral cloud pool
    this._initVentPlumeSystem(maxVentPuffs);

    // 5. Expanding 3D Active Sonar Acoustic Shell
    this._initSonarShell();

    // Apply default 'auto' quality scaling
    this.setQualityTier('auto');
  }

  _initOceanSurfaceCanopy() {
    const geo = new THREE.PlaneGeometry(640, 640, 56, 56);
    geo.rotateX(Math.PI / 2); // Faces downward (-Y) toward underwater camera

    this.surfaceMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uSunDir: this.sharedUniforms.uSunDir,
        uSunColor: this.sharedUniforms.uSunColor,
        uWaterColor: this.sharedUniforms.uWaterColor,
        uFogColor: this.sharedUniforms.uFogColor,
        uOriginOffset: this.sharedUniforms.uOriginOffset,
        uCameraWorldPos: this.sharedUniforms.uCameraWorldPos,
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uOriginOffset;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;
        void main() {
          vec4 wPos = modelMatrix * vec4(position, 1.0);
          vec2 xz = wPos.xz + uOriginOffset.xz;
          float w1 = sin(xz.x * 0.085 + uTime * 1.45) * cos(xz.y * 0.072 - uTime * 1.12) * 0.65;
          float w2 = sin((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.24;
          wPos.y += w1 + w2;
          vWorldPos = wPos.xyz + uOriginOffset;
          vWaveSlope = vec2(
            cos(xz.x * 0.085 + uTime * 1.45) * 0.18 + cos((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.12,
            -sin(xz.y * 0.072 - uTime * 1.12) * 0.16 - cos((xz.x * 0.19 - xz.y * 0.16) + uTime * 2.35) * 0.12
          );
          gl_Position = projectionMatrix * viewMatrix * wPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uWaterColor;
        uniform vec3 uFogColor;
        uniform vec3 uCameraWorldPos;
        varying vec3 vWorldPos;
        varying vec2 vWaveSlope;

        void main() {
          vec3 toSurf = vWorldPos - uCameraWorldPos;
          float dist = max(length(toSurf), 0.001);
          vec3 viewDir = toSurf / dist;

          // Strictly NaN-safe refracted normal with wave ripple perturbation
          vec3 rawSurfN = vec3(vWaveSlope.x, -1.0, vWaveSlope.y);
          vec3 surfN = rawSurfN / max(length(rawSurfN), 0.0001);
          // Softened Snell's Window refraction cone (eliminates sharp pale circular disc rim)
          float cosTheta = clamp(dot(viewDir, -surfN), 0.0, 1.0);
          float snellWindow = smoothstep(0.30, 0.86, cosTheta);

          // Crisp solar refraction glint inside Snell's window
          vec3 sunD = uSunDir / max(length(uSunDir), 0.0001);
          float sunGlint = pow(clamp(dot(viewDir, sunD), 0.0001, 1.0), 18.0) * snellWindow;
          float causticRipple = 0.5 + 0.5 * sin(vWorldPos.x * 0.45 + uTime * 2.1) * cos(vWorldPos.z * 0.42 - uTime * 1.7);

          vec3 skyRefract = mix(uWaterColor * 1.45, vec3(0.52, 0.94, 0.98), 0.55) + uSunColor * (0.35 + 1.4 * sunGlint);
          vec3 totalInternalReflect = mix(uFogColor * 0.92, uWaterColor * 0.62, causticRipple * 0.38);
          vec3 col = mix(totalInternalReflect, skyRefract, snellWindow);

          // Smooth outer horizon fade merging seamlessly into uFogColor with zero hard disc edge
          float horizDist = length(vWorldPos.xz - uCameraWorldPos.xz);
          float horizonFade = 1.0 - smoothstep(65.0, 265.0, horizDist);
          float colorMerge = smoothstep(0.0, 0.78, horizonFade);
          col = mix(uFogColor, col, colorMerge);

          // Smoothly fade surface canopy to exact 0.0 in deep water (zero abyssal glow at -450m!)
          float depthFade = smoothstep(140.0, 15.0, max(-uCameraWorldPos.y, 0.0));
          float smoothAlpha = horizonFade * horizonFade;
          float alpha = clamp(smoothAlpha * (0.24 + 0.62 * snellWindow) * depthFade, 0.0, 0.88);
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(8.0)), alpha);
        }
      `,
    });

    this.surfaceMesh = new THREE.Mesh(geo, this.surfaceMat);
    this.surfaceMesh.name = 'Ironreef_OceanSurfaceCanopy';
    this.surfaceMesh.position.set(0, 0, 0);
    this.surfaceMesh.frustumCulled = false;
    this.surfaceMesh.userData.isVFX = true;
    this.surfaceMesh.userData.isVistaLayer = true;
    this.root.add(this.surfaceMesh);
  }

  _initGodRays(count) {
    this.godRayGroup = new THREE.Group();
    this.godRayGroup.name = 'Ironreef_GodRays';
    this.godRaySlots = [];

    // Open-ended tapered volumetric cone: narrow at ocean surface wave opening (y=0), widening downward
    const coneGeo = new THREE.CylinderGeometry(2.1, 14.8, 120, 24, 1, true);
    coneGeo.translate(0, -60, 0); // pivot locked at ocean surface y = 0

    this.godRayMat = createVolumetricBeamMaterial({
      colorHex: '#67e8f9',
      opacity: 0.15,
      fresnelPower: 2.35,
      axialStart: 0.14,
      axialEnd: 0.92,
      isGodRay: true,
    });

    for (let i = 0; i < count; i++) {
      const goldenAng = i * 2.399963229728653; // Golden-angle spiral avoids radial clumping
      const rad = 14 + (i % 5) * 19 + ((i * 17) % 15);
      // Varied beam widths (narrow sunlit shafts to wide cathedral columns) & depths
      const scaleXZ = 0.56 + ((i * 37 + 5) % 11) * 0.095;
      const scaleY = 0.84 + ((i * 23 + 3) % 8) * 0.085;
      const mesh = new THREE.Mesh(coneGeo, this.godRayMat);
      mesh.scale.set(scaleXZ, scaleY, scaleXZ);
      mesh.userData.isVFX = true;
      mesh.frustumCulled = false;
      this.godRayGroup.add(mesh);
      this.godRaySlots.push({
        mesh,
        offsetX: Math.cos(goldenAng) * rad,
        offsetZ: Math.sin(goldenAng) * rad,
        baseScaleXZ: scaleXZ,
        baseScaleY: scaleY,
        phase: i * 1.31,
      });
    }
    this.root.add(this.godRayGroup);
  }

  _initMarineSnow(count) {
    const boxSize = 110.0;
    const basePos = new Float32Array(count * 3);
    const seedAttr = new Float32Array(count * 3); // x: phase, y: size, z: biolum tendency

    let s = 918273645 >>> 0;
    const rand = () => {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 0xffffffff;
    };

    for (let i = 0; i < count; i++) {
      basePos[i * 3 + 0] = (rand() - 0.5) * boxSize;
      basePos[i * 3 + 1] = (rand() - 0.5) * boxSize;
      basePos[i * 3 + 2] = (rand() - 0.5) * boxSize;

      seedAttr[i * 3 + 0] = rand() * Math.PI * 2;
      seedAttr[i * 3 + 1] = 0.65 + rand() * 1.45;
      seedAttr[i * 3 + 2] = rand();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedAttr, 3));

    this.marineSnowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uCameraScenePos: { value: new THREE.Vector3(0, -18, 0) },
        uOriginOffset: this.sharedUniforms.uOriginOffset,
        uBoxSize: { value: boxSize },
        uBiolumIntensity: this.sharedUniforms.uBiolumIntensity,
        uWaterColor: this.sharedUniforms.uWaterColor,
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.0) : 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform vec3 uCameraScenePos;
        uniform vec3 uOriginOffset;
        uniform float uBoxSize;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vBiolumMix;
        varying float vHuePick;
        varying float vPulse;

        void main() {
          float halfBox = uBoxSize * 0.5;
          // Organic slow marine drift + gentle rising/sinking currents
          vec3 drift = vec3(
            sin(uTime * 0.28 + aSeed.x) * 2.4 + uTime * 0.45,
            cos(uTime * 0.22 + aSeed.x * 1.3) * 1.6 - uTime * 0.18,
            cos(uTime * 0.25 + aSeed.x * 0.8) * 2.4
          );

          // Wrap particle volume infinitely around camera with zero CPU updates
          vec3 worldSeed = position + drift - uOriginOffset;
          vec3 rel = mod(worldSeed - uCameraScenePos + halfBox, uBoxSize) - halfBox;
          vec3 scenePos = uCameraScenePos + rel;

          // Keep motes submerged below ocean surface Y=0
          float worldY = scenePos.y + uOriginOffset.y;
          float submergedMask = smoothstep(0.0, -2.5, worldY);

          float dist = length(rel);
          float distFade = (1.0 - smoothstep(halfBox * 0.55, halfBox * 0.96, dist)) * smoothstep(3.2, 7.5, dist);
          vAlpha = distFade * submergedMask;

          float depth = max(-worldY, 0.0);
          vBiolumMix = smoothstep(95.0, 290.0, depth);
          vHuePick = aSeed.z;
          vPulse = 0.65 + 0.35 * sin(uTime * (1.8 + aSeed.z * 2.2) + aSeed.x);

          vec4 mvPos = modelViewMatrix * vec4(scenePos, 1.0);
          float ptSize = (2.0 + aSeed.y * 2.8) * uPixelRatio * (26.0 / max(-mvPos.z, 3.8));
          gl_PointSize = clamp(ptSize, 1.2, 7.2);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uBiolumIntensity;
        uniform vec3 uWaterColor;
        varying float vAlpha;
        varying float vBiolumMix;
        varying float vHuePick;
        varying float vPulse;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float r2 = dot(uv, uv);
          if (r2 > 0.25) discard;
          float softDot = smoothstep(0.25, 0.02, r2);

          // Shallow coral/kelp plankton (warm sunlit aqua-cream) -> Abyssal bioluminescent cyan & violet
          vec3 shallowCol = mix(vec3(0.76, 0.95, 0.94), uWaterColor * 1.65 + vec3(0.25), 0.35);
          vec3 bioCyan = vec3(0.14, 0.92, 1.0) * 1.75;
          vec3 bioViolet = vec3(0.62, 0.42, 1.0) * 1.65;
          vec3 deepCol = mix(bioCyan, bioViolet, smoothstep(0.45, 0.85, vHuePick));

          float deepFactor = clamp(vBiolumMix * 0.85 + uBiolumIntensity * 0.35, 0.0, 1.0);
          vec3 col = mix(shallowCol, deepCol, deepFactor) * vPulse;
          float a = softDot * vAlpha * mix(0.42, 0.82, deepFactor);
          if (a < 0.008) discard;
          gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(5.0)), a);
        }
      `,
    });

    this.marineSnowPoints = new THREE.Points(geo, this.marineSnowMat);
    this.marineSnowPoints.name = 'Ironreef_MarineSnowPlankton';
    this.marineSnowPoints.frustumCulled = false;
    this.marineSnowPoints.userData.isVFX = true;
    this.root.add(this.marineSnowPoints);
  }

  /**
   * Dedicated zero-allocation GPU billowing dark mineral black-smoker puff pool.
   * Uses NormalBlending so dense dark hydrothermal smoke clouds read crisply in deep trenches,
   * rising 12-26m while expanding and showing warm 1800K chimney-mouth underglow.
   */
  _initVentPlumeSystem(maxPuffs = 320) {
    this._maxVentPuffs = Math.max(64, Math.floor(maxPuffs));
    this._puffCursor = 0;
    this._puffPos = new Float32Array(this._maxVentPuffs * 3);
    this._puffParams = new Float32Array(this._maxVentPuffs * 4); // age01, baseSize, spinPhase, heat01
    this._puffVel = new Float32Array(this._maxVentPuffs * 3);
    this._puffAge = new Float32Array(this._maxVentPuffs);
    this._puffMaxAge = new Float32Array(this._maxVentPuffs);

    for (let i = 0; i < this._maxVentPuffs; i++) {
      this._puffPos[i * 3 + 1] = -99999;
      this._puffParams[i * 4 + 0] = 1.0;
      this._puffAge[i] = 0;
      this._puffMaxAge[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._puffPos, 3));
    geo.setAttribute('aPuff', new THREE.BufferAttribute(this._puffParams, 4));

    this.ventPlumeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: this.sharedUniforms.uTime,
        uFogColor: this.sharedUniforms.uFogColor,
        uFogDensity: this.sharedUniforms.uFogDensity,
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.0) : 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPuff;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAge01;
        varying float vPhase;
        varying float vHeat01;
        varying float vCamDist;

        void main() {
          vAge01 = clamp(aPuff.x, 0.0, 1.0);
          vPhase = aPuff.z;
          vHeat01 = clamp(aPuff.w, 0.0, 1.0);

          if (vAge01 >= 0.999) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }

          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vCamDist = max(-mvPos.z, 0.5);
          // Expand thick volcanic mineral plume smoothly as it billows upward from chimney fissures
          float expand = 1.0 + vAge01 * 2.65;
          float worldDiam = aPuff.y * expand;
          float ptSize = worldDiam * 240.0 * uPixelRatio / max(vCamDist, 2.2);
          gl_PointSize = clamp(ptSize, 3.0, 160.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying float vAge01;
        varying float vPhase;
        varying float vHeat01;
        varying float vCamDist;

        void main() {
          if (vAge01 >= 0.999) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float r = length(uv);
          if (r >= 0.5) discard;

          // Billowing rotating procedural smoke lobes with strict 0-alpha outer border
          float ang = vPhase + vAge01 * 1.45;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
          float lobe = 0.5 + 0.28 * sin(ruv.x * 11.5 + vPhase) * cos(ruv.y * 10.5 - vPhase)
                     + 0.22 * cos((ruv.x - ruv.y) * 16.0 + uTime * 0.9);
          float radialSoft = smoothstep(0.50, 0.06, r + (0.5 - lobe) * 0.14);

          float fadeIn = smoothstep(0.0, 0.14, vAge01);
          float fadeOut = 1.0 - smoothstep(0.52, 1.0, vAge01);
          float fogAtten = exp(-clamp(max(0.0, vCamDist - 25.0) * uFogDensity * 0.85, 0.0, 4.5));

          // Dense dark volcanic sulfide mineral smoke + intense 1800K magma under-illumination near mouth (vAge01 < 0.30)
          vec3 darkCore = vec3(0.032, 0.036, 0.048);
          vec3 mineralRim = vec3(0.11, 0.13, 0.16);
          vec3 smokeCol = mix(mineralRim, darkCore, smoothstep(0.45, 0.04, r));

          float mouthGlow = (1.0 - smoothstep(0.0, 0.30, vAge01)) * vHeat01 * smoothstep(0.08, 0.48, uv.y + 0.38);
          smokeCol += vec3(1.18, 0.42, 0.06) * mouthGlow * 1.35;

          // Merge distant smoke softly into deep trench fog
          smokeCol = mix(uFogColor * 0.80, smokeCol, clamp(fogAtten, 0.20, 1.0));

          float alpha = clamp(radialSoft * fadeIn * fadeOut * fogAtten * 0.86, 0.0, 0.90);
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(clamp(max(smokeCol, vec3(0.0)), vec3(0.0), vec3(6.0)), alpha);
        }
      `,
    });

    this.ventPlumePoints = new THREE.Points(geo, this.ventPlumeMat);
    this.ventPlumePoints.name = 'Ironreef_HydrothermalBlackSmokers';
    this.ventPlumePoints.frustumCulled = false;
    this.ventPlumePoints.userData.isVFX = true;
    this.root.add(this.ventPlumePoints);
  }

  _spawnVentSmokePuff(sx, sy, sz, {
    baseSize = 1.35,
    riseSpeed = 3.2,
    lifeSec = 5.6,
    heat01 = 0.85,
  } = {}) {
    const i = this._puffCursor;
    this._puffCursor = (this._puffCursor + 1) % this._maxVentPuffs;

    this._puffPos[i * 3 + 0] = sx + (Math.random() - 0.5) * 0.9;
    this._puffPos[i * 3 + 1] = sy + (Math.random() - 0.5) * 0.45;
    this._puffPos[i * 3 + 2] = sz + (Math.random() - 0.5) * 0.9;

    const driftAng = Math.random() * Math.PI * 2;
    const driftSpd = 0.25 + Math.random() * 0.65;
    this._puffVel[i * 3 + 0] = Math.cos(driftAng) * driftSpd;
    this._puffVel[i * 3 + 1] = riseSpeed * (0.85 + Math.random() * 0.35);
    this._puffVel[i * 3 + 2] = Math.sin(driftAng) * driftSpd;

    const dur = Math.max(1.5, lifeSec * (0.82 + Math.random() * 0.36));
    this._puffAge[i] = 0.001;
    this._puffMaxAge[i] = dur;

    this._puffParams[i * 4 + 0] = 0.001;
    this._puffParams[i * 4 + 1] = baseSize * (0.8 + Math.random() * 0.45);
    this._puffParams[i * 4 + 2] = Math.random() * Math.PI * 2;
    this._puffParams[i * 4 + 3] = heat01;
  }

  _updateVentPlumePuffs(dt) {
    if (!this.ventPlumePoints || dt <= 0) return;
    let dirty = false;
    const t = this._elapsedSec;
    for (let i = 0; i < this._maxVentPuffs; i++) {
      const maxAge = this._puffMaxAge[i];
      if (maxAge <= 0) continue;
      dirty = true;
      const nextAge = this._puffAge[i] + dt;
      if (nextAge >= maxAge) {
        this._puffAge[i] = 0;
        this._puffMaxAge[i] = 0;
        this._puffPos[i * 3 + 1] = -99999;
        this._puffParams[i * 4 + 0] = 1.0;
        continue;
      }
      this._puffAge[i] = nextAge;
      const age01 = nextAge / maxAge;
      const phase = this._puffParams[i * 4 + 2];

      // Gentle buoyant turbulent curl as smoke plume rises 12-26m above vent chimney
      const curlX = Math.sin(t * 0.85 + phase + age01 * 4.5) * 0.55;
      const curlZ = Math.cos(t * 0.78 + phase * 1.3 + age01 * 4.2) * 0.55;
      const buoyDecel = 1.0 - age01 * 0.32;

      this._puffPos[i * 3 + 0] += (this._puffVel[i * 3 + 0] + curlX) * dt;
      this._puffPos[i * 3 + 1] += this._puffVel[i * 3 + 1] * buoyDecel * dt;
      this._puffPos[i * 3 + 2] += (this._puffVel[i * 3 + 2] + curlZ) * dt;
      this._puffParams[i * 4 + 0] = age01;
    }

    if (dirty) {
      this.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
      this.ventPlumePoints.geometry.attributes.aPuff.needsUpdate = true;
    }
  }

  /**
   * Synchronize active hydrothermal vent black-smoker clouds, 1800K magma embers,
   * and rising silvery-cyan micro-bubble columns for vents within 260m of camera,
   * plus gentle rising ambient reef micro-bubbles in shallow waters.
   */
  syncHydrothermalVentPlumes(worldVents = [], floatingOrigin = null, dt = 0.016) {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    const rate = Math.max(0.1, this._ventEmissionScale);

    const camW = this.sharedUniforms.uCameraWorldPos.value;
    const ox = this.sharedUniforms.uOriginOffset.value.x;
    const oy = this.sharedUniforms.uOriginOffset.value.y;
    const oz = this.sharedUniforms.uOriginOffset.value.z;
    const maxDistSq = 260.0 * 260.0;

    this._seenVentKeys.clear();
    let activeCount = 0;

    if (Array.isArray(worldVents)) {
      for (let i = 0; i < worldVents.length; i++) {
        const vent = worldVents[i];
        if (!vent) continue;

        const vx = Number.isFinite(vent.x) ? vent.x : (Array.isArray(vent.position) ? vent.position[0] : NaN);
        const vy = Number.isFinite(vent.y) ? vent.y : (Array.isArray(vent.position) ? vent.position[1] : NaN);
        const vz = Number.isFinite(vent.z) ? vent.z : (Array.isArray(vent.position) ? vent.position[2] : NaN);
        if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) continue;

        const dx = vx - camW.x;
        const dy = vy - camW.y;
        const dz = vz - camW.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > maxDistSq) continue;

        activeCount++;
        const key = vent.id != null ? String(vent.id) : `${Math.round(vx)}:${Math.round(vz)}`;
        this._seenVentKeys.add(key);

        let timer = this._ventTimers.get(key);
        if (!timer) {
          timer = {
            smokeCd: Math.random() * 0.12,
            emberCd: Math.random() * 0.25,
            bubbleCd: Math.random() * 0.28,
          };
          this._ventTimers.set(key, timer);
        }

        timer.smokeCd -= safeDt;
        timer.emberCd -= safeDt;
        timer.bubbleCd -= safeDt;

        // Convert vent world coordinates to scene-local coordinates
        if (floatingOrigin && typeof floatingOrigin.worldToScene === 'function') {
          floatingOrigin.worldToScene(vx, vy, vz, _vA);
        } else {
          _vA.set(vx - ox, vy - oy, vz - oz);
        }
        const scale = Number.isFinite(vent.scale) && vent.scale > 0.1 ? vent.scale : 1.0;
        const mouthX = _vA.x;
        const mouthY = _vA.y + 5.2 * scale;
        const mouthZ = _vA.z;

        // 1. Thick overlapping dark mineral black-smoker clouds rising straight from glowing fissures
        if (timer.smokeCd <= 0) {
          timer.smokeCd = (0.075 + Math.random() * 0.025) / rate;
          const puffCount = rate >= 1.05 ? 3 : 2;
          for (let p = 0; p < puffCount; p++) {
            this._spawnVentSmokePuff(
              mouthX + (Math.random() - 0.5) * 0.85 * scale,
              mouthY + (Math.random() - 0.35) * 0.55 * scale,
              mouthZ + (Math.random() - 0.5) * 0.85 * scale,
              {
                baseSize: (2.0 + Math.random() * 1.2) * Math.min(scale, 1.45),
                riseSpeed: 2.3 + Math.random() * 1.25,
                lifeSec: 4.5 + Math.random() * 1.8,
                heat01: 0.95,
              }
            );
          }
        }

        // 2. Glowing 1800K orange magma embers (#ff6b14) near chimney mouths
        if (timer.emberCd <= 0 && distSq < 185 * 185) {
          timer.emberCd = (0.26 + Math.random() * 0.14) / rate;
          this.vfxPool.spawnBurst(
            {
              x: mouthX + (Math.random() - 0.5) * 1.4 * scale,
              y: mouthY - 0.4 * scale,
              z: mouthZ + (Math.random() - 0.5) * 1.4 * scale,
            },
            {
              hex: '#ff6b14',
              hdrBoost: 2.6,
              count: Math.max(2, Math.round(4 * rate)),
              speed: 1.6,
              spread: 0.85,
              upBias: 2.8,
              lifeSec: 1.45,
              gravity: 0.85, // Buoyant upward thermal draft
            }
          );
        }

        // 3. Rising silvery-cyan hydrothermal micro-bubble columns
        if (timer.bubbleCd <= 0 && distSq < 210 * 210) {
          timer.bubbleCd = (0.30 + Math.random() * 0.16) / rate;
          this.vfxPool.spawnBurst(
            {
              x: mouthX + (Math.random() - 0.5) * 2.2 * scale,
              y: _vA.y + 4.8 * scale,
              z: mouthZ + (Math.random() - 0.5) * 2.2 * scale,
            },
            {
              hex: '#a5f3fc',
              hdrBoost: 1.35,
              count: Math.max(2, Math.round(5 * rate)),
              speed: 0.9,
              spread: 0.65,
              upBias: 2.4,
              lifeSec: 2.15,
              gravity: 2.1, // Crisp rising micro-bubble column
            }
          );
        }
      }
    }

    // Prune timers for vents no longer within 260m range
    for (const key of this._ventTimers.keys()) {
      if (!this._seenVentKeys.has(key)) {
        this._ventTimers.delete(key);
      }
    }

    // 4. Gentle rising ambient reef micro-bubbles in shallow sunlit waters (< 95m depth)
    const camDepthM = Math.max(0, -camW.y);
    if (camDepthM < 95.0) {
      this._ambientBubbleCd -= safeDt;
      if (this._ambientBubbleCd <= 0) {
        this._ambientBubbleCd = (0.52 + Math.random() * 0.34) / rate;
        const ang = Math.random() * Math.PI * 2;
        const rad = 14.0 + Math.random() * 26.0;
        const bWorldX = camW.x + Math.cos(ang) * rad;
        const bWorldY = Math.min(-4.0, camW.y - 4.0 - Math.random() * 8.0);
        const bWorldZ = camW.z + Math.sin(ang) * rad;
        if (floatingOrigin && typeof floatingOrigin.worldToScene === 'function') {
          floatingOrigin.worldToScene(bWorldX, bWorldY, bWorldZ, _vB);
        } else {
          _vB.set(bWorldX - ox, bWorldY - oy, bWorldZ - oz);
        }
        this.vfxPool.spawnBurst(_vB, {
          hex: '#bae6fd',
          hdrBoost: 0.85,
          count: Math.max(2, Math.round(3 * rate)),
          speed: 0.42,
          spread: 0.50,
          upBias: 1.50,
          lifeSec: 2.2,
          gravity: 1.55,
        });
      }
    }

    return activeCount;
  }

  /**
   * Dynamically scale marine snow draw range, visible god-ray shaft count,
   * and hydrothermal plume emission rate for 'auto' | 'ultra' | 'high' | 'balanced'.
   */
  setQualityTier(tier = 'auto') {
    const raw = String(tier || 'auto').trim().toLowerCase();
    const key = raw === 'performance' ? 'balanced' : (VFX_QUALITY_TIERS[raw] ? raw : 'auto');
    const cfg = VFX_QUALITY_TIERS[key];
    this.qualityTier = cfg.tier;

    // 1. Scale marine snow GPU Points draw range cleanly with zero buffer reallocation
    const snowCount = Math.max(100, Math.round(this._maxMarineSnowCount * cfg.marineSnowRatio));
    if (this.marineSnowPoints?.geometry) {
      this.marineSnowPoints.geometry.setDrawRange(0, snowCount);
    }

    // 2. Scale visible volumetric god-ray shaft count (ultra: 14, high/auto: 12, balanced: 7)
    this._activeGodRayCount = Math.min(this.godRaySlots.length, cfg.godRayCount);
    for (let i = 0; i < this.godRaySlots.length; i++) {
      this.godRaySlots[i].mesh.visible = i < this._activeGodRayCount;
    }

    // 3. Scale hydrothermal plume & ambient bubble emission rate
    this._ventEmissionScale = cfg.ventEmissionRate;

    return {
      tier: this.qualityTier,
      marineSnowDrawCount: snowCount,
      godRayCount: this._activeGodRayCount,
      ventEmissionRate: this._ventEmissionScale,
    };
  }

  _initSonarShell() {
    const geo = new THREE.SphereGeometry(1.0, 40, 28);
    this.sonarShellMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: this.sharedUniforms.uSonarColor,
        uAlpha: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vViewNrm;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vec3 vn = normalMatrix * normal;
          vViewNrm = vn / max(length(vn), 0.0001);
          vViewDir = (-mvPos.xyz) / max(length(mvPos.xyz), 0.0001);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        varying vec3 vViewNrm;
        varying vec3 vViewDir;
        void main() {
          float ndotv = abs(dot(vViewNrm / max(length(vViewNrm), 0.0001), vViewDir / max(length(vViewDir), 0.0001)));
          float rim = pow(clamp(1.0 - ndotv, 0.0001, 1.0), 4.2);
          float a = rim * uAlpha * 0.16;
          if (a < 0.004) discard;
          gl_FragColor = vec4(clamp(max(uColor * 1.15, vec3(0.0)), vec3(0.0), vec3(2.2)), a);
        }
      `,
    });

    this.sonarShellMesh = new THREE.Mesh(geo, this.sonarShellMat);
    this.sonarShellMesh.name = 'Ironreef_SonarAcousticShell';
    this.sonarShellMesh.visible = false;
    this.sonarShellMesh.frustumCulled = false;
    this.sonarShellMesh.userData.isVFX = true;
    this.root.add(this.sonarShellMesh);
  }

  /**
   * Attach dual shoulder 3200K tungsten volumetric floodlight cones + optional pooled SpotLights
   * directly onto a Diver-Mech's Three.js root Object3D.
   */
  attachMechFloodlights(mechId, mechRoot, {
    useSpotLights = true,
    shoulderOffsetX = 0.92,
    shoulderOffsetY = 3.25,
    shoulderOffsetZ = -0.55,
    beamLength = 32.0,
    beamRadius = 6.2,
    colorHex = '#ffdfa3',
    enabled = true,
  } = {}) {
    if (!mechRoot) return null;
    if (this._floodlights.has(mechId)) {
      this.detachMechFloodlights(mechId);
    }

    const group = new THREE.Group();
    group.name = `Ironreef_Floodlights_${mechId}`;

    // Cone geometry oriented along -Z (mech forward!)
    const coneGeo = new THREE.CylinderGeometry(0.18, beamRadius, beamLength, 20, 1, true);
    coneGeo.translate(0, -beamLength * 0.5, 0);
    coneGeo.rotateX(-Math.PI * 0.5); // apex at 0, widens toward -Z

    const leftMat = createVolumetricBeamMaterial({
      colorHex,
      opacity: 0.16,
      fresnelPower: 2.0,
      axialStart: 0.08,
      axialEnd: 0.94,
    });
    const rightMat = leftMat.clone();

    const leftCone = new THREE.Mesh(coneGeo, leftMat);
    leftCone.position.set(-shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
    leftCone.userData.isVFX = true;

    const rightCone = new THREE.Mesh(coneGeo, rightMat);
    rightCone.position.set(shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
    rightCone.userData.isVFX = true;

    group.add(leftCone, rightCone);

    let leftSpot = null;
    let rightSpot = null;
    if (useSpotLights) {
      leftSpot = new THREE.SpotLight(colorHex, 28.0, 95, Math.PI * 0.24, 0.65, 1.35);
      leftSpot.position.set(-shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
      leftSpot.target.position.set(-shoulderOffsetX * 0.35, shoulderOffsetY - 1.5, shoulderOffsetZ - 26);
      leftSpot.castShadow = false;
      group.add(leftSpot, leftSpot.target);

      rightSpot = new THREE.SpotLight(colorHex, 28.0, 95, Math.PI * 0.24, 0.65, 1.35);
      rightSpot.position.set(shoulderOffsetX, shoulderOffsetY, shoulderOffsetZ);
      rightSpot.target.position.set(shoulderOffsetX * 0.35, shoulderOffsetY - 1.5, shoulderOffsetZ - 26);
      rightSpot.castShadow = false;
      group.add(rightSpot, rightSpot.target);
    }

    group.visible = Boolean(enabled);
    mechRoot.add(group);

    const rec = {
      group,
      mechRoot,
      leftCone,
      rightCone,
      leftMat,
      rightMat,
      leftSpot,
      rightSpot,
      enabled: Boolean(enabled),
      hasSpotLights: Boolean(useSpotLights),
    };
    this._floodlights.set(mechId, rec);
    return rec;
  }

  detachMechFloodlights(mechId) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return;
    if (rec.group.parent) rec.group.parent.remove(rec.group);
    rec.leftCone.geometry.dispose();
    rec.leftMat.dispose();
    rec.rightMat.dispose();
    this._floodlights.delete(mechId);
  }

  setFloodlightsEnabled(mechId, enabled) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return false;
    rec.enabled = Boolean(enabled);
    rec.group.visible = rec.enabled;
    return rec.enabled;
  }

  toggleFloodlights(mechId) {
    const rec = this._floodlights.get(mechId);
    if (!rec) return false;
    return this.setFloodlightsEnabled(mechId, !rec.enabled);
  }

  /**
   * Update 64-segment hydro-jet cavitation bubble ribbon trails for a diver-mech.
   */
  updateMechWake(mechId, scenePos, forwardDir, rightDir, speedMps = 0, isBoosting = false, accentHex = '#22d3ee') {
    let pair = this._mechWakes.get(mechId);
    if (!pair) {
      pair = {
        left: new SlashRibbonTrail(this.root, {
          controlPoints: 14,
          renderSegments: 64,
          hex: accentHex,
          edgeHex: '#e0f2fe',
        }),
        right: new SlashRibbonTrail(this.root, {
          controlPoints: 14,
          renderSegments: 64,
          hex: accentHex,
          edgeHex: '#e0f2fe',
        }),
      };
      this._mechWakes.set(mechId, pair);
    }

    const active = speedMps > 2.6 || isBoosting;
    if (!active) {
      pair.left.pushSample(_vA, _vB, false);
      pair.right.pushSample(_vA, _vB, false);
      return;
    }

    const px = Array.isArray(scenePos) ? scenePos[0] : scenePos.x;
    const py = Array.isArray(scenePos) ? scenePos[1] : scenePos.y;
    const pz = Array.isArray(scenePos) ? scenePos[2] : scenePos.z;
    const fx = Array.isArray(forwardDir) ? forwardDir[0] : forwardDir.x;
    const fy = Array.isArray(forwardDir) ? forwardDir[1] : forwardDir.y;
    const fz = Array.isArray(forwardDir) ? forwardDir[2] : forwardDir.z;
    const rx = Array.isArray(rightDir) ? rightDir[0] : rightDir.x;
    const ry = Array.isArray(rightDir) ? rightDir[1] : rightDir.y;
    const rz = Array.isArray(rightDir) ? rightDir[2] : rightDir.z;

    const width = isBoosting ? 0.68 : THREE.MathUtils.clamp(speedMps * 0.026, 0.22, 0.52);
    const backDist = 1.45;
    const jetHeight = 2.55;

    // Left thruster nozzle wake
    _vA.set(px - fx * backDist - rx * 0.88, py + jetHeight, pz - fz * backDist - rz * 0.88);
    _vB.set(_vA.x - rx * width, _vA.y - width * 0.25, _vA.z - rz * width);
    pair.left.pushSample(_vA, _vB, true);

    // Right thruster nozzle wake
    _vA.set(px - fx * backDist + rx * 0.88, py + jetHeight, pz - fz * backDist + rz * 0.88);
    _vB.set(_vA.x + rx * width, _vA.y - width * 0.25, _vA.z + rz * width);
    pair.right.pushSample(_vA, _vB, true);
  }

  /**
   * Update 64-segment cavitation ribbon wake behind homing torpedoes or harpoon darts.
   */
  updateProjectileWake(projId, scenePos, velDir, { hex = '#38bdf8', edgeHex = '#ffffff', halfWidth = 0.24 } = {}) {
    let rec = this._projectileWakes.get(projId);
    if (!rec) {
      rec = {
        trail: new SlashRibbonTrail(this.root, {
          controlPoints: 10,
          renderSegments: 64,
          hex,
          edgeHex,
        }),
        lastSeen: this._elapsedSec,
      };
      this._projectileWakes.set(projId, rec);
    }
    rec.lastSeen = this._elapsedSec;

    const px = Array.isArray(scenePos) ? scenePos[0] : scenePos.x;
    const py = Array.isArray(scenePos) ? scenePos[1] : scenePos.y;
    const pz = Array.isArray(scenePos) ? scenePos[2] : scenePos.z;
    _vC.set(
      Array.isArray(velDir) ? velDir[0] : velDir.x,
      Array.isArray(velDir) ? velDir[1] : velDir.y,
      Array.isArray(velDir) ? velDir[2] : velDir.z
    );
    if (_vC.lengthSq() < 1e-4) _vC.set(0, 0, -1);
    else _vC.normalize();

    // Build stable perpendicular vector for ribbon width
    _vA.crossVectors(_vC, _vUp);
    if (_vA.lengthSq() < 1e-4) _vA.set(1, 0, 0);
    else _vA.normalize();

    _vB.set(px + _vA.x * halfWidth, py + _vA.y * halfWidth, pz + _vA.z * halfWidth);
    _vA.set(px - _vA.x * halfWidth, py - _vA.y * halfWidth, pz - _vA.z * halfWidth);
    rec.trail.pushSample(_vA, _vB, true);
  }

  pruneStaleProjectileWakes(maxIdleSec = 0.22) {
    for (const [id, rec] of this._projectileWakes.entries()) {
      if (this._elapsedSec - rec.lastSeen > maxIdleSec) {
        rec.trail.pushSample(_vA, _vB, false);
        this.root.remove(rec.trail.mesh, rec.trail.edgeMesh);
        rec.trail.mesh.geometry.dispose();
        rec.trail.mesh.material.dispose();
        rec.trail.edgeMesh.material.dispose();
        this._projectileWakes.delete(id);
      }
    }
  }

  /**
   * Emit seabed silt bursts when skimming < 3m above seabed terrain.
   */
  emitSeabedSkimSilt(mechId, mechScenePos, seabedY, speedMps, dt, biomeId = 'coral_shelf') {
    const prevCd = this._siltCooldowns.get(mechId) || 0;
    const nextCd = Math.max(0, prevCd - dt);
    this._siltCooldowns.set(mechId, nextCd);

    const px = Array.isArray(mechScenePos) ? mechScenePos[0] : mechScenePos.x;
    const py = Array.isArray(mechScenePos) ? mechScenePos[1] : mechScenePos.y;
    const pz = Array.isArray(mechScenePos) ? mechScenePos[2] : mechScenePos.z;
    const clearance = py - seabedY;
    if (clearance >= 3.0 || speedMps < 3.5 || nextCd > 0) return false;

    this._siltCooldowns.set(mechId, 0.09);
    const biomeColorMap = {
      coral_shelf: '#99d5cf',
      kelp_forest: '#4b8f7b',
      sunken_wreck: '#6e7c85',
      basalt_canyon: '#435266',
      hydrothermal_trench: '#5c4b42',
    };
    this.vfxPool.spawnBurst(
      { x: px, y: seabedY + 0.35, z: pz },
      {
        hex: biomeColorMap[biomeId] || '#7fb3b8',
        hdrBoost: 0.75,
        count: 10,
        speed: 3.2 + Math.min(speedMps * 0.14, 3.5),
        spread: 1.35,
        upBias: 1.4,
        lifeSec: 0.95,
        gravity: -0.6, // Suspended neutrally-drifting underwater silt
      }
    );
    return true;
  }

  /**
   * Glowing cabled Anchor-Harpoon tether beam connecting diver-mech winch to latched rock/enemy.
   */
  updateHarpoonTether(tetherId, startScenePos, endScenePos, tension01 = 0.65, active = true) {
    let rec = this._tethers.get(tetherId);
    if (!active) {
      if (rec) rec.group.visible = false;
      return;
    }

    if (!rec) {
      const group = new THREE.Group();
      group.name = `Ironreef_HarpoonTether_${tetherId}`;

      const coreGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.0, 10, 1, true);
      coreGeo.translate(0, 0.5, 0);
      coreGeo.rotateX(Math.PI * 0.5);

      const sheathGeo = new THREE.CylinderGeometry(0.16, 0.14, 1.0, 12, 1, true);
      sheathGeo.translate(0, 0.5, 0);
      sheathGeo.rotateX(Math.PI * 0.5);

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const pulseMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: this.sharedUniforms.uTime,
          uColor: { value: new THREE.Color('#22d3ee') },
          uTension: { value: 0.65 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec3 uColor;
          uniform float uTension;
          varying vec2 vUv;
          void main() {
            float wave = 0.5 + 0.5 * sin(vUv.y * 36.0 - uTime * (14.0 + uTension * 12.0));
            float pulse = smoothstep(0.35, 0.95, wave);
            float alpha = 0.25 + 0.65 * pulse;
            vec3 col = mix(uColor, vec3(1.0, 0.72, 0.24), clamp(uTension * 0.65, 0.0, 0.85)) * (1.2 + pulse * 1.4);
            gl_FragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(6.0)), alpha);
          }
        `,
      });

      const cableMesh = new THREE.Mesh(coreGeo, coreMat);
      const pulseMesh = new THREE.Mesh(sheathGeo, pulseMat);
      cableMesh.userData.isVFX = true;
      pulseMesh.userData.isVFX = true;
      group.add(cableMesh, pulseMesh);
      this.root.add(group);
      rec = { group, cableMesh, pulseMesh, coreMat, pulseMat };
      this._tethers.set(tetherId, rec);
    }

    _vA.set(
      Array.isArray(startScenePos) ? startScenePos[0] : startScenePos.x,
      Array.isArray(startScenePos) ? startScenePos[1] : startScenePos.y,
      Array.isArray(startScenePos) ? startScenePos[2] : startScenePos.z
    );
    _vB.set(
      Array.isArray(endScenePos) ? endScenePos[0] : endScenePos.x,
      Array.isArray(endScenePos) ? endScenePos[1] : endScenePos.y,
      Array.isArray(endScenePos) ? endScenePos[2] : endScenePos.z
    );

    const dist = Math.max(0.25, _vA.distanceTo(_vB));
    rec.group.visible = true;
    rec.group.position.copy(_vA);
    rec.group.lookAt(_vB);
    rec.cableMesh.scale.set(1, 1, dist);
    rec.pulseMesh.scale.set(1 + tension01 * 0.35, 1 + tension01 * 0.35, dist);
    rec.pulseMat.uniforms.uTension.value = THREE.MathUtils.clamp(tension01, 0, 1);
  }

  /**
   * Attach a hollow-core `createAnimeKiAura()` stagger/overdrive rim around a mech or boss
   * (zero milky opaque shell over the torso/visor).
   */
  attachOverdriveAura(entityId, targetRoot, { radius = 2.1, height = 5.2, mode = 'overdrive' } = {}) {
    if (!targetRoot) return null;
    if (this._auras.has(entityId)) {
      this.detachOverdriveAura(entityId);
    }
    const isStagger = mode === 'stagger';
    const aura = createAnimeKiAura({
      innerColor: isStagger ? 0xfef08a : 0xe0f2fe,
      outerColor: isStagger ? 0xf59e0b : 0x22d3ee,
      radius,
      height,
      intensity: 1.45,
    });
    aura.group.traverse((o) => {
      o.userData.isVFX = true;
    });
    aura.setActive(false);
    targetRoot.add(aura.group);
    const rec = { aura, root: targetRoot, mode };
    this._auras.set(entityId, rec);
    return aura;
  }

  setOverdriveAuraState(entityId, active, mode = 'overdrive') {
    const rec = this._auras.get(entityId);
    if (!rec) return;
    if (mode !== rec.mode) {
      rec.mode = mode;
      if (mode === 'stagger') {
        rec.aura.setColors(0xfef08a, 0xf97316);
      } else {
        rec.aura.setColors(0xe0f2fe, 0x22d3ee);
      }
    }
    rec.aura.setActive(Boolean(active));
  }

  detachOverdriveAura(entityId) {
    const rec = this._auras.get(entityId);
    if (!rec) return;
    if (rec.aura.group.parent) rec.aura.group.parent.remove(rec.aura.group);
    this._auras.delete(entityId);
  }

  /**
   * Spawn underwater cavitation impact burst + shockwave ring + 12-ray flare.
   */
  spawnCavitationImpact(scenePos, camera = null, { hex = '#22d3ee', isCrit = false, radius = 5.5 } = {}) {
    this.vfxPool.spawnBurst(scenePos, {
      hex,
      hdrBoost: isCrit ? 3.2 : 2.0,
      count: isCrit ? 34 : 18,
      speed: isCrit ? 9.5 : 6.0,
      spread: 1.1,
      upBias: 1.2,
      lifeSec: 0.62,
      gravity: 1.4, // Buoyant cavitation bubbles drift upward!
    });
    this.vfxPool.spawnShockwaveRing(scenePos, {
      hex: isCrit ? '#f59e0b' : hex,
      maxRadius: isCrit ? radius * 1.45 : radius,
      durationSec: isCrit ? 0.48 : 0.34,
      yOffset: 0.0,
    });
    this.vfxPool.spawnImpactFlare(scenePos, camera, {
      hex: isCrit ? '#ffd28a' : '#bae6fd',
      scale: isCrit ? 3.4 : 2.1,
      durationSec: 0.18,
    });
  }

  /**
   * Shift all scene-local VFX buffers when FloatingOriginManager recenters by (dx, dy, dz).
   */
  onOriginShift(dx, dy, dz) {
    // 1. Shift particle positions inside AAAVFXPool
    const pPos = this.vfxPool.pPos;
    for (let i = 0; i < this.vfxPool.maxParticles; i++) {
      if (this.vfxPool.pLife[i] <= 0) continue;
      pPos[i * 3 + 0] -= dx;
      pPos[i * 3 + 1] -= dy;
      pPos[i * 3 + 2] -= dz;
    }
    for (const r of this.vfxPool.rings) {
      if (r.active) r.mesh.position.set(r.mesh.position.x - dx, r.mesh.position.y - dy, r.mesh.position.z - dz);
    }
    for (const f of this.vfxPool.flares) {
      if (f.active) f.mesh.position.set(f.mesh.position.x - dx, f.mesh.position.y - dy, f.mesh.position.z - dz);
    }
    for (const tg of this.vfxPool.telegraphs) {
      if (tg.active) tg.group.position.set(tg.group.position.x - dx, tg.group.position.y - dy, tg.group.position.z - dz);
    }
    for (const cr of this.vfxPool.crescents) {
      if (cr.active) cr.mesh.position.set(cr.mesh.position.x - dx, cr.mesh.position.y - dy, cr.mesh.position.z - dz);
    }

    // 2. Shift active hydrothermal black-smoker billowing puffs cleanly across origin recenter
    if (this._puffPos && this._puffMaxAge) {
      let puffDirty = false;
      for (let i = 0; i < this._maxVentPuffs; i++) {
        if (this._puffMaxAge[i] <= 0) continue;
        this._puffPos[i * 3 + 0] -= dx;
        this._puffPos[i * 3 + 1] -= dy;
        this._puffPos[i * 3 + 2] -= dz;
        puffDirty = true;
      }
      if (puffDirty && this.ventPlumePoints?.geometry?.attributes?.position) {
        this.ventPlumePoints.geometry.attributes.position.needsUpdate = true;
      }
    }

    // 3. Shift ribbon trail control point histories cleanly so wakes never streak across screen
    const shiftTrail = (trail) => {
      for (let i = 0; i < trail.baseHistory.length; i++) {
        trail.baseHistory[i].x -= dx;
        trail.baseHistory[i].y -= dy;
        trail.baseHistory[i].z -= dz;
      }
      for (let i = 0; i < trail.tipHistory.length; i++) {
        trail.tipHistory[i].x -= dx;
        trail.tipHistory[i].y -= dy;
        trail.tipHistory[i].z -= dz;
      }
    };
    for (const pair of this._mechWakes.values()) {
      shiftTrail(pair.left);
      shiftTrail(pair.right);
    }
    for (const rec of this._projectileWakes.values()) {
      shiftTrail(rec.trail);
    }
  }

  /**
   * Return all active 64-segment SlashRibbonTrails for `auditSceneVisualFidelity({ ribbonTrails })`.
   */
  getAllRibbonTrails() {
    const out = [];
    for (const pair of this._mechWakes.values()) {
      out.push(pair.left, pair.right);
    }
    for (const rec of this._projectileWakes.values()) {
      out.push(rec.trail);
    }
    return out;
  }

  setSurfaceCanopySuppressed(suppressed) {
    this._suppressSurfaceCanopy = Boolean(suppressed);
    if (this.surfaceMesh) {
      this.surfaceMesh.visible = !this._suppressSurfaceCanopy;
    }
  }

  /**
   * Per-frame update syncing ocean surface, sun-angled god rays, marine snow, floodlights,
   * hydrothermal vent plumes, sonar shell, overdrive auras, and pooled combat VFX.
   */
  update(dt, elapsedSec, cameraScenePos, { highVisibilityMode = false } = {}) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    this._elapsedSec = elapsedSec;

    const cx = Array.isArray(cameraScenePos) ? cameraScenePos[0] : (cameraScenePos?.x ?? 0);
    const cy = Array.isArray(cameraScenePos) ? cameraScenePos[1] : (cameraScenePos?.y ?? -18);
    const cz = Array.isArray(cameraScenePos) ? cameraScenePos[2] : (cameraScenePos?.z ?? 0);
    const ox = this.sharedUniforms.uOriginOffset.value.x;
    const oy = this.sharedUniforms.uOriginOffset.value.y;
    const oz = this.sharedUniforms.uOriginOffset.value.z;
    const worldDepthM = Math.max(0, -(cy + oy));

    // 1. Keep Snell's-window ocean canopy centered on camera XZ at true world Y=0 (scene Y = -oy)
    this.surfaceMesh.position.set(cx, -oy, cz);
    this.surfaceMesh.visible = !this._suppressSurfaceCanopy && worldDepthM < 142.0;

    // 2. Update sun-aligned Fresnel-faded god-ray shafts (active in sunlit coral & kelp depths)
    const godRayEnabled = this.sharedUniforms.uEnableGodRays.value > 0.5;
    const depthFade = 1.0 - THREE.MathUtils.smoothstep(worldDepthM, 42.0, 155.0);
    const causticStrength = this.sharedUniforms.uCausticStrength.value;
    const godRayAlpha = godRayEnabled ? 0.16 * depthFade * Math.min(1.2, causticStrength) : 0.0;
    this.godRayGroup.visible = godRayAlpha > 0.004 && this._activeGodRayCount > 0;
    if (this.godRayGroup.visible) {
      this.godRayMat.uniforms.uTime.value = elapsedSec;
      this.godRayMat.uniforms.uOpacity.value = godRayAlpha;
      this.godRayMat.uniforms.uColor.value
        .copy(this.sharedUniforms.uSunColor.value)
        .lerp(this.sharedUniforms.uWaterColor.value, 0.38);

      // Slant volumetric sun-shaft cones dynamically parallel to uSunDir downward from y = 0
      _vA.copy(this.sharedUniforms.uSunDir.value);
      if (_vA.lengthSq() < 1e-6) {
        _vA.set(0.32, 0.91, 0.26);
      }
      _vA.normalize();
      // Refracted underwater sun ray direction descending from surface y = 0
      _vB.set(-_vA.x * 0.82, -Math.max(0.28, Math.abs(_vA.y)), -_vA.z * 0.82).normalize();
      _quat.setFromUnitVectors(_vDown, _vB);

      // Offset surface anchor slightly sunward so slanted shafts pass right through the camera's sightline
      const sunLeadX = _vA.x * Math.min(worldDepthM, 75.0) * 0.65;
      const sunLeadZ = _vA.z * Math.min(worldDepthM, 75.0) * 0.65;
      const anchorX = Math.floor((cx + ox + sunLeadX) / 36.0) * 36.0 - ox;
      const anchorZ = Math.floor((cz + oz + sunLeadZ) / 36.0) * 36.0 - oz;
      for (let i = 0; i < this.godRaySlots.length; i++) {
        const slot = this.godRaySlots[i];
        const visible = i < this._activeGodRayCount;
        slot.mesh.visible = visible;
        if (!visible) continue;
        const driftX = Math.sin(elapsedSec * 0.24 + slot.phase) * 3.8;
        const driftZ = Math.cos(elapsedSec * 0.19 + slot.phase) * 3.8;
        const widthPulse = 1.0 + 0.08 * Math.sin(elapsedSec * 0.72 + slot.phase);
        slot.mesh.scale.set(slot.baseScaleXZ * widthPulse, slot.baseScaleY, slot.baseScaleXZ * widthPulse);
        slot.mesh.position.set(anchorX + slot.offsetX + driftX, -oy - 0.35, anchorZ + slot.offsetZ + driftZ);
        slot.mesh.quaternion.copy(_quat);
      }
    }

    // 3. Update GPU-wrapped Marine Snow & Bioluminescent Plankton
    this.marineSnowPoints.visible = this.sharedUniforms.uEnableMarineSnow.value > 0.5;
    if (this.marineSnowPoints.visible) {
      this.marineSnowMat.uniforms.uCameraScenePos.value.set(cx, cy, cz);
    }

    // 4. Scale shoulder floodlight intensity smoothly with depth & High-Visibility toggle
    const depthBoost = THREE.MathUtils.smoothstep(worldDepthM, 60.0, 280.0);
    const spotPower = (highVisibilityMode ? 48.0 : 28.0) * (0.75 + depthBoost * 1.15);
    const beamOpacity = (highVisibilityMode ? 0.22 : 0.14) * (0.65 + depthBoost * 0.95);
    for (const rec of this._floodlights.values()) {
      if (!rec.enabled) continue;
      rec.leftMat.uniforms.uOpacity.value = beamOpacity;
      rec.rightMat.uniforms.uOpacity.value = beamOpacity;
      if (rec.leftSpot) rec.leftSpot.intensity = spotPower;
      if (rec.rightSpot) rec.rightSpot.intensity = spotPower;
    }

    // 5. Update 3D Expanding Sonar Acoustic Shell (hide when camera is inside so it never veils the lens)
    const sonarEnabled = this.sharedUniforms.uEnableSonarWave.value > 0.5;
    const sAlpha = this.sharedUniforms.uSonarAlpha.value;
    const sRad = this.sharedUniforms.uSonarRadius.value;
    if (sonarEnabled && sAlpha > 0.01 && sRad > 1.0) {
      const so = this.sharedUniforms.uSonarOrigin.value;
      const sx = so.x - ox;
      const sy = so.y - oy;
      const sz = so.z - oz;
      const camDist = Math.hypot(cx - sx, cy - sy, cz - sz);
      if (camDist > sRad * 1.15) {
        this.sonarShellMesh.visible = true;
        this.sonarShellMesh.position.set(sx, sy, sz);
        this.sonarShellMesh.scale.setScalar(sRad);
        this.sonarShellMat.uniforms.uAlpha.value = sAlpha;
      } else {
        this.sonarShellMesh.visible = false;
      }
    } else {
      this.sonarShellMesh.visible = false;
    }

    // 6. Update Hollow-Core Overdrive / Stagger Auras
    for (const rec of this._auras.values()) {
      rec.aura.update(safeDt, elapsedSec);
    }

    // 7. Advance hydrothermal black-smoker billowing plumes, prune stale wakes & step pooled VFX
    this._updateVentPlumePuffs(safeDt);
    this.pruneStaleProjectileWakes();
    this.vfxPool.update(safeDt);
  }

  dispose() {
    this.surfaceMesh.geometry.dispose();
    this.surfaceMat.dispose();
    if (this.godRaySlots.length > 0) {
      this.godRaySlots[0].mesh.geometry.dispose();
    }
    this.godRayMat.dispose();
    this.marineSnowPoints.geometry.dispose();
    this.marineSnowMat.dispose();
    if (this.ventPlumePoints) {
      this.ventPlumePoints.geometry.dispose();
      this.ventPlumeMat.dispose();
    }
    this.sonarShellMesh.geometry.dispose();
    this.sonarShellMat.dispose();
    for (const id of Array.from(this._floodlights.keys())) {
      this.detachMechFloodlights(id);
    }
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
