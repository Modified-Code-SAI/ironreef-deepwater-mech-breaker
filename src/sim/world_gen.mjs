// Deterministic boundless open-ocean world bathymetry, biome field & sector landmark generator.
// Identical on Host, Clients, Web Workers, and Headless Bot QA. Zero DOM / Zero Three.js.

import {
  ATM_PA,
  BIOMES,
  GRAVITY,
  SECTOR_SIZE,
  WATER_DENSITY,
  getBiomeForDepth,
} from './constants.mjs';
import { clamp, fbm2D, hash2i, mulberry32, ridge2D, smoothstep, worley2D } from './prng.mjs';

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
 * Pure deterministic seabed height evaluation at arbitrary double-precision (wx, wz).
 * No invisible walls or coordinate clamps: players can swim infinitely in any direction.
 * Near the origin (0, 0), a scenic sunlit coral reef shelf smoothly drops off into kelp,
 * sunken dreadnought slopes, fractured basalt canyons, and hydrothermal trenches within ~380m,
 * then repeats organically across endless tectonic ocean basins forever.
 */
export function sampleSeabedHeight(wx, wz, seed = 1337) {
  // Regional ocean basin macro field (~1.4km wavelength) so every direction cycles across shelves -> canyons -> trenches
  const macro = fbm2D(wx * 0.00072, wz * 0.00072, seed + 17, 3);
  const shelfBand = clamp(0.5 + macro * 0.65, 0, 1); // 0 = shallow shelf, 1 = deep basin

  // Guaranteed scenic drop-off around the initial dive staging zone (0..650m) so players
  // immediately witness sunlit coral -> kelp -> wreck -> basalt canyon -> trench sightlines!
  const rOrigin = Math.hypot(wx, wz);
  const spawnCoralBias = Math.exp(-((rOrigin * rOrigin) / (155 * 155))); // sunlit coral plateau near (0,0)
  // Directional deep trench ravine trending toward -Z/+X ~360m out from origin
  const trenchAxisDist = Math.abs((wx - 210) * 0.72 + (wz + 330) * 0.69);
  const heroTrenchCarve = Math.exp(-((trenchAxisDist * trenchAxisDist) / (135 * 135))) *
    smoothstep(140, 320, rOrigin) * (1 - smoothstep(760, 1250, rOrigin));

  // Worley tectonic fracture canyons (sharp basalt trenches)
  const wCell = worley2D(wx * 0.0022, wz * 0.0022, seed + 409);
  const canyonCarve = 1.0 - smoothstep(0.04, 0.28, wCell.edge);

  // Mid-scale ridge reefs & rock shelves
  const reefRidge = ridge2D(wx * 0.0068, wz * 0.0068, seed + 823, 3);
  const sandRipples = fbm2D(wx * 0.032, wz * 0.032, seed + 1601, 2);

  // Base bathymetric depth (meters below Y=0) — balanced so sunlit coral shelves, kelp,
  // wreck slopes, basalt canyons, and abyssal trenches recur naturally across the entire ocean
  let depth = 16.0 + Math.pow(shelfBand, 1.45) * 355.0;
  depth += canyonCarve * (115.0 + shelfBand * 245.0);
  depth += heroTrenchCarve * 395.0;
  depth -= reefRidge * (32.0 + (1.0 - shelfBand) * 24.0);
  depth += sandRipples * 4.5;

  // Lift spawn shelf smoothly into vibrant sunlit coral zone (-22m to -34m)
  depth = depth * (1.0 - spawnCoralBias * 0.96) + 26.0 * (spawnCoralBias * 0.96);

  // Keep seabed submerged below navigable ceiling (-12m minimum) and down to -760m abyssal floor
  depth = clamp(depth, 12.0, 760.0);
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
  const canyonBoost = biome.id === 'basalt_canyon' ? 4.2 : biome.id === 'hydrothermal_trench' ? 2.4 : 1.15;
  const currMag = (0.45 + Math.abs(fbm2D(wx * 0.004, wz * 0.004, seed + 6101, 2))) * canyonBoost;
  const currentVec = [
    Math.cos(currAngle) * currMag,
    (biome.id === 'hydrothermal_trench' ? 0.65 : 0.0),
    Math.sin(currAngle) * currMag,
  ];

  // Biome flora & bioluminescence weights
  const coralDensity = biome.id === 'coral_shelf' ? clamp(1.0 - slope * 2.2, 0.1, 1.0) : 0;
  const kelpDensity =
    depthM >= 38 && depthM <= 145
      ? clamp((1.0 - slope * 1.8) * (0.55 + 0.45 * fbm2D(wx * 0.014, wz * 0.014, seed + 7717, 2)), 0, 1)
      : 0;
  const biolumIntensity = smoothstep(180, 440, depthM);
  const temperatureC = biome.id === 'hydrothermal_trench' ? 4.0 + biolumIntensity * 68.0 : clamp(26.0 - depthM * 0.055, 2.0, 26.0);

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
    biolumIntensity,
    temperatureC,
  };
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
    const vx = 215;
    const vz = -345;
    const sv = sampleOceanWorld(vx, vz, seed);
    features.push({
      id: `sec_1_-2_abyss_vent`,
      type: 'hydrothermal_vent',
      x: vx,
      y: sv.seabedY - 0.8,
      z: vz,
      yaw: 0.2,
      scale: 1.5,
      biomeId: sv.biomeId,
      heatRadiusM: 32,
    });
    features.push({
      id: `sec_1_-2_trench_vault`,
      type: 'salvage_vault',
      x: vx + 22,
      y: sampleSeabedHeight(vx + 22, vz - 18, seed),
      z: vz - 18,
      yaw: 2.2,
      scale: 1.1,
      biomeId: sv.biomeId,
      salvageValue: 900,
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
      type = rng() < 0.65 ? 'hydrothermal_vent' : 'basalt_arch';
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
      heatRadiusM: type === 'hydrothermal_vent' ? 28 * scale : 0,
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

  return features;
}

export function getSectorCoords(wx, wz) {
  return {
    sx: Math.floor(wx / SECTOR_SIZE),
    sz: Math.floor(wz / SECTOR_SIZE),
  };
}

export { BIOMES };
