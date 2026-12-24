// Pure deterministic boundless open-ocean bathymetry & biome field sampler.
// Zero DOM / Zero Three.js dependencies.

import { ATM_PA, GRAVITY, WATER_DENSITY, getBiomeForDepth } from './constants.mjs';
import { clamp, fbm2D, ridge2D, smoothstep, worley2D } from './prng.mjs';

export function computeHydrostaticPressure(depthM, ratedDepthM = 500) {
  const d = Math.max(0, depthM);
  const pressurePa = ATM_PA + WATER_DENSITY * GRAVITY * d;
  const atm = pressurePa / ATM_PA;
  const excessM = Math.max(0, d - ratedDepthM);
  const crushStress = excessM > 0 ? clamp(excessM / 140.0, 0, 2.0) : 0;
  return { depthM: d, pressurePa, atm, crushStress, isCrushing: excessM > 0 };
}

export function applySmoothTerrace(depth, stepM, strength) {
  if (strength <= 0.0001) return depth;
  const u = depth / stepM;
  const base = Math.floor(u);
  const frac = u - base;
  const stepped = smoothstep(0.16, 0.84, frac);
  return (base + frac + (stepped - frac) * strength) * stepM;
}

export function sampleSeabedHeight(wx, wz, seed = 1337) {
  const macro = fbm2D(wx * 0.00058, wz * 0.00058, seed + 17, 3);
  const shelfBand = clamp(0.5 + macro * 0.65, 0, 1);
  const rOrigin = Math.hypot(wx, wz);

  const tx = wx - 380.0, tz = wz + 660.0;
  const trenchAcross = tx * 0.72 + tz * 0.69;
  const trenchAlong = -tx * 0.69 + tz * 0.72;
  const heroTrenchCarve =
    Math.exp(-((trenchAcross * trenchAcross) / (340.0 * 340.0)) - ((trenchAlong * trenchAlong) / (680.0 * 680.0))) *
    smoothstep(240.0, 620.0, rOrigin);

  const outerAbyss = smoothstep(320.0, 920.0, rOrigin);
  const hadalFloorBand = smoothstep(760.0, 1380.0, rOrigin);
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

  const terraceBand = smoothstep(14.0, 26.0, depth) * (1.0 - smoothstep(160.0, 250.0, depth));
  depth = applySmoothTerrace(depth, 15.0, terraceBand * 0.42);

  const spawnShelfMask = 1.0 - smoothstep(26.0, 74.0, rOrigin);
  const plateauRelief = 26.8 + sandRipples * 1.2 - (cragDetail - 0.42) * 1.6;
  depth = depth * (1.0 - spawnShelfMask) + plateauRelief * spawnShelfMask;
  const rDock = Math.min(rOrigin, Math.hypot(wx - 15.0, wz));
  const dockPadFlat = 1.0 - smoothstep(5.5, 10.5, rDock);
  depth = depth * (1.0 - dockPadFlat) + 26.88 * dockPadFlat;

  const kelpSightZ = (1.0 - smoothstep(-72.0, -34.0, wz)) * smoothstep(-245.0, -132.0, wz);
  const kelpSightX = 1.0 - smoothstep(48.0, 165.0, Math.abs(wx));
  const kelpCorridorMask = kelpSightZ * kelpSightX;
  const sideRidgeL = Math.exp(-(((wx + 54.0) * (wx + 54.0)) / (30.0 * 30.0)));
  const sideRidgeR = Math.exp(-(((wx - 54.0) * (wx - 54.0)) / (30.0 * 30.0)));
  const kelpFlankRidge = kelpSightZ * (sideRidgeL + sideRidgeR);
  const kelpDrop = 1.0 - smoothstep(-135.0, -52.0, wz);
  const kelpTargetDepth = 60.0 + kelpDrop * 44.0 - kelpFlankRidge * 13.5 + sandRipples * 2.0 - (cragDetail - 0.4) * 3.2;
  depth = depth * (1.0 - kelpCorridorMask * 0.90) + kelpTargetDepth * (kelpCorridorMask * 0.90);

  depth = clamp(depth, 12.0, 1850.0);
  return -depth;
}

export function sampleOceanWorld(wx, wz, seed = 1337) {
  const seabedY = sampleSeabedHeight(wx, wz, seed);
  const eps = 2.0;
  const hL = sampleSeabedHeight(wx - eps, wz, seed);
  const hR = sampleSeabedHeight(wx + eps, wz, seed);
  const hD = sampleSeabedHeight(wx, wz - eps, seed);
  const hU = sampleSeabedHeight(wx, wz + eps, seed);

  const nx = hL - hR, ny = 2.0 * eps, nz = hD - hU;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  const normal = [nx / nLen, ny / nLen, nz / nLen];
  const slope = 1.0 - normal[1];
  const depthM = -seabedY;
  const biome = getBiomeForDepth(depthM);

  const currAngle = fbm2D(wx * 0.0028, wz * 0.0028, seed + 5501, 2) * Math.PI * 2;
  const canyonBoost = biome.id === 'basalt_canyon' ? 4.2 : (biome.id === 'abyssal_trench' || biome.id === 'hadal_void') ? 2.1 : 1.15;
  const currMag = (0.45 + Math.abs(fbm2D(wx * 0.004, wz * 0.004, seed + 6101, 2))) * canyonBoost;
  const currentVec = [Math.cos(currAngle) * currMag, 0.0, Math.sin(currAngle) * currMag];

  const coralDensity = biome.id === 'coral_shelf' ? clamp(1.0 - slope * 2.2, 0.1, 1.0) : 0;
  const kelpDepthBand = smoothstep(22.0, 38.0, depthM) * (1.0 - smoothstep(134.0, 154.0, depthM));
  const kelpDensity = kelpDepthBand > 0.001
    ? clamp(kelpDepthBand * (1.0 - slope * 1.65) * (0.52 + 0.48 * fbm2D(wx * 0.014, wz * 0.014, seed + 7717, 2)), 0, 1) : 0;

  const seagrassDepth = smoothstep(11.0, 17.0, depthM) * (1.0 - smoothstep(54.0, 70.0, depthM));
  const seagrassSlope = 1.0 - smoothstep(0.16, 0.36, slope);
  const seagrassDensity = seagrassDepth > 0.001 && seagrassSlope > 0.001
    ? clamp(seagrassDepth * seagrassSlope * clamp((0.48 + 0.52 * fbm2D(wx * 0.022, wz * 0.022, seed + 8311, 2)) * 1.2, 0, 1), 0, 1) : 0;

  const seaFanDepth = smoothstep(14.0, 22.0, depthM) * (1.0 - smoothstep(78.0, 99.0, depthM));
  const seaFanSlope = smoothstep(0.08, 0.20, slope) * (1.0 - smoothstep(0.46, 0.60, slope));
  const seaFanDensity = seaFanDepth > 0.001
    ? clamp(seaFanDepth * (0.24 + 0.76 * seaFanSlope) * clamp((0.5 + 0.5 * fbm2D(wx * 0.026, wz * 0.026, seed + 8849, 2)) * 1.25, 0, 1), 0, 1) : 0;

  const whipDepth = smoothstep(140.0, 165.0, depthM) * (1.0 - smoothstep(345.0, 390.0, depthM));
  const whipSlope = 0.32 + 0.68 * smoothstep(0.08, 0.34, slope);
  const tubeDepth = smoothstep(352.0, 405.0, depthM);
  const deepBase = Math.max(whipDepth * whipSlope * 0.94, tubeDepth * clamp(1.0 - slope * 0.9, 0.2, 1.0));
  const deepFloraDensity = deepBase > 0.001
    ? clamp(deepBase * clamp((0.5 + 0.5 * fbm2D(wx * 0.019, wz * 0.019, seed + 9127, 2)) * 1.28, 0, 1), 0, 1) : 0;

  const rockRidge = ridge2D(wx * 0.014, wz * 0.014, seed + 9431, 2);
  const rockSlopeBand = smoothstep(0.05, 0.24, slope) * (1.0 - smoothstep(0.56, 0.80, slope));
  const rockPatch = 0.5 + 0.5 * fbm2D(wx * 0.028, wz * 0.028, seed + 9677, 2);
  const biomeRockFloor = (biome.id === 'basalt_canyon' || biome.id === 'abyssal_trench' || biome.id === 'hadal_void')
    ? 0.28 : biome.id === 'sunken_wreck' ? 0.22 : 0.16;
  const rockDensity = clamp((biomeRockFloor + rockSlopeBand * 0.50 + rockRidge * 0.34) * clamp(0.45 + rockPatch * 0.75, 0, 1), 0, 1);

  return {
    seabedY, depthM, normal, slope, biomeId: biome.id, biome, currentVec,
    coralDensity, kelpDensity, seagrassDensity, seaFanDensity, deepFloraDensity, rockDensity,
    biolumIntensity: smoothstep(240, 950, depthM),
    temperatureC: clamp(26.0 - depthM * 0.028, 1.2, 26.0),
  };
}
