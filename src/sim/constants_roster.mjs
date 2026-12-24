// Pure deterministic playable mech frames, enemy archetypes, salvage upgrades & match modes.
// Zero DOM / Zero Three.js dependencies.

import { V2_ENEMY_SPECS } from './v2_boss_kraken.mjs';

export const HARPOON_SPEED_MPS = 48.0;

export const MECH_FRAMES = Object.freeze({
  breaker: {
    id: 'breaker', codeName: 'PELAGIC-01', displayName: 'BREAKER', role: 'Vanguard Harpoon',
    modelPath: './assets/models/mech_pelagic_breaker.glb', portraitPath: './assets/portraits/mech_breaker.png',
    accentHex: '#22D3EE', trimHex: '#F59E0B', heightM: 4.8, radiusM: 1.65, massKg: 4200, cobOffsetY: 0.42,
    addedMass: [1.35, 1.45, 1.15], dragCdArea: [1.85, 2.1, 0.72], linearDamp: [0.45, 0.55, 0.22],
    thrustSurgeN: 168000, thrustStrafeN: 112000, thrustHeaveN: 118000,
    boostImpulseMps: 24.5, boostCost: 28, boostCooldownSec: 1.15,
    maxBankRad: (28 * Math.PI) / 180, turnRateRadSec: 2.35, pitchRateRadSec: 1.85,
    maxHp: 1000, maxResonance: 100, maxCapacitor: 100, capacitorRegenPerSec: 19, ratedDepthM: 350, hullDepthBonusM: 0,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([1.9967, 2.617, -1.6156]),
      primaryAlt: Object.freeze([2.1377, 2.6276, -1.5886]),
      harpoon: Object.freeze([-2.0761, 2.8026, -1.297]),
    }),
    primary: { name: 'Twin Cavitation Autocannon', cooldownSec: 0.16, speedMps: 88, damage: 34, resonance: 7.5, rangeM: 145, capacitorCost: 2.5 },
    harpoon: { name: 'Anchor-Harpoon', cooldownSec: 4.2, speedMps: HARPOON_SPEED_MPS, damage: 78, resonance: 26, breachRipBonus: 185, pullForceN: 240000, capacitorCost: 14 },
    torpedo: { name: 'Siege Torpedo Salvo', cooldownSec: 6.5, count: 2, speedMps: 42, turnRateRad: 2.4, damage: 115, resonance: 34, splashRadiusM: 11, capacitorCost: 30 },
    sonar: { name: 'Active 3D Sonar', cooldownSec: 5.0, radiusM: 420, revealSec: 4.2, acousticHeat: 1.0, capacitorCost: 10 },
  },
  goliath: {
    id: 'goliath', codeName: 'HADAL-04', displayName: 'GOLIATH', role: 'Trench Siege',
    modelPath: './assets/models/mech_hadal_goliath.glb', portraitPath: './assets/portraits/mech_goliath.png',
    accentHex: '#F59E0B', trimHex: '#EF4444', heightM: 5.2, radiusM: 1.9, massKg: 5800, cobOffsetY: 0.48,
    addedMass: [1.48, 1.55, 1.24], dragCdArea: [2.25, 2.5, 0.92], linearDamp: [0.52, 0.62, 0.26],
    thrustSurgeN: 196000, thrustStrafeN: 122000, thrustHeaveN: 132000,
    boostImpulseMps: 21.0, boostCost: 32, boostCooldownSec: 1.45,
    maxBankRad: (22 * Math.PI) / 180, turnRateRadSec: 1.95, pitchRateRadSec: 1.55,
    maxHp: 1350, maxResonance: 135, maxCapacitor: 115, capacitorRegenPerSec: 17, ratedDepthM: 450, hullDepthBonusM: 100,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([2.587, 2.8819, -1.7588]),
      primaryAlt: Object.freeze([2.5925, 2.8224, -1.7642]),
      harpoon: Object.freeze([-2.6164, 3.0657, -1.4887]),
    }),
    primary: { name: 'Thermal Plasma Cutter', cooldownSec: 0.24, speedMps: 76, damage: 54, resonance: 12.5, rangeM: 130, capacitorCost: 4.0 },
    harpoon: { name: 'Magnetic Tow-Harpoon', cooldownSec: 4.8, speedMps: 44.0, damage: 98, resonance: 34, breachRipBonus: 240, pullForceN: 310000, capacitorCost: 16 },
    torpedo: { name: 'Depth-Charge Mortar', cooldownSec: 7.5, count: 3, speedMps: 36, turnRateRad: 1.85, damage: 105, resonance: 38, splashRadiusM: 15, capacitorCost: 36 },
    sonar: { name: 'Bathymetric Pulse', cooldownSec: 5.5, radiusM: 540, revealSec: 5.0, acousticHeat: 1.2, capacitorCost: 12 },
  },
  specter: {
    id: 'specter', codeName: 'SIREN-09', displayName: 'SPECTER', role: 'Recon Interceptor',
    modelPath: './assets/models/mech_siren_specter.glb', portraitPath: './assets/portraits/mech_specter.png',
    accentHex: '#38BDF8', trimHex: '#22D3EE', heightM: 4.5, radiusM: 1.45, massKg: 3300, cobOffsetY: 0.38,
    addedMass: [1.22, 1.32, 1.08], dragCdArea: [1.45, 1.72, 0.56], linearDamp: [0.38, 0.45, 0.18],
    thrustSurgeN: 164000, thrustStrafeN: 118000, thrustHeaveN: 112000,
    boostImpulseMps: 29.5, boostCost: 22, boostCooldownSec: 0.85,
    maxBankRad: (28 * Math.PI) / 180, turnRateRadSec: 2.85, pitchRateRadSec: 2.25,
    maxHp: 820, maxResonance: 85, maxCapacitor: 110, capacitorRegenPerSec: 23, ratedDepthM: 350, hullDepthBonusM: 0,
    muzzleOffsets: Object.freeze({
      primary: Object.freeze([1.6797, 2.2327, -1.7556]),
      primaryAlt: Object.freeze([1.6793, 2.2827, -1.7557]),
      harpoon: Object.freeze([1.7122, 2.1261, -1.5764]),
    }),
    primary: { name: 'Rail-Flechette Burst', cooldownSec: 0.12, speedMps: 112, damage: 26, resonance: 6.2, rangeM: 168, capacitorCost: 2.0 },
    harpoon: { name: 'Slingshot Grapple', cooldownSec: 3.3, speedMps: 56.0, damage: 64, resonance: 22, breachRipBonus: 165, pullForceN: 260000, capacitorCost: 12 },
    torpedo: { name: 'EMP Resonance Torpedo', cooldownSec: 5.8, count: 2, speedMps: 50, turnRateRad: 3.0, damage: 90, resonance: 48, splashRadiusM: 12, capacitorCost: 26 },
    sonar: { name: 'Counter-Sonar Ping', cooldownSec: 4.2, radiusM: 460, revealSec: 4.5, acousticHeat: 0.55, capacitorCost: 8 },
  },
});

export const ENEMY_ARCHETYPES = Object.freeze({
  manta_drone: {
    id: 'manta_drone', displayName: 'Corsair Manta-Drone', role: 'Aggressive Flanker',
    modelPath: './assets/models/enemy_manta_drone.glb', maxHp: 260, maxResonance: 60, radiusM: 1.8,
    cruiseSpeedMps: 18.5, attackRangeM: 58, preferredRangeM: 34, fireCooldownSec: 1.45,
    projectileSpeedMps: 62, damage: 24, resonanceDamage: 8, salvageReward: 120, acousticSignature: 0.45,
  },
  dredge_walker: {
    id: 'dredge_walker', displayName: 'Dredge-Crab Walker', role: 'Armored Anchor',
    modelPath: './assets/models/enemy_dredge_walker.glb', maxHp: 680, maxResonance: 110, radiusM: 2.9,
    cruiseSpeedMps: 9.2, attackRangeM: 76, preferredRangeM: 42, fireCooldownSec: 2.2,
    projectileSpeedMps: 52, damage: 48, resonanceDamage: 22, frontShieldReduction: 0.55,
    salvageReward: 260, acousticSignature: 0.72,
  },
  siren_angler: {
    id: 'siren_angler', displayName: 'Siren Angler-Construct', role: 'Telegraph Ambusher',
    modelPath: './assets/models/enemy_siren_angler.glb', maxHp: 440, maxResonance: 85, radiusM: 2.3,
    cruiseSpeedMps: 13.5, attackRangeM: 92, preferredRangeM: 54, telegraphSec: 1.25, fireCooldownSec: 3.1,
    projectileSpeedMps: 96, damage: 72, resonanceDamage: 32, salvageReward: 220, acousticSignature: 0.85,
  },
  charybdis_leviathan: {
    id: 'charybdis_leviathan', displayName: 'CHARYBDIS Leviathan', role: 'Apex Migrating Boss',
    modelPath: './assets/models/boss_charybdis_leviathan.glb', maxHp: 2800, maxResonance: 220, radiusM: 6.4,
    lengthM: 28.0, segmentCount: 8, cruiseSpeedMps: 16.0, chargeSpeedMps: 29.0,
    attackRangeM: 120, preferredRangeM: 55, fireCooldownSec: 2.8, projectileSpeedMps: 64,
    damage: 85, resonanceDamage: 38, salvageReward: 1200, acousticSignature: 1.8,
  },
  leech_swarmer: V2_ENEMY_SPECS.leech_swarmer,
  shield_tender: V2_ENEMY_SPECS.shield_tender,
  kraken_core: V2_ENEMY_SPECS.kraken_core,
});

export const SALVAGE_UPGRADES = Object.freeze({
  pressure_hull: { id: 'pressure_hull', label: 'Crush-Depth Hull', maxTier: 4, baseCost: 300, depthBonusPerTier: 95, hpBonusPerTier: 120 },
  cavitation_jets: { id: 'cavitation_jets', label: 'Cavitation Jets', maxTier: 4, baseCost: 300, surgeMultPerTier: 0.08, regenBonusPerTier: 3.5 },
  resonance_winch: { id: 'resonance_winch', label: 'Resonance Harpoon', maxTier: 4, baseCost: 350, resonanceMultPerTier: 0.12, damageMultPerTier: 0.09 },
});

export const MATCH_MODES = Object.freeze({
  coop_pve: { id: 'coop_pve', label: 'CO-OP PvE (1–4P)', maxPlayers: 4, teams: ['alpha'], targetSalvage: 2200, friendlyFire: false },
  pvpve_2v2: { id: 'pvpve_2v2', label: '2v2 PvPvE', maxPlayers: 4, teams: ['alpha', 'bravo'], targetSalvage: 2500, friendlyFire: false },
});
