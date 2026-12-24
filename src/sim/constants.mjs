// Pure deterministic constants & balance tables for Ironreef: Deepwater Mech-Breaker
// Zero DOM / Zero Three.js dependencies. Campaign catalogs live in `./constants_campaign.mjs`
// and frame/enemy rosters live in `./constants_roster.mjs`.

import {
  OVERDRIVE_BASE_DURATION_SEC, OVERDRIVE_MAX_CHARGE, OVERDRIVE_SURGES,
  PARRY_ACTIVE_SEC, PARRY_BASE_COOLDOWN_SEC, PARRY_CAPACITOR_REFUND,
  PARRY_DEFLECT_COOLDOWN_SEC, PARRY_HITSTOP_MS, PARRY_OVERDRIVE_GAIN,
  PARRY_RESONANCE_BURST, PARRY_WARD_GRACE_SEC,
} from './v2_parry_combos.mjs';
import { CURSED_RELIC_TIERS } from './v3_cursed_relics.mjs';
import {
  BLACK_BOX_CODEX, EXPEDITION_CONTRACTS, EXPEDITION_OPERATIONS, FRAME_MODULES,
  MECH_LIVERIES, OPERATION_ORDER, PILOT_RANKS, WINGMAN_MODES,
  computeOperationGrade, computePilotRank,
} from './constants_campaign.mjs';
import {
  ENEMY_ARCHETYPES, HARPOON_SPEED_MPS, MATCH_MODES, MECH_FRAMES, SALVAGE_UPGRADES,
} from './constants_roster.mjs';

export const FIXED_DT = 1 / 60;
export const WATER_DENSITY = 1025.0; // kg/m^3 seawater
export const GRAVITY = 9.81; // m/s^2
export const ATM_PA = 101325.0; // 1 atm surface pressure
export const SPEED_OF_SOUND_WATER = 1500.0; // m/s in seawater
export const SECTOR_SIZE = 256.0; // meters per deterministic world sector
export const WATER_SURFACE_Y = 0.0;
export const MECH_CEILING_Y = -2.4;

export const STAGGER_OVERLOAD_SEC = 3.5;
export const STAGGER_DECAY_DELAY_SEC = 4.0;
export const STAGGER_DECAY_PER_SEC = 18.0;
export const DIRECT_CORE_MULT = 2.2;
export const HARPOON_MAX_RANGE_M = 88.0;
export const EXTRACTION_WINCH_SEC = 35.0;
export const SQUAD_REINFORCEMENTS_DEFAULT = 3;
export const ALLY_REBOOT_HOLD_SEC = 3.5;
export const ALLY_REBOOT_RADIUS_M = 18.0;
export const BLEEDOUT_RESPAWN_SEC = 9.0;
export const VAULT_CRACK_SEC = 10.0;
export const HYDRO_GRAZE_WINDOW_SEC = 0.22;
export const HYDRO_GRAZE_RADIUS_M = 4.5;
export const HYDRO_GRAZE_CAPACITOR_BONUS = 12;

export const MAG_LOCK_MAX_RANGE_M = 6.5;
export const MAG_LOCK_CURRENT_RESIST = 0.85;
export const MAG_LOCK_RECOIL_REDUCTION = 0.45;
export const DIVE_BELL_HOLD_SEC = 28.0;
export const DIVE_BELL_RADIUS_M = 24.0;

export {
  BLACK_BOX_CODEX, CURSED_RELIC_TIERS, ENEMY_ARCHETYPES, EXPEDITION_CONTRACTS,
  EXPEDITION_OPERATIONS, FRAME_MODULES, HARPOON_SPEED_MPS, MATCH_MODES,
  MECH_FRAMES, MECH_LIVERIES, OPERATION_ORDER,
  OVERDRIVE_BASE_DURATION_SEC, OVERDRIVE_MAX_CHARGE, OVERDRIVE_SURGES,
  PARRY_ACTIVE_SEC, PARRY_BASE_COOLDOWN_SEC, PARRY_CAPACITOR_REFUND,
  PARRY_DEFLECT_COOLDOWN_SEC, PARRY_HITSTOP_MS, PARRY_OVERDRIVE_GAIN,
  PARRY_RESONANCE_BURST, PARRY_WARD_GRACE_SEC,
  PILOT_RANKS, SALVAGE_UPGRADES, WINGMAN_MODES,
  computeOperationGrade, computePilotRank,
};

export const BIOMES = Object.freeze({
  coral_shelf: { id: 'coral_shelf', label: 'Sunlit Coral Shelf', minDepth: 0, maxDepth: 70, salvageMult: 1.0, waterColorHex: '#0E9AA7', fogColorHex: '#0B6E7D', causticStrength: 1.0, ambientLight: 0.95, dangerTier: 1 },
  kelp_forest: { id: 'kelp_forest', label: 'Giant Kelp Forest', minDepth: 70, maxDepth: 175, salvageMult: 1.4, waterColorHex: '#1B686A', fogColorHex: '#134D52', causticStrength: 0.58, ambientLight: 0.72, dangerTier: 2 },
  sunken_wreck: { id: 'sunken_wreck', label: 'Twilight Dreadnoughts', minDepth: 175, maxDepth: 350, salvageMult: 2.0, waterColorHex: '#284D59', fogColorHex: '#1D3B46', causticStrength: 0.22, ambientLight: 0.45, dangerTier: 3 },
  basalt_canyon: { id: 'basalt_canyon', label: 'Midnight Abyssal Chasm', minDepth: 350, maxDepth: 750, salvageMult: 3.4, waterColorHex: '#091E3A', fogColorHex: '#061326', causticStrength: 0.04, ambientLight: 0.26, dangerTier: 4 },
  abyssal_trench: { id: 'abyssal_trench', label: 'Abyssal Trench', minDepth: 750, maxDepth: 1350, salvageMult: 5.0, waterColorHex: '#040B1F', fogColorHex: '#030816', causticStrength: 0.0, ambientLight: 0.24, dangerTier: 5 },
  hadal_void: { id: 'hadal_void', label: 'Hadopelagic Void', minDepth: 1350, maxDepth: 2200, salvageMult: 7.2, waterColorHex: '#020612', fogColorHex: '#02040D', causticStrength: 0.0, ambientLight: 0.22, dangerTier: 6 },
});

export const BIOME_ORDER = Object.freeze([
  'coral_shelf', 'kelp_forest', 'sunken_wreck', 'basalt_canyon', 'abyssal_trench', 'hadal_void',
]);

export const DEPTH_SHELVES = Object.freeze({
  TIER_1_SHALLOW: Object.freeze({ id: 'TIER_1_SHALLOW', tier: 1, name: 'SUNLIT CORAL SHELF', label: 'SUNLIT CORAL SHELF', minDepthM: 0, maxDepthM: 125, depthRangeM: Object.freeze([0, -125]), bankBonusMult: 1.25, relicTierId: 'shallow_core', accentHex: '#22D3EE' }),
  TIER_2_TWILIGHT: Object.freeze({ id: 'TIER_2_TWILIGHT', tier: 2, name: 'DREADNOUGHT DROP-OFF', label: 'DREADNOUGHT DROP-OFF', minDepthM: 125, maxDepthM: 285, depthRangeM: Object.freeze([-125, -285]), bankBonusMult: 1.45, relicTierId: 'twilight_relic', accentHex: '#F59E0B' }),
  TIER_3_HADAL: Object.freeze({ id: 'TIER_3_HADAL', tier: 3, name: 'HADAL ABYSS', label: 'HADAL ABYSS', minDepthM: 350, maxDepthM: 1850, depthRangeM: Object.freeze([-350, -1850]), bankBonusMult: 1.65, relicTierId: 'abyssal_heart', accentHex: '#818CF8' }),
});

export const DEPTH_SHELF_ORDER = Object.freeze(['TIER_1_SHALLOW', 'TIER_2_TWILIGHT', 'TIER_3_HADAL']);

export function getShelfTierForDepth(depthM = 0) {
  const d = Math.abs(Number(depthM) || 0);
  if (d >= DEPTH_SHELVES.TIER_3_HADAL.minDepthM) return DEPTH_SHELVES.TIER_3_HADAL;
  if (d >= DEPTH_SHELVES.TIER_2_TWILIGHT.minDepthM) return DEPTH_SHELVES.TIER_2_TWILIGHT;
  return DEPTH_SHELVES.TIER_1_SHALLOW;
}

export function getBiomeForDepth(depthM) {
  const d = Math.max(0, depthM);
  if (d < BIOMES.coral_shelf.maxDepth) return BIOMES.coral_shelf;
  if (d < BIOMES.kelp_forest.maxDepth) return BIOMES.kelp_forest;
  if (d < BIOMES.sunken_wreck.maxDepth) return BIOMES.sunken_wreck;
  if (d < BIOMES.basalt_canyon.maxDepth) return BIOMES.basalt_canyon;
  if (d < BIOMES.abyssal_trench.maxDepth) return BIOMES.abyssal_trench;
  return BIOMES.hadal_void;
}
