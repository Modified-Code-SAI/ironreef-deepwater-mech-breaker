// Deterministic boundless open-ocean world bathymetry, biome field & sector landmark generator.
// Identical on Host, Clients, Web Workers, and Headless Bot QA. Zero DOM / Zero Three.js.

import {
  ATM_PA,
  BIOMES,
  DEPTH_SHELVES,
  EXTRACTION_WINCH_SEC,
  GRAVITY,
  SECTOR_SIZE,
  WATER_DENSITY,
  getBiomeForDepth,
  getShelfTierForDepth,
} from './constants.mjs';
import { clamp, fbm2D, hash2i, mulberry32, ridge2D, smoothstep, worley2D } from './prng.mjs';
import {
  getSectorDynamicHazards,
  getSectorHeroLandmarks,
  sampleDynamicHazardsAt,
} from './v2_landmarks_hazards.mjs';
import { computeGroundedPlacement } from './v11_grounding_math.mjs';

/**
 * Compute ambient hydrostatic pressure (Pa) and crush-depth stress ratio.
 */
export function computeHydrostaticPressure(depthM, ratedDepthM = 500) {
  const d = Math.max(0, depthM);
  const pressurePa = ATM_PA + WATER_DENSITY * GRAVITY * d;
  const atm = pressurePa / ATM_PA;
  const excessM = Math.max(0, d - ratedDepthM);
  const crushStress = excessM > 0 ? clamp(excessM / 140.0, 0, 2.0) : 0;
  return {
    depthM: d,
    pressurePa,
    atm,
    crushStress,
    isCrushing: excessM > 0,
  };
}

/**
 * Apply smoothstep-rounded bathymetric terracing so reef shelves form dramatic
 * drop-off benches without creating vertical spikes that break normal[1] >= 0.20.
 */
function applySmoothTerrace(depth, stepM, strength) {
  if (strength <= 0.0001) return depth;
  const u = depth / stepM;
  const base = Math.floor(u);
  const frac = u - base;
  // Gentle rounded bench tread + smooth slope riser (max derivative ~1.88 * strength + (1-strength))
  const stepped = smoothstep(0.16, 0.84, frac);
  return (base + frac + (stepped - frac) * strength) * stepM;
}

/**
 * Pure deterministic seabed height evaluation at arbitrary double-precision (wx, wz).
 * No invisible walls or coordinate clamps: players can swim infinitely in any direction.
 * Expands from sunlit coral shelf (-26.8m plateau) -> kelp ridge (-70..-175m) -> twilight dreadnoughts
 * (-175..-350m, ALL explorable with Mk I suit!) -> Midnight Abyssal Chasm (-350..-750m) ->
 * Abyssal Trench (-750..-1,350m) -> Hadopelagic Void (-1,350..-1,850m) with zero volcanic areas.
 */
export function sampleSeabedHeight(wx, wz, seed = 1337) {
  const macro = fbm2D(wx * 0.00058, wz * 0.00058, seed + 17, 3);
  const shelfBand = clamp(0.5 + macro * 0.65, 0, 1);

  const rOrigin = Math.hypot(wx, wz);

  // Broad deep abyssal trench axis sweeping toward (-Z/+X) from Midnight Chasm (-350m) down to Hadopelagic Floor (-1,850m)
  const tx = wx - 380.0;
  const tz = wz + 660.0;
  const trenchAcross = tx * 0.72 + tz * 0.69;
  const trenchAlong = -tx * 0.69 + tz * 0.72;
  const heroTrenchCarve =
    Math.exp(-((trenchAcross * trenchAcross) / (340.0 * 340.0)) - ((trenchAlong * trenchAlong) / (680.0 * 680.0))) *
    smoothstep(240.0, 620.0, rOrigin);

  // Secondary ultra-deep oceanic basin gradient beyond 420m so players can descend naturally in ANY compass direction!
  const outerAbyss = smoothstep(320.0, 920.0, rOrigin);
  const hadalFloorBand = smoothstep(760.0, 1380.0, rOrigin);

  // Worley tectonic fracture canyons (broad navigable walls keeping normal[1] >= 0.24 everywhere)
  const wCell = worley2D(wx * 0.0012, wz * 0.0012, seed + 409);
  const canyonCarve = 1.0 - smoothstep(0.02, 0.56, wCell.edge);
  const originCalm = smoothstep(140, 420, rOrigin);

  const reefRidge = ridge2D(wx * 0.0058, wz * 0.0058, seed + 823, 3);
  const cragDetail = ridge2D(wx * 0.0145, wz * 0.0145, seed + 1237, 2);
  const sandRipples = fbm2D(wx * 0.026, wz * 0.026, seed + 1601, 2);

  let depth = 18.0 + Math.pow(shelfBand, 1.38) * 380.0;
  depth += outerAbyss * (290.0 + shelfBand * 440.0);
  depth += hadalFloorBand * (560.0 + shelfBand * 380.0);
  depth += canyonCarve * originCalm * (120.0 + shelfBand * 240.0);
  depth += heroTrenchCarve * 720.0;
  depth -= reefRidge * (28.0 + (1.0 - shelfBand) * 20.0);
  const cragWeight = 0.32 + 0.68 * smoothstep(0.28, 0.78, reefRidge);
  depth -= (cragDetail - 0.38) * 8.5 * cragWeight;
  depth += sandRipples * 3.2;

  // Apply smooth terraced coral reef drop-off benches across upper/mid shelf depths (16..220m)
  const terraceBand = smoothstep(14.0, 26.0, depth) * (1.0 - smoothstep(160.0, 250.0, depth));
  depth = applySmoothTerrace(depth, 15.0, terraceBand * 0.42);

  // Curated scenic Title/spawn reef plateau around (0, 0) (-24m..-30m sunlit shelf)
  const spawnShelfMask = 1.0 - smoothstep(26.0, 74.0, rOrigin);
  const plateauRelief = 26.8 + sandRipples * 1.2 - (cragDetail - 0.42) * 1.6;
  depth = depth * (1.0 - spawnShelfMask) + plateauRelief * spawnShelfMask;
  const rDock = Math.min(rOrigin, Math.hypot(wx - 15.0, wz));
  const dockPadFlat = 1.0 - smoothstep(5.5, 10.5, rDock);
  depth = depth * (1.0 - dockPadFlat) + 26.88 * dockPadFlat;

  // Lush kelp_forest ridge sightline stepping down smoothly toward -Z at 55..135m
  const kelpSightZ = smoothstep(-34.0, -72.0, wz) * (1.0 - smoothstep(-132.0, -245.0, wz));
  const kelpSightX = 1.0 - smoothstep(48.0, 165.0, Math.abs(wx));
  const kelpCorridorMask = kelpSightZ * kelpSightX;
  const sideRidgeL = Math.exp(-(((wx + 54.0) * (wx + 54.0)) / (30.0 * 30.0)));
  const sideRidgeR = Math.exp(-(((wx - 54.0) * (wx - 54.0)) / (30.0 * 30.0)));
  const kelpFlankRidge = kelpSightZ * (sideRidgeL + sideRidgeR);
  const kelpDrop = smoothstep(-52.0, -135.0, wz);
  const kelpTargetDepth = 60.0 + kelpDrop * 44.0 - kelpFlankRidge * 13.5 + sandRipples * 2.0 - (cragDetail - 0.4) * 3.2;
  depth = depth * (1.0 - kelpCorridorMask * 0.90) + kelpTargetDepth * (kelpCorridorMask * 0.90);

  // Keep seabed submerged below navigable ceiling (-12m) down to -1,850m Hadopelagic Trench Floor
  depth = clamp(depth, 12.0, 1850.0);
  return -depth;
}

/**
 * Full deterministic ocean world sample at (wx, wz, seed).
 */
export function sampleOceanWorld(wx, wz, seed = 1337) {
  const seabedY = sampleSeabedHeight(wx, wz, seed);
  const eps = 2.0;
  const hL = sampleSeabedHeight(wx - eps, wz, seed);
  const hR = sampleSeabedHeight(wx + eps, wz, seed);
  const hD = sampleSeabedHeight(wx, wz - eps, seed);
  const hU = sampleSeabedHeight(wx, wz + eps, seed);

  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  const normal = [nx / nLen, ny / nLen, nz / nLen];
  const slope = 1.0 - normal[1]; // 0 = flat, 1 = vertical cliff

  const depthM = -seabedY;
  const biome = getBiomeForDepth(depthM);

  // Subsea current slipstream (stronger along canyon floors & drop-offs)
  const currAngle = fbm2D(wx * 0.0028, wz * 0.0028, seed + 5501, 2) * Math.PI * 2;
  const canyonBoost = biome.id === 'basalt_canyon' ? 4.2 : (biome.id === 'abyssal_trench' || biome.id === 'hadal_void') ? 2.1 : 1.15;
  const currMag = (0.45 + Math.abs(fbm2D(wx * 0.004, wz * 0.004, seed + 6101, 2))) * canyonBoost;
  const currentVec = [
    Math.cos(currAngle) * currMag,
    0.0,
    Math.sin(currAngle) * currMag,
  ];

  // Biome flora, benthic ecology & bioluminescence weights
  const coralDensity = biome.id === 'coral_shelf' ? clamp(1.0 - slope * 2.2, 0.1, 1.0) : 0;

  // Giant kelp thrives from shallow drop-offs (24m) through deep emerald kelp forests (150m)
  const kelpDepthBand = smoothstep(22.0, 38.0, depthM) * (1.0 - smoothstep(134.0, 154.0, depthM));
  const kelpNoise = 0.52 + 0.48 * fbm2D(wx * 0.014, wz * 0.014, seed + 7717, 2);
  const kelpDensity =
    kelpDepthBand > 0.001
      ? clamp(kelpDepthBand * (1.0 - slope * 1.65) * kelpNoise, 0, 1)
      : 0;

  // Eelgrass & seagrass meadows on 12..68m shelves/hollows with gentle slope (< 0.35)
  const seagrassDepth = smoothstep(11.0, 17.0, depthM) * (1.0 - smoothstep(54.0, 70.0, depthM));
  const seagrassSlope = 1.0 - smoothstep(0.16, 0.36, slope);
  const seagrassPatch = 0.48 + 0.52 * fbm2D(wx * 0.022, wz * 0.022, seed + 8311, 2);
  const seagrassDensity = clamp(seagrassDepth * seagrassSlope * clamp(seagrassPatch * 1.2, 0, 1), 0, 1);

  // Gorgonian sea-fans clinging to 16..95m coral ledges & 0.12..0.55 slopes
  const seaFanDepth = smoothstep(14.0, 22.0, depthM) * (1.0 - smoothstep(78.0, 99.0, depthM));
  const seaFanSlope = smoothstep(0.08, 0.20, slope) * (1.0 - smoothstep(0.46, 0.60, slope));
  const seaFanPatch = 0.5 + 0.5 * fbm2D(wx * 0.026, wz * 0.026, seed + 8849, 2);
  const seaFanDensity = clamp(seaFanDepth * (0.24 + 0.76 * seaFanSlope) * clamp(seaFanPatch * 1.25, 0, 1), 0, 1);

  // Abyssal whip-corals on 145..380m slopes & chemosynthetic tube-worm colonies in 360..760m trenches
  const whipDepth = smoothstep(140.0, 165.0, depthM) * (1.0 - smoothstep(345.0, 390.0, depthM));
  const whipSlope = 0.32 + 0.68 * smoothstep(0.08, 0.34, slope);
  const tubeDepth = smoothstep(352.0, 405.0, depthM);
  const deepPatch = 0.5 + 0.5 * fbm2D(wx * 0.019, wz * 0.019, seed + 9127, 2);
  const deepFloraDensity = clamp(
    Math.max(whipDepth * whipSlope * 0.94, tubeDepth * clamp(1.0 - slope * 0.9, 0.2, 1.0)) *
      clamp(deepPatch * 1.28, 0, 1),
    0,
    1
  );

  // Encrusted reef boulders, coral clusters & basalt talus along slope transitions, ridges & canyon floors
  const rockRidge = ridge2D(wx * 0.014, wz * 0.014, seed + 9431, 2);
  const rockSlopeBand = smoothstep(0.05, 0.24, slope) * (1.0 - smoothstep(0.56, 0.80, slope));
  const rockPatch = 0.5 + 0.5 * fbm2D(wx * 0.028, wz * 0.028, seed + 9677, 2);
  const biomeRockFloor =
    biome.id === 'basalt_canyon' || biome.id === 'abyssal_trench' || biome.id === 'hadal_void'
      ? 0.28
      : biome.id === 'sunken_wreck'
        ? 0.22
        : 0.16;
  const rockDensity = clamp(
    (biomeRockFloor + rockSlopeBand * 0.50 + rockRidge * 0.34) * clamp(0.45 + rockPatch * 0.75, 0, 1),
    0,
    1
  );

  const biolumIntensity = smoothstep(240, 950, depthM);
  const temperatureC = clamp(26.0 - depthM * 0.028, 1.2, 26.0);

  return {
    seabedY,
    depthM,
    normal,
    slope,
    biomeId: biome.id,
    biome,
    currentVec,
    coralDensity,
    kelpDensity,
    seagrassDensity,
    seaFanDensity,
    deepFloraDensity,
    rockDensity,
    biolumIntensity,
    temperatureC,
  };
}

const LANDMARK_COLLIDER_RADII = Object.freeze({
  sunken_wreck: 11.5,
  basalt_arch: 7.5,
  coral_outcrop: 4.8,
});

const FEATURE_GROUND_SPECS = Object.freeze({
  coral_outcrop: Object.freeze({ r: 4.2, sink: 0.70, relocate: false }),
  basalt_arch: Object.freeze({ r: 8.5, sink: 1.15, relocate: true }),
  sunken_wreck: Object.freeze({ r: 14.0, sink: 1.45, relocate: true }),
  salvage_vault: Object.freeze({ r: 3.0, sink: 0.45, relocate: false }),
});

function attachLandmarkCollisionProps(feature) {
  const colR = LANDMARK_COLLIDER_RADII[feature.type];
  if (colR) {
    feature.colliderRadiusM = colR;
  }
  return feature;
}

function groundFeatureInPlace(feature, seed) {
  const gs = FEATURE_GROUND_SPECS[feature.type] || { r: 3.5, sink: 0.5, relocate: false };
  const sc = feature.scale || 1.0;
  const g = computeGroundedPlacement(feature.x, feature.z, gs.r * Math.min(1.5, sc), seed, {
    extraSinkM: gs.sink,
    maxTiltRad: 0.34,
    allowRelocate: gs.relocate,
  });
  feature.x = g.x;
  feature.y = g.y;
  feature.z = g.z;
  feature.tiltPitch = g.tiltPitch;
  feature.tiltRoll = g.tiltRoll;
  return feature;
}

/**
 * Deterministic landmark / prop / salvage vault placement per 256m x 256m sector.
 * Guarantees every player in an online room shares identical wrecks, basalt arches,
 * hydrothermal vents, and black-box salvage vaults.
 */
export function getSectorFeatures(sectorX, sectorZ, seed = 1337) {
  const sHash = Math.floor(hash2i(sectorX, sectorZ, seed + 31337) * 0x7fffffff);
  const rng = mulberry32(sHash ^ (seed >>> 0));
  const originX = sectorX * SECTOR_SIZE;
  const originZ = sectorZ * SECTOR_SIZE;
  const features = [];

  // Hero scripted sightline landmarks in core sectors (0,0), (0,-1), (1,-1) so initial drop-off is unforgettable
  if (sectorX === 0 && sectorZ === 0) {
    const wx = 34;
    const wz = -58;
    const s = sampleOceanWorld(wx, wz, seed);
    features.push({
      id: `sec_0_0_coral_beacon`,
      type: 'salvage_vault',
      x: wx,
      y: s.seabedY,
      z: wz,
      yaw: 0.4,
      scale: 1.0,
      biomeId: s.biomeId,
      salvageValue: 320,
    });
    const ax = -42;
    const az = -92;
    const sa = sampleOceanWorld(ax, az, seed);
    features.push({
      id: `sec_0_0_hero_arch`,
      type: 'basalt_arch',
      x: ax,
      y: sa.seabedY - 1.5,
      z: az,
      yaw: 0.72,
      scale: 1.35,
      biomeId: sa.biomeId,
    });
    // Terraced coral amphitheater framing the Title/spawn plateau (leaving (0, -18, 0) and -Z kelp corridor unobstructed)
    const framingCorals = [
      // Inner hero-framing shelf ribs (left/right thirds, clear of forward camera frustum)
      { id: 'sec_0_0_frame_coral_nw', x: -24, z: -34, yaw: 0.55, scale: 1.24 },
      { id: 'sec_0_0_frame_coral_ne', x: 26, z: -30, yaw: 2.35, scale: 1.18 },
      { id: 'sec_0_0_frame_coral_sw', x: -34, z: 18, yaw: 4.10, scale: 1.26 },
      { id: 'sec_0_0_frame_coral_se', x: 30, z: 22, yaw: 1.45, scale: 1.10 },
      // Outer mid-ground terraced amphitheater wing ribs (stepped slightly wider to funnel eyes toward -Z kelp ridge)
      { id: 'sec_0_0_amp_coral_w1', x: -46, z: -18, yaw: 1.12, scale: 1.48 },
      { id: 'sec_0_0_amp_coral_e1', x: 48, z: -14, yaw: 4.78, scale: 1.42 },
      { id: 'sec_0_0_amp_coral_nw2', x: -42, z: -56, yaw: 0.28, scale: 1.56 },
      { id: 'sec_0_0_amp_coral_ne2', x: 44, z: -52, yaw: 2.95, scale: 1.52 },
      { id: 'sec_0_0_amp_coral_sw2', x: -18, z: 42, yaw: 3.45, scale: 1.15 },
      { id: 'sec_0_0_amp_coral_se2', x: 22, z: 44, yaw: 5.55, scale: 1.12 },
    ];
    for (let i = 0; i < framingCorals.length; i++) {
      const fc = framingCorals[i];
      const fs = sampleOceanWorld(fc.x, fc.z, seed);
      features.push({
        id: fc.id,
        type: 'coral_outcrop',
        x: fc.x,
        y: fs.seabedY - 0.35,
        z: fc.z,
        yaw: fc.yaw,
        scale: fc.scale,
        biomeId: fs.biomeId,
      });
    }
  } else if (sectorX === 0 && sectorZ === -1) {
    const wx = 48;
    const wz = -175;
    const sw = sampleOceanWorld(wx, wz, seed);
    features.push({
      id: `sec_0_-1_dreadnought`,
      type: 'sunken_wreck',
      x: wx,
      y: sw.seabedY - 2.0,
      z: wz,
      yaw: -0.48,
      scale: 1.45,
      biomeId: sw.biomeId,
    });
    features.push({
      id: `sec_0_-1_wreck_vault`,
      type: 'salvage_vault',
      x: wx - 16,
      y: sampleSeabedHeight(wx - 16, wz + 14, seed),
      z: wz + 14,
      yaw: 1.1,
      scale: 1.0,
      biomeId: sw.biomeId,
      salvageValue: 520,
    });
  } else if (sectorX === 1 && sectorZ === -2) {
    const ax = 215;
    const az = -345;
    const sv = sampleOceanWorld(ax, az, seed);
    features.push({
      id: `sec_1_-2_abyss_arch`,
      type: 'basalt_arch',
      x: ax,
      y: sv.seabedY - 1.2,
      z: az,
      yaw: 0.2,
      scale: 1.5,
      biomeId: sv.biomeId,
    });
    features.push({
      id: `sec_1_-2_trench_vault`,
      type: 'salvage_vault',
      x: ax + 22,
      y: sampleSeabedHeight(ax + 22, az - 18, seed),
      z: az - 18,
      yaw: 2.2,
      scale: 1.1,
      biomeId: sv.biomeId,
      salvageValue: 950,
    });
  }

  // Procedural deterministic sector landmarks
  const count = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    const lx = originX + (0.1 + rng() * 0.8) * SECTOR_SIZE;
    const lz = originZ + (0.1 + rng() * 0.8) * SECTOR_SIZE;
    const sample = sampleOceanWorld(lx, lz, seed);
    const yaw = rng() * Math.PI * 2;
    const scale = 0.85 + rng() * 0.65;

    let type = 'coral_outcrop';
    if (sample.biomeId === 'coral_shelf') {
      type = rng() < 0.72 ? 'coral_outcrop' : 'basalt_arch';
    } else if (sample.biomeId === 'kelp_forest') {
      type = rng() < 0.55 ? 'coral_outcrop' : 'basalt_arch';
    } else if (sample.biomeId === 'sunken_wreck') {
      type = rng() < 0.45 ? 'sunken_wreck' : 'basalt_arch';
    } else if (sample.biomeId === 'basalt_canyon') {
      type = rng() < 0.65 ? 'basalt_arch' : 'sunken_wreck';
    } else {
      type = rng() < 0.65 ? 'basalt_arch' : 'sunken_wreck';
    }

    features.push({
      id: `sec_${sectorX}_${sectorZ}_f${i}`,
      type,
      x: lx,
      y: sample.seabedY - (type === 'sunken_wreck' ? 1.5 : 0.4),
      z: lz,
      yaw,
      scale,
      biomeId: sample.biomeId,
      heatRadiusM: 0,
    });
  }

  // Every sector has 1 deterministic Black-Box Salvage Vault
  const vx = originX + (0.2 + rng() * 0.6) * SECTOR_SIZE;
  const vz = originZ + (0.2 + rng() * 0.6) * SECTOR_SIZE;
  const vs = sampleOceanWorld(vx, vz, seed);
  features.push({
    id: `sec_${sectorX}_${sectorZ}_vault`,
    type: 'salvage_vault',
    x: vx,
    y: vs.seabedY,
    z: vz,
    yaw: rng() * Math.PI * 2,
    scale: 1.0,
    biomeId: vs.biomeId,
    salvageValue: Math.round(250 * vs.biome.salvageMult),
  });

  // 360° Open-Ocean Sandbox (sectors -4..+4 around spawn): independent RNG stream ensures every compass direction
  // hosts iconic wrecks/arches/vents & bonus deep vaults without shifting core RNG placement.
  if (Math.abs(sectorX) <= 4 && Math.abs(sectorZ) <= 4 && !(sectorX === 0 && sectorZ === 0)) {
    const rng360 = mulberry32((sHash ^ (seed >>> 0) ^ 0x4f1bbcdc) >>> 0);
    const wx = originX + (0.26 + rng360() * 0.48) * SECTOR_SIZE;
    const wz = originZ + (0.26 + rng360() * 0.48) * SECTOR_SIZE;
    const sw = sampleOceanWorld(wx, wz, seed);
    const siteType =
      ((sectorX * 5 + sectorZ * 3) & 1) === 0
        ? 'sunken_wreck'
        : 'basalt_arch';
    features.push({
      id: `sec_${sectorX}_${sectorZ}_360_site`,
      type: siteType,
      x: wx,
      y: sw.seabedY - (siteType === 'sunken_wreck' ? 1.8 : 0.8),
      z: wz,
      yaw: rng360() * Math.PI * 2,
      scale: 1.15 + rng360() * 0.35,
      biomeId: sw.biomeId,
      heatRadiusM: 0,
    });
  }

  // Ground every feature cleanly using perimeter-aware seabed sampling (zero overhanging bases!)
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (!(sectorX === 0 && sectorZ === 0 && f.id.includes('_coral_'))) {
      groundFeatureInPlace(f, seed);
    } else {
      // Keep exact curated coral positions in (0,0) while grounding Y safely to perimeter minimum
      const gs = FEATURE_GROUND_SPECS[f.type] || { r: 4.0, sink: 0.65 };
      const g = computeGroundedPlacement(f.x, f.z, gs.r * (f.scale || 1), seed, { extraSinkM: gs.sink, allowRelocate: false });
      f.y = g.y;
      f.tiltPitch = g.tiltPitch;
      f.tiltRoll = g.tiltRoll;
    }
    attachLandmarkCollisionProps(f);
  }

  return features;
}

/**
 * Deterministic tactical entities per 256m x 256m sector:
 * Surface Lift-Bag Extraction Zones, tethered Magnetic Sea-Mines, biome-matched
 * enemy patrols (with deep-sea Elites > 250m), 3D landmark colliders, and active vents.
 */
export function getSectorTacticalEntities(sectorX, sectorZ, seed = 1337) {
  const features = getSectorFeatures(sectorX, sectorZ, seed);
  const sHash = Math.floor(hash2i(sectorX, sectorZ, seed + 51827) * 0x7fffffff);
  const rng = mulberry32((sHash ^ (seed >>> 0) ^ 0x5bd1e995) >>> 0);
  const originX = sectorX * SECTOR_SIZE;
  const originZ = sectorZ * SECTOR_SIZE;

  const extractionZones = [];
  const seaMines = [];
  const enemySpawns = [];
  const colliders = [];
  const vents = [];

  // 1. Extract 3D landmark colliders and active hydrothermal vents from sector features
  let hasWreckOrCanyon = false;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.type === 'sunken_wreck' || f.biomeId === 'sunken_wreck' || f.biomeId === 'basalt_canyon') {
      hasWreckOrCanyon = true;
    }
    if (f.colliderRadiusM > 0) {
      colliders.push({
        id: f.id,
        type: f.type,
        pos: [f.x, f.y + f.colliderRadiusM * 0.6, f.z],
        radiusM: f.colliderRadiusM,
      });
    }
  }

  // 2. Surface Lift-Bag Extraction Drop-Zones on shallow/mid shelves (depthM <= 165m)
  if (sectorX === 0 && sectorZ === 0) {
    const ex = -28;
    const ez = -44;
    const ey = sampleSeabedHeight(ex, ez, seed) + 2.0;
    extractionZones.push({
      id: 'ext_0_0_shelf',
      pos: [ex, ey, ez],
      radiusM: 22.0,
      status: 'idle',
      ownerTeam: null,
      ownerId: null,
      progressSec: 0,
      durationSec: EXTRACTION_WINCH_SEC,
      cooldownSec: 0,
      lastPingStep: 0,
      ambush50Spawned: false,
    });
  } else {
    const ex = originX + (0.22 + rng() * 0.56) * SECTOR_SIZE;
    const ez = originZ + (0.22 + rng() * 0.56) * SECTOR_SIZE;
    const es = sampleOceanWorld(ex, ez, seed);
    if (es.depthM <= 165 && (((sectorX + sectorZ) & 1) === 0 || rng() < 0.5)) {
      extractionZones.push({
        id: `ext_${sectorX}_${sectorZ}`,
        pos: [ex, es.seabedY + 2.0, ez],
        radiusM: 22.0,
        status: 'idle',
        ownerTeam: null,
        ownerId: null,
        progressSec: 0,
        durationSec: EXTRACTION_WINCH_SEC,
        cooldownSec: 0,
        lastPingStep: 0,
        ambush50Spawned: false,
      });
    }
  }

  // 3. Tethered Magnetic Sea-Mines in sunken_wreck / basalt_canyon sectors
  const centerSample = sampleOceanWorld(originX + SECTOR_SIZE * 0.5, originZ + SECTOR_SIZE * 0.5, seed);
  if (centerSample.biomeId === 'sunken_wreck' || centerSample.biomeId === 'basalt_canyon') {
    hasWreckOrCanyon = true;
  }

  if (sectorX === 0 && sectorZ === -1) {
    // 2 guaranteed mines flanking the Dreadnought wreck around [48, y+8, -175]
    const guaranteed = [
      { id: 'mine_0_-1_wreck_0', x: 60, z: -168, hover: 8.0 },
      { id: 'mine_0_-1_wreck_1', x: 36, z: -183, hover: 8.5 },
    ];
    for (let i = 0; i < guaranteed.length; i++) {
      const gm = guaranteed[i];
      const gy = sampleSeabedHeight(gm.x, gm.z, seed);
      seaMines.push({
        id: gm.id,
        pos: [gm.x, Math.min(-10, gy + gm.hover), gm.z],
        radiusM: 2.0,
        triggerRadiusM: 10.5,
        blastRadiusM: 18.0,
        damage: 165,
        resonance: 55,
        armedTimer: 0,
        triggered: false,
        alive: true,
      });
    }
  }

  if (hasWreckOrCanyon) {
    const extraCount = sectorX === 0 && sectorZ === -1 ? 1 : 2 + Math.floor(rng() * 3); // 2-4 mines per sector
    for (let i = 0; i < extraCount; i++) {
      const mx = originX + (0.14 + rng() * 0.72) * SECTOR_SIZE;
      const mz = originZ + (0.14 + rng() * 0.72) * SECTOR_SIZE;
      const my = sampleSeabedHeight(mx, mz, seed);
      const hover = 6.0 + rng() * 8.0; // 6..14m above seabed
      seaMines.push({
        id: `mine_${sectorX}_${sectorZ}_${i}`,
        pos: [mx, Math.min(-10, my + hover), mz],
        radiusM: 2.0,
        triggerRadiusM: 10.5,
        blastRadiusM: 18.0,
        damage: 165,
        resonance: 55,
        armedTimer: 0,
        triggered: false,
        alive: true,
      });
    }
  }

  // 4. Biome-matched patrols (2-3 per sector outside (0,0), Elites when depthM > 250m)
  if (!(sectorX === 0 && sectorZ === 0)) {
    const patrolCount = 2 + Math.floor(rng() * 2); // 2-3
    for (let i = 0; i < patrolCount; i++) {
      const px = originX + (0.15 + rng() * 0.7) * SECTOR_SIZE;
      const pz = originZ + (0.15 + rng() * 0.7) * SECTOR_SIZE;
      const ps = sampleOceanWorld(px, pz, seed);
      const roll = rng();
      let archetype = 'manta_drone';
      if (ps.biomeId === 'coral_shelf') {
        archetype = 'manta_drone';
      } else if (ps.biomeId === 'kelp_forest') {
        archetype = roll < 0.65 ? 'manta_drone' : 'siren_angler';
      } else if (ps.biomeId === 'sunken_wreck') {
        archetype = roll < 0.45 ? 'dredge_walker' : roll < 0.75 ? 'manta_drone' : 'siren_angler';
      } else if (ps.biomeId === 'basalt_canyon') {
        archetype = roll < 0.52 ? 'siren_angler' : 'dredge_walker';
      } else {
        archetype = roll < 0.5 ? 'dredge_walker' : 'siren_angler';
      }
      const py =
        archetype === 'dredge_walker'
          ? ps.seabedY + 3.0
          : Math.min(-12, ps.seabedY + 8.0 + rng() * 10.0);
      enemySpawns.push({
        id: `sec_${sectorX}_${sectorZ}_e${i}`,
        archetype,
        pos: [px, py, pz],
        isElite: ps.depthM > 250,
        biomeId: ps.biomeId,
      });
    }

    // v2.0 Leech-Swarmer & Shield-Tender support spawns in mid/deep sectors
    if (centerSample.depthM >= 95 && rng() < 0.65) {
      const sx2 = originX + (0.2 + rng() * 0.6) * SECTOR_SIZE;
      const sz2 = originZ + (0.2 + rng() * 0.6) * SECTOR_SIZE;
      const s2 = sampleOceanWorld(sx2, sz2, seed);
      const arch2 = s2.depthM >= 170 && rng() < 0.5 ? 'shield_tender' : 'leech_swarmer';
      enemySpawns.push({
        id: `sec_${sectorX}_${sectorZ}_v2_e0`,
        archetype: arch2,
        pos: [sx2, Math.min(-14, s2.seabedY + 10), sz2],
        isElite: s2.depthM > 280,
        biomeId: s2.biomeId,
      });
    }
  }

  // 5. v2.0 Colossal Hero Landmarks, Dynamic Hazards (Thermoclines & Brine Pools), Depth Relics & SOS Beacons
  const heroLandmarks = getSectorHeroLandmarks(sectorX, sectorZ, seed, sampleSeabedHeight);
  const towableCanisters = [];
  for (let i = 0; i < heroLandmarks.length; i++) {
    const lm = heroLandmarks[i];
    if (Array.isArray(lm.colliders)) {
      for (let c = 0; c < lm.colliders.length; c++) {
        colliders.push(lm.colliders[c]);
      }
    }
    if (Array.isArray(lm.canisters)) {
      for (let k = 0; k < lm.canisters.length; k++) {
        towableCanisters.push(lm.canisters[k]);
      }
    }
  }
  const { thermoclines, brinePools, depthRelics, sosBeacons } = getSectorDynamicHazards(
    sectorX,
    sectorZ,
    seed,
    sampleOceanWorld
  );

  return {
    extractionZones,
    seaMines,
    enemySpawns,
    colliders,
    vents,
    heroLandmarks,
    thermoclines,
    brinePools,
    depthRelics,
    sosBeacons,
    towableCanisters,
  };
}

/**
 * Sample 3D tactical underwater environment cues without mutating sampleOceanWorld's
 * backward-compatible return schema. Exposes v2 Hero Landmarks, Thermocline Shear Currents,
 * and Toxic Brine Pools deterministically.
 */
export function sampleTacticalEnvironment(wx, wy, wz, seed = 1337, activeVents = [], dynamicCtx = null) {
  const world = sampleOceanWorld(wx, wz, seed);
  let inKelpCanopy = world.kelpDensity > 0.35 && (wy - world.seabedY) < 22;

  let inSlipstream = false;
  let slipstreamVec = [0, 0, 0];
  if (world.biomeId === 'basalt_canyon') {
    inSlipstream = true;
    const cx = world.currentVec[0];
    const cz = world.currentVec[2];
    const cLen = Math.hypot(cx, cz);
    const dirX = cLen > 1e-4 ? cx / cLen : 1;
    const dirZ = cLen > 1e-4 ? cz / cLen : 0;
    const jetSpeed = 14.0 + 4.0 * clamp(world.slope * 1.5, 0, 1); // 14-18 m/s
    slipstreamVec = [dirX * jetSpeed, 0, dirZ * jetSpeed];
  }

  // Volcanic hydrothermal vents completely removed in v11.0 (always returns vents: [])
  let ventHeated = false;
  let ventScalded = false;

  let dynSource = dynamicCtx;
  if (!dynSource) {
    const { sx, sz } = getSectorCoords(wx, wz);
    const heroLandmarks = getSectorHeroLandmarks(sx, sz, seed, sampleSeabedHeight);
    const { thermoclines, brinePools } = getSectorDynamicHazards(sx, sz, seed, sampleOceanWorld);
    dynSource = { heroLandmarks, thermoclines, brinePools };
  }
  const hazards = sampleDynamicHazardsAt(wx, wy, wz, dynSource);
  if (hazards.inLandmarkAlcove) {
    inKelpCanopy = true;
  }

  return {
    world,
    inKelpCanopy,
    inSlipstream,
    slipstreamVec,
    ventHeated,
    ventScalded,
    inThermocline: hazards.inThermocline,
    thermoclineVec: hazards.thermoclineVec,
    thermoclineId: hazards.thermoclineId,
    inBrinePool: hazards.inBrinePool,
    brineDps: hazards.brineDps,
    brineSinkAccel: hazards.brineSinkAccel,
    brinePoolId: hazards.brinePoolId,
    insideLandmark: hazards.insideLandmark,
    inLandmarkAlcove: hazards.inLandmarkAlcove,
  };
}

export function getSectorCoords(wx, wz) {
  return {
    sx: Math.floor(wx / SECTOR_SIZE),
    sz: Math.floor(wz / SECTOR_SIZE),
  };
}

/**
 * Deterministic v3.0 Stepped Abyssal Trench Shelf bathymetry sampler.
 * Maps any (x, z, seed) into readable terraced depth shelves (TIER_1_SHALLOW 0..-125m,
 * TIER_2_TWILIGHT -125..-285m, TIER_3_HADAL -285..-540m) with drop-off rim cues while
 * keeping sampleSeabedHeight & sampleOceanWorld 100% deterministic & backwards-compatible.
 */
export function sampleTrenchShelfTier(x, z, seed = 1337) {
  const world = sampleOceanWorld(x, z, seed);
  const depthM = world.depthM;
  const shelf = getShelfTierForDepth(depthM);

  // Smooth terraced depth steps anchored to the 3 shelf benches (42m / 112m / 205m / 265m / 410m)
  const stepSpanM = shelf.tier === 1 ? 42.0 : shelf.tier === 2 ? 75.0 : 120.0;
  const terracedDepthM = clamp(applySmoothTerrace(depthM, stepSpanM, 0.58), 12.0, 1850.0);

  // Measure horizontal shelf drop-off gradient across 16m ring
  const span = 16.0;
  const dE = -sampleSeabedHeight(x + span, z, seed);
  const dW = -sampleSeabedHeight(x - span, z, seed);
  const dN = -sampleSeabedHeight(x, z - span, seed);
  const dS = -sampleSeabedHeight(x, z + span, seed);
  const dropOffGradient = Math.round(Math.hypot((dE - dW) / (2 * span), (dS - dN) / (2 * span)) * 1000) / 1000;

  const spanDepth = Math.max(1, shelf.maxDepthM - shelf.minDepthM);
  const shelfProgress01 = Math.round(clamp((depthM - shelf.minDepthM) / spanDepth, 0, 1) * 1000) / 1000;
  const distToBoundaryM = Math.min(Math.abs(depthM - 125), Math.abs(depthM - 285), Math.abs(depthM - 410));
  const nearDropOff = distToBoundaryM <= 18.0 || dropOffGradient >= 0.42;

  return {
    shelfId: shelf.id,
    tier: shelf.tier,
    shelfName: shelf.name,
    depthM: Math.round(depthM * 100) / 100,
    seabedY: world.seabedY,
    terracedDepthM: Math.round(terracedDepthM * 100) / 100,
    terracedSeabedY: Math.round(-terracedDepthM * 100) / 100,
    shelfProgress01,
    nearDropOff,
    dropOffGradient,
    bankBonusMult: shelf.bankBonusMult,
    relicTierId: shelf.relicTierId,
    accentHex: shelf.accentHex,
    biomeId: world.biomeId,
    normal: world.normal,
  };
}

export { BIOMES, DEPTH_SHELVES };
