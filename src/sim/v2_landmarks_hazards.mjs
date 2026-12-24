// Pure deterministic v2.0 Hero Landmarks (Sunken Kelp Cathedral Arch, Breached Dreadnought
// Reactor Bay, Hadal Abyssal Citadel), Dynamic Hazards (Thermocline Shear Currents,
// Toxic Brine Pools with 6x Hadal rim relics), Depth-Tier Relics, and 8 Wreck SOS Beacons.
// Zero DOM / Zero Three.js dependencies.

import { SECTOR_SIZE } from './constants.mjs';
import { clamp, hash2i, mulberry32 } from './prng.mjs';
import { DEPTH_RELIC_TIERS, getDepthRelicTier } from './v2_augments.mjs';
import { getCursedRelicTierForDepth } from './v3_cursed_relics.mjs';

export const HERO_LANDMARK_SPECS = Object.freeze({
  kelp_cathedral_arch: { id: 'kelp_cathedral_arch', name: 'Sunken Kelp Cathedral Arch', code: 'LANDMARK-01', minDepthM: 55, maxDepthM: 145, radiusM: 46, archHeightM: 28, relicTier: 'shallow_core' },
  dreadnought_reactor_bay: { id: 'dreadnought_reactor_bay', name: 'Breached Dreadnought Reactor Bay', code: 'LANDMARK-02', minDepthM: 165, maxDepthM: 345, radiusM: 60, archHeightM: 34, relicTier: 'twilight_relic' },
  hadal_abyss_citadel: { id: 'hadal_abyss_citadel', name: 'Hadal Abyssal Citadel', code: 'LANDMARK-03', minDepthM: 750, maxDepthM: 1800, radiusM: 76, archHeightM: 40, relicTier: 'hadal_artifact' },
});

export const BRINE_POOL_DPS = 18.0;
export const BRINE_POOL_SINK_ACCEL = 5.4;
export const SOS_SCAN_RADIUS_M = 24.0;
export const SOS_SCAN_DURATION_SEC = 2.4;

export const WRECK_SOS_CODEX_IDS = Object.freeze([
  'log_sos_kelp_arch',
  'log_sos_reactor_bay',
  'log_sos_kraken_ai',
  'log_sos_thermocline',
  'log_sos_brine_pool',
  'log_sos_hadal_caldera',
  'log_sos_leech_packs',
  'log_sos_cartel_signal',
]);

function makeHeroLandmarkObject(id, landmarkType, x, seabedY, z, yaw, scale = 1.0, sampleHeightFn = null, seed = 1337) {
  const spec = HERO_LANDMARK_SPECS[landmarkType] || HERO_LANDMARK_SPECS.kelp_cathedral_arch;
  const r = spec.radiusM * scale;
  const cy = Math.min(seabedY, clamp(seabedY, -spec.maxDepthM, -spec.minDepthM));
  const colliders = [];
  const pillarCount = landmarkType === 'hadal_abyss_citadel' ? 6 : landmarkType === 'dreadnought_reactor_bay' ? 4 : 3;
  for (let i = 0; i < pillarCount; i++) {
    const ang = yaw + (i / pillarCount) * Math.PI * 2;
    const pr = r * 0.68;
    const cx = x + Math.cos(ang) * pr;
    const cz = z + Math.sin(ang) * pr;
    const gy = typeof sampleHeightFn === 'function' ? sampleHeightFn(cx, cz, seed) : cy;
    colliders.push({
      id: `${id}_col_${i}`, type: landmarkType, landmarkId: id,
      pos: [cx, gy + 7.5, cz],
      radiusM: landmarkType === 'dreadnought_reactor_bay' ? 9.5 : 8.0,
    });
  }
  const stealthAlcoves = landmarkType === 'kelp_cathedral_arch'
    ? [
        { pos: [x - Math.cos(yaw) * 18, cy + 6, z - Math.sin(yaw) * 18], radiusM: 15 },
        { pos: [x + Math.cos(yaw) * 18, cy + 6, z + Math.sin(yaw) * 18], radiusM: 15 },
      ]
    : [];
  const canisters = landmarkType === 'dreadnought_reactor_bay'
    ? [
        { id: `${id}_can_0`, pos: [x + 14, cy + 6, z - 10], vel: [0, 0, 0], radiusM: 2.2, unstable: true, instability: 0, blastRadiusM: 20, damage: 240, resonance: 85, towedById: null, thrown: false, alive: true },
        { id: `${id}_can_1`, pos: [x - 16, cy + 6, z + 12], vel: [0, 0, 0], radiusM: 2.2, unstable: true, instability: 0, blastRadiusM: 20, damage: 240, resonance: 85, towedById: null, thrown: false, alive: true },
      ]
    : [];
  return {
    id, landmarkType, name: spec.name, code: spec.code, pos: [x, cy, z], yaw, scale, radiusM: r,
    minDepthM: spec.minDepthM, maxDepthM: spec.maxDepthM, relicCradlePos: [x, cy + 4.5, z], colliders, stealthAlcoves, canisters,
  };
}

export function getSectorHeroLandmarks(sectorX, sectorZ, seed, sampleHeightFn) {
  const landmarks = [];
  if (sectorX === 0 && sectorZ === -1) {
    const ky = clamp(sampleHeightFn(-32, -114, seed), -145, -58);
    landmarks.push(makeHeroLandmarkObject('lm_kelp_cathedral_core', 'kelp_cathedral_arch', -32, ky, -114, 0.35, 1.0, sampleHeightFn, seed));
    const dy = clamp(sampleHeightFn(82, -204, seed), -340, -165);
    landmarks.push(makeHeroLandmarkObject('lm_dreadnought_bay_core', 'dreadnought_reactor_bay', 82, dy, -204, -0.52, 1.0, sampleHeightFn, seed));
  } else if (sectorX === 0 && sectorZ === -2) {
    const cy = clamp(sampleHeightFn(198, -352, seed), -1800, -750);
    landmarks.push(makeHeroLandmarkObject('lm_hadal_citadel_core', 'hadal_abyss_citadel', 198, cy, -352, 0.9, 1.0, sampleHeightFn, seed));
  } else if (!(sectorX === 0 && sectorZ === 0)) {
    const inSandboxRing = Math.abs(sectorX) <= 4 && Math.abs(sectorZ) <= 4;
    const isCardinalRing1 = Math.abs(sectorX) + Math.abs(sectorZ) === 1;
    const isChecker = ((sectorX + sectorZ) & 1) === 0;
    if (isCardinalRing1 || (inSandboxRing ? isChecker : ((sectorX & 1) === 0 && (sectorZ & 1) === 0))) {
      const h = Math.floor(hash2i(sectorX, sectorZ, seed + 88211) * 0x7fffffff);
      const rng = mulberry32((h ^ (seed >>> 0)) >>> 0);
      const lx = (sectorX + 0.25 + rng() * 0.5) * SECTOR_SIZE;
      const lz = (sectorZ + 0.25 + rng() * 0.5) * SECTOR_SIZE;
      const sy = sampleHeightFn(lx, lz, seed);
      const depth = -sy;
      const type = depth >= 650 ? 'hadal_abyss_citadel' : depth >= 175 ? 'dreadnought_reactor_bay' : 'kelp_cathedral_arch';
      landmarks.push(makeHeroLandmarkObject(`lm_${sectorX}_${sectorZ}`, type, lx, sy, lz, rng() * Math.PI * 2, 0.95 + rng() * 0.2, sampleHeightFn, seed));
    }
  }
  return landmarks;
}

export function getSectorDynamicHazards(sectorX, sectorZ, seed, sampleWorldFn) {
  const h = Math.floor(hash2i(sectorX, sectorZ, seed + 64123) * 0x7fffffff);
  const rng = mulberry32((h ^ (seed >>> 0) ^ 0x45d9f3b) >>> 0);
  const originX = sectorX * SECTOR_SIZE;
  const originZ = sectorZ * SECTOR_SIZE;
  const thermoclines = [];
  const brinePools = [];
  const depthRelics = [];
  const sosBeacons = [];

  // 1. Thermocline Shear Currents (12-20 m/s directional velocity ribbons)
  if (sectorX === 0 && sectorZ === -1) {
    const ty = sampleWorldFn(112, -148, seed).seabedY + 18;
    thermoclines.push({ id: 'thermo_0_-1_core', pos: [112, Math.min(-35, ty), -148], dir: [0.866, 0, -0.5], speedMps: 16.5, lengthM: 115, widthM: 22, heightM: 18 });
  } else if (!(sectorX === 0 && sectorZ === 0) && rng() < 0.72) {
    const tx = originX + (0.2 + rng() * 0.6) * SECTOR_SIZE;
    const tz = originZ + (0.2 + rng() * 0.6) * SECTOR_SIZE;
    const ws = sampleWorldFn(tx, tz, seed);
    const ang = rng() * Math.PI * 2;
    thermoclines.push({
      id: `thermo_${sectorX}_${sectorZ}`, pos: [tx, Math.min(-24, ws.seabedY + 14 + rng() * 14), tz],
      dir: [Math.cos(ang), 0, Math.sin(ang)], speedMps: Math.round((12.0 + rng() * 8.0) * 10) / 10,
      lengthM: 95 + rng() * 45, widthM: 18 + rng() * 8, heightM: 16,
    });
  }

  // 2. Toxic Brine Pools (18 DPS corrosive seabed depressions with Hadal Singularity 6x rim relics)
  const makeBrinePool = (id, bx, bz, radiusM) => {
    const ws = sampleWorldFn(bx, bz, seed);
    const surfaceY = ws.seabedY + 0.65;
    const haloclineY = ws.seabedY + 3.6;
    const poolHeight = 5.5;
    const triggerTopY = ws.seabedY + poolHeight;
    const rimRelics = [];
    for (let k = 0; k < 2; k++) {
      const ang = k * Math.PI + 0.65;
      const rx = bx + Math.cos(ang) * (radiusM + 3.5);
      const rz = bz + Math.sin(ang) * (radiusM + 3.5);
      const ry = sampleWorldFn(rx, rz, seed).seabedY + 0.52;
      rimRelics.push([rx, ry, rz]);
      depthRelics.push({
        id: `${id}_rim_relic_${k}`, tierId: 'hadal_artifact', cursedTierId: 'hadal_singularity',
        multiplier: DEPTH_RELIC_TIERS.hadal_artifact.multiplier, displayMultiplier: 6.0, displayLabel: 'RELIC 6X',
        baseValue: DEPTH_RELIC_TIERS.hadal_artifact.baseValue,
        pos: [rx, ry, rz], collected: false, rimHazard: true,
      });
    }
    brinePools.push({ id, pos: [bx, ws.seabedY, bz], surfaceY, haloclineY, poolHeight, triggerTopY, radiusM, dps: BRINE_POOL_DPS, sinkAccel: BRINE_POOL_SINK_ACCEL, rimRelicPositions: rimRelics });
  };

  if (sectorX === 0 && sectorZ === -2) makeBrinePool('brine_0_-2_caldera', 182, -372, 26);
  else if (sectorX === 1 && sectorZ === -2) makeBrinePool('brine_1_-2_trench', 298, -365, 24);
  else {
    const bx = originX + (0.25 + rng() * 0.5) * SECTOR_SIZE;
    const bz = originZ + (0.25 + rng() * 0.5) * SECTOR_SIZE;
    if (sampleWorldFn(bx, bz, seed).depthM >= 190 && rng() < 0.65) makeBrinePool(`brine_${sectorX}_${sectorZ}`, bx, bz, 18 + rng() * 10);
  }

  // 3. Sector Depth-Tier Relics (v3 display tiers: 1x / 2.5x / 4x / 6x)
  const relicCount = sectorX === 0 && sectorZ === 0 ? 2 : 2 + (rng() < 0.45 ? 1 : 0);
  for (let i = 0; i < relicCount; i++) {
    const rx = sectorX === 0 && sectorZ === 0 ? (i === 0 ? -44 : 52) : originX + (0.16 + rng() * 0.68) * SECTOR_SIZE;
    const rz = sectorX === 0 && sectorZ === 0 ? (i === 0 ? -62 : -76) : originZ + (0.16 + rng() * 0.68) * SECTOR_SIZE;
    const ws = sampleWorldFn(rx, rz, seed);
    const tier = getDepthRelicTier(ws.depthM);
    const cTier = getCursedRelicTierForDepth(ws.depthM);
    depthRelics.push({
      id: `relic_${sectorX}_${sectorZ}_${i}`, tierId: tier.id, cursedTierId: cTier.id,
      multiplier: tier.multiplier, displayMultiplier: cTier.multiplier, displayLabel: `RELIC ${cTier.multiplier}X`,
      baseValue: tier.baseValue, pos: [rx, ws.seabedY + 0.52, rz], collected: false, rimHazard: false,
    });
  }

  // 4. Eight canonical scannable Wreck SOS Beacons unlocking Codex entries 9-16
  const canonicalSos = [
    { sx: 0, sz: 0, id: 'sos_beacon_1', codexId: 'log_sos_kelp_arch', x: -34, z: -74 },
    { sx: 0, sz: -1, id: 'sos_beacon_2', codexId: 'log_sos_reactor_bay', x: 66, z: -188 },
    { sx: 0, sz: -1, id: 'sos_beacon_3', codexId: 'log_sos_kraken_ai', x: 74, z: -206 },
    { sx: 0, sz: -1, id: 'sos_beacon_4', codexId: 'log_sos_thermocline', x: 120, z: -140 },
    { sx: 0, sz: -2, id: 'sos_beacon_5', codexId: 'log_sos_brine_pool', x: 162, z: -362 },
    { sx: 0, sz: -2, id: 'sos_beacon_6', codexId: 'log_sos_hadal_caldera', x: 194, z: -326 },
    { sx: -1, sz: -1, id: 'sos_beacon_7', codexId: 'log_sos_leech_packs', x: -92, z: -156 },
    { sx: 1, sz: -1, id: 'sos_beacon_8', codexId: 'log_sos_cartel_signal', x: 295, z: -165 },
  ];
  for (let i = 0; i < canonicalSos.length; i++) {
    const b = canonicalSos[i];
    if (b.sx === sectorX && b.sz === sectorZ) {
      const ws = sampleWorldFn(b.x, b.z, seed);
      sosBeacons.push({ id: b.id, codexId: b.codexId, pos: [b.x, ws.seabedY + 2.2, b.z], scanProgress: 0, scanned: false, radiusM: SOS_SCAN_RADIUS_M });
    }
  }
  // 5. 360° Open-Ocean Sandbox Outer-Ring SOS Beacons across sectors -4..+4 (outside initial core [-1..1]x[-2..1])
  const inInitialCore = sectorX >= -1 && sectorX <= 1 && sectorZ >= -2 && sectorZ <= 1;
  if (!inInitialCore && Math.abs(sectorX) <= 4 && Math.abs(sectorZ) <= 4 && ((sectorX + sectorZ) & 1) === 0) {
    const bx = originX + (0.24 + rng() * 0.52) * SECTOR_SIZE;
    const bz = originZ + (0.24 + rng() * 0.52) * SECTOR_SIZE;
    const ws = sampleWorldFn(bx, bz, seed);
    const codexIdx = Math.abs(sectorX * 3 + sectorZ * 7) % WRECK_SOS_CODEX_IDS.length;
    sosBeacons.push({
      id: `sos_360_${sectorX}_${sectorZ}`,
      codexId: WRECK_SOS_CODEX_IDS[codexIdx],
      pos: [bx, ws.seabedY + 2.2, bz],
      scanProgress: 0,
      scanned: false,
      radiusM: SOS_SCAN_RADIUS_M,
    });
  }
  return { thermoclines, brinePools, depthRelics, sosBeacons };
}

export function sampleDynamicHazardsAt(wx, wy, wz, { thermoclines = [], brinePools = [], heroLandmarks = [] } = {}) {
  let inThermocline = false, thermoclineVec = [0, 0, 0], thermoclineId = null;
  for (let i = 0; i < thermoclines.length; i++) {
    const th = thermoclines[i];
    if (!th || !th.pos) continue;
    const dx = wx - th.pos[0], dy = wy - th.pos[1], dz = wz - th.pos[2];
    if (Math.abs(dy) > (th.heightM || 18) * 0.5) continue;
    if (Math.abs(dx * th.dir[0] + dz * th.dir[2]) > (th.lengthM || 110) * 0.5) continue;
    if (Math.abs(-dx * th.dir[2] + dz * th.dir[0]) <= (th.widthM || 20) * 0.5) {
      inThermocline = true;
      thermoclineId = th.id;
      thermoclineVec = [th.dir[0] * th.speedMps, 0, th.dir[2] * th.speedMps];
      break;
    }
  }
  let inBrinePool = false, brineDps = 0, brineSinkAccel = 0, brinePoolId = null;
  for (let i = 0; i < brinePools.length; i++) {
    const bp = brinePools[i];
    if (!bp || !bp.pos) continue;
    const topY = Math.max(bp.haloclineY ?? -Infinity, bp.triggerTopY ?? (bp.pos[1] + (bp.poolHeight || 5.5)));
    if (Math.hypot(wx - bp.pos[0], wz - bp.pos[2]) <= (bp.radiusM || 22) && wy <= topY) {
      inBrinePool = true;
      brineDps = bp.dps || BRINE_POOL_DPS;
      brineSinkAccel = bp.sinkAccel || BRINE_POOL_SINK_ACCEL;
      brinePoolId = bp.id;
      break;
    }
  }
  let insideLandmark = null, inLandmarkAlcove = false;
  for (let i = 0; i < heroLandmarks.length; i++) {
    const lm = heroLandmarks[i];
    if (!lm || !lm.pos) continue;
    if (Math.hypot(wx - lm.pos[0], wy - lm.pos[1], wz - lm.pos[2]) <= (lm.radiusM || 50)) {
      insideLandmark = lm;
      for (let a = 0; a < (lm.stealthAlcoves?.length || 0); a++) {
        const al = lm.stealthAlcoves[a];
        if (Math.hypot(wx - al.pos[0], wy - al.pos[1], wz - al.pos[2]) <= al.radiusM) { inLandmarkAlcove = true; break; }
      }
      break;
    }
  }
  return { inThermocline, thermoclineVec, thermoclineId, inBrinePool, brineDps, brineSinkAccel, brinePoolId, insideLandmark, inLandmarkAlcove };
}
