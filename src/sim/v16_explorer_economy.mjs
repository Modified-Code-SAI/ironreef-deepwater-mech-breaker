// Ironreef v16.0: Explorer-First Gated Progression (Credits + Rare Mined Ores + Discovery Milestones).
// Pure deterministic simulation (Zero DOM / Zero Three.js / Zero Math.random; <= 350 LOC).

import { clamp } from './prng.mjs';
import { SUIT_PRESSURE_TIERS, getNextSuitPressureSpec, getSuitPressureSpec } from './v11_abyss_and_suit.mjs';
import {
  V12_CORE_SYSTEMS,
  computeCoreSystemCost,
  normalizeCoreUpgrades,
  purchaseCoreSystemUpgrade,
} from './v12_mech_advancements.mjs';
import { V16_ORE_CATALOG } from './v16_caves_and_mining.mjs';

export const V16_SUIT_REQUIREMENTS = Object.freeze({
  2: Object.freeze({
    tier: 2,
    credits: 850,
    ores: Object.freeze({ coral_quartz: 4, scrap_titanium: 3 }),
    minPoisOrCaves: 2,
    altMissionId: 'm1_first_light',
    altMissionLabel: 'Complete Mission M1',
  }),
  3: Object.freeze({
    tier: 3,
    credits: 1800,
    ores: Object.freeze({ abyssal_cobalt: 5, scrap_titanium: 6 }),
    minPoisOrCaves: 5,
    altMissionId: 'm3_sunken_dreadnought',
    altMissionLabel: 'Complete Mission M3',
  }),
  4: Object.freeze({
    tier: 4,
    credits: 3200,
    ores: Object.freeze({ hadal_voidcrystal: 4, abyssal_cobalt: 6 }),
    minPoisOrCaves: 8,
    altMissionId: 'm5_basalt_shear',
    altMissionLabel: 'Complete Mission M5',
  }),
  5: Object.freeze({
    tier: 5,
    credits: 5200,
    ores: Object.freeze({ hadal_voidcrystal: 8, abyssal_cobalt: 10 }),
    minPoisOrCaves: 12,
    altMissionId: null,
    altMissionLabel: null,
  }),
});

export const V16_CORE_ORE_REQUIREMENTS = Object.freeze({
  1: Object.freeze({}),
  2: Object.freeze({ coral_quartz: 2 }),
  3: Object.freeze({ abyssal_cobalt: 3 }),
  4: Object.freeze({ hadal_voidcrystal: 3 }),
  5: Object.freeze({ hadal_voidcrystal: 5 }),
});

export function computeV16CoreCost(systemId, currentTier = 0) {
  const base = computeCoreSystemCost(systemId, currentTier);
  return Math.round(base * 1.45);
}

function countDiscoveredPoisAndCaves(v8Campaign, v16Caves) {
  const pois = Array.isArray(v8Campaign?.discoveredPoiIds) ? v8Campaign.discoveredPoiIds : [];
  const poiCount = pois.filter((id) => id && id !== 'poi_dry_dock').length;
  const extraPois = Array.isArray(v8Campaign?.v13Campaign?.discoveredExtraPoiIds)
    ? v8Campaign.v13Campaign.discoveredExtraPoiIds.length
    : 0;
  let caveCount = 0;
  if (Array.isArray(v16Caves)) {
    for (let i = 0; i < v16Caves.length; i++) if (v16Caves[i]?.discovered) caveCount++;
  } else if (Array.isArray(v8Campaign?.discoveredCaveIds)) {
    caveCount = v8Campaign.discoveredCaveIds.length;
  }
  return poiCount + extraPois + caveCount;
}

export function checkV16SuitUpgradeGate(profile, v8Campaign = null, v16Inventory = null, nextTier = 2, v16Caves = null) {
  const tier = clamp(Math.floor(Number(nextTier) || 2), 2, SUIT_PRESSURE_TIERS.length);
  const spec = getSuitPressureSpec(tier);
  const req = V16_SUIT_REQUIREMENTS[tier];
  const missing = [];
  if (!req) return { ok: false, nextTier: tier, spec, req: null, missing };

  const bank = Math.max(0, Number(profile?.salvageBank) || 0);
  if (bank < req.credits) {
    missing.push({ kind: 'credits', id: 'salvageBank', label: 'Salvage Credits', have: bank, need: req.credits });
  }

  const inv = v16Inventory && typeof v16Inventory === 'object' ? v16Inventory : {};
  for (const [oreId, needQty] of Object.entries(req.ores)) {
    const haveQty = Math.max(0, Math.floor(Number(inv[oreId]) || 0));
    if (haveQty < needQty) {
      missing.push({
        kind: 'ore',
        id: oreId,
        label: V16_ORE_CATALOG[oreId]?.name || oreId,
        have: haveQty,
        need: needQty,
      });
    }
  }

  const discoveredCount = countDiscoveredPoisAndCaves(v8Campaign, v16Caves);
  const completedMissions = Array.isArray(v8Campaign?.completedMissionIds) ? v8Campaign.completedMissionIds : [];
  const missionMet = Boolean(req.altMissionId && completedMissions.includes(req.altMissionId));
  if (discoveredCount < req.minPoisOrCaves && !missionMet) {
    missing.push({
      kind: 'milestone',
      id: 'pois_or_caves',
      label: req.altMissionLabel ? `Discover ${req.minPoisOrCaves} POIs/Caves (or ${req.altMissionLabel})` : `Discover ${req.minPoisOrCaves} POIs/Caves`,
      have: discoveredCount,
      need: req.minPoisOrCaves,
    });
  }

  return { ok: missing.length === 0, nextTier: tier, spec, req, missing };
}

export function purchaseV16SuitUpgrade(profile, v8Campaign = null, v16Inventory = null, v16Caves = null) {
  if (!profile || typeof profile !== 'object') return { ok: false, reason: 'invalid', missing: [] };
  const curTier = clamp(
    Math.floor(Number(v8Campaign?.suitPressureTier ?? profile.suitPressureTier ?? profile.v8Campaign?.suitPressureTier ?? 1)),
    1,
    SUIT_PRESSURE_TIERS.length
  );
  const next = getNextSuitPressureSpec(curTier);
  if (!next) {
    return { ok: false, reason: 'maxed', tier: curTier, ratedDepthM: getSuitPressureSpec(curTier).ratedDepthM, missing: [] };
  }
  const gate = checkV16SuitUpgradeGate(profile, v8Campaign, v16Inventory, next.tier, v16Caves);
  if (!gate.ok) {
    const first = gate.missing[0];
    const reason = first?.kind === 'credits' ? 'funds' : first?.kind === 'ore' ? 'ore' : 'milestone';
    return {
      ok: false,
      reason,
      nextTier: next.tier,
      cost: gate.req.credits,
      salvageBank: Math.max(0, Number(profile.salvageBank) || 0),
      missing: gate.missing,
    };
  }

  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) - gate.req.credits;
  if (v16Inventory && typeof v16Inventory === 'object') {
    for (const [oreId, needQty] of Object.entries(gate.req.ores)) {
      v16Inventory[oreId] = Math.max(0, Math.floor(Number(v16Inventory[oreId]) || 0) - needQty);
    }
  }
  profile.suitPressureTier = next.tier;
  if (profile.v8Campaign && typeof profile.v8Campaign === 'object') {
    profile.v8Campaign.suitPressureTier = next.tier;
  }
  if (v8Campaign && typeof v8Campaign === 'object') {
    v8Campaign.suitPressureTier = next.tier;
  }

  return {
    ok: true,
    prevTier: curTier,
    newTier: next.tier,
    tierLabel: next.label,
    ratedDepthM: next.ratedDepthM,
    zoneUnlock: next.zoneUnlock,
    cost: gate.req.credits,
    oresSpent: { ...gate.req.ores },
    salvageBank: profile.salvageBank,
    missing: [],
  };
}

export function checkV16CoreUpgradeGate(profile, systemId, v16Inventory = null) {
  const spec = V12_CORE_SYSTEMS[systemId];
  if (!profile || !spec) return { ok: false, reason: 'invalid', missing: [] };
  const upgrades = normalizeCoreUpgrades(profile.upgrades);
  const curTier = upgrades[systemId] || 0;
  if (curTier >= spec.maxTier) return { ok: false, reason: 'maxed', tier: curTier, missing: [] };
  const nextTier = curTier + 1;
  const cost = computeV16CoreCost(systemId, curTier);
  const oreReqs = V16_CORE_ORE_REQUIREMENTS[nextTier] || {};
  const missing = [];
  const bank = Math.max(0, Number(profile.salvageBank) || 0);
  if (bank < cost) {
    missing.push({ kind: 'credits', id: 'salvageBank', label: 'Salvage Credits', have: bank, need: cost });
  }
  const inv = v16Inventory && typeof v16Inventory === 'object' ? v16Inventory : {};
  for (const [oreId, needQty] of Object.entries(oreReqs)) {
    const haveQty = Math.max(0, Math.floor(Number(inv[oreId]) || 0));
    if (haveQty < needQty) {
      missing.push({
        kind: 'ore',
        id: oreId,
        label: V16_ORE_CATALOG[oreId]?.name || oreId,
        have: haveQty,
        need: needQty,
      });
    }
  }
  return { ok: missing.length === 0, curTier, nextTier, cost, oreReqs, missing };
}

export function purchaseV16CoreUpgrade(profile, systemId, v16Inventory = null) {
  if (v16Inventory == null) {
    return purchaseCoreSystemUpgrade(profile, systemId);
  }
  const spec = V12_CORE_SYSTEMS[systemId];
  if (!profile || !spec) return { ok: false, reason: 'invalid', missing: [] };
  profile.upgrades = normalizeCoreUpgrades(profile.upgrades);
  const gate = checkV16CoreUpgradeGate(profile, systemId, v16Inventory);
  if (!gate.ok) {
    const reason = gate.reason || (gate.missing[0]?.kind === 'credits' ? 'funds' : 'ore');
    return { ok: false, reason, cost: gate.cost || 0, salvageBank: profile.salvageBank || 0, missing: gate.missing };
  }

  profile.salvageBank = Math.max(0, Number(profile.salvageBank) || 0) - gate.cost;
  for (const [oreId, needQty] of Object.entries(gate.oreReqs)) {
    v16Inventory[oreId] = Math.max(0, Math.floor(Number(v16Inventory[oreId]) || 0) - needQty);
  }
  profile.upgrades[systemId] = gate.nextTier;

  return {
    ok: true,
    systemId,
    label: spec.label,
    prevTier: gate.curTier,
    newTier: gate.nextTier,
    cost: gate.cost,
    oresSpent: { ...gate.oreReqs },
    salvageBank: profile.salvageBank,
    upgrades: { ...profile.upgrades },
    missing: [],
  };
}
