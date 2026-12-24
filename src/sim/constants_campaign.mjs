// Pure deterministic expedition operations, contracts, frame modules, liveries, pilot ranks & codex.
// Zero DOM / Zero Three.js dependencies.

import { OP_4_APEX_BOSS_RAID } from './v2_augments.mjs';
import { V5_EXTRA_FRAME_MODULES, V5_EXTRA_LIVERIES } from './v5_synergies_and_progression.mjs';

export const WINGMAN_MODES = Object.freeze({
  solo: Object.freeze({ id: 'solo', label: 'SOLO', aiWingmen: 0 }),
  escort_1: Object.freeze({ id: 'escort_1', label: '+1 WING', aiWingmen: 1 }),
  escort_2: Object.freeze({ id: 'escort_2', label: '+2 WING', aiWingmen: 2 }),
});

export const EXPEDITION_OPERATIONS = Object.freeze({
  op_1_sunlit_shelf: {
    id: 'op_1_sunlit_shelf', code: 'OP 01', label: 'REEF RECLAMATION', zoneLabel: 'CORAL SHELF & KELP',
    mode: 'coop_pve', seed: 1337, targetSalvage: 1800, spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep', bossRequired: false, endless: false, threatScale: 1.0,
    nextOperationId: 'op_2_dreadnought_purge',
  },
  op_2_dreadnought_purge: {
    id: 'op_2_dreadnought_purge', code: 'OP 02', label: 'GRAVEYARD PURGE', zoneLabel: 'WRECKS & BASALT CANYON',
    mode: 'coop_pve', seed: 2409, targetSalvage: 2600, spawnPos: [36, -110, -148],
    defaultContractId: 'graveyard_clear', bossRequired: false, endless: false, threatScale: 1.18,
    nextOperationId: 'op_3_charybdis_abyss',
  },
  op_3_charybdis_abyss: {
    id: 'op_3_charybdis_abyss', code: 'OP 03', label: 'PROJECT CHARYBDIS', zoneLabel: 'DEEP ABYSSAL TRENCH',
    mode: 'coop_pve', seed: 3911, targetSalvage: 3200, spawnPos: [152, -268, -286],
    defaultContractId: 'leviathan_bounty', bossRequired: true, endless: false, threatScale: 1.32,
    nextOperationId: 'op_4_apex_boss_raid',
  },
  op_4_apex_boss_raid: OP_4_APEX_BOSS_RAID,
  endless_abyss: {
    id: 'endless_abyss', code: 'ENDLESS', label: 'ENDLESS ABYSS', zoneLabel: 'BOUNDLESS DEEP SECTORS',
    mode: 'coop_pve', seed: 7771, targetSalvage: 999999, spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep', bossRequired: false, endless: true, threatScale: 1.12,
    nextOperationId: null,
  },
  pvpve_2v2: {
    id: 'pvpve_2v2', code: '2v2', label: 'SYNDICATE CLASH', zoneLabel: 'ALPHA VS BRAVO EXTRACTION',
    mode: 'pvpve_2v2', seed: 5150, targetSalvage: 2500, spawnPos: [14, -16, 0],
    defaultContractId: 'black_box_sweep', bossRequired: false, endless: false, threatScale: 1.1,
    nextOperationId: null,
  },
});

export const OPERATION_ORDER = Object.freeze([
  'op_1_sunlit_shelf', 'op_2_dreadnought_purge', 'op_3_charybdis_abyss',
  'op_4_apex_boss_raid', 'endless_abyss', 'pvpve_2v2',
]);

export const EXPEDITION_CONTRACTS = Object.freeze({
  black_box_sweep: { id: 'black_box_sweep', label: 'BLACK-BOX SWEEP', targetDesc: 'CRACK 2 VAULTS', goalCount: 2, bonusSalvage: 450 },
  graveyard_clear: { id: 'graveyard_clear', label: 'MINEFIELD PURGE', targetDesc: 'CLEAR 4 MINES/ELITES', goalCount: 4, bonusSalvage: 550 },
  leviathan_bounty: { id: 'leviathan_bounty', label: 'CHARYBDIS BOUNTY', targetDesc: 'BREAK LEVIATHAN', goalCount: 1, bonusSalvage: 1100 },
  apex_raid_bounty: { id: 'apex_raid_bounty', label: 'APEX RAID BOUNTY', targetDesc: 'BREAK KRAKEN & CHARYBDIS', goalCount: 2, bonusSalvage: 1600 },
});

export const FRAME_MODULES = Object.freeze({
  breaker_twin_overclock: { id: 'breaker_twin_overclock', frameId: 'breaker', slot: 'A', label: 'CAVITATION OVERCLOCK', desc: '+18% Fire Rate & 6.5s Sonar Tag', cost: 400 },
  breaker_breach_siphon: { id: 'breaker_breach_siphon', frameId: 'breaker', slot: 'B', label: 'BREACH SIPHON WINCH', desc: 'Breach Rip Restores +140 HP & +35 Cap', cost: 520 },
  goliath_slag_injector: { id: 'goliath_slag_injector', frameId: 'goliath', slot: 'A', label: 'THERMAL SLAG CORES', desc: '+35% Burn DoT & 38m Shock-Pulse', cost: 450 },
  goliath_aegis_bulwark: { id: 'goliath_aegis_bulwark', frameId: 'goliath', slot: 'B', label: 'AEGIS BULWARK PLATE', desc: '-25% Front Damage & +120m Crush Depth', cost: 560 },
  specter_phase_cloak: { id: 'specter_phase_cloak', frameId: 'specter', slot: 'A', label: 'PHASE DECOY CAPACITOR', desc: '+0.12s Graze & Wider EMP Jam', cost: 425 },
  specter_hunter_rail: { id: 'specter_hunter_rail', frameId: 'specter', slot: 'B', label: 'HUNTER RAIL CAPACITOR', desc: '1.65x Flank Crits & +32m Lock Range', cost: 540 },
  ...V5_EXTRA_FRAME_MODULES,
});

export const MECH_LIVERIES = Object.freeze({
  pelagic_standard: { id: 'pelagic_standard', label: 'PELAGIC TITANIUM', tintHex: '#d8e4f0', rimHex: '#67e8f9', swatchHex: '#3b6a8c', cost: 0 },
  hadal_hazard: { id: 'hadal_hazard', label: 'HADAL HAZARD', tintHex: '#f59e0b', accentHex: '#18181b', rimHex: '#fbbf24', swatchHex: '#f59e0b', cost: 300 },
  abyssal_stealth: { id: 'abyssal_stealth', label: 'ABYSSAL CARBON', tintHex: '#334155', accentHex: '#14b8a6', rimHex: '#14b8a6', swatchHex: '#111827', cost: 450 },
  coral_vanguard: { id: 'coral_vanguard', label: 'CORAL VANGUARD', tintHex: '#e2e8f0', accentHex: '#f43f5e', rimHex: '#22d3ee', swatchHex: '#f8fafc', cost: 600 },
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
  return { rank: cur.rank, title: cur.title, totalSalvage: Math.round(s), nextRankSalvage: next ? next.minSalvage : null, progress01 };
}

export function computeOperationGrade({
  victory = false, salvageEarned = 0, contractCompleted = false,
  breachRips = 0, hydroGrazes = 0, leviathanSlain = false, reinforcementsLeft = 3,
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
  log_armada: { id: 'log_armada', title: 'AEGIS ARMADA COLLAPSE', text: 'Orbital tether failure dragged three Pelagic dreadnoughts into the fracture shelf. Their black-box cores still ping beneath two hundred meters of rusted steel.' },
  log_syndicate: { id: 'log_syndicate', title: 'PELAGIC VS HADAL', text: 'Pelagic Union salvagers run fast vanguard frames to secure surface lift-bags first. Hadal Cartel raiders track acoustic winches to ambush loaded pods.' },
  log_constructs: { id: 'log_constructs', title: 'AEGIS DEFENSE GRID', text: 'Autonomous Manta swarms, Dredge-Walkers, and Siren Anglers still enforce pre-collapse exclusion zones. Loud sonar pings and vault winches draw their intercept packs.' },
  log_charybdis: { id: 'log_charybdis', title: 'PROJECT CHARYBDIS', text: 'A biomechanical trench leviathan drawn to deep abyssal beacons. Anchor harpoons to basalt arches when its phase-two maelstrom begins pulling.' },
  log_kelp_stealth: { id: 'log_kelp_stealth', title: 'KELP ACOUSTIC MASKING', text: 'Giant Macrocystis fronds scatter active sonar returns. Slipping beneath dense kelp canopies cuts autonomous patrol lock-on range nearly in half.' },
  log_lift_bags: { id: 'log_lift_bags', title: 'PNEUMATIC LIFT-BAGS', text: 'High-pressure salvage lift-bags multiply banked black-box value by 1.25x on surface ascent, but their 35-second winch pulse broadcasts across 640 meters of ocean.' },
  log_slipstreams: { id: 'log_slipstreams', title: 'BASALT SLIPSTREAMS', text: 'Geothermal convection drives 18 m/s jet currents through fractured basalt canyons. Savvy pilots slingshot harpoons off arch ribs to outrun hunter swarms.' },
  log_vents: { id: 'log_vents', title: 'ABYSSAL CURRENT CONVERGENCE', text: 'Deep cold-water downwellings sweep through the Midnight Chasm below 450 meters. Ride them with a boosted Mk II pressure suit or anchor down against the pull.' },
  log_sos_kelp_arch: { id: 'log_sos_kelp_arch', title: 'SOS-01: KELP CATHEDRAL ARCH', text: 'Beacon recovered beneath the vaulted kelp ribs. Pelagic survey crew logged strange acoustic lensing inside the alcoves before their comms vanished.' },
  log_sos_reactor_bay: { id: 'log_sos_reactor_bay', title: 'SOS-02: REACTOR BAY BREACH', text: 'Emergency bulkhead telemetry from Aegis Carrier IX. Coolant canisters ruptured into the split bay as autonomous turret protocols locked the crew out.' },
  log_sos_kraken_ai: { id: 'log_sos_kraken_ai', title: 'SOS-03: AEGIS KRAKEN-CORE', text: 'The carrier central defense AI rewired three thermal cooling pylons into an active siege chassis. Shatter the pylons before its containment lasers spin up.' },
  log_sos_thermocline: { id: 'log_sos_thermocline', title: 'SOS-04: THERMOCLINE SHEAR', text: 'Dense saline boundaries rip across canyon drops at 20 meters per second. Engage Seabed Mag-Lock anchors before crossing or ride the slipstream blind.' },
  log_sos_brine_pool: { id: 'log_sos_brine_pool', title: 'SOS-05: TOXIC BRINE HALOCLINE', text: 'Hypersaline lakes pool inside abyssal basins, eating titanium hulls at 18 DPS while dragging unboosted frames under—yet 6x Hadal Artifacts glitter along their rims.' },
  log_sos_hadal_caldera: { id: 'log_sos_hadal_caldera', title: 'SOS-06: HADAL ABYSS CITADEL', text: 'Ancient basalt arches descend into an alien hadopelagic basin past 1,300 meters. Both Charybdis migration tracks and Hadal Cartel salvage buoys converge below.' },
  log_sos_leech_packs: { id: 'log_sos_leech_packs', title: 'SOS-07: LEECH-SWARMER PARASITES', text: 'Maintenance siphon drones mutated into capacitor-draining pack hunters. A single timed Counter-Pulse Hydro-Parry shatters latched leeches instantly.' },
  log_sos_cartel_signal: { id: 'log_sos_cartel_signal', title: 'SOS-08: HADAL CARTEL INTERCEPT', text: 'Encrypted Cartel freight manifest proving rival pilots are stripping Kraken-Core relays to weaponize deep-tier Field Augments across the trench.' },
});
