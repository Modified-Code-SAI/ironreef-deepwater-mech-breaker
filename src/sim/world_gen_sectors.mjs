// Pure deterministic per-sector landmark, wreck, coral outcrop & salvage vault placement.
// Zero DOM / Zero Three.js dependencies.

import { SECTOR_SIZE } from './constants.mjs';
import { hash2i, mulberry32 } from './prng.mjs';
import { computeGroundedPlacement } from './v11_grounding_math.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from './world_gen_bathymetry.mjs';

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
  if (colR) feature.colliderRadiusM = colR;
  return feature;
}

function groundFeatureInPlace(feature, seed) {
  const gs = FEATURE_GROUND_SPECS[feature.type] || { r: 3.5, sink: 0.5, relocate: false };
  const sc = feature.scale || 1.0;
  const g = computeGroundedPlacement(feature.x, feature.z, gs.r * Math.min(1.5, sc), seed, {
    extraSinkM: gs.sink, maxTiltRad: 0.34, allowRelocate: gs.relocate,
  });
  feature.x = g.x; feature.y = g.y; feature.z = g.z;
  feature.tiltPitch = g.tiltPitch; feature.tiltRoll = g.tiltRoll;
  return feature;
}

export function getSectorFeatures(sectorX, sectorZ, seed = 1337) {
  const sHash = Math.floor(hash2i(sectorX, sectorZ, seed + 31337) * 0x7fffffff);
  const rng = mulberry32(sHash ^ (seed >>> 0));
  const originX = sectorX * SECTOR_SIZE;
  const originZ = sectorZ * SECTOR_SIZE;
  const features = [];

  if (sectorX === 0 && sectorZ === 0) {
    const s = sampleOceanWorld(34, -58, seed);
    features.push({ id: 'sec_0_0_coral_beacon', type: 'salvage_vault', x: 34, y: s.seabedY, z: -58, yaw: 0.4, scale: 1.0, biomeId: s.biomeId, salvageValue: 320 });
    const sa = sampleOceanWorld(-42, -92, seed);
    features.push({ id: 'sec_0_0_hero_arch', type: 'basalt_arch', x: -42, y: sa.seabedY - 1.5, z: -92, yaw: 0.72, scale: 1.35, biomeId: sa.biomeId });
    const framingCorals = [
      { id: 'sec_0_0_frame_coral_nw', x: -24, z: -34, yaw: 0.55, scale: 1.24 },
      { id: 'sec_0_0_frame_coral_ne', x: 26, z: -30, yaw: 2.35, scale: 1.18 },
      { id: 'sec_0_0_frame_coral_sw', x: -34, z: 18, yaw: 4.10, scale: 1.26 },
      { id: 'sec_0_0_frame_coral_se', x: 30, z: 22, yaw: 1.45, scale: 1.10 },
      { id: 'sec_0_0_amp_coral_w1', x: -46, z: -18, yaw: 1.12, scale: 1.48 },
      { id: 'sec_0_0_amp_coral_e1', x: 48, z: -14, yaw: 4.78, scale: 1.42 },
      { id: 'sec_0_0_amp_coral_nw2', x: -42, z: -56, yaw: 0.28, scale: 1.56 },
      { id: 'sec_0_0_amp_coral_ne2', x: 44, z: -52, yaw: 2.95, scale: 1.52 },
      { id: 'sec_0_0_amp_coral_sw2', x: -18, z: 42, yaw: 3.45, scale: 1.15 },
      { id: 'sec_0_0_amp_coral_se2', x: 22, z: 44, yaw: 5.55, scale: 1.12 },
    ];
    for (let i = 0; i < framingCorals.length; i++) {
      const fc = framingCorals[i], fs = sampleOceanWorld(fc.x, fc.z, seed);
      features.push({ id: fc.id, type: 'coral_outcrop', x: fc.x, y: fs.seabedY - 0.35, z: fc.z, yaw: fc.yaw, scale: fc.scale, biomeId: fs.biomeId });
    }
  } else if (sectorX === 0 && sectorZ === -1) {
    const sw = sampleOceanWorld(48, -175, seed);
    features.push({ id: 'sec_0_-1_dreadnought', type: 'sunken_wreck', x: 48, y: sw.seabedY - 2.0, z: -175, yaw: -0.48, scale: 1.45, biomeId: sw.biomeId });
    features.push({ id: 'sec_0_-1_wreck_vault', type: 'salvage_vault', x: 32, y: sampleSeabedHeight(32, -161, seed), z: -161, yaw: 1.1, scale: 1.0, biomeId: sw.biomeId, salvageValue: 520 });
  } else if (sectorX === 1 && sectorZ === -2) {
    const sv = sampleOceanWorld(215, -345, seed);
    features.push({ id: 'sec_1_-2_abyss_arch', type: 'basalt_arch', x: 215, y: sv.seabedY - 1.2, z: -345, yaw: 0.2, scale: 1.5, biomeId: sv.biomeId });
    features.push({ id: 'sec_1_-2_trench_vault', type: 'salvage_vault', x: 237, y: sampleSeabedHeight(237, -363, seed), z: -363, yaw: 2.2, scale: 1.1, biomeId: sv.biomeId, salvageValue: 950 });
  }

  const count = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    const lx = originX + (0.1 + rng() * 0.8) * SECTOR_SIZE;
    const lz = originZ + (0.1 + rng() * 0.8) * SECTOR_SIZE;
    const sample = sampleOceanWorld(lx, lz, seed);
    const yaw = rng() * Math.PI * 2;
    const scale = 0.85 + rng() * 0.65;
    let type = 'coral_outcrop';
    if (sample.biomeId === 'coral_shelf') type = rng() < 0.72 ? 'coral_outcrop' : 'basalt_arch';
    else if (sample.biomeId === 'kelp_forest') type = rng() < 0.55 ? 'coral_outcrop' : 'basalt_arch';
    else if (sample.biomeId === 'sunken_wreck') type = rng() < 0.45 ? 'sunken_wreck' : 'basalt_arch';
    else type = rng() < 0.65 ? 'basalt_arch' : 'sunken_wreck';

    features.push({
      id: `sec_${sectorX}_${sectorZ}_f${i}`, type, x: lx, y: sample.seabedY - (type === 'sunken_wreck' ? 1.5 : 0.4),
      z: lz, yaw, scale, biomeId: sample.biomeId, heatRadiusM: 0,
    });
  }

  const vx = originX + (0.2 + rng() * 0.6) * SECTOR_SIZE;
  const vz = originZ + (0.2 + rng() * 0.6) * SECTOR_SIZE;
  const vs = sampleOceanWorld(vx, vz, seed);
  features.push({
    id: `sec_${sectorX}_${sectorZ}_vault`, type: 'salvage_vault', x: vx, y: vs.seabedY, z: vz,
    yaw: rng() * Math.PI * 2, scale: 1.0, biomeId: vs.biomeId, salvageValue: Math.round(250 * vs.biome.salvageMult),
  });

  if (Math.abs(sectorX) <= 4 && Math.abs(sectorZ) <= 4 && !(sectorX === 0 && sectorZ === 0)) {
    const rng360 = mulberry32((sHash ^ (seed >>> 0) ^ 0x4f1bbcdc) >>> 0);
    const wx = originX + (0.26 + rng360() * 0.48) * SECTOR_SIZE;
    const wz = originZ + (0.26 + rng360() * 0.48) * SECTOR_SIZE;
    const sw = sampleOceanWorld(wx, wz, seed);
    const siteType = ((sectorX * 5 + sectorZ * 3) & 1) === 0 ? 'sunken_wreck' : 'basalt_arch';
    features.push({
      id: `sec_${sectorX}_${sectorZ}_360_site`, type: siteType, x: wx, y: sw.seabedY - (siteType === 'sunken_wreck' ? 1.8 : 0.8),
      z: wz, yaw: rng360() * Math.PI * 2, scale: 1.15 + rng360() * 0.35, biomeId: sw.biomeId, heatRadiusM: 0,
    });
  }

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (!(sectorX === 0 && sectorZ === 0 && f.id.includes('_coral_'))) {
      groundFeatureInPlace(f, seed);
    } else {
      const gs = FEATURE_GROUND_SPECS[f.type] || { r: 4.0, sink: 0.65 };
      const g = computeGroundedPlacement(f.x, f.z, gs.r * (f.scale || 1), seed, { extraSinkM: gs.sink, allowRelocate: false });
      f.y = g.y; f.tiltPitch = g.tiltPitch; f.tiltRoll = g.tiltRoll;
    }
    attachLandmarkCollisionProps(f);
  }
  return features;
}
