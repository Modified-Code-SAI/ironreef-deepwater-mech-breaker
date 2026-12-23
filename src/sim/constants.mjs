// Pure deterministic constants & balance tables for Ironreef: Deepwater Mech-Breaker
// Zero DOM / Zero Three.js dependencies.

import { OP_4_APEX_BOSS_RAID } from './v2_augments.mjs';
import {
  OVERDRIVE_BASE_DURATION_SEC,
  OVERDRIVE_MAX_CHARGE,
  OVERDRIVE_SURGES,
  PARRY_ACTIVE_SEC,
  PARRY_BASE_COOLDOWN_SEC,
  PARRY_CAPACITOR_REFUND,
  PARRY_DEFLECT_COOLDOWN_SEC,
  PARRY_HITSTOP_MS,
  PARRY_OVERDRIVE_GAIN,
  PARRY_RESONANCE_BURST,
  PARRY_WARD_GRACE_SEC,
} from './v2_parry_combos.mjs';
import { V2_ENEMY_SPECS } from './v2_boss_kraken.mjs';
import { CURSED_RELIC_TIERS } from './v3_cursed_relics.mjs';
import { V5_EXTRA_FRAME_MODULES, V5_EXTRA_LIVERIES } from './v5_synergies_and_progression.mjs';

export const FIXED_DT = 1 / 60;
export const WATER_DENSITY = 1025.0; // kg/m^3 seawater
export const GRAVITY = 9.81; // m/s^2
export const ATM_PA = 101325.0; // 1 atm surface pressure
export const SPEED_OF_SOUND_WATER = 1500.0; // m/s in seawater
export const SECTOR_SIZE = 256.0; // meters per deterministic world sector
export const WATER_SURFACE_Y = 0.0;
export const MECH_CEILING_Y = -2.4; // keep bathys-frames submerged below surface waves

export const STAGGER_OVERLOAD_SEC = 3.5;
export const STAGGER_DECAY_DELAY_SEC = 4.0;
export const STAGGER_DECAY_PER_SEC = 18.0;
export const DIRECT_CORE_MULT = 2.2;
export const HARPOON_SPEED_MPS = 48.0;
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

// v2.0 Seabed Mag-Lock Anchor, Counter-Pulse Parry & Overdrive Surge constants
export const MAG_LOCK_MAX_RANGE_M = 6.5;
export const MAG_LOCK_CURRENT_RESIST = 0.85;
export const MAG_LOCK_RECOIL_REDUCTION = 0.45;
export {
  OVERDRIVE_BASE_DURATION_SEC,
  OVERDRIVE_MAX_CHARGE,
  OVERDRIVE_SURGES,
  PARRY_ACTIVE_SEC,
  PARRY_BASE_COOLDOWN_SEC,
  PARRY_CAPACITOR_REFUND,
  PARRY_DEFLECT_COOLDOWN_SEC,
  PARRY_HITSTOP_MS,
  PARRY_OVERDRIVE_GAIN,
  PARRY_RESONANCE_BURST,
  PARRY_WARD_GRACE_SEC,
};

export const WINGMAN_MODES = Object.freeze({
  solo: Object.freeze({ id: 'solo', label: 'SOLO', aiWingmen: 0 }),
  escort_1: Object.freeze({ id: 'escort_1', label: '+1 WING', aiWingmen: 1 }),
  escort_2: Object.freeze({ id: 'escort_2', label: '+2 WING', aiWingmen: 2 }),
});

export const EXPEDITION_OPERATIONS = Object.freeze({
  op_1_sunlit_shelf: {
    id: 'op_1_sunlit_shelf',
    code: 'OP 01',
    label: 'REEF RECLAMATION',
    zoneLabel: 'CORAL SHELF & KELP',
    mode: 'coop_pve',
    seed: 1337,
    targetSalvage: 1800,
    spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep',
    bossRequired: false,
    endless: false,
    threatScale: 1.0,
    nextOperationId: 'op_2_dreadnought_purge',
  },
  op_2_dreadnought_purge: {
    id: 'op_2_dreadnought_purge',
    code: 'OP 02',
    label: 'GRAVEYARD PURGE',
    zoneLabel: 'WRECKS & BASALT CANYON',
    mode: 'coop_pve',
    seed: 2409,
    targetSalvage: 2600,
    spawnPos: [36, -110, -148],
    defaultContractId: 'graveyard_clear',
    bossRequired: false,
    endless: false,
    threatScale: 1.18,
    nextOperationId: 'op_3_charybdis_abyss',
  },
  op_3_charybdis_abyss: {
    id: 'op_3_charybdis_abyss',
    code: 'OP 03',
    label: 'PROJECT CHARYBDIS',
    zoneLabel: 'DEEP ABYSSAL TRENCH',
    mode: 'coop_pve',
    seed: 3911,
    targetSalvage: 3200,
    spawnPos: [152, -268, -286],
    defaultContractId: 'leviathan_bounty',
    bossRequired: true,
    endless: false,
    threatScale: 1.32,
    nextOperationId: 'op_4_apex_boss_raid',
  },
  op_4_apex_boss_raid: OP_4_APEX_BOSS_RAID,
  endless_abyss: {
    id: 'endless_abyss',
    code: 'ENDLESS',
    label: 'ENDLESS ABYSS',
    zoneLabel: 'BOUNDLESS DEEP SECTORS',
    mode: 'coop_pve',
    seed: 7771,
    targetSalvage: 999999,
    spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep',
    bossRequired: false,
    endless: true,
    threatScale: 1.12,
    nextOperationId: null,
  },
  pvpve_2v2: {
    id: 'pvpve_2v2',
    code: '2v2',
    label: 'SYNDICATE CLASH',
    zoneLabel: 'ALPHA VS BRAVO EXTRACTION',
    mode: 'pvpve_2v2',
    seed: 5150,
    targetSalvage: 2500,
    spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep',
    bossRequired: false,
    endless: false,
    threatScale: 1.1,
    nextOperationId: null,
  },
});

export const OPERATION_ORDER = Object.freeze([
  'op_1_sunlit_shelf',
  'op_2_dreadnought_purge',
  'op_3_charybdis_abyss',
  'op_4_apex_boss_raid',
  'endless_abyss',
  'pvpve_2v2',
]);

export const EXPEDITION_CONTRACTS = Object.freeze({
  black_box_sweep: {
    id: 'black_box_sweep',
    label: 'BLACK-BOX SWEEP',
    targetDesc: 'CRACK 2 VAULTS',
    goalCount: 2,
    bonusSalvage: 450,
  },
  graveyard_clear: {
    id: 'graveyard_clear',
    label: 'MINEFIELD PURGE',
    targetDesc: 'CLEAR 4 MINES/ELITES',
    goalCount: 4,
    bonusSalvage: 550,
  },
  leviathan_bounty: {
    id: 'leviathan_bounty',
    label: 'CHARYBDIS BOUNTY',
    targetDesc: 'BREAK LEVIATHAN',
    goalCount: 1,
    bonusSalvage: 1100,
  },
  apex_raid_bounty: {
    id: 'apex_raid_bounty',
    label: 'APEX RAID BOUNTY',
    targetDesc: 'BREAK KRAKEN & CHARYBDIS',
    goalCount: 2,
    bonusSalvage: 1600,
  },
});

export const FRAME_MODULES = Object.freeze({
  breaker_twin_overclock: {
    id: 'breaker_twin_overclock',
    frameId: 'breaker',
    slot: 'A',
    label: 'CAVITATION OVERCLOCK',
    desc: '+18% Fire Rate & 6.5s Sonar Tag',
    cost: 400,
  },
  breaker_breach_siphon: {
    id: 'breaker_breach_siphon',
    frameId: 'breaker',
    slot: 'B',
    label: 'BREACH SIPHON WINCH',
    desc: 'Breach Rip Restores +140 HP & +35 Cap',
    cost: 520,
  },
  goliath_slag_injector: {
    id: 'goliath_slag_injector',
    frameId: 'goliath',
    slot: 'A',
    label: 'THERMAL SLAG CORES',
    desc: '+35% Burn DoT & 38m Shock-Pulse',
    cost: 450,
  },
  goliath_aegis_bulwark: {
    id: 'goliath_aegis_bulwark',
    frameId: 'goliath',
    slot: 'B',
    label: 'AEGIS BULWARK PLATE',
    desc: '-25% Front Damage & +120m Crush Depth',
    cost: 560,
  },
  specter_phase_cloak: {
    id: 'specter_phase_cloak',
    frameId: 'specter',
    slot: 'A',
    label: 'PHASE DECOY CAPACITOR',
    desc: '+0.12s Graze & Wider EMP Jam',
    cost: 425,
  },
  specter_hunter_rail: {
    id: 'specter_hunter_rail',
    frameId: 'specter',
    slot: 'B',
    label: 'HUNTER RAIL CAPACITOR',
    desc: '1.65x Flank Crits & +32m Lock Range',
    cost: 540,
  },
  ...V5_EXTRA_FRAME_MODULES,
});

export const MECH_LIVERIES = Object.freeze({
  pelagic_standard: {
    id: 'pelagic_standard',
    label: 'PELAGIC TITANIUM',
    tintHex: '#d8e4f0',
    rimHex: '#67e8f9',
    swatchHex: '#3b6a8c',
    cost: 0,
  },
  hadal_hazard: {
    id: 'hadal_hazard',
    label: 'HADAL HAZARD',
    tintHex: '#f59e0b',
    accentHex: '#18181b',
    rimHex: '#fbbf24',
    swatchHex: '#f59e0b',
    cost: 300,
  },
  abyssal_stealth: {
    id: 'abyssal_stealth',
    label: 'ABYSSAL CARBON',
    tintHex: '#334155',
    accentHex: '#14b8a6',
    rimHex: '#14b8a6',
    swatchHex: '#111827',
    cost: 450,
  },
  coral_vanguard: {
    id: 'coral_vanguard',
    label: 'CORAL VANGUARD',
    tintHex: '#e2e8f0',
    accentHex: '#f43f5e',
    rimHex: '#22d3ee',
    swatchHex: '#f8fafc',
    cost: 600,
  },
  ...V5_EXTRA_LIVERIES,
});

export const PILOT_RANKS = Object.freeze([
  { rank: 1, title: 'CADET DIVER', minSalvage: 0 },
  { rank: 2, title: 'REEF SCOUT', minSalvage: 1200 },
  { rank: 3, title: 'SHELF BREAKER', minSalvage: 3000 },
  { rank: 4, title: 'KELP RANGER', minSalvage: 5500 },
  { rank: 5, title: 'WRECK SALVAGER', minSalvage: 9000 },
  { rank: 6, title: 'CANYON VANGUARD', minSalvage: 13500 },
  { rank: 7, title: 'HADAL WARDEN', minSalvage: 19000 },
  { rank: 8, title: 'TRENCH CAPTAIN', minSalvage: 26000 },
  { rank: 9, title: 'LEVIATHAN SLAYER', minSalvage: 35000 },
  { rank: 10, title: 'ABYSSAL SOVEREIGN', minSalvage: 48000 },
]);

export function computePilotRank(totalSalvage = 0) {
  const s = Math.max(0, Number(totalSalvage) || 0);
  let cur = PILOT_RANKS[0];
  let next = PILOT_RANKS[1] || null;
  for (let i = 0; i < PILOT_RANKS.length; i++) {
    if (s >= PILOT_RANKS[i].minSalvage) {
      cur = PILOT_RANKS[i];
      next = PILOT_RANKS[i + 1] || null;
    }
  }
  const progress01 = next
    ? Math.max(0, Math.min(1, (s - cur.minSalvage) / Math.max(1, next.minSalvage - cur.minSalvage)))
    : 1.0;
  return {
    rank: cur.rank,
    title: cur.title,
    totalSalvage: Math.round(s),
    nextRankSalvage: next ? next.minSalvage : null,
    progress01,
  };
}

export function computeOperationGrade({
  victory = false,
  salvageEarned = 0,
  contractCompleted = false,
  breachRips = 0,
  hydroGrazes = 0,
  leviathanSlain = false,
  reinforcementsLeft = 3,
} = {}) {
  if (!victory) return 'C';
  let score = 0;
  if (salvageEarned >= 2200) score += 25;
  else if (salvageEarned >= 1600) score += 18;
  else score += 10;
  if (contractCompleted) score += 25;
  if (leviathanSlain) score += 25;
  score += Math.min(20, (breachRips || 0) * 6 + (hydroGrazes || 0) * 5);
  score += Math.min(15, Math.max(0, reinforcementsLeft || 0) * 5);
  if (score >= 70) return 'S';
  if (score >= 48) return 'A';
  if (score >= 28) return 'B';
  return 'C';
}

export const BLACK_BOX_CODEX = Object.freeze({
  log_armada: {
    id: 'log_armada',
    title: 'AEGIS ARMADA COLLAPSE',
    text: 'Orbital tether failure dragged three Pelagic dreadnoughts into the fracture shelf. Their black-box cores still ping beneath two hundred meters of rusted steel.',
  },
  log_syndicate: {
    id: 'log_syndicate',
    title: 'PELAGIC VS HADAL',
    text: 'Pelagic Union salvagers run fast vanguard frames to secure surface lift-bags first. Hadal Cartel raiders track acoustic winches to ambush loaded pods.',
  },
  log_constructs: {
    id: 'log_constructs',
    title: 'AEGIS DEFENSE GRID',
    text: 'Autonomous Manta swarms, Dredge-Walkers, and Siren Anglers still enforce pre-collapse exclusion zones. Loud sonar pings and vault winches draw their intercept packs.',
  },
  log_charybdis: {
    id: 'log_charybdis',
    title: 'PROJECT CHARYBDIS',
    text: 'A biomechanical trench leviathan drawn to deep abyssal beacons. Anchor harpoons to basalt arches when its phase-two maelstrom begins pulling.',
  },
  log_kelp_stealth: {
    id: 'log_kelp_stealth',
    title: 'KELP ACOUSTIC MASKING',
    text: 'Giant Macrocystis fronds scatter active sonar returns. Slipping beneath dense kelp canopies cuts autonomous patrol lock-on range nearly in half.',
  },
  log_lift_bags: {
    id: 'log_lift_bags',
    title: 'PNEUMATIC LIFT-BAGS',
    text: 'High-pressure salvage lift-bags multiply banked black-box value by 1.25x on surface ascent, but their 35-second winch pulse broadcasts across 640 meters of ocean.',
  },
  log_slipstreams: {
    id: 'log_slipstreams',
    title: 'BASALT SLIPSTREAMS',
    text: 'Geothermal convection drives 18 m/s jet currents through fractured basalt canyons. Savvy pilots slingshot harpoons off arch ribs to outrun hunter swarms.',
  },
  log_vents: {
    id: 'log_vents',
    title: 'ABYSSAL CURRENT CONVERGENCE',
    text: 'Deep cold-water downwellings sweep through the Midnight Chasm below 450 meters. Ride them with a boosted Mk II pressure suit or anchor down against the pull.',
  },
  log_sos_kelp_arch: {
    id: 'log_sos_kelp_arch',
    title: 'SOS-01: KELP CATHEDRAL ARCH',
    text: 'Beacon recovered beneath the vaulted kelp ribs. Pelagic survey crew logged strange acoustic lensing inside the alcoves before their comms vanished.',
  },
  log_sos_reactor_bay: {
    id: 'log_sos_reactor_bay',
    title: 'SOS-02: REACTOR BAY BREACH',
    text: 'Emergency bulkhead telemetry from Aegis Carrier IX. Coolant canisters ruptured into the split bay as autonomous turret protocols locked the crew out.',
  },
  log_sos_kraken_ai: {
    id: 'log_sos_kraken_ai',
    title: 'SOS-03: AEGIS KRAKEN-CORE',
    text: 'The carrier central defense AI rewired three thermal cooling pylons into an active siege chassis. Shatter the pylons before its containment lasers spin up.',
  },
  log_sos_thermocline: {
    id: 'log_sos_thermocline',
    title: 'SOS-04: THERMOCLINE SHEAR',
    text: 'Dense saline boundaries rip across canyon drops at 20 meters per second. Engage Seabed Mag-Lock anchors before crossing or ride the slipstream blind.',
  },
  log_sos_brine_pool: {
    id: 'log_sos_brine_pool',
    title: 'SOS-05: TOXIC BRINE HALOCLINE',
    text: 'Hypersaline lakes pool inside abyssal basins, eating titanium hulls at 18 DPS while dragging unboosted frames under—yet 6x Hadal Artifacts glitter along their rims.',
  },
  log_sos_hadal_caldera: {
    id: 'log_sos_hadal_caldera',
    title: 'SOS-06: HADAL ABYSS CITADEL',
    text: 'Ancient basalt arches descend into an alien hadopelagic basin past 1,300 meters. Both Charybdis migration tracks and Hadal Cartel salvage buoys converge below.',
  },
  log_sos_leech_packs: {
    id: 'log_sos_leech_packs',
    title: 'SOS-07: LEECH-SWARMER PARASITES',
    text: 'Maintenance siphon drones mutated into capacitor-draining pack hunters. A single timed Counter-Pulse Hydro-Parry shatters latched leeches instantly.',
  },
  log_sos_cartel_signal: {
    id: 'log_sos_cartel_signal',
    title: 'SOS-08: HADAL CARTEL INTERCEPT',
    text: 'Encrypted Cartel freight manifest proving rival pilots are stripping Kraken-Core relays to weaponize deep-tier Field Augments across the trench.',
  },
});

export const BIOMES = Object.freeze({
  coral_shelf: {
    id: 'coral_shelf',
    label: 'Sunlit Coral Shelf',
    minDepth: 0,
    maxDepth: 70,
    salvageMult: 1.0,
    waterColorHex: '#0E9AA7',
    fogColorHex: '#0B6E7D',
    causticStrength: 1.0,
    ambientLight: 0.95,
    dangerTier: 1,
  },
  kelp_forest: {
    id: 'kelp_forest',
    label: 'Giant Kelp Forest',
    minDepth: 70,
    maxDepth: 175,
    salvageMult: 1.4,
    waterColorHex: '#0B6E69',
    fogColorHex: '#084D4E',
    causticStrength: 0.58,
    ambientLight: 0.72,
    dangerTier: 2,
  },
  sunken_wreck: {
    id: 'sunken_wreck',
    label: 'Twilight Dreadnoughts',
    minDepth: 175,
    maxDepth: 350,
    salvageMult: 2.0,
    waterColorHex: '#0D3B66',
    fogColorHex: '#0A2948',
    causticStrength: 0.22,
    ambientLight: 0.45,
    dangerTier: 3,
  },
  basalt_canyon: {
    id: 'basalt_canyon',
    label: 'Midnight Abyssal Chasm',
    minDepth: 350,
    maxDepth: 750,
    salvageMult: 3.4,
    waterColorHex: '#091E3A',
    fogColorHex: '#061326',
    causticStrength: 0.04,
    ambientLight: 0.26,
    dangerTier: 4,
  },
  abyssal_trench: {
    id: 'abyssal_trench',
    label: 'Abyssal Trench',
    minDepth: 750,
    maxDepth: 1350,
    salvageMult: 5.0,
    waterColorHex: '#040B1F',
    fogColorHex: '#030816',
    causticStrength: 0.0,
    ambientLight: 0.24,
    dangerTier: 5,
  },
  hadal_void: {
    id: 'hadal_void',
    label: 'Hadopelagic Void',
    minDepth: 1350,
    maxDepth: 2200,
    salvageMult: 7.2,
    waterColorHex: '#020612',
    fogColorHex: '#02040D',
    causticStrength: 0.0,
    ambientLight: 0.22,
    dangerTier: 6,
  },
});

export const BIOME_ORDER = Object.freeze([
  'coral_shelf',
  'kelp_forest',
  'sunken_wreck',
  'basalt_canyon',
  'abyssal_trench',
  'hadal_void',
]);

export const MECH_FRAMES = Object.freeze({
  breaker: {
    id: 'breaker',
    codeName: 'PELAGIC-01',
    displayName: 'BREAKER',
    role: 'Vanguard Harpoon',
    modelPath: './assets/models/mech_pelagic_breaker.glb',
    portraitPath: './assets/portraits/mech_breaker.png',
    accentHex: '#22D3EE',
    trimHex: '#F59E0B',
    heightM: 4.8,
    radiusM: 1.65,
    massKg: 4200,
    cobOffsetY: 0.42,
    addedMass: [1.35, 1.45, 1.15], // [sway X, heave Y, surge Z]
    dragCdArea: [1.85, 2.1, 0.72], // body-local quadratic Cd * A
    linearDamp: [0.45, 0.55, 0.22],
    thrustSurgeN: 168000,
    thrustStrafeN: 112000,
    thrustHeaveN: 118000,
    boostImpulseMps: 24.5,
    boostCost: 28,
    boostCooldownSec: 1.15,
    maxBankRad: (28 * Math.PI) / 180,
    turnRateRadSec: 2.35,
    pitchRateRadSec: 1.85,
    maxHp: 1000,
    maxResonance: 100,
    maxCapacitor: 100,
    capacitorRegenPerSec: 19,
    ratedDepthM: 350,
    hullDepthBonusM: 0,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([1.9967, 2.617, -1.6156]),
      primaryAlt: Object.freeze([2.1377, 2.6276, -1.5886]),
      harpoon: Object.freeze([-2.0761, 2.8026, -1.297]),
    }),
    primary: {
      name: 'Twin Cavitation Autocannon',
      cooldownSec: 0.16,
      speedMps: 88,
      damage: 34,
      resonance: 7.5,
      rangeM: 145,
      capacitorCost: 2.5,
    },
    harpoon: {
      name: 'Anchor-Harpoon',
      cooldownSec: 4.2,
      speedMps: HARPOON_SPEED_MPS,
      damage: 78,
      resonance: 26,
      breachRipBonus: 185,
      pullForceN: 240000,
      capacitorCost: 14,
    },
    torpedo: {
      name: 'Siege Torpedo Salvo',
      cooldownSec: 6.5,
      count: 2,
      speedMps: 42,
      turnRateRad: 2.4,
      damage: 115,
      resonance: 34,
      splashRadiusM: 11,
      capacitorCost: 30,
    },
    sonar: {
      name: 'Active 3D Sonar',
      cooldownSec: 5.0,
      radiusM: 420,
      revealSec: 4.2,
      acousticHeat: 1.0,
      capacitorCost: 10,
    },
  },
  goliath: {
    id: 'goliath',
    codeName: 'HADAL-04',
    displayName: 'GOLIATH',
    role: 'Trench Siege',
    modelPath: './assets/models/mech_hadal_goliath.glb',
    portraitPath: './assets/portraits/mech_goliath.png',
    accentHex: '#F59E0B',
    trimHex: '#EF4444',
    heightM: 5.2,
    radiusM: 1.9,
    massKg: 5800,
    cobOffsetY: 0.48,
    addedMass: [1.48, 1.55, 1.24],
    dragCdArea: [2.25, 2.5, 0.92],
    linearDamp: [0.52, 0.62, 0.26],
    thrustSurgeN: 196000,
    thrustStrafeN: 122000,
    thrustHeaveN: 132000,
    boostImpulseMps: 21.0,
    boostCost: 32,
    boostCooldownSec: 1.45,
    maxBankRad: (22 * Math.PI) / 180,
    turnRateRadSec: 1.95,
    pitchRateRadSec: 1.55,
    maxHp: 1350,
    maxResonance: 135,
    maxCapacitor: 115,
    capacitorRegenPerSec: 17,
    ratedDepthM: 450,
    hullDepthBonusM: 100,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([2.587, 2.8819, -1.7588]),
      primaryAlt: Object.freeze([2.5925, 2.8224, -1.7642]),
      harpoon: Object.freeze([-2.6164, 3.0657, -1.4887]),
    }),
    primary: {
      name: 'Thermal Plasma Cutter',
      cooldownSec: 0.24,
      speedMps: 76,
      damage: 54,
      resonance: 12.5,
      rangeM: 130,
      capacitorCost: 4.0,
    },
    harpoon: {
      name: 'Magnetic Tow-Harpoon',
      cooldownSec: 4.8,
      speedMps: 44.0,
      damage: 98,
      resonance: 34,
      breachRipBonus: 240,
      pullForceN: 310000,
      capacitorCost: 16,
    },
    torpedo: {
      name: 'Depth-Charge Mortar',
      cooldownSec: 7.5,
      count: 3,
      speedMps: 36,
      turnRateRad: 1.85,
      damage: 105,
      resonance: 38,
      splashRadiusM: 15,
      capacitorCost: 36,
    },
    sonar: {
      name: 'Bathymetric Pulse',
      cooldownSec: 5.5,
      radiusM: 540,
      revealSec: 5.0,
      acousticHeat: 1.2,
      capacitorCost: 12,
    },
  },
  specter: {
    id: 'specter',
    codeName: 'SIREN-09',
    displayName: 'SPECTER',
    role: 'Recon Interceptor',
    modelPath: './assets/models/mech_siren_specter.glb',
    portraitPath: './assets/portraits/mech_specter.png',
    accentHex: '#38BDF8',
    trimHex: '#22D3EE',
    heightM: 4.5,
    radiusM: 1.45,
    massKg: 3300,
    cobOffsetY: 0.38,
    addedMass: [1.22, 1.32, 1.08],
    dragCdArea: [1.45, 1.72, 0.56],
    linearDamp: [0.38, 0.45, 0.18],
    thrustSurgeN: 164000,
    thrustStrafeN: 118000,
    thrustHeaveN: 112000,
    boostImpulseMps: 29.5,
    boostCost: 22,
    boostCooldownSec: 0.85,
    maxBankRad: (28 * Math.PI) / 180,
    turnRateRadSec: 2.85,
    pitchRateRadSec: 2.25,
    maxHp: 820,
    maxResonance: 85,
    maxCapacitor: 110,
    capacitorRegenPerSec: 23,
    ratedDepthM: 350,
    hullDepthBonusM: 0,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([1.6797, 2.2327, -1.7556]),
      primaryAlt: Object.freeze([1.6793, 2.2827, -1.7557]),
      harpoon: Object.freeze([1.7122, 2.1261, -1.5764]),
    }),
    primary: {
      name: 'Rail-Flechette Burst',
      cooldownSec: 0.12,
      speedMps: 112,
      damage: 26,
      resonance: 6.2,
      rangeM: 168,
      capacitorCost: 2.0,
    },
    harpoon: {
      name: 'Slingshot Grapple',
      cooldownSec: 3.3,
      speedMps: 56.0,
      damage: 64,
      resonance: 22,
      breachRipBonus: 165,
      pullForceN: 260000,
      capacitorCost: 12,
    },
    torpedo: {
      name: 'EMP Resonance Torpedo',
      cooldownSec: 5.8,
      count: 2,
      speedMps: 50,
      turnRateRad: 3.0,
      damage: 90,
      resonance: 48,
      splashRadiusM: 12,
      capacitorCost: 26,
    },
    sonar: {
      name: 'Counter-Sonar Ping',
      cooldownSec: 4.2,
      radiusM: 460,
      revealSec: 4.5,
      acousticHeat: 0.55,
      capacitorCost: 8,
    },
  },
});

export const ENEMY_ARCHETYPES = Object.freeze({
  manta_drone: {
    id: 'manta_drone',
    displayName: 'Corsair Manta-Drone',
    role: 'Aggressive Flanker',
    modelPath: './assets/models/enemy_manta_drone.glb',
    maxHp: 260,
    maxResonance: 60,
    radiusM: 1.8,
    cruiseSpeedMps: 18.5,
    attackRangeM: 58,
    preferredRangeM: 34,
    fireCooldownSec: 1.45,
    projectileSpeedMps: 62,
    damage: 24,
    resonanceDamage: 8,
    salvageReward: 120,
    acousticSignature: 0.45,
  },
  dredge_walker: {
    id: 'dredge_walker',
    displayName: 'Dredge-Crab Walker',
    role: 'Armored Anchor',
    modelPath: './assets/models/enemy_dredge_walker.glb',
    maxHp: 680,
    maxResonance: 110,
    radiusM: 2.9,
    cruiseSpeedMps: 9.2,
    attackRangeM: 76,
    preferredRangeM: 42,
    fireCooldownSec: 2.2,
    projectileSpeedMps: 52,
    damage: 48,
    resonanceDamage: 22,
    frontShieldReduction: 0.55, // front 85-deg arc mitigates 55% unless staggered or flanked
    salvageReward: 260,
    acousticSignature: 0.72,
  },
  siren_angler: {
    id: 'siren_angler',
    displayName: 'Siren Angler-Construct',
    role: 'Telegraph Ambusher',
    modelPath: './assets/models/enemy_siren_angler.glb',
    maxHp: 440,
    maxResonance: 85,
    radiusM: 2.3,
    cruiseSpeedMps: 13.5,
    attackRangeM: 92,
    preferredRangeM: 54,
    telegraphSec: 1.25,
    fireCooldownSec: 3.1,
    projectileSpeedMps: 96,
    damage: 72,
    resonanceDamage: 32,
    salvageReward: 220,
    acousticSignature: 0.85,
  },
  charybdis_leviathan: {
    id: 'charybdis_leviathan',
    displayName: 'CHARYBDIS Leviathan',
    role: 'Apex Migrating Boss',
    modelPath: './assets/models/boss_charybdis_leviathan.glb',
    maxHp: 2800,
    maxResonance: 220,
    radiusM: 6.4,
    lengthM: 28.0,
    segmentCount: 8,
    cruiseSpeedMps: 16.0,
    chargeSpeedMps: 29.0,
    attackRangeM: 120,
    preferredRangeM: 55,
    fireCooldownSec: 2.8,
    projectileSpeedMps: 64,
    damage: 85,
    resonanceDamage: 38,
    salvageReward: 1200,
    acousticSignature: 1.8,
  },
  leech_swarmer: V2_ENEMY_SPECS.leech_swarmer,
  shield_tender: V2_ENEMY_SPECS.shield_tender,
  kraken_core: V2_ENEMY_SPECS.kraken_core,
});

export const SALVAGE_UPGRADES = Object.freeze({
  pressure_hull: {
    id: 'pressure_hull',
    label: 'Crush-Depth Hull',
    maxTier: 4,
    baseCost: 300,
    depthBonusPerTier: 95,
    hpBonusPerTier: 120,
  },
  cavitation_jets: {
    id: 'cavitation_jets',
    label: 'Cavitation Jets',
    maxTier: 4,
    baseCost: 300,
    surgeMultPerTier: 0.08,
    regenBonusPerTier: 3.5,
  },
  resonance_winch: {
    id: 'resonance_winch',
    label: 'Resonance Harpoon',
    maxTier: 4,
    baseCost: 350,
    resonanceMultPerTier: 0.12,
    damageMultPerTier: 0.09,
  },
});

export const MATCH_MODES = Object.freeze({
  coop_pve: {
    id: 'coop_pve',
    label: 'CO-OP PvE (1–4P)',
    maxPlayers: 4,
    teams: ['alpha'],
    targetSalvage: 2200,
    friendlyFire: false,
  },
  pvpve_2v2: {
    id: 'pvpve_2v2',
    label: '2v2 PvPvE',
    maxPlayers: 4,
    teams: ['alpha', 'bravo'],
    targetSalvage: 2500,
    friendlyFire: false,
  },
});

export const DIVE_BELL_HOLD_SEC = 28.0;
export const DIVE_BELL_RADIUS_M = 24.0;

export const DEPTH_SHELVES = Object.freeze({
  TIER_1_SHALLOW: Object.freeze({
    id: 'TIER_1_SHALLOW',
    tier: 1,
    name: 'SUNLIT CORAL SHELF',
    label: 'SUNLIT CORAL SHELF',
    minDepthM: 0,
    maxDepthM: 125,
    depthRangeM: Object.freeze([0, -125]),
    bankBonusMult: 1.25,
    relicTierId: 'shallow_core',
    accentHex: '#22D3EE',
  }),
  TIER_2_TWILIGHT: Object.freeze({
    id: 'TIER_2_TWILIGHT',
    tier: 2,
    name: 'DREADNOUGHT DROP-OFF',
    label: 'DREADNOUGHT DROP-OFF',
    minDepthM: 125,
    maxDepthM: 285,
    depthRangeM: Object.freeze([-125, -285]),
    bankBonusMult: 1.45,
    relicTierId: 'twilight_relic',
    accentHex: '#F59E0B',
  }),
  TIER_3_HADAL: Object.freeze({
    id: 'TIER_3_HADAL',
    tier: 3,
    name: 'HADAL ABYSS',
    label: 'HADAL ABYSS',
    minDepthM: 350,
    maxDepthM: 1850,
    depthRangeM: Object.freeze([-350, -1850]),
    bankBonusMult: 1.65,
    relicTierId: 'abyssal_heart',
    accentHex: '#818CF8',
  }),
});

export const DEPTH_SHELF_ORDER = Object.freeze([
  'TIER_1_SHALLOW',
  'TIER_2_TWILIGHT',
  'TIER_3_HADAL',
]);

export function getShelfTierForDepth(depthM = 0) {
  const d = Math.abs(Number(depthM) || 0);
  if (d >= DEPTH_SHELVES.TIER_3_HADAL.minDepthM) return DEPTH_SHELVES.TIER_3_HADAL;
  if (d >= DEPTH_SHELVES.TIER_2_TWILIGHT.minDepthM) return DEPTH_SHELVES.TIER_2_TWILIGHT;
  return DEPTH_SHELVES.TIER_1_SHALLOW;
}

export { CURSED_RELIC_TIERS };

export function getBiomeForDepth(depthM) {
  const d = Math.max(0, depthM);
  if (d < BIOMES.coral_shelf.maxDepth) return BIOMES.coral_shelf;
  if (d < BIOMES.kelp_forest.maxDepth) return BIOMES.kelp_forest;
  if (d < BIOMES.sunken_wreck.maxDepth) return BIOMES.sunken_wreck;
  if (d < BIOMES.basalt_canyon.maxDepth) return BIOMES.basalt_canyon;
  if (d < BIOMES.abyssal_trench.maxDepth) return BIOMES.abyssal_trench;
  return BIOMES.hadal_void;
}
