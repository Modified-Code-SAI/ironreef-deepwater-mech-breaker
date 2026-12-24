// Deterministic boundless open-ocean world tactical sector entities, environment & trench shelf samplers.
// Bathymetry lives in `./world_gen_bathymetry.mjs` and sector features live in `./world_gen_sectors.mjs`.
// Identical on Host, Clients, Web Workers, and Headless Bot QA. Zero DOM / Zero Three.js.

import {
  BIOMES,
  DEPTH_SHELVES,
  EXTRACTION_WINCH_SEC,
  SECTOR_SIZE,
  getShelfTierForDepth,
} from './constants.mjs';
import { clamp, hash2i, mulberry32 } from './prng.mjs';
import {
  getSectorDynamicHazards,
  getSectorHeroLandmarks,
  sampleDynamicHazardsAt,
} from './v2_landmarks_hazards.mjs';
import {
  applySmoothTerrace,
  computeHydrostaticPressure,
  sampleOceanWorld,
  sampleSeabedHeight,
} from './world_gen_bathymetry.mjs';
import { getSectorFeatures } from './world_gen_sectors.mjs';

export {
  BIOMES,
  DEPTH_SHELVES,
  computeHydrostaticPressure,
  getSectorFeatures,
  sampleOceanWorld,
  sampleSeabedHeight,
};

export function getSectorCoords(wx, wz) {
  return { sx: Math.floor(wx / SECTOR_SIZE), sz: Math.floor(wz / SECTOR_SIZE) };
}

export function getSectorTacticalEntities(sectorX, sectorZ, seed = 1337) {
  const features = getSectorFeatures(sectorX, sectorZ, seed);
  const sHash = Math.floor(hash2i(sectorX, sectorZ, seed + 51827) * 0x7fffffff);
  const rng = mulberry32((sHash ^ (seed >>> 0) ^ 0x5bd1e995) >>> 0);
  const originX = sectorX * SECTOR_SIZE;
  const originZ = sectorZ * SECTOR_SIZE;

  const extractionZones = [], seaMines = [], enemySpawns = [], colliders = [], vents = [];
  let hasWreckOrCanyon = false;

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.type === 'sunken_wreck' || f.biomeId === 'sunken_wreck' || f.biomeId === 'basalt_canyon') hasWreckOrCanyon = true;
    if (f.colliderRadiusM > 0) {
      colliders.push({ id: f.id, type: f.type, pos: [f.x, f.y + f.colliderRadiusM * 0.6, f.z], radiusM: f.colliderRadiusM });
    }
  }

  if (sectorX === 0 && sectorZ === 0) {
    extractionZones.push({
      id: 'ext_0_0_shelf', pos: [-28, sampleSeabedHeight(-28, -44, seed) + 2.0, -44],
      radiusM: 22.0, status: 'idle', ownerTeam: null, ownerId: null,
      progressSec: 0, durationSec: EXTRACTION_WINCH_SEC, cooldownSec: 0, lastPingStep: 0, ambush50Spawned: false,
    });
  } else {
    const ex = originX + (0.22 + rng() * 0.56) * SECTOR_SIZE;
    const ez = originZ + (0.22 + rng() * 0.56) * SECTOR_SIZE;
    const es = sampleOceanWorld(ex, ez, seed);
    if (es.depthM <= 165 && (((sectorX + sectorZ) & 1) === 0 || rng() < 0.5)) {
      extractionZones.push({
        id: `ext_${sectorX}_${sectorZ}`, pos: [ex, es.seabedY + 2.0, ez],
        radiusM: 22.0, status: 'idle', ownerTeam: null, ownerId: null,
        progressSec: 0, durationSec: EXTRACTION_WINCH_SEC, cooldownSec: 0, lastPingStep: 0, ambush50Spawned: false,
      });
    }
  }

  const centerSample = sampleOceanWorld(originX + SECTOR_SIZE * 0.5, originZ + SECTOR_SIZE * 0.5, seed);
  if (centerSample.biomeId === 'sunken_wreck' || centerSample.biomeId === 'basalt_canyon') hasWreckOrCanyon = true;

  if (sectorX === 0 && sectorZ === -1) {
    const guaranteed = [
      { id: 'mine_0_-1_wreck_0', x: 60, z: -168, hover: 8.0 },
      { id: 'mine_0_-1_wreck_1', x: 36, z: -183, hover: 8.5 },
    ];
    for (let i = 0; i < guaranteed.length; i++) {
      const gm = guaranteed[i], gy = sampleSeabedHeight(gm.x, gm.z, seed);
      seaMines.push({
        id: gm.id, pos: [gm.x, Math.min(-10, gy + gm.hover), gm.z],
        radiusM: 2.0, triggerRadiusM: 10.5, blastRadiusM: 18.0, damage: 165, resonance: 55, armedTimer: 0, triggered: false, alive: true,
      });
    }
  }

  if (hasWreckOrCanyon) {
    const extraCount = sectorX === 0 && sectorZ === -1 ? 1 : 2 + Math.floor(rng() * 3);
    for (let i = 0; i < extraCount; i++) {
      const mx = originX + (0.14 + rng() * 0.72) * SECTOR_SIZE;
      const mz = originZ + (0.14 + rng() * 0.72) * SECTOR_SIZE;
      const my = sampleSeabedHeight(mx, mz, seed);
      seaMines.push({
        id: `mine_${sectorX}_${sectorZ}_${i}`, pos: [mx, Math.min(-10, my + 6.0 + rng() * 8.0), mz],
        radiusM: 2.0, triggerRadiusM: 10.5, blastRadiusM: 18.0, damage: 165, resonance: 55, armedTimer: 0, triggered: false, alive: true,
      });
    }
  }

  if (!(sectorX === 0 && sectorZ === 0)) {
    const patrolCount = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < patrolCount; i++) {
      const px = originX + (0.15 + rng() * 0.7) * SECTOR_SIZE;
      const pz = originZ + (0.15 + rng() * 0.7) * SECTOR_SIZE;
      const ps = sampleOceanWorld(px, pz, seed);
      const roll = rng();
      let archetype = 'manta_drone';
      if (ps.biomeId === 'kelp_forest') archetype = roll < 0.65 ? 'manta_drone' : 'siren_angler';
      else if (ps.biomeId === 'sunken_wreck') archetype = roll < 0.45 ? 'dredge_walker' : roll < 0.75 ? 'manta_drone' : 'siren_angler';
      else if (ps.biomeId === 'basalt_canyon') archetype = roll < 0.52 ? 'siren_angler' : 'dredge_walker';
      else if (ps.biomeId !== 'coral_shelf') archetype = roll < 0.5 ? 'dredge_walker' : 'siren_angler';
      const py = archetype === 'dredge_walker' ? ps.seabedY + 3.0 : Math.min(-12, ps.seabedY + 8.0 + rng() * 10.0);
      enemySpawns.push({ id: `sec_${sectorX}_${sectorZ}_e${i}`, archetype, pos: [px, py, pz], isElite: ps.depthM > 250, biomeId: ps.biomeId });
    }
    if (centerSample.depthM >= 95 && rng() < 0.65) {
      const sx2 = originX + (0.2 + rng() * 0.6) * SECTOR_SIZE, sz2 = originZ + (0.2 + rng() * 0.6) * SECTOR_SIZE;
      const s2 = sampleOceanWorld(sx2, sz2, seed);
      enemySpawns.push({
        id: `sec_${sectorX}_${sectorZ}_v2_e0`, archetype: s2.depthM >= 170 && rng() < 0.5 ? 'shield_tender' : 'leech_swarmer',
        pos: [sx2, Math.min(-14, s2.seabedY + 10), sz2], isElite: s2.depthM > 280, biomeId: s2.biomeId,
      });
    }
  }

  const heroLandmarks = getSectorHeroLandmarks(sectorX, sectorZ, seed, sampleSeabedHeight);
  const towableCanisters = [];
  for (let i = 0; i < heroLandmarks.length; i++) {
    const lm = heroLandmarks[i];
    if (Array.isArray(lm.colliders)) for (let c = 0; c < lm.colliders.length; c++) colliders.push(lm.colliders[c]);
    if (Array.isArray(lm.canisters)) for (let k = 0; k < lm.canisters.length; k++) towableCanisters.push(lm.canisters[k]);
  }
  const { thermoclines, brinePools, depthRelics, sosBeacons } = getSectorDynamicHazards(sectorX, sectorZ, seed, sampleOceanWorld);
  return { extractionZones, seaMines, enemySpawns, colliders, vents, heroLandmarks, thermoclines, brinePools, depthRelics, sosBeacons, towableCanisters };
}

export function sampleTacticalEnvironment(wx, wy, wz, seed = 1337, activeVents = [], dynamicCtx = null) {
  const world = sampleOceanWorld(wx, wz, seed);
  let inKelpCanopy = world.kelpDensity > 0.35 && (wy - world.seabedY) < 22;
  let inSlipstream = false, slipstreamVec = [0, 0, 0];
  if (world.biomeId === 'basalt_canyon') {
    inSlipstream = true;
    const cx = world.currentVec[0], cz = world.currentVec[2], cLen = Math.hypot(cx, cz);
    const dirX = cLen > 1e-4 ? cx / cLen : 1, dirZ = cLen > 1e-4 ? cz / cLen : 0;
    const jetSpeed = 14.0 + 4.0 * clamp(world.slope * 1.5, 0, 1);
    slipstreamVec = [dirX * jetSpeed, 0, dirZ * jetSpeed];
  }
  let dynSource = dynamicCtx;
  if (!dynSource) {
    const { sx, sz } = getSectorCoords(wx, wz);
    const heroLandmarks = getSectorHeroLandmarks(sx, sz, seed, sampleSeabedHeight);
    const { thermoclines, brinePools } = getSectorDynamicHazards(sx, sz, seed, sampleOceanWorld);
    dynSource = { heroLandmarks, thermoclines, brinePools };
  }
  const hazards = sampleDynamicHazardsAt(wx, wy, wz, dynSource);
  if (hazards.inLandmarkAlcove) inKelpCanopy = true;
  return {
    world, inKelpCanopy, inSlipstream, slipstreamVec, ventHeated: false, ventScalded: false,
    inThermocline: hazards.inThermocline, thermoclineVec: hazards.thermoclineVec, thermoclineId: hazards.thermoclineId,
    inBrinePool: hazards.inBrinePool, brineDps: hazards.brineDps, brineSinkAccel: hazards.brineSinkAccel, brinePoolId: hazards.brinePoolId,
    insideLandmark: hazards.insideLandmark, inLandmarkAlcove: hazards.inLandmarkAlcove,
  };
}

export function sampleTrenchShelfTier(x, z, seed = 1337) {
  const world = sampleOceanWorld(x, z, seed);
  const depthM = world.depthM;
  const shelf = getShelfTierForDepth(depthM);
  const stepSpanM = shelf.tier === 1 ? 42.0 : shelf.tier === 2 ? 75.0 : 120.0;
  const terracedDepthM = clamp(applySmoothTerrace(depthM, stepSpanM, 0.58), 12.0, 1850.0);
  const span = 16.0;
  const dE = -sampleSeabedHeight(x + span, z, seed), dW = -sampleSeabedHeight(x - span, z, seed);
  const dN = -sampleSeabedHeight(x, z - span, seed), dS = -sampleSeabedHeight(x, z + span, seed);
  const dropOffGradient = Math.round(Math.hypot((dE - dW) / (2 * span), (dS - dN) / (2 * span)) * 1000) / 1000;
  const spanDepth = Math.max(1, shelf.maxDepthM - shelf.minDepthM);
  const shelfProgress01 = Math.round(clamp((depthM - shelf.minDepthM) / spanDepth, 0, 1) * 1000) / 1000;
  const distToBoundaryM = Math.min(Math.abs(depthM - 125), Math.abs(depthM - 285), Math.abs(depthM - 410));
  const nearDropOff = distToBoundaryM <= 18.0 || dropOffGradient >= 0.42;
  return {
    shelfId: shelf.id, tier: shelf.tier, shelfName: shelf.name,
    depthM: Math.round(depthM * 100) / 100, seabedY: world.seabedY,
    terracedDepthM: Math.round(terracedDepthM * 100) / 100, terracedSeabedY: Math.round(-terracedDepthM * 100) / 100,
    shelfProgress01, nearDropOff, dropOffGradient,
    bankBonusMult: shelf.bankBonusMult, relicTierId: shelf.relicTierId, accentHex: shelf.accentHex,
    biomeId: world.biomeId, normal: world.normal,
  };
}
