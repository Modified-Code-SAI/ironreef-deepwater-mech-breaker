// Ironreef v16.0: Enterable Underwater Caves & Rare Mineral Mining System.
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random; <= 350 LOC).

import { clamp, hash2i, hashStringSeed, mulberry32, smoothstep } from './prng.mjs';
import { sampleOceanWorld, sampleSeabedHeight } from './world_gen.mjs';
import { checkLineOfSight3D } from './v10_ai_director.mjs';

export const V16_ORE_IDS = Object.freeze(['coral_quartz', 'scrap_titanium', 'abyssal_cobalt', 'hadal_voidcrystal']);

export const V16_ORE_CATALOG = Object.freeze({
  coral_quartz: Object.freeze({ id: 'coral_quartz', name: 'Coral Quartz', minDepthM: 15, maxDepthM: 165, sellCr: 45, colorHex: '#F59E0B', modelId: 'prop_ore_coral_quartz' }),
  scrap_titanium: Object.freeze({ id: 'scrap_titanium', name: 'Scrap Titanium', minDepthM: 20, maxDepthM: 650, sellCr: 30, colorHex: '#94A3B8', modelId: 'prop_ore_coral_quartz' }),
  abyssal_cobalt: Object.freeze({ id: 'abyssal_cobalt', name: 'Abyssal Cobalt', minDepthM: 145, maxDepthM: 760, sellCr: 95, colorHex: '#38BDF8', modelId: 'prop_ore_abyssal_cobalt' }),
  hadal_voidcrystal: Object.freeze({ id: 'hadal_voidcrystal', name: 'Hadal Voidcrystal', minDepthM: 680, maxDepthM: 1850, sellCr: 185, colorHex: '#A78BFA', modelId: 'prop_ore_hadal_voidcrystal' }),
});

export const V16_CAVE_NETWORKS = Object.freeze([
  Object.freeze({
    id: 'cave_coral_grotto', name: 'Coral Shelf Grotto', biomeId: 'coral_shelf',
    entrance: Object.freeze([-38, -72]), yaw: 0.45, discoveryBonusCr: 160,
    ores: Object.freeze(['coral_quartz', 'scrap_titanium', 'coral_quartz']),
    segs: Object.freeze([{ len: 22, widthM: 14, heightM: 9.5, dYaw: 0.0 }, { len: 20, widthM: 14.5, heightM: 9.5, dYaw: 0.36 }, { len: 18, widthM: 16, heightM: 10.5, dYaw: 0.22 }]),
  }),
  Object.freeze({
    id: 'cave_kelp_tunnel', name: 'Kelp Smuggler Tunnel', biomeId: 'kelp_forest',
    entrance: Object.freeze([-52, -135]), yaw: -0.35, discoveryBonusCr: 220,
    ores: Object.freeze(['coral_quartz', 'abyssal_cobalt', 'scrap_titanium']),
    segs: Object.freeze([{ len: 24, widthM: 13, heightM: 9.5, dYaw: 0.0 }, { len: 22, widthM: 15.5, heightM: 10.0, dYaw: -0.32 }, { len: 18, widthM: 16, heightM: 10.8, dYaw: -0.18 }]),
  }),
  Object.freeze({
    id: 'cave_dreadnought_seacave', name: 'Dreadnought Sea-Cave', biomeId: 'sunken_wreck',
    entrance: Object.freeze([96, -226]), yaw: 0.72, discoveryBonusCr: 290,
    ores: Object.freeze(['scrap_titanium', 'abyssal_cobalt', 'abyssal_cobalt']),
    segs: Object.freeze([{ len: 24, widthM: 14, heightM: 10.0, dYaw: 0.0 }, { len: 22, widthM: 14, heightM: 10.0, dYaw: 0.30 }, { len: 20, widthM: 16, heightM: 11.0, dYaw: -0.15 }]),
  }),
  Object.freeze({
    id: 'cave_basalt_fissure', name: 'Midnight Basalt Fissure', biomeId: 'basalt_canyon',
    entrance: Object.freeze([195, -378]), yaw: -0.58, discoveryBonusCr: 360,
    ores: Object.freeze(['abyssal_cobalt', 'scrap_titanium', 'abyssal_cobalt']),
    segs: Object.freeze([{ len: 24, widthM: 13, heightM: 9.5, dYaw: 0.0 }, { len: 22, widthM: 15, heightM: 10.5, dYaw: -0.34 }, { len: 18, widthM: 16, heightM: 11.0, dYaw: 0.24 }]),
  }),
  Object.freeze({
    id: 'cave_trench_hollow', name: 'Abyssal Trench Hollow', biomeId: 'abyssal_trench',
    entrance: Object.freeze([385, -565]), yaw: 0.42, discoveryBonusCr: 440,
    ores: Object.freeze(['abyssal_cobalt', 'hadal_voidcrystal', 'hadal_voidcrystal']),
    segs: Object.freeze([{ len: 24, widthM: 14, heightM: 10.0, dYaw: 0.0 }, { len: 22, widthM: 14, heightM: 10.5, dYaw: 0.28 }, { len: 20, widthM: 16, heightM: 11.0, dYaw: 0.25 }]),
  }),
  Object.freeze({
    id: 'cave_hadal_vault', name: 'Hadal Void Cavern', biomeId: 'hadal_void',
    entrance: Object.freeze([695, -1095]), yaw: -0.45, discoveryBonusCr: 560,
    ores: Object.freeze(['hadal_voidcrystal', 'hadal_voidcrystal', 'abyssal_cobalt']),
    segs: Object.freeze([{ len: 24, widthM: 14, heightM: 10.0, dYaw: 0.0 }, { len: 22, widthM: 15, heightM: 10.5, dYaw: -0.30 }, { len: 20, widthM: 16, heightM: 11.0, dYaw: 0.18 }]),
  }),
]);

export const MINING_RANGE_M = 24.0;
export const MINING_DURATION_SEC = 2.4;
export const NODE_RESPAWN_SEC = 180.0;

export function createDefaultV16Inventory(saved = null) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    coral_quartz: Math.max(0, Math.floor(Number(s.coral_quartz) || 0)),
    scrap_titanium: Math.max(0, Math.floor(Number(s.scrap_titanium) || 0)),
    abyssal_cobalt: Math.max(0, Math.floor(Number(s.abyssal_cobalt) || 0)),
    hadal_voidcrystal: Math.max(0, Math.floor(Number(s.hadal_voidcrystal) || 0)),
  };
}

export function normalizeV16Inventory(raw) {
  return createDefaultV16Inventory(raw);
}

function buildCaveGeometry(tpl, seed) {
  let curX = tpl.entrance[0], curZ = tpl.entrance[1], yaw = tpl.yaw;
  const segments = [];
  for (let i = 0; i < tpl.segs.length; i++) {
    const s = tpl.segs[i];
    yaw += s.dYaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const cx = curX + fx * (s.len * 0.5), cz = curZ + fz * (s.len * 0.5);
    const floorY = sampleSeabedHeight(cx, cz, seed);
    const prev = segments[i - 1];
    const effInnerH = prev ? Math.max(s.heightM, Math.round((prev.y + 5.5 - floorY) * 100) / 100) : s.heightM;
    const innerHalfW = s.widthM * 0.5;
    segments.push({
      id: `${tpl.id}_seg_${i}`, x: Math.round(cx * 100) / 100, y: Math.round(floorY * 100) / 100, z: Math.round(cz * 100) / 100,
      yaw, lengthM: s.len, innerHalfW, outerHalfW: innerHalfW + 3.8, innerHeight: effInnerH, outerHeight: effInnerH + 4.2, surface: 'rock',
    });
    curX += fx * (s.len - 1.2);
    curZ += fz * (s.len - 1.2);
  }
  const lastSeg = segments[segments.length - 1];
  const entY = sampleSeabedHeight(tpl.entrance[0], tpl.entrance[1], seed);
  return {
    id: tpl.id, name: tpl.name, biomeId: tpl.biomeId,
    entrancePos: [tpl.entrance[0], entY, tpl.entrance[1]], chamberPos: [lastSeg.x, lastSeg.y + 3.0, lastSeg.z],
    yaw: tpl.yaw, discoveryBonusCr: tpl.discoveryBonusCr, discovered: false, segments,
  };
}

export function createV16CavesAndMiningState(seed = 1337) {
  const numSeed = typeof seed === 'number' ? seed >>> 0 : hashStringSeed(String(seed || 1337));
  const rng = mulberry32((numSeed ^ 0x91e10da5) >>> 0);
  const caves = V16_CAVE_NETWORKS.map((tpl) => buildCaveGeometry(tpl, numSeed));
  const nodes = [];

  for (let i = 0; i < caves.length; i++) {
    const cave = caves[i], tpl = V16_CAVE_NETWORKS[i], s0 = cave.segments[0], ch = cave.segments[cave.segments.length - 1];
    for (let k = 0; k < 3; k++) {
      const seg = k === 0 ? s0 : ch;
      const rgtX = Math.cos(seg.yaw), rgtZ = -Math.sin(seg.yaw), fwdX = -Math.sin(seg.yaw), fwdZ = -Math.cos(seg.yaw);
      const lat = k === 0 ? -(seg.innerHalfW * 0.42) : (k === 1 ? 0 : seg.innerHalfW * 0.48);
      const fwd = k === 0 ? -4.2 : (k === 1 ? 3.5 : -2.5);
      nodes.push({
        id: `ore_cave_${i}_${k}`, oreId: tpl.ores[k] || 'coral_quartz',
        pos: [Math.round((seg.x + rgtX * lat + fwdX * fwd) * 10) / 10, Math.round((seg.y + 1.1) * 10) / 10, Math.round((seg.z + rgtZ * lat + fwdZ * fwd) * 10) / 10],
        hp: 100, maxHp: 100, yieldMin: 2, yieldMax: 4, respawnTimer: 0, alive: true, inCaveId: cave.id,
      });
    }
  }

  const openSpots = [
    [32, -32, 'coral_quartz'], [-18, -42, 'coral_quartz'], [46, -54, 'scrap_titanium'],
    [-30, -96, 'coral_quartz'], [14, -108, 'scrap_titanium'], [-48, -124, 'abyssal_cobalt'],
    [54, -168, 'scrap_titanium'], [76, -184, 'abyssal_cobalt'], [28, -214, 'abyssal_cobalt'],
    [136, -285, 'abyssal_cobalt'], [182, -338, 'scrap_titanium'], [238, -395, 'abyssal_cobalt'],
    [298, -510, 'abyssal_cobalt'], [360, -630, 'hadal_voidcrystal'], [440, -760, 'hadal_voidcrystal'],
    [540, -940, 'hadal_voidcrystal'], [635, -1055, 'hadal_voidcrystal'], [725, -1140, 'hadal_voidcrystal'],
  ];
  for (let i = 0; i < openSpots.length; i++) {
    const [bx, bz, oreId] = openSpots[i];
    const ox = bx + (rng() - 0.5) * 10, oz = bz + (rng() - 0.5) * 10;
    const ws = sampleOceanWorld(ox, oz, numSeed);
    nodes.push({
      id: `ore_open_${i}`, oreId,
      pos: [Math.round(ox * 10) / 10, Math.round((ws.seabedY + 0.9) * 10) / 10, Math.round(oz * 10) / 10],
      hp: 100, maxHp: 100, yieldMin: 2, yieldMax: 4, respawnTimer: 0, alive: true, inCaveId: null,
    });
  }

  return { caves, nodes, discoveredCaveIds: [] };
}

export function sampleCaveDarkness01(pos, caves) {
  if (!pos || !Array.isArray(caves) || caves.length === 0) return 0;
  const px = pos[0], py = pos[1], pz = pos[2];
  let maxDark = 0;
  for (let c = 0; c < caves.length; c++) {
    const segs = caves[c]?.segments;
    if (!Array.isArray(segs)) continue;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s], dx = px - seg.x, dz = pz - seg.z;
      const cy = Math.cos(seg.yaw), sy = Math.sin(seg.yaw);
      const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy, ly = py - seg.y;
      const signedDist = Math.max(Math.abs(lx) - seg.innerHalfW, Math.max(-ly, ly - seg.innerHeight), Math.abs(lz) - seg.lengthM * 0.5);
      if (signedDist < 2.5) {
        const d01 = 1.0 - smoothstep(-2.5, 2.5, signedDist);
        if (d01 > maxDark) maxDark = d01;
      }
    }
  }
  return clamp(maxDark, 0, 1);
}

export function sellOreForCredits(inventory, profile, oreId, qty = 1) {
  const spec = V16_ORE_CATALOG[oreId];
  if (!inventory || !profile || !spec) return { ok: false, reason: 'invalid' };
  const have = Math.max(0, Math.floor(Number(inventory[oreId]) || 0));
  const want = Math.max(1, Math.floor(Number(qty) || 1));
  if (have <= 0) return { ok: false, reason: 'empty' };
  const sellQty = Math.min(have, want);
  const creditsEarned = sellQty * spec.sellCr;
  inventory[oreId] = have - sellQty;
  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) + creditsEarned;
  return { ok: true, oreId, qtySold: sellQty, creditsEarned, salvageBank: profile.salvageBank };
}

export function craftRepairKitFromOre(inventory, profile) {
  if (!inventory || !profile) return { ok: false, reason: 'invalid' };
  const q = Math.max(0, Math.floor(Number(inventory.coral_quartz) || 0));
  const t = Math.max(0, Math.floor(Number(inventory.scrap_titanium) || 0));
  if (q < 2 || t < 1) return { ok: false, reason: 'ore', need: { coral_quartz: 2, scrap_titanium: 1 }, have: { coral_quartz: q, scrap_titanium: t } };
  if (!profile.sinkInventory || typeof profile.sinkInventory !== 'object') {
    profile.sinkInventory = { repairKits: 0, relicInsurance: 0, rerollTokens: 0, overclockTier: 0, prestigeRank: 0 };
  }
  const curKits = Math.max(0, Math.floor(Number(profile.sinkInventory.repairKits) || 0));
  if (curKits >= 9) return { ok: false, reason: 'maxed', repairKits: curKits };
  inventory.coral_quartz = q - 2;
  inventory.scrap_titanium = t - 1;
  profile.sinkInventory.repairKits = curKits + 1;
  return { ok: true, repairKits: profile.sinkInventory.repairKits, inventory: { ...inventory } };
}

export function stepV16CavesAndMining(state, dt, controlsMap = null) {
  const mining = state?.v16Mining;
  if (!mining) return;
  const caves = mining.caves || state.v16Caves || [], nodes = mining.nodes || [], players = state.players || [];
  if (!state.v16Inventory) state.v16Inventory = createDefaultV16Inventory();

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.alive && n.respawnTimer > 0) {
      n.respawnTimer = Math.max(0, n.respawnTimer - dt);
      if (n.respawnTimer <= 0) { n.alive = true; n.hp = n.maxHp; }
    }
  }

  for (let pi = 0; pi < players.length; pi++) {
    const p = players[pi];
    if (!p || !p.alive || !p.isHuman) continue;
    if (sampleCaveDarkness01(p.pos, caves) > 0.35) {
      for (let c = 0; c < caves.length; c++) {
        const cave = caves[c];
        if (!cave.discovered && sampleCaveDarkness01(p.pos, [cave]) > 0.35) {
          cave.discovered = true;
          if (!mining.discoveredCaveIds.includes(cave.id)) mining.discoveredCaveIds.push(cave.id);
          p.carriedSalvage = (p.carriedSalvage || 0) + cave.discoveryBonusCr;
          state.recentEvents?.push({
            kind: 'v16_cave_discovered', audio: true, playerId: p.id,
            caveId: cave.id, name: cave.name, bonusCr: cave.discoveryBonusCr, pos: [...cave.chamberPos],
          });
        }
      }
    }

    const ctrl = controlsMap instanceof Map ? controlsMap.get(p.id) : controlsMap?.[p.id] || p._lastControl || {};
    const wantMine = Boolean(ctrl?.mine || (ctrl?.interactBeacon && !p.nearDiveBell));
    let bestNode = null;
    if (wantMine && p.staggerTimer <= 0) {
      let bestDist = MINING_RANGE_M;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (!n.alive) continue;
        const d = Math.hypot(n.pos[0] - p.pos[0], n.pos[1] - p.pos[1], n.pos[2] - p.pos[2]);
        if (d <= bestDist && checkLineOfSight3D(p.pos, n.pos, state.seed || 1337, state.colliders || null, 4)) {
          bestDist = d;
          bestNode = n;
        }
      }
    }

    if (bestNode) {
      bestNode.hp = Math.max(0, bestNode.hp - (bestNode.maxHp / MINING_DURATION_SEC) * dt);
      p.miningBeam = { active: true, targetNodeId: bestNode.id, targetPos: [...bestNode.pos], oreId: bestNode.oreId, progress01: clamp(1 - bestNode.hp / bestNode.maxHp, 0, 1) };
      if (bestNode.hp <= 0) {
        bestNode.alive = false;
        bestNode.respawnTimer = NODE_RESPAWN_SEC;
        const h = hash2i(Math.round(bestNode.pos[0]), Math.round(bestNode.pos[2]), (state.seed || 1337) + (state.tick || 1));
        const qty = bestNode.yieldMin + Math.floor(h * (bestNode.yieldMax - bestNode.yieldMin + 1));
        state.v16Inventory[bestNode.oreId] = (state.v16Inventory[bestNode.oreId] || 0) + qty;
        state.recentEvents?.push({
          kind: 'v16_ore_mined', audio: true, playerId: p.id, nodeId: bestNode.id,
          oreId: bestNode.oreId, oreName: V16_ORE_CATALOG[bestNode.oreId]?.name || bestNode.oreId, qty, pos: [...bestNode.pos],
        });
        p.miningBeam = { active: false, targetNodeId: null, targetPos: null, oreId: null, progress01: 0 };
      }
    } else {
      p.miningBeam = { active: false, targetNodeId: null, targetPos: null, oreId: null, progress01: 0 };
    }
  }
}
